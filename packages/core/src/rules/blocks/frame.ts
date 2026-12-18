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
  makeHardwarePlacementId,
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
import type { Block, BlockBox, CaseBlock, DrawerBoxBlock, FrameBlock, Section } from './schema.js'
import { blockSections, isFaceFrame, sectionPlaces, type SectionBounds, type SectionPlace } from './tree.js'

// The section tree's readers live with what a block holds (tree.ts); the layout edits find them here.
export { childBounds, nestsIn, rowOf, sectionPlaces, type SectionBounds, type SectionPlace } from './tree.js'

// ── Ids ──────────────────────────────────────────────────────────────────────

export type IdMaker = (prefix: 'brd_' | 'jnt_' | 'opn_' | 'egv_' | 'blk_' | 'sec_' | 'hwp_') => string

const MAKERS = {
  brd_: makeBoardId,
  jnt_: makeJointId,
  opn_: makeOpeningId,
  egv_: makeEdgeGrooveId,
  blk_: makeBlockId,
  sec_: makeSectionId,
  hwp_: makeHardwarePlacementId,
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
const atEdge = (mine: 'min' | 'max', to: Anchor): AxisRule => ({ rule: 'at', mine, to, offset: 0 })
// From one face of block `blk`'s box to the other: a part through the door's thickness, or a slab
// filling its box.
export const through = (blk: string): AxisRule => span(face(blk, 'min'), face(blk, 'max'))

// Where a new block goes (build 2a, Task 3): its box, the block it sits in (null: the piece) and the
// block whose numbers it reads, having none of its own (a pair's second door). A door is made
// against its own block's box, so the same door can sit in a box in a bigger piece; PIECE_AT, the
// piece's box, is a door on its own, as build 1 made it.
export type BlockAt = { box: BlockBox; parent: string | null; shares?: string | null }
export const PIECE_AT: BlockAt = { box: { kind: 'piece' }, parent: null }

// The piece's size, set to a door's own when the door is the piece; nothing for a door in a box,
// which leaves the piece as it is.
const pieceSizeOps = (at: BlockAt, size: [number, number, number]): Op[] =>
  at.box.kind === 'piece' ? [{ op: 'set_piece_size', size: [...size] }] : []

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

// An empty piece, or an empty box `at` in a piece → a whole frame-and-panel door, one batch: the
// piece's size (only when the door is the piece: PIECE_AT); the block record, with the box, parent
// and partner `at` gives; the numbers, each owned by the block; the left stile and the right as
// its mirror about the block; the top and bottom rails between them, grooved on their inner edge;
// one opening bounded by the four; a panel filling it, its grain along its longer side; and the
// four rail joints. Every part is set against the block's box, never the piece, and runs through
// its thickness; a block whose box is the piece's reads the piece's box, so a door on its own
// evaluates exactly as one set against the piece. The block comes before the parts set against it
// (validateOps finds it there). `spec.size` is the size the parts start at; the rules size them
// to the box.
//
// A number the spec gives is the piece's own value. On an 'mt' door, tenon_len and tenon_t the spec
// leaves out follow How I build's rules, live in the piece. The top and bottom rails' tenons are
// haunched (their haunch fills the stile's groove at its end), doubled on a rail wider than How I
// build's threshold; a 'stub' door has stub tenons. Its parts carry the names partNames gives them.
export function makeFrameDoorOps(spec: FrameDoorSpec, shop: ShopDefaults, ids: IdMaker = randomIds, at: BlockAt = PIECE_AT): Op[] {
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
  const thick = through(blk)

  // Stood on end at the door's left edge, full height; its groove on its inner edge (local
  // bottom = world +x). The right stile is its reflection across the door's middle, groove and all.
  const stiles: BoardInput[] = [
    frame({
      id: stileL,
      name: 'Left stile',
      dims: { l: startSize(h), w: startSize(n.stile_w), t: startSize(t) },
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      edge_grooves: [groove(ids('egv_'), 'bottom', n.groove_d, n.groove_w)],
      place: { kind: 'axes', x: atEdge('min', face(blk, 'min')), y: through(blk), z: thick },
      links: { 'dims.w': 'stile_w', ...GROOVE_LINKS },
    }),
    frame({
      id: stileR,
      name: 'Right stile',
      dims: { l: startSize(h), w: startSize(n.stile_w), t: startSize(t) },
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      place: { kind: 'mirror', of: stileL, axis: 'x', about: blk },
    }),
  ]
  const rails: BoardInput[] = [
    frame({
      id: railTop,
      name: 'Top rail',
      dims: { l: railLength, w: startSize(n.top_rail_w), t: startSize(t) },
      edge_grooves: [groove(ids('egv_'), 'bottom', n.groove_d, n.groove_w)],
      place: { kind: 'axes', x: betweenStiles, y: atEdge('max', face(blk, 'max')), z: thick },
      links: { 'dims.w': 'top_rail_w', ...GROOVE_LINKS },
    }),
    frame({
      id: railBottom,
      name: 'Bottom rail',
      dims: { l: railLength, w: startSize(n.bottom_rail_w), t: startSize(t) },
      edge_grooves: [groove(ids('egv_'), 'top', n.groove_d, n.groove_w)],
      place: { kind: 'axes', x: betweenStiles, y: atEdge('min', face(blk, 'min')), z: thick },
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
    use: 'door',
    name: spec.name,
    box: at.box,
    parent: at.parent,
    shares: at.shares ?? null,
    parts: { stile_l: stileL, stile_r: stileR, rail_top: railTop, rail_bottom: railBottom },
    root: { id: sec, split: null, fill: { kind: 'panel', board: panel, opening } },
    renamed: [],
  }

  return [
    ...pieceSizeOps(at, spec.size),
    { op: 'set_block', block },
    ...numbers,
    ...[...stiles, ...rails].map((b): Op => ({ op: 'add_board', board: b })),
    { op: 'add_opening', opening: rectOpening(opening, { left: stileL, right: stileR, bottom: railBottom, top: railTop }) },
    { op: 'add_board', board: fill },
    ...joints.map((joint): Op => ({ op: 'add_joint', joint })),
  ]
}

// ── makeSlabDoorOps ──────────────────────────────────────────────────────────

// An empty piece, or an empty box `at` in a piece → a slab door: the piece's size (only when the
// door is the piece), a slab block naming its board, and one board filling the block's box (so a
// resized door follows its size), its grain along its longer side, glued up from `strips` (as few
// as the width needs, left out). A panel with no panel fit is a glued-up board, not a floating
// panel: the cut list splits it into its strips.
export function makeSlabDoorOps(
  spec: { name: string; size: [number, number, number]; species: string; strips?: number },
  ids: IdMaker = randomIds,
  at: BlockAt = PIECE_AT,
): Op[] {
  const [w, h, t] = spec.size
  const blk = ids('blk_')
  const slab = ids('brd_')
  const whole = through(blk)
  const upright = h >= w
  const strips = spec.strips ?? Math.ceil(Math.min(w, h) / DEFAULT_MAX_STRIP_WIDTH - 1e-9)
  const block: Block = { id: blk, type: 'slab', name: spec.name, box: at.box, parent: at.parent, shares: at.shares ?? null, parts: { slab }, renamed: [] }
  return [
    ...pieceSizeOps(at, spec.size),
    { op: 'set_block', block },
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
  ]
}

// ── Sections ─────────────────────────────────────────────────────────────────

// The frame block `id`; with no id, the model's first door: its first frame block that is a door and
// sits in no other block (build 1's one door, a door on its own), not a cabinet's face frame nor a
// door held in its opening. Null when there is no such frame.
export function frameBlock(model: Model, id?: string): FrameBlock | null {
  const frames = (model.blocks ?? []).filter((b): b is FrameBlock => b.type === 'frame')
  return (id === undefined ? frames.find((b) => !b.parent && !isFaceFrame(b)) : frames.find((b) => b.id === id)) ?? null
}

// Whether every section is split or filled, and every split has one more section than dividers:
// the shape the bounds of a section are read from (sectionPlaces). blockRefusals (validate.ts)
// refuses a block that isn't for its shape first; what reads its bounds waits until it is.
export const wellShaped = (s: Section): boolean =>
  !!s.split !== !!s.fill && (!s.split || (s.split.sections.length === s.split.dividers.length + 1 && s.split.sections.every(wellShaped)))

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

// The block, a frame or a case, with its section `id` replaced by `next` (the block as it was when it
// has none).
export function replaceSection<B extends FrameBlock | CaseBlock>(block: B, id: string, next: Section): B {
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

// The part a board plays in its block (furniture design §5.1; cabinets design §5.2). Named apart from
// the web's own PartRole (Task 14).
//   - a frame's (a door's or a face frame's): stiles, rails, dividers, and a door's panels, glass and stops;
//   - a case's: its sides, bottom, back, top or stretchers, nailer, base parts and slide supports
//     (each with the face frame mullion it is behind), its dividers (fixed shelves and partitions)
//     and its adjustable shelves;
//   - a drawer box's: its front, sides, bottom and back, its slide spacers and its runners.
export type BlockPartRole =
  | { role: 'stile'; side: 'left' | 'right' }
  | { role: 'rail'; which: 'top' | 'bottom' }
  | { role: 'divider'; dir: 'rails' | 'mullions'; section: string; index: number }
  | { role: 'panel' | 'glass' | 'stop'; section: string }
  | { role: 'side'; side: 'left' | 'right' }
  | { role: 'bottom' | 'back' | 'top' | 'nailer' }
  | { role: 'stretcher'; which: 'front' | 'back' }
  | { role: 'base'; which: CaseBasePart }
  | { role: 'support'; mullion: string }
  | { role: 'shelf'; section: string }
  | { role: 'front' | 'spacer' | 'runner' }

// What each board of a case's `base` is, by the base it is (rules/blocks/schema.ts CasePartsSchema).
export type CaseBasePart = 'front' | 'back' | 'left_rail' | 'right_rail' | 'toe_kick'
export const BASE_PARTS: Record<CaseBlock['choices']['base'], CaseBasePart[]> = {
  separate: ['front', 'back', 'left_rail', 'right_rail'],
  notched: ['toe_kick'],
  none: [],
}

// Each board a frame or case block names, by id, with its role: a divider by the section its split
// divides and its place among the split's dividers, a fill by the section it fills. A face frame's
// openings hold blocks, not boards, so its fills have no roles. A slab block's one board is the door
// itself and has no frame role (an empty map). A drawer box's parts have theirs (drawerBoxRoles).
export function partRoles(block: Block): Map<string, BlockPartRole> {
  const roles = new Map<string, BlockPartRole>()
  if (block.type === 'slab') return roles
  if (block.type === 'drawer_box') return drawerBoxRoles(block, roles)
  if (block.type === 'case') caseRoles(block, roles)
  else {
    const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
    roles.set(stile_l, { role: 'stile', side: 'left' })
    roles.set(stile_r, { role: 'stile', side: 'right' })
    roles.set(rail_top, { role: 'rail', which: 'top' })
    roles.set(rail_bottom, { role: 'rail', which: 'bottom' })
  }
  for (const section of blockSections(block)) {
    section.split?.dividers.forEach((id, index) => roles.set(id, { role: 'divider', dir: section.split!.dir, section: section.id, index }))
    const fill = section.fill
    if (fill?.kind === 'panel') roles.set(fill.board, { role: 'panel', section: section.id })
    if (fill?.kind === 'glass') {
      roles.set(fill.board, { role: 'glass', section: section.id })
      for (const stop of fill.stops) roles.set(stop, { role: 'stop', section: section.id })
    }
    if (fill?.kind === 'shelves') for (const id of fill.boards) roles.set(id, { role: 'shelf', section: section.id })
  }
  return roles
}

function caseRoles(block: CaseBlock, roles: Map<string, BlockPartRole>): void {
  const p = block.parts
  roles.set(p.side_l, { role: 'side', side: 'left' })
  roles.set(p.side_r, { role: 'side', side: 'right' })
  roles.set(p.bottom, { role: 'bottom' })
  if (p.back) roles.set(p.back, { role: 'back' })
  if (p.top) roles.set(p.top, { role: 'top' })
  if (p.stretchers) {
    roles.set(p.stretchers[0], { role: 'stretcher', which: 'front' })
    roles.set(p.stretchers[1], { role: 'stretcher', which: 'back' })
  }
  if (p.nailer) roles.set(p.nailer, { role: 'nailer' })
  const base = BASE_PARTS[block.choices.base]
  p.base.forEach((id, k) => {
    if (base[k]) roles.set(id, { role: 'base', which: base[k] })
  })
  for (const s of p.supports) roles.set(s.board, { role: 'support', mullion: s.mullion })
}

function drawerBoxRoles(block: DrawerBoxBlock, roles: Map<string, BlockPartRole>): Map<string, BlockPartRole> {
  const p = block.parts
  if (p.front) roles.set(p.front, { role: 'front' })
  roles.set(p.side_l, { role: 'side', side: 'left' })
  roles.set(p.side_r, { role: 'side', side: 'right' })
  roles.set(p.bottom, { role: 'bottom' })
  roles.set(p.back, { role: 'back' })
  for (const id of p.spacers ?? []) roles.set(id, { role: 'spacer' })
  for (const id of p.runners ?? []) roles.set(id, { role: 'runner' })
  return roles
}
