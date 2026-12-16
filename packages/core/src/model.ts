import { z } from 'zod'
import { idSchema } from './ids.js'
import { BoardSchema } from './board.js'
import { JointSchema } from './joint.js'
import { PieceSchema, OpeningSchema, HardwarePlacementSchema } from './rules/schema.js'
import { BlockSchema } from './rules/blocks/schema.js'

// The document format version a new model is written at: 1 is before the rules layer, 2 holds the
// piece, its numbers, openings and hardware, 3 the block records. A model keeps the version it
// was stored at (older ones still load) until the server converts it (Task 10).
export const CURRENT_DOC_VERSION = 3

export const GroupSchema = z
  .object({
    id: idSchema('grp_'),
    name: z.string(),
    members: z.array(idSchema('brd_')), // groups move as a unit in UI; no geometric meaning (§4.1)
  })
  .strict()
export type Group = z.infer<typeof GroupSchema>

export const ModelMetaSchema = z
  .object({
    notes: z.string().default(''),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict()
export type ModelMeta = z.infer<typeof ModelMetaSchema>

// §3 — the model document (stored as JSON in SQLite models.doc)
export const ModelSchema = z
  .object({
    id: idSchema('mdl_'),
    rev: z.number().int().nonnegative(), // optimistic concurrency (§3.3)
    doc_version: z.number().int().positive().default(1), // document format version (§16.1)
    name: z.string(),
    units: z.literal('in').default('in'), // fixed for v1; field reserved (§3)
    boards: z.array(BoardSchema),
    joints: z.array(JointSchema),
    groups: z.array(GroupSchema),
    // The rules layer (document version 2): the piece's sizes and named numbers, the openings
    // panels fill, and hardware on boards. A v1 document has none of them.
    piece: PieceSchema.nullable().default(null),
    openings: z.array(OpeningSchema).default([]),
    hardware: z.array(HardwarePlacementSchema).default([]),
    // The block records (document version 3): what each door of the piece IS, naming boards
    // this model holds (rules/blocks). A v1 or v2 document has none.
    blocks: z.array(BlockSchema).default([]),
    meta: ModelMetaSchema,
  })
  .strict()
export type Model = z.infer<typeof ModelSchema>

// A new, empty model document at the current version: no boards, no piece, no blocks.
export function makeEmptyModel(id: string, name: string): Model {
  const now = new Date().toISOString()
  return {
    id,
    rev: 0,
    doc_version: CURRENT_DOC_VERSION,
    name,
    units: 'in',
    boards: [],
    joints: [],
    groups: [],
    piece: null,
    openings: [],
    hardware: [],
    blocks: [],
    meta: { notes: '', created_at: now, updated_at: now },
  }
}
