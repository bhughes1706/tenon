// The starter hardware types (Task 10): the tray's items, seeded into the library's hardware
// shelf. Sizes are [u, v, out] along the face's two in-plane world axes in x, y, z order, then
// how far it stands out (rules/hardware.ts): on a door's front, across then up; on its edge,
// up then through the door's thickness.

import type { HardwareType } from '../schema.js'

const item = (name: string, kind: HardwareType['kind'], size: HardwareType['size']): HardwareType => ({
  name,
  kind,
  size,
  unit_cost: null,
  supplier: null,
})

export const STARTER_HARDWARE: HardwareType[] = [
  item('Pocket door hanger', 'pocket_hanger', [3, 1.5, 1.5]),
  item('Flush cup pull, 2″ round', 'flush_pull', [2, 2, 0.125]),
  // On the door's edge: 3½″ up it, 1″ through the door's thickness.
  item('Edge pull', 'edge_pull', [3.5, 1, 0.125]),
  item('Butt hinge, 3″', 'butt_hinge', [3, 1, 0.125]),
  item('Knob, 1¼″', 'knob', [1.25, 1.25, 1.125]),
  item('Bar pull, 5″', 'bar_pull', [5.5, 0.5, 1.25]),
]
