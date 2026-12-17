// The rules layer's document schemas (designer slice 1, part A). A part can remember WHERE it
// goes — a placement of anchors and rules — and which named numbers its fields follow. The
// evaluator (rules/evaluate.ts, later tasks) rewrites rule-driven board sizes and positions
// into plain boards, so everything downstream keeps reading model.boards / model.joints.
// Every object schema here is .strict() (see board.ts): a typo'd key is an error, never
// silently dropped.

import { z } from 'zod'
import { idSchema } from '../ids.js'
import { NumberRuleSchema, NumberSourceSchema } from './numberRules.js'

// ── Anchors and axis rules ───────────────────────────────────────────────────

// A world-axis coordinate of a board's extent, of the piece's outside box, of a block's own box
// (rules/blockBoxes.ts; the piece's, for a block whose box is the piece) or of a rect opening on
// its plane: the `min` end, the `max` end or the middle of it on the axis the rule is written for.
export const AnchorSchema = z
  .object({
    of: z
      .string()
      .refine((v) => v === 'piece' || /^(brd|blk|opn)_[A-Za-z0-9_-]+$/.test(v), {
        message:
          "must be 'piece' (the outside box), the id of a board, starting with 'brd_', the id of a block, " +
          "starting with 'blk_', or the id of an opening, starting with 'opn_'",
      }),
    at: z.enum(['min', 'max', 'mid']),
  })
  .strict()
export type Anchor = z.infer<typeof AnchorSchema>

const REPEAT_COUNT_MESSAGE =
  'a repeat count must be a whole number of at least 1; to have none, remove the repeated board instead'
const DIVIDE_COUNT_MESSAGE = 'a divide count must be a whole number of at least 1'
const DIVIDE_INDEX_MESSAGE = 'a divide index must be a whole number from 0 (the part nearest its first anchor)'

// How the openings of a divide are sized (rules/divide.ts divideLayout). `from` is the end the
// sequence starts at: a graduated step or ratio counts its openings from that end, and set openings
// are the first ones from it, the last taking what is left.
//   even       — every opening the same.
//   graduated  — each opening a `step` larger than the one before it, or `ratio` times it; exactly
//                one of the two.
//   openings   — `sizes`, one for each divider (the opening after the last takes the rest).
const SpacingFromSchema = z.enum(['min', 'max'])
const GRADUATED_ONE_OF_MESSAGE = 'a graduated spacing has a step or a ratio, one of the two'
export const SpacingSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('even') }).strict(),
    z
      .object({
        kind: z.literal('graduated'),
        step: z.number().finite().min(0).optional(),
        ratio: z.number().finite().positive().optional(),
        from: SpacingFromSchema,
      })
      .strict(),
    z
      .object({ kind: z.literal('openings'), sizes: z.array(z.number().finite().positive()), from: SpacingFromSchema })
      .strict(),
  ])
  .superRefine((v, ctx) => {
    if (v.kind === 'graduated' && (v.step === undefined) === (v.ratio === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: GRADUATED_ONE_OF_MESSAGE })
    }
  })
export type Spacing = z.infer<typeof SpacingSchema>

// One rule per world axis of a board.
//   at     — position only; the board keeps its own size on this axis.
//   span   — position and size; the evaluator adds the hidden lengths (tenons) at each end.
//            `extend` is how far the board then runs past `from` and `to` (negative: short of).
//   repeat — `count` copies with equal gaps between `from`, the copies, and `to`.
//   divide — position only: this board is part `index` (from 0, nearest `from`) of `count` parts,
//            each its own board, spaced between `from` and `to` as `spacing` says.
export const AxisRuleSchema = z.discriminatedUnion('rule', [
  z
    .object({
      rule: z.literal('at'),
      mine: z.enum(['min', 'max', 'mid']),
      to: AnchorSchema,
      offset: z.number().default(0),
    })
    .strict(),
  z
    .object({
      rule: z.literal('span'),
      from: AnchorSchema,
      to: AnchorSchema,
      extend: z.tuple([z.number().finite(), z.number().finite()]).default([0, 0]),
    })
    .strict(),
  z
    .object({
      rule: z.literal('repeat'),
      count: z.number().int(REPEAT_COUNT_MESSAGE).min(1, REPEAT_COUNT_MESSAGE),
      from: AnchorSchema,
      to: AnchorSchema,
    })
    .strict(),
  z
    .object({
      rule: z.literal('divide'),
      index: z.number().int(DIVIDE_INDEX_MESSAGE).min(0, DIVIDE_INDEX_MESSAGE),
      count: z.number().int(DIVIDE_COUNT_MESSAGE).min(1, DIVIDE_COUNT_MESSAGE),
      from: AnchorSchema,
      to: AnchorSchema,
      spacing: SpacingSchema,
    })
    .strict(),
])
export type AxisRule = z.infer<typeof AxisRuleSchema>

// ── Placement ────────────────────────────────────────────────────────────────

// A mirror reflects its source across the middle of `about`'s box on `axis`, or the piece's when
// `about` is null.
export const PlacementSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('axes'), x: AxisRuleSchema, y: AxisRuleSchema, z: AxisRuleSchema }).strict(),
  z
    .object({
      kind: z.literal('mirror'),
      of: idSchema('brd_'),
      axis: z.enum(['x', 'y', 'z']),
      about: idSchema('blk_').nullable().default(null),
    })
    .strict(),
  // `across` is the rule for the axis normal to the opening; omitted, the board sits on the
  // frame's groove (Task 6).
  z
    .object({
      kind: z.literal('fills'),
      opening: idSchema('opn_'),
      fit: z.literal('groove'),
      across: AxisRuleSchema.optional(),
    })
    .strict(),
])
export type Placement = z.infer<typeof PlacementSchema>

// ── Openings ─────────────────────────────────────────────────────────────────

const NUMBER_NAME_MESSAGE =
  'a number name is lowercase letters, digits and underscores, starting with a letter (stile_w)'
const numberName = z.string().regex(/^[a-z][a-z0-9_]*$/, NUMBER_NAME_MESSAGE)

// The rabbet round a glass opening (build 1, Task 9; door design §5.5), cut in the parts around it
// from the back face: `depth` into their edges, `width` through their thickness, each the name of a
// number. `after`: routed after glue-up inside the opening, its corners squared by hand. `first`:
// each part rabbeted along its edge before glue-up, so the joints at the corners step.
export const OpeningRabbetSchema = z
  .object({ way: z.enum(['after', 'first']), depth: numberName, width: numberName })
  .strict()
export type OpeningRabbet = z.infer<typeof OpeningRabbetSchema>

export const OpeningSchema = z.discriminatedUnion('kind', [
  z
    .object({
      id: idSchema('opn_'),
      name: z.string(),
      kind: z.literal('rect'),
      plane: z.enum(['xy', 'xz', 'yz']),
      lo: z.tuple([AnchorSchema, AnchorSchema]),
      hi: z.tuple([AnchorSchema, AnchorSchema]),
      rabbet: OpeningRabbetSchema.nullable().default(null),
    })
    .strict(),
  // The count + 1 gaps of that board's repeat.
  z
    .object({ id: idSchema('opn_'), name: z.string(), kind: z.literal('repeat_gaps'), of: idSchema('brd_') })
    .strict(),
])
export type Opening = z.infer<typeof OpeningSchema>

// ── Named numbers, the piece and links ───────────────────────────────────────

export const NamedNumberSchema = z
  .object({
    name: numberName,
    label: z.string().min(1),
    value: z.number(),
    // The screen's groups: Size, Frame, Panels, Joints.
    group: z.string().min(1).optional(),
    // A number FOLLOWS when it has a rule and `follows` is true: its value is worked out again
    // on every evaluation (rules/numberRules.ts). Typing a value sets `follows` false, and the
    // number keeps its rule so it can follow it again.
    rule: NumberRuleSchema.nullable().default(null),
    follows: z.boolean().default(true),
    // The block that owns it (blk_…), and where its starting value came from: the piece's own,
    // the shop's "How I build" page, or the block's built-in default.
    block: idSchema('blk_').nullable().default(null),
    source: NumberSourceSchema.nullable().default(null),
  })
  .strict()
export type NamedNumber = z.infer<typeof NamedNumberSchema>

// The piece being designed: its outside box and its named numbers. `from` is where it came
// from ("Your copy of Three-panel door from the Doors shelf").
export const PieceSchema = z
  .object({
    size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]), // [w, h, d]
    numbers: z.array(NamedNumberSchema).default([]),
    from: z.object({ library_id: idSchema('lib_'), name: z.string() }).strict().nullable().default(null),
  })
  .strict()
export type Piece = z.infer<typeof PieceSchema>

// The named number a field follows; `-name` sets the field to the number's negative (rules/links.ts).
export const LinkNameSchema = z
  .string()
  .regex(/^-?[a-z][a-z0-9_]*$/, `${NUMBER_NAME_MESSAGE}, or its negative with a '-' in front (-base_setback)`)

// Field path → the named number that drives it.
export const LinksSchema = z.record(z.string().min(1), LinkNameSchema)
export type Links = z.infer<typeof LinksSchema>

// ── Generated copies ─────────────────────────────────────────────────────────

// A copy the evaluator made from a repeat: its id is `<sourceId>__<k>`, but it is recognised
// by this field, never by the id.
export const BoardGeneratedSchema = z
  .object({ from: idSchema('brd_'), index: z.number().int().min(1) })
  .strict()
  .nullable()
export type BoardGenerated = z.infer<typeof BoardGeneratedSchema>

export const JointGeneratedSchema = z
  .object({ from: idSchema('jnt_'), index: z.number().int().min(1) })
  .strict()
  .nullable()
export type JointGenerated = z.infer<typeof JointGeneratedSchema>

// What an op may say about `generated`: nothing. Only the evaluator makes copies, so input
// (add_board, add_joint, an update_board patch) accepts only null or leaving it out. These keep
// the stored type (`{ from, index } | null`) so a stored board or joint is still assignable to
// the op input type (undo re-sends one), and refuse a non-null value when it is parsed.
export const GENERATED_REFUSED_MESSAGE = 'generated copies are made by the rules; leave generated out'
export const BoardGeneratedInputSchema = BoardGeneratedSchema.default(null).refine((v): boolean => v === null, {
  message: GENERATED_REFUSED_MESSAGE,
})
export const JointGeneratedInputSchema = JointGeneratedSchema.default(null).refine((v): boolean => v === null, {
  message: GENERATED_REFUSED_MESSAGE,
})

// ── Hardware ─────────────────────────────────────────────────────────────────

export const HardwareTypeSchema = z
  .object({
    name: z.string(),
    kind: z.enum(['butt_hinge', 'knob', 'bar_pull', 'pocket_hanger', 'flush_pull', 'edge_pull']),
    size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]), // [u, v, out]
    unit_cost: z.number().nonnegative().nullable().default(null),
    supplier: z.string().nullable().default(null),
  })
  .strict()
export type HardwareType = z.infer<typeof HardwareTypeSchema>

// A distance from one edge of the face, along one of its two directions.
const HardwareOffsetSchema = z
  .object({ from: z.enum(['min', 'max']), dist: z.number().nonnegative() })
  .strict()

export const HardwarePlacementSchema = z
  .object({
    id: idSchema('hwp_'),
    type: HardwareTypeSchema,
    on: idSchema('brd_'),
    // Board-local X−, X+, Y−, Y+, Z−, Z+.
    face: z.enum(['left', 'right', 'bottom', 'top', 'back', 'front']),
    // Measured from the door's edges (Task 9).
    u: HardwareOffsetSchema,
    v: HardwareOffsetSchema,
  })
  .strict()
export type HardwarePlacement = z.infer<typeof HardwarePlacementSchema>
