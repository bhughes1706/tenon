// Hardware on parts (designer part A, Task 9): where an item sits, the box it fills, and the
// warnings when it sits off its part or over a joint's tenon. Pure, and read from the EVALUATED
// model: a rule-driven board's sizes and place are already plain numbers there.
//
// Where an item sits. A woodworker lays hardware out from the door's edges ("1½″ from the edge,
// 36″ up"), not from the part it is screwed to, so `u` and `v` are measured from the outside box
// of the block that names the part (a door in a cabinet: the door's own box), `min` or `max` on
// a world axis. A part no block names, or one whose block's box is the piece's, is measured from the
// piece's. A model with no piece (a v1 document, or free boards) measures from the board's own face
// edges, as before.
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
import type { Box3 } from './boxRules.js'
import type { BoxOf } from './anchors.js'
import { boxesOf } from './blockBoxes.js'
import { blockBoards } from './blocks/tree.js'
import type { HardwarePlacement, HardwareType, HingeSpec, SlideSpec } from './schema.js'
import { whatOf } from './schema.js'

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

// The block that names a board, with its box, when its box is one of its own (a block whose box is the
// piece's, and a part no block names, are measured from the piece's): undefined for those, and for a
// box the rules couldn't work out. The boxes are `boxOf`'s, else worked out the first time one is
// asked for.
type Owner = { name: string; box: Box3 }
type OwnerOf = (board: string) => Owner | undefined

function ownerOf(model: Model, boxOf: BoxOf = boxesOf(model)): OwnerOf {
  const blocks = model.blocks ?? []
  return (id) => {
    const block = blocks.find((b) => blockBoards(b).includes(id))
    const box = block && block.box.kind !== 'piece' ? boxOf(block.id) : undefined
    return block && box ? { name: block.name, box } : undefined
  }
}

// Where distances are measured from, on one world axis: the box of the block that names the board, else
// the piece's, else (no piece) the board's own.
function reference(model: Model, board: Board, axis: Axis, owner: Owner | undefined): Span {
  if (!model.piece) return extentOf(board, axis)
  return owner ? { min: owner.box.min[axis], max: owner.box.max[axis] } : { min: 0, max: model.piece.size[axis] }
}

const along = (r: Span, o: HardwarePlacement['u']): number => (o.from === 'min' ? r.min + o.dist : r.max - o.dist)

// The box an item fills, in world coordinates. Throws when the board it sits on isn't in the
// model (validateOps refuses that, so it only happens to a model edited by hand). `boxOf`: the model's
// block boxes, from a caller that has them already (the screen, drawing a cabinet's many hinges and
// pulls, keeps them per model); left out, they are worked out (an evaluation) when one is needed.
export const hardwareBox = (model: Model, p: HardwarePlacement, boxOf?: BoxOf): HardwareBox =>
  boxOfItem(model, p, ownerOf(model, boxOf))

// hardwareBox, with the block boxes of a caller placing many items (hardwareWarnings) worked out once.
function boxOfItem(model: Model, p: HardwarePlacement, owners: OwnerOf): HardwareBox {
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
  const owner = model.piece ? owners(board.id) : undefined
  center[u] = along(reference(model, board, u, owner), p.u)
  center[v] = along(reference(model, board, v, owner), p.v)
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

// ── Off its part ─────────────────────────────────────────────────────────────

// The item's footprint on its face: its extent on each world axis.
const footprint = (box: HardwareBox, i: Axis): Span => ({
  min: box.center[i] - box.size[i] / 2,
  max: box.center[i] + box.size[i] / 2,
})

// The parts a board's ends go into (its tenons, its housed ends): their faces cover that much of
// the board's box, so an item there sits on them, not on it.
const hiddenIn = (model: Model, byId: Map<string, Board>, board: Board): Board[] =>
  model.joints
    .filter((j) => j.enabled !== false && (j.type === 'mortise_tenon' || j.type === 'housing') && j.b === board.id)
    .map((j) => byId.get(j.a))
    .filter((b): b is Board => b !== undefined && b.id !== board.id)

// Why an item is not on `board`'s face: how far it reaches past one of its edges, or the part
// that covers it there. Null when the whole footprint is on the board's face.
type Miss = { past: { axis: Axis; side: 'min' | 'max'; by: number } } | { over: Board }

function missesFace(model: Model, byId: Map<string, Board>, board: Board, box: HardwareBox, axes: Axis[]): Miss | null {
  for (const i of axes) {
    const f = footprint(box, i)
    const ext = extentOf(board, i)
    if (f.max > ext.max + EPS) return { past: { axis: i, side: 'max', by: f.max - ext.max } }
    if (f.min < ext.min - EPS) return { past: { axis: i, side: 'min', by: ext.min - f.min } }
  }
  for (const o of hiddenIn(model, byId, board)) {
    const covered = axes.every((i) => {
      const f = footprint(box, i)
      return overlap(f.min, f.max, extentOf(o, i)) > EPS
    })
    if (covered) return { over: o }
  }
  return null
}

const EDGE_WORDS: Record<Axis, Record<'min' | 'max', string>> = {
  0: { min: 'left edge', max: 'right edge' },
  1: { min: 'bottom edge', max: 'top edge' },
  2: { min: 'back face', max: 'front face' },
}

// HARDWARE_OFF_PART: an item whose footprint is not on its board's face (u and v are measured
// from the piece's edges, so a resize or the wrong `from` can carry it off the part). A warning,
// not a refusal: a resize must not be blocked by a pull. Names the part it now sits on, if one
// face holds it all: a part facing the same way, flush with the board's face, not a floating
// panel or a copy the rules made (hardware can't go on those).
function offPart(model: Model, byId: Map<string, Board>, p: HardwarePlacement, board: Board, owners: OwnerOf): Warning | null {
  const box = boxOfItem(model, p, owners)
  const { n, sign, u, v } = facing(board, p.face)
  const miss = missesFace(model, byId, board, box, [u, v])
  if (!miss) return null

  const plane = extentOf(board, n)
  const at = sign > 0 ? plane.max : plane.min
  const host = model.boards.find((o) => {
    if (o.id === board.id || o.generated || (o.kind === 'panel' && o.panel_fit) || !isAxisAligned(o)) return false
    const e = extentOf(o, n)
    if (Math.abs((sign > 0 ? e.max : e.min) - at) > 1e-6) return false
    return missesFace(model, byId, o, box, [u, v]) === null
  })

  const item = `${p.type.name} on ${board.name}`
  const where =
    'past' in miss
      ? `${item} sits off it: it reaches ${fmtInches(miss.past.by)} past ${board.name}'s ${EDGE_WORDS[miss.past.axis][miss.past.side]}.`
      : `${item} sits over ${miss.over.name}, where ${board.name}'s end goes into it.`
  const owner = model.piece ? owners(board.id) : undefined
  const measured = model.piece ? ` Its place is measured from ${owner ? `${owner.name}'s` : "the piece's"} edges, not the part's.` : ''
  return {
    code: WarningCode.HARDWARE_OFF_PART,
    boards: host ? [board.id, host.id] : [board.id],
    msg:
      `${where}${measured} Move it with update_hardware so it sits on ${board.name}` +
      `${host ? `, or put it on ${host.name}, where it now sits` : ''}.`,
  }
}

// ── Over a tenon ─────────────────────────────────────────────────────────────

// The warnings about hardware, re-derived from the drawing (geometry/collision.ts):
// HARDWARE_OFF_PART above, and for an item on its part, HARDWARE_OVER_TENON.
//
// HARDWARE_OVER_TENON: an item whose footprint on its face overlaps a mortise-and-tenon on the
// board it sits on (the joint's tenon bands from jointLayout). Only the board the tenon goes
// INTO counts: a rail's own tenon is inside the stile, not under anything on the rail. The
// message says how deep a recess can go before it reaches the tenon: from the face to the
// tenon's near side, which for a tenon centred in the board is half of what the tenon leaves
// of its thickness (5/8″ when a 1¾″ board holds a ½″ tenon). An item off its part is told that
// instead: the joints under it are another board's.
export function hardwareWarnings(model: Model): Warning[] {
  const out: Warning[] = []
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  const owners = ownerOf(model)
  for (const p of model.hardware ?? []) {
    const board = byId.get(p.on)
    if (!board || !isAxisAligned(board)) continue
    const off = offPart(model, byId, p, board, owners)
    if (off) {
      out.push(off)
      continue
    }
    const box = boxOfItem(model, p, owners)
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

// ── What a type says about itself ────────────────────────────────────────────

const FIT = 1e-9 // in — a slide exactly as long as the room is the one that fits

// The longest slide that fits `room` (the depth between the drawer front's back face and the back
// panel, less what the drawer box leaves): the longest of its lengths no longer than the room. Null when
// none fits (the room is shorter than the shortest), or there is no room. A slide that comes in any
// length (no lengths listed) is as long as the room.
export function slideLength(slide: SlideSpec, room: number): number | null {
  if (!(room > 0)) return null
  if (slide.lengths.length === 0) return room
  const fits = slide.lengths.filter((l) => l <= room + FIT)
  return fits.length > 0 ? fits[fits.length - 1] : null
}

// How many hinges a door `height` tall takes: the count of the first row whose `up_to` it doesn't
// pass (40″ takes the count for 40″ or less), the last row (any height) for a taller door.
export function hingeCount(hinge: HingeSpec, height: number): number {
  const row = hinge.counts.find((c) => c.up_to === null || height <= c.up_to + FIT) ?? hinge.counts[hinge.counts.length - 1]
  return row.count
}

// Whether the type is a hinge, whatever it is called and however it mounts (a stored build 1 type,
// which has no `what`, by its kind: whatOf).
export const isHinge = (t: HardwareType): boolean => whatOf(t) === 'hinge'

// What the item bores, one line for each hole it takes, for `count` of them placed: "Hinge cup: 1 3/8″
// hole, 1/2″ deep (35 mm cup) ×2"; a single one has no count to say. `f` says an inch measure (the
// screen's, or the cut list's).
export function holeNotes(t: HardwareType, count: number, f: (n: number) => string): string[] {
  return (t.holes ?? []).map((h) => { // a stored build 1 type has no `holes`
    const what = h.what.charAt(0).toUpperCase() + h.what.slice(1)
    return `${what}: ${f(h.dia)} hole, ${f(h.depth)} deep${h.note ? ` (${h.note})` : ''}${count > 1 ? ` ×${count}` : ''}`
  })
}
