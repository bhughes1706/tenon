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
import type { Block, CaseBlock, Fill, FrameBlock, Section, Split } from './schema.js'
import { glassCornerJoints, sectionPlaces, wellShaped, type SectionBounds } from './frame.js'
import { blockBoards, blockSections, heldBlocks, isFaceFrame } from './tree.js'
import { checkJointPrecondition } from '../../geometry/preconditions.js'
import { fmtInches } from '../../cutlist/format.js'
import { boxAnchors, boxExprs } from '../boxRules.js'
import { listNames, type BoxOf } from '../anchors.js'
import type { RuleError } from '../evaluate.js'
import { openingDetails } from '../openings.js'
import { namesIn } from '../numberRules.js'
import { findNumber } from '../scope.js'

const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`

// The boards a block's layout names: every use (a board used twice shows twice, tree.ts
// blockBoards), and the boards it only remembers the name of.
const namedBoards = (block: Block): string[] => [...blockBoards(block), ...block.renamed]

// How a refusal names a block's record, and where Brian changes one of its parts: a door's layout
// (a frame door or a slab), the face frame, the case, a drawer box.
// `whose` begins a sentence about its layout: "The face frame's layout puts …".
type Layout = { the: string; of: string; whose: string; change: string }
const DOOR: Layout = { the: "The door's layout", of: "the door's layout", whose: "The door's", change: 'pick it on the door and use Remove there' }
function layoutOf(block: Block): Layout {
  if (block.type === 'case') return { the: 'The case', of: 'the case', whose: "The case's", change: 'pick the case and change it there' }
  if (block.type === 'drawer_box') {
    return { the: 'The drawer box', of: 'the drawer box', whose: "The drawer box's", change: 'pick the drawer and change it there' }
  }
  if (isFaceFrame(block)) {
    return { the: 'The face frame', of: 'the face frame', whose: "The face frame's", change: 'pick the face frame and change it there' }
  }
  return DOOR
}

// What the problems of one model are. `was` is the model before the batch: a board it names that
// the batch took away is told as a part of the layout, by its name.
function problems(model: Model, was: Model): string[] {
  const blocks = model.blocks ?? []
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const openings = new Set(model.openings.map((o) => o.id))
  const wasBoards = new Map(was.boards.map((b) => [b.id, b]))
  const wasNamed = new Set((was.blocks ?? []).flatMap(namedBoards))
  const out: string[] = []

  const board = (id: string, layout: Layout): void => {
    const here = boards.get(id)
    if (here?.generated) {
      // The rules make a copy again on every change and strip it when its repeat shrinks, so the
      // layout would come to name a board that isn't there. (Told by `generated`, never by the id.)
      const source = boards.get(here.generated.from)?.name ?? here.generated.from
      out.push(
        `${here.name} is copy ${here.generated.index} of ${source}, made by the rules, and ${layout.of} ` +
          `can't name a copy (the rules make it again on every change). Name ${source} instead.`,
      )
      return
    }
    if (here) return
    const gone = wasNamed.has(id) ? wasBoards.get(id) : undefined
    out.push(gone ? `${gone.name} is part of ${layout.of}: ${layout.change}.` : `${layout.the} names ${id}, which isn't in the piece.`)
  }

  const blockIds = new Set<string>()
  const uses = new Map<string, number>()
  const usedBy = new Map<string, Layout>() // each board's first block, whose words tell a second use
  for (const block of blocks) {
    const layout = layoutOf(block)
    if (blockIds.has(block.id)) out.push(`${layout.the} has two blocks called ${block.id}.`)
    blockIds.add(block.id)
    for (const id of namedBoards(block)) board(id, layout)
    for (const id of blockBoards(block)) {
      uses.set(id, (uses.get(id) ?? 0) + 1)
      if (!usedBy.has(id)) usedBy.set(id, layout)
    }
    if (block.type === 'frame' || block.type === 'case') {
      const lacks = (id: string): void => void out.push(`${layout.the} names ${id}, which isn't in the piece.`)
      sectionProblems(model, block, {
        boards,
        layout,
        opening: (id) => (openings.has(id) ? undefined : lacks(id)),
        // A number a block's record names, as the block's scope finds it (rules/scope.ts).
        number: (name) => (name === null || findNumber(model, block.id, name) ? undefined : lacks(name)),
        out,
      })
    }
    boxProblems(model, block, { boards, out })
  }

  for (const [id, n] of uses) {
    if (n > 1 && boards.has(id)) out.push(`${usedBy.get(id)!.the} uses ${boards.get(id)!.name} in two places.`)
  }
  for (const block of blocks) if (block.type === 'frame' || block.type === 'case') anchorProblems(block, boards, uses, out)
  out.push(...loopProblems(model))
  return [...new Set(out)]
}

// What the checks of one model share: its boards, the words for the block's record, what to say
// about an opening or a number it lacks, and the problems found so far.
type Checks = {
  boards: Map<string, Board>
  layout: Layout
  opening: (id: string) => void
  number: (name: string | null) => void
  out: string[]
}

// ── Fills ────────────────────────────────────────────────────────────────────

// A fill as a sentence names what it holds.
const FILL_WORDS: Record<Fill['kind'], string> = {
  panel: 'a panel',
  glass: 'glass',
  open: 'nothing',
  door: 'a door',
  pair: 'a pair of doors',
  drawer: 'a drawer',
  fixed: 'a fixed front',
  shelves: 'adjustable shelves',
}

// Why a fill doesn't suit the block whose section holds it, or null when it does: a door's section
// holds a panel or glass; a face frame's opening a door, a pair, a drawer, a fixed front or nothing;
// a case's interior adjustable shelves or nothing.
function fillMisfit(block: FrameBlock | CaseBlock, kind: Fill['kind']): string | null {
  if (block.type === 'case') {
    return kind === 'open' || kind === 'shelves'
      ? null
      : `The case's interior can't hold ${FILL_WORDS[kind]}: give it adjustable shelves or nothing.`
  }
  if (isFaceFrame(block)) {
    return kind === 'panel' || kind === 'glass' || kind === 'shelves'
      ? `A face frame opening can't hold ${FILL_WORDS[kind]}: give it a door, a drawer or nothing.`
      : null
  }
  if (kind === 'panel' || kind === 'glass') return null
  return kind === 'open'
    ? "A door's section can't be left open: give it a panel or glass."
    : `A door's section can't hold ${FILL_WORDS[kind]}: give it a panel or glass.`
}

// What a fill names that isn't a part: its opening; a panel or glass board of the right kind; each
// block it holds in the piece, sitting in the block whose opening holds it.
function fillProblems(model: Model, block: FrameBlock | CaseBlock, fill: Fill, { boards, opening, out }: Checks): void {
  opening(fill.opening)
  const misfit = fillMisfit(block, fill.kind)
  if (misfit) out.push(misfit)
  if (fill.kind === 'panel' || fill.kind === 'glass') {
    const b = boards.get(fill.board)
    if (b && fill.kind === 'panel' && b.kind !== 'panel') {
      out.push(`${b.name} fills a section as a panel, but it isn't a panel board. Use a panel board there.`)
    }
    if (b && fill.kind === 'glass' && b.kind !== 'glass') {
      out.push(`${b.name} fills a section as glass, but it isn't a glass board. Use a glass board there.`)
    }
  }
  const blocks = model.blocks ?? []
  for (const id of heldBlocks(fill)) {
    const child = blocks.find((b) => b.id === id)
    if (!child) {
      out.push(`${block.name}'s opening holds a block (${id}) that isn't in the piece.`)
    } else if ((child.parent ?? null) !== block.id) {
      // A stored block may have no `parent`: it sits in the piece.
      const parent = child.parent ?? null
      const sits = parent === null ? 'the piece' : (blocks.find((b) => b.id === parent)?.name ?? parent)
      out.push(`${child.name} fills an opening in ${block.name}, but sits in ${sits}: a block in an opening sits in that opening's block.`)
    }
  }
}

// ── Sections ─────────────────────────────────────────────────────────────────

// One frame's or case's sections: the shape of each, and what each names that isn't a part.
function sectionProblems(model: Model, block: FrameBlock | CaseBlock, checks: Checks): void {
  const { layout, number, out } = checks
  const seen = new Set<string>()
  for (const s of blockSections(block)) {
    if (seen.has(s.id)) out.push(`${layout.the} has two sections called ${s.id}.`)
    seen.add(s.id)

    if (s.split && s.fill) {
      out.push(`${layout.the} has a section (${s.id}) that is both split and filled: a section is one or the other.`)
    } else if (!s.split && !s.fill) {
      out.push(`${layout.the} has a section (${s.id}) that is neither split nor filled: a section is one or the other.`)
    }

    if (s.split) {
      const { dividers, sections, spacing, width, tenon } = s.split
      if (sections.length !== dividers.length + 1) {
        out.push(
          `${layout.the} has a split of ${plural(dividers.length, 'divider')} with ${plural(sections.length, 'section')}: ` +
            `a split has one more section than it has dividers.`,
        )
      }
      if (spacing.kind === 'set') {
        number(spacing.at)
        if (dividers.length > 1) {
          out.push(
            `${layout.the} puts a set position on ${plural(dividers.length, 'divider')}: ` +
              `a set position is for a split of one divider.`,
          )
        }
      }
      number(width)
      number(tenon)
    }

    if (s.fill) fillProblems(model, block, s.fill, checks)
  }
}

// ── Blocks in blocks ─────────────────────────────────────────────────────────

// Each ring of blocks that sit inside each other (a parent chain that comes back to where it began),
// told once, its blocks in the model's order.
function loopProblems(model: Model): string[] {
  const blocks = model.blocks ?? []
  const byId = new Map(blocks.map((b) => [b.id, b]))
  const told = new Set<string>()
  const out: string[] = []
  for (const start of blocks) {
    const ring = new Set<string>([start.id])
    let at = start.parent ?? null // a stored block may have no `parent`: it sits in the piece
    while (at !== null && at !== start.id && !ring.has(at) && byId.has(at)) {
      ring.add(at)
      at = byId.get(at)!.parent ?? null
    }
    if (at !== start.id) continue // the chain ends in the piece, or runs into a ring it isn't part of
    const names = blocks.filter((b) => ring.has(b.id)).map((b) => b.name)
    const key = blocks.filter((b) => ring.has(b.id)).map((b) => b.id).join(' ')
    if (told.has(key)) continue
    told.add(key)
    out.push(
      names.length === 1
        ? `${names[0]} sits inside itself: a block can't sit inside itself. Set it in the piece.`
        : `${listNames(names)} sit inside each other: a block can't sit inside itself. Set one of them in the piece.`,
    )
  }
  return out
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

// Each divider of a frame block (a door or a face frame) or of a case that isn't fixed to its own
// section (door design §5.1), told in its block's words: "The face frame's layout puts …". A divider,
// or a part bounding its section, that the piece lacks, that is a copy or that the layout uses
// twice is told already, as is a block not well shaped (frame.ts wellShaped): its dividers are
// checked once it is.
function anchorProblems(block: FrameBlock | CaseBlock, boards: Map<string, Board>, uses: Map<string, number>, out: string[]): void {
  if (!wellShaped(block.root)) return
  const told = (id: string): boolean => !boards.has(id) || !!boards.get(id)!.generated || (uses.get(id) ?? 0) > 1
  for (const { section, bounds } of sectionPlaces(block)) {
    if (!section.split || Object.values(bounds).some(told)) continue
    for (const id of section.split.dividers) {
      const b = boards.get(id)
      if (!b || told(id)) continue
      if (!fixedToSection(b, section.split, bounds, block.id)) {
        out.push(`${layoutOf(block).whose} layout puts ${b.name} in a section it isn't fixed to.`)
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
//   - fills a section with what its block doesn't hold: a door's sections hold a panel or glass, a
//     face frame's openings a door, a pair, a drawer, a fixed front or nothing, a case's interior
//     adjustable shelves or nothing;
//   - fills a section with a block the piece lacks, or one that doesn't sit in it (its parent);
//   - puts a divider in a section it isn't fixed to (anchored to other parts than the section's own);
//   - sits inside itself, through its parents.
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

// ── Openings with no room (build 2a, Task 10) ────────────────────────────────

// The openings with no room (RULE_OPENING_EMPTY) among those a block's sections hold something other
// than a panel or glass in: a face frame's opening, a case's interior. A panel or a pane fills its
// opening, and the rules refuse one with no room as they fill it; nothing fills these, so a divider
// set past the part across from one (setOpeningSize, setDividerPosition) would leave it with none,
// unrefused. Read on `model` as the rules leave it, `boxOf` giving its blocks' boxes.
function emptyOpenings(model: Model, boxOf: BoxOf): RuleError[] {
  const out: RuleError[] = []
  for (const block of model.blocks ?? []) {
    for (const { fill } of blockSections(block)) {
      if (!fill || fill.kind === 'panel' || fill.kind === 'glass') continue
      const o = model.openings.find((x) => x.id === fill.opening)
      if (o) out.push(...openingDetails(model, o, boxOf).errors.filter((e) => e.code === 'RULE_OPENING_EMPTY'))
    }
  }
  return out
}

// The refusals of a batch that takes `before` to `after`, both as the rules leave them (evaluated):
// an opening of a face frame or a case with no room that `after` has and `before` didn't (the same
// parts around it), in the rules' words (emptyOpenings).
export function emptyOpeningRefusals(before: Model, beforeBoxes: BoxOf, after: Model, afterBoxes: BoxOf): RuleError[] {
  const key = (e: RuleError): string => [...(e.boards ?? [])].sort().join(',')
  const had = new Set(emptyOpenings(before, beforeBoxes).map(key))
  return emptyOpenings(after, afterBoxes).filter((e) => !had.has(key(e)))
}

// The refusals of a batch that takes `before` to `after`, both as the rules leave them (evaluated):
// a corner of rabbet-first glass that `after` has and `before` didn't, whose joint can't take the
// long-and-short shoulders (cornerProblems).
export function glassCornerRefusals(before: Model, after: Model): string[] {
  const had = new Set(cornerProblems(before))
  return cornerProblems(after).filter((p) => !had.has(p))
}
