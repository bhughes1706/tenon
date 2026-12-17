// Repeats (designer part A). A board whose placement has a `repeat` axis rule stands `count`
// times between `from` and `to`, with equal gaps between `from`, the copies and `to`:
//     gap = (to − from − count × size) ÷ (count + 1)
// where `size` is the board's own size along that axis. The source is copy 0, the one
// nearest `from`. A repeat needs a `span` across it; that span bounds the gaps, which a
// `repeat_gaps` opening names (rules/openings.ts).
//
// The evaluator (rules/evaluate.ts) makes the copies; this module holds the arithmetic, its
// explain terms, the refusals, and the board limit (spec §6: ≤ 100 boards per model).
//
// A `divide` rule (rules/divide.ts) is not a repeat: repeatAxes and repeatCount skip it, so a
// divided board makes no copies, adds nothing to the board limit and has no gaps to fill.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import { localAxisAlong } from '../geometry/aabb.js'
import { fmtInches } from '../cutlist/format.js'
import type { ExplainTerm, RuleError } from './evaluate.js'
import { AXES, DIM_KEYS, DIM_SMALLER, ROOM_EPS, boardsOf, describeBound, listNames, type Axis, type Located } from './anchors.js'
import { linkedNumber } from './links.js'
import { numberRef, scopeOfBoard } from './scope.js'

export const MAX_BOARDS = 100 // spec §6 performance contract (Brian kept the cap, 2026-12-14)

// ── Axes ─────────────────────────────────────────────────────────────────────

// The axis a board repeats along, and the axis across it whose `span` bounds the gaps. With
// a span on both other axes, the one not along the board's thickness wins: a door's rails
// also span the door's thickness.
export type RepeatAxes = { along: Axis; across: Axis }
export type RepeatProblem = { problem: 'two_repeats' | 'no_span' | 'two_spans'; along: Axis[] }

export function repeatAxes(board: Board): RepeatAxes | RepeatProblem | null {
  const p = board.place
  if (p?.kind !== 'axes') return null
  const rules = [p.x, p.y, p.z]
  const all = [0, 1, 2] as const
  const along = all.filter((i) => rules[i].rule === 'repeat')
  if (along.length === 0) return null
  if (along.length > 1) return { problem: 'two_repeats', along }
  const spans = all.filter((i) => rules[i].rule === 'span')
  const across = spans.length === 2 ? spans.filter((i) => localAxisAlong(board, i) !== 2) : spans
  if (across.length === 1) return { along: along[0], across: across[0] }
  return { problem: spans.length === 0 ? 'no_span' : 'two_spans', along }
}

export const isRepeatProblem = (r: RepeatAxes | RepeatProblem): r is RepeatProblem => 'problem' in r

// ── Layout ───────────────────────────────────────────────────────────────────

// `lo[j]` is copy j's low edge on the repeat axis; copy 0 is the source.
export type RepeatLayout = { count: number; size: number; gap: number; lo: number[] }

export function repeatLayout(from: number, to: number, count: number, size: number): RepeatLayout {
  const gap = (to - from - count * size) / (count + 1)
  return { count, size, gap, lo: Array.from({ length: count }, (_, j) => from + (j + 1) * gap + j * size) }
}

// The explain terms of a gap (rules/evaluate.ts ExplainTerm): (to − from − count × size) ÷
// (count + 1). The first `gap` term is the copies (count, their sizes together), the second
// the division (count + 1 gaps, each this long).
export const repeatTerms = (from: Located, to: Located, lay: RepeatLayout): ExplainTerm[] => [
  from.term,
  to.term,
  { kind: 'gap', count: lay.count, value: lay.count * lay.size },
  { kind: 'gap', count: lay.count + 1, value: lay.gap },
]

// ── Refusals ─────────────────────────────────────────────────────────────────

// How to tell someone to change the count: by its number when it follows one.
function countRef(model: Model, board: Board, along: Axis): string {
  const n = linkedNumber(model, board.links, `place.${AXES[along]}.count`, scopeOfBoard(model, board.id))
  return n ? numberRef(model, n) : `${board.name}'s count`
}

export function repeatNeedsSpan(board: Board, p: RepeatProblem): RuleError {
  const keys = p.along.map((i) => AXES[i])
  const along = p.along[0]
  const others = ([0, 1, 2] as const).filter((i) => i !== along)
  const suggest = others.filter((i) => localAxisAlong(board, i) !== 2).map((i) => AXES[i])
  const msg =
    p.problem === 'two_repeats'
      ? `${board.name} repeats along both ${listNames(keys)}, but a part repeats along one direction. ` +
        `Set all but one of them to span between two parts, or to at.`
      : p.problem === 'no_span'
        ? `${board.name} repeats along ${keys[0]}, so it needs a span across the repeat: the gaps between ` +
          `its copies are measured between that span's two parts. Set its ${suggest.join(' or ')} ` +
          `to span between two parts (on a door, the stiles).`
        : `${board.name} repeats along ${keys[0]}, its own thickness, and spans both ` +
          `${listNames(others.map((i) => AXES[i]))}, so it isn't clear which span the gaps between its copies ` +
          `run across. Set one of them to at.`
  return { code: 'RULE_REPEAT_NEEDS_SPAN', boards: [board.id], msg }
}

// No room for the copies: gap ≤ 0.
export function repeatTooShort(model: Model, board: Board, along: Axis, from: Located, to: Located, lay: RepeatLayout): RuleError {
  const key = AXES[along]
  const room = to.value - from.value
  const anchors = boardsOf([from, to])
  const dim = DIM_KEYS[localAxisAlong(board, along)]
  const fits = room > ROOM_EPS ? Math.ceil((room - ROOM_EPS) / lay.size) - 1 : 0 // count × size < room
  const sum =
    room > ROOM_EPS
      ? ` (${lay.count} × ${fmtInches(lay.size)} is ${fmtInches(lay.count * lay.size)}, and only ${fmtInches(room)} is free)`
      : ''
  const fix =
    fits >= 1
      ? `Set ${countRef(model, board, along)} to ${fits} or fewer, or make ${board.name} ${DIM_SMALLER[dim]}.`
      : `Make ${listNames([board.name, ...anchors.map((b) => b.name)])} ${DIM_SMALLER[dim]}, or make the piece larger.`
  return {
    code: 'RULE_SPAN_TOO_SHORT',
    boards: [board.id, ...anchors.map((b) => b.id).filter((id) => id !== board.id)],
    msg:
      `${board.name} has no room to stand ${lay.count} ${lay.count === 1 ? 'time' : 'times'} between ` +
      `${describeBound(from, key)} and ${describeBound(to, key)}${sum}. ${fix}`,
  }
}

// ── The board limit ──────────────────────────────────────────────────────────

const repeatCount = (b: Board): { count: number; along: Axis } | null => {
  const p = b.place
  if (p?.kind !== 'axes') return null
  for (const i of [0, 1, 2] as const) {
    const r = p[AXES[i]]
    if (r.rule === 'repeat') return Number.isInteger(r.count) && r.count >= 1 ? { count: r.count, along: i } : null
  }
  return null
}

// The evaluated model's board count: the user's boards, each repeat's count − 1 copies, and
// for each panel filling a repeat's gaps, count more panels (count + 1 gaps). Past
// MAX_BOARDS, the repeat that adds the most is refused, with the largest count that fits
// while the others stay as they are. With no repeat adding any, the user's own boards are too
// many (a door split into more sections than a piece can hold): refused with no part to blame
// (`board` null), and every board still evaluates.
export function boardLimit(model: Model): { board: Board | null; error: RuleError } | null {
  const fillers = new Map<string, number>() // repeating board id → panels filling its gaps
  for (const b of model.boards) {
    if (b.place?.kind !== 'fills') continue
    const id = b.place.opening
    const o = model.openings.find((x) => x.id === id)
    if (o?.kind === 'repeat_gaps') fillers.set(o.of, (fillers.get(o.of) ?? 0) + 1)
  }
  let total = model.boards.length
  let worst: { board: Board; count: number; along: Axis; panels: number; adds: number } | null = null
  for (const b of model.boards) {
    const r = repeatCount(b)
    if (!r) continue
    const panels = fillers.get(b.id) ?? 0
    const adds = r.count - 1 + r.count * panels
    total += adds
    if (!worst || adds > worst.adds) worst = { board: b, ...r, panels, adds }
  }
  if (total <= MAX_BOARDS) return null
  if (!worst || worst.adds === 0) {
    return {
      board: null,
      error: {
        code: 'RULE_TOO_MANY_BOARDS',
        msg:
          `This piece has ${total} parts, more than the ${MAX_BOARDS} a piece can have. Use fewer parts, ` +
          `or build it as several pieces.`,
      },
    }
  }
  const others = total - worst.adds
  // others + (n − 1) + n × panels ≤ MAX_BOARDS
  const fits = Math.floor((MAX_BOARDS - others + 1) / (1 + worst.panels))
  const { board } = worst
  const ref = countRef(model, board, worst.along)
  const fix =
    fits >= 1
      ? `Set ${ref} to ${fits} or fewer.`
      : `Remove some of the other parts, or set ${ref} to 1 and repeat fewer parts elsewhere.`
  return {
    board,
    error: {
      code: 'RULE_TOO_MANY_BOARDS',
      boards: [board.id],
      msg:
        `${board.name} repeats ${worst.count} times, which makes ${total} parts in all` +
        `${worst.panels > 0 ? ', counting the panels between them' : ''}, more than the ${MAX_BOARDS} ` +
        `a piece can have. ${fix}`,
    },
  }
}
