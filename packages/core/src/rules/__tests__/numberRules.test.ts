import { describe, it, expect } from 'vitest'
import {
  NumberRuleSchema,
  applyOps,
  evalNumberRule,
  evaluateRules,
  resolveNumberRules,
  ruleText,
  validateOps,
} from '../../index.js'
import type { Model, NumberRule, Op } from '../../index.js'
import { frame, mt, type Num } from './fixtures.js'

// ── Fixtures ─────────────────────────────────────────────────────────────────

// Tenon length is 0.6 × the stile width, rounded down to 1/16: 2.6875 at a 4.5″ stile.
const SIXTENTHS: NumberRule = { expr: { op: 'mul', a: 0.6, b: { n: 'stile_w' } }, round: 'down16' }
const TENON_LEN: Num = { name: 'tenon_len', label: 'Tenon length', value: 3, rule: SIXTENTHS, follows: true }

const door = (stileW = 4.5, extra: Num[] = [TENON_LEN]): Model => evaluateRules(frame(stileW, extra)).model

const num = (m: Model, name: string) => {
  const n = m.piece?.numbers.find((x) => x.name === name)
  if (!n) throw new Error(`no number ${name}`)
  return n
}

// Validates, then applies, the way the server does.
function run(m: Model, ops: Op[]): Model {
  const v = validateOps(ops, m)
  expect(v.errors).toEqual([])
  return applyOps(m, v.ops).model
}

const setNumber = (op: Omit<Extract<Op, { op: 'set_number' }>, 'op'>): Op => ({ op: 'set_number', ...op })

const labels = (name: string): string =>
  ({ stile_w: 'Stile width', tenon_len: 'Tenon length', top_rail_w: 'Top rail width' })[name] ?? name

// ── Following ────────────────────────────────────────────────────────────────

describe('a number that follows a rule', () => {
  it('a rule computes its value: 0.6 × stile width rounded down to 1/16', () => {
    const r = evaluateRules(frame(4.5, [TENON_LEN]))
    expect(r.errors).toEqual([])
    expect(num(r.model, 'tenon_len').value).toBe(2.6875)
  })

  it('a following number moves when what it follows moves', () => {
    const after = run(door(), [setNumber({ name: 'stile_w', value: 5 })])
    expect(num(after, 'tenon_len').value).toBe(3)
    expect(num(after, 'tenon_len').follows).toBe(true)
  })

  it('typing a value makes it yours and it stops following', () => {
    const typed = run(door(), [setNumber({ name: 'tenon_len', value: 2.5 })])
    expect(num(typed, 'tenon_len').follows).toBe(false)
    expect(num(typed, 'tenon_len').value).toBe(2.5)
    expect(num(typed, 'tenon_len').rule).toEqual(SIXTENTHS) // it keeps its rule
    const moved = run(typed, [setNumber({ name: 'stile_w', value: 5 })])
    expect(num(moved, 'tenon_len').value).toBe(2.5)
  })

  it('follow the rule again', () => {
    const typed = run(door(), [setNumber({ name: 'tenon_len', value: 2.5 })])
    const again = run(typed, [setNumber({ name: 'tenon_len', follows: true })])
    expect(num(again, 'tenon_len').follows).toBe(true)
    expect(num(again, 'tenon_len').value).toBe(2.6875)
  })

  it('a rule given to a plain number makes it follow; rule null drops it', () => {
    const plain = door(4.5, [{ name: 'tenon_len', label: 'Tenon length', value: 3 }])
    expect(num(plain, 'tenon_len').value).toBe(3)
    const ruled = run(plain, [setNumber({ name: 'tenon_len', rule: SIXTENTHS })])
    expect(num(ruled, 'tenon_len')).toMatchObject({ value: 2.6875, follows: true, rule: SIXTENTHS })
    const dropped = run(ruled, [setNumber({ name: 'tenon_len', rule: null })])
    expect(num(dropped, 'tenon_len')).toMatchObject({ value: 2.6875, follows: true, rule: null })
    const moved = run(dropped, [setNumber({ name: 'stile_w', value: 5 })])
    expect(num(moved, 'tenon_len').value).toBe(2.6875) // no rule: nothing to follow
  })

  it('a new number may be born with a rule and no value', () => {
    const born = run(door(), [setNumber({ name: 'half_stile', label: 'Half stile', rule: { expr: { op: 'div', a: { n: 'stile_w' }, b: 2 }, round: 'none' } })])
    expect(num(born, 'half_stile').value).toBe(2.25)
  })

  it('numbers follow numbers that follow numbers, whatever order they are listed in', () => {
    const half: Num = { name: 'half', label: 'Half', value: 1, rule: { expr: { op: 'div', a: { n: 'tenon_len' }, b: 2 }, round: 'none' }, follows: true }
    const r = evaluateRules(frame(4.5, [half, TENON_LEN])) // half is listed before what it reads
    expect(r.errors).toEqual([])
    expect(num(r.model, 'half').value).toBe(1.34375)
  })

  it('size refs read the piece', () => {
    const third: Num = { name: 'third', label: 'Third', value: 1, rule: { expr: { op: 'mul', a: { size: 2 }, b: 1 / 3 }, round: 'near16' }, follows: true }
    const r = evaluateRules(frame(5, [third])) // 1¾″ thick
    expect(r.errors).toEqual([])
    expect(num(r.model, 'third').value).toBe(0.5625)
  })

  it('size refs read the width and the height', () => {
    const rule = (size: 0 | 1): NumberRule => ({ expr: { size }, round: 'none' })
    const m = frame(5, [
      { name: 'wide', label: 'Wide', value: 1, rule: rule(0), follows: true },
      { name: 'tall', label: 'Tall', value: 1, rule: rule(1), follows: true },
    ])
    const r = evaluateRules(m)
    expect([num(r.model, 'wide').value, num(r.model, 'tall').value]).toEqual([42, 80])
  })

  it('min, max, add and sub', () => {
    const rule = (op: 'min' | 'max' | 'add' | 'sub'): NumberRule => ({ expr: { op, a: { n: 'stile_w' }, b: 3 }, round: 'none' })
    const m = frame(5, ['min', 'max', 'add', 'sub'].map((op) => ({ name: op, label: op, value: 1, rule: rule(op as 'min'), follows: true })))
    const r = evaluateRules(m)
    expect(['min', 'max', 'add', 'sub'].map((n) => num(r.model, n).value)).toEqual([3, 5, 8, 2])
  })

  it('does not touch the model it is given', () => {
    const m = frame(4.5, [TENON_LEN])
    const before = JSON.stringify(m)
    const r = resolveNumberRules(m)
    expect(JSON.stringify(m)).toBe(before)
    expect(num(r.model, 'tenon_len').value).toBe(2.6875)
    expect(r.model).not.toBe(m)
  })

  it('links carry the computed value into boards', () => {
    const m = frame(4.5, [TENON_LEN])
    m.joints = [{ ...mt('jnt_top_l', 'brd_stile_l', 'brd_rail_top'), links: { 'params.depth': 'tenon_len' } }, mt('jnt_top_r', 'brd_stile_r', 'brd_rail_top')]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    const j = r.model.joints.find((x) => x.id === 'jnt_top_l')!
    expect(j.type === 'mortise_tenon' && j.params.depth).toBe(2.6875)
  })
})

// ── Refusals ─────────────────────────────────────────────────────────────────

describe('refusals', () => {
  it('a loop is refused naming every number in it', () => {
    const ops: Op[] = [
      setNumber({ name: 'a', label: 'Alpha', value: 1 }),
      setNumber({ name: 'b', label: 'Beta', value: 1 }),
      setNumber({ name: 'a', rule: { expr: { n: 'b' }, round: 'none' } }),
      setNumber({ name: 'b', rule: { expr: { n: 'a' }, round: 'none' } }),
    ]
    const v = validateOps(ops, door())
    expect(v.ok).toBe(false)
    expect(v.rule_errors.map((e) => e.code)).toEqual(['RULE_NUMBER_LOOP'])
    expect(v.rule_errors[0].numbers).toEqual(['a', 'b'])
    expect(v.rule_errors[0].msg).toContain('Alpha')
    expect(v.rule_errors[0].msg).toContain('Beta')
    expect(v.rule_errors[0].msg).toContain('type a value into one of them')
    expect(v.errors[0]).toContain('RULE_NUMBER_LOOP')
  })

  it('a loop that reaches back through a third number names all three', () => {
    const rule = (n: string): NumberRule => ({ expr: { n }, round: 'none' })
    const m = frame(5, [
      { name: 'a', label: 'Alpha', value: 1, rule: rule('b'), follows: true },
      { name: 'b', label: 'Beta', value: 1, rule: rule('c'), follows: true },
      { name: 'c', label: 'Gamma', value: 1, rule: rule('a'), follows: true },
      { name: 'd', label: 'Delta', value: 1, rule: rule('a'), follows: true }, // reads the loop, is not in it
    ])
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_NUMBER_LOOP'])
    expect(r.errors[0].msg).toContain('Alpha, Beta and Gamma follow each other in a loop: type a value into one of them.')
    expect(r.errors[0].msg).not.toContain('Delta')
    // what is in the loop is left as it was
    expect(['a', 'b', 'c', 'd'].map((n) => num(r.model, n).value)).toEqual([1, 1, 1, 1])
  })

  it('a number that follows itself says so', () => {
    const m = frame(5, [{ name: 'a', label: 'Alpha', value: 1, rule: { expr: { op: 'add', a: { n: 'a' }, b: 1 }, round: 'none' }, follows: true }])
    const r = evaluateRules(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_NUMBER_LOOP'])
    expect(r.errors[0].msg).toBe('Alpha follows itself in a loop: type a value into it.')
  })

  it('a loop is cut by typing a value into one of the numbers', () => {
    const rule = (n: string): NumberRule => ({ expr: { n }, round: 'none' })
    const m = frame(5, [
      { name: 'a', label: 'Alpha', value: 2, rule: rule('b'), follows: false }, // yours
      { name: 'b', label: 'Beta', value: 1, rule: rule('a'), follows: true },
    ])
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(num(r.model, 'b').value).toBe(2)
  })

  it('a rule naming a missing number is refused', () => {
    const v = validateOps([setNumber({ name: 'tenon_len', rule: { expr: { op: 'mul', a: 0.6, b: { n: 'stile_width' } }, round: 'down16' } })], door())
    expect(v.ok).toBe(false)
    expect(v.rule_errors.map((e) => e.code)).toEqual(['RULE_BAD_RULE'])
    expect(v.rule_errors[0].msg).toContain('stile_width')
    expect(v.rule_errors[0].msg).toContain('Tenon length')
    expect(v.rule_errors[0].numbers).toEqual(['tenon_len'])
  })

  it('dividing by zero is refused, and the number stays as it was', () => {
    const zero: Num = { name: 'z', label: 'Zed', value: 7, rule: { expr: { op: 'div', a: { n: 'stile_w' }, b: 0 }, round: 'none' }, follows: true }
    const r = evaluateRules(frame(5, [zero]))
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_RULE'])
    expect(r.errors[0].msg).toBe("Zed can't be worked out from its rule (stile width ÷ 0): type a value instead.")
    expect(num(r.model, 'z').value).toBe(7)
  })

  it('a result that is not more than 0 is refused', () => {
    const neg: Num = { name: 'z', label: 'Zed', value: 7, rule: { expr: { op: 'sub', a: { n: 'stile_w' }, b: 6 }, round: 'none' }, follows: true }
    const r = evaluateRules(frame(5, [neg]))
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_RULE'])
    expect(r.errors[0].msg).toContain("Zed can't be worked out from its rule")
    expect(num(r.model, 'z').value).toBe(7)
  })

  it('a result that rounds down to nothing is refused', () => {
    const tiny: Num = { name: 'z', label: 'Zed', value: 7, rule: { expr: { op: 'div', a: { n: 'stile_w' }, b: 1000 }, round: 'down16' }, follows: true }
    expect(evaluateRules(frame(5, [tiny])).errors.map((e) => e.code)).toEqual(['RULE_BAD_RULE'])
  })

  it('what follows a number that cannot be worked out is left alone, without a second error', () => {
    const zero: Num = { name: 'z', label: 'Zed', value: 7, rule: { expr: { op: 'div', a: { n: 'stile_w' }, b: 0 }, round: 'none' }, follows: true }
    const next: Num = { name: 'y', label: 'Why', value: 9, rule: { expr: { n: 'z' }, round: 'none' }, follows: true }
    const r = evaluateRules(frame(5, [next, zero]))
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_RULE'])
    expect(num(r.model, 'y').value).toBe(9)
  })

  it('set_number needs one of value, rule or follows', () => {
    const v = validateOps([setNumber({ name: 'tenon_len', label: 'Tenon length' })], door())
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain('value')
    expect(v.errors[0]).toContain('rule')
    expect(v.errors[0]).toContain('follows')
  })

  it('a new number needs a label and a value or a rule', () => {
    const noLabel = validateOps([setNumber({ name: 'fresh', value: 1 })], door())
    expect(noLabel.ok).toBe(false)
    expect(noLabel.errors[0]).toContain('needs a label')
    const noValue = validateOps([setNumber({ name: 'fresh', label: 'Fresh', follows: true })], door())
    expect(noValue.ok).toBe(false)
    expect(noValue.errors[0]).toContain('value or a rule')
  })

  it('follows on a number with no rule is refused', () => {
    const v = validateOps([setNumber({ name: 'stile_w', follows: true })], door())
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain('has no rule')
  })

  it('a rule that is not a rule is refused by the schema', () => {
    const bad = validateOps([{ op: 'set_number', name: 'tenon_len', rule: { expr: { op: 'pow', a: 1, b: 2 }, round: 'none' } }], door())
    expect(bad.ok).toBe(false)
    const noRound = validateOps([{ op: 'set_number', name: 'tenon_len', rule: { expr: 1 } }], door())
    expect(noRound.ok).toBe(false)
    expect(NumberRuleSchema.safeParse({ expr: { n: 'a', extra: 1 }, round: 'none' }).success).toBe(false)
  })
})

// ── evalNumberRule ───────────────────────────────────────────────────────────

describe('evalNumberRule', () => {
  it('lists every number it cannot find', () => {
    const rule: NumberRule = { expr: { op: 'add', a: { n: 'nope' }, b: { op: 'mul', a: { n: 'stile_w' }, b: { n: 'also_nope' } } }, round: 'none' }
    expect(evalNumberRule(rule, door())).toEqual({ missing: ['nope', 'also_nope'] })
  })

  it('rounds down and to the nearest 1/16', () => {
    const m = door()
    expect(evalNumberRule({ expr: 0.3, round: 'down16' }, m)).toBe(0.25)
    expect(evalNumberRule({ expr: 0.3, round: 'near16' }, m)).toBe(0.3125)
    expect(evalNumberRule({ expr: 0.3, round: 'none' }, m)).toBe(0.3)
    expect(evalNumberRule({ expr: 0.375, round: 'down16' }, m)).toBe(0.375) // already on a 1/16
  })
})

// ── ruleText ─────────────────────────────────────────────────────────────────

describe('ruleText', () => {
  it('a factor, a round-down', () => {
    expect(ruleText(SIXTENTHS, labels)).toBe('0.6 × stile width, rounded down to 1/16″')
  })

  it('the smaller of, with a bracket and an inch literal', () => {
    const rule: NumberRule = {
      expr: { op: 'min', a: { n: 'tenon_len' }, b: { op: 'div', a: { op: 'sub', a: { n: 'top_rail_w' }, b: 0.25 }, b: 2 } },
      round: 'down16',
    }
    expect(ruleText(rule, labels)).toBe('the smaller of tenon length and (top rail width − 1/4″) ÷ 2, rounded down to 1/16″')
  })

  it('one number, no rounding', () => {
    expect(ruleText({ expr: { n: 'stile_w' }, round: 'none' }, labels)).toBe('stile width')
  })

  it('the nearest 1/16, the larger of, the piece sizes and sums', () => {
    const rule: NumberRule = {
      expr: { op: 'max', a: { op: 'mul', a: { size: 2 }, b: 1 / 3 }, b: { op: 'add', a: { size: 0 }, b: 1.5 } },
      round: 'near16',
    }
    expect(ruleText(rule, labels)).toBe("the larger of the piece's thickness × 1/3 and the piece's width + 1 1/2″, rounded to the nearest 1/16″")
  })

  it('a third, two thirds and a sixth read as fractions; a decimal that is exact stays one (R57, M5.3)', () => {
    const times = (v: number): string => ruleText({ expr: { op: 'mul', a: v, b: { n: 'stile_w' } }, round: 'none' }, labels)
    expect(times(1 / 3)).toBe('1/3 × stile width')
    expect(times(2 / 3)).toBe('2/3 × stile width')
    expect(times(1 / 6)).toBe('1/6 × stile width')
    expect(times(4 / 3)).toBe('1 1/3 × stile width')
    expect(times(0.3333)).toBe('0.3333 × stile width') // typed as a decimal: as typed
    expect(times(0.25)).toBe('0.25 × stile width')
    expect(times(0.6)).toBe('0.6 × stile width')
  })

  it('brackets only where they are needed', () => {
    const sub = (a: NumberRule['expr'], b: NumberRule['expr']): NumberRule['expr'] => ({ op: 'sub', a, b })
    expect(ruleText({ expr: sub({ n: 'stile_w' }, sub({ n: 'tenon_len' }, 1)), round: 'none' }, labels)).toBe('stile width − (tenon length − 1″)')
    expect(ruleText({ expr: sub(sub({ n: 'stile_w' }, { n: 'tenon_len' }), 1), round: 'none' }, labels)).toBe('stile width − tenon length − 1″')
    expect(ruleText({ expr: { op: 'mul', a: { op: 'add', a: { n: 'stile_w' }, b: 1 }, b: 2 }, round: 'none' }, labels)).toBe('(stile width + 1″) × 2')
    expect(ruleText({ expr: { op: 'div', a: { n: 'stile_w' }, b: { op: 'mul', a: 2, b: { n: 'tenon_len' } } }, round: 'none' }, labels)).toBe('stile width ÷ (2 × tenon length)')
    expect(ruleText({ expr: { op: 'add', a: { op: 'min', a: { n: 'stile_w' }, b: 3 }, b: 1 }, round: 'none' }, labels)).toBe('(the smaller of stile width and 3″) + 1″')
  })

  it('an amount off the smaller of two reads differently from an amount off the second one', () => {
    const smaller = { op: 'min', a: { n: 'stile_w' }, b: { n: 'top_rail_w' } } as const
    const offBoth = ruleText({ expr: { op: 'sub', a: smaller, b: 0.25 }, round: 'none' }, labels) // min(A, B) − 1/4″
    const offSecond = ruleText({ expr: { op: 'min', a: { n: 'stile_w' }, b: { op: 'sub', a: { n: 'top_rail_w' }, b: 0.25 } }, round: 'none' }, labels) // min(A, B − 1/4″)
    expect(offBoth).toBe('(the smaller of stile width and top rail width) − 1/4″')
    expect(offSecond).toBe('the smaller of stile width and top rail width − 1/4″')
    expect(offBoth).not.toBe(offSecond)
  })
})
