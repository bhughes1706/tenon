// Number scopes (build 2a, Task 2; cabinets design §7.2). A number belongs to a block (its `block`;
// null: the piece's own), and a name is unique within a block, so the face frame and a door can each
// have a stile width. Whatever reads a number by name reads it through a scope:
//   - a board's links: the block that names the board (a copy the rules made: its source's);
//   - a joint's links: a's block, else b's;
//   - a number's rule: the number's own block;
//   - a block's box expressions: the block's;
//   - an opening's rabbet: the block whose fill names the opening.
// A scope reads its own numbers first, then its partner's (a pair's second door `shares` the first
// door's), then its parent's and on up, then the piece's. A reader in no block (the scope null) that
// finds nothing of the piece's own reads the one number in the piece with that name, when exactly
// one has it: a stored door's hand-made boards read their door's numbers this way.

import type { Model } from '../model.js'
import type { Joint } from '../joint.js'
import type { Anchor, NamedNumber } from './schema.js'
import { blockById, blockOfBoard, blockOpenings } from './blocks/tree.js'
import { AXES, ROOM_EPS, listNames, type Axis } from './anchors.js'
import { evalExpr, type NumberExpr } from './numberRules.js'

// A block id; null is the piece.
export type Scope = string | null

// A number's key: its block and its name.
export const numberKey = (n: Pick<NamedNumber, 'block' | 'name'>): string => `${n.block ?? ''}:${n.name}`

const ownerOf = (n: Pick<NamedNumber, 'block'>): Scope => n.block ?? null
const numbersOf = (model: Model): NamedNumber[] => model.piece?.numbers ?? []

// ── Whose numbers a reader reads ─────────────────────────────────────────────

// Each board's scope, worked out once for a model that isn't changing: the block that names it, or
// for a copy the rules made, the block that names its source; null for a board no block names.
export function boardScopes(model: Model): (boardId: string) => Scope {
  const named = blockOfBoard(model)
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  return (id) => {
    const seen = new Set<string>()
    for (let at: string | undefined = id; at !== undefined && !seen.has(at); at = boards.get(at)?.generated?.from) {
      seen.add(at)
      const block = named.get(at)
      if (block !== undefined) return block
    }
    return null
  }
}

export const scopeOfBoard = (model: Model, boardId: string): Scope => boardScopes(model)(boardId)

export function scopeOfJoint(model: Model, j: Pick<Joint, 'a' | 'b'>): Scope {
  const of = boardScopes(model)
  return of(j.a) ?? of(j.b)
}

// The block whose fill names the opening; null for one no block names.
export const scopeOfOpening = (model: Model, openingId: string): Scope =>
  (model.blocks ?? []).find((b) => blockOpenings(b).includes(openingId))?.id ?? null

// The scopes a reader in `scope` reads, nearest first: [scope, the block it shares numbers with,
// its parent's chain…, null]. Each once; a block the piece doesn't have ends its chain there.
export function scopeChain(model: Model, scope: Scope): Scope[] {
  const chain: Scope[] = []
  const add = (s: string): void => {
    if (!chain.includes(s)) chain.push(s)
  }
  const seen = new Set<string>()
  for (let at: Scope = scope; at !== null && !seen.has(at); ) {
    seen.add(at)
    add(at)
    const block = blockById(model, at)
    if (block?.shares) add(block.shares)
    at = block?.parent ?? null
  }
  chain.push(null)
  return chain
}

// The number `name` a reader in `scope` reads: the first scope of its chain that owns one, else (for
// a reader in no block) the one number in the piece with that name, when exactly one has it.
export function findNumber(model: Model, scope: Scope, name: string): NamedNumber | undefined {
  const named = numbersNamed(model, name)
  if (named.length === 0) return undefined
  for (const s of scopeChain(model, scope)) {
    const n = named.find((x) => ownerOf(x) === s)
    if (n) return n
  }
  return scope === null && named.length === 1 ? named[0] : undefined
}

export const numbersOwnedBy = (model: Model, scope: Scope): NamedNumber[] => numbersOf(model).filter((n) => ownerOf(n) === scope)

// Every number in the piece with that name, whoever owns it.
export const numbersNamed = (model: Model, name: string): NamedNumber[] => numbersOf(model).filter((n) => n.name === name)

// ── The number an op names ───────────────────────────────────────────────────

// The number a set_number or remove_number names: the one `block` owns, when the op gives a block
// (null: the piece's own); else the one number with that name. `owner` is the block a number the
// op makes belongs to: the op's block, else the piece. `several` when the op gives no block and more
// than one number has the name: the op is refused (whichBlockWords).
export type OpNumber = { number: NamedNumber | undefined; owner: Scope } | { several: NamedNumber[] }

export function opNumber(model: Model, name: string, block: Scope | undefined): OpNumber {
  if (block !== undefined) return { number: numbersNamed(model, name).find((n) => ownerOf(n) === block), owner: block }
  const named = numbersNamed(model, name)
  if (named.length > 1) return { several: named }
  return { number: named[0], owner: named[0] ? ownerOf(named[0]) : null }
}

// ── Words ────────────────────────────────────────────────────────────────────

// A scope's name in a sentence: its block's, or "the piece".
export const scopeName = (model: Model, scope: Scope): string => (scope === null ? 'the piece' : (blockById(model, scope)?.name ?? scope))

// A number's label, with its block's name where a number of another block has the same label:
// "Stile width (Face frame)".
export function numberLabel(model: Model, n: Pick<NamedNumber, 'label' | 'block'>): string {
  const shared = numbersOf(model).some((x) => x.label === n.label && ownerOf(x) !== ownerOf(n))
  return shared ? `${n.label} (${scopeName(model, ownerOf(n))})` : n.label
}

// A number as a refusal names it: "Stile width (stile_w)", or "Stile width (Face frame, stile_w)"
// where a number of another block has the same label.
export function numberRef(model: Model, n: Pick<NamedNumber, 'label' | 'block' | 'name'>): string {
  const label = numberLabel(model, n)
  return label === n.label ? `${n.label} (${n.name})` : `${n.label} (${scopeName(model, ownerOf(n))}, ${n.name})`
}

// The refusal of a set_number or remove_number that gives no block, on a name several blocks have.
export const whichBlockWords = (model: Model, several: NamedNumber[], verb: 'change' | 'remove'): string =>
  `${several[0].label} is in ${listNames(several.map((n) => scopeName(model, ownerOf(n))))}: give the block (blk_…) of the one to ${verb}.`

// Why `who`, reading in `scope`, finds no number `name` though a block has one, for a refusal to
// finish; null when the piece has no number of that name at all.
export function outOfReach(model: Model, scope: Scope, name: string, who: string): string | null {
  const owners = [...new Set(numbersNamed(model, name).map(ownerOf))]
  if (owners.length === 0) return null
  const names = listNames(owners.map((s) => scopeName(model, s)))
  return scope === null
    ? `${who} is in no block, and ${names} each have a number named ${name}, so it can't tell which to read`
    : `${who} is in ${scopeName(model, scope)}, which can't read ${name}: only ${names} ${owners.length === 1 ? 'has' : 'have'} ` +
        `a number named ${name}`
}

// ── Sizes ────────────────────────────────────────────────────────────────────

const FRACTION: Record<Anchor['at'], number> = { min: 0, mid: 0.5, max: 1 }

// What a number rule's `{size: i}` reads in `scope`: the size of the scope's box on that axis, from
// the piece's size and numbers alone. The piece's own size for the piece, for a block whose box is
// the piece's and for a block the piece doesn't have; else sizeFromNumbers. `read` is told each
// number the box reads on the way.
export function scopeSize(model: Model, scope: Scope, axis: Axis, read?: (n: NamedNumber) => void): number {
  const block = scope === null ? undefined : blockById(model, scope)
  if (!block || block.box.kind === 'piece') return model.piece?.size[axis] ?? NaN
  return sizeFromNumbers(model, block.id, axis, read)
}

// A block's size on one axis from the piece's size and numbers alone, before any board is placed
// (rules/blockBoxes.ts boxSizeFromNumbers): an `at` box's size, or a span or a longest between two
// anchors on one box (the piece's, or a block's worked out the same way), its expressions read in
// the block's scope. NaN when it needs a board's place (an anchor on a board or an opening, or
// anchors on two different boxes), or can't be worked out. `read` is told each number it reads.
export function sizeFromNumbers(model: Model, blockId: string, axis: Axis, read?: (n: NamedNumber) => void): number {
  return sizeOf(model, blockId, axis, new Set(), read)
}

function sizeOf(model: Model, of: string, i: Axis, seen: Set<string>, onRead?: (n: NamedNumber) => void): number {
  if (of === 'piece') return model.piece?.size[i] ?? NaN
  const block = blockById(model, of)
  if (!block || seen.has(of)) return NaN
  if (block.box.kind === 'piece') return sizeOf(model, 'piece', i, seen, onRead)
  const within = new Set(seen).add(of)
  const read = (name: string): number => {
    const n = findNumber(model, of, name)
    if (n) onRead?.(n)
    return n?.value ?? NaN
  }
  const value = (e: NumberExpr): number => evalExpr(e, read, (k) => model.piece?.size[k] ?? NaN)
  const between = (a: Anchor, b: Anchor): number =>
    a.of === b.of && (a.of === 'piece' || a.of.startsWith('blk_'))
      ? (FRACTION[b.at] - FRACTION[a.at]) * sizeOf(model, a.of, i, within, onRead)
      : NaN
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
