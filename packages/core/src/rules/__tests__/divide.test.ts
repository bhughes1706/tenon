import { describe, it, expect } from 'vitest'
import { AxisRuleSchema, SpacingSchema, applyOps, boxesOf, evaluateRules, invertOps, resolveOpenings, validateOps, worldAABB } from '../../index.js'
import type { AxisRule, Board, Model, Op, Spacing } from '../../index.js'
import { divideLayout } from '../divide.js'
import { B, P, board, door, frame, get, mt, setBoard } from './fixtures.js'

// Task 2: the `divide` axis rule (each divider its own board, spaced between two anchors) and
// the `extend` a span gains (how far the board runs past its anchors).

const near = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length)
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 9))
}
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
const isLayout = (r: ReturnType<typeof divideLayout>): r is Extract<typeof r, { lo: number[] }> => 'lo' in r

const layoutOf = (...args: Parameters<typeof divideLayout>) => {
  const r = divideLayout(...args)
  if (!isLayout(r)) throw new Error(`no layout: ${JSON.stringify(r)}`)
  return r
}

describe('divideLayout', () => {
  it('even matches repeat: the pocket door middle rails', () => {
    const r = layoutOf(10, 75, 2, 5, { kind: 'even' })
    near(r.lo, [28.333333333333332, 51.666666666666664]) // 28.333…, 51.666…
    near(r.openings, [55 / 3, 55 / 3, 55 / 3]) // 18.333… each
  })

  it('even is the very arithmetic of repeatLayout', () => {
    // from + (k + 1) × gap + k × size, gap = (to − from − count × size) ÷ (count + 1)
    const gap = (75 - 10 - 3 * 5) / 4
    expect(layoutOf(10, 75, 3, 5, { kind: 'even' }).lo).toEqual([10 + gap, 10 + 2 * gap + 5, 10 + 3 * gap + 10])
  })

  it('graduated by a step from the top', () => {
    // openings are listed from the low coordinate, like every other case: the smallest is at the top
    const r = layoutOf(0, 30, 2, 1, { kind: 'graduated', step: 1, from: 'max' })
    near(r.openings, [10 + 1 / 3, 9 + 1 / 3, 8 + 1 / 3])
    near(r.lo, [10 + 1 / 3, 10 + 1 / 3 + 1 + 9 + 1 / 3])
    expect(sum(r.openings) + 2 * 1).toBeCloseTo(30, 9)
  })

  it('graduated by a step from the bottom grows up the door', () => {
    const r = layoutOf(0, 30, 2, 1, { kind: 'graduated', step: 1, from: 'min' })
    near(r.openings, [8 + 1 / 3, 9 + 1 / 3, 10 + 1 / 3])
  })

  it('graduated by a ratio', () => {
    for (const from of ['min', 'max'] as const) {
      const r = layoutOf(5, 65, 3, 1.5, { kind: 'graduated', ratio: 1.25, from })
      expect(r.openings).toHaveLength(4)
      expect(sum(r.openings) + 3 * 1.5).toBeCloseTo(60, 9)
      // each opening is `ratio` times the one before it, counted from the `from` side
      const fromSide = from === 'min' ? r.openings : [...r.openings].reverse()
      for (let i = 1; i < fromSide.length; i++) expect(fromSide[i] / fromSide[i - 1]).toBeCloseTo(1.25, 9)
      // and the dividers stand between them
      expect(r.lo[0]).toBeCloseTo(5 + r.openings[0], 9)
      expect(r.lo[2] + 1.5).toBeCloseTo(65 - r.openings[3], 9)
    }
  })

  it('a ratio of 1 is even', () => {
    const r = layoutOf(0, 30, 2, 1, { kind: 'graduated', ratio: 1, from: 'min' })
    near(r.openings, [28 / 3, 28 / 3, 28 / 3])
  })

  it('set openings from the top, the last takes the rest', () => {
    const r = layoutOf(0, 30, 2, 1, { kind: 'openings', sizes: [5, 6], from: 'max' })
    near(r.openings, [17, 6, 5]) // from the bottom
    near(r.lo, [17, 24]) // 17, a divider, 6, a divider, 5
    const up = layoutOf(0, 30, 2, 1, { kind: 'openings', sizes: [5, 6], from: 'min' })
    near(up.openings, [5, 6, 17])
    near(up.lo, [5, 12])
  })

  it('too short', () => {
    expect(divideLayout(0, 10, 5, 2.25, { kind: 'even' })).toEqual({ problem: 'too_short', need: 11.25 })
    // a to below its from has no room either
    expect(divideLayout(10, 0, 1, 2, { kind: 'even' })).toMatchObject({ problem: 'too_short', need: 2 })
  })

  it('a spacing the room cannot hold is bad_spacing, with what it would need', () => {
    // a 3″ step over 2 dividers needs the smallest opening to stay above 0: 2 × 1 + 3 × (2 × 3 ÷ 2) = 11
    expect(divideLayout(0, 10, 2, 1, { kind: 'graduated', step: 3, from: 'min' })).toEqual({ problem: 'bad_spacing', need: 11 })
    // set openings that fill the span leave the last opening nothing
    expect(divideLayout(0, 10, 2, 1, { kind: 'openings', sizes: [4, 4], from: 'min' })).toEqual({ problem: 'bad_spacing', need: 10 })
    // the wrong number of openings, and a ratio of nothing
    expect(divideLayout(0, 30, 2, 1, { kind: 'openings', sizes: [4], from: 'min' })).toMatchObject({ problem: 'bad_spacing' })
    expect(divideLayout(0, 30, 2, 1, { kind: 'graduated', ratio: 0, from: 'min' })).toMatchObject({ problem: 'bad_spacing' })
    expect(divideLayout(0, 30, 2, 1, { kind: 'graduated', from: 'min' })).toMatchObject({ problem: 'bad_spacing' })
    expect(divideLayout(0, 30, 2, 1, { kind: 'graduated', step: 1, ratio: 1.1, from: 'min' })).toMatchObject({ problem: 'bad_spacing' })
  })

  it('one divider takes the whole span less its own width, split two ways', () => {
    const r = layoutOf(10, 20, 1, 2, { kind: 'even' })
    near(r.lo, [14])
    near(r.openings, [4, 4])
  })
})

describe('the schema', () => {
  it('a divide rule parses, with its spacing', () => {
    const rule = AxisRuleSchema.parse({
      rule: 'divide',
      index: 1,
      count: 3,
      from: P('min'),
      to: P('max'),
      spacing: { kind: 'graduated', step: 0.5, from: 'max' },
    })
    expect(rule).toMatchObject({ rule: 'divide', index: 1, count: 3, spacing: { kind: 'graduated', step: 0.5, from: 'max' } })
  })

  it('index is a whole number from 0 and count a whole number from 1', () => {
    const rule = (over: Record<string, unknown>) => ({
      rule: 'divide', index: 0, count: 1, from: P('min'), to: P('max'), spacing: { kind: 'even' }, ...over,
    })
    expect(AxisRuleSchema.safeParse(rule({})).success).toBe(true)
    for (const bad of [{ index: -1 }, { index: 0.5 }, { count: 0 }, { count: 1.5 }, { spacing: undefined }, { extra: 1 }]) {
      expect(AxisRuleSchema.safeParse(rule(bad)).success).toBe(false)
    }
  })

  it('a graduated spacing has exactly one of step and ratio', () => {
    const spacing = (over: Record<string, unknown>) => SpacingSchema.safeParse({ kind: 'graduated', from: 'min', ...over })
    expect(spacing({ step: 0 }).success).toBe(true)
    expect(spacing({ ratio: 1.5 }).success).toBe(true)
    expect(spacing({}).success).toBe(false)
    expect(spacing({ step: 1, ratio: 2 }).success).toBe(false)
    expect(spacing({ step: -1 }).success).toBe(false)
    expect(spacing({ ratio: 0 }).success).toBe(false)
  })

  it('set openings are each more than 0, and an even spacing has no from', () => {
    expect(SpacingSchema.safeParse({ kind: 'openings', sizes: [3, 4], from: 'max' }).success).toBe(true)
    expect(SpacingSchema.safeParse({ kind: 'openings', sizes: [3, 0], from: 'max' }).success).toBe(false)
    expect(SpacingSchema.safeParse({ kind: 'openings', sizes: [3, 4] }).success).toBe(false)
    expect(SpacingSchema.safeParse({ kind: 'even' }).success).toBe(true)
    expect(SpacingSchema.safeParse({ kind: 'even', from: 'min' }).success).toBe(false)
    expect(SpacingSchema.safeParse({ kind: 'graduated', step: 1, from: 'side' }).success).toBe(false)
  })

  it('a span extends by nothing unless it says so', () => {
    const span = { rule: 'span', from: P('min'), to: P('max') }
    expect(AxisRuleSchema.parse(span)).toEqual({ ...span, extend: [0, 0] })
    expect(AxisRuleSchema.parse({ ...span, extend: [0.5, -0.25] })).toMatchObject({ extend: [0.5, -0.25] })
    expect(AxisRuleSchema.safeParse({ ...span, extend: [0.5] }).success).toBe(false)
    expect(AxisRuleSchema.safeParse({ ...span, extend: [0.5, 'a'] }).success).toBe(false)
  })
})

// ── In a door ────────────────────────────────────────────────────────────────

// The pocket door fixture with its repeating middle rail written as two boards, each its own
// divide: Middle rail (the 1st of 2) and Middle rail 2 (the 2nd), between the bottom rail's top
// and the top rail's bottom, no panels.
const MID_B = 'brd_rail_mid_b'
const divide = (index: number, count: number, spacing: Spacing): AxisRule => ({
  rule: 'divide',
  index,
  count,
  from: B('brd_rail_bot', 'max'),
  to: B('brd_rail_top', 'min'),
  spacing,
})

function dividedDoor(spacing: Spacing = { kind: 'even' }): Model {
  const m = door()
  m.openings = []
  m.boards = m.boards.filter((b) => b.id !== 'brd_panel')
  const first = get(m, 'brd_rail_mid')
  const place = (index: number) => ({ ...(first.place as Extract<NonNullable<Board['place']>, { kind: 'axes' }>), y: divide(index, 2, spacing) })
  setBoard(m, 'brd_rail_mid', { place: place(0), links: { 'dims.w': 'mid_rail_w' } })
  m.boards.push({ ...JSON.parse(JSON.stringify(first)), id: MID_B, name: 'Middle rail 2', place: place(1), links: { 'dims.w': 'mid_rail_w' } })
  m.joints.push(mt('jnt_mid2_l', 'brd_stile_l', MID_B), mt('jnt_mid2_r', 'brd_stile_r', MID_B))
  return m
}

// A batch through validateOps and applyOps, its inverse the same way, and the model it comes back to,
// which must be the one it started as.
function roundTrip(before: Model, ops: Op[]): { after: Model; restored: Model } {
  const v = validateOps(ops, before)
  expect(v.errors).toEqual([])
  expect(v.rule_errors).toEqual([])
  const after = applyOps(before, v.ops).model
  const inverse = invertOps(v.ops, before)
  expect(inverse.length).toBeGreaterThan(0)
  const back = validateOps(inverse, after)
  expect(back.errors).toEqual([])
  const restored = applyOps(after, back.ops).model
  expect(restored.boards).toEqual(before.boards)
  expect(restored.joints).toEqual(before.joints)
  return { after, restored }
}

describe('a divide-placed rail', () => {
  it('evaluates in a door, with explain', () => {
    const golden = evaluateRules(door())
    const r = evaluateRules(dividedDoor())
    expect(r.errors).toEqual([])
    // the same places the repeating middle rail has: copy 0 and copy 1
    const want: [string, string][] = [['brd_rail_mid', 'brd_rail_mid'], [MID_B, 'brd_rail_mid__1']]
    for (const [id, was] of want) {
      expect(get(r.model, id).transform.pos[1]).toBeCloseTo(get(golden.model, was).transform.pos[1], 9)
      expect(get(r.model, id).dims).toEqual(get(golden.model, was).dims) // 38 long: tenons at both ends
      expect(get(r.model, id).generated).toBeNull()
    }
    const lo = [10 + 55 / 3, 10 + (2 * 55) / 3 + 5]
    expect(r.explain['brd_rail_mid'].y?.rule).toBe('divide')
    expect(r.explain[MID_B].y?.rule).toBe('divide')
    // the value is where the board's low edge stands; the terms are a repeat's
    expect(r.explain['brd_rail_mid'].y?.value).toBeCloseTo(lo[0], 9)
    expect(r.explain[MID_B].y?.value).toBeCloseTo(lo[1], 9)
    expect(r.explain[MID_B].y?.terms).toEqual([
      { kind: 'anchor', board: 'brd_rail_bot', at: 'max', value: 10 },
      { kind: 'anchor', board: 'brd_rail_top', at: 'min', value: 75 },
      { kind: 'gap', count: 2, value: 10 },
      { kind: 'gap', count: 3, value: 55 / 3 },
    ])
    // each is a real board: no copies, no generated joints
    expect(r.model.boards.filter((b) => b.generated)).toEqual([])
    expect(r.model.joints.filter((j) => j.generated)).toEqual([])
    const box = worldAABB(get(r.model, MID_B))
    expect(box.min[1]).toBeCloseTo(lo[1], 9)
    expect(box.max[1]).toBeCloseTo(lo[1] + 5, 9)
  })

  it('set openings put the rails where the openings say', () => {
    // openings from the top: 15, then 20; the last, at the bottom, takes what's left of 55
    const r = evaluateRules(dividedDoor({ kind: 'openings', sizes: [15, 20], from: 'max' }))
    expect(r.errors).toEqual([])
    // from the bottom: 20, a rail, 20, a rail, 15 → rails at 10 + 20 = 30 and 55
    expect(get(r.model, 'brd_rail_mid').transform.pos[1]).toBeCloseTo(30 + 2.5, 9)
    expect(get(r.model, MID_B).transform.pos[1]).toBeCloseTo(55 + 2.5, 9)
  })

  it('follows the piece', () => {
    const m = dividedDoor()
    const r = applyOps(m, [{ op: 'set_piece_size', size: [42, 100, 1.75] }])
    expect(r.rule_errors).toEqual([])
    // 100 − 5 − 10 − 2 × 5 = 75 ÷ 3 = 25 openings
    expect(get(r.model, 'brd_rail_mid').transform.pos[1]).toBeCloseTo(10 + 25 + 2.5, 9)
    expect(get(r.model, MID_B).transform.pos[1]).toBeCloseTo(10 + 50 + 5 + 2.5, 9)
  })

  it('an anchor on a divide-placed rail depends on it', () => {
    // a block standing on the top of the first middle rail is evaluated after it
    const m = dividedDoor()
    m.boards.unshift(
      board({
        id: 'brd_block',
        name: 'Block',
        dims: { l: 2, w: 2, t: 1 },
        place: {
          kind: 'axes',
          x: { rule: 'at', mine: 'min', to: P('min') },
          y: { rule: 'at', mine: 'min', to: B('brd_rail_mid', 'max') },
          z: { rule: 'at', mine: 'min', to: P('min') },
        },
      }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(worldAABB(get(r.model, 'brd_block')).min[1]).toBeCloseTo(10 + 55 / 3 + 5, 9)
  })

  it('set_placement to and from a divide undoes exactly', () => {
    const start = evaluateRules(dividedDoor()).model
    // setting one free, then back to the divide it had
    const free = roundTrip(start, [{ op: 'set_placement', id: MID_B, place: null }])
    expect(get(free.after, MID_B).place).toBeNull()
    // one divided board given a different divide (the 3rd of 3, evenly)
    const place = get(start, MID_B).place
    if (place?.kind !== 'axes') throw new Error('not placed')
    const again = roundTrip(start, [{ op: 'set_placement', id: MID_B, place: { ...place, y: divide(2, 3, { kind: 'even' }) } }])
    expect(get(again.after, MID_B).place).toMatchObject({ y: { rule: 'divide', index: 2, count: 3 } })
    // a spacing change on a divide is undone with the placement
    const spaced = roundTrip(start, [
      {
        op: 'set_placement',
        id: MID_B,
        place: { ...place, y: divide(1, 2, { kind: 'openings', sizes: [10, 12], from: 'max' }) },
      },
    ])
    expect(get(spaced.after, MID_B).transform.pos[1]).not.toBeCloseTo(get(start, MID_B).transform.pos[1], 3)
  })

  it('a hand-built index past the count is refused, the board left as it was', () => {
    const m = dividedDoor()
    const mid = get(m, MID_B)
    if (mid.place?.kind === 'axes' && mid.place.y.rule === 'divide') mid.place.y.index = 2
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_COUNT'])
    expect(r.errors[0].msg).toContain('Middle rail 2')
    expect(r.errors[0].boards).toEqual([MID_B])
    expect(get(r.model, MID_B).transform.pos).toEqual(get(m, MID_B).transform.pos)
  })

  it('moving one by hand is refused in words', () => {
    const m = evaluateRules(dividedDoor()).model
    const v = validateOps([{ op: 'transform_board', id: MID_B, pos: [1, 2, 3], rot: [0, 0, 0] }], m)
    expect(v.errors).toHaveLength(1)
    expect(v.errors[0]).toContain('y: part 2 of 2, spaced between Bottom rail\'s top edge and Top rail\'s bottom edge')
  })
})

describe('divide refusals', () => {
  // A 10″ section: the piece itself, with five 2 1/4″ dividers in it.
  const crowded = (count: number, size = 2.25): Model => {
    const m = frame()
    m.piece = { ...m.piece!, size: [42, 10, 1.75] }
    m.boards = []
    m.joints = []
    for (let k = 0; k < count; k++) {
      m.boards.push(
        board({
          id: `brd_div_${k}`,
          name: `Divider ${k + 1}`,
          dims: { l: 20, w: size, t: 1.75 },
          place: {
            kind: 'axes',
            x: { rule: 'span', from: P('min'), to: P('max') },
            y: { rule: 'divide', index: k, count, from: P('min'), to: P('max'), spacing: { kind: 'even' } },
            z: { rule: 'at', mine: 'min', to: P('min') },
          },
        }),
      )
    }
    return m
  }

  it('divide refusal in words', () => {
    const m = crowded(5)
    const r = evaluateRules(m)
    expect(r.errors.every((e) => e.code === 'RULE_DIVIDE_TOO_SHORT')).toBe(true)
    // one error per cause: the five dividers share the one message, which names all five
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0].msg.startsWith("There isn't room for 5 × 2 1/4″")).toBe(true)
    expect(r.errors[0].msg).toBe(
      "There isn't room for 5 × 2 1/4″ between the piece's bottom edge and the piece's top edge (10″): use fewer or narrower parts.",
    )
    // every divider is named, left as it was, and nothing is NaN
    expect(r.errors[0].boards).toEqual(m.boards.map((b) => b.id))
    for (const b of r.model.boards) {
      expect(b.dims).toEqual({ l: 20, w: 2.25, t: 1.75 })
      expect(b.transform.pos.every(Number.isFinite)).toBe(true)
    }
    expect(r.model.boards.map((b) => b.transform.pos)).toEqual(m.boards.map((b) => b.transform.pos))
  })

  it('the refusal names the parts it runs between', () => {
    const m = dividedDoor()
    setBoard(m, 'brd_rail_bot', { dims: { l: 10, w: 40, t: 1.75 } }) // 40 to 75: 35 free
    setBoard(m, 'brd_rail_mid', { dims: { l: 10, w: 18, t: 1.75 }, links: {} })
    setBoard(m, MID_B, { dims: { l: 10, w: 18, t: 1.75 }, links: {} })
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_DIVIDE_TOO_SHORT'])
    expect(r.errors[0].msg).toBe(
      "There isn't room for 2 × 18″ between Bottom rail's top edge and Top rail's bottom edge (35″): use fewer or narrower parts.",
    )
  })

  it('a spacing the room cannot hold says so, in the same code', () => {
    const m = dividedDoor({ kind: 'graduated', step: 30, from: 'min' })
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_DIVIDE_TOO_SHORT'])
    expect(r.errors[0].msg).toContain("can't be spaced as set")
    expect(r.errors[0].msg).not.toMatch(/NaN|undefined/)
    for (const b of r.model.boards) expect(b.transform.pos.every(Number.isFinite)).toBe(true)
  })

  it('a piece too short for its dividers refuses the whole batch', () => {
    const v = validateOps([{ op: 'set_piece_size', size: [42, 12, 1.75] }], dividedDoor())
    expect(v.ok).toBe(false)
    expect(v.rule_errors.map((e) => e.code)).toContain('RULE_DIVIDE_TOO_SHORT')
  })
})

// ── span extend ──────────────────────────────────────────────────────────────

describe('span extend', () => {
  const topRail = (m: Model) => get(m, 'brd_rail_top')
  const withExtend = (m: Model, extend: [number, number]): Model => {
    const p = topRail(m).place
    if (p?.kind !== 'axes' || p.x.rule !== 'span') throw new Error('not a span')
    return setBoard(m, 'brd_rail_top', { place: { ...p, x: { ...p.x, extend } } })
  }
  const xExtent = (m: Model) => {
    const box = worldAABB(topRail(m))
    return [box.min[0], box.max[0]]
  }

  it('runs a board past its anchors', () => {
    const base = evaluateRules(frame())
    expect(base.errors).toEqual([])
    expect(topRail(base.model).dims.l).toBe(38) // 32 clear + a 3″ tenon at each end
    expect(xExtent(base.model)).toEqual([2, 40])

    const longer = evaluateRules(withExtend(frame(), [0.5, 0.5]))
    expect(longer.errors).toEqual([])
    expect(topRail(longer.model).dims.l).toBe(39) // 1″ longer
    expect(xExtent(longer.model)).toEqual([1.5, 40.5])
    // one end only
    const hi = evaluateRules(withExtend(frame(), [0, 0.25]))
    expect(xExtent(hi.model)).toEqual([2, 40.25])
  })

  it('a negative extend stops short of the anchors', () => {
    const r = evaluateRules(withExtend(frame(), [-0.25, -0.5]))
    expect(r.errors).toEqual([])
    expect(topRail(r.model).dims.l).toBe(37.25)
    expect(xExtent(r.model)).toEqual([2.25, 39.5])
  })

  it('is in the explain, so its terms add up to the size', () => {
    const r = evaluateRules(withExtend(frame(), [0.5, -0.25]))
    const ax = r.explain['brd_rail_top'].x!
    expect(ax.rule).toBe('span')
    expect(ax.value).toBeCloseTo(38.25, 9)
    expect(ax.terms).toEqual([
      { kind: 'anchor', board: 'brd_stile_l', at: 'max', value: 5 },
      { kind: 'anchor', board: 'brd_stile_r', at: 'min', value: 37 },
      { kind: 'engagement', joint: 'jnt_top_l', end: 'lo', value: 3 },
      { kind: 'engagement', joint: 'jnt_top_r', end: 'hi', value: 3 },
      { kind: 'extend', end: 'lo', value: 0.5 },
      { kind: 'extend', end: 'hi', value: -0.25 },
    ])
    // a span that extends by nothing has no extend terms
    expect(evaluateRules(frame()).explain['brd_rail_top'].x!.terms.some((t) => t.kind === 'extend')).toBe(false)
  })

  it('place.x.extend.0 linked to a number follows the number', () => {
    const m = frame(5, [{ name: 'run', label: 'Run past', value: 0.75 }])
    setBoard(m, 'brd_rail_top', { links: { 'place.x.extend.0': 'run' } })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(topRail(r.model).dims.l).toBe(38.75)
    expect(xExtent(r.model)).toEqual([1.25, 40])
    // its explain names the number
    expect(r.explain['brd_rail_top'].x!.terms).toContainEqual({ kind: 'extend', end: 'lo', value: 0.75 })
    expect(r.explain['brd_rail_top'].x!.terms).toContainEqual({ kind: 'number', name: 'run', value: 0.75 })

    const moved = applyOps(m, [{ op: 'set_number', name: 'run', value: 1 }])
    expect(moved.rule_errors).toEqual([])
    expect(topRail(moved.model).dims.l).toBe(39)
    // the other end is linked the same way, and a number may be negative
    const both = frame(5, [{ name: 'run', label: 'Run past', value: -0.5 }])
    setBoard(both, 'brd_rail_top', { links: { 'place.x.extend.1': 'run' } })
    expect(topRail(evaluateRules(both).model).dims.l).toBe(37.5)
  })

  it('a link can be set on a span, and undone', () => {
    const m = evaluateRules(frame(5, [{ name: 'run', label: 'Run past', value: 0.75 }])).model
    const ops = [{ op: 'set_links' as const, target: 'brd_rail_top', links: { 'place.x.extend.0': 'run' } }]
    const v = validateOps(ops, m)
    expect(v.errors).toEqual([])
    const after = applyOps(m, v.ops).model
    expect(topRail(after).dims.l).toBe(38.75)
    const inverse = invertOps(v.ops, m)
    const back = validateOps(inverse, after)
    expect(back.errors).toEqual([])
    const restored = applyOps(after, back.ops).model
    expect(topRail(restored).dims.l).toBe(38)
    expect(topRail(restored).links).toEqual({})
    expect(topRail(restored).place).toEqual(topRail(m).place)
  })

  it('a link that lands on a rule with no extend is refused, naming the board', () => {
    const m = frame(5, [{ name: 'run', label: 'Run past', value: 0.75 }])
    setBoard(m, 'brd_rail_top', { links: { 'place.y.extend.0': 'run' } }) // y is an at rule
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_LINK'])
    expect(r.errors[0].msg).toContain('Top rail')
  })

  it('an extend that leaves nothing is refused, the board left as it was', () => {
    const m = withExtend(frame(), [-20, -20]) // 38 − 40 < 0
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_SPAN_TOO_SHORT'])
    expect(r.errors[0].msg).toContain('Top rail')
    expect(topRail(r.model).dims).toEqual(topRail(m).dims)
    expect(topRail(r.model).transform.pos).toEqual(topRail(m).transform.pos)
  })

  it('moving a span by hand names its extend', () => {
    const m = evaluateRules(withExtend(frame(), [0.5, -0.25])).model
    const v = validateOps([{ op: 'transform_board', id: 'brd_rail_top', pos: [1, 2, 3], rot: [0, 0, 0] }], m)
    expect(v.errors[0]).toContain("x: spans from Left stile's right edge to Right stile's left edge, running 1/2″ past Left stile's right edge and 1/4″ short of Right stile's left edge")
  })
})

// ── Links for the spacing ────────────────────────────────────────────────────

describe('spacing links', () => {
  const link = (
    spacing: Spacing,
    links: Record<string, string>,
    values: Record<string, number>,
    both = true,
  ): Model => {
    const m = dividedDoor(spacing)
    m.piece = {
      ...m.piece!,
      numbers: [...m.piece!.numbers, ...Object.entries(values).map(([name, value]) => ({ name, label: name, value, rule: null, follows: true, block: null, source: null }))],
    }
    setBoard(m, 'brd_rail_mid', { links: { 'dims.w': 'mid_rail_w', ...links } })
    if (both) setBoard(m, MID_B, { links: { 'dims.w': 'mid_rail_w', ...links } })
    return m
  }
  const rule = (m: Model, id = 'brd_rail_mid') => {
    const p = get(m, id).place
    if (p?.kind !== 'axes' || p.y.rule !== 'divide') throw new Error('not a divide')
    return p.y
  }

  it('place.y.spacing.step follows its number', () => {
    const m = link({ kind: 'graduated', step: 1, from: 'min' }, { 'place.y.spacing.step': 'gstep' }, { gstep: 2 })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(rule(r.model).spacing).toMatchObject({ kind: 'graduated', step: 2 })
    // openings 55 ÷ 3 − 2 = 16.33, 18.33, 20.33 → rails at 26.33 and 49.67
    expect(get(r.model, 'brd_rail_mid').transform.pos[1]).toBeCloseTo(10 + 55 / 3 - 2 + 2.5, 9)
  })

  it('place.y.spacing.ratio follows its number', () => {
    const m = link({ kind: 'graduated', ratio: 1, from: 'min' }, { 'place.y.spacing.ratio': 'grat' }, { grat: 2 })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(rule(r.model).spacing).toMatchObject({ ratio: 2 })
    // openings 55 ÷ 7 × (1, 2, 4)
    expect(get(r.model, 'brd_rail_mid').transform.pos[1]).toBeCloseTo(10 + 55 / 7 + 2.5, 9)
  })

  it('place.y.spacing.sizes.<i> follows its number', () => {
    const m = link({ kind: 'openings', sizes: [10, 12], from: 'min' }, { 'place.y.spacing.sizes.1': 'second' }, { second: 15 })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(rule(r.model).spacing).toMatchObject({ sizes: [10, 15] })
    expect(get(r.model, MID_B).transform.pos[1]).toBeCloseTo(10 + 10 + 5 + 15 + 2.5, 9)
  })

  it('a spacing link on the wrong kind of spacing is refused in words', () => {
    const m = link({ kind: 'even' }, { 'place.y.spacing.step': 'gstep' }, { gstep: 2 }, false)
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_LINK'])
    const sizes = link({ kind: 'openings', sizes: [10, 12], from: 'min' }, { 'place.y.spacing.sizes.2': 'second' }, { second: 15 }, false)
    expect(evaluateRules(sizes).errors.map((e) => e.code)).toEqual(['RULE_BAD_LINK'])
  })

  it('a number a spacing cannot take is refused, the spacing left as it was', () => {
    const m = link({ kind: 'openings', sizes: [10, 12], from: 'min' }, { 'place.y.spacing.sizes.0': 'second' }, { second: -1 }, false)
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_LINK'])
    expect(rule(r.model).spacing).toMatchObject({ sizes: [10, 12] })
  })

  it('the new link paths are accepted by set_links', () => {
    const m = evaluateRules(link({ kind: 'graduated', step: 1, from: 'min' }, {}, { gstep: 2 })).model
    const ok = validateOps([{ op: 'set_links', target: 'brd_rail_mid', links: { 'place.y.spacing.step': 'gstep' } }], m)
    expect(ok.errors).toEqual([])
    const bad = validateOps([{ op: 'set_links', target: 'brd_rail_mid', links: { 'place.y.spacing.depth': 'gstep' } }], m)
    expect(bad.errors[0]).toContain("can't follow a number")
    expect(bad.errors[0]).toContain('place.<x|y|z>.spacing.step')
  })
})

// ── Other rules are left alone ───────────────────────────────────────────────

describe('divide and repeat', () => {
  it('a board that divides is not a repeat: no copies, no limit, no gaps', () => {
    const r = evaluateRules(dividedDoor())
    expect(r.model.boards.some((b) => b.generated)).toBe(false)
    // a repeat_gaps opening on a divided board has no repeat to be the gaps of
    const m = dividedDoor()
    m.openings = [{ id: 'opn_gaps', name: 'Panels', kind: 'repeat_gaps', of: 'brd_rail_mid' }]
    expect(resolveOpenings(m, boxesOf(m)).errors.map((e) => e.code)).toEqual(['RULE_OPENING_EMPTY'])
  })

  it('a panel across its opening cannot be divided', () => {
    const m = door()
    const panel = get(m, 'brd_panel')
    if (panel.place?.kind !== 'fills') throw new Error('no fills')
    setBoard(m, 'brd_panel', {
      place: {
        ...panel.place,
        across: { rule: 'divide', index: 0, count: 1, from: P('min'), to: P('max'), spacing: { kind: 'even' } },
      },
    })
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_REPEAT_NEEDS_SPAN'])
    expect(r.errors[0].msg).toContain('Panel')
  })

  it('a panel across its opening takes the extend of its span', () => {
    const m = door()
    const panel = get(m, 'brd_panel')
    if (panel.place?.kind !== 'fills') throw new Error('no fills')
    setBoard(m, 'brd_panel', {
      place: { ...panel.place, across: { rule: 'span', from: P('min'), to: P('max'), extend: [-0.25, -0.5] } },
    })
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(get(r.model, 'brd_panel').dims.t).toBeCloseTo(1.75 - 0.75, 9)
    expect(worldAABB(get(r.model, 'brd_panel')).min[2]).toBeCloseTo(0.25, 9)
  })
})
