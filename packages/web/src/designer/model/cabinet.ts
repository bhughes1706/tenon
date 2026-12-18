// Reads a model as a cabinet (build 2a, Task 17; cabinets design §5, plan D1 and D7): its blocks (the
// case, the face frame in it, and the doors, drawer fronts and drawer boxes in the face frame's
// openings), the openings of the face frame and of the case's interior, and the block each board is
// in. A piece is a cabinet when it has a case block. Every box and rectangle is the engine's: a
// block's box is evaluateRules' (core's blockBoxes), an opening's rectangle resolveOpenings'; the
// screen works none of them out.
//
// It also reads what a pick points at: the door a pick is in (the screen's door card reads one door
// at a time: door.ts readDoor), and where a pick goes when the cabinet changes under it.
//
// Every model is read as the screen gets it, unparsed: a block's `use`, `parent` and `shares` and a
// placement's `placed_by` are read with their defaults (core's isFaceFrame and isDoorBlock, `?? null`).
// Pure: no React.

import { blockById, blockWords, boardScopes, isFaceFrame, resolveOpenings, sectionPlaces } from '@tenon/core'
import type { Block, Box3, CaseBlock, Fill, FrameBlock, Model } from '@tenon/core'
import type { Pick } from '../screenStore.js'
import { blockBoxesOf, readDoor, readFaceFrame } from './door.js'
import type { Door } from './door.js'

export type CabinetBlock = {
  id: string
  type: Block['type']
  use: 'door' | 'face_frame' | null // a frame's: a door, or a cabinet's face frame; null for any other block
  words: string // as the cards and the cut list name it: "Case", "Face frame", "Door, lower" (core's blockWords)
  parent: string | null // the block it sits in; null: the piece
  box: Box3 | null // its box, as the engine works it out; null when the engine can't
}

export type CabinetOpening = {
  block: string // the face frame or the case
  section: string // the section the opening is
  opening: string // the opening its fill names (opn_…)
  words: string // where it is: "lower section", "upper section", "whole face frame", "whole case interior"
  rect: { min: [number, number]; max: [number, number] } // the engine's rectangle, x then y
  fill: Fill // what it holds
}

export type Cabinet = {
  caseId: string
  faceFrameId: string // the face frame in the case; '' for a case with none
  blocks: CabinetBlock[] // every block of the piece, in the model's order
  openings: CabinetOpening[] // each section of a face frame or a case that holds something, in the model's order of their blocks
  blockOfPart: Map<string, string> // board id → the block it is in (a copy the rules made: its source's); a board in no block is not here
}

const isCase = (b: Block): b is CaseBlock => b.type === 'case'
const isCabinetBlock = (b: Block): b is FrameBlock | CaseBlock => isFaceFrame(b) || isCase(b)

// Whether a piece is a cabinet: it has a case block.
export const isCabinet = (model: Model): boolean => (model.blocks ?? []).some(isCase)

const useOf = (b: Block): CabinetBlock['use'] => (b.type !== 'frame' ? null : isFaceFrame(b) ? 'face_frame' : 'door')

// The section's place in words, as the connector's get_cabinet says it: the place words from the root
// down (core's sectionPlaces), or the whole face frame or case interior for its root.
const whereIs = (block: FrameBlock | CaseBlock, words: string[]): string =>
  words.length > 0 ? words.join(', ') : `whole ${block.type === 'case' ? 'case interior' : 'face frame'}`

// The cabinet in an evaluated model; null when the piece has no case block (a door on its own, a piece
// of plain boards). An opening the engine couldn't resolve is left out: the screen shows no size it
// wasn't given.
export function readCabinet(model: Model): Cabinet | null {
  const blocks = model.blocks ?? []
  const caseBlock = blocks.find(isCase)
  if (!caseBlock) return null
  const faceFrame = blocks.find((b) => isFaceFrame(b) && (b.parent ?? null) === caseBlock.id) ?? blocks.find(isFaceFrame)
  const boxes = blockBoxesOf(model)

  const scopeOf = boardScopes(model)
  const blockOfPart = new Map<string, string>()
  for (const b of model.boards) {
    const block = scopeOf(b.id)
    if (block !== null) blockOfPart.set(b.id, block)
  }

  const rects = new Map<string, { min: [number, number]; max: [number, number] }>()
  for (const o of resolveOpenings(model, (id) => boxes.get(id)).openings) {
    if (!rects.has(o.id)) rects.set(o.id, { min: [...o.min], max: [...o.max] })
  }
  const openings = blocks.filter(isCabinetBlock).flatMap((block) =>
    sectionPlaces(block).flatMap(({ section, words }): CabinetOpening[] => {
      const fill = section.fill
      const rect = fill && rects.get(fill.opening)
      if (!fill || !rect) return []
      return [{ block: block.id, section: section.id, opening: fill.opening, words: whereIs(block, words), rect, fill }]
    }),
  )

  return {
    caseId: caseBlock.id,
    faceFrameId: faceFrame?.id ?? '',
    blocks: blocks.map((b) => ({
      id: b.id,
      type: b.type,
      use: useOf(b),
      words: blockWords(model, b.id),
      parent: b.parent ?? null,
      box: boxes.get(b.id) ?? null,
    })),
    openings,
    blockOfPart,
  }
}

// The door a board is a part of: the door block it is in (a copy the rules made: its source's), read
// as a door (door.ts readDoor); for a board in no block, the piece's own door, whose parts it is one
// of. Null for a board the model lacks, or one in a block that is not a door (a face frame, a case,
// a drawer box).
export function doorOfPart(model: Model, partId: string): Door | null {
  if (!model.boards.some((b) => b.id === partId)) return null
  const block = boardScopes(model)(partId)
  return block === null ? readDoor(model) : readDoor(model, block)
}

// The block a pick in a cabinet is in (build 2a, Task 18), whose numbers the numbers column shows and
// whose card steps up from it: a part's block, the block picked, an opening's block (the face frame or
// the case), the block of the part a piece of hardware is on; with nothing picked (or a part in no
// block, or a block the model lacks), the case.
export function blockOfPick(model: Model, cabinet: Cabinet, pick: Pick): string {
  if (!pick) return cabinet.caseId
  if ('part' in pick) return cabinet.blockOfPart.get(pick.part) ?? cabinet.caseId
  if ('hw' in pick) {
    const on = (model.hardware ?? []).find((h) => h.id === pick.hw)?.on
    return (on !== undefined ? cabinet.blockOfPart.get(on) : undefined) ?? cabinet.caseId
  }
  if ('block' in pick) return blockById(model, pick.block) ? pick.block : cabinet.caseId
  return pick.opening.block
}

// A block of a cabinet read as a door, for the cards and the numbers column build 1 made for doors: a
// door block (a frame door or a slab: a door, a pair's door, a drawer front, a fixed front), or the
// face frame, whose stiles, rails and dividers are a frame's (door.ts readFaceFrame). Null for the
// case and a drawer box.
export const cabinetDoor = (model: Model, blockId: string): Door | null => readDoor(model, blockId) ?? readFaceFrame(model, blockId)

// ── When the model changes under a pick ─────────────────────────────────────

// Whether what a pick names is still in the model: the part, the piece of hardware, the block, or the
// opening (its section, still holding something, in its block).
function stillIn(model: Model, pick: NonNullable<Pick>): boolean {
  if ('part' in pick) return model.boards.some((b) => b.id === pick.part)
  if ('hw' in pick) return (model.hardware ?? []).some((h) => h.id === pick.hw)
  if ('block' in pick) return blockById(model, pick.block) !== undefined
  const block = blockById(model, pick.opening.block)
  return !!block && isCabinetBlock(block) && sectionPlaces(block).some((p) => p.section.id === pick.opening.section && !!p.section.fill)
}

// What a pick points at once the model changes under it (an edit, another window, the connector; an
// undo or a redo leaves nothing picked: useCommit), from the evaluated models before (`was`) and after
// (`now`):
//   - the pick itself, while what it names is still there;
//   - on a cabinet, the nearest block still there: a part's block, an opening's block, a block, then
//     each block it sat in, up `was`'s parents (a drawer replaced by a door: its front and box fall
//     back to the face frame);
//   - else nothing: the whole piece. A piece that is not a cabinet (a door on its own) keeps build 1's
//     way: a part, or a piece of hardware, that is gone leaves nothing picked. So does a piece of
//     hardware on a cabinet.
export function pickAfter(pick: Pick, was: Model | null, now: Model | null): Pick {
  if (!pick || !now) return null
  if (stillIn(now, pick)) return pick
  if (!was || !isCabinet(now) || 'hw' in pick) return null
  const from = 'part' in pick ? boardScopes(was)(pick.part) : 'block' in pick ? pick.block : pick.opening.block
  const seen = new Set<string>()
  for (let at = from; at !== null && !seen.has(at); at = blockById(was, at)?.parent ?? null) {
    seen.add(at)
    if (blockById(now, at)) return { block: at }
  }
  return null
}
