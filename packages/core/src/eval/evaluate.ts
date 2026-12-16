// The geometry evaluator pipeline (docs/chunk9-design.md §2d, §6).
//
// Per board: build the base solid, collect every cutter box (edge grooves + joint
// cutters), do ONE batched subtract(union(cutters)), extract a de-indexed mesh + a
// per-face provenance index. Joint cutters come from the §3 JointFns — pure box math in
// each board's local frame; this file is the only place those boxes become Manifold.
//
// Every Manifold WASM object is freed after getMesh() (getMesh forces evaluation
// first), so a re-eval doesn't leak the kernel heap.
import type { Manifold } from 'manifold-3d'
import { getManifold } from './manifold.js'
import type { Board } from '../board.js'
import type { Model } from '../model.js'
import type { Warning } from '../common.js'
import { WarningCode } from '../common.js'
import { checkJointPrecondition, CONTACT_TOL } from '../geometry/preconditions.js'
import type { CutFeature, Cutter, EvalCache, EvalCtx, EvalMesh, EvalResult } from './types.js'
import { isFrustum, isProfile, cutterBounds } from './types.js'
import { intersectVolume } from '../geometry/aabb.js'
import {
  baseSolid,
  buildCutter,
  buildFrustumCutter,
  buildProfileCutter,
  edgeGrooveCutters,
  edgeProfileCutters,
  openingRabbetCutters,
  overcutFrustumToBoard,
  overcutToBoard,
} from './solids.js'
import { toEvalMesh } from './mesh.js'
import { JOINT_FNS } from './joints/index.js'
import { pairSolids } from './joints/util.js'

type ManifoldStatic = Parameters<typeof buildCutter>[0]

// A fresh, empty per-board carve memo (§8). The worker creates one and reuses it for
// every eval; tests create one to assert reuse/invalidation.
export function createEvalCache(): EvalCache {
  return { boards: new Map() }
}

// Stable key over everything a board's LOCAL carve depends on: its box dims and its
// cutter boxes. The cutter boxes already fold in joint params + mate transforms (the
// JointFns convert the world overlap into this board's local frame), so this is the
// complete dependency set — the board's own world transform is applied by R3F, never
// baked into the local mesh. Cutters are normalized to positional tuples so the key
// does not depend on object-property order.
function carveKey(board: Board, cutters: Cutter[]): string {
  const c = cutters.map((x) =>
    isProfile(x)
      ? ['P', x.axis, x.span, x.corner, x.curve, x.feature, x.edgeProfileId ?? null]
      : isFrustum(x)
        ? ['F', x.axis, x.span, x.rectLo.min, x.rectLo.max, x.rectHi.min, x.rectHi.max, x.feature, x.jointId ?? null]
        : [x.min, x.max, x.feature, x.jointId ?? null],
  )
  return JSON.stringify([board.dims.l, board.dims.w, board.dims.t, c])
}

export async function evaluate(model: Model, cache?: EvalCache): Promise<EvalResult> {
  const { Manifold } = await getManifold()
  const warnings: Warning[] = []

  const boardById = new Map(model.boards.map((b) => [b.id, b]))

  // 1. Seed every board's cutter list with its edge grooves (board features, §3.4) and the
  //    rabbets round glass openings (door design §5.5), then add the joint cutters from each
  //    enabled joint's JointFn.
  const cuttersByBoard = new Map<string, Cutter[]>()
  const rabbets = openingRabbetCutters(model)
  for (const board of model.boards) {
    cuttersByBoard.set(board.id, [...edgeGrooveCutters(board), ...edgeProfileCutters(board), ...(rabbets.get(board.id) ?? [])])
  }

  const ctx: EvalCtx = { model, tol: CONTACT_TOL }
  for (const joint of model.joints) {
    if (joint.enabled === false) continue
    const boardA = boardById.get(joint.a)
    const boardB = boardById.get(joint.b)
    if (!boardA || !boardB) continue // dangling reference; ignore

    const fn = JOINT_FNS[joint.type]
    if (!fn) {
      warnings.push({
        code: WarningCode.JOINT_FEATURE_UNIMPLEMENTED,
        joints: [joint.id],
        boards: [joint.a, joint.b],
        msg: `${joint.type} geometry is not implemented yet — the boards render uncut.`,
      })
      continue
    }

    // Re-check the precondition against current positions (a move may have invalidated an
    // existing joint, §2.4 #3). Skip the carve + warn rather than emit broken geometry.
    // This also rejects compound-angle pairs (not square to each other), which the
    // pair-frame recipes below cannot carve exactly.
    const pre = checkJointPrecondition(joint.type, boardA, boardB, joint.params)
    if (!pre.ok) {
      warnings.push({
        code: WarningCode.JOINT_PRECONDITION_FAILED,
        joints: [joint.id],
        boards: [joint.a, joint.b],
        msg: pre.reason ?? `${joint.type} no longer satisfies its requirements.`,
      })
      continue
    }

    // 2. Per-joint PAIR-frame solids (board a's local frame): exact whenever the two
    //    boards are square to each other, regardless of the assembly's world rotation
    //    (§Angle readiness — the precondition above guarantees `aligned`).
    const pair = pairSolids(boardA, boardB)
    const set = fn(pair.a, pair.b, joint.params, ctx)
    stamp(cuttersByBoard.get(joint.a), set.a, joint.id)
    stamp(cuttersByBoard.get(joint.b), set.b, joint.id)
    for (const w of set.warnings) {
      warnings.push({ ...w, joints: w.joints ?? [joint.id], boards: w.boards ?? [joint.a, joint.b] })
    }
  }

  // 2b. PROFILE_JOINT_OVERLAP (§3): once joint cutters are stamped, warn when an edge
  //     profile's reach overlaps a joint's cutter bounds on the SAME board. Bounds-level
  //     AABB test (conservative — may warn on a near-miss); carve still proceeds (lenient
  //     doctrine, same as every joinery warning). No exact solid-intersection in v1.
  const jointType = new Map(model.joints.map((j) => [j.id, j.type]))
  for (const board of model.boards) {
    const list = cuttersByBoard.get(board.id) ?? []
    const jointCutters = list.filter((c) => c.jointId != null)
    if (jointCutters.length === 0) continue
    const profileById = new Map((board.edge_profiles ?? []).map((p) => [p.id, p]))
    for (const c of list) {
      if (!isProfile(c)) continue
      const pb = cutterBounds(c)
      for (const jc of jointCutters) {
        if (intersectVolume(pb, cutterBounds(jc)) <= 0) continue
        const p = c.edgeProfileId ? profileById.get(c.edgeProfileId) : undefined
        const arris = p ? `${p.edge}/${p.face}` : 'an'
        warnings.push({
          code: WarningCode.PROFILE_JOINT_OVERLAP,
          joints: jc.jointId ? [jc.jointId] : undefined,
          boards: [board.id],
          msg:
            `${board.name}'s ${arris} edge profile overlaps the ` +
            `${jc.jointId ? jointType.get(jc.jointId) ?? 'joint' : 'joint'} cut on the same board — ` +
            `route it before cutting the joint, or move the profile clear. Carve proceeds.`,
        })
        break // one warning per profile cutter is enough
      }
    }
  }

  // 3. Carve each board from its accumulated cutter boxes. With a cache, reuse the prior
  //    mesh when the carve key is unchanged (per-board memo, §8) — unaffected boards skip
  //    the Manifold carve entirely; only the cheap joint loop above re-runs. Warnings are
  //    always recomputed (the loop runs in full), so the memo never stales lint.
  const boards: { id: string; mesh: EvalMesh }[] = []
  for (const board of model.boards) {
    const cutterBoxes = cuttersByBoard.get(board.id) ?? []
    const key = carveKey(board, cutterBoxes)
    const hit = cache?.boards.get(board.id)
    let mesh: EvalMesh
    if (hit && hit.key === key) {
      mesh = hit.mesh
    } else {
      mesh = evaluateBoard(Manifold, board, cutterBoxes)
      cache?.boards.set(board.id, { key, mesh })
    }
    boards.push({ id: board.id, mesh })
  }
  // Prune cache entries for boards no longer in the model (snapshot the keys so we can
  // delete while iterating). Keeps the cache bounded to the live board set.
  if (cache) {
    const live = new Set(model.boards.map((b) => b.id))
    for (const id of [...cache.boards.keys()]) if (!live.has(id)) cache.boards.delete(id)
  }

  return { boards, warnings }
}

// Tag a joint's cutters with the joint id and append them to the target board's list.
function stamp(into: Cutter[] | undefined, cutters: Cutter[], jointId: string): void {
  if (!into) return
  for (const c of cutters) into.push({ ...c, jointId })
}

// Carve one board in its local frame from its cutter boxes. Owns all WASM lifetimes
// via `trash`. Feature 0 is always the base; each cutter appends a CutFeature, and the
// run table maps output triangles back to the originating feature (provenance, §2e).
function evaluateBoard(M: ManifoldStatic, board: Board, cutterBoxes: Cutter[]): EvalMesh {
  const trash: Manifold[] = []
  try {
    const base = baseSolid(M, board)
    trash.push(base)

    const features: CutFeature[] = [{ id: 0, kind: 'base' }]
    const idToFeature = new Map<number, number>()
    idToFeature.set(base.originalID(), 0)

    const cutters: Manifold[] = []
    for (const box of cutterBoxes) {
      const featureId = features.length
      features.push({ id: featureId, kind: box.feature, jointId: box.jointId, edgeProfileId: isProfile(box) ? box.edgeProfileId : undefined })
      // Open flush faces (gotcha #4) just before the carve; interior walls stay exact.
      // A profile cutter bakes its own overcut into the extruded cap (§3), so it skips
      // the box/frustum overcut step entirely.
      const { manifold, originalId } = isProfile(box)
        ? buildProfileCutter(M, box)
        : isFrustum(box)
          ? buildFrustumCutter(M, overcutFrustumToBoard(box, board))
          : buildCutter(M, overcutToBoard(box, board))
      idToFeature.set(originalId, featureId)
      trash.push(manifold)
      cutters.push(manifold)
    }

    let solid = base
    if (cutters.length > 0) {
      const union = cutters.length === 1 ? cutters[0] : M.union(cutters)
      if (cutters.length > 1) trash.push(union)
      solid = base.subtract(union)
      trash.push(solid)
    }

    const mesh = solid.getMesh()
    return toEvalMesh(mesh, idToFeature, features)
  } finally {
    for (const m of trash) m.delete()
  }
}
