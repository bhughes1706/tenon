// The starter hardware types (Task 10; build 2a, Task 6): the tray's items, seeded into the library's
// hardware shelf. Sizes are [u, v, out] along the face's two in-plane world axes in x, y, z order, then
// how far it stands out (rules/hardware.ts): on a door's front, across then up; on its edge,
// up then through the door's thickness. Each carries its own `key`, which a rename keeps, so the
// server can tell a starter from an entry Brian made.
//
// The slide and hinge figures are common practice: check against your own, and the maker's sheet.

import type { HardwareType } from '../schema.js'

// A starter is made fresh each time: nothing in one is shared with another.
const item = (
  key: string,
  name: string,
  kind: HardwareType['kind'],
  what: HardwareType['what'],
  mount: HardwareType['mount'],
  size: HardwareType['size'],
): HardwareType => ({ key, name, kind, what, mount, size, unit_cost: null, supplier: null, slide: null, hinge: null, holes: [] })

// A concealed hinge's counts (2 up to 40″, 3 up to 60″, 4 taller) and the cup it bores; a slide's screws.
const hingeCounts = () => [
  { up_to: 40, count: 2 },
  { up_to: 60, count: 3 },
  { up_to: null, count: 4 },
]
const hingeCup = () => ({ what: 'hinge cup', dia: 1.375, depth: 0.5, note: '35 mm cup' })
const slideScrews = () => ({ what: 'slide screws', dia: 0.15625, depth: 0.5, note: "per the maker's sheet" })

export const STARTER_HARDWARE: HardwareType[] = [
  item('pocket_hanger', 'Pocket door hanger', 'pocket_hanger', 'hanger', 'edge', [3, 1.5, 1.5]),
  item('flush_pull', 'Flush cup pull, 2″ round', 'flush_pull', 'pull', 'face', [2, 2, 0.125]),
  // On the door's edge: 3½″ up it, 1″ through the door's thickness.
  item('edge_pull', 'Edge pull', 'edge_pull', 'pull', 'face', [3.5, 1, 0.125]),
  item('butt_hinge', 'Butt hinge, 3″', 'butt_hinge', 'hinge', 'edge', [3, 1, 0.125]),
  item('knob', 'Knob, 1¼″', 'knob', 'knob', 'face', [1.25, 1.25, 1.125]),
  item('bar_pull', 'Bar pull, 5″', 'bar_pull', 'pull', 'face', [5.5, 0.5, 1.25]),
  // A slide's cost is per drawer: the pair. Its size is its cross-section; its length is one of `lengths`.
  {
    ...item('slide_side_full', 'Side-mount slide, full extension', 'side_slide', 'slide', 'between', [0.5, 1.75, 0.5]),
    unit_cost: 18,
    slide: { side_clear: 0.5, top_clear: 0.5, bottom_clear: 0.5, back_clear: 1, lengths: [10, 12, 14, 16, 18, 20, 22, 24], bottom_recess: null },
    holes: [slideScrews()],
  },
  {
    ...item('slide_under', 'Undermount slide, full extension', 'under_slide', 'slide', 'between', [0.5, 1.75, 0.5]),
    unit_cost: 45,
    slide: { side_clear: 0.3125, top_clear: 0.25, bottom_clear: 0.5, back_clear: 0.25, lengths: [9, 12, 15, 18, 21], bottom_recess: 0.5 },
    holes: [slideScrews()],
  },
  {
    ...item('hinge_ff_half', 'Concealed hinge, face frame, 1/2″ overlay', 'concealed_hinge', 'hinge', 'face', [1.375, 1.375, 0.5]),
    unit_cost: 6,
    hinge: { overlays: [0.5], gap: 0.125, counts: hingeCounts(), from_ends: 3, cup_from_edge: 0.875 },
    holes: [hingeCup()],
  },
  {
    ...item('hinge_inset', 'Concealed hinge, inset', 'concealed_hinge', 'hinge', 'face', [1.375, 1.375, 0.5]),
    unit_cost: 7,
    hinge: { overlays: [0], gap: 0.0625, counts: hingeCounts(), from_ends: 3, cup_from_edge: 0.875 },
    holes: [hingeCup()],
  },
]
