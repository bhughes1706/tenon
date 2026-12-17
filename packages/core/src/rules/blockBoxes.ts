// A block's own box (build 2a, Task 1; cabinets design §7.1). A block whose box is `{kind:'piece'}`
// takes the piece's outside box, as every block did in build 1. An `axes` box has one rule per world
// axis (rules/blocks/schema.ts BoxAxisSchema), measured from the piece, a board, another block or an
// opening, with number expressions for its offsets, extends, sizes and clears:
//   span    — min = from − extend[0], max = to + extend[1];
//   at      — its `mine` edge = to + offset, `size` long;
//   longest — room = |to − room_to| − clear; it is the longest of `lengths` no longer than the room
//             (the room itself with no lengths), its `mine` edge on `to`, running toward `room_to`.
// A box axis no larger than 0 is refused (RULE_BOX_TOO_SMALL), and so is a `longest` with no length
// that fits (RULE_NO_LENGTH_FITS), each naming the block in words.
//
// The evaluator (rules/evaluate.ts) works out each block's box with evaluateBlockBox, in dependency
// order with the boards; blockBoxes does the same on an evaluated model, so the two can't disagree.
// The box's numbers are read by name from the piece's numbers.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import { fmtInches } from '../cutlist/format.js'
import type { Anchor } from './schema.js'
import type { Block, BlockBox, BoxAxis } from './blocks/schema.js'
import type { AxisExplain, ExplainTerm, RuleError } from './evaluate.js'
import {
  AXES,
  ROOM_EPS,
  isMiss,
  listNames,
  locateAnchor,
  offPlaneWords,
  type AnchorMiss,
  type Axis,
  type AxisKey,
  type BoxOf,
  type Located,
} from './anchors.js'
import { evalExpr, namesIn, ruleText, type NumberExpr } from './numberRules.js'

export type Box3 = { min: [number, number, number]; max: [number, number, number] }

type Find = (id: string) => Board | undefined
type AxesBox = Extract<BlockBox, { kind: 'axes' }>

// One block's box, with the explain of each of its axes, or why it can't be worked out.
export type BlockBoxResult = { box: Box3; explain: Partial<Record<AxisKey, AxisExplain>> } | { errors: RuleError[] }

const wholePiece = (size: [number, number, number]): Box3 => ({ min: [0, 0, 0], max: [...size] })

// What an `axes` box reads: the anchors of its rules, and its number expressions.
const ruleAnchors = (r: BoxAxis): Anchor[] =>
  r.rule === 'span' ? [r.from, r.to] : r.rule === 'at' ? [r.to] : [r.to, r.room_to]
const ruleExprs = (r: BoxAxis): NumberExpr[] =>
  r.rule === 'span' ? [...r.extend] : r.rule === 'at' ? [r.offset, r.size] : [r.clear]

export const boxAnchors = (box: BlockBox): Anchor[] => (box.kind === 'axes' ? AXES.flatMap((k) => ruleAnchors(box[k])) : [])
export const boxExprs = (box: BlockBox): NumberExpr[] => (box.kind === 'axes' ? AXES.flatMap((k) => ruleExprs(box[k])) : [])

// ── One block ────────────────────────────────────────────────────────────────

// A block's box from the model as it stands: `find` gives the boards an anchor may name, `boxOf`
// the boxes of the blocks worked out so far. A block whose box is the piece's has the piece's
// outside box and no explain. Each axis's explain (rules/evaluate.ts ExplainTerm):
//   span    — value = the box's size; terms [from, to, extend[0] expr, extend[1] expr];
//   at      — value = its `mine` edge; terms [to, offset expr, size expr];
//   longest — value = the length chosen; terms [to, room_to, clear expr, the lengths].
export function evaluateBlockBox(model: Model, block: Block, find: Find, boxOf: BoxOf): BlockBoxResult {
  const box = block.box
  if (box.kind === 'piece') return model.piece ? { box: wholePiece(model.piece.size), explain: {} } : { errors: [noPiece(block)] }

  const numbers = model.piece?.numbers ?? []
  const missing = [...new Set(boxExprs(box).flatMap((e) => namesIn(e)))].filter((name) => !numbers.some((n) => n.name === name))
  if (missing.length > 0) return { errors: [unknownNumbers(block, missing)] }

  const min: [number, number, number] = [0, 0, 0]
  const max: [number, number, number] = [0, 0, 0]
  const explain: Partial<Record<AxisKey, AxisExplain>> = {}
  const errors: RuleError[] = []
  for (const i of [0, 1, 2] as const) {
    const r = boxAxis(model, block, box, i, find, boxOf)
    if ('errors' in r) {
      errors.push(...r.errors)
      continue
    }
    min[i] = r.min
    max[i] = r.max
    explain[AXES[i]] = r.explain
  }
  if (errors.length > 0) return { errors: [...new Map(errors.map((e) => [e.msg, e])).values()] } // one per cause
  return { box: { min, max }, explain }
}

type AxisResult = { min: number; max: number; explain: AxisExplain } | { errors: RuleError[] }

function boxAxis(model: Model, block: Block, box: AxesBox, i: Axis, find: Find, boxOf: BoxOf): AxisResult {
  const rule = box[AXES[i]]
  const located = ruleAnchors(rule).map((a) => locateAnchor(model, find, a, i, boxOf))
  const misses = located.filter(isMiss)
  if (misses.length > 0) return { errors: misses.map((m) => missed(model, block, i, m)) }
  // span: from, to; at: to; longest: to, room_to
  const [first, second] = located as Located[]

  const labelOf = (name: string): string => model.piece?.numbers.find((n) => n.name === name)?.label ?? name
  const read = (name: string): number => model.piece?.numbers.find((n) => n.name === name)?.value ?? NaN
  const size = (k: Axis): number => model.piece?.size[k] ?? NaN
  const exprs = ruleExprs(rule).map((e) => ({ value: evalExpr(e, read, size), text: ruleText({ expr: e, round: 'none' }, labelOf) }))
  const bad = exprs.find((e) => !Number.isFinite(e.value))
  if (bad) return { errors: [notALength(block, bad.text)] }
  const terms: ExplainTerm[] = exprs.map((e) => ({ kind: 'expr', text: e.text, value: e.value }))

  let lo: number
  let hi: number
  let explain: AxisExplain
  switch (rule.rule) {
    case 'span': {
      lo = first.value - exprs[0].value
      hi = second.value + exprs[1].value
      explain = { rule: 'span', value: hi - lo, terms: [first.term, second.term, ...terms] }
      break
    }
    case 'at': {
      const edge = first.value + exprs[0].value
      const long = exprs[1].value
      ;[lo, hi] = rule.mine === 'min' ? [edge, edge + long] : rule.mine === 'max' ? [edge - long, edge] : [edge - long / 2, edge + long / 2]
      explain = { rule: 'at', value: edge, terms: [first.term, ...terms] }
      break
    }
    case 'longest': {
      const clear = exprs[0].value
      const room = Math.abs(first.value - second.value) - clear
      const fits = rule.lengths.length === 0 ? room : [...rule.lengths].reverse().find((l) => l <= room + ROOM_EPS)
      if (fits === undefined) return { errors: [noLengthFits(block, room, clear, rule.lengths[0])] }
      ;[lo, hi] = rule.mine === 'min' ? [first.value, first.value + fits] : [first.value - fits, first.value]
      const lengths: ExplainTerm = { kind: 'lengths', lengths: [...rule.lengths], room, value: fits }
      explain = { rule: 'longest', value: fits, terms: [first.term, second.term, ...terms, lengths] }
      break
    }
  }
  if (hi - lo <= ROOM_EPS) return { errors: [tooSmall(block, i, hi - lo)] }
  return { min: lo, max: hi, explain }
}

// ── Every block ──────────────────────────────────────────────────────────────

// Every block's box in an evaluated model, by id, in the model's order: the piece's outside box for
// a block whose box is the piece, otherwise worked out (evaluateBlockBox, as the evaluator does)
// from the boards as they stand, each after the blocks it is measured from. A block whose box can't
// be worked out (an error, or measured from a block that has none) is left out.
export function blockBoxes(model: Model): Map<string, Box3> {
  const blocks = model.blocks ?? []
  const byId = new Map(blocks.map((b) => [b.id, b]))
  const boards = new Map(model.boards.filter((b) => !b.generated).map((b) => [b.id, b]))
  const boxes = new Map<string, Box3>()
  const tried = new Set<string>()
  const boxOf = (id: string): Box3 | undefined => {
    const block = byId.get(id)
    if (block && !tried.has(id)) {
      tried.add(id) // first: a block measured from itself, round about, has no box
      const r = evaluateBlockBox(model, block, (x) => boards.get(x), boxOf)
      if ('box' in r) boxes.set(id, r.box)
    }
    return boxes.get(id)
  }
  return new Map(blocks.flatMap((b): [string, Box3][] => {
    const box = boxOf(b.id)
    return box ? [[b.id, box]] : []
  }))
}

// ── From the numbers alone ───────────────────────────────────────────────────

const FRACTION: Record<Anchor['at'], number> = { min: 0, mid: 0.5, max: 1 }

// A block's size on one axis from the piece's size and numbers alone, before any board is placed:
// an `at` box's size, or a span or a longest between two anchors on one box (the piece's, or a
// block's worked out the same way). NaN when it needs a board's place (an anchor on a board or an
// opening, or anchors on two different boxes), or can't be worked out.
export function boxSizeFromNumbers(model: Model, blockId: string, axis: Axis): number {
  return sizeOf(model, blockId, axis, new Set())
}

function sizeOf(model: Model, of: string, i: Axis, seen: Set<string>): number {
  if (of === 'piece') return model.piece?.size[i] ?? NaN
  const block = (model.blocks ?? []).find((b) => b.id === of)
  if (!block || seen.has(of)) return NaN
  if (block.box.kind === 'piece') return sizeOf(model, 'piece', i, seen)
  const within = new Set(seen).add(of)
  const read = (name: string): number => model.piece?.numbers.find((n) => n.name === name)?.value ?? NaN
  const value = (e: NumberExpr): number => evalExpr(e, read, (k) => model.piece?.size[k] ?? NaN)
  const between = (a: Anchor, b: Anchor): number =>
    a.of === b.of && (a.of === 'piece' || a.of.startsWith('blk_')) ? (FRACTION[b.at] - FRACTION[a.at]) * sizeOf(model, a.of, i, within) : NaN
  const rule = block.box[AXES[i]]
  switch (rule.rule) {
    case 'at':
      return value(rule.size)
    case 'span':
      return between(rule.from, rule.to) + value(rule.extend[0]) + value(rule.extend[1])
    case 'longest': {
      const room = Math.abs(between(rule.to, rule.room_to)) - value(rule.clear)
      if (!Number.isFinite(room)) return NaN
      return rule.lengths.length === 0 ? room : ([...rule.lengths].reverse().find((l) => l <= room + ROOM_EPS) ?? NaN)
    }
  }
}

// ── Refusals ─────────────────────────────────────────────────────────────────

const SIZE_WORDS = ['wide', 'tall', 'deep'] as const

// Inches with a true minus, to 1/32″: a box can come out smaller than nothing.
const signed = (v: number): string => {
  const r = Math.round(v * 32) / 32
  return r < 0 ? `−${fmtInches(-r)}` : fmtInches(r)
}

const noPiece = (block: Block): RuleError => ({
  code: 'RULE_NO_PIECE',
  blocks: [block.id],
  msg: `${block.name}'s box is measured from the piece's outside box, but the piece has no size yet. Set the piece's size first.`,
})

function missed(model: Model, block: Block, i: Axis, m: AnchorMiss): RuleError {
  switch (m.miss) {
    case 'no_piece':
      return noPiece(block)
    case 'unknown':
      return {
        code: 'RULE_UNKNOWN_ANCHOR',
        blocks: [block.id],
        msg:
          `${block.name}'s box is set against ${m.id}, which isn't in this piece. Set it against the piece, a part, ` +
          `a block or an opening that exists.`,
      }
    case 'off_square':
      return {
        code: 'RULE_NOT_AXIS_ALIGNED',
        blocks: [block.id],
        boards: [m.other.id],
        msg:
          `${block.name}'s box is set against ${m.other.name}, which is turned off square. Make ${m.other.name} square ` +
          `to the piece (rotation in multiples of 90°), or set the box against another part.`,
      }
    case 'off_plane':
      return { code: 'RULE_UNKNOWN_ANCHOR', blocks: [block.id], msg: offPlaneWords(model, block.name, i, m.opening) }
  }
}

const unknownNumbers = (block: Block, names: string[]): RuleError => ({
  code: 'RULE_UNKNOWN_NUMBER',
  blocks: [block.id],
  numbers: names,
  msg:
    `${block.name}'s box reads ${listNames(names)}, but the piece has no number named ${listNames(names)}. ` +
    `Add ${names.length === 1 ? 'that number' : 'those numbers'}, or set the box without ${names.length === 1 ? 'it' : 'them'}.`,
})

const notALength = (block: Block, text: string): RuleError => ({
  code: 'RULE_BAD_RULE',
  blocks: [block.id],
  msg: `${block.name}'s box can't be worked out: ${text} comes to no length (a division by 0?). Set it to one that does.`,
})

const noLengthFits = (block: Block, room: number, clear: number, shortest: number): RuleError => ({
  code: 'RULE_NO_LENGTH_FITS',
  blocks: [block.id],
  msg:
    `${block.name} has no length that fits: ${signed(room)} of room once ${fmtInches(clear)} is kept clear, and the ` +
    `shortest is ${fmtInches(shortest)}. Make the cabinet deeper or pick a shorter slide.`,
})

const tooSmall = (block: Block, i: Axis, size: number): RuleError => ({
  code: 'RULE_BOX_TOO_SMALL',
  blocks: [block.id],
  msg: `${block.name} has no room: it would be ${signed(size)} ${SIZE_WORDS[i]}. Make its opening larger or its fit smaller.`,
})
