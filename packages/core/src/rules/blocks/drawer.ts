// Drawers in a face frame's openings (build 2a, Task 12; cabinets design §5.4, plan D4 and D5). A
// drawer fill holds two blocks: the front, a slab (or a door style) placed like a door (openingFill.ts
// placeFrontBlock), and the box, a drawer_box block whose box the opening and the slide give:
//   - across: the opening, less the slide's side clearance each side;
//   - up: the opening, less its bottom clearance at the bottom and its top clearance at the top;
//   - deep: the longest of the slide's lengths that fits between the front (its back face; its front
//     face for an integral front) and the case's Back, less the slide's back clearance; a slide with
//     no lengths (wooden runners) takes the whole room.
// The box's numbers are its own (D5): How I build's box (`shop.drawers`), and the slide's clearances
// (source `block`). Its parts are set against its box (D4): a Box front across its front end (none
// for an integral front, whose board the sides join instead); the Left and Right sides along it; the
// Bottom in grooves in the sides and the front, bottom_up off the box's lower edge; the Back in
// dadoes back_in from the sides' rear ends, on the bottom, or, for the other joints, across the sides'
// rear ends, the box's full height, the sides set against its front face (so each joint's hidden
// length makes them as long as it calls for) and the bottom in a groove in it too (boxLayout).
//
// What stands behind each side of the opening carries the slide: a case side behind a stile, a case
// partition behind a mullion (one whose x extent lies within the mullion's, ½″ either way, and spans
// the drawer's height). A Slide spacer (the box's) fills the gap from that part's face to the opening's
// edge, when there is more than 1/32″ of it. A mullion with nothing behind it has a Slide support
// behind it instead: a case part (case.parts.supports), 3″ tall, from the Back to the face frame; or,
// where the nailer stands at its height and it can't pass through it, from the nailer's front face,
// screwed to it. Each backs the slide's mounting line (mountOf): the box's middle for a side-mount slide, the
// runners' middle for wooden runners. withNames (names.ts) brings both into line with the drawers and what stands
// behind them after every edit (drawerWork), so a partition put in or taken out, a new mullion or a
// resize leaves each drawer the spacers and supports it calls for. A drawer on wooden runners rides
// on two Runners under its sides.
//
// The edits: a drawer made in an opening (setOpeningFill, through drawerIn), its slide changed
// (setDrawerSlide), one end's joint changed (setDrawerJoint), its front changed (setDrawerFront); each
// one batch ending with withNames. A new front keeps the box, and its parts as they stand. Its fill hooks (registered at the end) make a new section's drawer
// like a kept one, take one out, and move one to a new opening.

import type { Board } from '../../board.js'
import { fmtInches } from '../../cutlist/format.js'
import { worldAABB } from '../../geometry/aabb.js'
import { BoxJointParamsSchema, ButtParamsSchema, DovetailParamsSchema, HousingParamsSchema, RabbetParamsSchema } from '../../joint.js'
import type { Model } from '../../model.js'
import type { Op, SetNumberOp } from '../../ops.js'
import {
  DrawerBackJointSchema,
  DrawerFrontJointSchema,
  type DrawerBackJoint,
  type DrawerFrontJoint,
  type ShopDefaults,
} from '../../shop.js'
import type { BoxOf } from '../anchors.js'
import { boxesOf } from '../blockBoxes.js'
import type { Box3 } from '../boxRules.js'
import type { AxisExplain, Explain } from '../evaluate.js'
import type { NumberExpr } from '../numberRules.js'
import { HardwareTypeSchema, whatOf, type Anchor, type AxisRule, type HardwareType, type Placement, type SlideSpec } from '../schema.js'
import { findNumber } from '../scope.js'
import { swapBoxAxis, swapPlace } from './case.js'
import { registerFill } from './fillRegistry.js'
import { boardInput, face, randomIds, rectOpening, span, startSize, through, type BoardInput, type IdMaker, type JointInput } from './frame.js'
import { hooksOf, onFrame, openBlock, type Laid } from './kits.js'
import { withNames } from './names.js'
import {
  canon,
  clearBlocksOps,
  clearFillOps,
  keptFitNumbers,
  keptNumbers,
  openingAt,
  placeFrontBlock,
  slabStyle,
  withFill,
  woodOf,
  type Fit,
  type Style,
} from './openingFill.js'
import { doorEntryRefusal, extractDoor } from './place.js'
import type { BlockBox, CaseBlock, DrawerBoxBlock, Fill, FrameBlock } from './schema.js'
import { openingSize } from './split.js'
import { blockBoards, blockById, heldName, holderOf, isDoorBlock, isFaceFrame, sectionPlaces, type SectionBounds, type SectionPlace } from './tree.js'

type DrawerFill = Extract<Fill, { kind: 'drawer' }>
type Attached = DrawerFill['attached']
type Joints = DrawerBoxBlock['choices']
type Slide = HardwareType & { slide: SlideSpec }
type Edge = 'left' | 'right'

const EPS = 1e-9
const SUPPORT_H = 3 // a slide support's height, on the drawer's middle
const SPACER_W = 2 // a slide spacer's height, on the box's middle
const MIN_GAP = 1 / 32 // a gap this small takes no spacer
const NEAR = 0.5 // how far past a mullion's edges a partition behind it may lie

// A part standing on its end, its length front to back and its width up (a side, a spacer, a
// support, a runner); the bottom lying flat, its length front to back and its width across.
const END_ON: [number, number, number] = [0, 90, 0]
const LYING: [number, number, number] = [90, 0, 90]

const at = (mine: 'min' | 'max' | 'mid', to: Anchor, offset = 0): AxisRule => ({ rule: 'at', mine, to, offset })
const minus = (name: string): NumberExpr => ({ op: 'sub', a: 0, b: { n: name } })
const turned = (rot: [number, number, number]): BoardInput['transform'] => ({ pos: [0, 0, 0], rot })
const size = (l: number, w: number, t: number) => ({ l: startSize(l), w: startSize(w), t: startSize(t) })
const round9 = (v: number): number => Math.round(v * 1e9) / 1e9
const addBoard = (board: BoardInput): Op => ({ op: 'add_board', board })
const addJoint = (joint: JointInput): Op => ({ op: 'add_joint', joint })

// A slide entry as a drawer keeps it (parsed: the fill's copy); null for one with no slide figures.
function slideEntry(slide: unknown): Slide | null {
  const parsed = HardwareTypeSchema.safeParse(slide)
  return parsed.success && parsed.data.slide ? (parsed.data as Slide) : null
}
const isRunners = (slide: Pick<HardwareType, 'kind'> & Partial<Pick<HardwareType, 'what'>>): boolean => whatOf(slide) === 'runners'

// The lengths the box's `longest` rule picks from: the slide's, each once, shortest first.
const lengthsOf = (spec: SlideSpec): number[] =>
  [...new Set(spec.lengths.filter((l) => Number.isFinite(l) && l > 0))].sort((a, b) => a - b)

// ── The box's numbers ────────────────────────────────────────────────────────

type Clearance = 'side_clear' | 'top_clear' | 'bottom_clear' | 'back_clear'
const SLIDE_NUMBERS: [Clearance, string][] = [
  ['side_clear', 'Slide side clearance'],
  ['top_clear', 'Slide top clearance'],
  ['bottom_clear', 'Slide bottom clearance'],
  ['back_clear', 'Slide back clearance'],
]
const slideNumber = (name: string, label: string, value: number, block: string | null = null): SetNumberOp => ({
  op: 'set_number',
  name,
  value,
  label,
  group: 'Slide',
  block,
  source: 'block',
})
const bottomUp = (spec: SlideSpec, shop: ShopDefaults, block: string | null = null): SetNumberOp => ({
  op: 'set_number',
  name: 'bottom_up',
  value: spec.bottom_recess ?? shop.drawers.bottom_up,
  label: 'Bottom up from the edge',
  group: 'Box',
  block,
  source: spec.bottom_recess !== null ? 'block' : 'how_i_build',
})

// A new box's numbers (D5), its block left to fill in: How I build's box, with the bottom up as far as
// the slide's recess needs (when it says), and the slide's clearances.
function newBoxNumbers(shop: ShopDefaults, spec: SlideSpec): SetNumberOp[] {
  const d = shop.drawers
  const box = (name: string, label: string, value: number): SetNumberOp => ({ op: 'set_number', name, value, label, group: 'Box', block: null, source: 'how_i_build' })
  return [
    box('box_t', 'Box stock', d.stock_t),
    box('bottom_t', 'Bottom thickness', d.bottom_t),
    bottomUp(spec, shop),
    box('box_dado_d', 'Dado and groove depth', d.dado_d),
    box('back_in', 'Back in from the end', d.back_in),
    ...SLIDE_NUMBERS.map(([name, label]) => slideNumber(name, label, spec[name])),
  ]
}

// ── The joints ───────────────────────────────────────────────────────────────

const jointOf = (id: string, a: string, b: string) => ({ id, a, b, enabled: true, generated: null })
const housing = (id: string, a: string, b: string, depth: number, linked: boolean): JointInput => ({
  ...jointOf(id, a, b),
  type: 'housing',
  links: linked ? { 'params.depth': 'box_dado_d' } : {},
  params: HousingParamsSchema.parse(depth > 0 ? { depth } : {}),
})

// The joint of the box's end board `end` (its front, the front's board, or its back) and side `side`,
// as the end's choice makes it: dovetails (half-blind or through), a box joint or a rabbet with the end
// the board cut first (`a`), dowels; at the back, a dado: the side housing the back.
function endJoint(choice: DrawerFrontJoint | DrawerBackJoint, end: string, side: string, depth: number, id: string): JointInput {
  switch (choice) {
    case 'half_blind':
      return { ...jointOf(id, end, side), type: 'dovetail', links: {}, params: DovetailParamsSchema.parse({ variant: 'half_blind' }) }
    case 'through':
      return { ...jointOf(id, end, side), type: 'dovetail', links: {}, params: DovetailParamsSchema.parse({ variant: 'through' }) }
    case 'box':
      return { ...jointOf(id, end, side), type: 'box_joint', links: {}, params: BoxJointParamsSchema.parse({}) }
    case 'rabbet':
      return { ...jointOf(id, end, side), type: 'rabbet', links: {}, params: RabbetParamsSchema.parse({}) }
    case 'dowels':
      return { ...jointOf(id, end, side), type: 'butt', links: {}, params: ButtParamsSchema.parse({ fastener: 'dowel' }) }
    case 'dado':
      return housing(id, side, end, depth, true)
  }
}

// ── What stands behind the opening ───────────────────────────────────────────

// The case the face frame sits in; null for a face frame in none.
function caseOf(model: Model, ff: FrameBlock): CaseBlock | null {
  const c = ff.parent ? blockById(model, ff.parent) : undefined
  return c?.type === 'case' ? c : null
}

// The face a drawer's depth is measured to, and its runners and supports run from: the case's Back's
// front face, else the case's back, else the piece's.
const backFace = (c: CaseBlock | null): Anchor => (c ? (c.parts.back ? face(c.parts.back, 'max') : face(c.id, 'min')) : face('piece', 'min'))

// The case partition behind a mullion (`m`, its world box): one whose x extent lies within the
// mullion's, NEAR either way, and which runs the height `ys` of the drawer; null for none.
function partitionBehind(boards: Map<string, Board>, c: CaseBlock, m: Box3, ys: [number, number]): string | null {
  for (const { section } of sectionPlaces(c)) {
    if (section.split?.dir !== 'mullions') continue
    for (const id of section.split.dividers) {
      const b = boards.get(id)
      if (!b) continue
      const p = worldAABB(b)
      const within = p.min[0] >= m.min[0] - NEAR - EPS && p.max[0] <= m.max[0] + NEAR + EPS
      if (within && p.min[1] <= ys[0] + EPS && p.max[1] >= ys[1] - EPS) return id
    }
  }
  return null
}

// The face frame's mullions: the dividers of its mullion splits.
const mullionsOf = (ff: FrameBlock): Set<string> =>
  new Set(sectionPlaces(ff).flatMap((p) => (p.section.split?.dir === 'mullions' ? p.section.split.dividers : [])))

// What stands behind edge `edge` of the opening between `bounds`, for a drawer `ys` tall (D4): the
// one reader the spacers and the supports share.
//   - a case side behind a face frame stile, or a partition behind a mullion: `part`, and the `gap`
//     from its face to the edge, which a spacer fills when it is more than MIN_GAP;
//   - a mullion with nothing behind it: `mullion`, which wants a slide support;
//   - null: an edge the model lacks, or one with no case side to find.
type Behind = { edge: Edge; part: string; gap: number } | { edge: Edge; mullion: string }
function behindEdge(
  boards: Map<string, Board>,
  ff: FrameBlock,
  c: CaseBlock,
  bounds: SectionBounds,
  edge: Edge,
  ys: [number, number],
  mullions: ReadonlySet<string>,
): Behind | null {
  const board = boards.get(bounds[edge])
  if (!board) return null
  const e = worldAABB(board)
  let part: string | null
  if (board.id === (edge === 'left' ? ff.parts.stile_l : ff.parts.stile_r)) part = edge === 'left' ? c.parts.side_l : c.parts.side_r
  else if (mullions.has(board.id)) {
    part = partitionBehind(boards, c, e, ys)
    if (part === null) return { edge, mullion: board.id }
  } else return null
  const p = boards.get(part)
  if (!p) return null
  return { edge, part: p.id, gap: edge === 'left' ? e.max[0] - worldAABB(p).max[0] : worldAABB(p).min[0] - e.min[0] }
}

// A spacer's placement: against the opening's edge, running out from it (its thickness the gap,
// which drawerWork keeps in line), 2″ tall on the slide's mounting line (`y`, mountOf), from box
// `blk`'s back end to the case's front. It is set against nothing the drawer can outlive, so the part
// behind it can change or go (a partition taken out) and the spacers follow after.
const spacerPlace = (edge: Edge, opening: string, y: AxisRule, blk: string, caseId: string): Placement => ({
  kind: 'axes',
  x: edge === 'left' ? at('max', face(opening, 'min')) : at('min', face(opening, 'max')),
  y,
  z: span(face(blk, 'min'), face(caseId, 'max')),
})

// The two runners under a box's sides, the slide's section, their tops level with the opening's
// bottom, from the case's back to the face frame.
function runnerBoards(slide: Slide, ff: FrameBlock, c: CaseBlock | null, opening: string, blk: string, wood: string, depth: number, ids: IdMaker): BoardInput[] {
  if (!isRunners(slide)) return []
  const [t, w] = slide.size
  return (['min', 'max'] as const).map((side) =>
    boardInput({
      id: ids('brd_'),
      name: 'Runner',
      species: wood,
      dims: size(depth, w, t),
      transform: turned(END_ON),
      place: { kind: 'axes', x: at(side, face(blk, side)), y: at('max', face(opening, 'min')), z: span(backFace(c), face(ff.id, 'min')) },
    }),
  )
}

// ── Making a drawer ──────────────────────────────────────────────────────────

// What a new drawer is: its front's fit, how it is attached, its slide, its front's style and fit
// numbers, its box's joints and numbers (their block left to fill in), and its stock.
type Make = {
  fit: Fit
  attached: Attached
  slide: Slide
  style: Style
  frontNumbers: SetNumberOp[]
  joints: Joints
  boxNumbers: SetNumberOp[]
  stock: string
  bottomStock: string
}
// The opening's size, as the rules will make it: its parts start at the sizes it gives.
type Room = { across: number; up: number }

// The slab board of front block `id` among `ops` (a front just placed), or of the model's; null for a
// front that isn't a slab.
function slabIn(ops: Op[], id: string): string | null {
  for (const o of ops) if (o.op === 'set_block' && o.block.id === id) return o.block.type === 'slab' ? o.block.parts.slab : null
  return null
}

// The ids of a box and its parts, and the board its front end is: its Box front, or an integral
// front's board.
type BoxIds = { blk: string; sideL: string; sideR: string; bottom: string; back: string; end: string }
// A part's placement and the links it follows.
type PartAt = { place: Placement; links: Record<string, string> }

// Where the back, the sides and the bottom go for the back's joint (D4):
//   - a dado: the back in dadoes back_in from the box's back end, between the sides, standing on the
//     bottom, which runs back under it to its back face; the sides from the box's back end;
//   - the others (through or box joints, a rabbet): the back across the sides' rear ends, the box's
//     full height, with the bottom in a groove in it too; the sides from its front face, so the
//     hidden length their joint gives (hidden.ts) makes each as long as that joint calls for: the
//     back's thickness for a box joint or through dovetails, a rabbet's depth. (A back standing on the
//     bottom here would read the bottom, which reads the sides, which read the back: a cycle.)
// `v`: the box's groove depth, the back's inset and the bottom's height, as they stand.
function boxLayout(k: BoxIds, dadoBack: boolean, v: { dado: number; backIn: number; up: number }): { back: PartAt; side: PartAt; bottom: PartAt } {
  const { blk, sideL, sideR, bottom, back, end } = k
  const from = dadoBack ? face(blk, 'min') : face(back, 'max')
  const inBy = dadoBack && v.backIn > 0 ? v.backIn : 0
  return {
    back: dadoBack
      ? {
          place: { kind: 'axes', x: span(face(sideL, 'max'), face(sideR, 'min')), y: span(face(bottom, 'max'), face(blk, 'max')), z: at('min', face(blk, 'min'), inBy) },
          links: { 'dims.t': 'box_t', 'place.z.offset': 'back_in' },
        }
      : { place: { kind: 'axes', x: through(blk), y: through(blk), z: at('min', face(blk, 'min')) }, links: { 'dims.t': 'box_t' } },
    side: { place: { kind: 'axes', x: at('min', face(blk, 'min')), y: through(blk), z: span(from, face(end, 'min')) }, links: { 'dims.t': 'box_t' } },
    bottom: {
      place: {
        kind: 'axes',
        x: { rule: 'span', from: face(sideL, 'max'), to: face(sideR, 'min'), extend: [v.dado, v.dado] },
        y: at('min', face(blk, 'min'), v.up),
        z: { rule: 'span', from, to: face(end, 'min'), extend: [inBy > 0 ? -inBy : 0, 0] },
      },
      links: {
        'dims.t': 'bottom_t',
        'place.x.extend.0': 'box_dado_d',
        'place.x.extend.1': 'box_dado_d',
        'place.y.offset': 'bottom_up',
        ...(dadoBack ? { 'place.z.extend.0': '-back_in' } : {}),
      },
    },
  }
}

// The grooves the bottom sits in: in both sides and the front end, and in a back across the sides'
// ends. A front's board is the front block's, whose numbers the groove's depth can't follow.
const bottomGrooves = (k: BoxIds, dadoBack: boolean, slab: string | null, dado: number, ids: IdMaker): JointInput[] =>
  [k.sideL, k.sideR, k.end, ...(dadoBack ? [] : [k.back])].map((a) => housing(ids('jnt_'), a, k.bottom, dado, a !== slab))

// A Box front across the box's front end.
const boxFrontBoard = (id: string, blk: string, species: string, w: number, h: number, t: number): BoardInput =>
  boardInput({
    id,
    name: 'Box front',
    species,
    dims: size(w, h, t),
    place: { kind: 'axes', x: through(blk), y: through(blk), z: at('max', face(blk, 'max')) },
    links: { 'dims.t': 'box_t' },
  })

// A drawer in the opening `opening` of face frame `ff`, its section's words `words`: its front
// (placeFrontBlock), its box and the box's numbers, its parts, its joints, one batch; and the fill that
// holds them. Its spacers are withNames's (drawerWork), as the parts behind the opening call for.
// Null for an integral front that isn't a slab.
function makeDrawer(
  model: Model,
  ff: FrameBlock,
  words: string[],
  opening: string,
  room: Room,
  make: Make,
  ids: IdMaker,
): { ops: Op[]; fill: DrawerFill } | null {
  const c = caseOf(model, ff)
  const front = placeFrontBlock(model, ff, words, opening, make.fit, 'whole', 'Drawer front', make.style, null, make.frontNumbers, ids)
  const slab = slabIn(front.ops, front.block)
  const integral = make.attached === 'integral'
  if (integral && slab === null) return null

  const value = (name: string): number => {
    const v = make.boxNumbers.find((n) => n.name === name)?.value
    return v !== undefined && Number.isFinite(v) ? v : 0
  }
  const [t, dado, backIn, bottomT, up] = ['box_t', 'box_dado_d', 'back_in', 'bottom_t', 'bottom_up'].map(value)
  const spec = make.slide.slide
  const lengths = lengthsOf(spec)
  const boxW = room.across - 2 * value('side_clear')
  const boxH = room.up - value('top_clear') - value('bottom_clear')
  const depth = lengths[lengths.length - 1] ?? 18 // a start: the rules size it
  const wood = woodOf(model, ff) ?? make.stock

  const blk = ids('blk_')
  const boxFront = integral ? null : ids('brd_')
  const end = boxFront ?? slab!
  const [sideL, sideR, bottom, back] = [ids('brd_'), ids('brd_'), ids('brd_'), ids('brd_')]
  const dadoBack = make.joints.back_joint === 'dado'
  const box: BlockBox = {
    kind: 'axes',
    x: { rule: 'span', from: face(opening, 'min'), to: face(opening, 'max'), extend: [minus('side_clear'), minus('side_clear')] },
    y: { rule: 'span', from: face(opening, 'min'), to: face(opening, 'max'), extend: [minus('bottom_clear'), minus('top_clear')] },
    z: { rule: 'longest', mine: 'max', to: face(front.block, integral ? 'max' : 'min'), room_to: backFace(c), clear: { n: 'back_clear' }, lengths },
  }

  const k: BoxIds = { blk, sideL, sideR, bottom, back, end }
  const at_ = boxLayout(k, dadoBack, { dado, backIn, up })
  const sides: BoardInput[] = [
    boardInput({ id: sideL, name: 'Left side', species: make.stock, dims: size(depth, boxH, t), transform: turned(END_ON), ...at_.side }),
    boardInput({
      id: sideR,
      name: 'Right side',
      species: make.stock,
      dims: size(depth, boxH, t),
      transform: turned(END_ON),
      place: { kind: 'mirror', of: sideL, axis: 'x', about: blk },
    }),
  ]
  const bottomBoard = boardInput({
    id: bottom,
    name: 'Bottom',
    kind: 'sheet',
    species: make.bottomStock,
    dims: size(depth, boxW - 2 * t + 2 * dado, bottomT),
    transform: turned(LYING),
    ...at_.bottom,
  })
  const backBoard = boardInput({
    id: back,
    name: 'Back',
    species: make.stock,
    dims: dadoBack ? size(boxW - 2 * t + 2 * dado, boxH - up - bottomT, t) : size(boxW, boxH, t),
    ...at_.back,
  })
  // Each part after what it is set against: a back in dadoes stands on the bottom between the sides;
  // one across their ends comes first, the sides and the bottom set against it.
  const parts: BoardInput[] = [
    ...(boxFront ? [boxFrontBoard(boxFront, blk, make.stock, boxW, boxH, t)] : []),
    ...(dadoBack ? [...sides, bottomBoard, backBoard] : [backBoard, ...sides, bottomBoard]),
  ]
  const runners = runnerBoards(make.slide, ff, c, opening, blk, wood, depth, ids)

  const joints: JointInput[] = [
    ...[sideL, sideR].map((s) => endJoint(make.joints.front_joint, end, s, dado, ids('jnt_'))),
    ...[sideL, sideR].map((s) => endJoint(make.joints.back_joint, back, s, dado, ids('jnt_'))),
    ...bottomGrooves(k, dadoBack, slab, dado, ids),
  ]

  const record: DrawerBoxBlock = {
    id: blk,
    type: 'drawer_box',
    name: heldName('Drawer box', words),
    box,
    parent: ff.id,
    shares: null,
    renamed: [],
    parts: { front: boxFront, side_l: sideL, side_r: sideR, bottom, back, spacers: [], runners: runners.map((b) => b.id!) },
    choices: { ...make.joints },
  }
  const ops: Op[] = [
    ...front.ops,
    { op: 'set_block', block: record },
    ...make.boxNumbers.map((n): Op => ({ ...n, block: blk })),
    ...[...parts, ...runners].map(addBoard),
    ...joints.map(addJoint),
  ]
  return { ops, fill: { kind: 'drawer', opening, front: front.block, box: blk, fit: make.fit, attached: make.attached, slide: make.slide } }
}

// A drawer in section `place` of `laid`'s face frame `ff`, as setOpeningFill makes it: its front
// fitted `fit` from `style` with the fit `numbers`, attached as How I build says; its box on `slide`
// with How I build's joints, numbers and stock. Null for a slide entry with no slide figures, or a
// section with no opening.
export function drawerIn(
  laid: Laid,
  ff: FrameBlock,
  place: SectionPlace,
  how: { fit: Fit; style: Style; numbers: SetNumberOp[]; slide: HardwareType },
): { ops: Op[]; fill: DrawerFill } | null {
  const slide = slideEntry(how.slide)
  const opening = place.section.fill?.opening
  if (!slide || !opening) return null
  const d = laid.shop.drawers
  const { x, y } = openingSize(laid, place.bounds)
  const make: Make = {
    fit: how.fit,
    attached: d.front,
    slide,
    style: how.style,
    frontNumbers: how.numbers,
    joints: { front_joint: d.front_joint, back_joint: d.back_joint },
    boxNumbers: newBoxNumbers(laid.shop, slide.slide),
    stock: d.stock,
    bottomStock: d.bottom_stock,
  }
  return makeDrawer(laid.model, ff, place.words, opening, { across: x[1] - x[0], up: y[1] - y[0] }, make, laid.ids)
}

// A drawer like `fill` with its front made from `style`: its fit, attachment, slide, joints, numbers
// and stock as they stand. Null when its box isn't a drawer box, or its slide has no slide figures.
function makeLike(model: Model, fill: DrawerFill, style: Style, shop: ShopDefaults): Make | null {
  const box = blockById(model, fill.box)
  const slide = slideEntry(fill.slide)
  if (box?.type !== 'drawer_box' || !slide) return null
  const species = (id: string): string | undefined => model.boards.find((b) => b.id === id)?.species
  return {
    fit: fill.fit,
    attached: fill.attached,
    slide,
    style,
    frontNumbers: keptFitNumbers(model, fill.front),
    joints: { ...box.choices },
    boxNumbers: keptNumbers(model, box.id),
    stock: species(box.parts.side_l) ?? shop.drawers.stock,
    bottomStock: species(box.parts.bottom) ?? shop.drawers.bottom_stock,
  }
}

// The drawer in section `sectionId` of face frame `ffId`, its fill and its box; null for a section
// that holds no drawer, or one whose box isn't a drawer box.
function drawerAt(model: Model, ffId: string, sectionId: string): { ff: FrameBlock; place: SectionPlace; fill: DrawerFill; box: DrawerBoxBlock } | null {
  const at = openingAt(model, ffId, sectionId)
  if (at?.fill.kind !== 'drawer') return null
  const box = blockById(model, at.fill.box)
  return box?.type === 'drawer_box' ? { ff: at.ff, place: at.place, fill: at.fill, box } : null
}

// ── Spacers and supports ─────────────────────────────────────────────────────

// A drawer in a face frame's opening, with its box as the rules worked it out.
type Drawer = { place: SectionPlace; fill: DrawerFill; box: DrawerBoxBlock; at: Box3 }

// The drawers in face frame `ff`'s openings; null when one's box can't be worked out (or isn't a
// drawer box): what stands behind them is left as it is.
function drawersIn(model: Model, ff: FrameBlock, boxOf: BoxOf): Drawer[] | null {
  const out: Drawer[] = []
  for (const place of sectionPlaces(ff)) {
    const fill = place.section.fill
    if (fill?.kind !== 'drawer') continue
    const box = blockById(model, fill.box)
    const at = boxOf(fill.box)
    if (box?.type !== 'drawer_box' || !at) return null
    out.push({ place, fill, box, at })
  }
  return out
}

// Where drawer `d`'s slide is mounted, which a spacer or a support backs: a side-mount slide on the
// box's height middle; wooden runners on their own middle, under the box (their tops level with the
// opening's bottom, as runnerBoards sets them). `mid` is its height up the cabinet, `y` a spacer's
// rule for it, `ys` the height a part behind the edge must cover to carry the drawer (the box's, and
// its runners').
type Mount = { mid: number; y: AxisRule; ys: [number, number] }
function mountOf(boards: Map<string, Board>, d: Drawer): Mount {
  const box: [number, number] = [d.at.min[1], d.at.max[1]]
  const runners = (d.box.parts.runners ?? []).flatMap((id) => (boards.has(id) ? [worldAABB(boards.get(id)!)] : []))
  if (runners.length === 0) return { mid: (box[0] + box[1]) / 2, y: at('mid', face(d.box.id, 'mid')), ys: box }
  const [lo, hi] = [Math.min(...runners.map((r) => r.min[1])), Math.max(...runners.map((r) => r.max[1]))]
  const w = runners[0]!.max[1] - runners[0]!.min[1]
  return { mid: (lo + hi) / 2, y: at('mid', face(d.fill.opening, 'min'), round9(-w / 2)), ys: [Math.min(lo, box[0]), Math.max(hi, box[1])] }
}

// A support wanted behind mullion `mullion`, from `lo` to `hi` up the cabinet.
type Wanted = { mullion: string; lo: number; hi: number }

// The face frame on case `c`'s front.
const faceFrameOn = (model: Model, c: CaseBlock): FrameBlock | undefined =>
  (model.blocks ?? []).find((b): b is FrameBlock => b.type === 'frame' && b.parent === c.id && isFaceFrame(b))

// The ops that bring drawer `d`'s spacers into line with what stands behind its opening's edges
// (`behind`): a spacer at each edge with a part behind it more than MIN_GAP from the edge, as thick as
// the gap, on the slide's mounting line (`mount`). One already at that edge keeps its id, placed and sized again; a locked one is never
// changed or taken away, and stays in the box's record as it is. The rest go, or are made (ids from
// `ids`). Then the box's record, its spacers left to right, when they change.
function drawerSpacers(
  model: Model,
  boards: Map<string, Board>,
  c: CaseBlock,
  ff: FrameBlock,
  caseBox: Box3 | undefined,
  d: Drawer,
  mount: Mount,
  behind: (Behind | null)[],
  ids: IdMaker,
): Op[] {
  const want = behind.filter((b): b is Extract<Behind, { part: string }> => b !== null && 'part' in b && b.gap - MIN_GAP > EPS)
  const had = (d.box.parts.spacers ?? []).flatMap((id) => (boards.has(id) ? [boards.get(id)!] : []))
  if (want.length === 0 && had.length === 0 && (d.box.parts.spacers ?? []).length === 0) return []
  const middle = (d.at.min[0] + d.at.max[0]) / 2
  const edgeOf = (b: Board): Edge => {
    const a = worldAABB(b)
    return (a.min[0] + a.max[0]) / 2 < middle ? 'left' : 'right'
  }
  const wood = woodOf(model, ff) ?? boards.get(d.box.parts.side_l)?.species
  const used = new Set<string>()
  const list: string[] = []
  const adds: Op[] = []
  const updates: Op[] = []
  for (const w of want) {
    const place = spacerPlace(w.edge, d.fill.opening, mount.y, d.box.id, c.id)
    const t = round9(w.gap)
    const hit = had.find((b) => !used.has(b.id) && edgeOf(b) === w.edge)
    if (hit) {
      used.add(hit.id)
      list.push(hit.id)
      if (hit.locked) continue
      if (canon(place) !== canon(hit.place)) updates.push({ op: 'set_placement', id: hit.id, place })
      if (Math.abs(hit.dims.t - t) > EPS) updates.push({ op: 'update_board', id: hit.id, patch: { dims: { ...hit.dims, t } } })
      continue
    }
    if (wood === undefined) continue
    const id = ids('brd_')
    const long = caseBox ? caseBox.max[2] - d.at.min[2] : d.at.max[2] - d.at.min[2]
    adds.push(addBoard(boardInput({ id, name: 'Slide spacer', species: wood, dims: size(long, SPACER_W, t), transform: turned(END_ON), place })))
    list.push(id)
  }
  const left = had.filter((b) => !used.has(b.id))
  const removes = left.filter((b) => !b.locked).map((b) => b.id)
  list.push(...left.filter((b) => b.locked).map((b) => b.id))
  const ops: Op[] = [...removes.map((id): Op => ({ op: 'remove_board', id })), ...adds, ...updates]
  if (canon(list) !== canon(d.box.parts.spacers ?? [])) {
    ops.push({ op: 'set_block', block: { ...d.box, parts: { ...d.box.parts, spacers: list }, renamed: d.box.renamed.filter((id) => !removes.includes(id)) } })
  }
  return ops
}

// The supports wanted, merged: those at one mullion whose heights overlap made one, covering both.
function mergeWanted(spans: Wanted[]): Wanted[] {
  const merged: Wanted[] = []
  for (const s of [...spans].sort((p, q) => (p.mullion < q.mullion ? -1 : p.mullion > q.mullion ? 1 : p.lo - q.lo))) {
    const last = merged[merged.length - 1]
    if (last && last.mullion === s.mullion && s.lo < last.hi - EPS) last.hi = Math.max(last.hi, s.hi)
    else merged.push({ ...s })
  }
  return merged
}

// The ops that bring case `c`'s slide supports into line with `want`. A support whose height still
// meets a wanted one keeps its id (a locked one too, untouched), as does a spare one at the same
// mullion; the rest go, or are made (ids from `ids`). A locked support is never changed or taken away:
// it stays in the case's record as it is. Each kept one is placed and sized as its drawers want it:
// set against the case (its x and height) and from the Back to the face frame, so it never stands in
// the way of a mullion or a drawer an edit takes out; or, when its height meets the nailer's, from the
// nailer's front face (nailerAt), with a screwed joint to the nailer, which goes when it no longer does.
// Then the case's record, when its supports change.
function caseSupports(model: Model, boards: Map<string, Board>, c: CaseBlock, ff: FrameBlock | undefined, caseBox: Box3 | undefined, want: Wanted[], ids: IdMaker): Op[] {
  const had = (c.parts.supports ?? []).filter((s) => boards.has(s.board))
  if (want.length === 0 && had.length === 0 && (c.parts.supports ?? []).length === 0) return []

  const used = new Set<string>()
  const pairs: { board: string; want: Wanted }[] = []
  const fresh: Wanted[] = []
  const meets = (id: string, w: Wanted): boolean => {
    const b = worldAABB(boards.get(id)!)
    return b.min[1] < w.hi - EPS && b.max[1] > w.lo + EPS
  }
  for (const w of want) {
    const hit = had.find((s) => !used.has(s.board) && s.mullion === w.mullion && meets(s.board, w))
    if (hit) {
      used.add(hit.board)
      pairs.push({ board: hit.board, want: w })
    } else fresh.push(w)
  }
  const added: { mullion: string; board: string }[] = []
  const adds: Op[] = []
  const wood = (ff && woodOf(model, ff)) ?? boards.get(c.parts.side_l)?.species
  const joints: Op[] = []
  for (const w of fresh) {
    const spare = had.find((s) => !used.has(s.board) && s.mullion === w.mullion && !boards.get(s.board)!.locked)
    if (spare) {
      used.add(spare.board)
      pairs.push({ board: spare.board, want: w })
      continue
    }
    if (!ff || !caseBox || wood === undefined) continue
    const m = worldAABB(boards.get(w.mullion)!)
    const id = ids('brd_')
    const start = nailerAt(boards, c, w)
    const place = supportPlace(c, ff, caseBox, m, w, start)
    if (start) joints.push(addJoint(screwedTo(ids('jnt_'), start, id)))
    adds.push(
      addBoard(
        boardInput({
          id,
          name: 'Slide support',
          species: wood,
          dims: size(caseBox.max[2] - caseBox.min[2], round9(w.hi - w.lo), round9(m.max[0] - m.min[0])),
          transform: turned(END_ON),
          place,
        }),
      ),
    )
    added.push({ mullion: w.mullion, board: id })
  }
  const removes = had.filter((s) => !used.has(s.board) && !boards.get(s.board)!.locked)
  const gone = new Set(removes.map((s) => s.board))

  const updates: Op[] = []
  for (const { board: id, want: w } of pairs) {
    const b = boards.get(id)!
    if (b.locked || !ff || !caseBox) continue
    const m = worldAABB(boards.get(w.mullion)!)
    const start = nailerAt(boards, c, w)
    const place = supportPlace(c, ff, caseBox, m, w, start)
    if (canon(place) !== canon(b.place)) updates.push({ op: 'set_placement', id, place })
    joints.push(...nailerJoint(model, c, id, start, ids))
    const [wide, thick] = [round9(w.hi - w.lo), round9(m.max[0] - m.min[0])]
    if (Math.abs(b.dims.w - wide) > EPS || Math.abs(b.dims.t - thick) > EPS) updates.push({ op: 'update_board', id, patch: { dims: { ...b.dims, w: wide, t: thick } } })
  }

  const supports = [...(c.parts.supports ?? []).filter((s) => boards.has(s.board) && !gone.has(s.board)), ...added]
  const ops: Op[] = [...removes.map((s): Op => ({ op: 'remove_board', id: s.board })), ...adds, ...updates, ...joints]
  if (canon(supports) !== canon(c.parts.supports ?? [])) {
    ops.push({ op: 'set_block', block: { ...c, parts: { ...c.parts, supports }, renamed: c.renamed.filter((id) => !gone.has(id)) } })
  }
  return ops
}

// The nailer a support wanted at `w` would run into: the case's nailer, when it stands at that height
// (the same overlap a kept support's height is matched by); null when it doesn't, or the case has none.
function nailerAt(boards: Map<string, Board>, c: CaseBlock, w: Wanted): string | null {
  const nailer = c.parts.nailer ? boards.get(c.parts.nailer) : undefined
  if (!nailer) return null
  const b = worldAABB(nailer)
  return b.min[1] < w.hi - EPS && b.max[1] > w.lo + EPS ? nailer.id : null
}

// A support's placement: at the mullion's x and the wanted height, each from the case's box; from the
// Back to the face frame, or, with `start` (the nailer it runs into), from its front face.
const supportPlace = (c: CaseBlock, ff: FrameBlock, caseBox: Box3, m: Box3, w: Wanted, start: string | null): Placement => ({
  kind: 'axes',
  x: at('min', face(c.id, 'min'), round9(m.min[0] - caseBox.min[0])),
  y: at('min', face(c.id, 'min'), round9(w.lo - caseBox.min[1])),
  z: span(start ? face(start, 'max') : backFace(c), face(ff.id, 'min')),
})

// The screwed butt joint of a support's end to the nailer's front face: `a` the nailer, `b` the support.
const screwedTo = (id: string, nailer: string, support: string): JointInput => ({
  ...jointOf(id, nailer, support),
  type: 'butt',
  links: {},
  params: ButtParamsSchema.parse({ fastener: 'screw' }),
})

// The ops that give support `id` its joint to the nailer: one when it starts at `start` (the nailer it
// runs into) and has none, none when it starts at the Back (a joint that was there goes), else nothing.
function nailerJoint(model: Model, c: CaseBlock, id: string, start: string | null, ids: IdMaker): Op[] {
  const nailer = c.parts.nailer
  const have = model.joints.filter((j) => !j.generated && nailer && ((j.a === id && j.b === nailer) || (j.b === id && j.a === nailer)))
  if (start === null) return have.map((j): Op => ({ op: 'remove_joint', id: j.id }))
  return have.length > 0 ? [] : [addJoint(screwedTo(ids('jnt_'), start, id))]
}

// Case `c`'s drawers and what stands behind them, brought into line (D4): for each drawer in its face
// frame's openings, what stands behind each edge (behindEdge) gives its spacers (drawerSpacers) or,
// a mullion with nothing behind it, a slide support SUPPORT_H tall (caseSupports), each on the slide's
// mounting line (mountOf). Nothing, when a drawer's box can't be worked out.
function caseWork(model: Model, boards: Map<string, Board>, c: CaseBlock, boxOf: BoxOf, ids: IdMaker): Op[] {
  const ff = faceFrameOn(model, c)
  const caseBox = boxOf(c.id)
  const drawers = ff ? drawersIn(model, ff, boxOf) : []
  if (drawers === null || (drawers.length > 0 && !caseBox)) return []
  const mullions = ff ? mullionsOf(ff) : new Set<string>()
  const ops: Op[] = []
  const want: Wanted[] = []
  for (const d of drawers) {
    const mount = mountOf(boards, d)
    const behind = (['left', 'right'] as const).map((edge) => behindEdge(boards, ff!, c, d.place.bounds, edge, mount.ys, mullions))
    ops.push(...drawerSpacers(model, boards, c, ff!, caseBox, d, mount, behind, ids))
    const { mid } = mount
    for (const b of behind) if (b && 'mullion' in b) want.push({ mullion: b.mullion, lo: mid - SUPPORT_H / 2, hi: mid + SUPPORT_H / 2 })
  }
  return [...ops, ...caseSupports(model, boards, c, ff, caseBox, mergeWanted(want), ids)]
}

// The ops that bring every cabinet's drawer spacers and slide supports into line with its drawers
// and what stands behind them (caseWork), on an evaluated model whose blocks' boxes `boxOf` gives; []
// when they are. withNames does this after every edit, so running it again finds nothing to do. Never
// an op on a locked board.
export function drawerWork(model: Model, boxOf: BoxOf, ids: IdMaker): Op[] {
  const cases = (model.blocks ?? []).filter((b): b is CaseBlock => b.type === 'case')
  if (cases.length === 0) return []
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  return cases.flatMap((c) => caseWork(model, boards, c, boxOf, ids))
}

// The ops that bring the cabinet's slide supports, and its drawers' spacers, into line with its
// drawers (drawerWork); [] when they are.
export const slideSupportOps = (model: Model, ids: IdMaker = randomIds): Op[] => drawerWork(model, boxesOf(model), ids)

// ── The edits ────────────────────────────────────────────────────────────────

// The drawer in the section → on `slide`, one batch: the box's clearances as the slide says, and the
// bottom's height its recess (How I build's again, when the last slide's recess set it and this one
// gives none); its `longest` lengths the slide's; runners added or taken away; the fill's copy of the
// slide; then its spacers, as the box's new height calls for (withNames: drawerWork). [] for the slide
// it has, a slide entry with no slide figures, or a section that holds no drawer.
export function setDrawerSlide(model: Model, ffId: string, sectionId: string, slide: HardwareType, shop: ShopDefaults, ids: IdMaker): Op[] {
  const d = drawerAt(model, ffId, sectionId)
  const next = slideEntry(slide)
  if (!d || !next || canon(next) === canon(d.fill.slide)) return []
  const { ff, place, fill, box } = d
  const spec = next.slide
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const c = caseOf(model, ff)
  const now = (name: string) => findNumber(model, box.id, name)

  // The clearances the slide gives; the bottom's height its recess gives, else How I build's again
  // when the last slide's recess set it.
  const numbers: Op[] = SLIDE_NUMBERS.flatMap(([name, label]) => (now(name)?.value === spec[name] ? [] : [slideNumber(name, label, spec[name], box.id)]))
  const up = now('bottom_up')
  const upNext = bottomUp(spec, shop, box.id)
  if ((spec.bottom_recess !== null || up?.source === 'block') && (up?.value !== upNext.value || up?.source !== upNext.source)) numbers.push(upNext)

  // The parts, as long as the longest slide that fits, to start: the rules size them.
  const lengths = lengthsOf(spec)
  const depth = lengths[lengths.length - 1] ?? boards.get(box.parts.side_l)?.dims.l ?? 18
  const wood = woodOf(model, ff) ?? boards.get(box.parts.side_l)?.species ?? shop.drawers.stock
  const runners = runnerBoards(next, ff, c, fill.opening, box.id, wood, depth, ids)
  const gone = (box.parts.runners ?? []).filter((id) => boards.has(id))

  const z = box.box.kind === 'axes' && box.box.z.rule === 'longest' ? { ...box.box.z, lengths } : null
  const record: DrawerBoxBlock = {
    ...box,
    box: box.box.kind === 'axes' && z ? { ...box.box, z } : box.box,
    parts: { ...box.parts, runners: runners.map((b) => b.id!) },
    renamed: box.renamed.filter((id) => !gone.includes(id)),
  }
  const ops: Op[] = [
    ...gone.map((id): Op => ({ op: 'remove_board', id })),
    ...numbers,
    ...runners.map(addBoard),
    { op: 'set_block', block: record },
    withFill(ff, place, { ...fill, slide: next }),
  ]
  return withNames(model, ops, ids)
}

// One end of the drawer's box (its front, or its back) → `joint`, one batch: that end's joints to the
// sides made again; at the back, moving to or from a dado, the back, the sides and the bottom laid out
// again as boxLayout has them for the new joint (the back in back_in from the box's back end, or across
// the sides' rear ends with the bottom grooved into it), their links following; the box's choices.
// [] for the joint it has, a joint that end can't take, or a section that holds no drawer.
export function setDrawerJoint(model: Model, ffId: string, sectionId: string, end: 'front' | 'back', joint: string, ids: IdMaker): Op[] {
  const d = drawerAt(model, ffId, sectionId)
  if (!d) return []
  const { box, fill } = d
  const parsed = end === 'front' ? DrawerFrontJointSchema.safeParse(joint) : DrawerBackJointSchema.safeParse(joint)
  if (!parsed.success) return []
  const choice = parsed.data
  const was = end === 'front' ? box.choices.front_joint : box.choices.back_joint
  if (was === choice) return []
  const front = blockById(model, fill.front)
  const slab = front?.type === 'slab' ? front.parts.slab : null
  const boxEnd = box.parts.front ?? slab
  const target = end === 'front' ? boxEnd : box.parts.back
  if (target === null) return []
  const sides = [box.parts.side_l, box.parts.side_r]
  const numberOf = (name: string): number => {
    const v = findNumber(model, box.id, name)?.value
    return v !== undefined && Number.isFinite(v) ? v : 0
  }
  const dado = numberOf('box_dado_d')
  const toDado = choice === 'dado'
  const relaid = end === 'back' && (was === 'dado') !== toDado && boxEnd !== null
  const { back, bottom } = box.parts
  const between = (j: { a: string; b: string }, x: string, ys: string[]): boolean => (j.a === x && ys.includes(j.b)) || (j.b === x && ys.includes(j.a))
  const old = model.joints.filter((j) => !j.generated && (between(j, target, sides) || (relaid && toDado && between(j, back, [bottom]))))
  const ops: Op[] = old.map((j): Op => ({ op: 'remove_joint', id: j.id }))

  if (relaid) {
    const k: BoxIds = { blk: box.id, sideL: box.parts.side_l, sideR: box.parts.side_r, bottom, back, end: boxEnd! }
    const v = { dado, backIn: numberOf('back_in'), up: numberOf('bottom_up') }
    const [from, to] = [boxLayout(k, !toDado, v), boxLayout(k, toDado, v)]
    const boardOf = (id: string): Board | undefined => model.boards.find((b) => b.id === id)
    // The back takes its new place whole; the sides and the bottom only their rear ends.
    const rearEnd = (b: Board | undefined, laid: PartAt): Placement | null => {
      if (b?.place?.kind !== 'axes' || b.place.z.rule !== 'span' || laid.place.kind !== 'axes' || laid.place.z.rule !== 'span') return null
      const z = laid.place.z
      return { ...b.place, z: { ...b.place.z, from: z.from, extend: [z.extend[0], b.place.z.extend[1]] } }
    }
    const moves: { board: Board; was: PartAt; now: PartAt; place: Placement | null }[] = []
    const move = (id: string, w: PartAt, n: PartAt, place: Placement | null): void => {
      const board = boardOf(id)
      if (board) moves.push({ board, was: w, now: n, place })
    }
    // Each after what it is set against, so no step reads a part that reads it.
    const order = toDado ? ['side', 'bottom', 'back'] : ['back', 'side', 'bottom']
    for (const part of order) {
      if (part === 'back') move(back, from.back, to.back, to.back.place)
      if (part === 'side') move(box.parts.side_l, from.side, to.side, rearEnd(boardOf(box.parts.side_l), to.side))
      if (part === 'bottom') move(bottom, from.bottom, to.bottom, rearEnd(boardOf(bottom), to.bottom))
    }
    // A link taken away before its field moves; one made after.
    for (const m of moves) {
      const gone = Object.keys(m.was.links).filter((key) => m.now.links[key] === undefined && m.board.links[key] !== undefined)
      if (gone.length > 0) ops.push({ op: 'set_links', target: m.board.id, links: Object.fromEntries(gone.map((key) => [key, null])) })
    }
    for (const m of moves) if (m.place && canon(m.place) !== canon(m.board.place)) ops.push({ op: 'set_placement', id: m.board.id, place: m.place })
    for (const m of moves) {
      const made = Object.entries(m.now.links).filter(([key, name]) => m.was.links[key] !== name && m.board.links[key] !== name)
      if (made.length > 0) ops.push({ op: 'set_links', target: m.board.id, links: Object.fromEntries(made) })
    }
  }
  ops.push(...sides.map((s) => addJoint(endJoint(choice, target, s, dado, ids('jnt_')))))
  if (relaid && !toDado) ops.push(addJoint(housing(ids('jnt_'), back, bottom, dado, true)))
  ops.push({ op: 'set_block', block: { ...box, choices: end === 'front' ? { ...box.choices, front_joint: choice as DrawerFrontJoint } : { ...box.choices, back_joint: choice as DrawerBackJoint } } })
  return withNames(model, ops, ids)
}

// The drawer's front → `change`, one batch: a door style (a Doors shelf entry) or a slab (as thick as
// the front is, in the cabinet's wood), and applied (a box front of its own) or integral (the sides
// join the front's board). The box stays, and its parts with their names, their wood and their locks:
// a new style is a new front block in the old one's place, its fit numbers kept, the box measured from
// it; applied ↔ integral adds the box front or takes it away, and the sides, the bottom and their
// joints are set against the board that is now the box's front end. [] for what it has, an entry that
// isn't one door (doorEntryRefusal), an integral front that isn't a slab, or a section that holds no
// drawer.
export function setDrawerFront(
  model: Model,
  ffId: string,
  sectionId: string,
  change: { attached?: Attached; style?: Model | 'slab' },
  shop: ShopDefaults,
  ids: IdMaker,
): Op[] {
  const d = drawerAt(model, ffId, sectionId)
  const front = d && blockById(model, d.fill.front)
  if (!d || !front || !isDoorBlock(front)) return []
  const { ff, place, fill, box } = d
  const attached = change.attached ?? fill.attached
  let style: Style | null = null
  if (change.style === 'slab') {
    if (front.type !== 'slab') {
      const laid = openBlock(model, ffId, shop, ids)
      const t = findNumber(model, front.id, 'door_t')?.value ?? NaN
      const own = blockBoards(front)
      const species = model.boards.find((b) => own.includes(b.id) && b.kind !== 'glass')?.species
      const slab = laid && slabStyle(laid, ff, place, fill.fit, shop, Number.isFinite(t) && t > 0 ? t : 0.75, species)
      if (!slab) return []
      style = slab
    }
  } else if (change.style) {
    if (doorEntryRefusal(change.style) !== null) return []
    style = { door: change.style }
  }
  if (style === null && attached === fill.attached) return []

  // The front: the one it has, or a new one in its place.
  const ops: Op[] = []
  let frontId = front.id
  let slab = front.type === 'slab' ? front.parts.slab : null
  if (style) {
    const made = placeFrontBlock(model, ff, place.words, fill.opening, fill.fit, 'whole', 'Drawer front', style, null, keptFitNumbers(model, front.id), ids)
    ops.push(...made.ops)
    frontId = made.block
    slab = slabIn(made.ops, made.block)
  }
  if (attached === 'integral' && slab === null) return []
  const oldEnd = box.parts.front ?? (front.type === 'slab' ? front.parts.slab : null)
  if (oldEnd === null) return []

  // The box's front end: its own box front (the one it has, or a new one across its front), or the
  // front's board.
  const numberOf = (name: string): number => {
    const v = findNumber(model, box.id, name)?.value
    return v !== undefined && Number.isFinite(v) ? v : 0
  }
  const dado = numberOf('box_dado_d')
  const boxFront = attached === 'applied' ? (box.parts.front ?? ids('brd_')) : null
  if (boxFront !== null && box.parts.front === null) {
    const at = boxesOf(model)(box.id)
    const across = at ? at.max[0] - at.min[0] : 0
    const up = at ? at.max[1] - at.min[1] : 0
    const species = model.boards.find((b) => b.id === box.parts.side_l)?.species ?? shop.drawers.stock
    ops.push(addBoard(boxFrontBoard(boxFront, box.id, species, across, up, numberOf('box_t'))))
  }
  const end = boxFront ?? slab!
  const sides = [box.parts.side_l, box.parts.side_r]
  const { bottom } = box.parts
  if (end !== oldEnd) {
    // The sides (the right one mirrors the left) and the bottom run to the new end's back face.
    for (const id of [box.parts.side_l, bottom]) {
      const b = model.boards.find((x) => x.id === id)
      if (b?.place?.kind !== 'axes' || b.place.z.rule !== 'span') continue
      ops.push({ op: 'set_placement', id, place: { ...b.place, z: { ...b.place.z, to: face(end, 'min') } } })
    }
    const joined = (j: { a: string; b: string }): boolean =>
      (j.a === oldEnd && [...sides, bottom].includes(j.b)) || (j.b === oldEnd && [...sides, bottom].includes(j.a))
    ops.push(
      ...model.joints.filter((j) => !j.generated && joined(j)).map((j): Op => ({ op: 'remove_joint', id: j.id })),
      ...sides.map((s) => addJoint(endJoint(box.choices.front_joint, end, s, dado, ids('jnt_')))),
      addJoint(housing(ids('jnt_'), end, bottom, dado, end !== slab)),
    )
  }
  // The box measured from the front: from its back face (applied), or its face (integral).
  const z = box.box.kind === 'axes' && 'to' in box.box.z ? { ...box.box.z, to: face(frontId, attached === 'applied' ? 'min' : 'max') } : null
  const gone = boxFront === null ? box.parts.front : null
  ops.push({
    op: 'set_block',
    block: {
      ...box,
      ...(z && box.box.kind === 'axes' ? { box: { ...box.box, z } } : {}),
      renamed: box.renamed.filter((id) => id !== gone),
      parts: { ...box.parts, front: boxFront },
    },
  })
  if (gone !== null) ops.push({ op: 'remove_board', id: gone })
  if (style) ops.push(...clearBlocksOps(model, [front.id]))
  return withNames(model, [...ops, withFill(ff, place, { ...fill, front: frontId, attached })], ids)
}

// ── Why the box is the size it is ────────────────────────────────────────────

const bare = (v: number): string => fmtInches(v).replace(/″$/, '')
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6

// The words for each of a drawer box's sizes, from the evaluation's explain: its width and height
// from the opening and the slide's clearances, its depth from the slide's lengths and the room behind
// the front. Empty for a block that isn't a drawer box, or a size the rules couldn't work out.
export function drawerBoxWhy(model: Model, explain: Explain, boxId: string): { w: string; h: string; d: string } {
  const box = blockById(model, boxId)
  const e = explain[boxId]
  if (box?.type !== 'drawer_box' || !e) return { w: '', h: '', d: '' }
  const fill = holderOf(model, boxId)?.section.fill
  const what = fill?.kind === 'drawer' && isRunners(fill.slide) ? 'the runners' : 'the slide'
  return { w: widthWhy(e.x, what), h: heightWhy(e.y), d: depthWhy(e.z) }
}

// [opening, less at its min end, less at its max end], from a span's explain.
function lessOf(x: AxisExplain | undefined): [number, number, number] | null {
  if (x?.rule !== 'span' || x.terms.length < 4) return null
  const [from, to, lo, hi] = x.terms.map((t) => t.value)
  return [to - from, -lo, -hi]
}

function widthWhy(x: AxisExplain | undefined, what: string): string {
  const of = lessOf(x)
  if (!x || !of) return ''
  const [opening, left, right] = of
  const less = near(left, right)
    ? left > EPS
      ? ` less ${fmtInches(left)} each side for ${what}`
      : ''
    : ` less ${fmtInches(left)} at the left and ${fmtInches(right)} at the right for ${what}`
  return `${bare(x.value)}: the opening's ${bare(opening)}${less}`
}

function heightWhy(y: AxisExplain | undefined): string {
  const of = lessOf(y)
  if (!y || !of) return ''
  const [opening, bottom, top] = of
  const less = [top > EPS ? `${fmtInches(top)} at the top` : null, bottom > EPS ? `${fmtInches(bottom)} at the bottom` : null].filter((s) => s !== null)
  return `${bare(y.value)}: the opening's ${bare(opening)}${less.length > 0 ? ` less ${less.join(' and ')}` : ''}`
}

// The step between lengths that go up evenly; null for fewer than two, or uneven steps.
function evenStep(lengths: number[]): number | null {
  if (lengths.length < 2) return null
  const step = lengths[1] - lengths[0]
  return lengths.every((l, k) => k === 0 || near(l - lengths[k - 1], step)) ? step : null
}

function depthWhy(z: AxisExplain | undefined): string {
  if (z?.rule !== 'longest') return ''
  const lengths = z.terms.find((t) => t.kind === 'lengths')
  if (lengths?.kind !== 'lengths') return ''
  const clearTerm = z.terms[2]
  const clear = clearTerm?.kind === 'expr' ? clearTerm.value : 0
  const v = bare(z.value)
  if (lengths.lengths.length === 0) {
    return clear > EPS ? `${v}: the room behind the front, less ${fmtInches(clear)} kept clear at the back` : `${v}: the room behind the front`
  }
  const kept = clear > EPS ? ` (${fmtInches(lengths.room + clear)} less ${fmtInches(clear)} kept clear at the back)` : ''
  const step = evenStep(lengths.lengths)
  return `${v}: the longest slide that fits ${fmtInches(lengths.room)}${kept}${step !== null ? `, in ${fmtInches(step)} steps` : ''}`
}

// ── The fill hooks ───────────────────────────────────────────────────────────

// A drawer's hooks (kits.ts FillHooks):
//   - fillNew: a new section's drawer like `template`: its front's style copied (extractDoor), its fit,
//     attachment, slide (the template's own copy), joints, numbers and stock kept; named for its role
//     (withNames adds where it is). With no drawer to copy, what the block's kit holds with nothing;
//   - clear: clearFillOps;
//   - move: the front's and the box's box anchors to the old opening, and the box's parts' (its
//     spacers and runners), set against the new one.
registerFill('drawer', {
  fillNew: (laid, template, bounds, opening, room) => {
    const empty = () => hooksOf(laid.kit.emptyFill).fillNew(laid, null, bounds, opening, room)
    if (template?.kind !== 'drawer' || !onFrame(laid)) return empty()
    const like = makeLike(laid.model, template, { door: extractDoor(laid.model, template.front, 'mdl_style', 'Style') }, laid.shop)
    const made = like && makeDrawer(laid.model, laid.block, [], opening, { across: room.size[0], up: room.size[1] }, like, laid.ids)
    if (!made) return empty()
    return { ops: [{ op: 'add_opening', opening: { ...rectOpening(opening, bounds), name: 'Opening' } }, ...made.ops], fill: made.fill }
  },
  clear: (laid, fill) => clearFillOps(laid.model, fill),
  move: (laid, fill, toOpening) => {
    if (fill.kind !== 'drawer') return []
    const swap = (a: Anchor): Anchor => (a.of === fill.opening ? { ...a, of: toOpening } : a)
    const ops: Op[] = []
    for (const id of [fill.front, fill.box]) {
      const block = blockById(laid.model, id)
      if (block?.box.kind !== 'axes') continue
      const box: BlockBox = { ...block.box, x: swapBoxAxis(block.box.x, swap), y: swapBoxAxis(block.box.y, swap), z: swapBoxAxis(block.box.z, swap) }
      if (canon(box) !== canon(block.box)) ops.push({ op: 'set_block', block: { ...block, box } })
    }
    const box = blockById(laid.model, fill.box)
    for (const id of box ? blockBoards(box) : []) {
      const place = laid.boards.get(id)?.place
      if (!place) continue
      const next = swapPlace(place, swap)
      if (canon(next) !== canon(place)) ops.push({ op: 'set_placement', id, place: next })
    }
    return ops
  },
})
