// The cabinet (build 2a, Task 8; cabinets design §5.1–5.3; plan D4 and D5): a plywood case on a
// toe-kick base, and a face frame on its front. makeCabinetOps turns an empty piece into both, one
// batch of ordinary ops, as makeFrameDoorOps makes a door (frame.ts): the piece's size; the two block
// records; their numbers; the parts, each set against its block, a board it reads, or the piece; the
// two openings; the joints. Doors, drawers, fixed fronts, shelves and splits are filled into its
// openings by the later edits (Tasks 10–12); Task 9 changes the case's choices.
//
// The frame of reference is a door's: x across, y up, z from the back (min) to the front (max). The
// piece is the cabinet's overall size, face frame and base included (§5.1):
//   - the case's box is the piece's, in by the face frame's overhang at each side and its thickness
//     at the front;
//   - the face frame's box is the case's front, widened by the overhang at each side, raised by the
//     base's height at the bottom (the case sits on the base; with none, it runs to the floor), the
//     face frame's thickness deep.
// The sides stand on the base (or run to the floor: notched sides, no base); the back sits in rabbets
// in the sides only and runs their full height, and the bottom, the stretchers or top and the nailer
// stop at its front face (D4, my call). The bottom's top face is level with the face frame's bottom
// rail's top edge (§5.3), so a drawer slides out with no lip. Every size follows a number of the case
// or the face frame, started from How I build (`shop.cases`).
//
// Every create op carries an explicit id from the IdMaker; the ops are in their parsed form,
// defaults filled, so they are exactly what validateOps hands over.

import { ButtParamsSchema, HousingParamsSchema, RabbetParamsSchema } from '../../joint.js'
import type { Op } from '../../ops.js'
import type { ShopDefaults } from '../../shop.js'
import type { NumberExpr } from '../numberRules.js'
import type { Anchor, AxisRule } from '../schema.js'
import type { BlockBox, BoxAxis, CaseBlock, FrameBlock } from './schema.js'
import { FLAT, UPRIGHT, boardInput, face, randomIds, rectOpening, span, startSize, through } from './frame.js'
import type { BoardInput, IdMaker, JointInput } from './frame.js'

// A cabinet: its block name (the case's: "Case" on the Cases shelf), overall size, wood (the face
// frame's, and the doors' and fronts' to come: D3), and what makes it a base or a wall cabinet. How
// I build gives everything else.
export type CabinetSpec = {
  name: string
  size: [number, number, number]
  wood: string
  top: 'stretchers' | 'solid'
  base: 'separate' | 'notched' | 'none'
  nailer: boolean
}

type Cases = ShopDefaults['cases']
type NumberDef = [name: string, label: string, group: string, value: (c: Cases) => number]

// The case's numbers (D5), in the order the numbers column shows them.
const CASE_NUMBERS: NumberDef[] = [
  ['case_t', 'Case stock', 'Case', (c) => c.stock_t],
  ['back_t', 'Back thickness', 'Back', (c) => c.back_t],
  ['back_rabbet', 'Back rabbet depth', 'Back', (c) => c.back_rabbet],
  ['dado_d', 'Dado depth', 'Case', (c) => c.dado_d],
  ['stretcher_w', 'Stretcher width', 'Case', (c) => c.stretcher_w],
  ['base_h', 'Base height', 'Base', (c) => c.base_h],
  ['base_setback', 'Toe-kick depth', 'Base', (c) => c.base_setback],
  ['nailer_w', 'Nailer width', 'Case', (c) => c.nailer_w],
  ['ff_t', 'Face frame thickness', 'Face frame', (c) => c.ff_t],
  ['ff_overhang', 'Face frame overhang', 'Face frame', (c) => c.ff_overhang],
  ['shelf_clear', 'Shelf end clearance', 'Shelves', (c) => c.shelf_clear],
  ['shelf_setback', 'Shelf setback', 'Shelves', (c) => c.shelf_setback],
]

// The face frame's numbers (D5): a door's frame numbers, with kitchen defaults (§5.3).
const FACE_FRAME_NUMBERS: NumberDef[] = [
  ['stile_w', 'Stile width', 'Frame', (c) => c.ff_stile_w],
  ['top_rail_w', 'Top rail width', 'Frame', (c) => c.ff_rail_w],
  ['bottom_rail_w', 'Bottom rail width', 'Frame', (c) => c.ff_rail_w],
]

// ── Rules ────────────────────────────────────────────────────────────────────

const at = (mine: 'min' | 'max', to: Anchor, offset = 0): AxisRule => ({ rule: 'at', mine, to, offset })
const between = (from: string, to: string): AxisRule => span(face(from, 'max'), face(to, 'min'))
const n = (name: string): NumberExpr => ({ n: name })
const minus = (name: string): NumberExpr => ({ op: 'sub', a: 0, b: n(name) })
const boxSpan = (of: string, extend: [NumberExpr, NumberExpr]): BoxAxis => ({ rule: 'span', from: face(of, 'min'), to: face(of, 'max'), extend })

// A case part lying flat with its length across the case and its width front to back (a bottom, a
// stretcher, a top), and one standing with its length up and its width front to back (a side), or
// its length front to back and its width up (a base rail).
const LAID: [number, number, number] = [90, 0, 0]
const STANDING: [number, number, number] = [0, 90, 90]
const END_ON: [number, number, number] = [0, 90, 0]

// ── makeCabinetOps ───────────────────────────────────────────────────────────

// An empty piece → a cabinet, one batch (one undo step):
//   - the piece's size;
//   - the case block, then the face frame block (parent: the case), before any part, number or anchor
//     names them (validateOps finds a block an anchor names, and a number's block, only once it is
//     made);
//   - the case's numbers and the face frame's, each owned by its block, from How I build;
//   - the case's parts (D4), in How I build's case stock, the back in its back stock, as sheet goods:
//     the base (separate: front, back and two end rails; notched: a toe kick between the sides), the
//     sides, the back, the bottom, the stretchers or the solid top, and the nailer;
//   - the face frame's stiles and rails in `spec.wood`, set against its box, ungrooved;
//   - the face frame's opening and the case's interior, each its block's root section, filled open;
//   - the joints: the bottom and the stretchers or top in dadoes in the sides (`housing`, its depth
//     following dado_d), the back in a rabbet in each side, the nailer and the base screwed, the face
//     frame's rails pocket-screwed to its stiles.
// Each part is made after the parts it is set against. Its parts carry the names partNames gives them.
export function makeCabinetOps(spec: CabinetSpec, shop: ShopDefaults, ids: IdMaker = randomIds): Op[] {
  const c = shop.cases
  const [W, H, D] = spec.size
  const caseBlk = ids('blk_')
  const ffBlk = ids('blk_')
  const [caseSec, ffSec] = [ids('sec_'), ids('sec_')]

  // The sizes the parts start at; the rules size them to their boxes.
  const caseW = W - 2 * c.ff_overhang
  const caseD = D - c.ff_t
  const raised = spec.base === 'none' ? 0 : c.base_h
  const sideH = spec.base === 'separate' ? H - c.base_h : H
  const inside = caseW - 2 * c.stock_t
  const housed = inside + 2 * c.dado_d

  const sheet = (b: Omit<Parameters<typeof boardInput>[0], 'species' | 'kind'>, species = c.stock): BoardInput =>
    boardInput({ ...b, species, kind: 'sheet' })
  const size = (l: number, w: number, t: number) => ({ l: startSize(l), w: startSize(w), t: startSize(t) })
  const caseFace = (end: Anchor['at']): Anchor => face(caseBlk, end)
  const caseUp = span(caseFace('min'), caseFace('max'))

  // ── The base ──
  // Separate: the front, the back and the two end rails, in the order the case's record lists them.
  const separate = spec.base === 'separate' ? { front: ids('brd_'), back: ids('brd_'), railL: ids('brd_'), railR: ids('brd_') } : null
  const base: BoardInput[] = []
  if (separate) {
    const { front: baseFront, back: baseBack, railL, railR } = separate
    const kick = { y: at('min', caseFace('min')), links: { 'dims.w': 'base_h', 'dims.t': 'case_t' } }
    base.push(
      sheet({
        id: baseFront,
        name: 'Base front',
        dims: size(caseW, c.base_h, c.stock_t),
        transform: { pos: [0, 0, 0], rot: FLAT },
        place: { kind: 'axes', x: caseUp, y: kick.y, z: at('max', face('piece', 'max'), -c.base_setback) },
        links: { ...kick.links, 'place.z.offset': '-base_setback' },
      }),
      sheet({
        id: baseBack,
        name: 'Base back',
        dims: size(caseW, c.base_h, c.stock_t),
        transform: { pos: [0, 0, 0], rot: FLAT },
        place: { kind: 'axes', x: caseUp, y: kick.y, z: at('min', caseFace('min')) },
        links: kick.links,
      }),
      sheet({
        id: railL,
        name: 'Left base rail',
        dims: size(D - c.base_setback - 2 * c.stock_t, c.base_h, c.stock_t),
        transform: { pos: [0, 0, 0], rot: END_ON },
        place: { kind: 'axes', x: at('min', caseFace('min')), y: kick.y, z: between(baseBack, baseFront) },
        links: kick.links,
      }),
      sheet({
        id: railR,
        name: 'Right base rail',
        dims: size(D - c.base_setback - 2 * c.stock_t, c.base_h, c.stock_t),
        transform: { pos: [0, 0, 0], rot: END_ON },
        place: { kind: 'mirror', of: railL, axis: 'x', about: caseBlk },
      }),
    )
  }

  // ── The sides and the back ──
  const [sideL, sideR] = [ids('brd_'), ids('brd_')]
  // The sides stand on the base, or run to the floor; the back runs their full height.
  const sidesUp = separate ? span(face(separate.front, 'max'), caseFace('max')) : caseUp
  const sides: BoardInput[] = [
    sheet({
      id: sideL,
      name: 'Left side',
      dims: size(sideH, caseD, c.stock_t),
      transform: { pos: [0, 0, 0], rot: STANDING },
      place: { kind: 'axes', x: at('min', caseFace('min')), y: sidesUp, z: caseUp },
      links: { 'dims.t': 'case_t' },
    }),
    sheet({
      id: sideR,
      name: 'Right side',
      dims: size(sideH, caseD, c.stock_t),
      transform: { pos: [0, 0, 0], rot: STANDING },
      place: { kind: 'mirror', of: sideL, axis: 'x', about: caseBlk },
    }),
  ]
  const betweenSides = between(sideL, sideR)
  const back = ids('brd_')
  // Its width runs into the rabbets: across its width, so it is the span's extends, not a hidden length.
  const backBoard = sheet(
    {
      id: back,
      name: 'Back',
      dims: size(sideH, inside + 2 * c.back_rabbet, c.back_t),
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      place: {
        kind: 'axes',
        x: { rule: 'span', from: face(sideL, 'max'), to: face(sideR, 'min'), extend: [c.back_rabbet, c.back_rabbet] },
        y: sidesUp,
        z: at('min', caseFace('min')),
      },
      links: { 'dims.t': 'back_t', 'place.x.extend.0': 'back_rabbet', 'place.x.extend.1': 'back_rabbet' },
    },
    c.back_stock,
  )

  // ── The face frame ──
  const ffFace = (end: Anchor['at']): Anchor => face(ffBlk, end)
  const [stileL, stileR, railTop, railBottom] = [ids('brd_'), ids('brd_'), ids('brd_'), ids('brd_')]
  const frame = (b: Omit<Parameters<typeof boardInput>[0], 'species'>): BoardInput => boardInput({ ...b, species: spec.wood })
  const betweenStiles = between(stileL, stileR)
  const ffThick = through(ffBlk)
  const railLength = W - 2 * c.ff_stile_w
  const faceFrame: BoardInput[] = [
    frame({
      id: stileL,
      name: 'Left stile',
      dims: size(H - raised, c.ff_stile_w, c.ff_t),
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      place: { kind: 'axes', x: at('min', ffFace('min')), y: through(ffBlk), z: ffThick },
      links: { 'dims.w': 'stile_w' },
    }),
    frame({
      id: stileR,
      name: 'Right stile',
      dims: size(H - raised, c.ff_stile_w, c.ff_t),
      transform: { pos: [0, 0, 0], rot: UPRIGHT },
      place: { kind: 'mirror', of: stileL, axis: 'x', about: ffBlk },
    }),
    frame({
      id: railTop,
      name: 'Top rail',
      dims: size(railLength, c.ff_rail_w, c.ff_t),
      place: { kind: 'axes', x: betweenStiles, y: at('max', ffFace('max')), z: ffThick },
      links: { 'dims.w': 'top_rail_w' },
    }),
    frame({
      id: railBottom,
      name: 'Bottom rail',
      dims: size(railLength, c.ff_rail_w, c.ff_t),
      place: { kind: 'axes', x: betweenStiles, y: at('min', ffFace('min')), z: ffThick },
      links: { 'dims.w': 'bottom_rail_w' },
    }),
  ]

  // ── The bottom, the top or stretchers, the nailer, a toe kick ──
  const fromBack = span(face(back, 'max'), caseFace('max'))
  const flat = { 'dims.t': 'case_t' }
  const bottom = ids('brd_')
  const inCase: BoardInput[] = [
    sheet({
      id: bottom,
      name: 'Bottom',
      dims: size(housed, caseD - c.back_t, c.stock_t),
      transform: { pos: [0, 0, 0], rot: LAID },
      place: { kind: 'axes', x: betweenSides, y: at('max', face(railBottom, 'max')), z: fromBack },
      links: flat,
    }),
  ]
  const atTop = at('max', caseFace('max'))
  let top: string | null = null
  let stretchers: [string, string] | null = null
  if (spec.top === 'solid') {
    top = ids('brd_')
    inCase.push(
      sheet({
        id: top,
        name: 'Top',
        dims: size(housed, caseD - c.back_t, c.stock_t),
        transform: { pos: [0, 0, 0], rot: LAID },
        place: { kind: 'axes', x: betweenSides, y: atTop, z: fromBack },
        links: flat,
      }),
    )
  } else {
    stretchers = [ids('brd_'), ids('brd_')]
    const stretcher = (id: string, name: string, z: AxisRule): BoardInput =>
      sheet({
        id,
        name,
        dims: size(housed, c.stretcher_w, c.stock_t),
        transform: { pos: [0, 0, 0], rot: LAID },
        place: { kind: 'axes', x: betweenSides, y: atTop, z },
        links: { ...flat, 'dims.w': 'stretcher_w' },
      })
    inCase.push(
      stretcher(stretchers[0], 'Front stretcher', at('max', caseFace('max'))),
      stretcher(stretchers[1], 'Back stretcher', at('min', face(back, 'max'))),
    )
  }
  // Under the back stretcher or the top, against the back.
  const nailer = spec.nailer ? ids('brd_') : null
  if (nailer) {
    inCase.push(
      sheet({
        id: nailer,
        name: 'Nailer',
        dims: size(inside, c.nailer_w, c.stock_t),
        transform: { pos: [0, 0, 0], rot: FLAT },
        place: { kind: 'axes', x: betweenSides, y: at('max', face(top ?? stretchers![1], 'min')), z: at('min', face(back, 'max')) },
        links: { ...flat, 'dims.w': 'nailer_w' },
      }),
    )
  }
  const toeKick = spec.base === 'notched' ? ids('brd_') : null
  if (toeKick) {
    inCase.push(
      sheet({
        id: toeKick,
        name: 'Toe kick',
        dims: size(inside, c.base_h, c.stock_t),
        transform: { pos: [0, 0, 0], rot: FLAT },
        place: { kind: 'axes', x: betweenSides, y: at('min', caseFace('min')), z: at('max', face('piece', 'max'), -c.base_setback) },
        links: { ...flat, 'dims.w': 'base_h', 'place.z.offset': '-base_setback' },
      }),
    )
  }

  // ── The openings ──
  const [ffOpening, caseOpening] = [ids('opn_'), ids('opn_')]
  const openings: Op[] = [
    { op: 'add_opening', opening: { ...rectOpening(ffOpening, { left: stileL, right: stileR, bottom: railBottom, top: railTop }), name: 'Opening' } },
    {
      op: 'add_opening',
      opening: { ...rectOpening(caseOpening, { left: sideL, right: sideR, bottom, top: top ?? stretchers![0] }), name: 'Interior' },
    },
  ]

  // ── The joints ──
  const fresh = () => ({ id: ids('jnt_'), enabled: true, generated: null })
  const sidesOf = (b: string, make: (side: string, b: string) => JointInput): JointInput[] => [sideL, sideR].map((side) => make(side, b))
  const housing = (side: string, b: string): JointInput => ({
    ...fresh(),
    type: 'housing',
    a: side,
    b,
    links: { 'params.depth': 'dado_d' },
    params: HousingParamsSchema.parse({ depth: c.dado_d }),
  })
  const rabbet = (side: string, b: string): JointInput => ({
    ...fresh(),
    type: 'rabbet',
    a: side,
    b,
    links: { 'params.depth': 'back_rabbet', 'params.width': 'back_t' },
    params: RabbetParamsSchema.parse({ depth: c.back_rabbet, width: c.back_t }),
  })
  const butt = (fastener: 'screw' | 'pocket_screw') => (a: string, b: string): JointInput => ({
    ...fresh(),
    type: 'butt',
    a,
    b,
    links: {},
    params: ButtParamsSchema.parse({ fastener }),
  })
  const screwed = butt('screw')
  const joints: JointInput[] = [
    ...sidesOf(bottom, housing),
    ...[...(top ? [top] : stretchers!)].flatMap((b) => sidesOf(b, housing)),
    ...sidesOf(back, rabbet),
    ...(nailer ? sidesOf(nailer, screwed) : []),
    ...(separate ? [separate.railL, separate.railR].flatMap((rail) => [screwed(separate.front, rail), screwed(separate.back, rail)]) : []),
    ...(toeKick ? sidesOf(toeKick, screwed) : []),
    ...[stileL, stileR].flatMap((stile) => [railTop, railBottom].map((rail) => butt('pocket_screw')(stile, rail))),
  ]

  // ── The records ──
  const caseBox: BlockBox = {
    kind: 'axes',
    x: boxSpan('piece', [minus('ff_overhang'), minus('ff_overhang')]),
    y: boxSpan('piece', [0, 0]),
    z: boxSpan('piece', [0, minus('ff_t')]),
  }
  const ffBox: BlockBox = {
    kind: 'axes',
    x: boxSpan(caseBlk, [n('ff_overhang'), n('ff_overhang')]),
    y: boxSpan(caseBlk, [spec.base === 'none' ? 0 : minus('base_h'), 0]),
    z: { rule: 'at', mine: 'min', to: caseFace('max'), offset: 0, size: n('ff_t') },
  }
  const caseRecord: CaseBlock = {
    id: caseBlk,
    type: 'case',
    name: spec.name,
    box: caseBox,
    parent: null,
    shares: null,
    parts: {
      side_l: sideL,
      side_r: sideR,
      bottom,
      back,
      top,
      stretchers,
      nailer,
      base: separate ? [separate.front, separate.back, separate.railL, separate.railR] : toeKick ? [toeKick] : [],
      supports: [],
    },
    choices: { top: spec.top, back: 'inset', base: spec.base, joint: 'dado' },
    root: { id: caseSec, split: null, fill: { kind: 'open', opening: caseOpening } },
    renamed: [],
  }
  const ffRecord: FrameBlock = {
    id: ffBlk,
    type: 'frame',
    use: 'face_frame',
    name: 'Face frame',
    box: ffBox,
    parent: caseBlk,
    shares: null,
    parts: { stile_l: stileL, stile_r: stileR, rail_top: railTop, rail_bottom: railBottom },
    root: { id: ffSec, split: null, fill: { kind: 'open', opening: ffOpening } },
    renamed: [],
  }

  const numbers = (defs: NumberDef[], block: string): Op[] =>
    defs.map(([name, label, group, value]): Op => ({ op: 'set_number', name, value: value(c), label, group, block, source: 'how_i_build' }))

  return [
    { op: 'set_piece_size', size: [...spec.size] },
    { op: 'set_block', block: caseRecord },
    { op: 'set_block', block: ffRecord },
    ...numbers(CASE_NUMBERS, caseBlk),
    ...numbers(FACE_FRAME_NUMBERS, ffBlk),
    ...[...base, ...sides, backBoard, ...faceFrame, ...inCase].map((board): Op => ({ op: 'add_board', board })),
    ...openings,
    ...joints.map((joint): Op => ({ op: 'add_joint', joint })),
  ]
}
