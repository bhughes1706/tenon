// Stage 3 evaluator tests (docs/chunk9-design.md §7): base solids + edge grooves.
// Manifold WASM inits in-process under vitest (the §11 step-1 spike proved it loads).
// Joint golden/property suites land with the JointFns in stage 4.
import { describe, it, expect } from 'vitest'
import { ModelSchema, type Model } from '../../model.js'
import { BoardSchema } from '../../board.js'
import { evaluate } from '../evaluate.js'
import type { EvalMesh } from '../types.js'
import { board, jointModel, removedVolume, meshBBox } from './fixtures.js'

const META = { created_at: '2026-06-14T00:00:00Z', updated_at: '2026-06-14T00:00:00Z' }

function modelWith(...boards: unknown[]): Model {
  return ModelSchema.parse({
    id: 'mdl_test000000',
    rev: 0,
    name: 'eval-test',
    boards: boards.map((b) => BoardSchema.parse(b)),
    joints: [],
    groups: [],
    meta: META,
  })
}

const PLAIN_BOARD = {
  id: 'brd_plain00000',
  name: 'Plain',
  dims: { l: 30, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
}

// Signed mesh volume from de-indexed triangle-soup positions (∑ p0·(p1×p2) / 6).
function meshVolume(positions: Float32Array): number {
  let v = 0
  for (let o = 0; o < positions.length; o += 9) {
    const ax = positions[o], ay = positions[o + 1], az = positions[o + 2]
    const bx = positions[o + 3], by = positions[o + 4], bz = positions[o + 5]
    const cx = positions[o + 6], cy = positions[o + 7], cz = positions[o + 8]
    const crx = by * cz - bz * cy
    const cry = bz * cx - bx * cz
    const crz = bx * cy - by * cx
    v += ax * crx + ay * cry + az * crz
  }
  return v / 6
}

function maxNormalError(mesh: EvalMesh): number {
  let worst = 0
  for (let o = 0; o < mesh.normals.length; o += 3) {
    const m = Math.hypot(mesh.normals[o], mesh.normals[o + 1], mesh.normals[o + 2])
    worst = Math.max(worst, Math.abs(m - 1))
  }
  return worst
}

describe('evaluate — base solids', () => {
  it('carves a plain board to its analytic volume with a valid de-indexed mesh', async () => {
    const { boards, warnings } = await evaluate(modelWith(PLAIN_BOARD))
    expect(warnings).toEqual([])
    expect(boards).toHaveLength(1)
    const { id, mesh } = boards[0]
    expect(id).toBe('brd_plain00000')

    // de-indexed triangle soup: 3 verts per triangle, no index buffer
    const triCount = mesh.positions.length / 9
    expect(mesh.normals.length).toBe(mesh.positions.length)
    expect(mesh.provenance.length).toBe(triCount)

    // volume = l·w·t (the mesh is in board-local frame, centred at origin)
    expect(meshVolume(mesh.positions)).toBeCloseTo(30 * 2.5 * 0.75, 3)
    // all normals unit length
    expect(maxNormalError(mesh)).toBeLessThan(1e-4)
    // no joints/grooves → every face is the base feature
    expect(mesh.features).toEqual([{ id: 0, kind: 'base' }])
    expect(Array.from(mesh.provenance).every((p) => p === 0)).toBe(true)
  })

  it('is idempotent — evaluating twice yields bit-identical meshes (kernel-drift guard)', async () => {
    const m = modelWith(PLAIN_BOARD)
    const a = (await evaluate(m)).boards[0].mesh
    const b = (await evaluate(m)).boards[0].mesh
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions))
    expect(Array.from(a.normals)).toEqual(Array.from(b.normals))
    expect(Array.from(a.provenance)).toEqual(Array.from(b.provenance))
  })
})

describe('evaluate — edge grooves (§3.4)', () => {
  const GROOVED = {
    ...PLAIN_BOARD,
    id: 'brd_grooved000',
    edge_grooves: [{ id: 'egv_top0000000', edge: 'top', depth: 0.25, width: 0.25, offset: 0 }],
  }

  it('removes a top groove and tags its faces with a groove CutFeature', async () => {
    const { boards } = await evaluate(modelWith(GROOVED))
    const mesh = boards[0].mesh

    // a 0.25×0.25 slot the full 30" length → removes 30·0.25·0.25 = 1.875 in³
    const base = 30 * 2.5 * 0.75
    expect(meshVolume(mesh.positions)).toBeCloseTo(base - 1.875, 2)

    // feature table has exactly base + groove; both are represented in provenance
    // (catches a kernel bump that collapses all originalIDs to one value)
    expect(mesh.features).toEqual([
      { id: 0, kind: 'base' },
      { id: 1, kind: 'groove', jointId: undefined },
    ])
    const prov = Array.from(mesh.provenance)
    expect(prov.some((p) => p === 0)).toBe(true) // base faces present
    expect(prov.some((p) => p === 1)).toBe(true) // groove faces present
    expect(maxNormalError(mesh)).toBeLessThan(1e-4)
  })
})

// ── Stub and loose tenons (designer part A, Task 2) ───────────────────────────
// Bounding box of the mesh vertices with local x below `xMax` (board-local frame).
function bboxBelowX(mesh: EvalMesh, xMax: number): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let o = 0; o < mesh.positions.length; o += 3) {
    if (mesh.positions[o] >= xMax) continue
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.positions[o + k])
      max[k] = Math.max(max[k], mesh.positions[o + k])
    }
  }
  return { min, max }
}

describe('evaluate — stub tenons', () => {
  it('stub tenon is full width and groove thick', async () => {
    // ¾″ stile along x, 3/8 × 1/4 panel groove on its top edge; the 3″-wide rail stands on
    // it (length along world y = its local x) with its end 3/8 into the stile.
    const a = board({
      id: 'brd_a', l: 24, w: 2.5, t: 0.75, pos: [0, 0, 0],
      edge_grooves: [{ id: 'egv_panel', edge: 'top', depth: 0.375, width: 0.25, offset: 0 }],
    })
    const b = board({ id: 'brd_b', l: 6, w: 3, t: 0.75, pos: [0, 1.25 - 0.375 + 3, 0], rot: [0, 0, 90] })
    const { boards, warnings } = await evaluate(jointModel(a, b, 'mortise_tenon', { stub: true }))
    expect(warnings.filter((w) => w.code === 'JOINT_PRECONDITION_FAILED')).toEqual([])
    const rail = boards.find((x) => x.id === 'brd_b')!.mesh
    // The engagement region is the rail's local x in [−3, −2.625]; past the shoulder line
    // only the stub remains: the rail's full 3″ width × the groove's 1/4.
    const tip = bboxBelowX(rail, -2.625 - 1e-4)
    expect(tip.min[1]).toBeCloseTo(-1.5, 4)
    expect(tip.max[1]).toBeCloseTo(1.5, 4)
    expect(tip.min[2]).toBeCloseTo(-0.125, 4)
    expect(tip.max[2]).toBeCloseTo(0.125, 4)
    // only the two cheeks come off: (3/4 − 1/4) × 3 × 3/8
    expect(removedVolume(b, rail)).toBeCloseTo(0.5 * 3 * 0.375, 3)
  })
})

describe('evaluate — loose tenons', () => {
  it('loose tenon mortises both boards', async () => {
    // The pocket door's left stile (5″ × 1¾″, standing on world Y, ½ × ½ groove on its
    // inside edge) and a 32″ top rail (5″, grooved ½″ on its bottom edge) cut to meet it.
    const stile = board({
      id: 'brd_a', l: 30, w: 5, t: 1.75, pos: [2.5, 15, 0.875], rot: [0, 0, 90],
      edge_grooves: [{ id: 'egv_stile', edge: 'bottom', depth: 0.5, width: 0.5, offset: 0 }],
    })
    const rail = board({
      id: 'brd_b', l: 32, w: 5, t: 1.75, pos: [21, 27.5, 0.875],
      edge_grooves: [{ id: 'egv_rail', edge: 'bottom', depth: 0.5, width: 0.5, offset: 0 }],
    })
    const params = { haunch: 'square', thickness: 0.5, loose: true, depth: 3 }
    const { boards, warnings } = await evaluate(jointModel(stile, rail, 'mortise_tenon', params))
    expect(warnings.filter((w) => w.code === 'JOINT_PRECONDITION_FAILED')).toEqual([])
    const meshes = new Map(boards.map((x) => [x.id, x.mesh]))
    const mortise = 3.375 * 0.5 * 3
    // stile: its full-length groove + the mortise, less the mortise's mouth in the groove
    expect(removedVolume(stile, meshes.get('brd_a')!)).toBeCloseTo(30 * 0.25 + mortise - 3.375 * 0.5 * 0.5, 3)
    // rail: its own groove + the same mortise in its end — no cheeks, no shoulders
    expect(removedVolume(rail, meshes.get('brd_b')!)).toBeCloseTo(32 * 0.25 + mortise, 3)
    const bb = meshBBox(meshes.get('brd_b')!)
    expect(bb.min[0]).toBeCloseTo(-16, 4) // keeps its 32″ length
    expect(bb.max[0]).toBeCloseTo(16, 4)
    for (const id of ['brd_a', 'brd_b']) {
      expect(meshes.get(id)!.features.some((f) => f.kind === 'mortise' && f.jointId === 'jnt_x')).toBe(true)
    }
  })
})

describe('evaluate — the pocket door corners', () => {
  it('top rail shoulders past its groove; bottom rail keeps a groove-deep stub between its tenons', async () => {
    // Left stile (5″ × 1¾″, standing on world Y 0–30, ½ × ½ groove on its inside edge), a 5″
    // top rail grooved on its bottom edge and a 10″ bottom rail grooved on its top edge, both
    // 3″ into the stile. Tenons ½ thick, 3 deep, square haunch; the bottom rail doubled.
    const g = (id: string, edge: 'top' | 'bottom') => ({ id, edge, depth: 0.5, width: 0.5, offset: 0 })
    const stile = board({
      id: 'brd_a', l: 30, w: 5, t: 1.75, pos: [2.5, 15, 0.875], rot: [0, 0, 90], edge_grooves: [g('egv_s', 'bottom')],
    })
    const top = board({ id: 'brd_top', l: 32, w: 5, t: 1.75, pos: [18, 27.5, 0.875], edge_grooves: [g('egv_t', 'bottom')] })
    const bottom = board({ id: 'brd_bot', l: 32, w: 10, t: 1.75, pos: [18, 5, 0.875], edge_grooves: [g('egv_b', 'top')] })
    const model = jointModel(stile, top, 'mortise_tenon', { haunch: 'square', thickness: 0.5, depth: 3 })
    model.boards.push(bottom)
    model.joints.push({
      ...model.joints[0],
      id: 'jnt_bottom',
      b: 'brd_bot',
      params: { ...model.joints[0].params, twin: true } as (typeof model.joints)[0]['params'],
    } as (typeof model.joints)[0])
    const { boards, warnings } = await evaluate(model)
    expect(warnings).toEqual([])
    const meshes = new Map(boards.map((x) => [x.id, x.mesh]))
    // stile: its groove, the top rail's 3-3/8 mortise and the bottom rail's two 2-3/8 ones,
    // each net of its 1/2-deep mouth in the groove (the haunch and stub sockets are in it)
    expect(removedVolume(stile, meshes.get('brd_a')!)).toBeCloseTo(30 * 0.25 + 3.375 * 0.5 * 2.5 + 2 * 2.375 * 0.5 * 2.5, 3)
    // top rail: its groove (the 1/2 shoulder lies in it), the cheeks, the haunch beyond its stub
    expect(removedVolume(top, meshes.get('brd_top')!)).toBeCloseTo(32 * 0.25 + 1.25 * 5 * 3 + 1.125 * 0.5 * 2.5, 3)
    // bottom rail: groove, cheeks, the haunch and the middle third each cut back to a 1/2 stub
    expect(removedVolume(bottom, meshes.get('brd_bot')!)).toBeCloseTo(32 * 0.25 + 1.25 * 10 * 3 + 2 * 2.375 * 0.5 * 2.5, 3)
  })
})
