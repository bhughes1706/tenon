// The starter Shaker cabinet door (Task 10): a 15 × 30 cherry frame, stub tenons at every rail
// end, one panel. Built, like the others, with the layout edit that makes a door (starters/index.ts).

import { makeFrameDoorOps, type FrameDoorSpec } from '../blocks/frame.js'
import type { Build, StarterSpec } from './build.js'

// A cherry cabinet door with the Shaker numbers, `name` and `size` its own: 2 1/4″ stiles and top
// rail, a 2 3/4″ bottom rail, a 1/4″ panel in a 3/8″ deep, 1/4″ wide groove. Stub tenons fill the
// groove, so a cabinet door has no tenon numbers. The other cabinet starters (layouts.ts) start
// from it.
export const shakerSpec = (name: string, size: [number, number, number]): FrameDoorSpec => ({
  name,
  size,
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
})

export function shakerCabinetDoor(b: Build): void {
  b.apply(makeFrameDoorOps(shakerSpec('Shaker cabinet door', [15, 30, 0.75]), b.shop, b.ids))
}

// The starter as the Doors shelf and the built-in sources both build it (starters/build.ts).
export const shakerStarter: StarterSpec = {
  key: 'shaker',
  id: 'mdl_shaker_cabinet_door',
  name: 'Shaker cabinet door',
  file: 'shakerCabinetDoor.ts',
  build: shakerCabinetDoor,
}
