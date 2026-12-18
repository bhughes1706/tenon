// Reading a cabinet for the connector (build 2a, Task 16; cabinets design §5.11). A cabinet is block
// records on the model beside its boards: a case, a face frame in it, and in the face frame's openings
// the blocks each fill holds (a door, a pair's two doors, a drawer's front and box, a fixed front).
// getCabinet turns them into what Claude reads: each block in words with its box, its own numbers and
// its choices; each opening of the face frame and section of the case interior with what it holds; each
// split, with its dividers. The ids it gives are the ones the cabinet tools (mcp/cabinetTools.ts) and the
// layout tools take. It reads what the engine works out and works nothing out itself: a size is a
// block's box or an opening's rectangle as the rules evaluate them, a note is the engine's (hingeNote).
//
// It also finds what a tool names (cabinetSection, caseOf), so the tools and the reading agree on
// which blocks a cabinet's are.
import {
  blockWords, cabinetWoodOf, evaluateRules, faceFrameJointOf, fillBlocks, hingeNote, isDoorBlock, isFaceFrame, numbersOwnedBy,
  resolveOpenings, sectionPlaces,
} from '@tenon/core'
import type { Block, CaseBlock, Fill, FrameBlock, Model, SectionPlace } from '@tenon/core'

// ── Finding a cabinet's blocks ───────────────────────────────────────────────

// A block whose sections are a cabinet's: a face frame (its openings) or a case (its interior).
export type CabinetBlock = FrameBlock | CaseBlock
const isCabinetBlock = (b: Block): b is CabinetBlock => (b.type === 'frame' && isFaceFrame(b)) || b.type === 'case'

// The cabinet blocks of the model, in its order.
export const cabinetBlocks = (model: Model): CabinetBlock[] => (model.blocks ?? []).filter(isCabinetBlock)

// The face frame or case that has section `id`, and the section's place in it; null when none has.
export function cabinetSection(model: Model, id: string): { block: CabinetBlock; place: SectionPlace } | null {
  for (const block of cabinetBlocks(model)) {
    const place = sectionPlaces(block).find((p) => p.section.id === id)
    if (place) return { block, place }
  }
  return null
}

// What a cabinet block's sections are part of, in words.
const partOf = (block: CabinetBlock): 'face frame' | 'case interior' => (block.type === 'case' ? 'case interior' : 'face frame')

// The case a set_case edit names: `caseId`'s, or the piece's one case. A refusal in words for a piece
// with none, one that isn't a case, or a piece with several and no `caseId` (naming them).
export function caseOf(model: Model, caseId?: string): CaseBlock | { refusal: string } {
  const cases = (model.blocks ?? []).filter((b): b is CaseBlock => b.type === 'case')
  if (caseId !== undefined) {
    return cases.find((c) => c.id === caseId) ?? { refusal: `This piece has no case with the id "${caseId}". get_cabinet lists its blocks.` }
  }
  if (cases.length === 0) return { refusal: 'This piece has no case: it is not a cabinet. Start one from the Cases shelf (list_library, create_model).' }
  if (cases.length > 1) {
    const named = cases.map((c) => `${blockWords(model, c.id)} (${c.id})`).join(', ')
    return { refusal: `This piece has ${cases.length} cases: ${named}. Say which with case_id.` }
  }
  return cases[0]
}

// ── The reading ──────────────────────────────────────────────────────────────

type Size3 = [number, number, number]
const round = (v: number): number => Math.round(v * 1e4) / 1e4
const sized = (min: number[], max: number[]): number[] | null => {
  const s = max.map((v, i) => v - min[i])
  return s.every(Number.isFinite) ? s.map(round) : null
}

export type CabinetNumber = { name: string; label: string; value: number; source: string | null }

export type CabinetBlockOut = {
  block_id: string
  words: string // as the cards and the cut list name it: "Case", "Face frame", "Door, lower"
  type: 'case' | 'face_frame' | 'door' | 'slab' | 'drawer_box'
  in: string | null // the block it sits in; null: the piece
  size_in: Size3 | null // its box, across, up and deep; null when the rules can't work it out
  numbers: CabinetNumber[] // its own (a pair's second door reads its partner's, and has none)
  choices?: Record<string, string>
}

export type CabinetOpeningOut = {
  section_id: string
  block_id: string // the face frame or the case
  part_of: 'face frame' | 'case interior'
  where: string // "upper section", "whole face frame"
  size_in: [number, number] | null // across and up; null when the rules can't work it out
  holds: Fill['kind']
  fit?: 'overlay' | 'inset'
  hinged?: 'left' | 'right'
  hinge?: string
  slide?: string
  attached?: 'applied' | 'integral'
  blocks?: string[] // the blocks it holds: a door; the left door, then the right; a drawer's front, then its box
  shelves?: number
  hinge_note?: string
}

export type CabinetSplitOut = {
  section_id: string
  block_id: string
  part_of: 'face frame' | 'case interior'
  where: string
  dir: 'rails' | 'mullions'
  spacing: unknown
  dividers: { divider_id: string; name: string | null }[]
  sections: string[] // low first: bottom to top for rails, left to right for mullions
}

// `wood`: the cabinet's wood, its face frame's left stile's species id (core's cabinetWoodOf); null with no face frame.
export type CabinetOut = { blocks: CabinetBlockOut[]; openings: CabinetOpeningOut[]; splits: CabinetSplitOut[]; wood: string | null }

const typeOf = (b: Block): CabinetBlockOut['type'] =>
  b.type === 'frame' ? (isDoorBlock(b) ? 'door' : 'face_frame') : b.type

// A block's choices: a case's top, back, base and joint; a face frame's joint (as its joints show it);
// a drawer box's front and back joints. None for a door.
function choicesOf(model: Model, b: Block): Record<string, string> | undefined {
  if (b.type === 'case') return { ...b.choices }
  if (b.type === 'drawer_box') return { ...b.choices }
  if (b.type === 'frame' && isFaceFrame(b)) return { joint: faceFrameJointOf(model, b) }
  return undefined
}

// What a fill holds, beyond its kind: its fit, its door's side, its hinge or slide by name, how a
// drawer's front is attached, the blocks it holds, its shelves.
function fillOut(fill: Fill): Omit<CabinetOpeningOut, 'section_id' | 'block_id' | 'part_of' | 'where' | 'size_in' | 'hinge_note'> {
  const held = fillBlocks(fill)
  const blocks = held.length > 0 ? { blocks: held } : {}
  switch (fill.kind) {
    case 'door':
      return { holds: 'door', fit: fill.fit, hinged: fill.hinged, hinge: fill.hinge.name, ...blocks }
    case 'pair':
      return { holds: 'pair', fit: fill.fit, hinge: fill.hinge.name, ...blocks }
    case 'drawer':
      return { holds: 'drawer', fit: fill.fit, attached: fill.attached, slide: fill.slide.name, ...blocks }
    case 'fixed':
      return { holds: 'fixed', fit: fill.fit, ...blocks }
    case 'shelves':
      return { holds: 'shelves', shelves: fill.boards.length }
    default:
      return { holds: fill.kind }
  }
}

// The cabinet in `model` (a stored, evaluated model): its blocks, every one of the piece's when it has a
// face frame or a case; the face frame's and the case's openings, each section that holds something;
// their splits; and its wood. Empty lists and no wood for a piece with no cabinet.
export function getCabinet(model: Model): CabinetOut {
  const cabinet = cabinetBlocks(model)
  if (cabinet.length === 0) return { blocks: [], openings: [], splits: [], wood: null }
  const { model: m, boxes } = evaluateRules(model)
  const rects = new Map(resolveOpenings(m, (id) => boxes[id]).openings.map((o) => [o.id, o]))
  const names = new Map(m.boards.map((b) => [b.id, b.name]))

  const blocks = (m.blocks ?? []).map((b): CabinetBlockOut => {
    const box = boxes[b.id]
    const choices = choicesOf(m, b)
    return {
      block_id: b.id,
      words: blockWords(m, b.id),
      type: typeOf(b),
      in: b.parent ?? null,
      size_in: box ? (sized(box.min, box.max) as Size3 | null) : null,
      numbers: numbersOwnedBy(m, b.id).map((n) => ({ name: n.name, label: n.label, value: round(n.value), source: n.source ?? null })),
      ...(choices ? { choices } : {}),
    }
  })

  const openings: CabinetOpeningOut[] = []
  const splits: CabinetSplitOut[] = []
  for (const block of cabinetBlocks(m)) {
    const of = partOf(block)
    for (const { section, words } of sectionPlaces(block)) {
      const where = words.length > 0 ? words.join(', ') : `whole ${of}`
      if (section.split) {
        const split = section.split
        splits.push({
          section_id: section.id,
          block_id: block.id,
          part_of: of,
          where,
          dir: split.dir,
          spacing: split.spacing,
          dividers: split.dividers.map((id) => ({ divider_id: id, name: names.get(id) ?? null })),
          sections: split.sections.map((s) => s.id),
        })
        continue
      }
      const fill = section.fill
      if (!fill) continue
      const rect = rects.get(fill.opening)
      const note = block.type === 'frame' ? hingeNote(m, block.id, section.id) : null
      openings.push({
        section_id: section.id,
        block_id: block.id,
        part_of: of,
        where,
        size_in: rect ? (sized(rect.min, rect.max) as [number, number] | null) : null,
        ...fillOut(fill),
        ...(note !== null ? { hinge_note: note } : {}),
      })
    }
  }
  return { blocks, openings, splits, wood: cabinetWoodOf(m) }
}
