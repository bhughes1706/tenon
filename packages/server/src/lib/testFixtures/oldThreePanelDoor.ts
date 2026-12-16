// FROZEN (build 1, Task 12): the three-panel door as the server stored it before the block records
// (document version 2), made from the same op list core's conversion tests keep
// (core rules/blocks/__tests__/legacy/threePanelDoor.ts). Test input only: Task 12's tests put it in
// the models, model_snapshots and library_items tables as an old database held it, then check the
// server converts it at start. Never edit it to follow the live starters.

import { applyOps, makeEmptyModel, validateOps } from '@tenon/core'
import type { Model } from '@tenon/core'

// The starter three-panel door (designer part A, Task 10): Brian's 42 × 80 pocket door, as the
// plain op list a person or Claude could send. It is data: the library is built with the app's
// own ops (validateOps + applyOps, starters/index.ts), so the starter can never hold anything
// an op couldn't make.
//
// The door's width, height and thickness are the piece's size. Every frame board spans the
// piece's thickness on z, so the door's one Thickness drives them all; the rest follows the
// named numbers below. Pinned end to end by rules/__tests__/door.golden.test.ts.

const piece = (at: 'min' | 'max') => ({ of: 'piece', at })
const edge = (id: string, at: 'min' | 'max') => ({ of: id, at })

const THROUGH_THICKNESS = { rule: 'span', from: piece('min'), to: piece('max') }
const BETWEEN_STILES = { rule: 'span', from: edge('brd_stile_l', 'max'), to: edge('brd_stile_r', 'min') }

// A panel groove centred on a board's edge; its depth and width follow groove_d and groove_w
// (the board's links name it by its index).
const groove = (id: string, edgeName: 'top' | 'bottom') => ({ id, edge: edgeName, depth: 0.5, width: 0.5 })
const grooveLinks = (index: number) => ({
  [`edge_grooves.${index}.depth`]: 'groove_d',
  [`edge_grooves.${index}.width`]: 'groove_w',
})

const frameBoard = (board: Record<string, unknown>) => ({
  op: 'add_board',
  board: { species: 'spc_white_oak', grain: 'x', transform: { pos: [0, 0, 0], rot: [0, 0, 0] }, ...board },
})

// A mortise and tenon at a rail's end: its length and thickness follow tenon_len and tenon_t.
const railEnd = (id: string, stile: string, rail: string, params: Record<string, unknown>) => ({
  op: 'add_joint',
  joint: {
    id,
    type: 'mortise_tenon',
    a: stile,
    b: rail,
    params: { depth: 3, thickness: 0.5, ...params },
    links: { 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' },
  },
})

export const THREE_PANEL_DOOR_OPS: unknown[] = [
  { op: 'set_piece_size', size: [42, 80, 1.75] },

  { op: 'set_number', name: 'stile_w', value: 5, label: 'Stile width', group: 'Frame' },
  { op: 'set_number', name: 'top_rail_w', value: 5, label: 'Top rail width', group: 'Frame' },
  { op: 'set_number', name: 'bottom_rail_w', value: 10, label: 'Bottom rail width', group: 'Frame' },
  { op: 'set_number', name: 'mid_rails', value: 2, label: 'Middle rails', group: 'Frame' },
  { op: 'set_number', name: 'mid_rail_w', value: 5, label: 'Middle rail width', group: 'Frame' },
  { op: 'set_number', name: 'panel_t', value: 0.5, label: 'Panel thickness', group: 'Panels' },
  { op: 'set_number', name: 'groove_d', value: 0.5, label: 'Groove depth', group: 'Panels' },
  { op: 'set_number', name: 'groove_w', value: 0.5, label: 'Groove width', group: 'Panels' },
  { op: 'set_number', name: 'tenon_len', value: 3, label: 'Tenon length', group: 'Joints' },
  { op: 'set_number', name: 'tenon_t', value: 0.5, label: 'Tenon thickness', group: 'Joints' },

  // Stood on end (its length up the door), at the piece's left edge, full height; the groove is
  // on its inner edge (local bottom = world +x).
  frameBoard({
    id: 'brd_stile_l',
    name: 'Left stile',
    dims: { l: 80, w: 5, t: 1.75 },
    transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
    edge_grooves: [groove('egv_stile', 'bottom')],
    place: {
      kind: 'axes',
      x: { rule: 'at', mine: 'min', to: piece('min') },
      y: { rule: 'span', from: piece('min'), to: piece('max') },
      z: THROUGH_THICKNESS,
    },
    links: { 'dims.w': 'stile_w', ...grooveLinks(0) },
  }),
  // The left stile reflected across the door's middle; its groove comes with it, facing in.
  frameBoard({
    id: 'brd_stile_r',
    name: 'Right stile',
    dims: { l: 80, w: 5, t: 1.75 },
    transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
    place: { kind: 'mirror', of: 'brd_stile_l', axis: 'x' },
  }),
  frameBoard({
    id: 'brd_rail_top',
    name: 'Top rail',
    dims: { l: 38, w: 5, t: 1.75 },
    edge_grooves: [groove('egv_rail_top', 'bottom')],
    place: { kind: 'axes', x: BETWEEN_STILES, y: { rule: 'at', mine: 'max', to: piece('max') }, z: THROUGH_THICKNESS },
    links: { 'dims.w': 'top_rail_w', ...grooveLinks(0) },
  }),
  frameBoard({
    id: 'brd_rail_bottom',
    name: 'Bottom rail',
    dims: { l: 38, w: 10, t: 1.75 },
    edge_grooves: [groove('egv_rail_bottom', 'top')],
    place: { kind: 'axes', x: BETWEEN_STILES, y: { rule: 'at', mine: 'min', to: piece('min') }, z: THROUGH_THICKNESS },
    links: { 'dims.w': 'bottom_rail_w', ...grooveLinks(0) },
  }),
  // Repeats mid_rails times between the bottom rail's top edge and the top rail's bottom edge.
  frameBoard({
    id: 'brd_rail_mid',
    name: 'Middle rail',
    dims: { l: 38, w: 5, t: 1.75 },
    edge_grooves: [groove('egv_rail_mid_top', 'top'), groove('egv_rail_mid_bottom', 'bottom')],
    place: {
      kind: 'axes',
      x: BETWEEN_STILES,
      y: { rule: 'repeat', count: 2, from: edge('brd_rail_bottom', 'max'), to: edge('brd_rail_top', 'min') },
      z: THROUGH_THICKNESS,
    },
    links: { 'dims.w': 'mid_rail_w', 'place.y.count': 'mid_rails', ...grooveLinks(0), ...grooveLinks(1) },
  }),

  // The gaps around the middle rails: one panel in each.
  { op: 'add_opening', opening: { id: 'opn_gaps', name: 'Panels', kind: 'repeat_gaps', of: 'brd_rail_mid' } },
  // Grain across the door, glued up from 4 strips; it sits on the frame's groove (no `across`),
  // and the rules size it to its opening (the cut list adds the grooves and leaves out the
  // movement).
  {
    op: 'add_board',
    board: {
      id: 'brd_panel',
      name: 'Panel',
      kind: 'panel',
      species: 'spc_white_oak',
      grain: 'x',
      dims: { l: 32, w: 18, t: 0.5 },
      transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      panel_fit: { groove_depth: 0.5, groove_width: 0.5 },
      glue_up: { strips: 4 },
      place: { kind: 'fills', opening: 'opn_gaps', fit: 'groove' },
      links: { 'dims.t': 'panel_t', 'panel_fit.groove_depth': 'groove_d', 'panel_fit.groove_width': 'groove_w' },
    },
  },

  // Haunched tenons at the top and bottom rails, where the haunch fills the stile's groove at
  // its end (double tenons in the wide bottom rail); the middle rails meet the stiles away from
  // their ends, so they have no haunch.
  railEnd('jnt_top_l', 'brd_stile_l', 'brd_rail_top', { haunch: 'square' }),
  railEnd('jnt_top_r', 'brd_stile_r', 'brd_rail_top', { haunch: 'square' }),
  railEnd('jnt_bottom_l', 'brd_stile_l', 'brd_rail_bottom', { haunch: 'square', twin: true }),
  railEnd('jnt_bottom_r', 'brd_stile_r', 'brd_rail_bottom', { haunch: 'square', twin: true }),
  railEnd('jnt_mid_l', 'brd_stile_l', 'brd_rail_mid', { haunch: 'none' }),
  railEnd('jnt_mid_r', 'brd_stile_r', 'brd_rail_mid', { haunch: 'none' }),
]

// ── As an old database held it ───────────────────────────────────────────────

// The door as a models row held it at document version 2: evaluated (so with its rules' copies),
// at revision `rev`.
export function oldThreePanelDoor(id: string, rev = 0): Model {
  const empty = makeEmptyModel(id, 'Pocket door')
  const checked = validateOps(THREE_PANEL_DOOR_OPS, empty)
  if (!checked.ok) throw new Error(`the old three-panel door's ops were refused: ${checked.errors.join(' | ')}`)
  const m = applyOps(empty, checked.ops).model
  return { ...m, rev, doc_version: 2 }
}

// As a library item kept it: the rules' copies left out (evaluation makes them again).
export function oldShelvedDoor(id: string): Model {
  const m = oldThreePanelDoor(id)
  return {
    ...m,
    boards: m.boards.filter((b) => !b.generated),
    joints: m.joints.filter((j) => !j.generated),
  }
}
