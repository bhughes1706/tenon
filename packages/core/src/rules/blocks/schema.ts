// The block record (the furniture foundation, Task 3): what a door IS, stored on the model beside
// its ordinary boards. A Frame block is stiles, a top and a bottom rail, and a tree of sections,
// each split by dividers or filled with a panel or glass; a Slab block is one board; a Case block
// (build 2a) is a cabinet's plywood box, its base and its interior; a Drawer box block (build 2a) is a
// drawer's box, its sides, front, back and bottom, and the spacers and runners it rides on. The record
// only NAMES real boards, openings and numbers: the boards keep their own placements and rules,
// so the evaluator, the cut list, the joints, hardware and undo work on them as they always did.
// The layout edits (Tasks 6-9) write the record and the boards in one batch; blockRefusals
// (rules/blocks/validate.ts) checks that they still agree when a batch ends.
//
// Every object schema is .strict(), like the rest of core. The shape rules that need the model to
// check (a name that exists, a section with exactly one of split and fill, a panel fill on a
// panel board) are blockRefusals', so they are told in shop words, and a stored document with
// one of them still loads.

import { z } from 'zod'
import { idSchema } from '../../ids.js'
import { CaseJointSchema, DrawerBackJointSchema, DrawerFrontJointSchema } from '../../shop.js'
import { AnchorSchema, HardwareTypeSchema, NamedNumberSchema, SpacingSchema } from '../schema.js'
import { NumberExprSchema } from '../numberRules.js'

const board = idSchema('brd_')
const block = idSchema('blk_')
const opening = idSchema('opn_')
const numberName = NamedNumberSchema.shape.name

// ── Fill ─────────────────────────────────────────────────────────────────────

// What a section holds when it isn't split. Every fill names its opening, so what it holds can be
// set against it. Which fills suit which block is blockRefusals' (validate.ts): a door's sections
// hold panels and glass, a face frame's openings the rest but shelves, a case's interior shelves.
//   panel   — floats in the frame's grooves.
//   glass   — held one of three ways (the ways the Glass card offers); `stops` are the four strips
//             that hold it in a rabbet, or none when it sits in a groove.
//   open    — nothing: an open face frame opening or case interior.
//   door    — a door, its own block (`block`), fitted over or in the opening, hinged on one side with
//             a copy of its hinge's entry.
//   pair    — two doors, left then right; the second shares the first's numbers.
//   drawer  — a drawer front and a drawer box, each its own block, the box on a copy of its slide's entry.
//   fixed   — a fixed front (a sink base's false drawer front), its own block.
//   shelves — adjustable shelves, each a board of the case.
// The makers of the last six come with the cabinet's edits (build 2a, Tasks 10–12).
const GLASS_STOPS_MESSAGE = 'a glass fill has four stops, one for each side, or none'
const FitSchema = z.enum(['overlay', 'inset'])
export const FillSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('panel'), board, opening }).strict(),
  z
    .object({
      kind: z.literal('glass'),
      board,
      opening,
      held: z.enum(['rout_after', 'rabbet_first', 'in_groove']),
      stops: z.array(board).refine((stops) => stops.length === 0 || stops.length === 4, { message: GLASS_STOPS_MESSAGE }),
    })
    .strict(),
  z.object({ kind: z.literal('open'), opening }).strict(),
  z
    .object({ kind: z.literal('door'), opening, block, fit: FitSchema, hinged: z.enum(['left', 'right']), hinge: HardwareTypeSchema })
    .strict(),
  z.object({ kind: z.literal('pair'), opening, blocks: z.tuple([block, block]), fit: FitSchema, hinge: HardwareTypeSchema }).strict(),
  z
    .object({
      kind: z.literal('drawer'),
      opening,
      front: block,
      box: block,
      fit: FitSchema,
      attached: z.enum(['applied', 'integral']),
      slide: HardwareTypeSchema,
    })
    .strict(),
  z.object({ kind: z.literal('fixed'), opening, block, fit: FitSchema }).strict(),
  z.object({ kind: z.literal('shelves'), opening, boards: z.array(board) }).strict(),
])
export type Fill = z.infer<typeof FillSchema>

// ── Split ────────────────────────────────────────────────────────────────────

// How a split's dividers are spaced: any spacing a `divide` rule takes (rules/divide.ts), or `set`,
// one divider at a named number's position ('set' only with one divider: blockRefusals).
export const SplitSpacingSchema = z.union([
  SpacingSchema,
  z.object({ kind: z.literal('set'), at: numberName }).strict(),
])
export type SplitSpacing = z.infer<typeof SplitSpacingSchema>

// A split divides a section with `dividers` (rails run across the door, mullions up it), each its
// own board. `width` is the number the dividers share for their width, `tenon` the number the
// dividers' short tenons take for their length, div_tenon_<k>: an end into another divider, or a
// mullion's end into the top or bottom rail (null: no such end, or the door's tenons have no
// length). `sections` are what the dividers leave, from the low coordinate: one more than there
// are dividers.
export type Split = {
  dir: 'rails' | 'mullions'
  dividers: string[]
  spacing: SplitSpacing
  width: string
  tenon: string | null
  sections: Section[]
}

// A section is split or filled, exactly one of the two (blockRefusals checks it).
export type Section = {
  id: string
  split: Split | null
  fill: Fill | null
}

// What a section is before it is parsed: a fill's hardware may leave out what its defaults fill in.
export type SplitInput = Omit<Split, 'sections'> & { sections: SectionInput[] }
export type SectionInput = { id: string; split: SplitInput | null; fill: z.input<typeof FillSchema> | null }

// Sections and splits hold each other, so each is lazy where it names the other.
export const SplitSchema: z.ZodType<Split, z.ZodTypeDef, SplitInput> = z
  .object({
    dir: z.enum(['rails', 'mullions']),
    dividers: z.array(board).min(1),
    spacing: SplitSpacingSchema,
    width: numberName,
    tenon: numberName.nullable(),
    sections: z.array(z.lazy(() => SectionSchema)),
  })
  .strict()

export const SectionSchema: z.ZodType<Section, z.ZodTypeDef, SectionInput> = z
  .object({
    id: idSchema('sec_'),
    split: SplitSchema.nullable(),
    fill: FillSchema.nullable(),
  })
  .strict()

// ── Block ────────────────────────────────────────────────────────────────────

// The box a block takes up (rules/boxRules.ts works it out): the whole piece, or one rule per
// world axis measuring it from the piece, a board, another block or an opening. Offsets, extends,
// sizes and clears are number expressions (rules/numberRules.ts), so they can be negative.
//   span    — from `from` to `to`, grown outward by `extend[0]` at its min end and `extend[1]` at its
//             max end (negative: shrunk).
//   at      — its `mine` edge on `to` plus `offset`, `size` long.
//   longest — its `mine` edge on `to`, as long as the longest of `lengths` that fits between `to`
//             and `room_to` less `clear` (a drawer box's slide); with no lengths, the whole room.
// A box no larger than 0 on an axis, or a `longest` with no length that fits, is refused when it is
// evaluated, in words.
const LENGTHS_MESSAGE = 'the lengths run from the shortest up, each longer than the one before it'
export const BoxAxisSchema = z.discriminatedUnion('rule', [
  z
    .object({
      rule: z.literal('span'),
      from: AnchorSchema,
      to: AnchorSchema,
      extend: z.tuple([NumberExprSchema, NumberExprSchema]).default([0, 0]),
    })
    .strict(),
  z
    .object({
      rule: z.literal('at'),
      mine: z.enum(['min', 'max', 'mid']),
      to: AnchorSchema,
      offset: NumberExprSchema.default(0),
      size: NumberExprSchema,
    })
    .strict(),
  z
    .object({
      rule: z.literal('longest'),
      mine: z.enum(['min', 'max']),
      to: AnchorSchema,
      room_to: AnchorSchema,
      clear: NumberExprSchema.default(0),
      lengths: z
        .array(z.number().finite().positive())
        .refine((ls) => ls.every((l, k) => k === 0 || l > ls[k - 1]), { message: LENGTHS_MESSAGE }),
    })
    .strict(),
])
export type BoxAxis = z.infer<typeof BoxAxisSchema>

export const BlockBoxSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('piece') }).strict(),
  z.object({ kind: z.literal('axes'), x: BoxAxisSchema, y: BoxAxisSchema, z: BoxAxisSchema }).strict(),
])
export type BlockBox = z.infer<typeof BlockBoxSchema>

// `renamed` lists the boards whose names Brian chose, which the layout edits then leave alone.
// `parent` is the block it sits in (null: the piece); `shares` is the block whose numbers it reads,
// having none of its own (a pair's second door). A stored block has neither, and its box is the piece.
const blockBase = {
  id: idSchema('blk_'),
  name: z.string(),
  box: BlockBoxSchema.default({ kind: 'piece' }),
  parent: idSchema('blk_').nullable().default(null),
  shares: idSchema('blk_').nullable().default(null),
  renamed: z.array(board).default([]),
}

// The case (build 2a, Task 8; cabinets design §5.2): its parts, the choices they follow, and its
// interior, a section tree like a door's seen from the front.
//   back       — null only while a case has none.
//   top        — the solid top (top: 'solid'), else null.
//   stretchers — front, then back (top: 'stretchers'), else null.
//   nailer     — null for a case without one.
//   base       — by `choices.base`: separate, the Base front, the Base back, the Left base rail and the
//                Right base rail, in that order; notched, the Toe kick; none, nothing.
//   supports   — the slide supports behind the face frame's mullions, each with the mullion it is behind.
const CasePartsSchema = z
  .object({
    side_l: board,
    side_r: board,
    bottom: board,
    back: board.nullable(),
    top: board.nullable(),
    stretchers: z.tuple([board, board]).nullable(),
    nailer: board.nullable(),
    base: z.array(board).default([]),
    supports: z.array(z.object({ mullion: board, board }).strict()).default([]),
  })
  .strict()

const CaseChoicesSchema = z
  .object({
    top: z.enum(['stretchers', 'solid']),
    back: z.enum(['inset', 'full']),
    base: z.enum(['separate', 'notched', 'none']),
    joint: CaseJointSchema,
  })
  .strict()

// A drawer box (build 2a, Task 12; cabinets design §5.4): its parts, and how its front and its back
// meet its sides. It has no interior.
//   front   — the box's own front; null when the drawer front is the box's front (attached integral).
//   spacers — the slide spacers between the case (a side or a partition) and the opening's edges.
//   runners — the two wooden runners it rides on (a slide that is wooden runners), else none.
const DrawerBoxPartsSchema = z
  .object({
    side_l: board,
    side_r: board,
    back: board,
    bottom: board,
    front: board.nullable(),
    spacers: z.array(board).default([]),
    runners: z.array(board).default([]),
  })
  .strict()

const DrawerBoxChoicesSchema = z.object({ front_joint: DrawerFrontJointSchema, back_joint: DrawerBackJointSchema }).strict()

// A frame is a door's frame, or a cabinet's face frame (`use`): the same stiles, rails and sections,
// a face frame's openings holding doors, drawers or nothing (§5.3). A stored frame is a door.
export const BlockSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...blockBase,
      type: z.literal('frame'),
      use: z.enum(['door', 'face_frame']).default('door'),
      parts: z.object({ stile_l: board, stile_r: board, rail_top: board, rail_bottom: board }).strict(),
      root: SectionSchema,
    })
    .strict(),
  z.object({ ...blockBase, type: z.literal('slab'), parts: z.object({ slab: board }).strict() }).strict(),
  z.object({ ...blockBase, type: z.literal('case'), parts: CasePartsSchema, choices: CaseChoicesSchema, root: SectionSchema }).strict(),
  z.object({ ...blockBase, type: z.literal('drawer_box'), parts: DrawerBoxPartsSchema, choices: DrawerBoxChoicesSchema }).strict(),
])
export type Block = z.infer<typeof BlockSchema>
export type FrameBlock = Extract<Block, { type: 'frame' }>
export type SlabBlock = Extract<Block, { type: 'slab' }>
export type CaseBlock = Extract<Block, { type: 'case' }>
export type CaseParts = CaseBlock['parts']
export type CaseChoices = CaseBlock['choices']
export type DrawerBoxBlock = Extract<Block, { type: 'drawer_box' }>
export type DrawerBoxParts = DrawerBoxBlock['parts']
export type DrawerBoxChoices = DrawerBoxBlock['choices']
