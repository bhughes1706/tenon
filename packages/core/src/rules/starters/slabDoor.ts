// The starter slab door (Task 10): one cherry board filling the 15 × 30 × 3/4 piece box, glued up
// from 3 strips, and the slab block that names it. Built, like the others, with the layout edit
// that makes a slab (starters/index.ts).

import { makeSlabDoorOps } from '../blocks/frame.js'
import type { Build } from './index.js'

export function slabDoor(b: Build): void {
  b.apply(makeSlabDoorOps({ name: 'Slab door', size: [15, 30, 0.75], species: 'spc_black_cherry', strips: 3 }, b.ids))
}
