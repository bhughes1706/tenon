// FROZEN (build 1, Task 6; moved here from __tests__ in Task 12): a copy of rules/starters/shakerCabinetDoor.ts as it stood
// before Task 11 rebuilt the starters with the layout edits, which is also what the first seeding put on
// the Doors shelf. oldStarters (oldStarters.ts) builds them for the server to recognise an untouched old
// starter, and the tests of Tasks 6, 7 and 10 compare the new edits, and the conversion of old doors,
// against these op lists. Never edit it to follow the live starters.

// The starter Shaker cabinet door (Task 10): a 15 × 30 cherry frame, stub tenons at every rail
// end, one panel in a rect opening. A plain op list, built like the other starters through the
// app's own ops (starters/index.ts).

const piece = (at: 'min' | 'max') => ({ of: 'piece', at })
const edge = (id: string, at: 'min' | 'max') => ({ of: id, at })

const THROUGH_THICKNESS = { rule: 'span', from: piece('min'), to: piece('max') }
const BETWEEN_STILES = { rule: 'span', from: edge('brd_stile_l', 'max'), to: edge('brd_stile_r', 'min') }

const groove = (id: string, edgeName: 'top' | 'bottom') => ({ id, edge: edgeName, depth: 0.375, width: 0.25 })
const GROOVE_LINKS = { 'edge_grooves.0.depth': 'groove_d', 'edge_grooves.0.width': 'groove_w' }

const frameBoard = (board: Record<string, unknown>) => ({
  op: 'add_board',
  board: { species: 'spc_black_cherry', grain: 'x', transform: { pos: [0, 0, 0], rot: [0, 0, 0] }, ...board },
})

// A stub tenon fills the stile's groove: as long as the groove is deep, as thick as it is wide.
const stub = (id: string, stile: string, rail: string) => ({
  op: 'add_joint',
  joint: { id, type: 'mortise_tenon', a: stile, b: rail, params: { stub: true } },
})

export const SHAKER_CABINET_DOOR_OPS: unknown[] = [
  { op: 'set_piece_size', size: [15, 30, 0.75] },

  { op: 'set_number', name: 'stile_w', value: 2.25, label: 'Stile width', group: 'Frame' },
  { op: 'set_number', name: 'top_rail_w', value: 2.25, label: 'Top rail width', group: 'Frame' },
  { op: 'set_number', name: 'bottom_rail_w', value: 2.75, label: 'Bottom rail width', group: 'Frame' },
  { op: 'set_number', name: 'panel_t', value: 0.25, label: 'Panel thickness', group: 'Panels' },
  { op: 'set_number', name: 'groove_d', value: 0.375, label: 'Groove depth', group: 'Panels' },
  { op: 'set_number', name: 'groove_w', value: 0.25, label: 'Groove width', group: 'Panels' },

  frameBoard({
    id: 'brd_stile_l',
    name: 'Left stile',
    dims: { l: 30, w: 2.25, t: 0.75 },
    transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
    edge_grooves: [groove('egv_stile', 'bottom')],
    place: {
      kind: 'axes',
      x: { rule: 'at', mine: 'min', to: piece('min') },
      y: { rule: 'span', from: piece('min'), to: piece('max') },
      z: THROUGH_THICKNESS,
    },
    links: { 'dims.w': 'stile_w', ...GROOVE_LINKS },
  }),
  frameBoard({
    id: 'brd_stile_r',
    name: 'Right stile',
    dims: { l: 30, w: 2.25, t: 0.75 },
    transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
    place: { kind: 'mirror', of: 'brd_stile_l', axis: 'x' },
  }),
  frameBoard({
    id: 'brd_rail_top',
    name: 'Top rail',
    dims: { l: 11.25, w: 2.25, t: 0.75 },
    edge_grooves: [groove('egv_rail_top', 'bottom')],
    place: { kind: 'axes', x: BETWEEN_STILES, y: { rule: 'at', mine: 'max', to: piece('max') }, z: THROUGH_THICKNESS },
    links: { 'dims.w': 'top_rail_w', ...GROOVE_LINKS },
  }),
  frameBoard({
    id: 'brd_rail_bottom',
    name: 'Bottom rail',
    dims: { l: 11.25, w: 2.75, t: 0.75 },
    edge_grooves: [groove('egv_rail_bottom', 'top')],
    place: { kind: 'axes', x: BETWEEN_STILES, y: { rule: 'at', mine: 'min', to: piece('min') }, z: THROUGH_THICKNESS },
    links: { 'dims.w': 'bottom_rail_w', ...GROOVE_LINKS },
  }),

  {
    op: 'add_opening',
    opening: {
      id: 'opn_panel',
      name: 'Panel',
      kind: 'rect',
      plane: 'xy',
      lo: [edge('brd_stile_l', 'max'), edge('brd_rail_bottom', 'max')],
      hi: [edge('brd_stile_r', 'min'), edge('brd_rail_top', 'min')],
    },
  },
  // Turned a quarter so its length, and its grain, run up the door: grain 'x' with rot
  // [0, 0, 90], not grain 'y' (the cut list splits strips and applies widths on `w` whatever
  // the grain). Glued up from 2 strips.
  {
    op: 'add_board',
    board: {
      id: 'brd_panel',
      name: 'Panel',
      kind: 'panel',
      species: 'spc_black_cherry',
      grain: 'x',
      dims: { l: 25, w: 10.5, t: 0.25 },
      transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
      panel_fit: { groove_depth: 0.375, groove_width: 0.25 },
      glue_up: { strips: 2 },
      place: { kind: 'fills', opening: 'opn_panel', fit: 'groove' },
      links: { 'dims.t': 'panel_t', 'panel_fit.groove_depth': 'groove_d', 'panel_fit.groove_width': 'groove_w' },
    },
  },

  stub('jnt_top_l', 'brd_stile_l', 'brd_rail_top'),
  stub('jnt_top_r', 'brd_stile_r', 'brd_rail_top'),
  stub('jnt_bottom_l', 'brd_stile_l', 'brd_rail_bottom'),
  stub('jnt_bottom_r', 'brd_stile_r', 'brd_rail_bottom'),
]
