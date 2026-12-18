// The cabinet's wood (build 2a, Task 18b; plan D3, cabinets design "Materials"). A cabinet is one wood,
// its face frame's left stile's (openingFill.ts woodOf, the one reading of it), and these parts take it:
//   - every board of the face frame: its stiles, rails and mullions;
//   - every door and front its openings hold, a door, a pair's two, a drawer's front and a fixed front
//     (tree.ts heldBlocks, the blocks a door is: isDoorBlock), but glass, which is not wood;
//   - the slide supports behind its mullions (the case's `supports`) and the slide spacers and wooden
//     runners a drawer rides on (a drawer box's `spacers` and `runners`): solid, in the cabinet's wood
//     (plan D4's notes).
// The rest keep their own stock: the case's sheet goods (its sides, top or stretchers, bottom, back,
// nailer, base, and its shelves and partitions) and every drawer box's own boards (its front, sides,
// back and bottom: How I build's drawer stock). A mirror and a copy the rules made follow their
// sources, as build 1's Wood select leaves them (the web's speciesOps).
//
// A locked board refuses every change but unlocking it (validators.ts), so setCabinetWood leaves a
// locked part out and changes the rest; lockedWoodNote says which parts kept their wood that way.
// A door placed after the wood changed takes the new wood too: placeDoorOps and the slab fronts read
// woodOf when they make one (openingFill.ts).

import type { Board } from '../../board.js'
import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import type { IdMaker } from './frame.js'
import { withNames } from './names.js'
import { woodOf } from './openingFill.js'
import type { FrameBlock } from './schema.js'
import { blockBoards, blockById, blockSections, blockWords, heldBlocks, isDoorBlock, isFaceFrame } from './tree.js'

// The piece's face frame: the cabinet's (a piece is one cabinet).
const faceFrameOf = (model: Model): FrameBlock | undefined => (model.blocks ?? []).find((b): b is FrameBlock => isFaceFrame(b))

// The cabinet's wood (D3): the species of its face frame's left stile. Null for a piece with no face
// frame (a door on its own, a piece of plain boards), or one whose left stile is gone.
export function cabinetWoodOf(model: Model): string | null {
  const ff = faceFrameOf(model)
  return (ff && woodOf(model, ff)) ?? null
}

// The parts that take the cabinet's wood (see above), each once, with the block each is in, the face
// frame's first, then its openings' fronts in the order of its sections, then the supports, spacers
// and runners. None for a piece with no face frame. Every list is read with its default, as the screen
// reads a stored document unparsed.
function woodParts(model: Model): { board: Board; block: string }[] {
  const ff = faceFrameOf(model)
  if (!ff) return []
  const all = model.blocks ?? []
  const fronts = blockSections(ff)
    .flatMap((s) => (s.fill ? heldBlocks(s.fill) : []))
    .flatMap((id) => {
      const block = blockById(model, id)
      return block && isDoorBlock(block) ? [block] : []
    })
  const named: [string, string][] = [
    ...[ff, ...fronts].flatMap((b) => blockBoards(b).map((id): [string, string] => [id, b.id])),
    ...all.flatMap((b) => (b.type === 'case' ? (b.parts.supports ?? []).map((s): [string, string] => [s.board, b.id]) : [])),
    ...all.flatMap((b) =>
      b.type === 'drawer_box' ? [...(b.parts.spacers ?? []), ...(b.parts.runners ?? [])].map((id): [string, string] => [id, b.id]) : [],
    ),
  ]
  const blockOf = new Map<string, string>()
  for (const [id, block] of named) if (!blockOf.has(id)) blockOf.set(id, block)
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  return [...blockOf].flatMap(([id, block]) => {
    const board = boards.get(id)
    return board && !board.generated && board.place?.kind !== 'mirror' && board.kind !== 'glass' ? [{ board, block }] : []
  })
}

// The cabinet → `species`, one batch: every part that takes the cabinet's wood (woodParts) and isn't
// that wood already, but a locked one, which the engine won't change. [] when there is nothing to
// change: every such part is that wood or locked, or the piece has no face frame.
export function setCabinetWood(model: Model, species: string, ids: IdMaker): Op[] {
  const ops = woodParts(model)
    .filter(({ board }) => !board.locked && board.species !== species)
    .map(({ board }): Op => ({ op: 'update_board', id: board.id, patch: { species } }))
  return ops.length === 0 ? [] : withNames(model, ops, ids)
}

// The parts that keep their own wood because they are locked, in words for under the cabinet's Wood
// and in the connector's answer: each locked part that takes the cabinet's wood and isn't the wood
// the others have, by its name and its block's ("Top rail · Face frame"); or, when every one of them
// is locked, that they all are. Null when there is none: the cabinet is all one wood, or nothing that
// takes it is locked.
export const ALL_LOCKED = 'The face frame, the doors and the fronts are all locked, so they keep their own wood.'
export function lockedWoodNote(model: Model): string | null {
  const parts = woodParts(model)
  const free = new Set(parts.filter(({ board }) => !board.locked).map(({ board }) => board.species))
  if (parts.length > 0 && free.size === 0) return ALL_LOCKED
  const kept = parts.filter(({ board }) => board.locked && [...free].some((s) => s !== board.species))
  if (kept.length === 0) return null
  const named = kept.map(({ board, block }) => `${board.name} · ${blockWords(model, block)}`)
  return kept.length === 1
    ? `Locked, so it keeps its own wood: ${named[0]}.`
    : `Locked, so they keep their own wood: ${named.join('; ')}.`
}
