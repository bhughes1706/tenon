// The block record (the furniture foundation, Task 3): what a door IS, stored on the model beside
// its ordinary boards. A Frame block is stiles, a top and a bottom rail, and a tree of sections,
// each split by dividers or filled with a panel or glass; a Slab block is one board. The record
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
import { NamedNumberSchema, SpacingSchema } from '../schema.js'

const board = idSchema('brd_')
const numberName = NamedNumberSchema.shape.name

// ── Fill ─────────────────────────────────────────────────────────────────────

// What a section holds when it isn't split. A panel floats in the frame's grooves. Glass is held
// one of three ways (the ways the Glass card offers); `stops` are the four strips that hold it in
// a rabbet, or none when it sits in a groove.
const GLASS_STOPS_MESSAGE = 'a glass fill has four stops, one for each side, or none'
export const FillSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('panel'), board, opening: idSchema('opn_') }).strict(),
  z
    .object({
      kind: z.literal('glass'),
      board,
      opening: idSchema('opn_'),
      held: z.enum(['rout_after', 'rabbet_first', 'in_groove']),
      stops: z.array(board).refine((stops) => stops.length === 0 || stops.length === 4, { message: GLASS_STOPS_MESSAGE }),
    })
    .strict(),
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

// Sections and splits hold each other, so each is lazy where it names the other.
export const SplitSchema: z.ZodType<Split> = z
  .object({
    dir: z.enum(['rails', 'mullions']),
    dividers: z.array(board).min(1),
    spacing: SplitSpacingSchema,
    width: numberName,
    tenon: numberName.nullable(),
    sections: z.array(z.lazy(() => SectionSchema)),
  })
  .strict()

export const SectionSchema: z.ZodType<Section> = z
  .object({
    id: idSchema('sec_'),
    split: SplitSchema.nullable(),
    fill: FillSchema.nullable(),
  })
  .strict()

// ── Block ────────────────────────────────────────────────────────────────────

// The box a block takes up. In build 1 it is always the whole piece; the field is here so a
// block can take part of one later (a door in a cabinet).
const BoxSchema = z.object({ kind: z.literal('piece') }).strict()

// `renamed` lists the boards whose names Brian chose, which the layout edits then leave alone.
const blockBase = {
  id: idSchema('blk_'),
  name: z.string(),
  box: BoxSchema,
  renamed: z.array(board).default([]),
}

export const BlockSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...blockBase,
      type: z.literal('frame'),
      parts: z.object({ stile_l: board, stile_r: board, rail_top: board, rail_bottom: board }).strict(),
      root: SectionSchema,
    })
    .strict(),
  z.object({ ...blockBase, type: z.literal('slab'), parts: z.object({ slab: board }).strict() }).strict(),
])
export type Block = z.infer<typeof BlockSchema>
export type FrameBlock = Extract<Block, { type: 'frame' }>
export type SlabBlock = Extract<Block, { type: 'slab' }>
