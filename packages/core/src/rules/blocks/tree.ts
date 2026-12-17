// What a block holds (build 2a, Task 2; cabinets design §7.2): the boards its record names, and the
// block each board belongs to. A board no block names is the piece's own (a free board). The
// number scopes (rules/scope.ts) read a board's numbers through the block that names it.

import type { Model } from '../../model.js'
import type { Block, Section } from './schema.js'

// Every section of a tree, parents before the sections they hold.
const sectionsOf = (s: Section): Section[] => [s, ...(s.split?.sections ?? []).flatMap(sectionsOf)]

// Every section a block's record holds: a frame's tree; none for a slab.
export const blockSections = (block: Block): Section[] => (block.type === 'frame' ? sectionsOf(block.root) : [])

// Every board the record names: its parts, and in its sections the dividers, the fills and their
// stops. Not `renamed`, which only remembers the names Brian chose for some of them.
export function blockBoards(block: Block): string[] {
  const parts = Object.values(block.parts)
  const inSections = blockSections(block).flatMap((s) => [
    ...(s.split?.dividers ?? []),
    ...(s.fill ? [s.fill.board, ...(s.fill.kind === 'glass' ? s.fill.stops : [])] : []),
  ])
  return [...parts, ...inSections]
}

// The openings the record names: each fill's.
export const blockOpenings = (block: Block): string[] => blockSections(block).flatMap((s) => (s.fill ? [s.fill.opening] : []))

// Board id → the block that names it (the first, should two name it).
export function blockOfBoard(model: Model): Map<string, string> {
  const out = new Map<string, string>()
  for (const block of model.blocks ?? []) {
    for (const id of blockBoards(block)) if (!out.has(id)) out.set(id, block.id)
  }
  return out
}

export const blockById = (model: Model, id: string): Block | undefined => (model.blocks ?? []).find((b) => b.id === id)
