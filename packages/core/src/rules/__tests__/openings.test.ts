import { describe, it, expect } from 'vitest'
import { boxesOf, evaluateRules, resolveOpenings } from '../../index.js'
import type { Model, Opening } from '../../index.js'
import { B, P, door } from './fixtures.js'

// The door fixture (fixtures.ts): the Task 5 frame (42 × 80 × 1.75, 5″ stiles, a 5″ top rail)
// plus a 10″ bottom rail and a 5″ middle rail repeating twice between the bottom rail's top
// edge (10) and the top rail's bottom edge (75), spanning the stiles.

const rect = (over: Partial<Omit<Extract<Opening, { kind: 'rect' }>, 'rabbet'>> = {}): Opening => ({
  id: 'opn_rect',
  name: 'Panel opening',
  kind: 'rect',
  plane: 'xy',
  lo: [B('brd_stile_l', 'max'), B('brd_rail_bot', 'max')],
  hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
  rabbet: null,
  ...over,
})

const evaluated = (m: Model): Model => {
  const r = evaluateRules(m)
  expect(r.errors).toEqual([])
  return r.model
}

// The openings of an evaluated model, read against the evaluator's block boxes.
const openingsOf = (m: Model) => resolveOpenings(m, boxesOf(m))

describe('resolveOpenings', () => {
  it('rect opening between stile and rail edges', () => {
    const m = door()
    m.openings.push(rect())
    const { openings, errors } = openingsOf(evaluated(m))
    expect(errors).toEqual([])
    expect(openings.find((o) => o.id === 'opn_rect')).toEqual({
      id: 'opn_rect',
      index: 0,
      plane: 'xy',
      min: [5, 10],
      max: [37, 75],
    })
  })

  it('repeat gaps on the three-panel frame', () => {
    const { openings, errors } = openingsOf(evaluated(door()))
    expect(errors).toEqual([])
    const gaps = openings.filter((o) => o.id === 'opn_gaps')
    expect(gaps.map((o) => o.index)).toEqual([0, 1, 2])
    const ys = [
      [10, 28.333],
      [33.333, 51.667],
      [56.667, 75],
    ]
    gaps.forEach((o, k) => {
      expect(o.plane).toBe('xy')
      // across: the stiles' inner edges, the clear distance without the tenons
      expect(o.min[0]).toBe(5)
      expect(o.max[0]).toBe(37)
      expect(o.max[0] - o.min[0]).toBe(32)
      expect(o.max[1] - o.min[1]).toBeCloseTo(55 / 3, 4)
      expect(o.min[1]).toBeCloseTo(ys[k][0], 3)
      expect(o.max[1]).toBeCloseTo(ys[k][1], 3)
    })
  })

  it('the gaps follow the count', () => {
    const m = door({ mid_rails: 3 })
    const gaps = openingsOf(evaluated(m)).openings.filter((o) => o.id === 'opn_gaps')
    expect(gaps).toHaveLength(4)
    for (const o of gaps) expect(o.max[1] - o.min[1]).toBeCloseTo(12.5, 9)
  })

  it('openings in other planes order their bounds by the plane', () => {
    const m = door()
    m.openings.push(rect({ id: 'opn_xz', plane: 'xz', lo: [P('min'), P('min')], hi: [B('brd_stile_l', 'max'), P('max')] }))
    m.openings.push(rect({ id: 'opn_yz', plane: 'yz', lo: [B('brd_rail_bot', 'max'), P('min')], hi: [P('max'), P('mid')] }))
    const { openings, errors } = openingsOf(evaluated(m))
    expect(errors).toEqual([])
    expect(openings.find((o) => o.id === 'opn_xz')).toEqual({ id: 'opn_xz', index: 0, plane: 'xz', min: [0, 0], max: [5, 1.75] })
    expect(openings.find((o) => o.id === 'opn_yz')).toEqual({ id: 'opn_yz', index: 0, plane: 'yz', min: [10, 0], max: [80, 0.875] })
  })

  it('an opening with no room is refused', () => {
    const m = door()
    m.openings.push(rect({ name: 'Upside down', lo: [B('brd_stile_l', 'max'), B('brd_rail_top', 'min')], hi: [B('brd_stile_r', 'min'), B('brd_rail_bot', 'max')] }))
    const { openings, errors } = openingsOf(evaluated(m))
    expect(errors.map((e) => e.code)).toEqual(['RULE_OPENING_EMPTY'])
    expect(errors[0].boards).toEqual(['brd_rail_top', 'brd_rail_bot'])
    for (const name of ['Upside down', 'Top rail', 'Bottom rail']) expect(errors[0].msg).toContain(name)
    expect(errors[0].msg).toMatch(/\bMake\b/)
    expect(openings.some((o) => o.id === 'opn_rect')).toBe(false)
  })

  it('the gaps of a board that does not repeat are refused', () => {
    const m = door()
    m.openings.push({ id: 'opn_top', name: 'Over the top', kind: 'repeat_gaps', of: 'brd_rail_top' })
    const { errors } = openingsOf(evaluated(m))
    expect(errors.map((e) => e.code)).toEqual(['RULE_OPENING_EMPTY'])
    expect(errors[0].boards).toEqual(['brd_rail_top'])
    expect(errors[0].msg).toContain('Top rail')
  })

  it('an opening against a part that is not there is refused', () => {
    const m = door()
    m.openings.push(rect({ lo: [B('brd_gone', 'max'), B('brd_rail_bot', 'max')] }))
    const { errors } = openingsOf(evaluated(m))
    expect(errors.map((e) => e.code)).toEqual(['RULE_UNKNOWN_ANCHOR'])
    expect(errors[0].msg).toContain('brd_gone')
  })
})
