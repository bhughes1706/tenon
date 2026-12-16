// Divides (the furniture foundation, Task 2). A board whose placement has a `divide` axis rule
// is one of `count` parts, each its own board, spaced between `from` and `to`: part `index`
// (counted from 0, nearest `from`) stands after `index + 1` openings and `index` dividers. Where
// a repeat makes copies of one board, a divide leaves the parts as the user's own boards, so each
// keeps its own joints, name and hardware.
//
// The openings are the count + 1 gaps the dividers leave, listed from the low coordinate:
//   even       — equal, the very arithmetic of repeatLayout (rules/repeat.ts);
//   graduated  — counted from the spacing's `from` end: opening i is o0 + i × step, or
//                o0 × ratio^i, with o0 worked out so the openings and the dividers fill the room;
//   openings   — the given sizes are the first `count` openings from the spacing's `from` end, and
//                the last opening takes what is left.
//
// The evaluator (rules/evaluate.ts) calls divideLayout with the board's own size along the axis,
// and the dividers of one split share a width number, so each sees the same layout. This module
// holds the arithmetic, its explain terms and the refusals.

import type { Board } from '../board.js'
import { fmtInches } from '../cutlist/format.js'
import type { ExplainTerm, RuleError } from './evaluate.js'
import { EDGE_WORDS, ROOM_EPS, boardsOf, type AxisKey, type Located } from './anchors.js'
import type { AxisRule, Spacing } from './schema.js'

export type DivideRule = Extract<AxisRule, { rule: 'divide' }>

// `lo[k]` is divider k's low edge, k from 0; `openings` are the count + 1 gaps from the low end.
export type DivideLayout = { lo: number[]; openings: number[] }
// too_short  — the dividers alone leave no room: `need` is their sizes together.
// bad_spacing — the spacing can't be worked out in the room (an opening would be nothing or less,
//               or the spacing isn't well formed): `need` is the least room it would take.
export type DivideProblem = { problem: 'too_short' | 'bad_spacing'; need: number }

export const isDivideProblem = (r: DivideLayout | DivideProblem): r is DivideProblem => 'problem' in r

// What the openings share: the room less the dividers, as one even share of the count + 1 gaps.
const evenShare = (from: number, to: number, count: number, size: number): number =>
  (to - from - count * size) / (count + 1)

export function divideLayout(from: number, to: number, count: number, size: number, spacing: Spacing): DivideLayout | DivideProblem {
  const dividers = count * size
  const wellFormed = Number.isInteger(count) && count >= 1 && size > 0 && Number.isFinite(dividers)
  const bad = (need: number): DivideProblem => ({ problem: 'bad_spacing', need: Number.isFinite(need) ? need : 0 })
  if (!wellFormed) return bad(dividers)

  const gap = evenShare(from, to, count, size)
  if (!(gap > ROOM_EPS)) return { problem: 'too_short', need: dividers }
  const share = to - from - dividers // what the count + 1 openings come to together

  // The openings counted from the spacing's `from` end.
  let seq: number[]
  switch (spacing.kind) {
    case 'even': {
      const lo = Array.from({ length: count }, (_, k) => from + (k + 1) * gap + k * size)
      return { lo, openings: Array.from({ length: count + 1 }, () => gap) }
    }
    case 'graduated': {
      const { step, ratio } = spacing
      if ((step === undefined) === (ratio === undefined)) return bad(dividers)
      if (step !== undefined) {
        if (!Number.isFinite(step) || step < 0) return bad(dividers)
        const o0 = gap - (step * count) / 2
        const need = dividers + (step * count * (count + 1)) / 2
        if (!(o0 > ROOM_EPS)) return bad(need)
        seq = Array.from({ length: count + 1 }, (_, i) => o0 + i * step)
      } else {
        if (ratio === undefined || !Number.isFinite(ratio) || ratio <= 0) return bad(dividers)
        const powers = Array.from({ length: count + 1 }, (_, i) => ratio ** i)
        const o0 = share / powers.reduce((a, b) => a + b, 0)
        seq = powers.map((p) => o0 * p)
        if (!seq.every((o) => Number.isFinite(o) && o > ROOM_EPS)) return bad(dividers)
      }
      break
    }
    case 'openings': {
      const given = spacing.sizes.reduce((a, b) => a + b, 0)
      if (spacing.sizes.length !== count || !spacing.sizes.every((o) => Number.isFinite(o) && o > 0)) return bad(dividers + given)
      const last = share - given
      if (!(last > ROOM_EPS)) return bad(dividers + given)
      seq = [...spacing.sizes, last]
      break
    }
  }

  // listed from the low coordinate, whichever end the sequence started at
  const openings = spacing.from === 'max' ? [...seq].reverse() : seq
  const lo: number[] = []
  let edge = from
  for (let k = 0; k < count; k++) {
    edge += openings[k]
    lo.push(edge)
    edge += size
  }
  return { lo, openings }
}

// The explain terms of a divide, a repeat's shape (rules/repeat.ts repeatTerms): [from, to, the
// dividers together, the openings]. The openings term is the even share of the room, which is
// each opening's size only when the spacing is even.
export const divideTerms = (from: Located, to: Located, count: number, size: number): ExplainTerm[] => [
  from.term,
  to.term,
  { kind: 'gap', count, value: count * size },
  { kind: 'gap', count: count + 1, value: evenShare(from.value, to.value, count, size) },
]

// ── Refusals ─────────────────────────────────────────────────────────────────

// "Bottom rail's top edge", "the piece's bottom edge".
const edgeOf = (r: Located, key: AxisKey): string => `${r.board ? `${r.board.name}'s` : "the piece's"} ${EDGE_WORDS[key][r.at]}`

// A count or an index a hand-built document can still hold: the schema takes any whole index from
// 0, and only the evaluator knows it is past the count.
export function divideNotAPart(board: Board, rule: DivideRule): RuleError | null {
  const { index, count } = rule
  if (!Number.isInteger(count) || count < 1) {
    return {
      code: 'RULE_BAD_COUNT',
      boards: [board.id],
      msg:
        `${board.name} is one of ${count} parts spaced between two parts, but the number of parts is a whole ` +
        `number, at least 1. Set it to 1 or more, or remove ${board.name}.`,
    }
  }
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    return {
      code: 'RULE_BAD_COUNT',
      boards: [board.id],
      msg:
        `${board.name} is placed as part ${index + 1} of ${count}, but there are only ${count}. Set it to a part ` +
        `from 1 to ${count}, or remove ${board.name}.`,
    }
  }
  return null
}

// The same words for every part of the split (they share the room, the size and the count), so
// the evaluator tells them once and names them all in `boards`.
export function divideRefusal(
  board: Board,
  key: AxisKey,
  rule: DivideRule,
  from: Located,
  to: Located,
  size: number,
  problem: DivideProblem,
): RuleError {
  const anchors = boardsOf([from, to])
  const where = `between ${edgeOf(from, key)} and ${edgeOf(to, key)} (${fmtInches(to.value - from.value)})`
  const msg =
    problem.problem === 'too_short'
      ? `There isn't room for ${rule.count} × ${fmtInches(size)} ${where}: use fewer or narrower parts.`
      : `The openings can't be spaced as set ${where}: with ${rule.count} × ${fmtInches(size)} of dividers they ` +
        `need more than ${fmtInches(problem.need)}. Use a smaller step or smaller openings, or fewer parts.`
  return {
    code: 'RULE_DIVIDE_TOO_SHORT',
    boards: [board.id, ...anchors.map((b) => b.id).filter((id) => id !== board.id)],
    msg,
  }
}
