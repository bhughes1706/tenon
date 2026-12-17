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
import type { Joint } from '../../joint.js'
import type { Anchor } from '../schema.js'
import type { Block, FrameBlock, Section, Split } from './schema.js'
import { glassCornerJoints, sectionPlaces, wellShaped, type SectionBounds } from './frame.js'
import { checkJointPrecondition } from '../../geometry/preconditions.js'
import { fmtInches } from '../../cutlist/format.js'
import { boxAnchors, boxExprs } from '../boxRules.js'
import { namesIn } from '../numberRules.js'
import { findNumber } from '../scope.js'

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
  // A number a block's record names, as the block's scope finds it (rules/scope.ts).
  const number =
    (block: Block) =>
    (name: string | null): void => {
      if (name !== null && !findNumber(model, block.id, name)) out.push(lacks(name))
    }

  const blockIds = new Set<string>()
  const uses = new Map<string, number>()
  for (const block of blocks) {
    if (blockIds.has(block.id)) out.push(`The door's layout has two blocks called ${block.id}.`)
    blockIds.add(block.id)
    for (const id of namedBoards(block)) board(id)
    for (const id of usesOf(block)) uses.set(id, (uses.get(id) ?? 0) + 1)
    if (block.type === 'frame') sectionProblems(block, { boards, opening, number: number(block), out })
    boxProblems(model, block, { boards, out })
  }

  for (const [id, n] of uses) {
    if (n > 1 && boards.has(id)) out.push(`The door's layout uses ${boards.get(id)!.name} in two places.`)
  }
  for (const block of blocks) if (block.type === 'frame') anchorProblems(block, boards, uses, out)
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

// A block's own box (rules/boxRules.ts): what its rules are set against must be in the piece (and
// a board not a copy the rules made), and the numbers they read ones the block's scope finds.
function boxProblems(model: Model, block: Block, { boards, out }: { boards: Map<string, Board>; out: string[] }): void {
  for (const { of } of boxAnchors(block.box)) {
    if (of === 'piece') continue
    const here = of.startsWith('blk_')
      ? (model.blocks ?? []).some((b) => b.id === of)
      : of.startsWith('opn_')
        ? model.openings.some((o) => o.id === of)
        : boards.has(of)
    const copy = boards.get(of)?.generated
    if (copy) {
      const source = boards.get(copy.from)?.name ?? copy.from
      out.push(`${block.name}'s box is set against ${boards.get(of)!.name}, a copy the rules made. Set it against ${source} instead.`)
    } else if (!here) {
      out.push(`${block.name}'s box is set against ${of}, which isn't in the piece.`)
    }
  }
  for (const name of new Set(boxExprs(block.box).flatMap((e) => namesIn(e)))) {
    if (!findNumber(model, block.id, name)) out.push(`${block.name}'s box reads ${name}, but the piece has no number named ${name}.`)
  }
}

// ── Dividers fixed to their sections ─────────────────────────────────────────

const faces = (from: Anchor, to: Anchor, lo: string, hi: string): boolean =>
  from.of === lo && from.at === 'max' && to.of === hi && to.at === 'min'

// A divider is fixed to the section it sits in when, along its length, it spans that section's two
// bounds across the split (from the inner face of one to the inner face of the other), and across,
// it is one of a `divide` between the section's other two bounds, or, in a split with a set
// position, `at` the block's box (its position measured from the door's edge, Task 8).
function fixedToSection(b: Board, split: Split, bounds: SectionBounds, block: string): boolean {
  const p = b.place
  if (p?.kind !== 'axes') return false
  const rails = split.dir === 'rails'
  const [along, across] = rails ? [p.x, p.y] : [p.y, p.x]
  const [alongLo, alongHi] = rails ? [bounds.left, bounds.right] : [bounds.bottom, bounds.top]
  const [acrossLo, acrossHi] = rails ? [bounds.bottom, bounds.top] : [bounds.left, bounds.right]
  if (along.rule !== 'span' || !faces(along.from, along.to, alongLo, alongHi)) return false
  if (split.spacing.kind === 'set') return across.rule === 'at' && across.to.of === block
  return across.rule === 'divide' && faces(across.from, across.to, acrossLo, acrossHi)
}

// Each divider of a frame block that isn't fixed to its own section (door design §5.1). A divider,
// or a part bounding its section, that the piece lacks, that is a copy or that the layout uses
// twice is told already, as is a block not well shaped (frame.ts wellShaped): its dividers are
// checked once it is.
function anchorProblems(block: FrameBlock, boards: Map<string, Board>, uses: Map<string, number>, out: string[]): void {
  if (!wellShaped(block.root)) return
  const told = (id: string): boolean => !boards.has(id) || !!boards.get(id)!.generated || (uses.get(id) ?? 0) > 1
  for (const { section, bounds } of sectionPlaces(block)) {
    if (!section.split || Object.values(bounds).some(told)) continue
    for (const id of section.split.dividers) {
      const b = boards.get(id)
      if (!b || told(id)) continue
      if (!fixedToSection(b, section.split, bounds, block.id)) {
        out.push(`The door's layout puts ${b.name} in a section it isn't fixed to.`)
      }
    }
  }
}

// The refusals of a batch that takes `before` to `after`, the model as the batch leaves it
// (unevaluated). Refused when a block:
//   - names a board, opening or number the piece lacks, or a copy the rules made of a board, or a
//     block id or section id twice;
//   - has a box set against a board, block or opening the piece lacks (or a copy), or reading a
//     number it lacks;
//   - uses one board twice, in one block or across blocks;
//   - has a section that is split and filled, or neither;
//   - has a split without one more section than dividers, or a set position on several dividers;
//   - fills a section as a panel with a board that isn't one, or as glass with one that isn't;
//   - puts a divider in a section it isn't fixed to (anchored to other parts than the section's own).
// A board `before`'s blocks name and `after` lacks is told by its name: it is a part of the layout.
export function blockRefusals(before: Model, after: Model): string[] {
  const had = new Set(problems(before, before))
  return problems(after, before).filter((p) => !had.has(p))
}

// ── Glass corners (R23) ──────────────────────────────────────────────────────

// Glass held rabbet first needs long-and-short shoulders at every corner of its section, to fill
// the rabbet each part has along its edge (frame.ts shoulderOps steps them). A joint at a corner
// that can't take the step would leave the rabbet open there, so the batch that brings one is
// refused, whichever edit it is: the glass put in, or a corner joint changed under it. What can't
// take the step: a joint that isn't a mortise and tenon, a loose tenon, and a tenon the step
// precondition refuses (shorter than the step). The corners are frame.ts glassCornerJoints, the
// same list the steps are made from. Read on the model as the rules leave it, where the joints
// have their sizes.
function cornerFault(j: Joint, a: Board, b: Board, step: number): string | null {
  if (j.type !== 'mortise_tenon') return `a ${j.type.replace(/_/g, ' ')} joint can't take them`
  if (j.params.loose) return "a loose tenon can't take them"
  // Only what the step brings: a joint already refused without it is not the glass's problem.
  const square = checkJointPrecondition('mortise_tenon', a, b, { ...j.params, step: 0 })
  const stepped = checkJointPrecondition('mortise_tenon', a, b, { ...j.params, step, step_face: 'back' })
  if (!stepped.ok && stepped.reason !== square.reason) return `its tenon is shorter than the ${fmtInches(step)} step`
  return null
}

function cornerProblems(model: Model): string[] {
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const out: string[] = []
  for (const block of model.blocks ?? []) {
    if (block.type !== 'frame') continue
    // The joints frame.ts steps are these, less the ones that can't step; a disabled joint is left
    // out here (it carves nothing either way). The step is the rabbet depth the block's scope finds.
    for (const { joint: j, depth } of glassCornerJoints(model, block)) {
      const step = findNumber(model, block.id, depth)?.value ?? NaN
      if (j.enabled === false || !(step > 0)) continue
      const a = boards.get(j.a)
      const b = boards.get(j.b)
      const why = a && b ? cornerFault(j, a, b, step) : null
      if (why) {
        out.push(
          `Rabbet first needs long-and-short shoulders where ${b!.name} meets ${a!.name}, and ${why}. ` +
            `Hold the glass by routing after glue-up, or in the groove.`,
        )
      }
    }
  }
  return [...new Set(out)]
}

// The refusals of a batch that takes `before` to `after`, both as the rules leave them (evaluated):
// a corner of rabbet-first glass that `after` has and `before` didn't, whose joint can't take the
// long-and-short shoulders (cornerProblems).
export function glassCornerRefusals(before: Model, after: Model): string[] {
  const had = new Set(cornerProblems(before))
  return cornerProblems(after).filter((p) => !had.has(p))
}
