// The stile's story stick (digest §5): every rail into the stiles with the edges it spans and the
// mortises it needs, measured up from the bottom of the stile. The rail edges are the rail boards'
// own extents; the mortises are the tenon bands of the engine's joint layout (jointLayout). A door
// with mullions has a stick for each rail they meet too (build 1, Task 18): every mullion that goes
// into the rail, at either end, with the edges it spans and the mortises it needs, measured along
// from the left edge of the door. Pure: no React. The screen writes the numbers with frac and says
// "None" for a row with no mortises.

import type { Model } from '@tenon/core'
import type { Door } from './door.js'
import { inT } from './inches.js'
import { grooveOf, jointEnd, mortiseSpec, railEnd } from './joinery.js'
import type { RailEnd } from './joinery.js'

export interface StickRow {
  name: string // "Bottom rail", "Middle rail 2", or a mullion's name
  edges: [number, number] // the part's two edges, inches along the stick: up the stile, or along the rail
  mortises: [number, number][] // each mortise's start and end, low to high
}

// What a mullion's joints cut into one rail: the rail (by its name), and the mullions that go into
// it, left to right.
export interface RailStick {
  rail: string // "Bottom rail", "Lock rail"
  note: string
  rows: StickRow[]
}

export interface StoryStick {
  note: string // the stile's stick
  rows: StickRow[] // the rails into the stiles, from the bottom up
  rails: RailStick[] // the rails the mullions go into, from the bottom up; [] for a door with none
}

const MEASURE = 'Inches up from the bottom of each stile.'
const ALONG = 'Inches along from the left edge of the door.'

// A mortise is cut deeper than the groove; a stub tenon only fills the groove, a butt joint has
// nothing to receive. A loose tenon is always mortised into both boards.
const isMortised = (end: RailEnd | null, groove: number): end is RailEnd =>
  end !== null && !end.lay.stub && (end.lay.loose || end.lay.depth > groove + 1e-9)

export function storyStick(model: Model, door: Door): StoryStick {
  if (door.kind !== 'frame') return { note: '', rows: [], rails: [] }
  const stileGroove = grooveOf(door.stileL ? door.partById[door.stileL]?.board : undefined)?.depth ?? 0

  const rows: StickRow[] = []
  for (const rail of door.groups) {
    for (const [i, id] of rail.ids.entries()) {
      const part = door.partById[id]
      // Only a rail into the stiles is on the stile's stick (a rail between mullions isn't).
      if (!part || model.joints.find((j) => j.id === rail.joints[i].left)?.a !== door.stileL) continue
      const end = railEnd(model, door, rail, id)
      rows.push({
        name: part.name,
        edges: [part.box.min[1], part.box.max[1]],
        mortises: isMortised(end, stileGroove) ? end.lay.tenonBands.map((b): [number, number] => [b[0], b[1]]) : [],
      })
    }
  }
  rows.sort((a, b) => a.edges[0] - b.edges[0])

  const mortise = mortiseSpec(model, door)
  const note = mortise
    ? `${MEASURE} Mortises ${inT(mortise.width)} wide, ${mortise.through ? 'through' : `${inT(mortise.depth)} deep`}, centred on the inside edge; the groove fills the rest.`
    : MEASURE
  return { note, rows, rails: railSticks(model, door) }
}

// The mullions along each rail they meet: both ends of every mullion, each on the rail it goes into.
// Measured along from the left edge of the door (the left stile's outside edge).
function railSticks(model: Model, door: Door): RailStick[] {
  const origin = door.stileL ? (door.partById[door.stileL]?.box.min[0] ?? 0) : 0
  const along = (x: number): number => x - origin
  const byRail = new Map<string, { row: StickRow; mortised: RailEnd | null; through: boolean }[]>()
  for (const group of door.groups) {
    if (group.dir !== 'mullions') continue
    for (const [i, id] of group.ids.entries()) {
      const part = door.partById[id]
      if (!part) continue
      for (const jointId of [group.joints[i]?.left, group.joints[i]?.right]) {
        const railId = model.joints.find((j) => j.id === jointId)?.a
        const rail = railId ? door.partById[railId] : undefined
        if (!railId || !rail) continue
        const end = jointEnd(model, door, jointId, id)
        const mortised = isMortised(end, grooveOf(rail.board)?.depth ?? 0) ? end : null
        const rows = byRail.get(railId) ?? []
        rows.push({
          row: {
            name: part.name,
            edges: [along(part.box.min[0]), along(part.box.max[0])],
            mortises: mortised ? mortised.lay.tenonBands.map((b): [number, number] => [along(b[0]), along(b[1])]) : [],
          },
          mortised,
          through: group.through,
        })
        byRail.set(railId, rows)
      }
    }
  }
  return [...byRail.entries()]
    .map(([railId, rows]) => ({ rail: door.partById[railId], rows }))
    .sort((p, q) => p.rail.box.min[1] - q.rail.box.min[1] || p.rail.box.min[0] - q.rail.box.min[0])
    .map(({ rail, rows }) => {
      const first = rows.find((r) => r.mortised)
      const cut = first?.mortised
      return {
        rail: rail.name,
        note: cut
          ? `${ALONG} Mortises ${inT(cut.lay.tenonThk)} wide, ${first.through ? 'through' : `${inT(cut.lay.depth)} deep`}, centred on the edge the mullions meet.`
          : ALONG,
        rows: rows.map((r) => r.row).sort((a, b) => a.edges[0] - b.edges[0]),
      }
    })
}
