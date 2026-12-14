import { describe, it, expect } from 'vitest'
import { BoardSchema, JointSchema, makeEmptyModel, evaluateRules, worldAABB } from '../../index.js'
import type { Board, Joint, Model, RuleError, RuleErrorCode } from '../../index.js'
import { grooveFacing } from '../../geometry/jointLayout.js'

// ── The frame fixture ─────────────────────────────────────────────────────────
// Piece 42 × 80 × 1.75. The left stile stands at the piece's left edge, full height, its
// width linked to stile_w; the right stile mirrors it on x; the top rail spans from the left
// stile's right edge to the right stile's left edge, with a 3″ mortise and tenon at each end.

const P = (at: 'min' | 'max' | 'mid') => ({ of: 'piece', at })
const B = (id: string, at: 'min' | 'max' | 'mid') => ({ of: id, at })

const board = (over: Record<string, unknown>): Board =>
  BoardSchema.parse({
    dims: { l: 10, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    ...over,
  })

const joint = (over: Record<string, unknown>): Joint =>
  JointSchema.parse({ type: 'mortise_tenon', params: {}, ...over })

const mt = (id: string, a: string, b: string, params: Record<string, unknown> = { depth: 3 }) =>
  joint({ id, a, b, params })

function frame(stileW = 5, numbers: { name: string; label: string; value: number }[] = []): Model {
  const m = makeEmptyModel('mdl_frame', 'Frame')
  m.piece = { size: [42, 80, 1.75], numbers: [{ name: 'stile_w', label: 'Stile width', value: stileW }, ...numbers], from: null }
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

const get = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const xExtent = (m: Model, id: string) => {
  const box = worldAABB(get(m, id))
  return [box.min[0], box.max[0]]
}
const codes = (errors: RuleError[]) => errors.map((e) => e.code)
const setJoint = (m: Model, id: string, j: Joint) => {
  m.joints = m.joints.map((x) => (x.id === id ? j : x))
  return m
}
const setBoard = (m: Model, id: string, patch: Partial<Board>) => {
  m.boards = m.boards.map((x) => (x.id === id ? { ...x, ...patch } : x))
  return m
}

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
          x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_gone', 'min') },
          y: { rule: 'at', mine: 'max', to: P('max'), offset: 0 },
          z: { rule: 'at', mine: 'min', to: P('min'), offset: 0 },
        },
      }),
  },
  {
    name: 'a mirror of a board that does not exist',
    code: 'RULE_UNKNOWN_ANCHOR',
    build: () => setBoard(frame(), 'brd_stile_r', { place: { kind: 'mirror', of: 'brd_gone', axis: 'x' } }),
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

  it('generated copies are stripped and joints are never added or reordered', () => {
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
