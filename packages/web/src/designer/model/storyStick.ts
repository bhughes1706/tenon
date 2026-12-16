// The stile's story stick (digest §5): every rail into the stiles with the edges it spans and the
// mortises it needs, measured up from the bottom of the stile. The rail edges are the rail boards'
// own extents; the mortises are the tenon bands of the engine's joint layout (jointLayout). Pure:
// no React. The screen writes the numbers with frac and says "None" for a row with no mortises.

import type { Model } from '@tenon/core'
import type { Door } from './door.js'
import { inT } from './inches.js'
import { grooveOf, mortiseSpec, railEnd } from './joinery.js'

export interface StickRow {
  name: string // "Bottom rail", "Middle rail 2"
  edges: [number, number] // the rail's bottom and top edge, inches up the stile
  mortises: [number, number][] // each mortise's bottom and top, low to high
}

const MEASURE = 'Inches up from the bottom of each stile.'

export function storyStick(model: Model, door: Door): { note: string; rows: StickRow[] } {
  if (door.kind !== 'frame') return { note: '', rows: [] }
  const stileGroove = grooveOf(door.stileL ? door.partById[door.stileL]?.board : undefined)?.depth ?? 0

  const rows: StickRow[] = []
  for (const rail of door.groups) {
    for (const [i, id] of rail.ids.entries()) {
      const part = door.partById[id]
      // Only a rail into the stiles is on the stile's stick (a rail between mullions isn't).
      if (!part || model.joints.find((j) => j.id === rail.joints[i].left)?.a !== door.stileL) continue
      const end = railEnd(model, door, rail, id)
      // A mortise is cut deeper than the groove; a stub tenon only fills the groove, a butt joint
      // has nothing to receive. A loose tenon is always mortised into both boards.
      const mortised = end !== null && !end.lay.stub && (end.lay.loose || end.lay.depth > stileGroove + 1e-9)
      rows.push({
        name: part.name,
        edges: [part.box.min[1], part.box.max[1]],
        mortises: mortised ? end.lay.tenonBands.map((b): [number, number] => [b[0], b[1]]) : [],
      })
    }
  }
  rows.sort((a, b) => a.edges[0] - b.edges[0])

  const mortise = mortiseSpec(model, door)
  const note = mortise
    ? `${MEASURE} Mortises ${inT(mortise.width)} wide, ${mortise.through ? 'through' : `${inT(mortise.depth)} deep`}, centred on the inside edge; the groove fills the rest.`
    : MEASURE
  return { note, rows }
}
