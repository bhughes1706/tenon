// The starter three-panel door (designer part A, Task 10): Brian's 42 × 80 pocket door, now made
// the way he would: one panel in a frame, then its section split by two middle rails. The door's
// width, height and thickness are the piece's size; every frame board spans the piece's thickness
// on z, so the door's one Thickness drives them all. Pinned end to end by
// rules/__tests__/door.golden.test.ts.

import { makeFrameDoorOps, type FrameDoorSpec } from '../blocks/frame.js'
import { splitSection } from '../blocks/split.js'
import type { Build } from './index.js'

// The middle rails are 5″ and the tenon 1/2″ thick, both the piece's own numbers; the tenon length
// is left out, so How I build's rule gives it (3/5 of the stile, 3″).
const SPEC: FrameDoorSpec = {
  name: 'Three-panel door',
  size: [42, 80, 1.75],
  species: 'spc_white_oak',
  numbers: { stile_w: 5, top_rail_w: 5, bottom_rail_w: 10, mid_rail_w: 5, panel_t: 0.5, groove_d: 0.5, groove_w: 0.5, tenon_t: 0.5 },
  joint: 'mt',
}

export function threePanelDoor(b: Build): void {
  b.apply(makeFrameDoorOps(SPEC, b.shop, b.ids))
  b.apply(splitSection(b.model, b.frame.id, b.frame.root.id, 'rails', 2, b.shop, b.ids))
}
