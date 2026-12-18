// What the divider card (build 1, door layouts, Task 16) needs to read off the layout: where a
// divider's centre is now, why a split's count has no − and +, and which splits taking a divider
// away would take with it, in words. Pure: no React. The engine owns every edit, every number and
// every refusal; these only read the evaluated door and the block record, and say them.

import { nestsIn, randomIds, removeSplit, rowOf, sectionPlaces, setSplitCount, worldAABB } from '@tenon/core'
import type { Block, CaseBlock, FrameBlock, Model, Section, ShopDefaults, Split } from '@tenon/core'

// Why a split's count can't be stepped: its dividers are each at a set position ('set', one divider:
// space it evenly again to give it a count), or their places follow the sizes of the openings
// ('openings': a count change would have to change those sizes too). Null when − and + work.
export type CountHeld = 'set' | 'openings'

// The line that says why, for 'openings'.
export const OPENINGS_NOTE = 'Spacing set by opening sizes'

// Which of the two holds this split's count, or null when − and + step it freely.
export function countHeld(split: Split): CountHeld | null {
  const kind = split.spacing.kind
  return kind === 'set' || kind === 'openings' ? kind : null
}

// The first divider at a set position in `split`'s row: its own, or one of a split nested in it the
// same way (core's nestsIn), low first. Null when none: spacing it evenly again is what gives the
// row a count to step.
export function setDividerIn(split: Split): string | null {
  if (split.spacing.kind === 'set') return split.dividers[0]
  for (const s of split.sections) {
    const found = s.split && nestsIn(s, split) ? setDividerIn(s.split) : null
    if (found) return found
  }
  return null
}

// Why the middle rails' count in the numbers column can't be stepped or typed: the root row (the
// rails across the door, through the splits nested in it) steps only when it is one plain even
// split. A set position anywhere in it ('set': space it evenly again), rails spaced by the opening
// sizes ('openings'), or a row made of more than one split any other way ('row': graduated, or even
// splits joined differently, each on its own card). Null when − and + and typing work.
export type RowHeld = CountHeld | 'row'

// The line that says why, for 'row'.
export const ROW_NOTE = 'Spaced in separate groups. Change each one on its card.'

export function rowHeld(root: Section): RowHeld | null {
  const split = root.split
  if (!split) return null
  if (split.spacing.kind === 'openings') return 'openings'
  if (setDividerIn(split)) return 'set'
  return split.spacing.kind === 'even' && rowOf(root).length - 1 === split.dividers.length ? null : 'row'
}

// Where divider `id`'s centre is, in inches from the door's bottom edge (a rail) or left edge (a
// mullion), as the engine places it now: setting its position there moves nothing. Null when the
// model has no such board.
export function dividerCentre(model: Model, id: string, dir: Split['dir']): number | null {
  const board = model.boards.find((b) => b.id === id)
  if (!board) return null
  const { min, max } = worldAABB(board)
  const axis = dir === 'rails' ? 1 : 0
  return (min[axis] + max[axis]) / 2
}

// The sections of `section`'s split that become one panel again when its dividers come down to
// `count` (0 takes the split away) and that are themselves split: what the engine's own edit would
// remove with them. Asked of the engine rather than worked out here, so the words and the edit
// can't disagree. Empty when nothing is lost, or the edit gives nothing. `block`: a door, or a
// cabinet's face frame or case (build 2a).
export function splitsLost(model: Model, block: FrameBlock | CaseBlock, section: Section, count: number, shop: ShopDefaults): Section[] {
  const split = section.split
  if (!split || !split.sections.some((s) => s.split)) return []
  const ops = count <= 0 ? removeSplit(model, block.id, section.id, shop, randomIds) : setSplitCount(model, block.id, section.id, count, shop, randomIds)
  const after = [...ops].reverse().find((o) => o.op === 'set_block')
  const next: Block | undefined = after?.op === 'set_block' ? after.block : undefined
  if (next?.type !== 'frame' && next?.type !== 'case') return []
  const kept = new Set(sectionPlaces(next).map((p) => p.section.id))
  return split.sections.filter((s) => s.split && !kept.has(s.id))
}

// Where a section is, as a panel: "the top panel" one level in, "the top section's middle panel" two
// (each section outside the last is "the top section's"), "the panel in row 2 from the top" when
// its place is a row or column; "that panel" when it has no words of its own (a split nested in its
// row says its parent's, which is nothing under the root). On a cabinet a face frame's section is an
// "opening" and a case's a "space" (`noun`).
const panelWords = (block: FrameBlock | CaseBlock, sectionId: string, noun: string): string => {
  const words = [...(sectionPlaces(block).find((p) => p.section.id === sectionId)?.words ?? [])]
  if (words.length === 0) return `that ${noun}`
  const last = words.pop()!
  const place = /^(.+) section$/.exec(last)
  return ['the', ...words.map((w) => `${w}'s`), place ? `${place[1]} ${noun}` : `${noun} in ${last}`].join(' ')
}

// The splits in `lost` in words, to follow "also removes" or "and": "the split in the top panel",
// "the splits inside" when there are several; null when there are none.
export function splitsInside(block: FrameBlock | CaseBlock, lost: Section[], noun = 'panel'): string | null {
  if (lost.length === 0) return null
  return lost.length === 1 ? `the split in ${panelWords(block, lost[0].id, noun)}` : 'the splits inside'
}
