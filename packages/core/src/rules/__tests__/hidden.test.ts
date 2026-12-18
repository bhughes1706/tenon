import { describe, it, expect } from 'vitest'
import { BoardSchema, JointSchema, NamedNumberSchema, evaluateRules, makeEmptyModel, spanEndEngagement } from '../../index.js'
import type { Board, Model, RuleError } from '../../index.js'
import { B, P, board, get, joint } from './fixtures.js'

// An already-placed frame corner: a 5″ left stile standing at x [0, 5] and a top rail that
// spans from it to the right stile, overlapping each by 3″ (x [2, 40]).
const LEFT = (grooves: unknown[] = []) =>
  BoardSchema.parse({
    id: 'brd_stile_l',
    name: 'Left stile',
    dims: { l: 80, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [2.5, 40, 0.875], rot: [0, 0, 90] },
    edge_grooves: grooves,
  })
const RIGHT = () =>
  BoardSchema.parse({
    id: 'brd_stile_r',
    name: 'Right stile',
    dims: { l: 80, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [39.5, 40, 0.875], rot: [0, 0, 90] },
  })
const RAIL = () =>
  BoardSchema.parse({
    id: 'brd_rail_top',
    name: 'Top rail',
    dims: { l: 38, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [21, 77.5, 0.875], rot: [0, 0, 0] },
    place: {
      kind: 'axes',
      x: { rule: 'span', from: { of: 'brd_stile_l', at: 'max' }, to: { of: 'brd_stile_r', at: 'min' } },
      y: { rule: 'at', mine: 'max', to: { of: 'piece', at: 'max' } },
      z: { rule: 'at', mine: 'min', to: { of: 'piece', at: 'min' } },
    },
  })

function corner(
  joints: { type: string; params?: Record<string, unknown>; a?: string; b?: string }[],
  grooves: unknown[] = [],
): { m: Model; rail: Board; left: Board } {
  const m = makeEmptyModel('mdl_hidden', 'Hidden lengths')
  m.piece = { size: [42, 80, 1.75], numbers: [], from: null }
  const left = LEFT(grooves)
  const rail = RAIL()
  m.boards.push(left, RIGHT(), rail)
  joints.forEach((j, i) =>
    m.joints.push(
      JointSchema.parse({
        id: `jnt_${i}`,
        type: j.type,
        a: j.a ?? 'brd_stile_l',
        b: j.b ?? 'brd_rail_top',
        params: j.params ?? {},
      }),
    ),
  )
  return { m, rail, left }
}

const asError = (r: number | RuleError): RuleError => {
  if (typeof r === 'number') throw new Error(`expected a RuleError, got ${r}`)
  return r
}

describe('spanEndEngagement', () => {
  it('mortise and tenon adds its depth', () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { depth: 3 } }])
    expect(spanEndEngagement(m, rail, left)).toBe(3)
  })

  it('missing tenon depth is refused', () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon' }])
    const e = asError(spanEndEngagement(m, rail, left))
    expect(e.code).toBe('RULE_TENON_DEPTH_MISSING')
    expect(e.joints).toEqual(['jnt_0'])
    expect(e.msg).toContain('Top rail')
    expect(e.msg).toContain('Left stile')
    expect(e.msg).toMatch(/Set a tenon length/)
  })

  it('butt adds nothing', () => {
    expect(spanEndEngagement(corner([{ type: 'butt' }]).m, RAIL(), LEFT())).toBe(0)
    // and no joint at all adds nothing
    const { m, rail, left } = corner([])
    expect(spanEndEngagement(m, rail, left)).toBe(0)
  })

  it('stub adds the groove depth', () => {
    const groove = { id: 'egv_l', edge: 'bottom', depth: 0.375, width: 0.25 } // faces the rail
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { stub: true } }], [groove])
    expect(spanEndEngagement(m, rail, left)).toBe(0.375)
  })

  it('a stub with no groove facing the rail is refused', () => {
    const away = { id: 'egv_l', edge: 'top', depth: 0.375, width: 0.25 } // faces out of the door
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { stub: true } }], [away])
    const e = asError(spanEndEngagement(m, rail, left))
    expect(e.code).toBe('RULE_STUB_NO_GROOVE')
    expect(e.msg).toContain('Left stile')
  })

  it("a through tenon adds the stile's width", () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { through: true } }])
    expect(spanEndEngagement(m, rail, left)).toBeCloseTo(5, 9)
  })

  it('a loose tenon adds nothing', () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { loose: true, depth: 3 } }])
    expect(spanEndEngagement(m, rail, left)).toBe(0)
  })

  it('a loose tenon as deep as the stile is refused', () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { loose: true, depth: 5 } }])
    const e = asError(spanEndEngagement(m, rail, left))
    expect(e.code).toBe('RULE_TENON_TOO_LONG')
    expect(e.msg).toContain('Left stile')
    expect(e.msg).not.toMatch(/through/) // no through fix for a loose tenon
    expect(e.msg).toMatch(/Make the loose tenon shorter than 5″/)
  })

  it('a blind tenon as long as the stile is refused', () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { depth: 5 } }])
    const e = asError(spanEndEngagement(m, rail, left))
    expect(e.code).toBe('RULE_TENON_TOO_LONG')
    expect(e.joints).toEqual(['jnt_0'])
    expect(e.boards).toEqual(['brd_rail_top', 'brd_stile_l'])
    expect(e.msg).toContain('Top rail')
    expect(e.msg).toContain('Left stile')
    expect(e.msg).toMatch(/Make the tenon shorter than 5″, or make it a through tenon/)
  })

  it('bridle is unsupported', () => {
    const { m, rail, left } = corner([{ type: 'bridle' }])
    const e = asError(spanEndEngagement(m, rail, left))
    expect(e.code).toBe('RULE_SPAN_JOINT_UNSUPPORTED')
    expect(e.msg).toContain('bridle')
    expect(e.msg).toContain(
      "Use a mortise and tenon, a housing, a rabbet, a dovetail, a box joint or a butt joint there, or set Top rail's length yourself.",
    )
  })

  it('two joints between the same boards are unsupported', () => {
    const { m, rail, left } = corner([
      { type: 'mortise_tenon', params: { depth: 3 } },
      { type: 'butt' },
    ])
    const e = asError(spanEndEngagement(m, rail, left))
    expect(e.code).toBe('RULE_SPAN_JOINT_UNSUPPORTED')
    expect(e.joints).toEqual(['jnt_0', 'jnt_1'])
  })

  it('housing adds its depth, or a third of the anchor thickness', () => {
    expect(spanEndEngagement(corner([{ type: 'housing', params: { depth: 0.5 } }]).m, RAIL(), LEFT())).toBe(0.5)
    expect(spanEndEngagement(corner([{ type: 'housing' }]).m, RAIL(), LEFT())).toBeCloseTo(1.75 / 3, 9)
  })

  it('the mortised board gains nothing', () => {
    // the rail is `a`: the stile's tenon enters the rail, so the rail's own length gains nothing
    const { m, rail, left } = corner([
      { type: 'mortise_tenon', params: { depth: 3 }, a: 'brd_rail_top', b: 'brd_stile_l' },
    ])
    expect(spanEndEngagement(m, rail, left)).toBe(0)
  })

  it('a disabled joint adds nothing', () => {
    const { m, rail, left } = corner([{ type: 'mortise_tenon', params: { depth: 3 } }])
    m.joints[0].enabled = false
    expect(spanEndEngagement(m, rail, left)).toBe(0)
  })
})

// ── Rabbets, dovetails and box joints ────────────────────────────────────────
// A span board runs along x between two end boards that stand at the left and right of the piece
// (thick across x, their inner faces 16 apart), with the same joint at both ends. The span board's
// length is 16 plus what each end's joint hides. `spanIsA` makes the span board the first board of
// each joint (the rabbeted one, the pin board); else the end board is.

const GAP = 16

type Between = {
  type: string
  params?: Record<string, unknown>
  links?: Record<string, string>
  numbers?: Record<string, number>
  ends?: [number, number] // the left and right end boards' thickness
  span?: number // the span board's thickness
  spanIsA?: boolean
}

function between(o: Between): Model {
  const [tl, tr] = o.ends ?? [0.75, 0.75]
  const m = makeEmptyModel('mdl_between', 'Between')
  m.piece = {
    size: [tl + GAP + tr, 10, 12],
    numbers: Object.entries(o.numbers ?? {}).map(([name, value]) => NamedNumberSchema.parse({ name, label: name, value })),
    from: null,
  }
  const end = (id: string, name: string, t: number, mine: 'min' | 'max') =>
    board({
      id,
      name,
      dims: { l: 12, w: 10, t },
      transform: { pos: [0, 0, 0], rot: [0, 90, 0] }, // thick across x, long front to back
      place: {
        kind: 'axes',
        x: { rule: 'at', mine, to: P(mine) },
        y: { rule: 'at', mine: 'mid', to: P('mid') },
        z: { rule: 'at', mine: 'mid', to: P('mid') },
      },
    })
  m.boards.push(
    end('brd_end_l', 'Left end', tl, 'min'),
    end('brd_end_r', 'Right end', tr, 'max'),
    board({
      id: 'brd_span',
      name: 'Span board',
      dims: { l: GAP, w: 10, t: o.span ?? 0.25 },
      transform: { pos: [0, 0, 0], rot: [0, 0, 0] }, // long across x
      place: {
        kind: 'axes',
        x: { rule: 'span', from: B('brd_end_l', 'max'), to: B('brd_end_r', 'min') },
        y: { rule: 'at', mine: 'mid', to: P('mid') },
        z: { rule: 'at', mine: 'mid', to: P('mid') },
      },
    }),
  )
  for (const [id, endId] of [['jnt_l', 'brd_end_l'], ['jnt_r', 'brd_end_r']]) {
    m.joints.push(
      joint({
        id,
        type: o.type,
        a: o.spanIsA ? 'brd_span' : endId,
        b: o.spanIsA ? endId : 'brd_span',
        params: o.params ?? {},
        links: o.links ?? {},
      }),
    )
  }
  return m
}

// The span board's length, once the rules have run without an error.
function spanLength(m: Model): number {
  const r = evaluateRules(m)
  expect(r.errors).toEqual([])
  return get(r.model, 'brd_span').dims.l
}

describe('rabbets, dovetails and box joints hide a length', () => {
  it('a back in rabbets runs the rabbet depth into each side', () => {
    const back = between({
      type: 'rabbet',
      ends: [0.75, 0.75],
      span: 0.25,
      links: { 'params.depth': 'back_rabbet' },
      numbers: { back_rabbet: 0.375 },
    })
    expect(spanLength(back)).toBeCloseTo(16.75, 9) // 16 between the sides + 3/8 into each
  })

  it('a rabbet with no depth runs half the rabbeted board into it', () => {
    expect(spanLength(between({ type: 'rabbet', ends: [1, 1] }))).toBeCloseTo(17, 9) // 16 + 2 × (1 ÷ 2)
  })

  it("a rabbeted part spanning to its mate runs the rabbet's width", () => {
    const m = between({ type: 'rabbet', spanIsA: true, params: { width: 0.25 } })
    expect(spanLength(m)).toBeCloseTo(16.5, 9) // 1/4 past each face
  })

  it("a rabbet with no width runs the mate's thickness", () => {
    expect(spanLength(between({ type: 'rabbet', spanIsA: true, ends: [0.5, 1] }))).toBeCloseTo(17.5, 9) // 1/2 + 1
  })

  it("a half-blind tail board hides the pin board's thickness less the lap", () => {
    const m = between({ type: 'dovetail', params: { variant: 'half_blind' }, ends: [0.5, 0.5] })
    expect(spanLength(m)).toBeCloseTo(16.75, 9) // 1/2 less the default lap of 1/8, at each end
  })

  it('a half-blind tail board with its own lap hides the thickness less that lap', () => {
    const m = between({ type: 'dovetail', params: { variant: 'half_blind', lap: 0.25 }, ends: [0.5, 0.5] })
    expect(spanLength(m)).toBeCloseTo(16.5, 9)
  })

  it('a half-blind lap as thick as the pin board leaves no tails, and is refused in words', () => {
    for (const lap of [0.5, 0.75]) {
      const m = between({ type: 'dovetail', params: { variant: 'half_blind', lap }, ends: [0.5, 0.5] })
      const errors = evaluateRules(m).errors.filter((e) => e.code === 'RULE_LAP_TOO_DEEP')
      expect(errors.map((e) => e.joints), `lap ${lap}`).toEqual([['jnt_l'], ['jnt_r']])
      const [left] = errors
      expect(left.boards).toEqual(['brd_span', 'brd_end_l'])
      expect(left.msg).toBe(
        `The half-blind dovetails of Span board into Left end have no tails: a ${lap === 0.5 ? '1/2' : '3/4'}″ lap in the 1/2″ Left end ` +
          'leaves nothing for them. Make the lap less than 1/2″.',
      )
    }
    // Just short of it: tails 1/32″ long, and no refusal.
    const m = between({ type: 'dovetail', params: { variant: 'half_blind', lap: 0.46875 }, ends: [0.5, 0.5] })
    expect(spanLength(m)).toBeCloseTo(16.0625, 9)
  })

  it('a through tail board hides the whole thickness', () => {
    const m = between({ type: 'dovetail', params: { variant: 'through' }, ends: [0.5, 0.5] })
    expect(spanLength(m)).toBeCloseTo(17, 9)
    expect(spanLength(between({ type: 'dovetail', ends: [0.5, 0.5] }))).toBeCloseTo(17, 9) // through is the default
  })

  it("a pin board spanning between tail boards hides each one's thickness", () => {
    for (const variant of ['through', 'half_blind']) {
      const m = between({ type: 'dovetail', spanIsA: true, params: { variant }, ends: [0.5, 0.75] })
      expect(spanLength(m), variant).toBeCloseTo(17.25, 9) // 1/2 into the left, 3/4 into the right
    }
  })

  it("a box joint hides the mate's thickness either way", () => {
    const ends: [number, number] = [0.5, 0.75]
    expect(spanLength(between({ type: 'box_joint', ends }))).toBeCloseTo(17.25, 9)
    expect(spanLength(between({ type: 'box_joint', ends, spanIsA: true }))).toBeCloseTo(17.25, 9)
  })

  it("the explain carries the rabbet depth's number", () => {
    const m = between({
      type: 'rabbet',
      links: { 'params.depth': 'back_rabbet' },
      numbers: { back_rabbet: 0.5 },
    })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    const terms = r.explain['brd_span'].x!.terms
    expect(terms.filter((t) => t.kind === 'engagement').map((t) => [t.kind === 'engagement' && t.joint, t.value])).toEqual([
      ['jnt_l', 0.5],
      ['jnt_r', 0.5],
    ])
    expect(terms.filter((t) => t.kind === 'number')).toEqual([
      { kind: 'number', name: 'back_rabbet', value: 0.5 },
      { kind: 'number', name: 'back_rabbet', value: 0.5 },
    ])
    expect(r.explain['brd_span'].x!.value).toBeCloseTo(17, 9)
  })

  it("the explain carries the rabbet width's number, and a half-blind dovetail's lap number", () => {
    const wide = between({ type: 'rabbet', spanIsA: true, links: { 'params.width': 'rabbet_w' }, numbers: { rabbet_w: 0.375 } })
    expect(evaluateRules(wide).explain['brd_span'].x!.terms.filter((t) => t.kind === 'number')).toEqual([
      { kind: 'number', name: 'rabbet_w', value: 0.375 },
      { kind: 'number', name: 'rabbet_w', value: 0.375 },
    ])
    const lapped = between({
      type: 'dovetail',
      params: { variant: 'half_blind' },
      links: { 'params.lap': 'lap_n' },
      numbers: { lap_n: 0.25 },
      ends: [0.5, 0.5],
    })
    expect(spanLength(lapped)).toBeCloseTo(16.5, 9) // the linked lap, 1/4, not the default
    expect(evaluateRules(lapped).explain['brd_span'].x!.terms.filter((t) => t.kind === 'number')).toEqual([
      { kind: 'number', name: 'lap_n', value: 0.25 },
      { kind: 'number', name: 'lap_n', value: 0.25 },
    ])
  })

  it('a default depth, a through dovetail and a box joint follow no number', () => {
    for (const m of [
      between({ type: 'rabbet' }),
      between({ type: 'dovetail' }),
      between({ type: 'box_joint' }),
      between({ type: 'dovetail', spanIsA: true }),
    ]) {
      const terms = evaluateRules(m).explain['brd_span'].x!.terms
      expect(terms.filter((t) => t.kind === 'engagement')).toHaveLength(2)
      expect(terms.filter((t) => t.kind === 'number')).toEqual([])
    }
  })
})
