import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  HardwareTypeSchema,
  ShopDefaultsSchema,
  applyOps,
  buildStarterPieces,
  builtInSources,
  dividerTenonRule,
  evalNumberRule,
  makeEmptyModel,
  mullionWidthRule,
  ruleText,
  tenonLenRule,
  tenonThickRule,
  validateOps,
  woodenRunners,
} from '../index.js'
import type { CaseJoint, Model, Op } from '../index.js'

// Task 5: the shop's "How I build" defaults and the four number rules built from them.

// The pocket door's numbers: stile 5, top and middle rails 5, tenon 3, 1¾ thick (the piece is
// 42 × 80), built with the engine's own ops. `over` changes a number or adds one, by name.
const LABELS: Record<string, string> = {
  stile_w: 'Stile width',
  top_rail_w: 'Top rail width',
  mid_rail_w: 'Middle rail width',
  bottom_rail_w: 'Bottom rail width',
  tenon_len: 'Tenon length',
}
const pocketDoor = (over: Record<string, number> = {}): Model => {
  const values: Record<string, number> = { stile_w: 5, top_rail_w: 5, mid_rail_w: 5, tenon_len: 3, ...over }
  const ops: Op[] = [
    { op: 'set_piece_size', size: [42, 80, 1.75] },
    ...Object.entries(values).map(([name, value]): Op => ({ op: 'set_number', name, value, label: LABELS[name] })),
  ]
  const empty = makeEmptyModel('mdl_pocket', 'Pocket door')
  const v = validateOps(ops, empty)
  expect(v.errors).toEqual([])
  return applyOps(empty, v.ops).model
}

const labelOf = (name: string): string => LABELS[name] ?? name

describe('ShopDefaultsSchema', () => {
  it('defaults parse from {}', () => {
    const shop = ShopDefaultsSchema.parse({})
    expect(shop.joints).toEqual({ tenon_t_fraction: 1 / 3, tenon_len_fraction: 0.6, double_tenon_over: 6, divider_tenon_clear: 0.25 })
    expect(shop.doors).toMatchObject({ mullion_w: 'stile', glass_held: 'rout_after', glass_t: 0.125, glass_clear: 0.0625, panel_cut_at: 'dry' })
    expect(SHOP_DEFAULTS).toEqual(shop)
  })

  it("How I build defaults are the cabinets design's table", () => {
    expect(ShopDefaultsSchema.parse({})).toEqual({
      joints: { tenon_t_fraction: 1 / 3, tenon_len_fraction: 0.6, double_tenon_over: 6, divider_tenon_clear: 0.25 },
      doors: {
        mullion_w: 'stile',
        glass_held: 'rout_after',
        glass_t: 0.125,
        glass_clear: 0.0625,
        panel_cut_at: 'dry',
        cabinet_fit: 'overlay',
        overlay: 0.5,
        inset_gap: 0.0625,
        pair_gap: 0.125,
        cabinet_door: null,
        hinge: null,
      },
      cases: {
        stock: 'spc_bb_ply_34',
        stock_t: 0.75,
        back: 'inset',
        back_stock: 'spc_ply_14',
        back_t: 0.25,
        back_rabbet: 0.375,
        full_back_stock: 'spc_bb_ply_12',
        full_back_t: 0.5,
        joint: 'dado',
        dado_d: 0.25,
        stretcher_w: 3.5,
        base: 'separate',
        base_h: 4,
        base_setback: 3,
        nailer_w: 3.5,
        ff_t: 0.75,
        ff_stile_w: 1.5,
        ff_rail_w: 1.5,
        ff_joint: 'pocket_screws',
        ff_overhang: 0.25,
        shelf_clear: 0.0625,
        shelf_setback: 1,
      },
      drawers: {
        stock: 'spc_hard_maple',
        stock_t: 0.5,
        bottom_stock: 'spc_ply_14',
        bottom_t: 0.25,
        bottom_up: 0.5,
        dado_d: 0.25,
        back_in: 0.5,
        front_joint: 'half_blind',
        back_joint: 'dado',
        front: 'applied',
        slide: null,
        runner_side: 0.03125,
        runner_top: 0.0625,
      },
    })
  })

  it('a stored How I build with only joints and doors reads with the new defaults', () => {
    const stored = {
      joints: { tenon_t_fraction: 0.25, tenon_len_fraction: 0.5, double_tenon_over: 5, divider_tenon_clear: 0.5 },
      doors: { mullion_w: 1.5, glass_held: 'in_groove', glass_t: 0.25, glass_clear: 0.125, panel_cut_at: 'mid' },
    }
    const shop = ShopDefaultsSchema.parse(JSON.parse(JSON.stringify(stored)))
    expect(shop.joints).toEqual(stored.joints)
    expect(shop.doors).toEqual({ ...SHOP_DEFAULTS.doors, ...stored.doors })
    expect(shop.doors.cabinet_fit).toBe('overlay')
    expect(shop.doors.cabinet_door).toBeNull()
    expect(shop.cases).toEqual(SHOP_DEFAULTS.cases)
    expect(shop.drawers).toEqual(SHOP_DEFAULTS.drawers)
  })

  it('the cabinet values take other values, and the case joint is one of six', () => {
    const joints: CaseJoint[] = ['dado', 'rabbet', 'screws', 'dowels', 'pocket_screws', 'dovetails']
    for (const joint of joints) expect(ShopDefaultsSchema.parse({ cases: { joint } }).cases.joint).toBe(joint)
    const s = ShopDefaultsSchema.parse({
      doors: { cabinet_fit: 'inset', cabinet_door: 'lib_abc123', hinge: 'lib_hinge1' },
      cases: { back: 'full', base: 'notched', ff_joint: 'mt' },
      drawers: { front_joint: 'dowels', back_joint: 'box', front: 'integral', slide: 'lib_slide1' },
    })
    expect(s.doors).toMatchObject({ cabinet_fit: 'inset', cabinet_door: 'lib_abc123', hinge: 'lib_hinge1' })
    expect(s.cases).toMatchObject({ back: 'full', base: 'notched', ff_joint: 'mt' })
    expect(s.drawers).toMatchObject({ front_joint: 'dowels', back_joint: 'box', front: 'integral', slide: 'lib_slide1' })
    expect(ShopDefaultsSchema.parse({ cases: { base_h: 5 } }).cases).toEqual({ ...SHOP_DEFAULTS.cases, base_h: 5 })
  })

  it('a partial object keeps the other defaults', () => {
    const s = ShopDefaultsSchema.parse({ joints: { tenon_len_fraction: 0.5 }, doors: { mullion_w: 1.5, glass_held: 'in_groove' } })
    expect(s.joints).toEqual({ ...SHOP_DEFAULTS.joints, tenon_len_fraction: 0.5 })
    expect(s.doors).toEqual({ ...SHOP_DEFAULTS.doors, mullion_w: 1.5, glass_held: 'in_groove' })
    expect(ShopDefaultsSchema.parse({ doors: {} })).toEqual(SHOP_DEFAULTS)
  })

  it('unknown keys are refused, at the top and inside either group', () => {
    expect(ShopDefaultsSchema.safeParse({ extra: 1 }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ joints: { extra: 1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { extra: 1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ cases: { extra: 1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ drawers: { extra: 1 } }).success).toBe(false)
  })

  it('values out of range are refused', () => {
    expect(ShopDefaultsSchema.safeParse({ joints: { tenon_t_fraction: 0 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ joints: { tenon_t_fraction: 1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ joints: { tenon_len_fraction: 1 } }).success).toBe(true)
    expect(ShopDefaultsSchema.safeParse({ joints: { divider_tenon_clear: -1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { mullion_w: 0 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { mullion_w: 'wide' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { glass_held: 'glued' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { panel_cut_at: 'wet' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { cabinet_fit: 'flush' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { overlay: -1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ doors: { cabinet_door: 'mdl_not_a_library_id' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ cases: { joint: 'glue' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ cases: { stock_t: 0 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ cases: { base_h: -1 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ cases: { base: 'plinth' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ drawers: { front_joint: 'glue' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ drawers: { back_joint: 'half_blind' } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ drawers: { stock_t: 0 } }).success).toBe(false)
    expect(ShopDefaultsSchema.safeParse({ drawers: { slide: 'slide_side_full' } }).success).toBe(false)
  })
})

describe('the rule builders, on the pocket door (stile 5, rails 5, 1¾ thick)', () => {
  const m = pocketDoor()

  it('tenon length is 0.6 of the stile width: 3', () => {
    expect(evalNumberRule(tenonLenRule(SHOP_DEFAULTS), m)).toBe(3)
  })

  it('tenon thickness is a third of the stock, to the nearest 1/16: 9/16', () => {
    expect(evalNumberRule(tenonThickRule(SHOP_DEFAULTS), m)).toBe(0.5625)
  })

  it('a divider tenon into the 5″ rails: 2 3/8', () => {
    expect(evalNumberRule(dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w', 'mid_rail_w']), m)).toBe(2.375)
  })

  it('a divider tenon takes the narrowest rail it enters, less the clearance, halved', () => {
    const narrow = pocketDoor({ mid_rail_w: 3 })
    // (3 − 1/4) ÷ 2 = 1.375: well under the 3″ tenon length
    expect(evalNumberRule(dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w', 'mid_rail_w']), narrow)).toBe(1.375)
    expect(evalNumberRule(dividerTenonRule(SHOP_DEFAULTS, ['mid_rail_w', 'top_rail_w']), narrow)).toBe(1.375)
  })

  it('a divider tenon never runs longer than the tenon length', () => {
    expect(evalNumberRule(dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w']), pocketDoor({ top_rail_w: 12 }))).toBe(3)
  })

  it('a divider tenon uses the shop clearance', () => {
    const shop = ShopDefaultsSchema.parse({ joints: { divider_tenon_clear: 1 } })
    expect(evalNumberRule(dividerTenonRule(shop, ['top_rail_w']), m)).toBe(2)
  })

  it('one width stands alone, with no min; three nest', () => {
    expect(dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w']).expr).toEqual({
      op: 'min',
      a: { n: 'tenon_len' },
      b: { op: 'div', a: { op: 'sub', a: { n: 'top_rail_w' }, b: 0.25 }, b: 2 },
    })
    const three = dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w', 'mid_rail_w', 'bottom_rail_w'])
    expect(JSON.stringify(three.expr)).toContain('"n":"bottom_rail_w"')
    expect(evalNumberRule(three, pocketDoor({ bottom_rail_w: 2 }))).toBe(0.875) // the narrowest is 2″: (2 − 1/4) ÷ 2
  })

  it('a divider tenon into no rail is a mistake in the caller', () => {
    expect(() => dividerTenonRule(SHOP_DEFAULTS, [])).toThrow()
  })

  it("mullion width follows the stile, or is the shop's own figure", () => {
    expect(mullionWidthRule(SHOP_DEFAULTS)).toEqual({ expr: { n: 'stile_w' }, round: 'none' })
    expect(evalNumberRule(mullionWidthRule(SHOP_DEFAULTS), m)).toBe(5)
    const fixed = ShopDefaultsSchema.parse({ doors: { mullion_w: 1.75 } })
    expect(mullionWidthRule(fixed)).toEqual({ expr: 1.75, round: 'none' })
    expect(evalNumberRule(mullionWidthRule(fixed), m)).toBe(1.75)
  })

  it("the rules follow the shop's figures", () => {
    const shop = ShopDefaultsSchema.parse({ joints: { tenon_len_fraction: 0.5, tenon_t_fraction: 0.25 } })
    expect(evalNumberRule(tenonLenRule(shop), m)).toBe(2.5)
    expect(evalNumberRule(tenonThickRule(shop), m)).toBe(0.4375) // 0.4375 = 7/16, exactly a quarter of 1¾
  })
})

describe('how the rules read', () => {
  it('the divider tenon rule', () => {
    expect(ruleText(dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w', 'mid_rail_w']), labelOf)).toBe(
      'the smaller of tenon length and ((the smaller of top rail width and middle rail width) − 1/4″) ÷ 2, rounded down to 1/16″',
    )
  })

  it('the other three', () => {
    expect(ruleText(tenonLenRule(SHOP_DEFAULTS), labelOf)).toBe('0.6 × stile width, rounded down to 1/16″')
    expect(ruleText(tenonThickRule(SHOP_DEFAULTS), labelOf)).toBe("1/3 × the piece's thickness, rounded to the nearest 1/16″")
    expect(ruleText(mullionWidthRule(SHOP_DEFAULTS), labelOf)).toBe('stile width')
  })
})

describe('built-in sources', () => {
  it('built-in sources: the Shaker cabinet door, the face-frame hinge, the side-mount slide', () => {
    const src = builtInSources(SHOP_DEFAULTS)
    const shaker = buildStarterPieces(SHOP_DEFAULTS).find((p) => p.key === 'shaker')!
    // Built at different moments, so the stamps differ; everything else is the starter's document.
    const unstamped = (m: Model): Model => ({ ...m, meta: { ...m.meta, created_at: '', updated_at: '' } })
    expect(unstamped(src.door)).toEqual(unstamped(shaker.doc))
    expect(src.door.name).toBe('Shaker cabinet door')
    expect(src.hinge).toEqual(STARTER_HARDWARE.find((h) => h.key === 'hinge_ff_half'))
    expect(src.slide).toEqual(STARTER_HARDWARE.find((h) => h.key === 'slide_side_full'))
    expect(HardwareTypeSchema.parse(src.hinge)).toEqual(src.hinge)
    expect(HardwareTypeSchema.parse(src.slide)).toEqual(src.slide)
  })

  it('an inset fit gives the inset hinge', () => {
    const inset = ShopDefaultsSchema.parse({ doors: { cabinet_fit: 'inset' } })
    const src = builtInSources(inset)
    expect(src.hinge.key).toBe('hinge_inset')
    expect(src.hinge).toEqual(STARTER_HARDWARE.find((h) => h.key === 'hinge_inset'))
    expect(src.slide.key).toBe('slide_side_full')
  })

  it('each call builds fresh: nothing is shared with the starters or the last call', () => {
    const a = builtInSources(SHOP_DEFAULTS)
    a.door.name = 'changed'
    a.hinge.name = 'changed'
    a.slide.holes.length = 0
    a.slide.slide!.lengths.length = 0
    const b = builtInSources(SHOP_DEFAULTS)
    expect(b.door.name).toBe('Shaker cabinet door')
    expect(b.hinge.name).not.toBe('changed')
    expect(STARTER_HARDWARE.find((h) => h.key === 'slide_side_full')!.holes).toHaveLength(1)
    expect(STARTER_HARDWARE.find((h) => h.key === 'slide_side_full')!.slide!.lengths.length).toBeGreaterThan(0)
    expect(b.slide.slide!.lengths.length).toBeGreaterThan(0)
  })

  it("wooden runners take How I build's clearances", () => {
    const r = woodenRunners(SHOP_DEFAULTS)
    expect(r).toMatchObject({
      key: 'runners',
      name: 'Wooden runners',
      kind: 'runners',
      what: 'runners',
      mount: 'between',
      unit_cost: 0,
      holes: [],
      slide: { side_clear: 0.03125, top_clear: 0.0625, bottom_clear: 0, back_clear: 0, lengths: [], bottom_recess: null },
    })
    expect(r.hinge).toBeNull()
    expect(HardwareTypeSchema.parse(r)).toEqual(r) // a hardware entry the schema takes as it is
    const loose = woodenRunners(ShopDefaultsSchema.parse({ drawers: { runner_side: 0.0625, runner_top: 0.125 } }))
    expect(loose.slide).toEqual({ side_clear: 0.0625, top_clear: 0.125, bottom_clear: 0, back_clear: 0, lengths: [], bottom_recess: null })
  })

  it("How I build's slide set to wooden runners gives the runners, from its clearances", () => {
    const shop = ShopDefaultsSchema.parse({ drawers: { slide: 'runners', runner_side: 0.0625 } })
    expect(shop.drawers.slide).toBe('runners')
    expect(builtInSources(shop).slide).toEqual(woodenRunners(shop))
    expect(builtInSources(shop).slide.slide?.side_clear).toBe(0.0625)
    // Only the one word: anything else that isn't a library id is refused.
    expect(ShopDefaultsSchema.safeParse({ drawers: { slide: 'rails' } }).success).toBe(false)
  })
})
