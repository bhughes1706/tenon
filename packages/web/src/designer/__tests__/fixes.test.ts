import { describe, it, expect } from 'vitest'
import { evaluateRules, removeSplit } from '@tenon/core'
import type { Model, RuleError } from '@tenon/core'
import { railOf, readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { jointKindOps, numberOps, throughOps } from '../model/doorOps.js'
import { fixFor } from '../model/fixes.js'
import { change, refused, starter } from './fixtures.js'

// fixFor: the button a refusal offers, as the batch it sends. The refusals come from the engine
// (validateOps on a real edit); the fix must then be a batch the engine accepts.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))

// The rule error the engine gives for `ops` on `m`, by code (and joint, when given).
function ruleError(m: Model, ops: unknown[], code: RuleError['code'], jointId?: string): RuleError {
  const r = refused(m, ops)
  expect(r.ok).toBe(false)
  return must(r.rule_errors.find((e) => e.code === code && (!jointId || (e.joints ?? []).includes(jointId))))
}

// The pocket door with its lock rail one of 0 parts: a hand-built document (an edit can't write
// it), which the rules refuse with RULE_BAD_COUNT naming the rail.
const MID = 'sec_three_panel_1'
function noCount(m: Model): RuleError {
  const bad: Model = {
    ...m,
    boards: m.boards.map((b) =>
      b.id === 'brd_three_panel_6' && b.place?.kind === 'axes' && b.place.y.rule === 'divide' ? { ...b, place: { ...b.place, y: { ...b.place.y, count: 0 } } } : b,
    ),
  }
  return must(evaluateRules(bad).errors.find((e) => e.code === 'RULE_BAD_COUNT'))
}

describe('fixFor', () => {
  const m = starter('Three-panel door')
  const door = doorOf(m)

  it('a tenon too long for the stile: make it a through tenon', () => {
    const e = ruleError(m, numberOps(m, 'tenon_len', 5), 'RULE_TENON_TOO_LONG')
    const fix = must(fixFor(e, m, door))
    expect(fix.label).toBe('Make it a through tenon')
    expect(fix.ops).toEqual(throughOps(m, door, true))
    // The typed length is dropped: the door goes through, the tenon length stays 3.
    const after = change(m, fix.ops)
    expect(doorOf(after).groups.every((r) => r.through)).toBe(true)
    expect(doorOf(after).nums.tenon_len).toBe(3)
  })

  it('a loose tenon too long for the stile: no fix', () => {
    const loose = change(m, jointKindOps(m, door, 'top', 'loose'))
    const e = ruleError(loose, numberOps(loose, 'tenon_len', 5), 'RULE_TENON_TOO_LONG', 'jnt_three_panel_1')
    expect(e.msg).toMatch(/loose tenon/)
    expect(fixFor(e, loose, doorOf(loose))).toBeNull()
  })

  it('no middle rails: remove the middle rail (core\'s removeSplit)', () => {
    const e = noCount(m)
    expect(e.boards).toEqual(['brd_three_panel_6'])
    const fix = must(fixFor(e, m, door))
    expect(fix.label).toBe('Remove the middle rail')
    expect(fix.ops.map((o) => o.op)).toEqual(removeSplit(m, 'blk_three_panel_1', MID).map((o) => o.op))
    const after = change(m, fix.ops)
    expect(railOf(doorOf(after), MID)).toBeNull()
    expect(doorOf(after).panels).toHaveLength(1)
  })

  it('a span too short: no fix', () => {
    const e = ruleError(m, numberOps(m, 'stile_w', 22), 'RULE_SPAN_TOO_SHORT')
    expect(fixFor(e, m, door)).toBeNull()
  })

  it('a model that is not a door: no fix', () => {
    expect(fixFor(noCount(m), m, null)).toBeNull()
  })
})
