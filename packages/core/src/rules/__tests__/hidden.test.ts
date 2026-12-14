import { describe, it, expect } from 'vitest'
import { BoardSchema, JointSchema, makeEmptyModel, spanEndEngagement } from '../../index.js'
import type { Board, Model, RuleError } from '../../index.js'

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
