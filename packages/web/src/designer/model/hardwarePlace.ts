// Hardware on the door (digest §2.12, §4.6): where a pointer on a face of the drawing puts an
// item, its twin on the door's other face, the card's words for where it sits, a typed distance
// and the tray's names. Ported from the mockup's placeHw, mirrorHw, faceAt and hardware card
// (M:1549-1597, M:2021-2036). Pure: no React.
//
// What the screen decides, and only that: where the person meant to put the item.
//   - The face: the world axis and sign the drawing's face path says, taken back through the
//     board's rotation to the local face the engine names (left/right/bottom/top/back/front =
//     local X−, X+, Y−, Y+, Z−, Z+).
//   - u and v: the face's two in-plane world axes in x, y, z order, measured from the piece's box
//     (part A ruling 23), so "36″ up" stays 36″ up when the door changes size.
//   - Snapping: across, to a stile's centre line, then to the door's centre, within 3/4″, measured
//     from the nearer edge; up, to 36″ within 1 1/2″, else to a rail's centre line within 3/4″,
//     from the bottom; the door's thickness, centred. Every distance to 1/16″, never below 0.
// The engine owns the rest: the box an item fills (hardwareBox), whether it may go there
// (validateOps, whose first refusal is shown as it is) and the warnings about it.

import { hardwareBox, makeHardwarePlacementId, validateOps, whatOf, worldAABB, worldOBB } from '@tenon/core'
import type { Board, HardwarePlacement, HardwareType, Model, Op, Vec3 } from '@tenon/core'
import { apartOffsets } from '../drawing/doorScene.js'
import { boundsOf, nearestAxis } from '../drawing/projection.js'
import type { Cam, Projected, Shape } from '../drawing/projection.js'
import { blockBoxOf, blockBoxesOf } from './door.js'
import type { Door } from './door.js'
import { inT } from './inches.js'

type Axis = 0 | 1 | 2
type Offset = HardwarePlacement['u']
type FaceName = HardwarePlacement['face']

// A face of the drawing: the part it belongs to and the world axis it looks along, which way.
export interface HitFace {
  part: string
  axis: Axis
  sign: 1 | -1
}

// Where on that face the pointer is, in the piece's own coordinates (as if not pulled apart).
export interface FaceHit extends HitFace {
  point: Vec3
}

// The stage's answer for a pointer at (clientX, clientY) over a face: where on the face it is,
// or null when the stage can't say (nothing drawn, the face seen edge on, a joint up close).
export type HitAt = (face: HitFace, clientX: number, clientY: number) => FaceHit | null

const SNAP_ACROSS = 0.75 // in: to a stile's centre line, and to the door's centre
const SNAP_HEIGHT = 36 // in: a door's pull height
const SNAP_HEIGHT_WITHIN = 1.5
const SNAP_RAIL = 0.75 // in: to a rail's centre line
const HALF_STEP = 1 / 32 // in: half the 1/16″ a placed distance is rounded to

// Board-local faces by axis, as [the − side, the + side].
const LOCAL_FACES: Record<Axis, [FaceName, FaceName]> = { 0: ['left', 'right'], 1: ['bottom', 'top'], 2: ['back', 'front'] }
const OPPOSITE: Record<FaceName, FaceName> = { left: 'right', right: 'left', bottom: 'top', top: 'bottom', back: 'front', front: 'back' }

// What a face is called on a door, by the world axis it looks along and which way (the mockup's
// FACE_NAMES).
const FACE_WORDS: Record<Axis, Record<1 | -1, string>> = {
  0: { [-1]: 'left edge', 1: 'right edge' },
  1: { [-1]: 'bottom edge', 1: 'top edge' },
  2: { [-1]: 'back face', 1: 'front face' },
}

// The tray's note for an item whose name says nothing after a comma: where it goes on a door.
// `kind` is an open word: one that isn't here has no note of its own and is drawn as a box.
const PLACE_NOTES = new Map<string, string>([
  ['pocket_hanger', 'Top edge'],
  ['edge_pull', 'Leading edge'],
])
const ROUND = new Set<string>(['flush_pull', 'knob'])

const round16 = (x: number): number => Math.max(0, Math.round(x * 16) / 16)
const mid = (lo: number, hi: number): number => (lo + hi) / 2

// ── Reading the pointer ─────────────────────────────────────────────────────

// The face a face path of the drawing stands for, from its data-part, data-axis and data-sign;
// null for anything else, hardware included (an item can't go on an item).
export function faceOf(el: Element | null): HitFace | null {
  const part = el?.getAttribute('data-part')
  const axis = Number(el?.getAttribute('data-axis'))
  const sign = Number(el?.getAttribute('data-sign'))
  if (!part || part.startsWith('hw:') || !(axis === 0 || axis === 1 || axis === 2) || !(sign === 1 || sign === -1)) return null
  return { part, axis, sign }
}

// Where a point on the stage, (sx, sy) in the drawing's own pixels, lies on `face` as `shapes`
// draw it: back through the camera onto the face's plane, then back by however far the part was
// pulled apart. Null when the part isn't drawn or the face is seen edge on.
export function hitOnFace(
  shapes: Shape[],
  model: Model,
  door: Door | null,
  apart: boolean,
  face: HitFace,
  [sx, sy]: [number, number],
  c: Cam,
  pr: Projected,
): FaceHit | null {
  const shape = shapes.find((s) => s.id === face.part)
  const toward = c.v[face.axis]
  if (!shape || Math.abs(toward) < 1e-6) return null
  const { min, max } = boundsOf(shape)
  const plane = face.sign > 0 ? max[face.axis] : min[face.axis]
  const a = (sx - pr.ox) / pr.s // P·r
  const b = -(sy - pr.oy) / pr.s // P·u
  const p0 = [0, 1, 2].map((i) => a * c.r[i] + b * c.u[i])
  const t = (plane - p0[face.axis]) / toward
  const part = door?.partById[face.part]
  const off = door && part ? apartOffsets(model, door, apart)(part) : [0, 0, 0]
  const point = [0, 1, 2].map((i) => p0[i] + t * c.v[i] - off[i]) as Vec3
  return { ...face, point }
}

// ── Placing ─────────────────────────────────────────────────────────────────

// The board-local face that looks along world `axis`, `sign` way.
function localFace(board: Board, axis: Axis, sign: 1 | -1): FaceName {
  const { axes } = worldOBB(board)
  const local = ([0, 1, 2] as const).reduce((best, i) => (Math.abs(axes[i][axis]) > Math.abs(axes[best][axis]) ? i : best), 0 as Axis)
  return LOCAL_FACES[local][Math.sign(axes[local][axis]) * sign > 0 ? 1 : 0]
}

// What distances are measured from on a world axis, as the engine measures them (core's hardwareBox):
// the box of a door in a cabinet (a block with a box of its own, build 2a), else the piece's box, or
// a board with no piece round it, its own.
function referenceOf(model: Model, door: Door | null, box: { min: Vec3; max: Vec3 }, i: Axis): { min: number; max: number } {
  const own = door && (door.block.box?.kind ?? 'piece') !== 'piece' ? blockBoxesOf(model).get(door.block.id) : undefined
  if (own) return { min: own.min[i], max: own.max[i] }
  return model.piece ? { min: 0, max: model.piece.size[i] } : { min: box.min[i], max: box.max[i] }
}

// The pointer's place on one in-plane world axis, snapped (digest §2.12), as a distance.
function offsetOn(model: Model, door: Door | null, board: Board, hit: FaceHit, i: Axis): Offset {
  const part = door?.partById[board.id]
  const box = part?.box ?? worldAABB(board)
  const ref = referenceOf(model, door, box, i)
  let at = hit.point[i]
  if (i === 2) at = mid(box.min[2], box.max[2]) // centred in the thickness
  else if (door && i === 0) {
    if (part?.role === 'stile' && Math.abs(at - mid(box.min[0], box.max[0])) < SNAP_ACROSS) at = mid(box.min[0], box.max[0])
    if (Math.abs(at - mid(ref.min, ref.max)) < SNAP_ACROSS) at = mid(ref.min, ref.max)
  } else if (door && i === 1) {
    if (Math.abs(at - ref.min - SNAP_HEIGHT) < SNAP_HEIGHT_WITHIN) at = ref.min + SNAP_HEIGHT
    else if (part?.role === 'rail' && Math.abs(at - mid(box.min[1], box.max[1])) < SNAP_RAIL) at = mid(box.min[1], box.max[1])
  }
  const fromMax = i === 0 && at - ref.min > ref.max - at // across, from the nearer edge; else from min
  return fromMax ? { from: 'max', dist: round16(ref.max - at) } : { from: 'min', dist: round16(at - ref.min) }
}

// `type` where the pointer hit a face: one add_hardware with its own id, or the engine's first
// refusal of it (a panel, a copy the rules made) word for word.
export function placeFromHit(model: Model, door: Door | null, hit: FaceHit, type: HardwareType): { ops: Op[] } | { refusal: string } {
  const board = model.boards.find((b) => b.id === hit.part)
  const [u, v] = ([0, 1, 2] as const).filter((i) => i !== hit.axis)
  const zero: Offset = { from: 'min', dist: 0 } // a board the model doesn't have: the engine says so
  const placement = {
    id: makeHardwarePlacementId(),
    type,
    on: hit.part,
    face: board ? localFace(board, hit.axis, hit.sign) : 'front',
    u: board ? offsetOn(model, door, board, hit, u) : zero,
    v: board ? offsetOn(model, door, board, hit, v) : zero,
    placed_by: null, // Brian's: a fill's hardware is placed by the fill
  } satisfies HardwarePlacement
  const ops: Op[] = [{ op: 'add_hardware', placement }]
  const checked = validateOps(ops, model)
  return checked.ok ? { ops } : { refusal: checked.errors[0] }
}

// ── What sits where ─────────────────────────────────────────────────────────

// The world axis an item looks along, and which way, from the engine's box; null when the board
// it sat on is gone.
export function hardwareFacing(model: Model, p: HardwarePlacement): { axis: Axis; sign: 1 | -1 } | null {
  try {
    return nearestAxis(hardwareBox(model, p, blockBoxOf(model)).normal)
  } catch {
    return null
  }
}

const sameOffset = (a: Offset, b: Offset): boolean => a.from === b.from && Math.abs(a.dist - b.dist) < 1e-9

// The same item on the door's other face, in the same place: an add_hardware for it, or null
// when one already sits there (or the item is on an edge, or isn't in the model).
export function otherFaceOps(model: Model, placementId: string): Op[] | null {
  const p = model.hardware?.find((h) => h.id === placementId)
  if (!p || hardwareFacing(model, p)?.axis !== 2) return null
  const face = OPPOSITE[p.face]
  const twin = model.hardware.some(
    (h) =>
      h.id !== p.id &&
      h.on === p.on &&
      h.face === face &&
      h.type.kind === p.type.kind &&
      h.type.name === p.type.name &&
      sameOffset(h.u, p.u) &&
      sameOffset(h.v, p.v),
  )
  return twin ? null : [{ op: 'add_hardware', placement: { ...p, id: makeHardwarePlacementId(), face } }]
}

// One distance in the card's words: "36″ up from the bottom of the door", "centred in the
// thickness". `box`: the board's, whose middle is the thickness's.
function distanceWords(model: Model, door: Door | null, box: { min: Vec3; max: Vec3 }, i: Axis, o: Offset): string {
  const d = inT(o.dist)
  if (i === 2) {
    const ref = referenceOf(model, door, box, 2)
    const at = o.from === 'min' ? ref.min + o.dist : ref.max - o.dist
    if (Math.abs(at - mid(box.min[2], box.max[2])) <= HALF_STEP) return 'centred in the thickness'
    return `${d} from the ${o.from === 'min' ? 'back' : 'front'} of the door`
  }
  if (i === 1) return o.from === 'min' ? `${d} up from the bottom of the door` : `${d} down from the top of the door`
  return `${d} from the ${o.from === 'min' ? 'left' : 'right'} edge of the door`
}

// The hardware card's words (digest §4.6): `sub` the part and face it is on, "On the left stile,
// front face"; `place` its distances, along the part's longer side first, "36″ up from the bottom
// of the door, 2 1/2″ from the left edge of the door."
export function hardwareWords(model: Model, door: Door | null, placementId: string): { sub: string; place: string } {
  const p = model.hardware?.find((h) => h.id === placementId)
  const board = p && model.boards.find((b) => b.id === p.on)
  if (!p || !board) return { sub: '', place: '' }
  const name = (door?.partById[board.id]?.name ?? board.name).toLowerCase()
  const facing = hardwareFacing(model, p)
  if (!facing) return { sub: `On the ${name}`, place: '' }

  const box = door?.partById[board.id]?.box ?? worldAABB(board)
  const [u, v] = ([0, 1, 2] as const).filter((i) => i !== facing.axis)
  const size = (i: Axis) => box.max[i] - box.min[i]
  const both: [Axis, Offset][] = [[u, p.u], [v, p.v]]
  if (size(v) > size(u) + 1e-9) both.reverse()
  const words = both.map(([i, o]) => distanceWords(model, door, box, i, o)).join(', ') + '.'
  return {
    sub: `On the ${name}, ${FACE_WORDS[facing.axis][facing.sign]}`,
    place: words.charAt(0).toUpperCase() + words.slice(1),
  }
}

// A typed distance: the item moved along `axis`, from the same edge as before. Nothing when the
// model doesn't have it.
export function hardwareDistanceOps(model: Model, placementId: string, axis: 'u' | 'v', dist: number): Op[] {
  const p = model.hardware?.find((h) => h.id === placementId)
  if (!p) return []
  const to: Offset = { from: p[axis].from, dist }
  return [{ op: 'update_hardware', id: p.id, patch: axis === 'u' ? { u: to } : { v: to } }]
}

// ── The tray ────────────────────────────────────────────────────────────────

// Whether a hardware type is one a fill places, never the tray (build 2a): a slide (wooden runners
// too), which a drawer is hung on, or a hinge with a concealed hinge's figures, which a door's opening
// hangs. Butt hinges, pulls, knobs and hangers are the tray's. Read as a stored type may be: one build
// 1 stored has no `what`, `slide` or `hinge` (whatOf takes what it is from its kind).
export function fillPlaces(t: HardwareType): boolean {
  const what = whatOf(t)
  return what === 'slide' || what === 'runners' || (t.slide ?? null) !== null || (t.hinge ?? null) !== null
}

// A tray item's two lines (digest §1.6): the name up to its comma, then what follows it ("Flush
// cup pull" + "2″ round"), or where it goes on a door ("Top edge"). `round`: drawn round.
export function trayNote(t: HardwareType): { name: string; note: string; round: boolean } {
  const at = t.name.indexOf(',')
  const name = at < 0 ? t.name : t.name.slice(0, at).trim()
  const rest = at < 0 ? '' : t.name.slice(at + 1).trim()
  return { name, note: PLACE_NOTES.get(t.kind) ?? rest, round: ROUND.has(t.kind) }
}
