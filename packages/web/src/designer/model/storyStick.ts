// The door's story sticks (digest §5): one for each part the door's rails and mullions are mortised
// into, listing every part that goes into it with the edges it spans and the mortises it needs. The
// edges are the boards' own extents; the mortises are the tenon bands of the engine's layout of each
// joint (jointLayout), every end of a rail or a mullion laid out from its own joint, so no stick reads
// one end, or one stile, off another.
//   - Each stile has its own stick (final review I1: a rail in one column of a mullion goes into one
//     stile only), measured up from the bottom of the stile.
//   - Each mullion that rails go into has one, measured up from the bottom of the door.
//   - Each rail that mullions go into has one (build 1, Task 18), measured along from the left edge
//     of the door.
// Pure: no React. The screen writes the numbers with frac and says "None" for a row with no mortises.

import type { Model } from '@tenon/core'
import type { Door, DoorPart } from './door.js'
import { inT } from './inches.js'
import { entriesInto, isMortised } from './joinery.js'

export interface StickRow {
  name: string // "Bottom rail", "Middle rail 2", or a mullion's name
  edges: [number, number] // the part's two edges, inches along the stick: up the stile or mullion, or along the rail
  mortises: [number, number][] // each mortise's start and end, low to high
}

// One part's stick: the part (by its name), how the stick is measured and cut, and the parts that go
// into it, from the bottom up (or from the left).
export interface Stick {
  part: string // "Left stile", "Mullion", "Top rail"
  note: string
  rows: StickRow[]
}

export interface StoryStick {
  stiles: Stick[] // the left stile's, then the right's: the rails into each, from the bottom up
  mullions: Stick[] // each mullion rails go into, from the left: those rails, from the bottom up; [] for none
  rails: Stick[] // each rail mullions go into, from the bottom up: those mullions, from the left; [] for none
}

const UP_STILE = 'Inches up from the bottom of the stile.'
const UP_DOOR = 'Inches up from the bottom of the door.'
const ALONG = 'Inches along from the left edge of the door.'

export function storyStick(model: Model, door: Door): StoryStick {
  if (door.kind !== 'frame') return { stiles: [], mullions: [], rails: [] }
  // A rail's stick is measured from the left edge of the door (the left stile's outside edge); a
  // stile's and a mullion's in the door's own heights, whose bottom is the stiles'.
  const left = door.stileL ? (door.partById[door.stileL]?.box.min[0] ?? 0) : 0
  const sticks = (parts: DoorPart[], up: boolean, measure: string, centred: string): Stick[] =>
    parts.flatMap((p) => stickOf(model, door, p, up ? 1 : 0, up ? 0 : left, measure, centred) ?? [])

  const stiles = [door.stileL, door.stileR].flatMap((id) => (id && door.partById[id] ? [door.partById[id]] : []))
  const byPlace = (axis: 0 | 1) => (p: DoorPart, q: DoorPart) => p.box.min[axis] - q.box.min[axis] || p.box.min[1 - axis] - q.box.min[1 - axis]
  const mullions = door.parts.filter((p) => p.role === 'mullion').sort(byPlace(0))
  const rails = door.parts.filter((p) => p.role === 'rail').sort(byPlace(1))
  return {
    stiles: sticks(stiles, true, UP_STILE, 'the inside edge; the groove fills the rest'),
    mullions: sticks(mullions, true, UP_DOOR, 'the edge the rails meet'),
    rails: sticks(rails, false, ALONG, 'the edge the mullions meet'),
  }
}

// The stick of one part: every end that goes into it, with its board's edges and the mortises it needs,
// along `axis` (1, up the door; 0, across it) less `origin`. Its note says how the mortises are cut,
// from the first that is (in the door's order). Null for a part nothing goes into.
function stickOf(model: Model, door: Door, part: DoorPart, axis: 0 | 1, origin: number, measure: string, centred: string): Stick | null {
  const entries = entriesInto(model, door, part.id)
  if (entries.length === 0) return null
  const at = (v: number): number => v - origin
  const rows = entries
    .map(
      (e): StickRow => ({
        name: e.board.name,
        edges: [at(e.board.box.min[axis]), at(e.board.box.max[axis])],
        mortises: isMortised(e.end) ? e.end.lay.tenonBands.map((b): [number, number] => [at(b[0]), at(b[1])]) : [],
      }),
    )
    .sort((a, b) => a.edges[0] - b.edges[0])
  const cut = entries.map((e) => e.end).find(isMortised)
  const how = cut && `Mortises ${inT(cut.lay.tenonThk)} wide, ${cut.lay.through ? 'through' : `${inT(cut.lay.depth)} deep`}, centred on ${centred}.`
  return { part: part.name, note: how ? `${measure} ${how}` : measure, rows }
}
