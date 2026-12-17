// What the engine says about a door's joinery, for the three modules that put it in words: the cut
// list's notes (cutView), the story stick and the close-up's facts. One lookup, so they never
// disagree. Every number is read from jointLayout or from the boards the engine placed; nothing
// here works one out. Pure: no React.

import { jointLayout } from '@tenon/core'
import type { Board, CutlistRow, Model, MortiseTenonParams, MTLayoutSummary } from '@tenon/core'
import type { Door, DoorPart, DoorRail } from './door.js'
import { doorThrough } from './doorOps.js'

// A panel should hold at least this much in each groove at its driest (the engine's own minimum,
// the digest's "needs at least 1/4″").
export const MIN_BEARING = 1 / 4 // in

// The engine's loose-tenon rows are the ones whose note begins "loose tenon:".
export const isLooseRow = (row: CutlistRow): boolean => row.notes[0]?.startsWith('loose tenon:') === true

// A band's height along the rail's width.
export const bandWidth = (band: [number, number]): number => band[1] - band[0]

// The panel groove cut in a board's edge: how wide and how deep.
export function grooveOf(board: Board | undefined): { width: number; depth: number } | null {
  const g = board?.edge_grooves[0]
  return g ? { width: g.width, depth: g.depth } : null
}

// The engine's layout of one end of a rail (or a mullion): its tenon bands, haunch, depth and the
// rest, with the boards and parameters it was laid out from. Each end is its own joint: the two ends
// of a board need not be alike (a rail from a stile into a mullion has the door's tenon at the stile
// and the shorter divider tenon at the mullion), so nothing here reads one end off the other.
export interface RailEnd {
  lay: MTLayoutSummary
  params: MortiseTenonParams
  stile: Board // the part the joint cuts into: a stile, or the rail a mullion goes into
  board: Board // the board laid out
}

// The layout of the low end (a rail's left, a mullion's bottom) of one of a group's boards: the
// first unless `boardId` names another. Null for a butt joint, or when the engine can't lay the
// joint out. Only the low end: boardEnds has both.
export function railEnd(model: Model, door: Door, rail: DoorRail, boardId: string = rail.ids[0]): RailEnd | null {
  const at = rail.ids.indexOf(boardId)
  return jointEnd(model, door, rail.joints[at < 0 ? 0 : at]?.left, boardId)
}

// The layout of the joint `jointId` at one end of `boardId` (the joint's board b): a mullion's top
// end as well as its bottom. Null for a butt joint, a joint the model lacks, or when the engine
// can't lay the joint out.
export function jointEnd(model: Model, door: Door, jointId: string | undefined, boardId: string): RailEnd | null {
  const joint = model.joints.find((j) => j.id === jointId)
  if (!joint || joint.type !== 'mortise_tenon') return null
  const stile = door.partById[joint.a]?.board
  const board = door.partById[boardId]?.board
  if (!stile || !board) return null
  const lay = jointLayout(stile, board, joint.params)
  return lay ? { lay, params: joint.params, stile, board } : null
}

// One end of one of a group's boards: its joint, the part it goes into, and the engine's layout of
// it (null for a butt joint, or one the engine can't lay out).
export interface BoardEnd {
  jointId: string
  into: DoorPart | undefined
  end: RailEnd | null
}

// Both ends of one of a group's boards, each laid out from its own joint: a rail's left end then its
// right, a mullion's bottom then its top. Null when the board is not one of the group's.
export function boardEnds(model: Model, door: Door, group: DoorRail, boardId: string): [BoardEnd, BoardEnd] | null {
  const joints = group.joints[group.ids.indexOf(boardId)]
  if (!joints) return null
  const one = (jointId: string): BoardEnd => {
    const joint = model.joints.find((j) => j.id === jointId)
    return { jointId, into: joint ? door.partById[joint.a] : undefined, end: jointEnd(model, door, jointId, boardId) }
  }
  return [one(joints.left), one(joints.right)]
}

// A board end that goes into a part: the board, its group, and the end.
export interface Entry extends BoardEnd {
  board: DoorPart
  group: DoorRail
}

// Every end of the door's rails and mullions that goes into `partId` (a stile, a mullion, a rail), in
// the door's order: what the part is mortised for.
export function entriesInto(model: Model, door: Door, partId: string): Entry[] {
  const out: Entry[] = []
  for (const group of door.groups) {
    for (const id of group.ids) {
      const board = door.partById[id]
      const ends = board && boardEnds(model, door, group, id)
      for (const e of ends ?? []) if (e.into?.id === partId) out.push({ ...e, board, group })
    }
  }
  return out
}

// Whether an end needs a mortise of its own in the part it goes into: one cut deeper than that part's
// groove. A stub tenon only fills the groove, and a butt joint has nothing to receive; a loose tenon
// is always mortised into both boards.
export const isMortised = (end: RailEnd | null): end is RailEnd =>
  end !== null && !end.lay.stub && (end.lay.loose || end.lay.depth > (grooveOf(end.stile)?.depth ?? 0) + 1e-9)

// How long a haunch (or the stub between double tenons) runs into the stile, as the model states
// it: the joint's own haunch depth, else the depth of the stile's groove it fills. Null when the
// model gives neither: jointLayout has no haunch depth, so the screen leaves the length out rather
// than make one up.
export function haunchDepth(end: RailEnd): number | null {
  return end.params.haunch_depth ?? grooveOf(end.stile)?.depth ?? null
}

// The mortises in the stile, as one: how wide, how deep, or through. From the first rail into the
// stiles that has a tenon of any kind (tenon, double or loose); null when none does. Through is
// the whole door's.
export function mortiseSpec(model: Model, door: Door): { width: number; depth: number; through: boolean } | null {
  const intoStile = (r: DoorRail): boolean => model.joints.find((j) => j.id === r.joints[0]?.left)?.a === door.stileL
  const rail = door.groups.find((r) => (r.kind === 'mt' || r.kind === 'twin' || r.kind === 'loose') && intoStile(r))
  const end = rail && railEnd(model, door, rail)
  return end ? { width: end.lay.tenonThk, depth: end.lay.depth, through: doorThrough(door) } : null
}
