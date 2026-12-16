// Shared fixtures for the rules tests: the Task 5 frame, and the three-panel door built on it
// (Task 6). Not a test file itself (vitest only runs *.test.ts).

import { BoardSchema, JointSchema, NamedNumberSchema, makeEmptyModel } from '../../index.js'
import type { Board, EdgeGroove, Joint, Model, NumberRule } from '../../index.js'

export const P = (at: 'min' | 'max' | 'mid') => ({ of: 'piece', at })
export const B = (id: string, at: 'min' | 'max' | 'mid') => ({ of: id, at })

export const board = (over: Record<string, unknown>): Board =>
  BoardSchema.parse({
    dims: { l: 10, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    ...over,
  })

export const joint = (over: Record<string, unknown>): Joint =>
  JointSchema.parse({ type: 'mortise_tenon', params: {}, ...over })

export const mt = (id: string, a: string, b: string, params: Record<string, unknown> = { depth: 3 }) =>
  joint({ id, a, b, params })

// A named number as a test writes it; the rule fields are left out unless it follows a rule.
export type Num = { name: string; label: string; value: number; rule?: NumberRule | null; follows?: boolean }

// ── The frame (Task 5) ───────────────────────────────────────────────────────
// Piece 42 × 80 × 1.75. The left stile stands at the piece's left edge, full height, its
// width linked to stile_w; the right stile mirrors it on x; the top rail spans from the left
// stile's right edge to the right stile's left edge, with a 3″ mortise and tenon at each end.

export function frame(stileW = 5, numbers: Num[] = []): Model {
  const m = makeEmptyModel('mdl_frame', 'Frame')
  m.piece = {
    size: [42, 80, 1.75],
    numbers: [{ name: 'stile_w', label: 'Stile width', value: stileW }, ...numbers].map((n) => NamedNumberSchema.parse(n)),
    from: null,
  }
  m.boards.push(
    board({
      id: 'brd_stile_l',
      name: 'Left stile',
      dims: { l: 70, w: 3, t: 1.75 },
      transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
      place: {
        kind: 'axes',
        x: { rule: 'at', mine: 'min', to: P('min') },
        y: { rule: 'span', from: P('min'), to: P('max') },
        z: { rule: 'at', mine: 'min', to: P('min') },
      },
      links: { 'dims.w': 'stile_w' },
    }),
    board({
      id: 'brd_stile_r',
      name: 'Right stile',
      dims: { l: 70, w: 3, t: 1.75 },
      transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
      place: { kind: 'mirror', of: 'brd_stile_l', axis: 'x' },
    }),
    board({
      id: 'brd_rail_top',
      name: 'Top rail',
      dims: { l: 10, w: 5, t: 1.75 },
      place: {
        kind: 'axes',
        x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') },
        y: { rule: 'at', mine: 'max', to: P('max') },
        z: { rule: 'at', mine: 'min', to: P('min') },
      },
    }),
  )
  m.joints.push(mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top'), mt('jnt_top_r', 'brd_stile_r', 'brd_rail_top'))
  return m
}

// ── The three-panel door (Task 6) ────────────────────────────────────────────
// The frame plus a 10″ bottom rail at the piece's bottom, a 5″ middle rail repeating
// `mid_rails` times between the bottom rail's top edge (10) and the top rail's bottom edge
// (75), ½″ × ½″ grooves centred on every inner edge, a mortise and tenon (depth 3, thickness
// linked to tenon_t) at every rail end, and a panel (thickness panel_t) filling the gaps
// between the middle rails, with no `across`: it sits on the groove.

export const groove = (id: string, edge: EdgeGroove['edge'], over: Partial<EdgeGroove> = {}): EdgeGroove => ({
  id,
  edge,
  depth: 0.5,
  width: 0.5,
  offset: 0,
  stopped: false,
  stop_near: null,
  stop_far: null,
  ...over,
})

const railX = { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') }
const back = { rule: 'at', mine: 'min', to: P('min') }

const railJoint = (id: string, stile: string, rail: string) =>
  joint({ id, a: stile, b: rail, params: { depth: 3, thickness: 0.5 }, links: { 'params.thickness': 'tenon_t' } })

export const DOOR_NUMBERS: Num[] = [
  { name: 'mid_rails', label: 'Middle rails', value: 2 },
  { name: 'mid_rail_w', label: 'Middle rail width', value: 5 },
  { name: 'panel_t', label: 'Panel thickness', value: 0.5 },
  { name: 'tenon_t', label: 'Tenon thickness', value: 0.5 },
]

export function door(values: Partial<Record<string, number>> = {}): Model {
  const numbers = DOOR_NUMBERS.map((n) => (values[n.name] === undefined ? n : { ...n, value: values[n.name]! }))
  const m = frame(5, numbers)
  m.boards = m.boards.map((b) => {
    if (b.id === 'brd_stile_l') return { ...b, edge_grooves: [groove('egv_stile', 'bottom')] }
    if (b.id === 'brd_rail_top') return { ...b, edge_grooves: [groove('egv_top', 'bottom')] }
    return b
  })
  m.boards.push(
    board({
      id: 'brd_rail_bot',
      name: 'Bottom rail',
      dims: { l: 10, w: 10, t: 1.75 },
      edge_grooves: [groove('egv_bot', 'top')],
      place: { kind: 'axes', x: railX, y: { rule: 'at', mine: 'min', to: P('min') }, z: back },
    }),
    board({
      id: 'brd_rail_mid',
      name: 'Middle rail',
      dims: { l: 10, w: 5, t: 1.75 },
      edge_grooves: [groove('egv_mid_t', 'top'), groove('egv_mid_b', 'bottom')],
      place: {
        kind: 'axes',
        x: railX,
        y: { rule: 'repeat', count: 2, from: B('brd_rail_bot', 'max'), to: B('brd_rail_top', 'min') },
        z: back,
      },
      links: { 'place.y.count': 'mid_rails', 'dims.w': 'mid_rail_w' },
    }),
    board({
      id: 'brd_panel',
      name: 'Panel',
      kind: 'panel',
      dims: { l: 10, w: 10, t: 0.5 },
      panel_fit: { groove_depth: 0.5, groove_width: 0.5 },
      place: { kind: 'fills', opening: 'opn_gaps', fit: 'groove' },
      links: { 'dims.t': 'panel_t' },
    }),
  )
  m.joints = [
    railJoint('jnt_top_l', 'brd_stile_l', 'brd_rail_top'),
    railJoint('jnt_top_r', 'brd_stile_r', 'brd_rail_top'),
    railJoint('jnt_bot_l', 'brd_stile_l', 'brd_rail_bot'),
    railJoint('jnt_bot_r', 'brd_stile_r', 'brd_rail_bot'),
    railJoint('jnt_mid_l', 'brd_stile_l', 'brd_rail_mid'),
    railJoint('jnt_mid_r', 'brd_stile_r', 'brd_rail_mid'),
  ]
  m.openings.push({ id: 'opn_gaps', name: 'Panels', kind: 'repeat_gaps', of: 'brd_rail_mid' })
  return m
}

// ── Lookups ──────────────────────────────────────────────────────────────────

export const get = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}

export const setBoard = (m: Model, id: string, patch: Partial<Board>): Model => {
  m.boards = m.boards.map((x) => (x.id === id ? { ...x, ...patch } : x))
  return m
}

export const setJoint = (m: Model, id: string, j: Joint): Model => {
  m.joints = m.joints.map((x) => (x.id === id ? j : x))
  return m
}

export const setNumber = (m: Model, name: string, value: number): Model => {
  if (!m.piece) throw new Error('no piece')
  m.piece = { ...m.piece, numbers: m.piece.numbers.map((n) => (n.name === name ? { ...n, value } : n)) }
  return m
}
