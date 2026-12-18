// What a block holds (build 2a, Tasks 2 and 3; cabinets design §7.2): the boards its record names,
// and the block each board belongs to; the blocks it holds, and the section that holds a block; the
// places of a frame's or a case's sections and the words that say where each is. A board no block
// names is the piece's own (a free board). The number scopes (rules/scope.ts) read a board's numbers
// through the block that names it. Only types are imported here: scope.ts reads this file while the
// schemas are still loading.

import type { Model } from '../../model.js'
import type { Block, CaseBlock, Fill, FrameBlock, Section, SlabBlock, Split } from './schema.js'

// ── Doors and face frames ────────────────────────────────────────────────────

// Whether a frame is a cabinet's face frame. A frame with no `use` is a door: build 1 stored its
// doors without one, and the screen reads a stored document as it is, unparsed (GET /api/models/:id),
// so `use` is never read as `=== 'door'`.
export const isFaceFrame = (block: Block): boolean => block.type === 'frame' && block.use === 'face_frame'

// Whether a block is a door's own: a slab, or a frame that isn't a face frame.
export const isDoorBlock = (block: Block): block is FrameBlock | SlabBlock =>
  block.type === 'slab' || (block.type === 'frame' && !isFaceFrame(block))

// Every section of a tree, parents before the sections they hold.
const sectionsOf = (s: Section): Section[] => [s, ...(s.split?.sections ?? []).flatMap(sectionsOf)]

// Every section a block's record holds: a frame's or a case's tree; none for a slab or a drawer box.
export const blockSections = (block: Block): Section[] =>
  block.type === 'frame' || block.type === 'case' ? sectionsOf(block.root) : []

// The boards a block's parts are, each once for each use: a frame's stiles and rails, a slab's board,
// a case's sides, bottom, back, top or stretchers, nailer, base parts and slide supports (not the
// face frame mullions the supports are behind, which are the face frame's), a drawer box's front,
// sides, bottom and back, its slide spacers and its runners (each list may be missing from a record
// the screen reads unparsed: none).
export function blockParts(block: Block): string[] {
  switch (block.type) {
    case 'frame':
      return [block.parts.stile_l, block.parts.stile_r, block.parts.rail_top, block.parts.rail_bottom]
    case 'slab':
      return [block.parts.slab]
    case 'case': {
      const p = block.parts
      const some = (id: string | null): string[] => (id === null ? [] : [id])
      return [
        p.side_l,
        p.side_r,
        p.bottom,
        ...some(p.back),
        ...some(p.top),
        ...(p.stretchers ?? []),
        ...some(p.nailer),
        ...p.base,
        ...p.supports.map((s) => s.board),
      ]
    }
    case 'drawer_box': {
      const p = block.parts
      return [...(p.front ? [p.front] : []), p.side_l, p.side_r, p.bottom, p.back, ...(p.spacers ?? []), ...(p.runners ?? [])]
    }
  }
}

// The boards a fill is: a panel, glass and its stops, adjustable shelves; none for a fill that is
// nothing or holds blocks.
export function fillBoards(fill: Fill): string[] {
  switch (fill.kind) {
    case 'panel':
      return [fill.board]
    case 'glass':
      return [fill.board, ...fill.stops]
    case 'shelves':
      return [...fill.boards]
    case 'open':
    case 'door':
    case 'pair':
    case 'drawer':
    case 'fixed':
      return []
  }
}

// Every board the record names: its parts, and in its sections the dividers and the fills' boards,
// each once for each use. Not `renamed`, which only remembers the names Brian chose for some of them.
export function blockBoards(block: Block): string[] {
  const inSections = blockSections(block).flatMap((s) => [...(s.split?.dividers ?? []), ...(s.fill ? fillBoards(s.fill) : [])])
  return [...blockParts(block), ...inSections]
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

// ── Blocks in blocks ─────────────────────────────────────────────────────────

// The blocks that sit in block `id` (their parent), in the model's order.
export const childBlocks = (model: Model, id: string): Block[] => (model.blocks ?? []).filter((b) => b.parent === id)

// The blocks that sit in no other block: the piece's own, in the model's order.
export const topBlocks = (model: Model): Block[] => (model.blocks ?? []).filter((b) => !b.parent)

// The child blocks a fill holds: a face frame opening's door, the two doors of a pair, a drawer's
// front and box, a fixed front; none for any other fill.
export function heldBlocks(fill: Fill): string[] {
  switch (fill.kind) {
    case 'door':
    case 'fixed':
      return [fill.block]
    case 'pair':
      return [...fill.blocks]
    case 'drawer':
      return [fill.front, fill.box]
    case 'panel':
    case 'glass':
    case 'open':
    case 'shelves':
      return []
  }
}

// The block and section whose fill holds block `id`; null for a block no fill holds (a top-level
// block, or one that sits in its parent's box without a section holding it).
export function holderOf(model: Model, id: string): { block: Block; section: Section } | null {
  for (const block of model.blocks ?? []) {
    const section = blockSections(block).find((s) => s.fill && heldBlocks(s.fill).includes(id))
    if (section) return { block, section }
  }
  return null
}

// What a block a fill holds is, in a word: a door's "Door"; a pair's "Left door" and "Right door"; a
// drawer's "Drawer front" and "Drawer box"; a "Fixed front". Null for a block the fill doesn't hold.
export function roleWord(fill: Fill, id: string): string | null {
  if (!heldBlocks(fill).includes(id)) return null
  switch (fill.kind) {
    case 'door':
      return 'Door'
    case 'pair':
      return fill.blocks[0] === id ? 'Left door' : 'Right door'
    case 'drawer':
      return fill.front === id ? 'Drawer front' : 'Drawer box'
    case 'fixed':
      return 'Fixed front'
    default:
      return null
  }
}

// A role word, then where its section is, each place's words without " section": "Door, lower".
export const heldName = (role: string, words: string[]): string => [role, ...words.map((w) => w.replace(/ section$/, ''))].join(', ')

// A block as the cards and the cut list name it, and as its name follows (names.ts withNames):
//   - a block a frame's section holds: its role word (roleWord), then where the section is
//     (heldName): "Door, lower", "Drawer front, top", "Left door, left, upper" (the role word alone
//     for the root section);
//   - any other block, a top-level one among them: its name.
// A block the model lacks is told by its id.
export function blockWords(model: Model, id: string): string {
  const block = blockById(model, id)
  if (!block) return id
  const holder = holderOf(model, id)
  if (!holder || holder.block.type !== 'frame') return block.name
  const words = sectionPlaces(holder.block).find((p) => p.section.id === holder.section.id)?.words ?? []
  return heldName(roleWord(holder.section.fill!, id) ?? block.name, words)
}

// ── A frame's or a case's sections ───────────────────────────────────────────

// The four parts whose faces bound a section (board ids): left and right along x, bottom and top
// along y.
export type SectionBounds = { left: string; right: string; bottom: string; top: string }

// The four parts that bound a block's root section, which each block's kit gives (kits.ts): a frame's
// stiles and its top and bottom rails; a case's sides, its bottom, and its top or front stretcher (the
// part its interior's opening meets, case.ts). A case with neither has no top bound (an empty id),
// and the edits can't find their way around it (kits.ts openBlock).
export function rootBounds(block: FrameBlock | CaseBlock): SectionBounds {
  if (block.type === 'frame') {
    const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
    return { left: stile_l, right: stile_r, bottom: rail_bottom, top: rail_top }
  }
  const p = block.parts
  return { left: p.side_l, right: p.side_r, bottom: p.bottom, top: p.top ?? p.stretchers?.[0] ?? '' }
}

// One section of a frame's tree: the split section that holds it (null for the root) and where
// it is among that split's sections (0 for the root), its bounds, and the words that say where it
// is, one for each split from the root down.
export type SectionPlace = { section: Section; parent: Section | null; index: number; bounds: SectionBounds; words: string[] }

// Where child k of a split sits among n, from the low coordinate: "upper section", "left section";
// past three, "row 2 from the top", "column 1 from the left".
function placeWord(dir: 'rails' | 'mullions', k: number, n: number): string {
  if (dir === 'rails') {
    if (n === 2) return `${['lower', 'upper'][k]} section`
    if (n === 3) return `${['bottom', 'middle', 'top'][k]} section`
    return `row ${n - k} from the top`
  }
  if (n === 2) return `${['left', 'right'][k]} section`
  if (n === 3) return `${['left', 'middle', 'right'][k]} section`
  return `column ${k + 1} from the left`
}

// The bounds of a split's section k, from those of the section it splits. A split's sections lie between
// its dividers, from the low coordinate: section k is bounded by divider k − 1 below (or left of)
// it and divider k above (or right of) it, the split section's own bounds at either end.
export function childBounds(bounds: SectionBounds, split: Pick<Split, 'dir' | 'dividers'>, k: number): SectionBounds {
  const rails = split.dir === 'rails'
  const lo = split.dividers[k - 1] ?? (rails ? bounds.bottom : bounds.left)
  const hi = split.dividers[k] ?? (rails ? bounds.top : bounds.right)
  return rails ? { ...bounds, bottom: lo, top: hi } : { ...bounds, left: lo, right: hi }
}

// Whether `child`, a section of `split`, is split the same way with the same width number: then it
// is part of that split, not a split of its own. A divider set to a position is its own split, and
// the dividers either side of it are nested in its two sections this way (Task 8, door design §5.3
// option b): under the hood, so the door still reads as one row of rails or mullions.
export const nestsIn = (child: Section, split: Pick<Split, 'dir' | 'width'>): boolean =>
  !!child.split && child.split.dir === split.dir && child.split.width === split.width

// The sections a split section's dividers make between them, as one row from the low coordinate:
// through the splits nested in it that are part of it (nestsIn). A section that isn't split is its
// own row.
export function rowOf(section: Section): Section[] {
  const split = section.split
  if (!split) return [section]
  return split.sections.flatMap((child) => (nestsIn(child, split) ? rowOf(child) : [child]))
}

// Every section of a frame or a case, parents before the sections they hold, each split's from the
// low coordinate, the root bounded by rootBounds. A section's words place it in its row (rowOf): a
// split nested in its parent's row adds none, and the sections in it are told among that row's.
export function sectionPlaces(block: FrameBlock | CaseBlock): SectionPlace[] {
  const out: SectionPlace[] = []
  const visit = (section: Section, parent: Section | null, index: number, bounds: SectionBounds, words: string[], row: Section[] | null): void => {
    out.push({ section, parent, index, bounds, words })
    const split = section.split
    if (!split) return
    const sections = row ?? rowOf(section)
    split.sections.forEach((child, k) => {
      const nested = nestsIn(child, split)
      const said = nested ? words : [...words, placeWord(split.dir, sections.indexOf(child), sections.length)]
      visit(child, section, k, childBounds(bounds, split, k), said, nested ? sections : null)
    })
  }
  visit(block.root, null, 0, rootBounds(block), [], null)
  return out
}
