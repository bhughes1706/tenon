// The rule ops (designer part A): the piece's size and named numbers, where a board goes, which
// numbers its fields follow, and the openings panels fill. They join OpSchema (ops.ts), so REST
// and the connector's apply_model_ops take them like any other op; validateOps checks what they
// name (rules/validate.ts) and applyOps applies them here, then evaluates the model.
// Every object schema is .strict(), like the rest of core.

import { z } from 'zod'
import { idSchema, makeHardwarePlacementId, makeOpeningId } from '../ids.js'
import type { Model } from '../model.js'
import type { Board } from '../board.js'
import {
  HardwarePlacementSchema,
  LinkNameSchema,
  NamedNumberSchema,
  OpeningSchema,
  PieceSchema,
  PlacementSchema,
  type HardwarePlacement,
  type NamedNumber,
  type Opening,
} from './schema.js'
import { NumberRuleSchema } from './numberRules.js'
import { BlockSchema, type Block } from './blocks/schema.js'
import { evaluateRules } from './evaluate.js'
import { opNumber } from './scope.js'

const numberName = NamedNumberSchema.shape.name

// The piece's outside box [w, h, d]; creates the piece when there is none. `from` says which
// library item the piece was started from (null: none); left out, it is left as it is.
export const SetPieceSizeOpSchema = z
  .object({
    op: z.literal('set_piece_size'),
    size: PieceSchema.shape.size,
    from: z.object({ library_id: idSchema('lib_'), name: z.string() }).strict().nullable().optional(),
  })
  .strict()

// Creates the number, or sets it. A number belongs to a block, and its key is its block and its
// name (rules/scope.ts): `block` given (null: the piece's own) names the number that block owns,
// made for it when it has none; left out, the one number with that name, a new one for the piece
// when there is none (validateOps refuses it when several blocks have one). At least one of value,
// rule and follows is given, and a new number needs a label (what the screen shows) and a value or
// a rule (validateOps refuses the rest):
//   value   — the number's value. On a number that follows a rule it makes the number the
//             user's: `follows` becomes false and the rule is kept.
//   rule    — the rule the number follows (rules/numberRules.ts); it sets `follows` true. null
//             drops the rule.
//   follows — true works the value out from the rule again; false keeps the value as it is.
//   source  — where its starting value came from; null clears it.
export const SetNumberOpSchema = z
  .object({
    op: z.literal('set_number'),
    name: numberName,
    value: z.number().finite().optional(),
    rule: NumberRuleSchema.nullable().optional(),
    follows: z.boolean().optional(),
    label: NamedNumberSchema.shape.label.optional(),
    group: NamedNumberSchema.shape.group,
    block: NamedNumberSchema.shape.block.optional(),
    source: NamedNumberSchema.shape.source.optional(),
  })
  .strict()

// Takes the number off the piece: the one `block` owns when it is given, else the one with that name
// (as for set_number).
export const RemoveNumberOpSchema = z
  .object({ op: z.literal('remove_number'), name: numberName, block: NamedNumberSchema.shape.block.optional() })
  .strict()

// `null` sets the board free: it keeps the sizes and position it has at that point of the batch
// as plain values, and the links into its placement (place.*) go with the placement.
export const SetPlacementOpSchema = z
  .object({ op: z.literal('set_placement'), id: idSchema('brd_'), place: PlacementSchema.nullable() })
  .strict()

// Field path → the number it follows (`-name`: its negative); `null` removes that link.
export const SetLinksOpSchema = z
  .object({
    op: z.literal('set_links'),
    target: z
      .string()
      .regex(/^(brd|jnt)_[A-Za-z0-9_-]+$/, "must be the id of a board (starting 'brd_') or a joint (starting 'jnt_')"),
    links: z.record(z.string().min(1), LinkNameSchema.nullable()),
  })
  .strict()

// An opening as an op gives it: the id is optional (assigned when left out).
const [RectOpeningSchema, GapsOpeningSchema] = OpeningSchema.options
export const OpeningInputSchema = z.discriminatedUnion('kind', [
  RectOpeningSchema.extend({ id: idSchema('opn_').optional() }),
  GapsOpeningSchema.extend({ id: idSchema('opn_').optional() }),
])
export type OpeningInput = z.infer<typeof OpeningInputSchema>

export const AddOpeningOpSchema = z.object({ op: z.literal('add_opening'), opening: OpeningInputSchema }).strict()

export const RemoveOpeningOpSchema = z.object({ op: z.literal('remove_opening'), id: idSchema('opn_') }).strict()

// A hardware placement as an op gives it: the id is optional (assigned when left out).
export const HardwarePlacementInputSchema = HardwarePlacementSchema.extend({ id: idSchema('hwp_').optional() })
export type HardwarePlacementInput = z.infer<typeof HardwarePlacementInputSchema>

export const AddHardwareOpSchema = z
  .object({ op: z.literal('add_hardware'), placement: HardwarePlacementInputSchema })
  .strict()

// Any field but the id; a field the patch names is replaced whole (a new u, a new type).
export const HardwarePatchSchema = HardwarePlacementSchema.omit({ id: true }).partial()
export type HardwarePatch = z.infer<typeof HardwarePatchSchema>

export const UpdateHardwareOpSchema = z
  .object({ op: z.literal('update_hardware'), id: idSchema('hwp_'), patch: HardwarePatchSchema })
  .strict()

export const RemoveHardwareOpSchema = z.object({ op: z.literal('remove_hardware'), id: idSchema('hwp_') }).strict()

// Adds a block record, or replaces the one with the same id (in place: its place in the list stays).
// The record only names boards, openings and numbers: the layout edits send the boards' own ops in
// the same batch, and validateOps checks the two agree when the batch ends (rules/blocks/validate.ts).
export const SetBlockOpSchema = z.object({ op: z.literal('set_block'), block: BlockSchema }).strict()

// Takes the record away; the boards it named stay, as plain boards.
export const RemoveBlockOpSchema = z.object({ op: z.literal('remove_block'), id: idSchema('blk_') }).strict()

export const RuleOpSchema = z.discriminatedUnion('op', [
  SetPieceSizeOpSchema,
  SetNumberOpSchema,
  RemoveNumberOpSchema,
  SetPlacementOpSchema,
  SetLinksOpSchema,
  AddOpeningOpSchema,
  RemoveOpeningOpSchema,
  AddHardwareOpSchema,
  UpdateHardwareOpSchema,
  RemoveHardwareOpSchema,
  SetBlockOpSchema,
  RemoveBlockOpSchema,
])
export type RuleOp = z.infer<typeof RuleOpSchema>

export type SetPieceSizeOp = z.infer<typeof SetPieceSizeOpSchema>
export type SetNumberOp = z.infer<typeof SetNumberOpSchema>
export type RemoveNumberOp = z.infer<typeof RemoveNumberOpSchema>
export type SetPlacementOp = z.infer<typeof SetPlacementOpSchema>
export type SetLinksOp = z.infer<typeof SetLinksOpSchema>
export type AddOpeningOp = z.infer<typeof AddOpeningOpSchema>
export type RemoveOpeningOp = z.infer<typeof RemoveOpeningOpSchema>
export type AddHardwareOp = z.infer<typeof AddHardwareOpSchema>
export type UpdateHardwareOp = z.infer<typeof UpdateHardwareOpSchema>
export type RemoveHardwareOp = z.infer<typeof RemoveHardwareOpSchema>
export type SetBlockOp = z.infer<typeof SetBlockOpSchema>
export type RemoveBlockOp = z.infer<typeof RemoveBlockOpSchema>

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

// The sizes and position a board has at this point of a batch: for a placed board, the batch so
// far evaluated. A stored model is already evaluated, so this only differs from the board as it
// stands after an earlier op in the same batch (a set_number, say). Used where a placed board
// becomes a free one: set_placement null, and duplicate_board's free copy (apply.ts).
export function evaluatedGeometry(m: Model, board: Board): Pick<Board, 'dims' | 'transform'> {
  const now = board.place ? (evaluateRules(m).model.boards.find((b) => b.id === board.id) ?? board) : board
  return { dims: { ...now.dims }, transform: clone(now.transform) }
}

// Applies one validated rule op to `m` in place, listing the id of anything it creates in
// `applied`. Like the rest of applyOps, it makes no referential checks: validateOps has made them.
export function applyRuleOp(m: Model, op: RuleOp, applied: string[]): void {
  switch (op.op) {
    case 'set_piece_size':
      if (m.piece) m.piece.size = [...op.size]
      else {
        m.piece = { size: [...op.size], numbers: [], from: null }
        m.doc_version = Math.max(m.doc_version ?? 1, 2) // a piece is the rules layer's: a v1 document becomes v2
      }
      if (op.from !== undefined) m.piece.from = op.from === null ? null : { ...op.from }
      return

    case 'set_number': {
      if (!m.piece) return // a number lives on the piece; validateOps refuses one without
      const target = opNumber(m, op.name, op.block)
      if ('several' in target) return // validateOps refuses it: the op must say whose
      const prev = target.number
      const i = prev ? m.piece.numbers.indexOf(prev) : -1
      const next: NamedNumber = prev
        ? { ...prev }
        : { name: op.name, label: op.name, value: 0, rule: null, follows: true, block: target.owner, source: null }
      if (op.label !== undefined) next.label = op.label
      if (op.group !== undefined) next.group = op.group
      if (op.value !== undefined) next.value = op.value
      if (op.rule !== undefined) next.rule = clone(op.rule)
      if (op.source !== undefined) next.source = op.source
      // Typing a value over a rule makes the number the user's; a rule (or none) starts it fresh.
      if (op.follows !== undefined) next.follows = op.follows
      else if (op.rule !== undefined) next.follows = true
      else if (op.value !== undefined && prev?.rule != null) next.follows = false
      if (prev) m.piece.numbers[i] = next
      else m.piece.numbers.push(next)
      return
    }

    case 'remove_number': {
      if (!m.piece) return
      const target = opNumber(m, op.name, op.block)
      if ('several' in target) return // validateOps refuses it: the op must say whose
      m.piece.numbers = m.piece.numbers.filter((n) => n !== target.number)
      return
    }

    case 'set_placement': {
      const board = m.boards.find((b) => b.id === op.id)
      if (!board) return
      if (op.place) {
        board.place = clone(op.place)
        return
      }
      // Free from here on, with the sizes and position it has now.
      const now = evaluatedGeometry(m, board)
      board.dims = now.dims
      board.transform = now.transform
      board.place = null
      board.links = Object.fromEntries(Object.entries(board.links ?? {}).filter(([path]) => !path.startsWith('place.')))
      return
    }

    case 'set_links': {
      const target = op.target.startsWith('brd_')
        ? m.boards.find((b) => b.id === op.target)
        : m.joints.find((j) => j.id === op.target)
      if (!target) return
      const links: Record<string, string> = { ...(target.links ?? {}) }
      for (const [path, name] of Object.entries(op.links)) {
        if (name === null) delete links[path]
        else links[path] = name
      }
      target.links = links
      return
    }

    case 'add_opening': {
      const id = op.opening.id ?? makeOpeningId()
      m.openings.push({ ...clone(op.opening), id } as Opening)
      applied.push(id)
      return
    }

    case 'remove_opening':
      m.openings = m.openings.filter((o) => o.id !== op.id)
      return

    case 'add_hardware': {
      const id = op.placement.id ?? makeHardwarePlacementId()
      m.hardware = [...(m.hardware ?? []), { ...clone(op.placement), id } as HardwarePlacement]
      applied.push(id)
      return
    }

    case 'update_hardware': {
      const i = (m.hardware ?? []).findIndex((h) => h.id === op.id)
      if (i === -1) return
      // A field the patch names is replaced whole; one it leaves out (or sends undefined) stays.
      const patch = Object.fromEntries(Object.entries(clone(op.patch)).filter(([, v]) => v !== undefined))
      m.hardware[i] = { ...m.hardware[i], ...patch } as HardwarePlacement
      return
    }

    case 'remove_hardware':
      m.hardware = (m.hardware ?? []).filter((h) => h.id !== op.id)
      return

    case 'set_block': {
      const blocks = m.blocks ?? []
      const i = blocks.findIndex((b) => b.id === op.block.id)
      const block: Block = clone(op.block)
      m.blocks = i === -1 ? [...blocks, block] : blocks.map((b, k) => (k === i ? block : b))
      return
    }

    case 'remove_block':
      m.blocks = (m.blocks ?? []).filter((b) => b.id !== op.id)
      return
  }
}
