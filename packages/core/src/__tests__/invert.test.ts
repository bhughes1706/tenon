import { describe, it, expect } from 'vitest'
import { applyOps, evaluateRules, invertOps, validateOps } from '../index.js'
import type { Model, NumberRule, Op } from '../index.js'
import { frame, type Num } from '../rules/__tests__/fixtures.js'

// Core tests for undo of the rules ops. The long list of every other op's inverse is in the
// web's lib/clientOps.test.ts, which reaches invertOps through its re-export.

const SIXTENTHS: NumberRule = { expr: { op: 'mul', a: 0.6, b: { n: 'stile_w' } }, round: 'down16' }
const FOLLOWING: Num = { name: 'tenon_len', label: 'Tenon length', value: 3, rule: SIXTENTHS, follows: true }
const PLAIN: Num = { name: 'tenon_len', label: 'Tenon length', value: 3 }

const start = (n: Num): Model => evaluateRules(frame(4.5, [n])).model
const number = (m: Model, name = 'tenon_len') => m.piece!.numbers.find((x) => x.name === name)!

// Applies `ops` through validateOps and applyOps, then its inverse the same way, and checks that
// the numbers are exactly what they were.
function undoes(before: Model, ops: Op[]): { after: Model; inverse: Op[]; restored: Model } {
  const v = validateOps(ops, before)
  expect(v.errors).toEqual([])
  const after = applyOps(before, v.ops).model
  const inverse = invertOps(v.ops, before)
  expect(inverse.length).toBeGreaterThan(0)
  const back = validateOps(inverse, after)
  expect(back.errors).toEqual([])
  const restored = applyOps(after, back.ops).model
  expect(restored.piece!.numbers).toEqual(before.piece!.numbers)
  return { after, inverse, restored }
}

describe('invertOps: named numbers that follow rules', () => {
  it('set_number on a rule number inverts to its rule, follows and value', () => {
    const before = start(FOLLOWING)
    expect(number(before)).toMatchObject({ value: 2.6875, follows: true, rule: SIXTENTHS })
    const { after, inverse, restored } = undoes(before, [{ op: 'set_number', name: 'tenon_len', value: 2.5 }])
    expect(number(after)).toMatchObject({ value: 2.5, follows: false, rule: SIXTENTHS })
    expect(inverse).toEqual([{ op: 'set_number', name: 'tenon_len', block: null, value: 2.6875, rule: SIXTENTHS, follows: true }])
    expect(number(restored)).toMatchObject({ value: 2.6875, follows: true, rule: SIXTENTHS })
  })

  it('a value typed over a number that was already the user’s goes back to that value, still the user’s', () => {
    const before = start({ ...FOLLOWING, value: 2.5, follows: false })
    const { inverse } = undoes(before, [{ op: 'set_number', name: 'tenon_len', value: 1.5 }])
    expect(inverse).toEqual([{ op: 'set_number', name: 'tenon_len', block: null, value: 2.5, rule: SIXTENTHS, follows: false }])
  })

  it('following the rule again, and keeping a value, are undone', () => {
    const typed = start({ ...FOLLOWING, value: 2.5, follows: false })
    undoes(typed, [{ op: 'set_number', name: 'tenon_len', follows: true }])
    undoes(start(FOLLOWING), [{ op: 'set_number', name: 'tenon_len', follows: false }])
  })

  it('a rule given to a plain number, and a rule taken off, are undone', () => {
    const plain = start(PLAIN)
    const { inverse, after } = undoes(plain, [{ op: 'set_number', name: 'tenon_len', rule: SIXTENTHS }])
    expect(number(after).value).toBe(2.6875)
    expect(inverse).toEqual([{ op: 'set_number', name: 'tenon_len', block: null, value: 3, rule: null, follows: true }])
    undoes(start(FOLLOWING), [{ op: 'set_number', name: 'tenon_len', rule: null }])
  })

  it('the source a number was given is put back, and every inverse names the number’s block', () => {
    const before = start({ ...PLAIN })
    const { inverse, after } = undoes(before, [{ op: 'set_number', name: 'tenon_len', value: 2, block: null, source: 'how_i_build' }])
    expect(number(after)).toMatchObject({ block: null, source: 'how_i_build' })
    expect(inverse).toEqual([{ op: 'set_number', name: 'tenon_len', value: 3, block: null, source: null }])
  })

  it('a number created with a rule is removed again', () => {
    const before = start(PLAIN)
    const { inverse } = undoes(before, [
      { op: 'set_number', name: 'half_stile', label: 'Half stile', rule: { expr: { op: 'div', a: { n: 'stile_w' }, b: 2 }, round: 'none' } },
    ])
    expect(inverse).toEqual([{ op: 'remove_number', name: 'half_stile', block: null }])
  })

  it('a removed rule number comes back with its rule, its block and where it started', () => {
    const before = evaluateRules(frame(4.5, [{ ...FOLLOWING, value: 2.5, follows: false }])).model
    before.piece!.numbers = before.piece!.numbers.map((n) =>
      n.name === 'tenon_len' ? { ...n, block: 'blk_door', source: 'piece' as const } : n,
    )
    const { inverse } = undoes(before, [{ op: 'remove_number', name: 'tenon_len' }])
    expect(inverse).toEqual([
      { op: 'set_number', name: 'tenon_len', value: 2.5, label: 'Tenon length', rule: SIXTENTHS, follows: false, block: 'blk_door', source: 'piece' },
    ])
    undoes(start(FOLLOWING), [{ op: 'remove_number', name: 'tenon_len' }])
  })
})
