// Hardware on parts (designer part A, Task 9): where an item sits, the box it fills, and the
// warning when it sits over a joint's tenon. Pure, and read from the EVALUATED model: a rule-
// driven board's sizes and place are already plain numbers there.
//
// Where an item sits. A woodworker lays hardware out from the door's edges ("1½″ from the edge,
// 36″ up"), not from the part it is screwed to, so `u` and `v` are measured from the piece's
// outside box, `min` or `max` on a world axis. A model with no piece (a v1 document, or free
// boards) measures from the board's own face edges, as before.
//
// `u` and `v` run along the face's two in-plane WORLD axes, in x, y, z order (the list the
// brief gives in board-local order, applied to world axes):
//   face looks along x  ->  u = y, v = z      face looks along y  ->  u = x, v = z
//   face looks along z  ->  u = x, v = y   (a door's front and back: across, then up)
// The world axis a face looks along is where the board's rotation turns that local face, so a
// stile turned a quarter about z still has "across, then up" on its front. Read in local order
// instead, a turned stile would swap them, and "1½″ from the door's edge, 36″ up" would land
// 36″ across.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import type { MortiseTenonParams } from '../joint.js'
import { WarningCode, type Warning } from '../common.js'
import { alignedExtent, eulerXYZToMat3, isAxisAligned, localAxisAlong, worldAABB, type Vec3 } from '../geometry/aabb.js'
import { jointLayout, type MTLayoutSummary } from '../geometry/jointLayout.js'
import { fmtInches } from '../cutlist/format.js'
import type { HardwarePlacement } from './schema.js'

type Axis = 0 | 1 | 2
type Span = { min: number; max: number }

const EPS = 1e-9 // in — a footprint that only touches a tenon's edge does not overlap it

// Board-local X−, X+, Y−, Y+, Z−, Z+.
const FACES: Record<HardwarePlacement['face'], { local: Axis; sign: 1 | -1 }> = {
  left: { local: 0, sign: -1 },
  right: { local: 0, sign: 1 },
  bottom: { local: 1, sign: -1 },
  top: { local: 1, sign: 1 },
  back: { local: 2, sign: -1 },
  front: { local: 2, sign: 1 },
}

// What the screen draws: everything in world coordinates. `size` is the item's extent on each
// world axis; the box stands on the face, so its centre is `size[2] / 2` out from it.
export type HardwareBox = { center: Vec3; size: Vec3; normal: Vec3 }

// The world axis a face looks along, which way, and the two world axes in its plane.
type Facing = { n: Axis; sign: 1 | -1; u: Axis; v: Axis }

function facing(board: Board, face: HardwarePlacement['face']): Facing {
  const { local, sign } = FACES[face]
  const R = eulerXYZToMat3(...board.transform.rot)
  const col = [R[0][local], R[1][local], R[2][local]]
  const mag = col.map(Math.abs)
  const n = (mag[0] >= mag[1] && mag[0] >= mag[2] ? 0 : mag[1] >= mag[2] ? 1 : 2) as Axis
  const [u, v] = ([0, 1, 2] as const).filter((i) => i !== n)
  return { n, sign: ((col[n] >= 0 ? 1 : -1) * sign) as 1 | -1, u, v }
}

// A board's extent on a world axis: read from its dims when it is square to the axes (so a
// 5″ stile's edge is 5, not 5.0000000000000027), its bounding box otherwise.
function extentOf(board: Board, axis: Axis): Span {
  if (isAxisAligned(board)) return alignedExtent(board, axis)
  const box = worldAABB(board)
  return { min: box.min[axis], max: box.max[axis] }
}

// Where distances are measured from, on one world axis.
function reference(model: Model, board: Board, axis: Axis): Span {
  return model.piece ? { min: 0, max: model.piece.size[axis] } : extentOf(board, axis)
}

const along = (r: Span, o: HardwarePlacement['u']): number => (o.from === 'min' ? r.min + o.dist : r.max - o.dist)

// The box an item fills, in world coordinates. Throws when the board it sits on isn't in the
// model (validateOps refuses that, so it only happens to a model edited by hand).
export function hardwareBox(model: Model, p: HardwarePlacement): HardwareBox {
  const board = model.boards.find((b) => b.id === p.on)
  if (!board) {
    throw new Error(
      `${p.type.name} (${p.id}) sits on board ${p.on}, which isn't in this model. Move it to a part that is ` +
        `(update_hardware) or remove it (remove_hardware).`,
    )
  }
  const { n, sign, u, v } = facing(board, p.face)
  const center: Vec3 = [0, 0, 0]
  const size: Vec3 = [0, 0, 0]
  const normal: Vec3 = [0, 0, 0]
  center[u] = along(reference(model, board, u), p.u)
  center[v] = along(reference(model, board, v), p.v)
  const ext = extentOf(board, n)
  center[n] = (sign > 0 ? ext.max : ext.min) + (sign * p.type.size[2]) / 2
  size[u] = p.type.size[0]
  size[v] = p.type.size[1]
  size[n] = p.type.size[2]
  normal[n] = sign
  return { center, size, normal }
}

// ── The warning ──────────────────────────────────────────────────────────────

// Where a mortise-and-tenon joint's tenons lie, as boxes in world coordinates (one per band):
// along the rail's length, from the stile's face the rail enters, `depth` into it; across the
// rail's width, the layout's band; through the thickness, centred on where the two boards
// overlap. Null when the boards aren't square to the world axes (the layout's bands are then
// distances along a turned assembly, not world coordinates).
function tenonBoxes(a: Board, b: Board, lay: MTLayoutSummary): Span[][] | null {
  if (!isAxisAligned(a) || !isAxisAligned(b)) return null
  const worldOf = (local: Axis): Axis => ([0, 1, 2] as const).find((i) => localAxisAlong(b, i) === local)!
  const E = worldOf(0) // the rail's length: the way a tenon goes into the stile
  const W = worldOf(1)
  const T = worldOf(2)

  const ea = extentOf(a, E)
  const intoStile: Span = b.transform.pos[E] >= a.transform.pos[E]
    ? { min: ea.max - lay.depth, max: ea.max }
    : { min: ea.min, max: ea.min + lay.depth }

  const at = extentOf(a, T)
  const bt = extentOf(b, T)
  const mid = (Math.max(at.min, bt.min) + Math.min(at.max, bt.max)) / 2
  const thick: Span = { min: mid - lay.tenonThk / 2, max: mid + lay.tenonThk / 2 }

  return lay.tenonBands.map((band) => {
    const box: Span[] = [thick, thick, thick]
    box[E] = intoStile
    box[W] = { min: band[0], max: band[1] }
    box[T] = thick
    return box
  })
}

const overlap = (lo: number, hi: number, s: Span): number => Math.min(hi, s.max) - Math.max(lo, s.min)

// HARDWARE_OVER_TENON: an item whose footprint on its face overlaps a mortise-and-tenon on the
// board it sits on (the joint's tenon bands from jointLayout). Only the board the tenon goes
// INTO counts: a rail's own tenon is inside the stile, not under anything on the rail. The
// message says how deep a recess can go before it reaches the tenon: from the face to the
// tenon's near side, which for a tenon centred in the board is half of what the tenon leaves
// of its thickness (5/8″ when a 1¾″ board holds a ½″ tenon).
export function hardwareWarnings(model: Model): Warning[] {
  const out: Warning[] = []
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  for (const p of model.hardware ?? []) {
    const board = byId.get(p.on)
    if (!board || !isAxisAligned(board)) continue
    const box = hardwareBox(model, p)
    const { n, sign, u, v } = facing(board, p.face)
    const plane = extentOf(board, n)

    for (const j of model.joints) {
      if (j.type !== 'mortise_tenon' || j.enabled === false || j.a !== p.on) continue
      const rail = byId.get(j.b)
      if (!rail) continue
      const lay = jointLayout(board, rail, j.params as MortiseTenonParams)
      const boxes = lay && tenonBoxes(board, rail, lay)
      if (!boxes) continue

      let recess: number | null = null
      for (const tenon of boxes) {
        const under = [u, v].every((i) => overlap(box.center[i] - box.size[i] / 2, box.center[i] + box.size[i] / 2, tenon[i]) > EPS)
        if (!under) continue
        const depth = Math.max(0, sign > 0 ? plane.max - tenon[n].max : tenon[n].min - plane.min)
        recess = recess === null ? depth : Math.min(recess, depth)
      }
      if (recess === null) continue

      const joint = `the joint between ${rail.name} and ${board.name}`
      out.push({
        code: WarningCode.HARDWARE_OVER_TENON,
        boards: [board.id],
        joints: [j.id],
        msg:
          `${p.type.name} on ${board.name} sits over the tenon of ${joint}. A recess for it can go ` +
          `${fmtInches(recess)} deep before it reaches the tenon, so keep any recess shallower than that, ` +
          `or move the ${p.type.name} clear of the joint.`,
      })
    }
  }
  return out
}
