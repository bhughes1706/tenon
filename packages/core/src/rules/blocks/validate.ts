// The end-state checks of the block record (Task 3). validateOps runs blockRefusals on the model
// a whole batch comes to, not op by op: a batch may take a divider away and write the block that
// no longer names it, in either order, and only the end of it has to agree. Every refusal says
// what is wrong in the shop's words and what to do (spec §11.4).
//
// A problem the model already had before the batch is not the batch's: refusing it would turn
// away every batch on that piece, even the one that fixes it. Those are left out, like the rules
// layer's refusals the model already had (validators.ts).

import type { Model } from '../../model.js'
import type { Board } from '../../board.js'
import type { Block, FrameBlock, Section } from './schema.js'

const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`

// Every section of a frame block's tree, parents before the sections they hold.
function sectionsOf(root: Section): Section[] {
  return [root, ...(root.split?.sections ?? []).flatMap(sectionsOf)]
}

// The boards a block's layout uses, once for each use (a board used twice shows twice), and the
// boards it only remembers the name of.
function usesOf(block: Block): string[] {
  if (block.type === 'slab') return [block.parts.slab]
  const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
  const fromSections = sectionsOf(block.root).flatMap((s) => [
    ...(s.split?.dividers ?? []),
    ...(s.fill ? [s.fill.board, ...(s.fill.kind === 'glass' ? s.fill.stops : [])] : []),
  ])
  return [stile_l, stile_r, rail_top, rail_bottom, ...fromSections]
}

const namedBoards = (block: Block): string[] => [...usesOf(block), ...block.renamed]

// What the problems of one model are. `was` is the model before the batch: a board it names that
// the batch took away is told as a part of the layout, by its name.
function problems(model: Model, was: Model): string[] {
  const blocks = model.blocks ?? []
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const openings = new Set(model.openings.map((o) => o.id))
  const numbers = new Set((model.piece?.numbers ?? []).map((n) => n.name))
  const wasBoards = new Map(was.boards.map((b) => [b.id, b]))
  const wasNamed = new Set((was.blocks ?? []).flatMap(namedBoards))
  const out: string[] = []

  const lacks = (id: string): string => `The door's layout names ${id}, which isn't in the piece.`
  const board = (id: string): void => {
    const here = boards.get(id)
    if (here?.generated) {
      // The rules make a copy again on every change and strip it when its repeat shrinks, so the
      // layout would come to name a board that isn't there. (Told by `generated`, never by the id.)
      const source = boards.get(here.generated.from)?.name ?? here.generated.from
      out.push(
        `${here.name} is copy ${here.generated.index} of ${source}, made by the rules, and the door's layout ` +
          `can't name a copy (the rules make it again on every change). Name ${source} instead.`,
      )
      return
    }
    if (here) return
    const gone = wasNamed.has(id) ? wasBoards.get(id) : undefined
    out.push(gone ? `${gone.name} is part of the door's layout: pick it on the door and use Remove there.` : lacks(id))
  }
  const opening = (id: string): void => {
    if (!openings.has(id)) out.push(lacks(id))
  }
  const number = (name: string | null): void => {
    if (name !== null && !numbers.has(name)) out.push(lacks(name))
  }

  const blockIds = new Set<string>()
  const uses = new Map<string, number>()
  for (const block of blocks) {
    if (blockIds.has(block.id)) out.push(`The door's layout has two blocks called ${block.id}.`)
    blockIds.add(block.id)
    for (const id of namedBoards(block)) board(id)
    for (const id of usesOf(block)) uses.set(id, (uses.get(id) ?? 0) + 1)
    if (block.type === 'frame') sectionProblems(block, { boards, opening, number, out })
  }

  for (const [id, n] of uses) {
    if (n > 1 && boards.has(id)) out.push(`The door's layout uses ${boards.get(id)!.name} in two places.`)
  }
  return [...new Set(out)]
}

// What the checks of one model share: its boards, what to say about an opening or a number it
// lacks, and the problems found so far.
type Checks = {
  boards: Map<string, Board>
  opening: (id: string) => void
  number: (name: string | null) => void
  out: string[]
}

// One frame block's sections: the shape of each, and what each names that isn't a part.
function sectionProblems(block: FrameBlock, { boards, opening, number, out }: Checks): void {
  const seen = new Set<string>()
  for (const s of sectionsOf(block.root)) {
    if (seen.has(s.id)) out.push(`The door's layout has two sections called ${s.id}.`)
    seen.add(s.id)

    if (s.split && s.fill) {
      out.push(`The door's layout has a section (${s.id}) that is both split and filled: a section is one or the other.`)
    } else if (!s.split && !s.fill) {
      out.push(`The door's layout has a section (${s.id}) that is neither split nor filled: a section is one or the other.`)
    }

    if (s.split) {
      const { dividers, sections, spacing, width, tenon } = s.split
      if (sections.length !== dividers.length + 1) {
        out.push(
          `The door's layout has a split of ${plural(dividers.length, 'divider')} with ${plural(sections.length, 'section')}: ` +
            `a split has one more section than it has dividers.`,
        )
      }
      if (spacing.kind === 'set') {
        number(spacing.at)
        if (dividers.length > 1) {
          out.push(
            `The door's layout puts a set position on ${plural(dividers.length, 'divider')}: ` +
              `a set position is for a split of one divider.`,
          )
        }
      }
      number(width)
      number(tenon)
    }

    if (s.fill) {
      opening(s.fill.opening)
      const b = boards.get(s.fill.board)
      if (b && s.fill.kind === 'panel' && b.kind !== 'panel') {
        out.push(`${b.name} fills a section as a panel, but it isn't a panel board. Use a panel board there.`)
      }
      if (b && s.fill.kind === 'glass' && b.kind !== 'glass') {
        out.push(`${b.name} fills a section as glass, but it isn't a glass board. Use a glass board there.`)
      }
    }
  }
}

// The refusals of a batch that takes `before` to `after`, the model as the batch leaves it
// (unevaluated). Refused when a block:
//   - names a board, opening or number the piece lacks, or a copy the rules made of a board, or a
//     block id or section id twice;
//   - uses one board twice, in one block or across blocks;
//   - has a section that is split and filled, or neither;
//   - has a split without one more section than dividers, or a set position on several dividers;
//   - fills a section as a panel with a board that isn't one, or as glass with one that isn't.
// A board `before`'s blocks name and `after` lacks is told by its name: it is a part of the layout.
export function blockRefusals(before: Model, after: Model): string[] {
  const had = new Set(problems(before, before))
  return problems(after, before).filter((p) => !had.has(p))
}
