// "How I build" (build 1, door layouts): the shop's defaults. Every new part starts from these
// (furniture design §5.5): how thick and long a tenon is, when a rail gets double tenons, how wide
// a mullion is, how glass is held, when a panel is cut. The server stores one set per shop and
// the layout edits take it as an argument; this file holds its shape, its defaults, and the four
// number rules the defaults turn into. A rule is live, so a number started from one follows the
// door it belongs to: the tenon grows with the stile (rules/numberRules.ts).
//
// Build 2a adds the cabinet's topics (cases, drawers, and the cabinet door's own values on doors).
// Each is `.default()`ed, so a How I build stored before them still parses. The figures are common
// practice: check against your own. Each value is applied when a part is made and never reaches a
// piece that exists.

import { z } from 'zod'
import { idSchema } from './ids.js'
import type { NumberExpr, NumberRule } from './rules/numberRules.js'

// How a case's sides meet its bottom, stretchers and top.
export const CaseJointSchema = z.enum(['dado', 'rabbet', 'screws', 'dowels', 'pocket_screws', 'dovetails'])
export type CaseJoint = z.infer<typeof CaseJointSchema>

// How a drawer box's front and its back meet its sides.
export const DrawerFrontJointSchema = z.enum(['half_blind', 'through', 'box', 'rabbet', 'dowels'])
export const DrawerBackJointSchema = z.enum(['dado', 'through', 'box', 'rabbet'])
export type DrawerFrontJoint = z.infer<typeof DrawerFrontJointSchema>
export type DrawerBackJoint = z.infer<typeof DrawerBackJointSchema>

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
        // A door in a cabinet's face frame opening.
        cabinet_fit: z.enum(['overlay', 'inset']).default('overlay'),
        overlay: z.number().positive().default(0.5), // how far an overlay door covers the opening, each side
        inset_gap: z.number().nonnegative().default(0.0625), // an inset door's gap to the opening, each side
        pair_gap: z.number().nonnegative().default(0.125), // between the two doors of a pair
        cabinet_door: idSchema('lib_').nullable().default(null), // null: the built-in Shaker cabinet door
        hinge: idSchema('lib_').nullable().default(null), // null: the Hardware shelf's starter hinge for the fit (built in when gone)
      })
      .strict()
      .default({}),
    cases: z
      .object({
        stock: idSchema('spc_').default('spc_bb_ply_34'),
        stock_t: z.number().positive().default(0.75),
        back: z.enum(['inset', 'full']).default('inset'),
        back_stock: idSchema('spc_').default('spc_ply_14'), // an inset back
        back_t: z.number().positive().default(0.25),
        back_rabbet: z.number().positive().default(0.375), // how deep an inset back's rabbet is cut
        full_back_stock: idSchema('spc_').default('spc_bb_ply_12'), // a full back, over the case
        full_back_t: z.number().positive().default(0.5),
        joint: CaseJointSchema.default('dado'),
        dado_d: z.number().positive().default(0.25),
        stretcher_w: z.number().positive().default(3.5),
        base: z.enum(['separate', 'notched']).default('separate'),
        base_h: z.number().positive().default(4),
        base_setback: z.number().nonnegative().default(3), // the toe kick's depth
        nailer_w: z.number().positive().default(3.5),
        ff_t: z.number().positive().default(0.75), // the face frame's thickness
        ff_stile_w: z.number().positive().default(1.5),
        ff_rail_w: z.number().positive().default(1.5),
        ff_joint: z.enum(['pocket_screws', 'mt', 'loose', 'dowels']).default('pocket_screws'),
        ff_overhang: z.number().nonnegative().default(0.25), // the face frame past the case, each side
        shelf_clear: z.number().nonnegative().default(0.0625), // an adjustable shelf's end clearance
        shelf_setback: z.number().nonnegative().default(1), // an adjustable shelf's setback from the front
      })
      .strict()
      .default({}),
    drawers: z
      .object({
        stock: idSchema('spc_').default('spc_hard_maple'),
        stock_t: z.number().positive().default(0.5),
        bottom_stock: idSchema('spc_').default('spc_ply_14'),
        bottom_t: z.number().positive().default(0.25),
        bottom_up: z.number().nonnegative().default(0.5), // the bottom's groove, up from the box's lower edge
        dado_d: z.number().positive().default(0.25), // the depth of the dadoes and grooves
        back_in: z.number().nonnegative().default(0.5), // the back, in from the sides' rear ends
        front_joint: DrawerFrontJointSchema.default('half_blind'),
        back_joint: DrawerBackJointSchema.default('dado'),
        front: z.enum(['applied', 'integral']).default('applied'),
        // null: the Hardware shelf's starter side-mount slide (built in when gone); 'runners': wooden runners, from the two clearances below.
        slide: z.union([idSchema('lib_'), z.literal('runners')]).nullable().default(null),
        runner_side: z.number().nonnegative().default(0.03125), // wooden runners' room beside the box
        runner_top: z.number().nonnegative().default(0.0625), // and above it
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
