// The Frame block (build 1, door layouts, Task 6): making a door, reading its sections, and the
// role each of its parts plays. A layout edit is a pure function that turns one edit into one batch
// of ordinary ops plus a `set_block` (the block record, rules/blocks/schema.ts); the screen and the
// connector both call it, and validateOps judges the batch like any other. makeFrameDoorOps is the
// first: an empty piece becomes a whole frame-and-panel door. The section helpers here are what
// the later edits (split, arrange, glass) find their way around a door's tree with.
//
// Every create op carries an explicit id from the IdMaker it is given, so undo (invertOps) can name
// what it made. The ops are written in their parsed form, defaults filled, so they are exactly
// what validateOps hands over.

import {
  makeBlockId,
  makeBoardId,
  makeEdgeGrooveId,
  makeJointId,
  makeOpeningId,
  makeSectionId,
} from '../../ids.js'
import { DEFAULT_MAX_STRIP_WIDTH } from '../../board.js'
import { MortiseTenonParamsSchema, type Joint } from '../../joint.js'
import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { tenonLenRule, tenonThickRule, type ShopDefaults } from '../../shop.js'
import type { NumberRule } from '../numberRules.js'
import type { Anchor, AxisRule } from '../schema.js'
import type { Block, FrameBlock, Section, Split } from './schema.js'

// ── Ids ──────────────────────────────────────────────────────────────────────

export type IdMaker = (prefix: 'brd_' | 'jnt_' | 'opn_' | 'egv_' | 'blk_' | 'sec_') => string

const MAKERS = {
  brd_: makeBoardId,
  jnt_: makeJointId,
  opn_: makeOpeningId,
  egv_: makeEdgeGrooveId,
  blk_: makeBlockId,
  sec_: makeSectionId,
} as const

// Fresh random ids, as the screen makes them.
export const randomIds: IdMaker = (prefix) => MAKERS[prefix]()

// Stable ids, for starters and tests: brd_<tag>_1, brd_<tag>_2, …, counted for each prefix on its
// own. The tag is letters, digits, '-' and single '_' between them, so no id has '__' in it (how
// the rules name their copies, rules/validate.ts).
export function seqIds(tag: string): IdMaker {
  if (!/^[A-Za-z0-9-]+(?:_[A-Za-z0-9-]+)*$/.test(tag)) {
    throw new Error(`seqIds: "${tag}" can't tag ids: use letters, digits and '-', with single '_' between them (no "__").`)
  }
  const counts = new Map<string, number>()
  return (prefix) => {
    const n = (counts.get(prefix) ?? 0) + 1
    counts.set(prefix, n)
    return `${prefix}${tag}_${n}`
  }
}

// ── Building blocks of the ops ───────────────────────────────────────────────
// Shared with the other layout edits (split.ts), which write their parts the same way.

export type BoardInput = Extract<Op, { op: 'add_board' }>['board']
export type JointInput = Extract<Op, { op: 'add_joint' }>['joint']
type EdgeGrooveInput = BoardInput['edge_grooves'][number]

export const face = (of: string, at: Anchor['at']): Anchor => ({ of, at })
export const span = (from: Anchor, to: Anchor): AxisRule => ({ rule: 'span', from, to, extend: [0, 0] })
const at = (mine: 'min' | 'max', to: Anchor): AxisRule => ({ rule: 'at', mine, to, offset: 0 })
export const THROUGH = span(face('piece', 'min'), face('piece', 'max'))

// The rules size a placed board, so the size an op starts it at only has to be a size. A door too
// small for its frame is refused by the rules, in words (RULE_SPAN_TOO_SHORT), not by the op's shape.
export const startSize = (v: number): number => (v > 0 ? v : 1)

// A board as add_board gives it, every field its parsed default unless said.
export const boardInput = (b: Pick<BoardInput, 'id' | 'name' | 'species' | 'dims'> & Partial<BoardInput>): BoardInput => ({
  kind: 'board',
  grain: 'x',
  sawn: 'flat',
  transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
  qty: 1,
  tags: [],
  locked: false,
  glue_up: null,
  edge_grooves: [],
  edge_profiles: [],
  panel_fit: null,
  place: null,
  links: {},
  generated: null,
  shape_note: null,
  ...b,
})

export const groove = (id: string, edge: EdgeGrooveInput['edge'], depth: number, width: number): EdgeGrooveInput => ({
  id,
  edge,
  depth: startSize(depth),
  width: startSize(width),
  offset: 0,
  stopped: false,
  stop_near: null,
  stop_far: null,
})
const GROOVE_LINKS = { 'edge_grooves.0.depth': 'groove_d', 'edge_grooves.0.width': 'groove_w' }

// How many strips a panel this wide across its grain is glued up from: as few as keep each within
// the cut list's widest strip. One strip is no glue-up.
export const glueUp = (across: number): BoardInput['glue_up'] => {
  const strips = Math.ceil(across / DEFAULT_MAX_STRIP_WIDTH - 1e-9)
  return strips > 1 ? { max_strip_width: DEFAULT_MAX_STRIP_WIDTH, strips } : null
}

// A board standing up the door (its length along y) is turned a quarter about z.
export const UPRIGHT: [number, number, number] = [0, 0, 90]
export const FLAT: [number, number, number] = [0, 0, 0]

// A section's opening: the rectangle between the inner faces of the four parts bounding it, with
// no rabbet (a glass opening has one: fill.ts).
export const rectOpening = (id: string, b: SectionBounds): Extract<Op, { op: 'add_opening' }>['opening'] => ({
  id,
  name: 'Panel',
  kind: 'rect',
  plane: 'xy',
  lo: [face(b.left, 'max'), face(b.bottom, 'max')],
  hi: [face(b.right, 'min'), face(b.top, 'min')],
  rabbet: null,
})

// ── makeFrameDoorOps ─────────────────────────────────────────────────────────

export type FrameDoorSpec = {
  name: string
  size: [number, number, number]
  species: string
  numbers: {
    stile_w: number
    top_rail_w: number
    bottom_rail_w: number
    panel_t: number
    groove_d: number
    groove_w: number
    mid_rail_w?: number // written as the piece's own; the root rails split uses it (Task 7)
    tenon_len?: number // left out on an 'mt' door: follows How I build's rule
    tenon_t?: number
  }
  joint: 'mt' | 'stub' // the door's rail joint; 'mt' makes tenon_len / tenon_t numbers from How I build rules
  through?: boolean
}

type NumberName = keyof FrameDoorSpec['numbers']

// The door's numbers, in the order the Numbers column shows them, with their words.
const NUMBERS: [NumberName, string, string][] = [
  ['stile_w', 'Stile width', 'Frame'],
  ['top_rail_w', 'Top rail width', 'Frame'],
  ['bottom_rail_w', 'Bottom rail width', 'Frame'],
  ['mid_rail_w', 'Middle rail width', 'Frame'],
  ['panel_t', 'Panel thickness', 'Panels'],
  ['groove_d', 'Groove depth', 'Panels'],
  ['groove_w', 'Groove width', 'Panels'],
  ['tenon_len', 'Tenon length', 'Joints'],
  ['tenon_t', 'Tenon thickness', 'Joints'],
]

// An empty piece → a whole frame-and-panel door, one batch: the piece's size; the numbers, each
// owned by the new block; the left stile and the right as its mirror; the top and bottom rails
// between them, grooved on their inner edge; one opening bounded by the four; a panel filling it,
// its grain along its longer side; the four rail joints; and the block record.
//
// A number the spec gives is the piece's own value. On an 'mt' door, tenon_len and tenon_t the spec
// leaves out follow How I build's rules, live in the piece. The top and bottom rails' tenons are
// haunched (their haunch fills the stile's groove at its end), doubled on a rail wider than How I
// build's threshold; a 'stub' door has stub tenons. Its parts carry the names partNames gives them.
export function makeFrameDoorOps(spec: FrameDoorSpec, shop: ShopDefaults, ids: IdMaker = randomIds): Op[] {
  const [w, h, t] = spec.size
  const n = spec.numbers
  const mt = spec.joint === 'mt'

  const blk = ids('blk_')
  const sec = ids('sec_')
  const [stileL, stileR, railTop, railBottom, panel] = [ids('brd_'), ids('brd_'), ids('brd_'), ids('brd_'), ids('brd_')]
  const opening = ids('opn_')

  const RULES: Partial<Record<NumberName, NumberRule>> = mt ? { tenon_len: tenonLenRule(shop), tenon_t: tenonThickRule(shop) } : {}
  const numbers: Op[] = NUMBERS.flatMap(([name, label, group]): Op[] => {
    const value = n[name]
    if (value !== undefined) return [{ op: 'set_number', name, value, label, group, block: blk, source: 'piece' }]
    const rule = RULES[name]
    return rule ? [{ op: 'set_number', name, rule, label, group, block: blk, source: 'how_i_build' }] : []
  })

  const frame = (b: Omit<Parameters<typeof boardInput>[0], 'species'>) => boardInput({ ...b, species: spec.species })
  const betweenStiles = span(face(stileL, 'max'), face(stileR, 'min'))
  const railLength = startSize(w - 2 * n.stile_w)

  // Stood on end at the piece's left edge, full height; its groove on its inner edge (local
  // bottom = world +x). The right stile is its reflection across the door's middle, groove and all.
  const stiles: BoardInput[] = [
    frame({
      id: stileL,
      name: 'Left stile',
      dims: { l: startSize(h), w: startSize(n.stile_w), t: startSize(t) },
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      edge_grooves: [groove(ids('egv_'), 'bottom', n.groove_d, n.groove_w)],
      place: { kind: 'axes', x: at('min', face('piece', 'min')), y: span(face('piece', 'min'), face('piece', 'max')), z: THROUGH },
      links: { 'dims.w': 'stile_w', ...GROOVE_LINKS },
    }),
    frame({
      id: stileR,
      name: 'Right stile',
      dims: { l: startSize(h), w: startSize(n.stile_w), t: startSize(t) },
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      place: { kind: 'mirror', of: stileL, axis: 'x', about: null },
    }),
  ]
  const rails: BoardInput[] = [
    frame({
      id: railTop,
      name: 'Top rail',
      dims: { l: railLength, w: startSize(n.top_rail_w), t: startSize(t) },
      edge_grooves: [groove(ids('egv_'), 'bottom', n.groove_d, n.groove_w)],
      place: { kind: 'axes', x: betweenStiles, y: at('max', face('piece', 'max')), z: THROUGH },
      links: { 'dims.w': 'top_rail_w', ...GROOVE_LINKS },
    }),
    frame({
      id: railBottom,
      name: 'Bottom rail',
      dims: { l: railLength, w: startSize(n.bottom_rail_w), t: startSize(t) },
      edge_grooves: [groove(ids('egv_'), 'top', n.groove_d, n.groove_w)],
      place: { kind: 'axes', x: betweenStiles, y: at('min', face('piece', 'min')), z: THROUGH },
      links: { 'dims.w': 'bottom_rail_w', ...GROOVE_LINKS },
    }),
  ]

  // The opening inside the frame; the rules size the panel to it. Its grain runs along the longer
  // side: up the door (turned a quarter) when the opening is at least as tall as it is wide.
  const across = w - 2 * n.stile_w
  const up = h - n.top_rail_w - n.bottom_rail_w
  const upright = up >= across
  const fill = frame({
    id: panel,
    name: 'Panel',
    kind: 'panel',
    dims: { l: startSize(Math.max(across, up)), w: startSize(Math.min(across, up)), t: startSize(n.panel_t) },
    transform: { pos: [0, 0, 0], rot: upright ? UPRIGHT : FLAT },
    panel_fit: { groove_depth: startSize(n.groove_d), cut_at: shop.doors.panel_cut_at, groove_width: startSize(n.groove_w) },
    glue_up: glueUp(Math.min(across, up)),
    place: { kind: 'fills', opening, fit: 'groove' },
    links: { 'dims.t': 'panel_t', 'panel_fit.groove_depth': 'groove_d', 'panel_fit.groove_width': 'groove_w' },
  })

  // A rail's tenon at each end, left then right.
  const railEnds = (rail: string, width: number): JointInput[] =>
    [stileL, stileR].map((stile): JointInput => {
      const params = mt
        ? {
            haunch: 'square',
            ...(width > shop.joints.double_tenon_over ? { twin: true } : {}),
            ...(spec.through !== undefined ? { through: spec.through } : {}),
          }
        : { stub: true }
      const links: Record<string, string> = mt ? { 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' } : {}
      return { id: ids('jnt_'), type: 'mortise_tenon', a: stile, b: rail, enabled: true, links, generated: null, params: MortiseTenonParamsSchema.parse(params) }
    })
  const joints = [...railEnds(railTop, n.top_rail_w), ...railEnds(railBottom, n.bottom_rail_w)]

  const block: FrameBlock = {
    id: blk,
    type: 'frame',
    name: spec.name,
    box: { kind: 'piece' },
    parent: null,
    shares: null,
    parts: { stile_l: stileL, stile_r: stileR, rail_top: railTop, rail_bottom: railBottom },
    root: { id: sec, split: null, fill: { kind: 'panel', board: panel, opening } },
    renamed: [],
  }

  return [
    { op: 'set_piece_size', size: [...spec.size] },
    ...numbers,
    ...[...stiles, ...rails].map((b): Op => ({ op: 'add_board', board: b })),
    { op: 'add_opening', opening: rectOpening(opening, { left: stileL, right: stileR, bottom: railBottom, top: railTop }) },
    { op: 'add_board', board: fill },
    ...joints.map((joint): Op => ({ op: 'add_joint', joint })),
    { op: 'set_block', block },
  ]
}

// ── makeSlabDoorOps ──────────────────────────────────────────────────────────

// An empty piece → a slab door: one board filling the piece's box (so a resized door follows its
// size), its grain along its longer side, glued up from `strips` (as few as the width needs, left
// out), and a slab block naming it. A panel with no panel fit is a glued-up board, not a floating
// panel: the cut list splits it into its strips.
export function makeSlabDoorOps(
  spec: { name: string; size: [number, number, number]; species: string; strips?: number },
  ids: IdMaker = randomIds,
): Op[] {
  const [w, h, t] = spec.size
  const blk = ids('blk_')
  const slab = ids('brd_')
  const whole = span(face('piece', 'min'), face('piece', 'max'))
  const upright = h >= w
  const strips = spec.strips ?? Math.ceil(Math.min(w, h) / DEFAULT_MAX_STRIP_WIDTH - 1e-9)
  return [
    { op: 'set_piece_size', size: [...spec.size] },
    {
      op: 'add_board',
      board: boardInput({
        id: slab,
        name: 'Door',
        kind: 'panel',
        species: spec.species,
        dims: { l: startSize(Math.max(w, h)), w: startSize(Math.min(w, h)), t: startSize(t) },
        transform: { pos: [0, 0, 0], rot: upright ? UPRIGHT : FLAT },
        glue_up: strips > 1 ? { max_strip_width: DEFAULT_MAX_STRIP_WIDTH, strips } : null,
        place: { kind: 'axes', x: whole, y: whole, z: whole },
      }),
    },
    {
      op: 'set_block',
      block: { id: blk, type: 'slab', name: spec.name, box: { kind: 'piece' }, parent: null, shares: null, parts: { slab }, renamed: [] },
    },
  ]
}

// ── Sections ─────────────────────────────────────────────────────────────────

// The model's frame block, if it has one.
export function frameBlock(model: Model): FrameBlock | null {
  return (model.blocks ?? []).find((b): b is FrameBlock => b.type === 'frame') ?? null
}

// Whether every section is split or filled, and every split has one more section than dividers:
// the shape the bounds of a section are read from (sectionPlaces). blockRefusals (validate.ts)
// refuses a block that isn't for its shape first; what reads its bounds waits until it is.
export const wellShaped = (s: Section): boolean =>
  !!s.split !== !!s.fill && (!s.split || (s.split.sections.length === s.split.dividers.length + 1 && s.split.sections.every(wellShaped)))

// The four parts whose faces bound a section (board ids): left and right along x, bottom and top
// along y.
export type SectionBounds = { left: string; right: string; bottom: string; top: string }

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

// Every section of a frame, parents before the sections they hold, each split's from the low
// coordinate. A section's words place it in its row (rowOf): a split nested in its parent's row
// adds none, and the sections in it are told among that row's.
export function sectionPlaces(block: FrameBlock): SectionPlace[] {
  const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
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
  visit(block.root, null, 0, { left: stile_l, right: stile_r, bottom: rail_bottom, top: rail_top }, [], null)
  return out
}

const placeOf = (block: FrameBlock, id: string): SectionPlace | undefined =>
  sectionPlaces(block).find((p) => p.section.id === id)

const noSection = (block: FrameBlock, id: string): Error =>
  new Error(`The door's layout (${block.id}) has no section ${id}: look it up with findSection first.`)

// The section `id`, the split section that holds it (null for the root) and its place among that
// split's sections (0 for the root); null when the block has no such section.
export function findSection(block: FrameBlock, id: string): { section: Section; parent: Section | null; index: number } | null {
  const p = placeOf(block, id)
  return p ? { section: p.section, parent: p.parent, index: p.index } : null
}

// The four parts that bound section `id`: the root's are the stiles and the top and bottom rails.
// Throws for a section the block doesn't have.
export function sectionBounds(block: FrameBlock, id: string): SectionBounds {
  const p = placeOf(block, id)
  if (!p) throw noSection(block, id)
  return p.bounds
}

// Where a section is, in words, from the outside in: "top section", "left section, upper section",
// "row 2 from the top"; "" for the root. Throws for a section the block doesn't have.
export function sectionWords(block: FrameBlock, sectionId: string): string {
  const p = placeOf(block, sectionId)
  if (!p) throw noSection(block, sectionId)
  return p.words.join(', ')
}

// The block with its section `id` replaced by `next` (the block as it was when it has none).
export function replaceSection(block: FrameBlock, id: string, next: Section): FrameBlock {
  const swap = (s: Section): Section =>
    s.id === id ? next : s.split ? { ...s, split: { ...s.split, sections: s.split.sections.map(swap) } } : s
  return { ...block, root: swap(block.root) }
}

// ── Glass corners ────────────────────────────────────────────────────────────

// The joints at the corners of each of a frame's glass sections held rabbet first (door design
// §5.5), each with the number its step follows: its opening's rabbet depth. Every joint the rules
// didn't make between a part bounding the section across and one bounding it up and down, of any
// kind, enabled or not. One list for both sides of R23: glassCorners picks those that step, and
// the corner refusals (validate.ts) those that must be able to. [] for a block not well shaped.
export type GlassCorner = { joint: Joint; depth: string }

export function glassCornerJoints(model: Model, block: FrameBlock): GlassCorner[] {
  if (!wellShaped(block.root)) return []
  const out: GlassCorner[] = []
  for (const { section, bounds } of sectionPlaces(block)) {
    const fill = section.fill
    if (fill?.kind !== 'glass' || fill.held !== 'rabbet_first') continue
    const o = model.openings.find((x) => x.id === fill.opening)
    if (o?.kind !== 'rect' || !o.rabbet) continue
    const across = [bounds.left, bounds.right]
    const up = [bounds.bottom, bounds.top]
    for (const joint of model.joints) {
      if (joint.generated) continue
      const { a, b } = joint
      if ((across.includes(a) && up.includes(b)) || (up.includes(a) && across.includes(b))) out.push({ joint, depth: o.rabbet.depth })
    }
  }
  return out
}

// The corner joints that step, by id, with the number the step follows: each mortise and tenon
// but a loose one, which has no shoulders (and is refused at a corner). Its shoulder on the back
// steps that far into the part it enters, filling the rabbet that part has along its edge.
export function glassCorners(model: Model, block: FrameBlock): Map<string, string> {
  const out = new Map<string, string>()
  for (const { joint, depth } of glassCornerJoints(model, block)) {
    if (joint.type === 'mortise_tenon' && !joint.params.loose) out.set(joint.id, depth)
  }
  return out
}

// The stepped shoulders a model's glass calls for, as ops; withNames (names.ts) appends them to
// every layout edit, so they follow the layout as the names do. A joint at a rabbet-first glass
// corner (glassCorners) steps on the back by following the rabbet's depth; a joint whose step
// follows a number and is at no such corner any more stops stepping (unlinked, then cleared). A
// step typed by hand, following no number, is left as it is.
export function shoulderOps(model: Model): Op[] {
  const want = new Map<string, string>()
  for (const block of model.blocks ?? []) {
    if (block.type === 'frame') for (const [id, depth] of glassCorners(model, block)) want.set(id, depth)
  }
  const out: Op[] = []
  for (const j of model.joints) {
    if (j.generated || j.type !== 'mortise_tenon') continue
    const follows = j.links['params.step']
    const depth = want.get(j.id)
    if (depth !== undefined) {
      if (follows === depth || (follows === undefined && j.params.step > 0)) continue
      out.push({ op: 'set_links', target: j.id, links: { 'params.step': depth } })
      if (j.params.step_face !== 'back') out.push({ op: 'update_joint', id: j.id, patch: { params: { step_face: 'back' } } })
    } else if (follows !== undefined) {
      out.push(
        { op: 'set_links', target: j.id, links: { 'params.step': null } },
        { op: 'update_joint', id: j.id, patch: { params: { step: null } } },
      )
    }
  }
  return out
}

// ── Roles ────────────────────────────────────────────────────────────────────

// The part a board plays in its block (furniture design §5.1). Named apart from the web's own
// PartRole (Task 14).
export type BlockPartRole =
  | { role: 'stile'; side: 'left' | 'right' }
  | { role: 'rail'; which: 'top' | 'bottom' }
  | { role: 'divider'; dir: 'rails' | 'mullions'; section: string; index: number }
  | { role: 'panel' | 'glass' | 'stop'; section: string }

// Each board a frame block names, by id, with its role: a divider by the section its split divides
// and its place among the split's dividers, a fill by the section it fills. A slab block's one board
// is the door itself and has no frame role (an empty map).
export function partRoles(block: Block): Map<string, BlockPartRole> {
  const roles = new Map<string, BlockPartRole>()
  if (block.type !== 'frame') return roles
  const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
  roles.set(stile_l, { role: 'stile', side: 'left' })
  roles.set(stile_r, { role: 'stile', side: 'right' })
  roles.set(rail_top, { role: 'rail', which: 'top' })
  roles.set(rail_bottom, { role: 'rail', which: 'bottom' })
  for (const { section } of sectionPlaces(block)) {
    section.split?.dividers.forEach((id, index) => roles.set(id, { role: 'divider', dir: section.split!.dir, section: section.id, index }))
    const fill = section.fill
    if (fill?.kind === 'panel') roles.set(fill.board, { role: 'panel', section: section.id })
    if (fill?.kind === 'glass') {
      roles.set(fill.board, { role: 'glass', section: section.id })
      for (const stop of fill.stops) roles.set(stop, { role: 'stop', section: section.id })
    }
  }
  return roles
}
