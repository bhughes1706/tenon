// "How I build" (build 1, door layouts): the shop's defaults. Every new part starts from these
// (furniture design §5.5): how thick and long a tenon is, when a rail gets double tenons, how wide
// a mullion is, how glass is held, when a panel is cut. The server stores one set per shop and
// the layout edits take it as an argument; this file holds its shape, its defaults, and the four
// number rules the defaults turn into. A rule is live, so a number started from one follows the
// door it belongs to: the tenon grows with the stile (rules/numberRules.ts).

import { z } from 'zod'
import type { NumberExpr, NumberRule } from './rules/numberRules.js'

export const ShopDefaultsSchema = z
  .object({
    joints: z
      .object({
        tenon_t_fraction: z.number().gt(0).lt(1).default(1 / 3), // of the stock thickness, to the nearest 1/16
        tenon_len_fraction: z.number().gt(0).lte(1).default(0.6), // of the stile width, rounded down to 1/16
        double_tenon_over: z.number().positive().default(6), // a new rail wider than this gets double tenons
        divider_tenon_clear: z.number().nonnegative().default(0.25), // gap left between tenons meeting from both sides
      })
      .strict()
      .default({}),
    doors: z
      .object({
        mullion_w: z.union([z.literal('stile'), z.number().positive()]).default('stile'),
        glass_held: z.enum(['rout_after', 'rabbet_first', 'in_groove']).default('rout_after'),
        glass_t: z.number().positive().default(0.125),
        glass_clear: z.number().nonnegative().default(0.0625), // each side
        panel_cut_at: z.enum(['dry', 'mid', 'humid']).default('dry'),
      })
      .strict()
      .default({}),
  })
  .strict()
export type ShopDefaults = z.infer<typeof ShopDefaultsSchema>

export const SHOP_DEFAULTS: ShopDefaults = ShopDefaultsSchema.parse({})

// ── The rules the defaults turn into ─────────────────────────────────────────

// Tenon length: the shop's fraction of the stile width, rounded down to 1/16.
export const tenonLenRule = (shop: ShopDefaults): NumberRule => ({
  expr: { op: 'mul', a: shop.joints.tenon_len_fraction, b: { n: 'stile_w' } },
  round: 'down16',
})

// Tenon thickness: the shop's fraction of the stock thickness (the piece's), to the nearest 1/16.
export const tenonThickRule = (shop: ShopDefaults): NumberRule => ({
  expr: { op: 'mul', a: shop.joints.tenon_t_fraction, b: { size: 2 } },
  round: 'near16',
})

// A divider's tenon into rails of the named widths: the tenon length, or less where the rail is
// narrow: tenons from both sides share the rail, so each takes half of what is left once the
// clearance between them is out of the narrowest rail it enters. Rounded down to 1/16.
// `intoWidths` names the number for each rail the divider enters (at least one).
export function dividerTenonRule(shop: ShopDefaults, intoWidths: string[]): NumberRule {
  if (intoWidths.length === 0) throw new Error('dividerTenonRule needs at least one rail width to enter')
  const narrowest = intoWidths
    .map((name): NumberExpr => ({ n: name }))
    .reduce((a, b): NumberExpr => ({ op: 'min', a, b }))
  const half: NumberExpr = {
    op: 'div',
    a: { op: 'sub', a: narrowest, b: shop.joints.divider_tenon_clear },
    b: 2,
  }
  return { expr: { op: 'min', a: { n: 'tenon_len' }, b: half }, round: 'down16' }
}

// A mullion's width: the stile's, or the shop's own figure.
export const mullionWidthRule = (shop: ShopDefaults): NumberRule => ({
  expr: shop.doors.mullion_w === 'stile' ? { n: 'stile_w' } : shop.doors.mullion_w,
  round: 'none',
})
