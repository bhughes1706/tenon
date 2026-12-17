// Where an anchor lands, and the words errors use to say where (designer part A). Shared by
// the evaluator (rules/evaluate.ts), repeats (rules/repeat.ts), openings (rules/openings.ts) and
// block boxes (rules/boxRules.ts), so a bound reads the same wherever it comes from.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import { isAxisAligned, alignedExtent, localAxisAlong } from '../geometry/aabb.js'
import { fmtInches } from '../cutlist/format.js'
import type { Anchor } from './schema.js'
import type { ExplainTerm } from './evaluate.js'
import type { Box3 } from './boxRules.js'

export type Axis = 0 | 1 | 2
export type AxisKey = 'x' | 'y' | 'z'
export const AXES: readonly AxisKey[] = ['x', 'y', 'z']
export const DIM_KEYS = ['l', 'w', 't'] as const

// An opening's two world axes, in its plane's letter order (for `xz`, x then z).
export const PLANE_AXES: Record<'xy' | 'xz' | 'yz', [Axis, Axis]> = { xy: [0, 1], xz: [0, 2], yz: [1, 2] }

export const ROOM_EPS = 1e-9 // in — a span or a gap this short or shorter has no room

// An anchor resolved on one world axis: its coordinate, the explain term that shows it, and
// the board it is on (null for a box or an opening). `owner` is how words name a block or an
// opening it is on ("Case's"); left out, it is the piece's outside box.
export type Located = { value: number; at: Anchor['at']; term: ExplainTerm; board: Board | null; owner?: string }

// Why an anchor didn't resolve. `off_plane`: an opening has no extent across its plane.
export type AnchorMiss =
  | { miss: 'no_piece' }
  | { miss: 'unknown'; id: string }
  | { miss: 'off_square'; other: Board }
  | { miss: 'off_plane'; opening: string }

export const isMiss = (r: Located | AnchorMiss): r is AnchorMiss => 'miss' in r

// The boxes of the blocks worked out so far, by block id: the evaluator's as it works, or
// rules/blockBoxes.ts boxesOf (the evaluator's, of an evaluated model) outside it.
export type BoxOf = (blockId: string) => Box3 | undefined

// The world coordinate an anchor names on axis `i`:
//   piece   — the piece's outside box;
//   block   — its own box, from `boxOf`; a block whose box is the piece reads the piece's outside box,
//             exactly as before blocks had boxes of their own. A box `boxOf` doesn't have (the block
//             failed, or is still being worked out) misses as unknown: the evaluator never asks for
//             one, as what depends on a block waits for it;
//   opening — a rect opening's rectangle on its plane, from the anchors that bound it; across its
//             plane it misses (off_plane). The gaps of a repeat are not an anchor, nor is an opening
//             bounded, round about, by itself: they miss as unknown;
//   board   — an axis-aligned board's extent, read from its dims (geometry/aabb.ts alignedExtent) so
//             sums are exact.
export function locateAnchor(
  model: Model,
  find: (id: string) => Board | undefined,
  anchor: Anchor,
  i: Axis,
  boxOf?: BoxOf,
): Located | AnchorMiss {
  return locate(model, find, anchor, i, boxOf, new Set())
}

function locate(
  model: Model,
  find: (id: string) => Board | undefined,
  anchor: Anchor,
  i: Axis,
  boxOf: BoxOf | undefined,
  inside: Set<string>, // the openings whose bounds are being read
): Located | AnchorMiss {
  const { of, at } = anchor
  const pick = (min: number, max: number): number => (at === 'min' ? min : at === 'max' ? max : (min + max) / 2)
  const block = of.startsWith('blk_') ? (model.blocks ?? []).find((b) => b.id === of) : undefined
  if (block?.box.kind === 'axes') {
    const box = boxOf?.(of)
    if (!box) return { miss: 'unknown', id: of }
    const value = pick(box.min[i], box.max[i])
    return { value, at, term: { kind: 'block', block: of, axis: AXES[i], at, value }, board: null, owner: `${block.name}'s` }
  }
  if (of === 'piece' || block) {
    const piece = model.piece
    if (!piece) return { miss: 'no_piece' }
    const value = pick(0, piece.size[i])
    return { value, at, term: { kind: 'piece', axis: AXES[i], at, value }, board: null }
  }
  if (of.startsWith('opn_')) {
    const o = model.openings.find((x) => x.id === of)
    if (o?.kind !== 'rect' || inside.has(of)) return { miss: 'unknown', id: of }
    const k = PLANE_AXES[o.plane].indexOf(i)
    if (k === -1) return { miss: 'off_plane', opening: of }
    const within = new Set(inside).add(of)
    const lo = locate(model, find, o.lo[k], i, boxOf, within)
    if (isMiss(lo)) return lo
    const hi = locate(model, find, o.hi[k], i, boxOf, within)
    if (isMiss(hi)) return hi
    const value = pick(lo.value, hi.value)
    return { value, at, term: { kind: 'opening', opening: of, axis: AXES[i], at, value }, board: null, owner: `the opening “${o.name}”'s` }
  }
  const other = find(of)
  if (!other) return { miss: 'unknown', id: of }
  if (!isAxisAligned(other)) return { miss: 'off_square', other }
  const { min, max } = alignedExtent(other, i)
  const value = pick(min, max)
  return { value, at, term: { kind: 'anchor', board: other.id, at, value }, board: other }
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

// "Left stile's right edge (5″)", "the piece's top edge (80″)", "Case's left edge (1/4″)".
export const describeBound = (r: Located, key: AxisKey): string =>
  `${r.board ? `${r.board.name}'s` : (r.owner ?? "the piece's")} ${EDGE_WORDS[key][r.at]} (${fmtInches(r.value)})`

// The refusal of a part or a block set against an opening across its plane (AnchorMiss off_plane).
export const OFF_PLANE_WORDS = ['width', 'height', 'depth'] as const
export function offPlaneWords(model: Model, what: string, i: Axis, opening: string): string {
  const name = model.openings.find((o) => o.id === opening)?.name ?? opening
  return `${what}'s ${OFF_PLANE_WORDS[i]} is set against ${name}, but an opening has no depth: set it against a part or a block.`
}

// The distinct boards behind some bounds, in order.
export const boardsOf = (bounds: Located[]): Board[] => [
  ...new Map(bounds.map((r) => r.board).filter((b): b is Board => b !== null).map((b) => [b.id, b])).values(),
]
