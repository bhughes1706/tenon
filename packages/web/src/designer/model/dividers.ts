// What the divider card (build 1, door layouts, Task 16) needs to read off the layout: where a
// divider's centre is now, why a split's count has no − and +, and which splits taking a divider
// away would take with it, in words. Pure: no React. The engine owns every edit, every number and
// every refusal; these only read the evaluated door and the block record, and say them.

import { findSection, randomIds, removeSplit, sectionWords, setSplitCount, worldAABB } from '@tenon/core'
import type { Block, FrameBlock, Model, Section, ShopDefaults, Split } from '@tenon/core'

// Why a split's count can't be stepped: its dividers are each at a set position ('set', one divider:
// space it evenly again to give it a count), or their places follow the sizes of the openings
// ('openings': a count change would have to change those sizes too). Null when − and + work.
export type CountHeld = 'set' | 'openings'

// The line that says why, for 'openings'.
export const OPENINGS_NOTE = 'Spacing set by opening sizes'

// The numbers a split owns (core's SPLIT_OWNED, names.ts): its dividers' width, their tenon length
// and the position of a divider set at one. They live on the divider's card; the numbers column
// keeps the door-wide ones.
export const SPLIT_OWNED = /^(div_w|div_tenon|pos)_\d+$/

// Which of the two holds this split's count, or null when − and + step it freely.
export function countHeld(split: Split): CountHeld | null {
  const kind = split.spacing.kind
  return kind === 'set' || kind === 'openings' ? kind : null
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
// can't disagree. Empty when nothing is lost, or the edit gives nothing.
export function splitsLost(model: Model, block: FrameBlock, section: Section, count: number, shop: ShopDefaults): Section[] {
  const split = section.split
  if (!split || !split.sections.some((s) => s.split)) return []
  const ops = count <= 0 ? removeSplit(model, block.id, section.id, shop, randomIds) : setSplitCount(model, block.id, section.id, count, shop, randomIds)
  const after = [...ops].reverse().find((o) => o.op === 'set_block')
  const next: Block | undefined = after?.op === 'set_block' ? after.block : undefined
  if (next?.type !== 'frame') return []
  return split.sections.filter((s) => s.split && !findSection(next, s.id))
}

// Where a section is, as a panel: "the top section panel", or "that panel" when it has no words of
// its own (a split nested in its row says its parent's, which is nothing under the root).
const panelWords = (block: FrameBlock, sectionId: string): string => {
  const words = sectionWords(block, sectionId)
  return words ? `the ${words} panel` : 'that panel'
}

// The splits in `lost` in words, to follow "also removes" or "and": "the split in the top section
// panel", "the splits inside" when there are several; null when there are none.
export function splitsInside(block: FrameBlock, lost: Section[]): string | null {
  if (lost.length === 0) return null
  return lost.length === 1 ? `the split in ${panelWords(block, lost[0].id)}` : 'the splits inside'
}
