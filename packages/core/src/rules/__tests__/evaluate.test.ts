import { describe, it, expect } from 'vitest'
import { buildStarterPieces, evaluateRules, makeEmptyModel, recomputeWarnings, validateOps, worldAABB } from '../../index.js'
import type { Board, Model, RuleError, RuleErrorCode } from '../../index.js'
import { grooveFacing } from '../../geometry/jointLayout.js'
import { B, P, board, door, frame, get, joint, mt, setBoard, setJoint, setNumber } from './fixtures.js'

// The frame fixture (fixtures.ts): piece 42 × 80 × 1.75, a left stile at the piece's left
// edge with its width linked to stile_w, a right stile mirroring it, and a top rail spanning
// between them with a 3″ mortise and tenon at each end. The door fixture adds a bottom rail,
// a repeating middle rail, grooves and a panel filling the gaps (Task 6).

const xExtent = (m: Model, id: string) => {
  const box = worldAABB(get(m, id))
  return [box.min[0], box.max[0]]
}
const codes = (errors: RuleError[]) => errors.map((e) => e.code)

// A block placed at the left of another board (for the cycle test).
const block = (id: string, name: string, against: string) =>
  board({
    id,
    name,
    dims: { l: 2, w: 2, t: 1 },
    place: {
      kind: 'axes',
      x: { rule: 'at', mine: 'min', to: B(against, 'max') },
      y: { rule: 'at', mine: 'min', to: P('min') },
      z: { rule: 'at', mine: 'min', to: P('min') },
    },
  })

// ── Every refusal this task can produce, by scenario ──────────────────────────
// Task 6 adds its own scenarios to this table.

const SCENARIOS: { name: string; code: RuleErrorCode; build: () => Model }[] = [
  { name: 'no piece', code: 'RULE_NO_PIECE', build: () => ({ ...frame(), piece: null }) },
  {
    name: 'unknown number on a board',
    code: 'RULE_UNKNOWN_NUMBER',
    build: () => setBoard(frame(), 'brd_stile_l', { links: { 'dims.w': 'stile_width' } }),
  },
  {
    name: 'unknown number on a joint',
    code: 'RULE_UNKNOWN_NUMBER',
    build: () => setJoint(frame(), 'jnt_top_l', joint({ id: 'jnt_top_l', a: 'brd_stile_l', b: 'brd_rail_top', params: { depth: 3 }, links: { 'params.depth': 'tenon_len' } })),
  },
  {
    name: 'a path that is not a link',
    code: 'RULE_BAD_LINK',
    build: () => setBoard(frame(), 'brd_stile_l', { links: { 'dims.w': 'stile_w', 'transform.pos.0': 'stile_w' } }),
  },
  {
    name: 'a linked value the joint cannot take',
    code: 'RULE_BAD_LINK',
    build: () =>
      setJoint(
        frame(5, [{ name: 'tenon_len', label: 'Tenon length', value: -1 }]),
        'jnt_top_l',
        joint({ id: 'jnt_top_l', a: 'brd_stile_l', b: 'brd_rail_top', params: { depth: 3 }, links: { 'params.depth': 'tenon_len' } }),
      ),
  },
  {
    name: 'a count that is not a whole number',
    code: 'RULE_BAD_COUNT',
    build: () => {
      const m = frame(5, [{ name: 'mid_rails', label: 'Middle rails', value: 0 }])
      m.boards.push(
        board({
          id: 'brd_rail_mid',
          name: 'Middle rail',
          place: {
            kind: 'axes',
            x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') },
            y: { rule: 'repeat', count: 2, from: P('min'), to: B('brd_rail_top', 'min') },
            z: { rule: 'at', mine: 'min', to: P('min') },
          },
          links: { 'place.y.count': 'mid_rails' },
        }),
      )
      return m
    },
  },
  {
    name: 'an anchor that does not exist',
    code: 'RULE_UNKNOWN_ANCHOR',
    build: () =>
      setBoard(frame(), 'brd_rail_top', {
        place: {
          kind: 'axes',
          x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_gone', 'min'), extend: [0, 0] },
          y: { rule: 'at', mine: 'max', to: P('max'), offset: 0 },
          z: { rule: 'at', mine: 'min', to: P('min'), offset: 0 },
        },
      }),
  },
  {
    name: 'a mirror of a board that does not exist',
    code: 'RULE_UNKNOWN_ANCHOR',
    build: () => setBoard(frame(), 'brd_stile_r', { place: { kind: 'mirror', of: 'brd_gone', axis: 'x', about: null } }),
  },
  {
    name: 'a ruled board turned off square',
    code: 'RULE_NOT_AXIS_ALIGNED',
    build: () => setBoard(frame(), 'brd_rail_top', { transform: { pos: [0, 0, 0], rot: [0, 0, 30] } }),
  },
  {
    name: 'an anchor turned off square',
    code: 'RULE_NOT_AXIS_ALIGNED',
    build: () => {
      const m = frame()
      m.boards.push(board({ id: 'brd_brace', name: 'Corner brace', transform: { pos: [10, 10, 0], rot: [0, 0, 30] } }))
      m.boards.push(block('brd_a', 'Block A', 'brd_brace'))
      return m
    },
  },
  {
    name: 'a cycle',
    code: 'RULE_CYCLE',
    build: () => {
      const m = frame()
      m.boards.push(block('brd_a', 'Block A', 'brd_b'), block('brd_b', 'Block B', 'brd_a'))
      return m
    },
  },
  { name: 'an impossible span', code: 'RULE_SPAN_TOO_SHORT', build: () => frame(22) },
  {
    name: 'a tenon with no length',
    code: 'RULE_TENON_DEPTH_MISSING',
    build: () => setJoint(frame(), 'jnt_top_l', mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top', {})),
  },
  {
    name: 'a blind tenon through the stile',
    code: 'RULE_TENON_TOO_LONG',
    build: () => setJoint(frame(), 'jnt_top_l', mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top', { depth: 5 })),
  },
  {
    name: 'a loose tenon through the stile',
    code: 'RULE_TENON_TOO_LONG',
    build: () => setJoint(frame(), 'jnt_top_l', mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top', { loose: true, depth: 5 })),
  },
  {
    name: 'a groove as deep as the stile is wide',
    code: 'RULE_GROOVE_TOO_DEEP',
    build: () =>
      setBoard(frame(), 'brd_stile_l', {
        edge_grooves: [{ id: 'egv_l', edge: 'bottom', depth: 5, width: 0.25, offset: 0, stopped: false, stop_near: null, stop_far: null }],
      }),
  },
  {
    name: 'a joint type with no hidden length',
    code: 'RULE_SPAN_JOINT_UNSUPPORTED',
    build: () => setJoint(frame(), 'jnt_top_l', joint({ id: 'jnt_top_l', type: 'bridle', a: 'brd_stile_l', b: 'brd_rail_top' })),
  },
  {
    name: 'two joints at one end',
    code: 'RULE_SPAN_JOINT_UNSUPPORTED',
    build: () => {
      const m = frame()
      m.joints.push(joint({ id: 'jnt_top_l2', type: 'butt', a: 'brd_stile_l', b: 'brd_rail_top' }))
      return m
    },
  },
  {
    name: 'a stub with no groove',
    code: 'RULE_STUB_NO_GROOVE',
    build: () => setJoint(frame(), 'jnt_top_l', mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top', { stub: true })),
  },
  // ── Task 6: repeats, openings, fills (the door fixture) ──
  {
    name: 'a count of 0 written straight into a hand-built document',
    code: 'RULE_BAD_COUNT',
    build: () => {
      const m = door()
      const mid = get(m, 'brd_rail_mid')
      if (mid.place?.kind === 'axes' && mid.place.y.rule === 'repeat') mid.place.y.count = 0
      mid.links = { 'dims.w': 'mid_rail_w' }
      return m
    },
  },
  {
    name: 'a repeat with no span across it',
    code: 'RULE_REPEAT_NEEDS_SPAN',
    build: () =>
      setBoard(door(), 'brd_rail_mid', {
        place: {
          kind: 'axes',
          x: { rule: 'at', mine: 'min', to: B('brd_stile_l', 'max'), offset: 0 },
          y: { rule: 'repeat', count: 2, from: B('brd_rail_bot', 'max'), to: B('brd_rail_top', 'min') },
          z: { rule: 'at', mine: 'min', to: P('min'), offset: 0 },
        },
      }),
  },
  {
    name: 'a repeat along two axes',
    code: 'RULE_REPEAT_NEEDS_SPAN',
    build: () =>
      setBoard(door(), 'brd_rail_mid', {
        place: {
          kind: 'axes',
          x: { rule: 'repeat', count: 2, from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') },
          y: { rule: 'repeat', count: 2, from: B('brd_rail_bot', 'max'), to: B('brd_rail_top', 'min') },
          z: { rule: 'at', mine: 'min', to: P('min'), offset: 0 },
        },
        links: { 'dims.w': 'mid_rail_w' },
      }),
  },
  {
    name: 'a repeat through its own thickness with spans on both other axes',
    code: 'RULE_REPEAT_NEEDS_SPAN',
    build: () =>
      setBoard(door(), 'brd_rail_mid', {
        place: {
          kind: 'axes',
          x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min'), extend: [0, 0] },
          y: { rule: 'span', from: B('brd_rail_bot', 'max'), to: B('brd_rail_top', 'min'), extend: [0, 0] },
          z: { rule: 'repeat', count: 2, from: P('min'), to: P('max') },
        },
        links: {},
      }),
  },
  { name: 'a repeat with no room for its copies', code: 'RULE_SPAN_TOO_SHORT', build: () => door({ mid_rails: 20 }) },
  { name: 'too many copies', code: 'RULE_TOO_MANY_BOARDS', build: () => door({ mid_rails: 60 }) },
  {
    name: 'an opening with no room',
    code: 'RULE_OPENING_EMPTY',
    build: () => {
      const m = door()
      m.openings.push({
        id: 'opn_rect',
        name: 'Upside down',
        kind: 'rect',
        plane: 'xy',
        lo: [B('brd_stile_l', 'max'), B('brd_rail_top', 'min')],
        hi: [B('brd_stile_r', 'min'), B('brd_rail_bot', 'max')],
        rabbet: null,
      })
      return setBoard(m, 'brd_panel', { place: { kind: 'fills', opening: 'opn_rect', fit: 'groove' } })
    },
  },
  {
    name: 'the gaps of a board that does not repeat',
    code: 'RULE_OPENING_EMPTY',
    build: () => {
      const m = door()
      m.openings = [{ id: 'opn_gaps', name: 'Panels', kind: 'repeat_gaps', of: 'brd_rail_top' }]
      return m
    },
  },
  {
    name: 'an opening against a board that does not exist',
    code: 'RULE_UNKNOWN_ANCHOR',
    build: () => {
      const m = door()
      m.openings.push({
        id: 'opn_rect',
        name: 'Lost',
        kind: 'rect',
        plane: 'xy',
        lo: [B('brd_gone', 'max'), B('brd_rail_bot', 'max')],
        hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
        rabbet: null,
      })
      return setBoard(m, 'brd_panel', { place: { kind: 'fills', opening: 'opn_rect', fit: 'groove' } })
    },
  },
  {
    name: 'a panel filling an opening that does not exist',
    code: 'RULE_UNKNOWN_ANCHOR',
    build: () => setBoard(door(), 'brd_panel', { place: { kind: 'fills', opening: 'opn_gone', fit: 'groove' } }),
  },
  {
    name: 'a board that fills an opening with no panel fit',
    code: 'RULE_FILL_NEEDS_PANEL_FIT',
    build: () => setBoard(door(), 'brd_panel', { panel_fit: null }),
  },
  {
    name: 'a plain board that fills an opening',
    code: 'RULE_FILL_NEEDS_PANEL_FIT',
    build: () => setBoard(door(), 'brd_panel', { kind: 'board' }),
  },
  { name: 'a panel that would stand proud', code: 'RULE_PANEL_PROUD', build: () => door({ panel_t: 1.25 }) },
  {
    name: 'a panel turned on its edge in its opening',
    code: 'RULE_NOT_AXIS_ALIGNED',
    build: () => setBoard(door(), 'brd_panel', { transform: { pos: [0, 0, 0], rot: [90, 0, 0] } }),
  },
  {
    name: 'a panel turned off square',
    code: 'RULE_NOT_AXIS_ALIGNED',
    build: () => setBoard(door(), 'brd_panel', { transform: { pos: [0, 0, 0], rot: [0, 0, 30] } }),
  },
  {
    name: 'a panel with no groove to sit in',
    code: 'RULE_FILL_NO_GROOVE',
    build: () => {
      const m = door()
      m.boards = m.boards.map((b) => ({ ...b, edge_grooves: [] }))
      return m
    },
  },
  {
    name: 'a panel repeating across its opening',
    code: 'RULE_REPEAT_NEEDS_SPAN',
    build: () =>
      setBoard(door(), 'brd_panel', {
        place: { kind: 'fills', opening: 'opn_gaps', fit: 'groove', across: { rule: 'repeat', count: 2, from: P('min'), to: P('max') } },
      }),
  },
]

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('evaluateRules', () => {
  it('stiles land at the piece edges', () => {
    const r = evaluateRules(frame())
    expect(r.errors).toEqual([])
    const [l0, l1] = xExtent(r.model, 'brd_stile_l')
    expect(l0).toBeCloseTo(0, 9)
    expect(l1).toBeCloseTo(5, 9)
    const [r0, r1] = xExtent(r.model, 'brd_stile_r')
    expect(r0).toBeCloseTo(37, 9)
    expect(r1).toBeCloseTo(42, 9)
    // full height, at the back of the piece
    const box = worldAABB(get(r.model, 'brd_stile_l'))
    expect(box.min[1]).toBeCloseTo(0, 9)
    expect(box.max[1]).toBeCloseTo(80, 9)
    expect(box.min[2]).toBeCloseTo(0, 9)
    expect(box.max[2]).toBeCloseTo(1.75, 9)
    expect(get(r.model, 'brd_stile_l').dims).toEqual({ l: 80, w: 5, t: 1.75 })
  })

  it('a span between stiles includes both tenons', () => {
    const r = evaluateRules(frame())
    const rail = get(r.model, 'brd_rail_top')
    expect(rail.dims.l).toBeCloseTo(38, 9)
    const [x0, x1] = xExtent(r.model, 'brd_rail_top')
    expect(x0).toBeCloseTo(2, 9)
    expect(x1).toBeCloseTo(40, 9)
    const box = worldAABB(rail)
    expect(box.min[1]).toBeCloseTo(75, 9)
    expect(box.max[1]).toBeCloseTo(80, 9)
    expect(rail.transform.rot).toEqual([0, 0, 0]) // rotations are never changed
  })

  it("explain gives the rail's sum", () => {
    const r = evaluateRules(frame())
    const x = r.explain['brd_rail_top'].x
    expect(x?.rule).toBe('span')
    expect(x?.value).toBeCloseTo(38, 9)
    const terms = x?.terms ?? []
    expect(terms).toHaveLength(4)
    expect(terms[0]).toMatchObject({ kind: 'anchor', board: 'brd_stile_l', at: 'max' })
    expect(terms[1]).toMatchObject({ kind: 'anchor', board: 'brd_stile_r', at: 'min' })
    expect(terms[0].value).toBeCloseTo(5, 9)
    expect(terms[1].value).toBeCloseTo(37, 9)
    expect(terms[2]).toEqual({ kind: 'engagement', joint: 'jnt_top_l', end: 'lo', value: 3 })
    expect(terms[3]).toEqual({ kind: 'engagement', joint: 'jnt_top_r', end: 'hi', value: 3 })
    // the stiles explain their own edges: the left stile sits at the piece's left edge
    expect(r.explain['brd_stile_l'].x).toEqual({
      rule: 'at',
      value: 0,
      terms: [{ kind: 'piece', axis: 'x', at: 'min', value: 0 }],
    })
    expect(r.explain['brd_stile_l'].y?.rule).toBe('span')
    expect(r.explain['brd_stile_r'].x?.rule).toBe('mirror')
    expect(r.explain['brd_stile_r'].x?.value).toBeCloseTo(39.5, 9)
  })

  it('mirror swaps the groove side', () => {
    const m = setBoard(frame(), 'brd_stile_l', {
      edge_grooves: [{ id: 'egv_l', edge: 'bottom', depth: 0.5, width: 0.25, offset: 0, stopped: false, stop_near: null, stop_far: null }],
    })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(get(r.model, 'brd_stile_l').edge_grooves[0].edge).toBe('bottom')
    const right = get(r.model, 'brd_stile_r')
    expect(right.edge_grooves).toHaveLength(1)
    expect(right.edge_grooves[0].edge).toBe('top')
    expect(right.dims).toEqual({ l: 80, w: 5, t: 1.75 })
    expect(right.transform.rot).toEqual([0, 0, 90])
    // both grooves face the rail (the door's inside)
    const rail = get(r.model, 'brd_rail_top')
    expect(grooveFacing(get(r.model, 'brd_stile_l'), rail)?.id).toBe('egv_l')
    expect(grooveFacing(right, rail)?.id).toBe('egv_l')
  })

  it('a rail mirrored on y keeps its groove facing the panel', () => {
    const m = setBoard(frame(), 'brd_rail_top', {
      edge_grooves: [{ id: 'egv_t', edge: 'bottom', depth: 0.5, width: 0.25, offset: 0.125, stopped: true, stop_near: 1, stop_far: 2 }],
    })
    m.boards.push(board({ id: 'brd_rail_bot', name: 'Bottom rail', place: { kind: 'mirror', of: 'brd_rail_top', axis: 'y' } }))
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    const bottom = get(r.model, 'brd_rail_bot')
    const box = worldAABB(bottom)
    expect(box.min[1]).toBeCloseTo(0, 9)
    expect(box.max[1]).toBeCloseTo(5, 9)
    expect(bottom.dims.l).toBe(38)
    // the long edges swap; the groove's run ends and its place across the thickness don't
    expect(bottom.edge_grooves[0]).toMatchObject({ edge: 'top', offset: 0.125, stop_near: 1, stop_far: 2 })
  })

  it('changing the number moves everything', () => {
    const r = evaluateRules(frame(4))
    expect(r.errors).toEqual([])
    expect(get(r.model, 'brd_rail_top').dims.l).toBeCloseTo(40, 9)
    const [r0] = xExtent(r.model, 'brd_stile_r')
    expect(r0).toBeCloseTo(38, 9)
  })

  it('cycles are refused', () => {
    const m = frame()
    m.boards.push(block('brd_a', 'Block A', 'brd_b'), block('brd_b', 'Block B', 'brd_a'))
    const r = evaluateRules(m)
    expect(codes(r.errors)).toEqual(['RULE_CYCLE'])
    const e = r.errors[0]
    expect([...(e.boards ?? [])].sort()).toEqual(['brd_a', 'brd_b'])
    expect(e.msg).toContain('Block A')
    expect(e.msg).toContain('Block B')
    // the rest of the frame still evaluates
    expect(get(r.model, 'brd_rail_top').dims.l).toBeCloseTo(38, 9)
  })

  it('impossible span is refused', () => {
    const r = evaluateRules(frame(22))
    expect(codes(r.errors)).toEqual(['RULE_SPAN_TOO_SHORT'])
    const e = r.errors[0]
    expect(e.boards).toEqual(['brd_rail_top', 'brd_stile_l', 'brd_stile_r'])
    for (const name of ['Top rail', 'Left stile', 'Right stile']) expect(e.msg).toContain(name)
    expect(e.msg).toContain('22″')
    expect(e.msg).toContain('20″')
    for (const b of r.model.boards) {
      for (const v of [b.dims.l, b.dims.w, b.dims.t]) {
        expect(Number.isFinite(v)).toBe(true)
        expect(v).toBeGreaterThan(0)
      }
      for (const v of b.transform.pos) expect(Number.isFinite(v)).toBe(true)
    }
    // the rail is left as it was
    expect(get(r.model, 'brd_rail_top').dims).toEqual({ l: 10, w: 5, t: 1.75 })
  })

  it('a groove as deep as the stile is refused', () => {
    const m = setBoard(frame(), 'brd_stile_l', {
      edge_grooves: [{ id: 'egv_l', edge: 'bottom', depth: 5, width: 0.25, offset: 0, stopped: false, stop_near: null, stop_far: null }],
    })
    const r = evaluateRules(m)
    expect(codes(r.errors)).toEqual(['RULE_GROOVE_TOO_DEEP'])
    expect(r.errors[0].boards).toEqual(['brd_stile_l'])
    expect(r.errors[0].msg).toContain('Left stile')
    expect(r.errors[0].msg).toContain('4 31/32″') // the largest depth that fits
  })

  it('evaluating twice changes nothing', () => {
    const once = evaluateRules(frame())
    const twice = evaluateRules(once.model)
    expect(twice).toEqual(once)
    // and with a stub tenon into a groove
    const stub = setBoard(
      setJoint(frame(), 'jnt_top_l', mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top', { stub: true })),
      'brd_stile_l',
      { edge_grooves: [{ id: 'egv_l', edge: 'bottom', depth: 0.5, width: 0.25, offset: 0, stopped: false, stop_near: null, stop_far: null }] },
    )
    const s1 = evaluateRules(stub)
    expect(s1.errors).toEqual([])
    expect(get(s1.model, 'brd_rail_top').dims.l).toBeCloseTo(32 + 0.5 + 3, 9)
    expect(evaluateRules(s1.model)).toEqual(s1)
  })

  it('the input is never mutated', () => {
    const m = frame()
    const before = JSON.stringify(m)
    evaluateRules(m)
    expect(JSON.stringify(m)).toBe(before)
  })

  it('free boards are untouched', () => {
    const m = frame()
    const free = board({
      id: 'brd_free',
      name: 'Loose shelf',
      dims: { l: 12.3, w: 4.1, t: 0.7 },
      transform: { pos: [101.25, -3.5, 7.125], rot: [0, 30, 0] },
    })
    m.boards.push(free)
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(get(r.model, 'brd_free').dims).toEqual(free.dims)
    expect(get(r.model, 'brd_free').transform).toEqual(free.transform)
    expect(r.explain['brd_free']).toBeUndefined()

    // a v1 document (no piece, no rules) evaluates to an equal model with no errors
    const v1 = makeEmptyModel('mdl_v1', 'Old')
    v1.doc_version = 1
    v1.boards.push(free, board({ id: 'brd_two', name: 'Two', transform: { pos: [1, 2, 3], rot: [90, 0, 0] } }))
    v1.joints.push(joint({ id: 'jnt_v1', a: 'brd_free', b: 'brd_two', params: { depth: 1 } }))
    const rv = evaluateRules(v1)
    expect(rv.errors).toEqual([])
    expect(rv.model).toEqual(v1)
    expect(rv.explain).toEqual({})
  })

  it('a linked offset moves an at-board and shows in explain', () => {
    const m = frame(5, [{ name: 'inset', label: 'Inset', value: 0.25 }])
    m.boards.push(
      board({
        id: 'brd_cleat',
        name: 'Cleat',
        dims: { l: 2, w: 1, t: 0.5 },
        place: {
          kind: 'axes',
          x: { rule: 'at', mine: 'min', to: B('brd_stile_l', 'max'), offset: 1 },
          y: { rule: 'at', mine: 'mid', to: P('mid') },
          z: { rule: 'at', mine: 'max', to: P('max') },
        },
        links: { 'place.x.offset': 'inset' },
      }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    const box = worldAABB(get(r.model, 'brd_cleat'))
    expect(box.min[0]).toBeCloseTo(5.25, 9)
    expect(box.max[0]).toBeCloseTo(7.25, 9)
    expect((box.min[1] + box.max[1]) / 2).toBeCloseTo(40, 9)
    expect(box.max[2]).toBeCloseTo(1.75, 9)
    const x = r.explain['brd_cleat'].x
    expect(x?.rule).toBe('at')
    expect(x?.value).toBeCloseTo(5.25, 9)
    expect(x?.terms[0]).toMatchObject({ kind: 'anchor', board: 'brd_stile_l', at: 'max' })
    expect(x?.terms[1]).toEqual({ kind: 'number', name: 'inset', value: 0.25 })
  })

  it('a missing piece is told once per board, and its dependents wait', () => {
    const r = evaluateRules({ ...frame(), piece: null })
    // stile_w has nowhere to come from, and the left stile has nothing to stand against
    expect(codes(r.errors)).toEqual(['RULE_UNKNOWN_NUMBER', 'RULE_NO_PIECE'])
    expect(r.errors.every((e) => e.boards?.[0] === 'brd_stile_l')).toBe(true)
  })

  it('a board whose link fails holds back the parts that depend on it', () => {
    const m = setBoard(frame(), 'brd_stile_l', { links: { 'dims.w': 'stile_width' } })
    const r = evaluateRules(m)
    // only the cause: no follow-on tenon errors against the stile's old 3″ width
    expect(codes(r.errors)).toEqual(['RULE_UNKNOWN_NUMBER'])
    expect(get(r.model, 'brd_stile_r').transform).toEqual(get(m, 'brd_stile_r').transform)
    expect(get(r.model, 'brd_rail_top').dims).toEqual(get(m, 'brd_rail_top').dims)
  })

  it('generated copies are stripped; with no repeat, no joint is added or reordered', () => {
    const m = frame()
    m.boards.push({ ...get(m, 'brd_rail_top'), id: 'brd_rail_top__1', name: 'Top rail 2', place: null, generated: { from: 'brd_rail_top', index: 1 } })
    m.joints.push({ ...mt('jnt_top_l__1', 'brd_stile_l', 'brd_rail_top__1'), generated: { from: 'jnt_top_l', index: 1 } })
    const r = evaluateRules(m)
    expect(r.model.boards.map((b) => b.id)).toEqual(['brd_stile_l', 'brd_stile_r', 'brd_rail_top'])
    expect(r.model.joints.map((j) => j.id)).toEqual(['jnt_top_l', 'jnt_top_r'])
  })

  for (const s of SCENARIOS) {
    it(`refuses ${s.name} with ${s.code}`, () => {
      const r = evaluateRules(s.build())
      expect(codes(r.errors)).toContain(s.code)
      for (const b of r.model.boards) {
        for (const v of [b.dims.l, b.dims.w, b.dims.t]) expect(v > 0 && Number.isFinite(v)).toBe(true)
        for (const v of b.transform.pos) expect(Number.isFinite(v)).toBe(true)
      }
    })
  }

  it('every rule error names a part and says what to change', () => {
    let seen = 0
    for (const s of SCENARIOS) {
      const m = s.build()
      const names = new Map(m.boards.map((b) => [b.id, b.name]))
      const jointBoards = new Map(m.joints.map((j) => [j.id, [j.a, j.b]]))
      for (const e of evaluateRules(m).errors) {
        seen++
        const where = `${s.name}: ${e.code}: ${e.msg}`
        expect((e.boards ?? []).length + (e.joints ?? []).length, where).toBeGreaterThan(0)
        for (const id of e.boards ?? []) expect(e.msg, where).toContain(names.get(id) ?? `<missing ${id}>`)
        for (const id of e.joints ?? []) {
          for (const b of jointBoards.get(id) ?? [`<missing ${id}>`]) expect(e.msg, where).toContain(names.get(b) ?? b)
        }
        expect(e.msg, where).toMatch(/\b(Make|Set|Use|Remove|Keep|Add)\b/)
      }
    }
    expect(seen).toBeGreaterThanOrEqual(SCENARIOS.length)
  })
})

// ── Task 6: repeats, openings and the panels that fill them ───────────────────

describe('evaluateRules: repeats, openings and fills', () => {
  const copiesOf = (m: Model, id: string) => m.boards.filter((b) => b.generated?.from === id)
  const panels = (m: Model) => m.boards.filter((b) => b.id === 'brd_panel' || b.generated?.from === 'brd_panel')
  const extentOn = (b: Board, i: 0 | 1 | 2) => {
    const box = worldAABB(b)
    return [box.min[i], box.max[i]]
  }
  const finite = (m: Model) => {
    for (const b of m.boards) {
      for (const v of [b.dims.l, b.dims.w, b.dims.t]) expect(v > 0 && Number.isFinite(v)).toBe(true)
      for (const v of b.transform.pos) expect(Number.isFinite(v)).toBe(true)
    }
  }

  it('repeat makes copies and joints', () => {
    const r = evaluateRules(door())
    expect(r.errors).toEqual([])
    const src = get(r.model, 'brd_rail_mid')
    const copies = copiesOf(r.model, 'brd_rail_mid')
    expect(copies.map((b) => b.id)).toEqual(['brd_rail_mid__1'])
    const copy = copies[0]
    expect(copy.name).toBe('Middle rail 2')
    expect(copy.generated).toEqual({ from: 'brd_rail_mid', index: 1 })
    // the source is position 0, nearest `from`; the copy is the next one up
    expect(src.transform.pos[1]).toBeCloseTo(10 + 55 / 3 + 2.5, 9)
    expect(copy.transform.pos[1]).toBeCloseTo(54.1667, 4)
    // every other field is the evaluated source's
    expect({ ...copy, id: src.id, name: src.name, generated: null, transform: src.transform }).toEqual(src)
    expect(copy.transform.rot).toEqual(src.transform.rot)

    const generated = r.model.joints.filter((j) => j.generated)
    expect(generated).toHaveLength(2)
    expect(generated[0]).toMatchObject({ id: 'jnt_mid_l__1', a: 'brd_stile_l', b: 'brd_rail_mid__1', generated: { from: 'jnt_mid_l', index: 1 } })
    expect(generated[1]).toMatchObject({ id: 'jnt_mid_r__1', a: 'brd_stile_r', b: 'brd_rail_mid__1', generated: { from: 'jnt_mid_r', index: 1 } })
    expect(generated[0].params).toEqual(r.model.joints.find((j) => j.id === 'jnt_mid_l')!.params)

    // each copy sits right after its source
    expect(r.model.boards.map((b) => b.id)).toEqual([
      'brd_stile_l', 'brd_stile_r', 'brd_rail_top', 'brd_rail_bot', 'brd_rail_mid', 'brd_rail_mid__1',
      'brd_panel', 'brd_panel__1', 'brd_panel__2',
    ])
    expect(r.model.joints.map((j) => j.id)).toEqual([
      'jnt_top_l', 'jnt_top_r', 'jnt_bot_l', 'jnt_bot_r', 'jnt_mid_l', 'jnt_mid_l__1', 'jnt_mid_r', 'jnt_mid_r__1',
    ])
  })

  it('a copy is the same rail: its length has both tenons', () => {
    const r = evaluateRules(door())
    for (const id of ['brd_rail_mid', 'brd_rail_mid__1']) {
      expect(get(r.model, id).dims).toEqual({ l: 38, w: 5, t: 1.75 })
      const [x0, x1] = extentOn(get(r.model, id), 0)
      expect(x0).toBeCloseTo(2, 9)
      expect(x1).toBeCloseTo(40, 9)
    }
    // the copy's explain names its own joints
    const x = r.explain['brd_rail_mid__1'].x
    expect(x?.terms.filter((t) => t.kind === 'engagement').map((t) => t.kind === 'engagement' && t.joint)).toEqual(['jnt_mid_l__1', 'jnt_mid_r__1'])
  })

  it("explain gives the gaps' sum", () => {
    const r = evaluateRules(door())
    const gapSum = [
      { kind: 'anchor', board: 'brd_rail_bot', at: 'max', value: 10 },
      { kind: 'anchor', board: 'brd_rail_top', at: 'min', value: 75 },
      { kind: 'gap', count: 2, value: 10 },
      { kind: 'gap', count: 3, value: 55 / 3 },
    ]
    // (75 − 10 − 2 × 5) ÷ 3
    expect(r.explain['brd_rail_mid'].y).toEqual({ rule: 'repeat', value: 55 / 3, terms: gapSum })
    for (const id of ['brd_panel', 'brd_panel__1', 'brd_panel__2']) {
      expect(r.explain[id].y).toEqual({ rule: 'fills', value: 55 / 3, terms: gapSum })
      expect(r.explain[id].x).toEqual({
        rule: 'fills',
        value: 32,
        terms: [
          { kind: 'anchor', board: 'brd_stile_l', at: 'max', value: 5 },
          { kind: 'anchor', board: 'brd_stile_r', at: 'min', value: 37 },
        ],
      })
    }
    // the terms add up to the size
    expect((75 - 10 - 10) / 3).toBe(r.explain['brd_panel'].y?.value)
    expect(get(r.model, 'brd_panel').dims.w).toBe(r.explain['brd_panel'].y?.value)
  })

  it('a panel fills every gap', () => {
    const r = evaluateRules(door())
    expect(r.errors).toEqual([])
    const ps = panels(r.model)
    expect(ps.map((b) => b.name)).toEqual(['Panel', 'Panel 2', 'Panel 3'])
    expect(ps.filter((b) => b.generated)).toHaveLength(2)
    expect(ps[2].generated).toEqual({ from: 'brd_panel', index: 2 })
    const ys = [
      [10, 10 + 55 / 3],
      [100 / 3, 155 / 3],
      [170 / 3, 75],
    ]
    ps.forEach((p, k) => {
      expect(p.dims.l).toBe(32) // unrotated: its length runs across the door
      expect(p.dims.w).toBeCloseTo(55 / 3, 4)
      expect(p.dims.t).toBe(0.5)
      const [x0, x1] = extentOn(p, 0)
      expect(x0).toBeCloseTo(5, 9)
      expect(x1).toBeCloseTo(37, 9)
      const [y0, y1] = extentOn(p, 1)
      expect(y0).toBeCloseTo(ys[k][0], 9)
      expect(y1).toBeCloseTo(ys[k][1], 9)
    })
    // panels have no joints, so none are copied for them
    expect(r.model.joints.filter((j) => j.generated?.from && !j.id.startsWith('jnt_mid'))).toEqual([])
  })

  it('the panel sits on the groove', () => {
    const half = evaluateRules(door({ panel_t: 0.5 }))
    expect(half.errors).toEqual([])
    for (const p of panels(half.model)) expect(extentOn(p, 2)).toEqual([0.625, 1.125])

    // thicker than the groove: its back face on the groove's back wall, the front rabbeted
    const thick = evaluateRules(door({ panel_t: 0.75 }))
    expect(thick.errors).toEqual([])
    for (const p of panels(thick.model)) expect(extentOn(p, 2)).toEqual([0.625, 1.375])

    const proud = evaluateRules(door({ panel_t: 1.25 }))
    expect(codes(proud.errors)).toEqual(['RULE_PANEL_PROUD'])
    const e = proud.errors[0]
    expect(e.msg).toContain('A 1 1/4″ panel would stand 1/8″ proud of the door\'s front')
    expect(e.msg).toContain('Make the panel 1 1/8″ or thinner, or move the groove back')
    expect(e.msg).toContain('Panel')
    expect(e.boards?.[0]).toBe('brd_panel')
    finite(proud.model)
    expect(copiesOf(proud.model, 'brd_panel')).toEqual([]) // a refused panel makes no copies
  })

  it('the groove is found off-centre too', () => {
    const m = door()
    m.boards = m.boards.map((b) => ({ ...b, edge_grooves: b.edge_grooves.map((g) => ({ ...g, offset: 0.25 })) }))
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    // the left stile's local z is world z, so +¼″ moves the groove toward the front
    for (const p of panels(r.model)) expect(extentOn(p, 2)).toEqual([0.875, 1.375])
  })

  it("a frame that also spans the door's thickness repeats across its width", () => {
    // Task 10's door: every frame board's z spans the piece, so the middle rail spans x and z;
    // the span across the repeat is the one not along its thickness (x).
    const m = door()
    m.boards = m.boards.map((b) =>
      b.place?.kind === 'axes' ? { ...b, place: { ...b.place, z: { rule: 'span', from: P('min'), to: P('max'), extend: [0, 0] } } } : b,
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(copiesOf(r.model, 'brd_rail_mid')).toHaveLength(1)
    const ps = panels(r.model)
    expect(ps).toHaveLength(3)
    for (const p of ps) {
      expect(p.dims.l).toBe(32)
      expect(p.dims.w).toBeCloseTo(55 / 3, 9)
      expect(extentOn(p, 2)).toEqual([0.625, 1.125])
    }
    expect(r.explain['brd_rail_mid'].z?.rule).toBe('span')
  })

  it('a panel turned a quarter fills with its length up the opening', () => {
    // One panel in a rect opening (the Shaker door's way): unrotated, its length runs across;
    // turned [0, 0, 90], its length runs up and its width across.
    const oneRect = (rot: [number, number, number]) => {
      const m = door()
      m.boards = m.boards.filter((b) => b.id !== 'brd_rail_mid')
      m.joints = m.joints.filter((j) => !j.id.startsWith('jnt_mid'))
      m.openings = [
        {
          id: 'opn_rect',
          name: 'Panel opening',
          kind: 'rect',
          plane: 'xy',
          lo: [B('brd_stile_l', 'max'), B('brd_rail_bot', 'max')],
          hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
          rabbet: null,
        },
      ]
      return setBoard(m, 'brd_panel', {
        transform: { pos: [0, 0, 0], rot },
        place: { kind: 'fills', opening: 'opn_rect', fit: 'groove' },
      })
    }
    const flat = evaluateRules(oneRect([0, 0, 0]))
    expect(flat.errors).toEqual([])
    expect(get(flat.model, 'brd_panel').dims).toEqual({ l: 32, w: 65, t: 0.5 })
    expect(copiesOf(flat.model, 'brd_panel')).toEqual([])

    const up = evaluateRules(oneRect([0, 0, 90]))
    expect(up.errors).toEqual([])
    const p = get(up.model, 'brd_panel')
    expect(p.dims).toEqual({ l: 65, w: 32, t: 0.5 })
    expect(p.transform.rot).toEqual([0, 0, 90])
    expect(extentOn(p, 0).map((v) => Math.round(v * 1e9) / 1e9)).toEqual([5, 37])
    expect(extentOn(p, 1).map((v) => Math.round(v * 1e9) / 1e9)).toEqual([10, 75])
    expect(extentOn(p, 2)).toEqual([0.625, 1.125])
    expect(up.explain['brd_panel'].y?.value).toBe(65)
    expect(up.explain['brd_panel'].x?.value).toBe(32)
    expect(recomputeWarnings(up.model).map((w) => w.code)).not.toContain('UNRESOLVED_COLLISION')
  })

  it('an across rule places the panel instead of the groove', () => {
    const m = setBoard(door(), 'brd_panel', {
      place: { kind: 'fills', opening: 'opn_gaps', fit: 'groove', across: { rule: 'at', mine: 'max', to: P('max'), offset: -0.25 } },
    })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    for (const p of panels(r.model)) expect(extentOn(p, 2)).toEqual([1, 1.5])
    expect(r.explain['brd_panel'].z?.rule).toBe('at')
  })

  it('count 3 adds a fourth panel; back to 2 removes it', () => {
    const three = evaluateRules(door({ mid_rails: 3 }))
    expect(three.errors).toEqual([])
    expect(panels(three.model)).toHaveLength(4)
    expect(copiesOf(three.model, 'brd_rail_mid')).toHaveLength(2)
    expect(three.model.joints.filter((j) => j.generated)).toHaveLength(4)
    for (const p of panels(three.model)) expect(p.dims.w).toBeCloseTo(12.5, 9) // (65 − 15) ÷ 4

    const two = evaluateRules(setNumber(three.model, 'mid_rails', 2))
    expect(two.errors).toEqual([])
    expect(panels(two.model)).toHaveLength(3)
    expect(copiesOf(two.model, 'brd_rail_mid')).toHaveLength(1)
    expect(two.model.joints.filter((j) => j.generated)).toHaveLength(2)
    const fresh = evaluateRules(door())
    expect(two.model.boards).toEqual(fresh.model.boards)
    expect(two.model.joints).toEqual(fresh.model.joints)
    expect(two.explain).toEqual(fresh.explain)
  })

  it('count through a named number', () => {
    const m = door()
    expect(get(m, 'brd_rail_mid').links['place.y.count']).toBe('mid_rails')
    const r = evaluateRules(setNumber(m, 'mid_rails', 3))
    expect(r.errors).toEqual([])
    expect(panels(r.model)).toHaveLength(4)
    // one middle rail: two panels
    const one = evaluateRules(door({ mid_rails: 1 }))
    expect(one.errors).toEqual([])
    expect(copiesOf(one.model, 'brd_rail_mid')).toEqual([])
    expect(panels(one.model)).toHaveLength(2)
    for (const p of panels(one.model)) expect(p.dims.w).toBeCloseTo(30, 9)
  })

  it('bad counts are refused', () => {
    for (const value of [0, -1, 1.5]) {
      const r = evaluateRules(door({ mid_rails: value }))
      expect(codes(r.errors), String(value)).toEqual(['RULE_BAD_COUNT'])
      expect(r.errors[0].msg).toContain('to have a single panel, remove the middle rail')
      expect(r.errors[0].msg).toContain('Middle rail')
      expect(r.errors[0].boards).toEqual(['brd_rail_mid'])
      finite(r.model)
    }
    // and written straight into the document (a hand-built one the schema never saw)
    const direct = SCENARIOS.find((s) => s.name.startsWith('a count of 0 written straight'))!.build()
    const r = evaluateRules(direct)
    expect(codes(r.errors)).toEqual(['RULE_BAD_COUNT'])
    expect(r.errors[0].msg).toContain('to have a single panel, remove the middle rail')
    finite(r.model)
  })

  it('too many copies are refused', () => {
    const r = evaluateRules(door({ mid_rails: 60 }))
    expect(codes(r.errors)).toEqual(['RULE_TOO_MANY_BOARDS'])
    const e = r.errors[0]
    expect(e.boards).toEqual(['brd_rail_mid'])
    expect(e.msg).toContain('Middle rail')
    expect(e.msg).toContain('125') // 6 parts + 59 rail copies + 60 panel copies
    expect(e.msg).toContain('47 or fewer') // 6 + 46 + 47 = 99
    expect(r.model.boards).toHaveLength(6) // nothing was copied
    finite(r.model)
    // the largest count that fits does fit, and one more doesn't
    expect(evaluateRules(door({ mid_rails: 47, mid_rail_w: 1 })).errors).toEqual([])
    expect(codes(evaluateRules(door({ mid_rails: 48, mid_rail_w: 1 })).errors)).toEqual(['RULE_TOO_MANY_BOARDS'])
  })

  it('too many of the piece’s own boards are refused, with no part to blame', () => {
    // Real boards count too (each divider of a split is its own board, not a copy): the frame's 3
    // and 98 more make 101, with no repeat to blame.
    const m = frame()
    for (let i = 0; i < 98; i++) {
      m.boards.push(board({ id: `brd_free_${i}`, name: 'Loose shelf', transform: { pos: [100 + 2 * i, 0, 0], rot: [0, 0, 0] } }))
    }
    const r = evaluateRules(m)
    expect(codes(r.errors)).toEqual(['RULE_TOO_MANY_BOARDS'])
    expect(r.errors[0].boards).toBeUndefined()
    expect(r.errors[0].msg).toBe(
      'This piece has 101 parts, more than the 100 a piece can have. Use fewer parts, or build it as several pieces.',
    )
    // Every board still evaluates (the rails between the stiles too); one fewer is fine.
    expect(r.model.boards).toHaveLength(101)
    expect(get(r.model, 'brd_rail_top').dims.l).toBe(get(evaluateRules(frame()).model, 'brd_rail_top').dims.l)
    finite(r.model)
    m.boards.pop()
    expect(evaluateRules(m).errors).toEqual([])
  })

  it('a 100-board model evaluates quickly', () => {
    const m = door({ mid_rails: 47, mid_rail_w: 1 })
    m.boards.push(board({ id: 'brd_free', name: 'Loose shelf', transform: { pos: [100, 0, 0], rot: [0, 0, 0] } }))
    evaluateRules(m) // warm up
    const t0 = performance.now()
    const r = evaluateRules(m)
    const ms = performance.now() - t0
    expect(r.errors).toEqual([])
    expect(r.model.boards).toHaveLength(100)
    expect(r.model.joints.length).toBeLessThanOrEqual(200)
    expect(ms).toBeLessThan(500)
  })

  it('no collisions in the evaluated door', () => {
    for (const midRails of [1, 2, 3]) {
      const r = evaluateRules(door({ mid_rails: midRails }))
      expect(r.errors).toEqual([])
      const warnings = recomputeWarnings(r.model).map((w) => w.code)
      expect(warnings, String(midRails)).not.toContain('UNRESOLVED_COLLISION')
      expect(warnings, String(midRails)).not.toContain('JOINT_PRECONDITION_FAILED')
    }
  })

  it('evaluating twice changes nothing, with a repeat and fills', () => {
    const once = evaluateRules(door())
    expect(once.errors).toEqual([])
    expect(evaluateRules(once.model)).toEqual(once)
    const thick = evaluateRules(door({ panel_t: 0.75, mid_rails: 3 }))
    expect(evaluateRules(thick.model)).toEqual(thick)
  })

  it('the input is never mutated', () => {
    const m = door()
    const before = JSON.stringify(m)
    evaluateRules(m)
    expect(JSON.stringify(m)).toBe(before)
  })

  it('a board anchored to a repeated board anchors to the source', () => {
    const m = door()
    m.boards.push(
      board({
        id: 'brd_cleat',
        name: 'Cleat',
        dims: { l: 2, w: 1, t: 0.5 },
        place: {
          kind: 'axes',
          x: { rule: 'at', mine: 'min', to: P('min') },
          y: { rule: 'at', mine: 'min', to: B('brd_rail_mid', 'max') },
          z: { rule: 'at', mine: 'min', to: P('max') },
        },
      }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(extentOn(get(r.model, 'brd_cleat'), 1)[0]).toBeCloseTo(10 + 55 / 3 + 5, 9)
  })
})

// ── Final review: a joint hides length only along the span board's length ──────

describe('hidden lengths lie along the span board’s length (spec §5.2)', () => {
  const zOf = (b: Board) => {
    const box = worldAABB(b)
    return [box.min[2], box.max[2]]
  }
  const expectZ = (b: Board, lo: number, hi: number) => {
    const [z0, z1] = zOf(b)
    expect(z0).toBeCloseTo(lo, 9)
    expect(z1).toBeCloseTo(hi, 9)
  }
  // The frame's top rail, its thickness spanning the left stile's back face to its front face
  // ("flush with the stile"), with a `tenonLen` mortise and tenon at each end.
  const flushWithStile = (tenonLen: number): Model => {
    const m = frame()
    m.joints = m.joints.map((j) => mt(j.id, j.a, j.b, { depth: tenonLen }))
    return setBoard(m, 'brd_rail_top', {
      place: {
        kind: 'axes',
        x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min'), extend: [0, 0] },
        y: { rule: 'at', mine: 'max', to: P('max'), offset: 0 },
        z: { rule: 'span', from: B('brd_stile_l', 'min'), to: B('brd_stile_l', 'max'), extend: [0, 0] },
      },
    })
  }

  for (const tenonLen of [1.25, 3]) {
    it(`a z span against the stile is the stile's thickness, with no tenon in it (tenon ${tenonLen}″)`, () => {
      const r = evaluateRules(flushWithStile(tenonLen))
      expect(r.errors).toEqual([]) // a 3″ tenon is not "too long" for the stile's 1 3/4″ thickness
      const rail = get(r.model, 'brd_rail_top')
      expect(rail.dims.t).toBe(1.75)
      expectZ(rail, 0, 1.75)
      expect(r.explain['brd_rail_top'].z?.terms.map((t) => t.kind)).toEqual(['anchor', 'anchor'])
      // along its length the tenons still count: 32 between the stiles + one at each end
      expect(rail.dims.l).toBeCloseTo(32 + 2 * tenonLen, 9)
      expect(r.explain['brd_rail_top'].x?.terms.filter((t) => t.kind === 'engagement')).toHaveLength(2)
    })
  }

  it('the x-span rail still adds both tenons', () => {
    expect(get(evaluateRules(frame()).model, 'brd_rail_top').dims.l).toBeCloseTo(38, 9)
  })

  it("a housed shelf spanning a side's depth gets no dado depth across it", () => {
    // A 30 × 40 × 12 case: sides 3/4″ thick at the piece's left and right, their length running
    // back to front; a shelf housed ¼″ into each, its width spanning the left side's depth.
    const m = makeEmptyModel('mdl_case', 'Case')
    m.piece = { size: [30, 40, 12], numbers: [], from: null }
    m.boards.push(
      board({
        id: 'brd_side_l',
        name: 'Left side',
        dims: { l: 12, w: 40, t: 0.75 },
        transform: { pos: [0, 0, 0], rot: [0, 90, 0] },
        place: {
          kind: 'axes',
          x: { rule: 'at', mine: 'min', to: P('min') },
          y: { rule: 'span', from: P('min'), to: P('max') },
          z: { rule: 'span', from: P('min'), to: P('max') },
        },
      }),
      board({
        id: 'brd_side_r',
        name: 'Right side',
        dims: { l: 12, w: 40, t: 0.75 },
        transform: { pos: [0, 0, 0], rot: [0, 90, 0] },
        place: { kind: 'mirror', of: 'brd_side_l', axis: 'x' },
      }),
      board({
        id: 'brd_shelf',
        name: 'Shelf',
        dims: { l: 10, w: 10, t: 0.75 },
        transform: { pos: [0, 0, 0], rot: [90, 0, 0] }, // length across, width back to front
        place: {
          kind: 'axes',
          x: { rule: 'span', from: B('brd_side_l', 'max'), to: B('brd_side_r', 'min') },
          y: { rule: 'at', mine: 'mid', to: P('mid') },
          z: { rule: 'span', from: B('brd_side_l', 'min'), to: B('brd_side_l', 'max') },
        },
      }),
    )
    m.joints.push(
      joint({ id: 'jnt_dado_l', type: 'housing', a: 'brd_side_l', b: 'brd_shelf', params: { depth: 0.25 } }),
      joint({ id: 'jnt_dado_r', type: 'housing', a: 'brd_side_r', b: 'brd_shelf', params: { depth: 0.25 } }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    const shelf = get(r.model, 'brd_shelf')
    // 28 1/2″ between the sides + a ¼″ dado at each end; as deep as the side, no more
    expect(shelf.dims).toEqual({ l: 29, w: 12, t: 0.75 })
    expectZ(shelf, 0, 12)
    expect(r.explain['brd_shelf'].z?.terms.map((t) => t.kind)).toEqual(['anchor', 'anchor'])
  })
})

// ── Final review: a refusal's fix word is the anchor part's own dimension ──────

describe("refusals say which of the part's own sizes to change", () => {
  // The frame with a bottom rail (the top rail mirrored on y) and a muntin standing between
  // the rails; a piece 10″ tall leaves the 5″ rails no room between them.
  const muntinDoor = (y: Record<string, unknown>): Model => {
    const m = frame()
    m.piece = { ...m.piece!, size: [42, 10, 1.75] }
    m.boards.push(
      board({ id: 'brd_rail_bot', name: 'Bottom rail', place: { kind: 'mirror', of: 'brd_rail_top', axis: 'y' } }),
      board({
        id: 'brd_muntin',
        name: 'Muntin',
        dims: { l: 10, w: 2, t: 1.75 },
        transform: { pos: [0, 0, 0], rot: [0, 0, 90] }, // its length runs up
        place: { kind: 'axes', x: { rule: 'at', mine: 'mid', to: P('mid') }, y, z: { rule: 'at', mine: 'min', to: P('min') } },
      }),
    )
    return m
  }

  it("rails too wide for the muntin between them: make the rails narrower, not shorter", () => {
    const r = evaluateRules(muntinDoor({ rule: 'span', from: B('brd_rail_bot', 'max'), to: B('brd_rail_top', 'min') }))
    expect(codes(r.errors)).toEqual(['RULE_SPAN_TOO_SHORT'])
    expect(r.errors[0].msg).toContain('Make Bottom rail and Top rail narrower, or make the piece taller.')
  })

  it('each part gets its own word when they differ', () => {
    // up from the bottom rail's top edge (its width) to the left stile's bottom (its length)
    const r = evaluateRules(muntinDoor({ rule: 'span', from: B('brd_rail_bot', 'max'), to: B('brd_stile_l', 'min') }))
    expect(codes(r.errors)).toEqual(['RULE_SPAN_TOO_SHORT'])
    expect(r.errors[0].msg).toContain('Make Bottom rail narrower and Left stile shorter, or make the piece taller.')
  })

  it('stiles too wide for the rail between them are still made narrower', () => {
    const r = evaluateRules(frame(22))
    expect(r.errors[0].msg).toContain('Make Left stile and Right stile narrower, or make the piece wider.')
  })

  it('the Shaker door shrunk until its rails leave the panel no room: make the rails narrower', () => {
    const shaker = buildStarterPieces().find((p) => p.name === 'Shaker cabinet door')!.doc
    const v = validateOps([{ op: 'set_piece_size', size: [15, 5, 0.75] }], shaker)
    expect(v.ok).toBe(false)
    const empty = v.rule_errors.find((e) => e.code === 'RULE_OPENING_EMPTY')!
    expect(empty.msg).toContain('Make Bottom rail and Top rail narrower, or make the piece taller.')
    expect(empty.msg).not.toContain('shorter')
  })
})
