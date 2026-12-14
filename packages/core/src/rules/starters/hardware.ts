// The starter hardware types (Task 10): the tray's items, seeded into the library's hardware
// shelf. Sizes are [u, v, out]: across and up the face it sits on, then how far it stands out.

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
  item('Edge pull', 'edge_pull', [1, 3.5, 0.125]),
  item('Butt hinge, 3″', 'butt_hinge', [3, 1, 0.125]),
  item('Knob, 1¼″', 'knob', [1.25, 1.25, 1.125]),
  item('Bar pull, 5″', 'bar_pull', [5.5, 0.5, 1.25]),
]
