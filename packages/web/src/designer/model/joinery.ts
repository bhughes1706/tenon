// What the engine says about a door's joinery, for the three modules that put it in words: the cut
// list's notes (cutView), the story stick and the close-up's facts. One lookup, so they never
// disagree. Every number is read from jointLayout or from the boards the engine placed; nothing
// here works one out. Pure: no React.

import { jointLayout } from '@tenon/core'
import type { Board, CutlistRow, Model, MortiseTenonParams, MTLayoutSummary } from '@tenon/core'
import type { Door, DoorRail } from './door.js'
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

// The engine's layout of a rail's end: its tenon bands, haunch, depth and the rest, with the
// boards and parameters it was laid out from. The right end is the left's mirror.
export interface RailEnd {
  lay: MTLayoutSummary
  params: MortiseTenonParams
  stile: Board // the stile the joint cuts into
  board: Board // the rail laid out: the source rail, or one of its copies
}

// The layout of the left end of `rail`. `boardId` is the source rail or one of its copies (they
// share the source's joint). Null for a butt joint, or when the engine can't lay the joint out.
export function railEnd(model: Model, door: Door, rail: DoorRail, boardId: string = rail.ids[0]): RailEnd | null {
  const joint = model.joints.find((j) => j.id === rail.joints.left)
  if (!joint || joint.type !== 'mortise_tenon') return null
  const stile = door.partById[joint.a]?.board
  const board = door.partById[boardId]?.board
  if (!stile || !board) return null
  const lay = jointLayout(stile, board, joint.params)
  return lay ? { lay, params: joint.params, stile, board } : null
}

// How long a haunch (or the stub between double tenons) runs into the stile, as the model states
// it: the joint's own haunch depth, else the depth of the stile's groove it fills. Null when the
// model gives neither: jointLayout has no haunch depth, so the screen leaves the length out rather
// than make one up.
export function haunchDepth(end: RailEnd): number | null {
  return end.params.haunch_depth ?? grooveOf(end.stile)?.depth ?? null
}

// The mortises in the stile, as one: how wide, how deep, or through. From the first rail that has
// a tenon of any kind (tenon, double or loose); null when none does. Through is the whole door's.
export function mortiseSpec(model: Model, door: Door): { width: number; depth: number; through: boolean } | null {
  const rail = door.rails.find((r) => r.kind === 'mt' || r.kind === 'twin' || r.kind === 'loose')
  const end = rail && railEnd(model, door, rail)
  return end ? { width: end.lay.tenonThk, depth: end.lay.depth, through: doorThrough(door) } : null
}
