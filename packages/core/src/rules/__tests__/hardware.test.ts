import { describe, it, expect } from 'vitest'
import {
  HardwareTypeSchema,
  OpSchema,
  applyOps,
  evaluateRules,
  hardwareBox,
  jointLayout,
  makeEmptyModel,
  recomputeWarnings,
  validateOps,
} from '../../index.js'
import type { HardwarePlacement, HardwareType, Model, Op } from '../../index.js'
import { board, door, get, joint, setJoint } from './fixtures.js'

// Hardware on parts (Task 9): where an item sits (measured from the door's edges), the box it
// fills, the warning over a tenon, and the ops that place, move and remove it.

const FLUSH_PULL: HardwareType = HardwareTypeSchema.parse({ name: 'Flush pull', kind: 'flush_pull', size: [2, 2, 0.125], unit_cost: 12, supplier: 'Rockler' })
const POCKET_HANGER: HardwareType = HardwareTypeSchema.parse({ name: 'Pocket hanger', kind: 'pocket_hanger', size: [3, 1.5, 0.5], unit_cost: null, supplier: null })
const EDGE_PULL: HardwareType = HardwareTypeSchema.parse({ name: 'Edge pull', kind: 'edge_pull', size: [1, 3, 0.5], unit_cost: null, supplier: null })

const hw = (over: Partial<HardwarePlacement> = {}): HardwarePlacement => ({
  id: 'hwp_pull',
  type: FLUSH_PULL,
  on: 'brd_stile_l',
  face: 'front',
  u: { from: 'min', dist: 1.5 },
  v: { from: 'min', dist: 36 },
  placed_by: null,
  ...over,
})

// A plain door frame: piece 42 × 80 × 1.75; the stiles are 5 wide and 80 long, turned a quarter
// about z (their length runs up), at x [0, 5] and [37, 42]; the top rail spans between them.
function flatDoor(): Model {
  const m = makeEmptyModel('mdl_hw', 'Hardware')
  m.piece = { size: [42, 80, 1.75], numbers: [], from: null }
  m.boards.push(
    board({ id: 'brd_stile_l', name: 'Left stile', dims: { l: 80, w: 5, t: 1.75 }, transform: { pos: [2.5, 40, 0.875], rot: [0, 0, 90] } }),
    board({ id: 'brd_stile_r', name: 'Right stile', dims: { l: 80, w: 5, t: 1.75 }, transform: { pos: [39.5, 40, 0.875], rot: [0, 0, 90] } }),
    board({ id: 'brd_rail_top', name: 'Top rail', dims: { l: 32, w: 5, t: 1.75 }, transform: { pos: [21, 77.5, 0.875], rot: [0, 0, 0] } }),
  )
  return m
}

describe('hardwareBox', () => {
  it("flush pull 1-1/2 in from the door's edge, 36 in up, on the front face", () => {
    const m = flatDoor()
    const box = hardwareBox(m, hw())
    expect(box).toEqual({ center: [1.5, 36, 1.75 + 0.0625], size: [2, 2, 0.125], normal: [0, 0, 1] })
    // Measured from the right edge, 40½″ lands on the same spot (42 − 40.5 = 1.5).
    expect(hardwareBox(m, hw({ u: { from: 'max', dist: 40.5 } })).center).toEqual([1.5, 36, 1.75 + 0.0625])
    // From the top: 80 − 44 = 36.
    expect(hardwareBox(m, hw({ v: { from: 'max', dist: 44 } })).center).toEqual([1.5, 36, 1.75 + 0.0625])
  })

  it('measured from the door, not the part', () => {
    const m = flatDoor()
    const box = hardwareBox(m, hw({ on: 'brd_stile_r', u: { from: 'max', dist: 1.5 } }))
    expect(box.center[0]).toBe(40.5)
    // …and the same distance from the left edge puts it on the left stile's side of the door.
    expect(hardwareBox(m, hw({ on: 'brd_stile_r', u: { from: 'min', dist: 40.5 } })).center[0]).toBe(40.5)
  })

  it("with no piece, measures from the board's own face edges", () => {
    const m = flatDoor()
    const withPiece = hardwareBox(m, hw({ on: 'brd_rail_top', u: { from: 'min', dist: 1.5 }, v: { from: 'min', dist: 2 } }))
    expect(withPiece.center.slice(0, 2)).toEqual([1.5, 2]) // from the door's edges
    m.piece = null
    // The top rail's face runs x [5, 37], y [75, 80]: from its own edges.
    const own = hardwareBox(m, hw({ on: 'brd_rail_top', u: { from: 'min', dist: 1.5 }, v: { from: 'min', dist: 2 } }))
    expect(own.center.slice(0, 2)).toEqual([6.5, 77])
    expect(own.normal).toEqual([0, 0, 1])
  })

  it('pocket hanger on the top edge', () => {
    const m = flatDoor()
    const box = hardwareBox(
      m,
      hw({ id: 'hwp_hanger', type: POCKET_HANGER, on: 'brd_rail_top', face: 'top', u: { from: 'min', dist: 21 }, v: { from: 'min', dist: 0.875 } }),
    )
    expect(box.normal).toEqual([0, 1, 0])
    // On the top edge the in-plane axes are x (across the door) and z (through its thickness);
    // the box stands on the edge, so it is centred half its height above y = 80.
    expect(box).toEqual({ center: [21, 80.25, 0.875], size: [3, 0.5, 1.5], normal: [0, 1, 0] })
  })

  it("follows the part's turn: a stile's top face looks out of the door's side", () => {
    const m = flatDoor()
    // The left stile is turned a quarter about z, so its local top (Y+) looks along −x.
    const box = hardwareBox(m, hw({ id: 'hwp_edge', type: EDGE_PULL, face: 'top', u: { from: 'min', dist: 36 }, v: { from: 'min', dist: 0.875 } }))
    expect(box.normal).toEqual([-1, 0, 0])
    expect(box.center).toEqual([-0.25, 36, 0.875]) // on the stile's outer edge, 36″ up
    // The back face looks the other way.
    const back = hardwareBox(m, hw({ face: 'back' }))
    expect(back.normal).toEqual([0, 0, -1])
    expect(back.center).toEqual([1.5, 36, -0.0625])
  })

  it('says which part is missing', () => {
    expect(() => hardwareBox(flatDoor(), hw({ on: 'brd_nowhere' }))).toThrow(/brd_nowhere/)
  })
})

// ── The warning ──────────────────────────────────────────────────────────────

// The pocket door's bottom rail: a haunched double tenon, so from the bottom it has a 2⅜″
// haunch, a 2⅜″ tenon, a 2⅜″ stub, a 2⅜″ tenon and a ½″ shoulder. Built from the three-panel
// door, then evaluated as the server stores it.
function pocketDoor(): Model {
  let m = door()
  for (const [id, stile] of [['jnt_bot_l', 'brd_stile_l'], ['jnt_bot_r', 'brd_stile_r']] as const) {
    m = setJoint(m, id, joint({ id, a: stile, b: 'brd_rail_bot', params: { depth: 3, thickness: 0.5, twin: true, haunch: 'square' } }))
  }
  const r = evaluateRules(m)
  expect(r.errors).toEqual([])
  return r.model
}

const overTenon = (m: Model) => recomputeWarnings(m).filter((w) => w.code === 'HARDWARE_OVER_TENON')

describe('HARDWARE_OVER_TENON', () => {
  it('starts from the layout the screen shows: the lower tenon runs 2 3/8 to 4 3/4 up', () => {
    const m = pocketDoor()
    const lay = jointLayout(get(m, 'brd_stile_l'), get(m, 'brd_rail_bot'), m.joints.find((j) => j.id === 'jnt_bot_l')!.params as never)!
    expect(lay.tenonBands).toEqual([[2.375, 4.75], [7.125, 9.5]])
  })

  it('a pull over a tenon warns, with how deep a recess can go', () => {
    const m = pocketDoor()
    m.hardware = [hw({ v: { from: 'min', dist: 5 } })] // a 2″ pull, 4″ to 6″ up
    const [w, ...rest] = overTenon(m)
    expect(rest).toEqual([])
    expect(w.msg).toContain('5/8″')
    expect(w.msg).toContain('Flush pull')
    expect(w.msg).toContain('the joint between Bottom rail and Left stile')
    expect(w.boards).toEqual(['brd_stile_l'])
    expect(w.joints).toEqual(['jnt_bot_l'])
  })

  it('a pull at 36 in up does not warn', () => {
    const m = pocketDoor()
    m.hardware = [hw()]
    expect(overTenon(m)).toEqual([])
  })

  it('a pull in the gap between tenons, or beside the mortise, does not warn', () => {
    const m = pocketDoor()
    // Pull 1″ round 6″ up: between the lower tenon (to 4¾″) and the upper (from 7⅛″); the
    // stub there is groove-deep and is not a tenon.
    m.hardware = [hw({ type: { ...FLUSH_PULL, size: [1, 1, 0.125] }, v: { from: 'min', dist: 6 } })]
    expect(overTenon(m)).toEqual([])
    // Over the lower tenon's height but outboard of the mortise (x < 2: the mortise runs from
    // the stile's inner edge, 5″, 3″ back).
    m.hardware = [hw({ u: { from: 'min', dist: 0.9 }, v: { from: 'min', dist: 4 } })]
    expect(overTenon(m)).toEqual([])
  })

  it('warns on the back face too, and on the right stile', () => {
    const m = pocketDoor()
    m.hardware = [hw({ id: 'hwp_back', face: 'back', v: { from: 'min', dist: 5 } }), hw({ id: 'hwp_right', on: 'brd_stile_r', u: { from: 'max', dist: 1.5 }, v: { from: 'min', dist: 5 } })]
    const w = overTenon(m)
    expect(w.map((x) => x.boards)).toEqual([['brd_stile_l'], ['brd_stile_r']])
    expect(w.every((x) => x.msg.includes('5/8″'))).toBe(true)
  })

  it('keeps no warning for a model with no hardware, or a free board', () => {
    expect(overTenon(pocketDoor())).toEqual([])
    const m = flatDoor()
    m.hardware = [hw()]
    expect(overTenon(m)).toEqual([])
  })
})

// ── Off its part ─────────────────────────────────────────────────────────────

const codesOf = (m: Model) => recomputeWarnings(m).map((w) => w.code)
const offPart = (m: Model) => recomputeWarnings(m).filter((w) => w.code === 'HARDWARE_OFF_PART')

describe('HARDWARE_OFF_PART', () => {
  it('a door narrowed under a pull leaves it off its stile: a warning, not a refusal', () => {
    // The three-panel door, 42 wide: a pull 39 1/2″ from the left edge, on the right stile
    // (x 37 to 42). Narrowed to 30″, the stile runs 25 to 30 and the pull stays at 39 1/2.
    const m = evaluateRules(door()).model
    m.hardware = [hw({ on: 'brd_stile_r', u: { from: 'min', dist: 39.5 } })]
    expect(offPart(m)).toEqual([])

    const v = validateOps([{ op: 'set_piece_size', size: [30, 80, 1.75] }], m)
    expect(v.errors).toEqual([]) // the resize is not blocked
    const narrowed = applyOps(m, v.ops).model
    const [w, ...rest] = offPart(narrowed)
    expect(rest).toEqual([])
    expect(w.boards).toEqual(['brd_stile_r'])
    expect(w.msg).toContain('Flush pull on Right stile')
    expect(w.msg).toContain("10 1/2″ past Right stile's right edge") // its far side, 39 1/2 + 1, less 30
    expect(w.msg).toContain("measured from the piece's edges")
    expect(w.msg).toContain('update_hardware')
    expect(w.msg).not.toContain('put it on') // nothing is there to put it on
  })

  it('measured from the wrong edge, it sits on another part: names the part it sits on', () => {
    // On the right stile, but 1 1/2″ from the door's LEFT edge: over the left stile, and over the
    // bottom rail's lower tenon there (4″ to 6″ up). The tenon check reads the right stile's
    // joints, which are nowhere near, so before this warning nothing was said at all.
    const m = pocketDoor()
    m.hardware = [hw({ on: 'brd_stile_r', u: { from: 'min', dist: 1.5 }, v: { from: 'min', dist: 5 } })]
    const [w, ...rest] = offPart(m)
    expect(rest).toEqual([])
    expect(w.boards).toEqual(['brd_stile_r', 'brd_stile_l'])
    expect(w.msg).toContain('Flush pull on Right stile')
    expect(w.msg).toContain("past Right stile's left edge")
    expect(w.msg).toContain('update_hardware')
    expect(w.msg).toContain('put it on Left stile, where it now sits')
    expect(codesOf(m)).not.toContain('HARDWARE_OVER_TENON')
  })

  it('a pull half off its stile warns off-part instead of over the tenon', () => {
    // 4 1/2″ from the left edge: x 3 1/2 to 5 1/2, past the left stile's inner edge (5), over
    // its lower tenon's height.
    const m = pocketDoor()
    m.hardware = [hw({ u: { from: 'min', dist: 4.5 }, v: { from: 'min', dist: 5 } })]
    const codes = codesOf(m)
    expect(codes).toContain('HARDWARE_OFF_PART')
    expect(codes).not.toContain('HARDWARE_OVER_TENON')
    expect(offPart(m)[0].msg).toContain("1/2″ past Left stile's right edge")
  })

  it("over a rail's own tenon it sits on the stile the tenon is in", () => {
    // On the bottom rail, 3″ to 5″ across: over the rail's tenon, inside the left stile (the
    // rail's shoulder is at 5).
    const m = pocketDoor()
    m.hardware = [hw({ on: 'brd_rail_bot', u: { from: 'min', dist: 4 }, v: { from: 'min', dist: 5 } })]
    const [w, ...rest] = offPart(m)
    expect(rest).toEqual([])
    expect(w.boards).toEqual(['brd_rail_bot', 'brd_stile_l'])
    expect(w.msg).toContain('Flush pull on Bottom rail sits over Left stile')
    expect(w.msg).toContain('put it on Left stile, where it now sits')
  })

  it('an item on its part gives no warning, on a face or an edge', () => {
    const m = pocketDoor()
    m.hardware = [
      hw(),
      hw({ id: 'hwp_right', on: 'brd_stile_r', u: { from: 'max', dist: 1.5 } }),
      // the starter's edge pull: 3 1/2″ up the stile's outer edge, 1″ through its 1 3/4″
      hw({ id: 'hwp_edge', type: { ...EDGE_PULL, size: [3.5, 1, 0.125] }, face: 'top', u: { from: 'min', dist: 36 }, v: { from: 'min', dist: 0.875 } }),
      hw({ id: 'hwp_hanger', type: POCKET_HANGER, on: 'brd_rail_top', face: 'top', u: { from: 'min', dist: 21 }, v: { from: 'min', dist: 0.875 } }),
    ]
    expect(offPart(m)).toEqual([])
    // an edge pull 3″ through the 1 3/4″ stile's edge does not fit on it
    m.hardware = [hw({ id: 'hwp_edge', type: EDGE_PULL, face: 'top', u: { from: 'min', dist: 36 }, v: { from: 'min', dist: 0.875 } })]
    expect(offPart(m)[0].msg).toContain("5/8″ past Left stile's front face")
    // with no piece, measured from the board's own edges: on it, then past its end
    const free = flatDoor()
    free.piece = null
    free.hardware = [hw({ on: 'brd_rail_top', u: { from: 'min', dist: 1.5 }, v: { from: 'min', dist: 2 } })]
    expect(offPart(free)).toEqual([])
    free.hardware = [hw({ on: 'brd_rail_top', u: { from: 'min', dist: 40 }, v: { from: 'min', dist: 2 } })]
    expect(offPart(free).map((w) => w.boards)).toEqual([['brd_rail_top']])
  })
})

// ── The ops ──────────────────────────────────────────────────────────────────

// The three-panel door as the server stores it, and ops as validateOps hands them over.
const stored = (): Model => {
  const r = evaluateRules(door())
  expect(r.errors).toEqual([])
  return r.model
}
const apply = (m: Model, ops: unknown[]) => applyOps(m, ops.map((o) => OpSchema.parse(o) as Op))
const add = (placement: Record<string, unknown>) => ({ op: 'add_hardware', placement })
const PULL = { id: 'hwp_pull', type: FLUSH_PULL, on: 'brd_stile_l', face: 'front', u: { from: 'min', dist: 1.5 }, v: { from: 'min', dist: 36 }, placed_by: null }

describe('hardware ops', () => {
  it('add_hardware, update_hardware and remove_hardware', () => {
    const m0 = stored()
    const v = validateOps([add(PULL)], m0)
    expect(v.errors).toEqual([])
    const r1 = applyOps(m0, v.ops)
    expect(r1.applied).toEqual(['hwp_pull'])
    expect(r1.model.hardware).toEqual([PULL])

    const r2 = apply(r1.model, [{ op: 'update_hardware', id: 'hwp_pull', patch: { v: { from: 'max', dist: 30 }, face: 'back' } }])
    expect(r2.model.hardware).toEqual([{ ...PULL, face: 'back', v: { from: 'max', dist: 30 } }])
    // the box follows the patch: 80 − 30 = 50 up, on the back face
    expect(hardwareBox(r2.model, r2.model.hardware[0]).center).toEqual([1.5, 50, -0.0625])

    const r3 = apply(r2.model, [{ op: 'remove_hardware', id: 'hwp_pull' }])
    expect(r3.model.hardware).toEqual([])
  })

  it('assigns an hwp_ id when none is given', () => {
    const { id: _id, ...noId } = PULL
    const v = validateOps([add(noId)], stored())
    expect(v.errors).toEqual([])
    const r = applyOps(stored(), v.ops)
    expect(r.applied).toHaveLength(1)
    expect(r.applied[0]).toMatch(/^hwp_/)
    expect(r.applied[0]).not.toContain('__')
    expect(r.model.hardware[0].id).toBe(r.applied[0])
  })

  it('may be placed on a board added in the same batch', () => {
    const v = validateOps(
      [
        { op: 'add_board', board: { id: 'brd_slab', name: 'Slab', dims: { l: 30, w: 20, t: 0.75 }, species: 'spc_red_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } } },
        add({ ...PULL, on: 'brd_slab' }),
      ],
      stored(),
    )
    expect(v.errors).toEqual([])
  })

  it('refuses hardware on a floating panel, and says where it goes', () => {
    const v = validateOps([add({ ...PULL, on: 'brd_panel' })], stored())
    expect(v.ok).toBe(false)
    expect(v.errors).toHaveLength(1)
    expect(v.errors[0]).toContain('Hardware goes on a stile, a rail or a slab door, not on a panel: the panel moves in its grooves.')
    expect(v.errors[0]).toContain('Panel')
    // moving existing hardware onto the panel is refused the same way
    const m = stored()
    m.hardware = [hw()]
    const u = validateOps([{ op: 'update_hardware', id: 'hwp_pull', patch: { on: 'brd_panel' } }], m)
    expect(u.ok).toBe(false)
    expect(u.errors[0]).toContain('not on a panel')
  })

  it('refuses hardware on a copy the rules made, like any other op naming one', () => {
    const m = stored()
    const copy = m.boards.find((b) => b.generated?.from === 'brd_rail_mid')!
    const v = validateOps([add({ ...PULL, on: copy.id })], m)
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain(`${copy.name} is copy ${copy.generated!.index} of Middle rail; change Middle rail instead`)

    m.hardware = [hw()]
    const u = validateOps([{ op: 'update_hardware', id: 'hwp_pull', patch: { on: copy.id } }], m)
    expect(u.ok).toBe(false)
    expect(u.errors[0]).toContain(`is copy ${copy.generated!.index} of Middle rail; change Middle rail instead`)
  })

  it("names the boards that exist when hardware is placed on one that doesn't", () => {
    const v = validateOps([add({ ...PULL, on: 'brd_nowhere' })], stored())
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain("board 'brd_nowhere' does not exist")
    expect(v.errors[0]).toContain('brd_stile_l')
  })

  it("refuses a duplicate id and ids that aren't there; '__' in an id is ordinary", () => {
    const m = stored()
    // The rules never copy hardware, so no copy could have its id (R26).
    expect(validateOps([add({ ...PULL, id: 'hwp_a__b' })], m).errors).toEqual([])
    m.hardware = [hw()]
    expect(validateOps([add(PULL)], m).errors[0]).toContain("hardware 'hwp_pull' already exists")
    const u = validateOps([{ op: 'update_hardware', id: 'hwp_gone', patch: {} }], m)
    expect(u.errors[0]).toContain("hardware 'hwp_gone' does not exist")
    expect(u.errors[0]).toContain('hwp_pull')
    expect(validateOps([{ op: 'remove_hardware', id: 'hwp_gone' }], m).errors[0]).toContain("hardware 'hwp_gone' does not exist")
  })

  it('refuses a shape it does not know', () => {
    expect(validateOps([add({ ...PULL, colour: 'brass' })], stored()).ok).toBe(false)
    expect(validateOps([{ op: 'update_hardware', id: 'hwp_pull', patch: { dist: 3 } }], stored()).ok).toBe(false)
    expect(validateOps([add({ ...PULL, u: { from: 'middle', dist: 1 } })], stored()).ok).toBe(false)
  })

  it('a board with hardware on it cannot be removed until the hardware moves', () => {
    const m = stored()
    m.boards.push(board({ id: 'brd_slab', name: 'Slab', dims: { l: 30, w: 20, t: 0.75 } }))
    m.hardware = [hw({ on: 'brd_slab' })]
    const v = validateOps([{ op: 'remove_board', id: 'brd_slab' }], m)
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain('Slab is still in use')
    expect(v.errors[0]).toContain('Flush pull is on it')
    expect(v.errors[0]).toContain('update_hardware')
    // moving the hardware first, in the same batch, clears it
    const moved = validateOps(
      [{ op: 'update_hardware', id: 'hwp_pull', patch: { on: 'brd_stile_l' } }, { op: 'remove_board', id: 'brd_slab' }],
      m,
    )
    expect(moved.errors).toEqual([])
  })

  it("measures from the piece's edges, so a wider door keeps the item the same distance from its edge", () => {
    const m = stored()
    m.hardware = [hw({ on: 'brd_stile_r', u: { from: 'max', dist: 1.5 } })]
    expect(hardwareBox(m, m.hardware[0]).center[0]).toBe(40.5)
    const r = apply(m, [{ op: 'set_piece_size', size: [48, 80, 1.75] }])
    expect(r.model.hardware).toEqual(m.hardware) // evaluation leaves it alone
    expect(hardwareBox(r.model, r.model.hardware[0]).center[0]).toBe(46.5) // the right stile moved with the edge
  })
})
