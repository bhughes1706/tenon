import { describe, it, expect } from 'vitest'
import {
  HardwarePlacementSchema,
  HardwareTypeSchema,
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  evaluateRules,
  frameBlock,
  hardwareBox,
  hingeCount,
  holeNotes,
  isHinge,
  makeFrameDoorOps,
  partNames,
  seqIds,
  slideLength,
} from '../../index.js'
import type { BlockBox, FrameBlock, FrameDoorSpec, HardwareType, Model } from '../../index.js'
import { build, change } from '../blocks/__tests__/helpers.js'

// Hardware is data (build 2a, Task 6; cabinets design §10): a hardware type says what it is, how it
// mounts, and the clearances a slide or a hinge needs. Every type stored before still reads as it did.

const starter = (key: string): HardwareType => {
  const t = STARTER_HARDWARE.find((x) => x.key === key)
  if (!t) throw new Error(`no starter ${key}`)
  return t
}

// The six types as they were stored before this task: no what, mount, slide, hinge, holes or key.
const STORED = [
  { name: 'Pocket door hanger', kind: 'pocket_hanger', size: [3, 1.5, 1.5], unit_cost: null, supplier: null, what: 'hanger', mount: 'edge' },
  { name: 'Flush cup pull, 2″ round', kind: 'flush_pull', size: [2, 2, 0.125], unit_cost: null, supplier: null, what: 'pull', mount: 'face' },
  { name: 'Edge pull', kind: 'edge_pull', size: [3.5, 1, 0.125], unit_cost: null, supplier: null, what: 'pull', mount: 'face' },
  { name: 'Butt hinge, 3″', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null, what: 'hinge', mount: 'edge' },
  { name: 'Knob, 1¼″', kind: 'knob', size: [1.25, 1.25, 1.125], unit_cost: null, supplier: null, what: 'knob', mount: 'face' },
  { name: 'Bar pull, 5″', kind: 'bar_pull', size: [5.5, 0.5, 1.25], unit_cost: null, supplier: null, what: 'pull', mount: 'face' },
] as const

describe('a hardware type is data', () => {
  it('a stored hardware type reads as before, with what and mount from its kind', () => {
    for (const { what, mount, ...stored } of STORED) {
      const got = HardwareTypeSchema.parse(stored)
      expect(got).toEqual({ ...stored, what, mount, slide: null, hinge: null, holes: [], key: null })
    }
    // An even older one, with no cost or supplier either.
    expect(HardwareTypeSchema.parse({ name: 'Pocket hanger', kind: 'pocket_hanger', size: [2, 4, 0.5] })).toEqual({
      name: 'Pocket hanger',
      kind: 'pocket_hanger',
      what: 'hanger',
      mount: 'edge',
      size: [2, 4, 0.5],
      unit_cost: null,
      supplier: null,
      slide: null,
      hinge: null,
      holes: [],
      key: null,
    })
  })

  it('a stored placement and a stored model read as before, with no fill having placed it', () => {
    const placement = { id: 'hwp_a', type: { name: 'Knob', kind: 'knob', size: [1, 1, 1] }, on: 'brd_a', face: 'front', u: { from: 'min', dist: 1 }, v: { from: 'min', dist: 2 } }
    const parsed = HardwarePlacementSchema.parse(placement)
    expect(parsed.placed_by).toBeNull()
    expect(parsed.type).toMatchObject({ kind: 'knob', what: 'knob', mount: 'face', key: null })
    expect(HardwarePlacementSchema.parse({ ...placement, placed_by: 'blk_fill' }).placed_by).toBe('blk_fill')
    expect(HardwarePlacementSchema.safeParse({ ...placement, placed_by: 'brd_a' }).success).toBe(false)
  })

  it('what and mount given are kept; a new kind needs both', () => {
    const slide = starter('slide_side_full')
    expect(HardwareTypeSchema.parse({ ...slide, kind: 'knob', what: 'pull' })).toMatchObject({ kind: 'knob', what: 'pull', mount: 'between' })
    // `kind` is an open word, and so is `what`: the old six stay valid.
    expect(HardwareTypeSchema.safeParse({ ...slide, kind: 'Side Slide' }).success).toBe(false)
    expect(HardwareTypeSchema.safeParse({ ...slide, what: '2 slide' }).success).toBe(false)
    expect(HardwareTypeSchema.safeParse({ ...slide, mount: 'on_top' }).success).toBe(false)
    // A word the six don't know has nothing to fill what and mount from.
    const { what: _w, mount: _m, ...bare } = slide
    const refused = HardwareTypeSchema.safeParse(bare)
    expect(refused.success).toBe(false)
    expect(JSON.stringify(refused.error!.issues.map((i) => i.path))).toContain('what')
  })

  it('a slide and a hinge are checked: lengths ascend, counts end in a catch-all', () => {
    const slide = starter('slide_side_full')
    const hinge = starter('hinge_ff_half')
    const bad = (t: object) => HardwareTypeSchema.safeParse(t).success
    expect(bad({ ...slide, slide: { ...slide.slide, lengths: [12, 10] } })).toBe(false)
    expect(bad({ ...slide, slide: { ...slide.slide, lengths: [0, 10] } })).toBe(false)
    expect(bad({ ...slide, slide: { ...slide.slide, side_clear: -0.1 } })).toBe(false)
    expect(bad({ ...slide, slide: { ...slide.slide, lengths: [] } })).toBe(true) // any length
    expect(HardwareTypeSchema.parse({ ...slide, slide: { ...slide.slide, bottom_recess: undefined } }).slide!.bottom_recess).toBeNull()
    expect(bad({ ...hinge, hinge: { ...hinge.hinge, counts: [{ up_to: 40, count: 2 }] } })).toBe(false) // the last up_to is null
    expect(bad({ ...hinge, hinge: { ...hinge.hinge, counts: [{ up_to: null, count: 2 }, { up_to: 60, count: 3 }] } })).toBe(false)
    expect(bad({ ...hinge, hinge: { ...hinge.hinge, counts: [{ up_to: 60, count: 3 }, { up_to: 40, count: 2 }, { up_to: null, count: 4 }] } })).toBe(false) // ascending
    expect(bad({ ...hinge, hinge: { ...hinge.hinge, counts: [{ up_to: null, count: 0 }] } })).toBe(false)
    expect(bad({ ...hinge, hinge: { ...hinge.hinge, counts: [{ up_to: null, count: 2 }] } })).toBe(true)
    expect(bad({ ...hinge, hinge: { ...hinge.hinge, overlays: [-1] } })).toBe(false)
    expect(bad({ ...hinge, holes: [{ what: 'hinge cup', dia: 0, depth: 0.5, note: '' }] })).toBe(false)
    expect(bad({ ...hinge, slide: null, hinge: null, holes: [] })).toBe(true)
  })

  it('every starter entry parses, and its key is its own', () => {
    expect(STARTER_HARDWARE).toHaveLength(10)
    for (const t of STARTER_HARDWARE) expect(HardwareTypeSchema.parse(t)).toEqual(t)
    expect(STARTER_HARDWARE.map((t) => t.key)).toEqual([
      'pocket_hanger',
      'flush_pull',
      'edge_pull',
      'butt_hinge',
      'knob',
      'bar_pull',
      'slide_side_full',
      'slide_under',
      'hinge_ff_half',
      'hinge_inset',
    ])
    expect(new Set(STARTER_HARDWARE.map((t) => t.key)).size).toBe(STARTER_HARDWARE.length)
    // The six keep their order and their figures; they now say what they are.
    for (const [i, { what, mount, ...stored }] of STORED.entries()) {
      expect(STARTER_HARDWARE[i]).toMatchObject({ ...stored, what, mount, slide: null, hinge: null, holes: [] })
    }
  })

  it('the four new entries carry the figures the plan gives', () => {
    const cup = { what: 'hinge cup', dia: 1.375, depth: 0.5, note: '35 mm cup' }
    const screws = { what: 'slide screws', dia: 0.15625, depth: 0.5, note: "per the maker's sheet" }
    const counts = [
      { up_to: 40, count: 2 },
      { up_to: 60, count: 3 },
      { up_to: null, count: 4 },
    ]
    expect(starter('slide_side_full')).toMatchObject({
      name: 'Side-mount slide, full extension',
      kind: 'side_slide',
      what: 'slide',
      mount: 'between',
      unit_cost: 18,
      slide: { side_clear: 0.5, top_clear: 0.5, bottom_clear: 0.5, back_clear: 1, lengths: [10, 12, 14, 16, 18, 20, 22, 24], bottom_recess: null },
      hinge: null,
      holes: [screws],
    })
    expect(starter('slide_under')).toMatchObject({
      name: 'Undermount slide, full extension',
      kind: 'under_slide',
      what: 'slide',
      mount: 'between',
      unit_cost: 45,
      slide: { side_clear: 0.3125, top_clear: 0.25, bottom_clear: 0.5, back_clear: 0.25, lengths: [9, 12, 15, 18, 21], bottom_recess: 0.5 },
      hinge: null,
      holes: [screws],
    })
    expect(starter('hinge_ff_half')).toMatchObject({
      name: 'Concealed hinge, face frame, 1/2″ overlay',
      kind: 'concealed_hinge',
      what: 'hinge',
      mount: 'face',
      unit_cost: 6,
      slide: null,
      hinge: { overlays: [0.5], gap: 0.125, counts, from_ends: 3, cup_from_edge: 0.875 },
      holes: [cup],
    })
    expect(starter('hinge_inset')).toMatchObject({
      name: 'Concealed hinge, inset',
      kind: 'concealed_hinge',
      what: 'hinge',
      mount: 'face',
      unit_cost: 7,
      slide: null,
      hinge: { overlays: [0], gap: 0.0625, counts, from_ends: 3, cup_from_edge: 0.875 },
      holes: [cup],
    })
  })
})

describe('slideLength, hingeCount and holeNotes', () => {
  it('slideLength picks the longest that fits', () => {
    const slide = starter('slide_side_full').slide!
    expect(slideLength(slide, 22.75)).toBe(22)
    expect(slideLength(slide, 22)).toBe(22) // exactly
    expect(slideLength(slide, 9)).toBeNull()
    expect(slideLength(slide, 100)).toBe(24)
    expect(slideLength({ ...slide, lengths: [] }, 22.75)).toBe(22.75) // any length
    expect(slideLength({ ...slide, lengths: [] }, 0)).toBeNull()
    expect(slideLength(slide, NaN)).toBeNull()
  })

  it('hingeCount: 2 up to 40″, 3 up to 60″, 4 above', () => {
    const hinge = starter('hinge_ff_half').hinge!
    for (const [height, count] of [
      [39.9, 2],
      [40, 2],
      [40.1, 3],
      [60, 3],
      [61, 4],
      [100, 4],
      [10, 2],
    ] as const) {
      expect(hingeCount(hinge, height)).toBe(count)
    }
  })

  it('isHinge: any entry that is a hinge, whatever its kind', () => {
    expect(isHinge(starter('butt_hinge'))).toBe(true)
    expect(isHinge(starter('hinge_inset'))).toBe(true)
    expect(isHinge(HardwareTypeSchema.parse({ ...starter('knob'), kind: 'strap_hinge', what: 'hinge' }))).toBe(true)
    expect(isHinge(starter('slide_under'))).toBe(false)
    expect(isHinge(starter('knob'))).toBe(false)
  })

  it('holeNotes tells each hole, for the count placed', () => {
    const f = (n: number) => `${n}`
    expect(holeNotes(starter('hinge_ff_half'), 2, f)).toEqual(['Hinge cup: 1.375 hole, 0.5 deep (35 mm cup) ×2'])
    // One hole says nothing of a count: "×1" is noise, and a count of two or more is "×N".
    expect(holeNotes(starter('slide_under'), 1, f)).toEqual(["Slide screws: 0.15625 hole, 0.5 deep (per the maker's sheet)"])
    expect(holeNotes(starter('slide_under'), 2, f)).toEqual(["Slide screws: 0.15625 hole, 0.5 deep (per the maker's sheet) ×2"])
    expect(holeNotes(starter('knob'), 3, f)).toEqual([])
    // With the cut list's inches.
    const inches = (n: number) => `${n === 1.375 ? '1 3/8' : n === 0.5 ? '1/2' : n}″`
    expect(holeNotes(starter('hinge_ff_half'), 2, inches)).toEqual(['Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2'])
    // A hole with no note has no brackets.
    const bare = HardwareTypeSchema.parse({ ...starter('hinge_ff_half'), holes: [{ what: 'pilot hole', dia: 0.125, depth: 0.5, note: '' }] })
    expect(holeNotes(bare, 4, f)).toEqual(['Pilot hole: 0.125 hole, 0.5 deep ×4'])
  })
})

// ── Measured from the block's box ────────────────────────────────────────────

const SHAKER: FrameDoorSpec = {
  name: 'Shaker cabinet door',
  size: [15, 30, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}
// The Shaker door's box: 15 × 30 × 3/4, its low corner 5 right and 3 up of the piece's.
const BOX: BlockBox = (() => {
  const axis = (offset: number, size: number) => ({ rule: 'at' as const, mine: 'min' as const, to: { of: 'piece', at: 'min' as const }, offset, size })
  return { kind: 'axes', x: axis(5, 15), y: axis(3, 30), z: axis(0, 0.75) }
})()

const pullOn = (id: string, on: string, type: HardwareType, u: number, v: number) => ({
  op: 'add_hardware' as const,
  placement: { id, type, on, face: 'front' as const, u: { from: 'min' as const, dist: u }, v: { from: 'min' as const, dist: v } },
})

describe('where hardware sits', () => {
  // A door in a box in a 40 × 40 × 2 piece, and the same door on its own.
  const doorIn = (box: BlockBox | null): { m: Model; block: FrameBlock } => {
    const ids = seqIds('d')
    const ops = box
      ? [{ op: 'set_piece_size' as const, size: [40, 40, 2] as [number, number, number] }, ...makeFrameDoorOps(SHAKER, SHOP_DEFAULTS, ids, { box, parent: null })]
      : makeFrameDoorOps(SHAKER, SHOP_DEFAULTS, ids)
    const m = build(ops)
    return { m, block: frameBlock(m)! }
  }

  it("a pull on a door in a box is measured from the door's box", () => {
    const { m, block } = doorIn(BOX)
    const pull = starter('knob')
    const placed = change(m, [pullOn('hwp_pull', block.parts.stile_l, pull, 3, 10)])
    const { model } = evaluateRules(placed)
    const box = hardwareBox(model, model.hardware[0])
    // 3 from the door's left edge (x 5) and 10 up from its bottom (y 3).
    expect(box.center[0]).toBeCloseTo(5 + 3, 9)
    expect(box.center[1]).toBeCloseTo(3 + 10, 9)
    expect(box.normal).toEqual([0, 0, 1])
    // From the max side too: 3 in from the door's right edge (x 20), 10 down from its top (y 33).
    const far = change(m, [
      { op: 'add_hardware', placement: { id: 'hwp_far', type: pull, on: block.parts.stile_r, face: 'front', u: { from: 'max', dist: 3 }, v: { from: 'max', dist: 10 } } },
    ])
    const farBox = hardwareBox(evaluateRules(far).model, far.hardware[0])
    expect(farBox.center[0]).toBeCloseTo(20 - 3, 9)
    expect(farBox.center[1]).toBeCloseTo(33 - 10, 9)
  })

  it('the same door on its own measures from the piece, which is its box', () => {
    const { m, block } = doorIn(null)
    const placed = change(m, [pullOn('hwp_pull', block.parts.stile_l, starter('knob'), 3, 10)])
    const box = hardwareBox(evaluateRules(placed).model, placed.hardware[0])
    expect(box.center[0]).toBeCloseTo(3, 9)
    expect(box.center[1]).toBeCloseTo(10, 9)
  })

  it("a pull on a board no block names is measured from the piece, even beside a boxed door", () => {
    const { m } = doorIn(BOX)
    const shelf = change(m, [
      {
        op: 'add_board',
        board: { id: 'brd_free', name: 'Free board', species: 'spc_black_cherry', dims: { l: 10, w: 4, t: 0.75 }, transform: { pos: [12, 20, 0.375], rot: [0, 0, 0] } },
      },
      pullOn('hwp_pull', 'brd_free', starter('knob'), 3, 10),
    ])
    const box = hardwareBox(evaluateRules(shelf).model, shelf.hardware[0])
    expect(box.center[0]).toBeCloseTo(3, 9)
    expect(box.center[1]).toBeCloseTo(10, 9)
  })

  it('a concealed hinge names its stile the Hinge stile', () => {
    for (const key of ['hinge_ff_half', 'hinge_inset', 'butt_hinge']) {
      const { m, block } = doorIn(null)
      const hinged = change(m, [pullOn('hwp_hinge', block.parts.stile_l, starter(key), 1, 7)])
      const names = partNames(hinged, frameBlock(hinged)!)
      expect(names[block.parts.stile_l]).toBe('Hinge stile')
      expect(names[block.parts.stile_r]).toBe('Lock stile')
    }
    // A pull, or a slide, on a stile doesn't make it one.
    for (const key of ['knob', 'slide_under']) {
      const { m, block } = doorIn(null)
      const pulled = change(m, [pullOn('hwp_pull', block.parts.stile_l, starter(key), 1, 7)])
      expect(partNames(pulled, frameBlock(pulled)!)[block.parts.stile_l]).toBe('Left stile')
    }
  })
})
