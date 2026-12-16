// FROZEN (build 1, Task 6; moved here from __tests__ in Task 12): a copy of rules/starters/slabDoor.ts as it stood
// before Task 11 rebuilt the starters with the layout edits, which is also what the first seeding put on
// the Doors shelf. oldStarters (oldStarters.ts) builds them for the server to recognise an untouched old
// starter, and the tests of Tasks 6, 7 and 10 compare the new edits, and the conversion of old doors,
// against these op lists. Never edit it to follow the live starters.

// The starter slab door (Task 10): one cherry board filling the 15 × 30 × 3/4 piece box, glued
// up from 3 strips. A plain op list, built like the other starters (starters/index.ts).

// From the piece's min to its max on an axis: the board's size there IS the door's, so a door
// taken from the shelf and resized follows its new size.
const WHOLE_PIECE = { rule: 'span', from: { of: 'piece', at: 'min' }, to: { of: 'piece', at: 'max' } }

export const SLAB_DOOR_OPS: unknown[] = [
  { op: 'set_piece_size', size: [15, 30, 0.75] },
  // Stood on end so its length, and its grain, run up the door. A panel with no panel fit is a
  // glued-up board, not a floating panel: the cut list splits it into its strips.
  {
    op: 'add_board',
    board: {
      id: 'brd_slab',
      name: 'Door',
      kind: 'panel',
      species: 'spc_black_cherry',
      grain: 'x',
      dims: { l: 30, w: 15, t: 0.75 },
      transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
      glue_up: { strips: 3 },
      place: { kind: 'axes', x: WHOLE_PIECE, y: WHOLE_PIECE, z: WHOLE_PIECE },
    },
  },
]
