import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  ShopDefaultsSchema,
  applyOps,
  dividerTenonRule,
  evalNumberRule,
  makeEmptyModel,
  mullionWidthRule,
  ruleText,
  tenonLenRule,
  tenonThickRule,
  validateOps,
} from '../index.js'
import type { Model, Op } from '../index.js'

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
    expect(ShopDefaultsSchema.parse({})).toEqual({
      joints: { tenon_t_fraction: 1 / 3, tenon_len_fraction: 0.6, double_tenon_over: 6, divider_tenon_clear: 0.25 },
      doors: { mullion_w: 'stile', glass_held: 'rout_after', glass_t: 0.125, glass_clear: 0.0625, panel_cut_at: 'dry' },
    })
    expect(SHOP_DEFAULTS).toEqual(ShopDefaultsSchema.parse({}))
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
    expect(ruleText(tenonThickRule(SHOP_DEFAULTS), labelOf)).toBe("0.3333 × the piece's thickness, rounded to the nearest 1/16″")
    expect(ruleText(mullionWidthRule(SHOP_DEFAULTS), labelOf)).toBe('stile width')
  })
})
