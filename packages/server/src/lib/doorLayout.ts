// Reading a door's layout for the connector (build 1, door layouts, Task 13). A door is a block
// record on the model (a Frame: stiles, a top and a bottom rail, and a tree of sections, each split
// or filled) beside its ordinary boards. getDoorLayout turns that into the tree Claude reads, with
// the ids the layout tools take; the finders say which block a section, a divider or a board
// belongs to. It reads what the engine evaluated and works nothing out: every size it gives is a
// board's or a named number's as stored.
import { blockBoards, findNumber, isDoorBlock, partRoles, sectionPlaces, sectionWords } from '@tenon/core'
import type { Block, CaseBlock, FrameBlock, Model, Section } from '@tenon/core'

// The blocks whose sections split (build 2a, cabinets design §5.11: "build 1's layout tools work on any
// Frame or Box section by block"): a door's frame, a cabinet's face frame and its case, in the model's
// order. Section and divider ids are the model's own, so one id is in one block at most, and a door's
// (build 1's only kind) is found as it always was.
const sectioned = (model: Model): (FrameBlock | CaseBlock)[] =>
  (model.blocks ?? []).filter((b): b is FrameBlock | CaseBlock => b.type === 'frame' || b.type === 'case')

// The frame or case that has section `id` in its tree, or null.
export const frameWithSection = (model: Model, id: string): FrameBlock | CaseBlock | null =>
  sectioned(model).find((b) => sectionPlaces(b).some((p) => p.section.id === id)) ?? null

// The frame or case one of whose splits has divider `id` (a door's middle rail or mullion, a face
// frame's, a case's fixed shelf or partition), or null.
export const frameWithDivider = (model: Model, id: string): FrameBlock | CaseBlock | null =>
  sectioned(model).find((b) => partRoles(b).get(id)?.role === 'divider') ?? null

// The block that names board `id` (a stile, a rail, a divider, a panel or glass or a stop, a slab,
// or a part of a cabinet's case or face frame), or null when no block does.
export const blockNaming = (model: Model, id: string): Block | null =>
  (model.blocks ?? []).find((b) => blockBoards(b).includes(id)) ?? null

// ── The tree ─────────────────────────────────────────────────────────────────

type Named = { board_id: string; name: string | null }

export type SectionOut = {
  section_id: string
  where?: string
  fill?: Named & { kind: 'panel' | 'glass'; held?: string; stops?: number }
  split?: {
    dir: 'rails' | 'mullions'
    spacing: unknown
    width: { number: string; label: string | null; value: number | null }
    dividers: { divider_id: string; name: string | null; centre_in: number | null }[]
    sections: SectionOut[]
  }
}

export type DoorOut =
  | {
      block_id: string
      name: string
      type: 'frame'
      panels: number
      glass: number
      parts: { left_stile: Named; right_stile: Named; top_rail: Named; bottom_rail: Named }
      layout: SectionOut
    }
  | { block_id: string; name: string; type: 'slab'; parts: { slab: Named } }

const round = (v: number): number => Math.round(v * 1e4) / 1e4

// Every door the model holds, as the tree its layout tools read and edit: a frame's sections from
// the whole door down (low coordinate first: bottom to top for rails, left to right for mullions),
// a slab as its one board. [] for a model whose boards no block names.
export function getDoorLayout(model: Model): DoorOut[] {
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const named = (id: string): Named => ({ board_id: id, name: boards.get(id)?.name ?? null })

  return (model.blocks ?? []).filter(isDoorBlock).map((block): DoorOut => {
    if (block.type === 'slab') return { block_id: block.id, name: block.name, type: 'slab', parts: { slab: named(block.parts.slab) } }

    const section = (s: Section): SectionOut => {
      const out: SectionOut = { section_id: s.id }
      const words = sectionWords(block, s.id)
      if (s === block.root) out.where = 'whole door'
      else if (words) out.where = words
      const fill = s.fill
      if (fill?.kind === 'panel') out.fill = { kind: 'panel', ...named(fill.board) }
      else if (fill?.kind === 'glass') out.fill = { kind: 'glass', ...named(fill.board), held: fill.held, stops: fill.stops.length }
      const split = s.split
      if (split) {
        const width = findNumber(model, block.id, split.width) // as the door's own scope reads it
        // A rail's centre is its height from the bottom of the door, a mullion's its distance from the left.
        const at = split.dir === 'rails' ? 1 : 0
        out.split = {
          dir: split.dir,
          spacing: split.spacing,
          width: { number: split.width, label: width?.label ?? null, value: width ? round(width.value) : null },
          dividers: split.dividers.map((id) => {
            const board = boards.get(id)
            return { divider_id: id, name: board?.name ?? null, centre_in: board ? round(board.transform.pos[at]) : null }
          }),
          sections: split.sections.map(section),
        }
      }
      return out
    }

    const filled = (s: Section): Section[] => (s.split ? s.split.sections.flatMap(filled) : [s])
    const fills = filled(block.root).map((s) => s.fill?.kind)
    const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
    return {
      block_id: block.id,
      name: block.name,
      type: 'frame',
      panels: fills.filter((k) => k === 'panel').length,
      glass: fills.filter((k) => k === 'glass').length,
      parts: { left_stile: named(stile_l), right_stile: named(stile_r), top_rail: named(rail_top), bottom_rail: named(rail_bottom) },
      layout: section(block.root),
    }
  })
}
