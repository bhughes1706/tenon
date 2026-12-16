// Where an anchor lands, and the words errors use to say where (designer part A). Shared by
// the evaluator (rules/evaluate.ts), repeats (rules/repeat.ts) and openings
// (rules/openings.ts), so a bound reads the same wherever it comes from.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import { isAxisAligned, alignedExtent, localAxisAlong } from '../geometry/aabb.js'
import { fmtInches } from '../cutlist/format.js'
import type { Anchor } from './schema.js'
import type { ExplainTerm } from './evaluate.js'

export type Axis = 0 | 1 | 2
export type AxisKey = 'x' | 'y' | 'z'
export const AXES: readonly AxisKey[] = ['x', 'y', 'z']
export const DIM_KEYS = ['l', 'w', 't'] as const

export const ROOM_EPS = 1e-9 // in — a span or a gap this short or shorter has no room

// An anchor resolved on one world axis: its coordinate, the explain term that shows it, and
// the board it is on (null for the piece's outside box).
export type Located = { value: number; at: Anchor['at']; term: ExplainTerm; board: Board | null }

// Why an anchor didn't resolve.
export type AnchorMiss = { miss: 'no_piece' } | { miss: 'unknown'; id: string } | { miss: 'off_square'; other: Board }

export const isMiss = (r: Located | AnchorMiss): r is AnchorMiss => 'miss' in r

// The world coordinate an anchor names on axis `i`: the piece's outside box, a block's box (the
// piece's, in build 1: a block's `box.kind` is always 'piece'), or an axis-aligned board's
// extent, read from its dims (geometry/aabb.ts alignedExtent) so sums are exact.
export function locateAnchor(
  model: Model,
  find: (id: string) => Board | undefined,
  anchor: Anchor,
  i: Axis,
): Located | AnchorMiss {
  if (anchor.of === 'piece' || model.blocks?.some((b) => b.id === anchor.of)) {
    const piece = model.piece
    if (!piece) return { miss: 'no_piece' }
    const s = piece.size[i]
    const value = anchor.at === 'min' ? 0 : anchor.at === 'max' ? s : s / 2
    return { value, at: anchor.at, term: { kind: 'piece', axis: AXES[i], at: anchor.at, value }, board: null }
  }
  const other = find(anchor.of)
  if (!other) return { miss: 'unknown', id: anchor.of }
  if (!isAxisAligned(other)) return { miss: 'off_square', other }
  const { min, max } = alignedExtent(other, i)
  const value = anchor.at === 'min' ? min : anchor.at === 'max' ? max : (min + max) / 2
  return { value, at: anchor.at, term: { kind: 'anchor', board: other.id, at: anchor.at, value }, board: other }
}

// ── Words ────────────────────────────────────────────────────────────────────

export const EDGE_WORDS: Record<AxisKey, Record<Anchor['at'], string>> = {
  x: { min: 'left edge', max: 'right edge', mid: 'middle' },
  y: { min: 'bottom edge', max: 'top edge', mid: 'middle' },
  z: { min: 'back face', max: 'front face', mid: 'middle' },
}

// What makes the piece smaller and larger along a world axis.
export const SIZE_WORDS: Record<AxisKey, [string, string]> = {
  x: ['narrower', 'wider'],
  y: ['shorter', 'taller'],
  z: ['thinner', 'deeper'],
}

// What makes a board smaller along one of its own dims.
export const DIM_SMALLER: Record<(typeof DIM_KEYS)[number], string> = { l: 'shorter', w: 'narrower', t: 'thinner' }

export const listNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

// What makes each part smaller along world axis `i`, in its own words: a rail's height in a door
// is its width ("Bottom rail and Top rail narrower"), a stile's is its length ("Bottom rail
// narrower and Left stile shorter"). The parts must be square to the axes (anchors are).
export function shrinkParts(parts: Board[], i: Axis): string {
  const byWord = new Map<string, string[]>()
  for (const b of parts) {
    const word = DIM_SMALLER[DIM_KEYS[localAxisAlong(b, i)]]
    byWord.set(word, [...(byWord.get(word) ?? []), b.name])
  }
  return listNames([...byWord].map(([word, names]) => `${listNames(names)} ${word}`))
}

// "Left stile's right edge (5″)", "the piece's top edge (80″)".
export const describeBound = (r: Located, key: AxisKey): string =>
  `${r.board ? `${r.board.name}'s` : "the piece's"} ${EDGE_WORDS[key][r.at]} (${fmtInches(r.value)})`

// The distinct boards behind some bounds, in order.
export const boardsOf = (bounds: Located[]): Board[] => [
  ...new Map(bounds.map((r) => r.board).filter((b): b is Board => b !== null).map((b) => [b.id, b])).values(),
]
