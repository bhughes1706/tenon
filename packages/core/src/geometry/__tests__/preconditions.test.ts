import { describe, it, expect } from 'vitest'
import { BoardSchema } from '../../board.js'
import { checkJointPrecondition } from '../preconditions.js'

const board = (
  id: string,
  pos: [number, number, number],
  dims: { l: number; w: number; t: number },
  rot: [number, number, number] = [0, 0, 0],
) =>
  BoardSchema.parse({
    id,
    name: id,
    dims,
    species: 'spc_red_oak',
    transform: { pos, rot },
  })

// A "stile" along x and a "rail" whose end overlaps it by `engage` inches.
const stile = board('brd_stile', [0, 0, 0], { l: 30, w: 2.5, t: 0.75 })
const railEngaging = (engage: number) =>
  board('brd_rail', [15 + 9 - engage, 0, 0], { l: 18, w: 2.5, t: 0.75 }) // rail spans [pos-9, pos+9]

describe('checkJointPrecondition — contact gate (all types)', () => {
  it('rejects a joint between boards that do not touch, teaching the gap', () => {
    const farRail = board('brd_rail', [40, 0, 0], { l: 18, w: 2.5, t: 0.75 })
    const res = checkJointPrecondition('butt', stile, farRail)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/do not touch/)
    expect(res.reason).toMatch(/brd_stile|stile/)
    expect(res.reason).toMatch(/gap of/)
  })

  it('accepts a butt between boards in contact', () => {
    expect(checkJointPrecondition('butt', stile, railEngaging(2)).ok).toBe(true)
  })
})

describe('checkJointPrecondition — mortise_tenon engagement', () => {
  it('rejects engagement below 1/2", naming the measured value', () => {
    const res = checkJointPrecondition('mortise_tenon', stile, railEngaging(0.25))
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/engages/)
    expect(res.reason).toMatch(/0\.25/)
    expect(res.reason).toMatch(/0\.5/)
  })

  it('accepts engagement of at least 1/2"', () => {
    expect(checkJointPrecondition('mortise_tenon', stile, railEngaging(1)).ok).toBe(true)
  })
})

describe('checkJointPrecondition — housing depth', () => {
  it('accepts a shelf seated deeper than t_a/3', () => {
    // shelf overlaps the side fully through its thickness (0.75 ≥ 0.25)
    expect(checkJointPrecondition('housing', stile, railEngaging(4)).ok).toBe(true)
  })

  it('rejects a too-shallow seat with a teaching reason', () => {
    // A wide board barely grazing the side's face: penetration < t_a/3.
    const side = board('brd_side', [0, 0, 0], { l: 30, w: 10, t: 1.5 })
    const shelf = board('brd_shelf', [0, 0, 0.75 + 0.1], { l: 24, w: 10, t: 0.75 }) // overlaps side's top face by 0.05
    const res = checkJointPrecondition('housing', side, shelf, { depth: 0.5 })
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/seats only/)
  })
})

describe('checkJointPrecondition — half_lap crossing', () => {
  it('accepts two boards crossing in plan', () => {
    const a = board('brd_a', [0, 0, 0], { l: 20, w: 3, t: 0.75 })
    const b = board('brd_b', [0, 0, 0], { l: 3, w: 20, t: 0.75 }) // crosses a, same z
    expect(checkJointPrecondition('half_lap', a, b).ok).toBe(true)
  })
})

describe('checkJointPrecondition — relative alignment (§Angle readiness)', () => {
  it('accepts a pair that is square to each other even when the assembly is rotated off-axis', () => {
    // The through-M&T fixture yaw-rotated 30° as a rigid assembly: still square to each
    // other (relative rotation 90°), so preconditions must pass at full engagement.
    const a = board('brd_a', [0, 0, 0], { l: 4, w: 4, t: 1.5 }, [0, 30, 0])
    const b = board(
      'brd_b',
      [0.6249999999999999, 0, 1.0825317547305484],
      { l: 4, w: 3, t: 1.5 },
      [0, 120, 0],
    )
    expect(checkJointPrecondition('mortise_tenon', a, b).ok).toBe(true)
  })

  it('rejects a compound-angle pair with a teaching reason', () => {
    const a = board('brd_a', [0, 0, 0], { l: 4, w: 4, t: 1.5 })
    const b = board('brd_b', [0, 0, 1], { l: 4, w: 3, t: 1.5 }, [0, 45, 0])
    const res = checkJointPrecondition('mortise_tenon', a, b)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/square|compound/)
    expect(res.reason).toMatch(/brd_a/)
  })
})

// ── Stub tenons (designer part A, Task 2) ─────────────────────────────────────
// A ¾″ stile along x with a 3/8-deep, 1/4-wide panel groove on its top edge (+y), facing
// the rail; the rail stands on it (length along y) with its end `engage` into the stile.
const groovedBoard = (
  id: string,
  pos: [number, number, number],
  dims: { l: number; w: number; t: number },
  rot: [number, number, number] = [0, 0, 0],
  grooves: { edge: 'top' | 'bottom' | 'left' | 'right'; depth: number; width: number }[] = [],
  name = id,
) =>
  BoardSchema.parse({
    id,
    name,
    dims,
    species: 'spc_red_oak',
    transform: { pos, rot },
    edge_grooves: grooves.map((g, i) => ({ id: `egv_${id}${i}`, offset: 0, ...g })),
  })

describe('checkJointPrecondition — stub tenons', () => {
  const PANEL_GROOVE = { edge: 'top' as const, depth: 0.375, width: 0.25 }
  const stubStile = (grooves = [PANEL_GROOVE]) =>
    groovedBoard('brd_stile', [0, 0, 0], { l: 24, w: 2.5, t: 0.75 }, [0, 0, 0], grooves)
  const stubRail = (engage: number) =>
    groovedBoard('brd_rail', [0, 1.25 - engage + 3, 0], { l: 6, w: 3, t: 0.75 }, [0, 0, 90])

  it('stub tenon of 3/8 into a 3/8 groove passes', () => {
    expect(checkJointPrecondition('mortise_tenon', stubStile(), stubRail(0.375), { stub: true })).toEqual({ ok: true })
  })

  it('stub tenon must match the groove depth', () => {
    const res = checkJointPrecondition('mortise_tenon', stubStile(), stubRail(0.5), { stub: true })
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/stub tenon/)
    expect(res.reason).toMatch(/0\.375/)
  })

  it('stub tenon needs a groove', () => {
    const res = checkJointPrecondition('mortise_tenon', stubStile([]), stubRail(0.375), { stub: true })
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/add an edge groove/i)
  })

  it('non-stub 3/8 still fails', () => {
    const res = checkJointPrecondition('mortise_tenon', stubStile(), stubRail(0.375))
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/0\.5/)
  })

  it('a joint cannot be both stub and loose', () => {
    const res = checkJointPrecondition('mortise_tenon', stubStile(), stubRail(0.375), { stub: true, loose: true, depth: 1 })
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/stub/)
    expect(res.reason).toMatch(/loose/)
  })
})

// ── Loose tenons (designer part A, Task 2) ────────────────────────────────────
// The pocket door's left stile (5″ wide, 1¾″ thick, standing on world Y, its inside edge at
// x = 5) and a 32″ top rail (5″, grooved ½″ on its bottom edge) whose end meets that edge.
describe('checkJointPrecondition — loose tenons', () => {
  const stile = groovedBoard(
    'brd_stile',
    [2.5, 15, 0.875],
    { l: 30, w: 5, t: 1.75 },
    [0, 0, 90],
    [{ edge: 'bottom', depth: 0.5, width: 0.5 }],
    'left stile',
  )
  const topRail = (overlap: number) =>
    groovedBoard(
      'brd_top',
      [5 - overlap + 16, 27.5, 0.875],
      { l: 32, w: 5, t: 1.75 },
      [0, 0, 0],
      [{ edge: 'bottom', depth: 0.5, width: 0.5 }],
      'top rail',
    )
  const LOOSE = { haunch: 'square', thickness: 0.5, loose: true, depth: 3 }

  it('loose tenon needs touching boards', () => {
    const res = checkJointPrecondition('mortise_tenon', stile, topRail(0.5), LOOSE)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/cut the top rail to meet the left stile/)
    expect(checkJointPrecondition('mortise_tenon', stile, topRail(0), LOOSE)).toEqual({ ok: true })
  })

  it('loose tenon needs a depth', () => {
    const noDepth = { haunch: 'square', thickness: 0.5, loose: true }
    const res = checkJointPrecondition('mortise_tenon', stile, topRail(0), noDepth)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/depth/)
  })

  it("loose tenon can't pass the stile", () => {
    const res = checkJointPrecondition('mortise_tenon', stile, topRail(0), { ...LOOSE, depth: 5 })
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/left stile/)
  })
})
