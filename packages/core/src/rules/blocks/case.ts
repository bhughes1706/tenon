// The cabinet (build 2a, Tasks 8 and 9; cabinets design §5.1–5.3; plan D4 and D5): a plywood case on a
// toe-kick base, and a face frame on its front. makeCabinetOps turns an empty piece into both, one
// batch of ordinary ops, as makeFrameDoorOps makes a door (frame.ts): the piece's size; the two block
// records; their numbers; the parts, each set against its block, a board it reads, or the piece; the
// two openings; the joints. Doors, drawers, fixed fronts, shelves and splits are filled into its
// openings by the later edits (Tasks 10–12).
//
// The case's choices (its top, back, base and joint) and the face frame's joint are How I build's
// when the cabinet is made, and each then changes on its own (Task 9): setCaseTop, setCaseBack,
// setCaseBase, setCaseJoint and setFaceFrameJoint, each one batch changing the choice and only the
// parts it owns. makeCabinetOps and the edits make each part with the same builders, so a part is
// the same whichever way it came.
//
// The frame of reference is a door's: x across, y up, z from the back (min) to the front (max). The
// piece is the cabinet's overall size, face frame and base included (§5.1):
//   - the case's box is the piece's, in by the face frame's overhang at each side and its thickness
//     at the front;
//   - the face frame's box is the case's front, widened by the overhang at each side, raised by the
//     base's height at the bottom (the case sits on the base; with none, it runs to the floor), the
//     face frame's thickness deep.
// The sides stand on the base (or run to the floor: notched sides, no base); an inset back sits in
// rabbets in the sides only and runs their full height, and the bottom, the stretchers or top and the
// nailer stop at its front face (D4, my call); a full back covers the sides' back edges, and they
// start at its front face too. The bottom's top face is level with the face frame's bottom rail's top
// edge (§5.3), so a drawer slides out with no lip. Every size follows a number of the case or the
// face frame, started from How I build (`shop.cases`).
//
// Every create op carries an explicit id from the IdMaker; the ops are in their parsed form,
// defaults filled, so they are exactly what validateOps hands over.

import { applyOps } from '../../apply.js'
import {
  ButtParamsSchema,
  DovetailParamsSchema,
  HousingParamsSchema,
  MortiseTenonParamsSchema,
  RabbetParamsSchema,
  type ButtParams,
  type Joint,
} from '../../joint.js'
import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { tenonLenRule, tenonThickRule, type CaseJoint, type ShopDefaults } from '../../shop.js'
import type { NumberExpr, NumberRule } from '../numberRules.js'
import type { Anchor, AxisRule, Placement } from '../schema.js'
import { findNumber } from '../scope.js'
import type { BlockBox, BoxAxis, CaseBlock, CaseChoices, FrameBlock } from './schema.js'
import { FLAT, UPRIGHT, boardInput, face, randomIds, rectOpening, sectionPlaces, span, startSize, through } from './frame.js'
import type { BoardInput, IdMaker, JointInput } from './frame.js'
import { withNames } from './names.js'
import { splitTenonOps } from './split.js'
import { blockBoards, blockById, blockSections, childBlocks, isFaceFrame } from './tree.js'

// A cabinet: its block name (the case's: "Case" on the Cases shelf), overall size, wood (the face
// frame's, and the doors' and fronts' to come: D3), and what makes it a base or a wall cabinet: its
// top, whether it has a base, and a nailer. How I build gives everything else (spec §5.10): the back,
// the joints and which base, separate or notched, so a spec says only whether there is one.
export type CabinetSpec = {
  name: string
  size: [number, number, number]
  wood: string
  top: 'stretchers' | 'solid'
  base: boolean
  nailer: boolean
}

type Cases = ShopDefaults['cases']
export type FaceFrameJoint = Cases['ff_joint']
type NumberDef = [name: string, label: string, group: string, value: (c: Cases) => number]

// The case's numbers (D5), in the order the numbers column shows them. The back's thickness is How I
// build's for the back it is.
const CASE_NUMBERS: NumberDef[] = [
  ['case_t', 'Case stock', 'Case', (c) => c.stock_t],
  ['back_t', 'Back thickness', 'Back', (c) => (c.back === 'full' ? c.full_back_t : c.back_t)],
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

// A mortise-and-tenon or loose-tenon face frame's tenon numbers: How I build's rules, live in the face
// frame's scope (its stile width; its box's thickness, the face frame's).
const TENON_NUMBERS: [name: string, label: string, rule: (shop: ShopDefaults) => NumberRule][] = [
  ['tenon_len', 'Tenon length', tenonLenRule],
  ['tenon_t', 'Tenon thickness', tenonThickRule],
]
const tenonNumbers = (shop: ShopDefaults, block: string): Op[] =>
  TENON_NUMBERS.map(([name, label, rule]): Op => ({ op: 'set_number', name, rule: rule(shop), label, group: 'Joints', block, source: 'how_i_build' }))
export const isTenoned = (joint: FaceFrameJoint): boolean => joint === 'mt' || joint === 'loose'

// ── Rules ────────────────────────────────────────────────────────────────────

const at = (mine: 'min' | 'max', to: Anchor, offset = 0): AxisRule => ({ rule: 'at', mine, to, offset })
const between = (from: string, to: string): AxisRule => span(face(from, 'max'), face(to, 'min'))
const n = (name: string): NumberExpr => ({ n: name })
const minus = (name: string): NumberExpr => ({ op: 'sub', a: 0, b: n(name) })
const boxSpan = (of: string, extend: [NumberExpr, NumberExpr]): BoxAxis => ({ rule: 'span', from: face(of, 'min'), to: face(of, 'max'), extend })

// The face frame's box up the case: the case's height, raised by base_h at the bottom over a base or
// notched sides' toe kick; with no base, to the floor (D4).
const faceFrameUp = (caseBlk: string, base: CaseChoices['base']): BoxAxis => boxSpan(caseBlk, [base === 'none' ? 0 : minus('base_h'), 0])

// A case part lying flat with its length across the case and its width front to back (a bottom, a
// stretcher, a top), and one standing with its length up and its width front to back (a side), or
// its length front to back and its width up (a base rail).
export const LAID: [number, number, number] = [90, 0, 0]
export const STANDING: [number, number, number] = [0, 90, 90]
const END_ON: [number, number, number] = [0, 90, 0]

// ── The parts each choice makes ──────────────────────────────────────────────

// A case as the parts of a choice are made against it: its block, its sheet stock, its numbers'
// values and the piece's size (makeCabinetOps: How I build's; an edit: the piece's as they stand),
// and once they are made, its sides and its back.
type CaseBox = { blk: string; stock: string; value: (name: string) => number; size: [number, number, number] }
type CaseAt = CaseBox & { sideL: string; sideR: string; back: string | null }

// What a choice makes: its boards, in an order they can be made in; their joints; and their ids, in
// the order the case's record lists them.
type Made = { parts: string[]; boards: BoardInput[]; joints: JointInput[] }
const NOTHING: Made = { parts: [], boards: [], joints: [] }

const caseFace = (k: CaseBox, end: Anchor['at']): Anchor => face(k.blk, end)
const caseSpan = (k: CaseBox): AxisRule => span(caseFace(k, 'min'), caseFace(k, 'max'))
const sheet = (k: CaseBox, b: Omit<Parameters<typeof boardInput>[0], 'species' | 'kind'>, species = k.stock): BoardInput =>
  boardInput({ ...b, species, kind: 'sheet' })
const size = (l: number, w: number, t: number) => ({ l: startSize(l), w: startSize(w), t: startSize(t) })
// A part's start transform, turned `rot`; the rules place it.
const turned = (rot: [number, number, number]): BoardInput['transform'] => ({ pos: [0, 0, 0], rot })

// The sizes the case's parts start at, from its numbers and the piece's size; the rules size them to
// their boxes.
function startSizes(k: CaseBox): { caseW: number; caseD: number; inside: number; housed: number } {
  const caseW = k.size[0] - 2 * k.value('ff_overhang')
  const inside = caseW - 2 * k.value('case_t')
  return { caseW, caseD: k.size[2] - k.value('ff_t'), inside, housed: inside + 2 * k.value('dado_d') }
}

// ── Joints ──

const joint = (id: string, a: string, b: string, enabled = true) => ({ id, a, b, enabled, generated: null })
const butt = (id: string, a: string, b: string, fastener: ButtParams['fastener'], enabled = true): JointInput => ({
  ...joint(id, a, b, enabled),
  type: 'butt',
  links: {},
  params: ButtParamsSchema.parse({ fastener }),
})

// The joint of a part laid across the case (the bottom, the top or a stretcher, a fixed shelf) and
// one it stands in or on (a side, a partition), as the case's joint choice makes it (§5.2): `a` the
// part cut, `b` the part entering it; `atEnd` where `b` meets a side's end (the solid top, the
// stretchers), the side `a`.
//   - dado: a housing as deep as dado_d (`dadoD`, its value);
//   - rabbet: a rabbet at a side's end, as deep as half the side is thick; a housing elsewhere;
//   - screws, dowels, pocket screws: a butt joint with that fastener;
//   - dovetails: through dovetails at a side's end, the side the pin board; a housing elsewhere.
export function caseJoint(choice: CaseJoint, a: string, b: string, atEnd: boolean, dadoD: number, id: string, enabled = true): JointInput {
  switch (choice) {
    case 'screws':
      return butt(id, a, b, 'screw', enabled)
    case 'dowels':
      return butt(id, a, b, 'dowel', enabled)
    case 'pocket_screws':
      return butt(id, a, b, 'pocket_screw', enabled)
    case 'rabbet':
      if (atEnd) return { ...joint(id, a, b, enabled), type: 'rabbet', links: {}, params: RabbetParamsSchema.parse({}) }
      break
    case 'dovetails':
      if (atEnd) return { ...joint(id, a, b, enabled), type: 'dovetail', links: {}, params: DovetailParamsSchema.parse({ variant: 'through' }) }
      break
    case 'dado':
      break
  }
  return {
    ...joint(id, a, b, enabled),
    type: 'housing',
    links: { 'params.depth': 'dado_d' },
    params: HousingParamsSchema.parse(dadoD > 0 ? { depth: dadoD } : {}),
  }
}

// A face frame joint, as the face frame's joint choice makes it (§5.3): pocket screws or dowels, a
// butt joint; a mortise and tenon, or a loose tenon, its length following `depth` (tenon_len, or a
// divider's short tenon) and its thickness tenon_t, both the face frame's.
export function faceFrameJoint(choice: FaceFrameJoint, a: string, b: string, depth: string, id: string, enabled = true): JointInput {
  if (!isTenoned(choice)) return butt(id, a, b, choice === 'dowels' ? 'dowel' : 'pocket_screw', enabled)
  return {
    ...joint(id, a, b, enabled),
    type: 'mortise_tenon',
    links: { 'params.depth': depth, 'params.thickness': 'tenon_t' },
    params: MortiseTenonParamsSchema.parse(choice === 'loose' ? { loose: true } : {}),
  }
}

// The face frame's joint choice, as its joints show it: the joint of a stile and a rail (a mortise and
// tenon, a loose tenon, dowels; pocket screws otherwise, and for a face frame with none).
export function faceFrameJointOf(model: Model, ff: FrameBlock): FaceFrameJoint {
  const stiles = [ff.parts.stile_l, ff.parts.stile_r]
  const rails = [ff.parts.rail_top, ff.parts.rail_bottom]
  const j = model.joints.find(
    (x) => !x.generated && ((stiles.includes(x.a) && rails.includes(x.b)) || (stiles.includes(x.b) && rails.includes(x.a))),
  )
  if (j?.type === 'mortise_tenon') return j.params.loose ? 'loose' : 'mt'
  return j?.type === 'butt' && j.params.fastener === 'dowel' ? 'dowels' : 'pocket_screws'
}

// Whether a joint is already the kind `want` is (its params as they are: a stopped dado stays one):
// the same type, and the same fastener, dovetail or tenon.
function sameKind(j: Joint, want: JointInput): boolean {
  if (j.type === 'butt' && want.type === 'butt') return j.params.fastener === want.params.fastener
  if (j.type === 'dovetail' && want.type === 'dovetail') return j.params.variant === want.params.variant
  if (j.type === 'mortise_tenon' && want.type === 'mortise_tenon') return !j.params.stub && j.params.loose === want.params.loose
  return j.type === want.type
}

// ── The sides and the back ──

// What the sides stand on: a separate base's front (D4), else the floor, the case's bottom.
const sidesUp = (k: CaseBox, baseFront: string | null): AxisRule =>
  baseFront ? span(face(baseFront, 'max'), caseFace(k, 'max')) : caseSpan(k)

// The left side's placement (the right is its mirror about the case): at the case's left, standing
// on `baseFront` (else the floor), from a full back's front face (else the case's back) to its front.
const sidePlace = (k: CaseAt, baseFront: string | null, back: CaseChoices['back']): Placement => ({
  kind: 'axes',
  x: at('min', caseFace(k, 'min')),
  y: sidesUp(k, baseFront),
  z: back === 'full' && k.back ? span(face(k.back, 'max'), caseFace(k, 'max')) : caseSpan(k),
})

// The back's placement and links, its full height the sides': at the case's back, across the case box
// (full), or between the sides and back_rabbet into each one's rabbet (inset). An inset back's width
// runs into the rabbets across its width, so it is the span's extends, not a hidden length.
function backPlace(k: CaseAt, baseFront: string | null, back: CaseChoices['back']): { place: Placement; links: Record<string, string> } {
  const r = k.value('back_rabbet')
  const x: AxisRule = back === 'full' ? caseSpan(k) : { rule: 'span', from: face(k.sideL, 'max'), to: face(k.sideR, 'min'), extend: [r, r] }
  return {
    place: { kind: 'axes', x, y: sidesUp(k, baseFront), z: at('min', caseFace(k, 'min')) },
    links: back === 'full' ? { 'dims.t': 'back_t' } : { 'dims.t': 'back_t', 'place.x.extend.0': 'back_rabbet', 'place.x.extend.1': 'back_rabbet' },
  }
}

// The back to each side: in the side's rabbet, as deep as back_rabbet and as wide as the back is
// thick (inset); screwed to its back edge (full).
function backJoints(k: CaseAt, back: CaseChoices['back'], ids: IdMaker): JointInput[] {
  const id = k.back
  if (!id) return []
  return [k.sideL, k.sideR].map(
    (side): JointInput =>
      back === 'full'
        ? butt(ids('jnt_'), side, id, 'screw')
        : {
            ...joint(ids('jnt_'), side, id),
            type: 'rabbet',
            links: { 'params.depth': 'back_rabbet', 'params.width': 'back_t' },
            params: RabbetParamsSchema.parse({ depth: k.value('back_rabbet'), width: k.value('back_t') }),
          },
  )
}

// ── The base ──

// A separate base (D4): the Base front, its face base_setback behind the piece's; the Base back at
// the case's back; and the two end rails between them, at the case's sides, screwed to both. Set
// against the case and the piece only, so it is made before the sides that stand on it.
function separateBase(k: CaseBox, ids: IdMaker): Made {
  const [front, back, railL, railR] = [ids('brd_'), ids('brd_'), ids('brd_'), ids('brd_')]
  const { caseW } = startSizes(k)
  const [t, h, setback] = [k.value('case_t'), k.value('base_h'), k.value('base_setback')]
  const kick = { y: at('min', caseFace(k, 'min')), links: { 'dims.w': 'base_h', 'dims.t': 'case_t' } }
  const railLength = k.size[2] - setback - 2 * t
  return {
    parts: [front, back, railL, railR],
    boards: [
      sheet(k, {
        id: front,
        name: 'Base front',
        dims: size(caseW, h, t),
        transform: turned(FLAT),
        place: { kind: 'axes', x: caseSpan(k), y: kick.y, z: at('max', face('piece', 'max'), -setback) },
        links: { ...kick.links, 'place.z.offset': '-base_setback' },
      }),
      sheet(k, {
        id: back,
        name: 'Base back',
        dims: size(caseW, h, t),
        transform: turned(FLAT),
        place: { kind: 'axes', x: caseSpan(k), y: kick.y, z: at('min', caseFace(k, 'min')) },
        links: kick.links,
      }),
      sheet(k, {
        id: railL,
        name: 'Left base rail',
        dims: size(railLength, h, t),
        transform: turned(END_ON),
        place: { kind: 'axes', x: at('min', caseFace(k, 'min')), y: kick.y, z: between(back, front) },
        links: kick.links,
      }),
      sheet(k, {
        id: railR,
        name: 'Right base rail',
        dims: size(railLength, h, t),
        transform: turned(END_ON),
        place: { kind: 'mirror', of: railL, axis: 'x', about: k.blk },
      }),
    ],
    joints: [railL, railR].flatMap((rail) => [butt(ids('jnt_'), front, rail, 'screw'), butt(ids('jnt_'), back, rail, 'screw')]),
  }
}

// Notched sides' Toe kick (D4): between the sides, base_h tall at the case's bottom, its face where a
// separate base's front would be; screwed to each side.
function toeKick(k: CaseAt, ids: IdMaker): Made {
  const id = ids('brd_')
  return {
    parts: [id],
    boards: [
      sheet(k, {
        id,
        name: 'Toe kick',
        dims: size(startSizes(k).inside, k.value('base_h'), k.value('case_t')),
        transform: turned(FLAT),
        place: {
          kind: 'axes',
          x: between(k.sideL, k.sideR),
          y: at('min', caseFace(k, 'min')),
          z: at('max', face('piece', 'max'), -k.value('base_setback')),
        },
        links: { 'dims.t': 'case_t', 'dims.w': 'base_h', 'place.z.offset': '-base_setback' },
      }),
    ],
    joints: [k.sideL, k.sideR].map((side) => butt(ids('jnt_'), side, id, 'screw')),
  }
}

// ── The top ──

// The top (D4): a solid Top, or a Front and a Back stretcher (stretcher_w wide, at the case's front
// and against the back), laid flat at the case's top between the sides, from the back's front face
// to the case's front, each into the sides at their ends by the case's joint. `lead` is the part the
// interior's opening and the parts inside the case meet (the Top or the Front stretcher), `under`
// the one the nailer hangs from (the Top or the Back stretcher).
type TopMade = Made & { top: string | null; stretchers: [string, string] | null; lead: string; under: string }

function topParts(k: CaseAt, top: CaseChoices['top'], choice: CaseJoint, ids: IdMaker): TopMade {
  const { caseD, housed } = startSizes(k)
  const t = k.value('case_t')
  const backFace = k.back ? face(k.back, 'max') : caseFace(k, 'min')
  const laid = (id: string, name: string, dims: BoardInput['dims'], z: AxisRule, links: Record<string, string> = {}): BoardInput =>
    sheet(k, {
      id,
      name,
      dims,
      transform: turned(LAID),
      place: { kind: 'axes', x: between(k.sideL, k.sideR), y: at('max', caseFace(k, 'max')), z },
      links: { 'dims.t': 'case_t', ...links },
    })
  const joints = (parts: string[]): JointInput[] =>
    parts.flatMap((p) => [k.sideL, k.sideR].map((side) => caseJoint(choice, side, p, true, k.value('dado_d'), ids('jnt_'))))
  if (top === 'solid') {
    const id = ids('brd_')
    const board = laid(id, 'Top', size(housed, caseD - k.value('back_t'), t), span(backFace, caseFace(k, 'max')))
    return { parts: [id], boards: [board], joints: joints([id]), top: id, stretchers: null, lead: id, under: id }
  }
  const [front, back] = [ids('brd_'), ids('brd_')]
  const stretcher = (id: string, name: string, z: AxisRule) => laid(id, name, size(housed, k.value('stretcher_w'), t), z, { 'dims.w': 'stretcher_w' })
  return {
    parts: [front, back],
    boards: [stretcher(front, 'Front stretcher', at('max', caseFace(k, 'max'))), stretcher(back, 'Back stretcher', at('min', backFace))],
    joints: joints([front, back]),
    top: null,
    stretchers: [front, back],
    lead: front,
    under: back,
  }
}

// ── makeCabinetOps ───────────────────────────────────────────────────────────

// An empty piece → a cabinet, one batch (one undo step), built as How I build says (its back, its base
// when `spec` has one, its case joint, its face frame joint):
//   - the piece's size;
//   - the case block, then the face frame block (parent: the case), before any part, number or anchor
//     names them (validateOps finds a block an anchor names, and a number's block, only once it is
//     made);
//   - the case's numbers and the face frame's, each owned by its block, from How I build; with
//     tenons, the face frame's tenon numbers, following How I build's rules;
//   - the case's parts (D4), in How I build's case stock, the back in its back stock, as sheet goods:
//     the base (separate: front, back and two end rails; notched: a toe kick between the sides), the
//     sides, the back, the bottom, the stretchers or the solid top, and the nailer;
//   - the face frame's stiles and rails in `spec.wood`, set against its box, ungrooved;
//   - the face frame's opening and the case's interior, each its block's root section, filled open;
//   - the joints: the bottom and the stretchers or top into the sides by the case's joint (a dado: a
//     `housing`, its depth following dado_d), the back in a rabbet in each side or screwed to them,
//     the nailer and the base screwed, the face frame's rails to its stiles by its joint.
// Each part is made after the parts it is set against. Its parts carry the names partNames gives them.
export function makeCabinetOps(spec: CabinetSpec, shop: ShopDefaults, ids: IdMaker = randomIds): Op[] {
  const c = shop.cases
  const base: CaseChoices['base'] = spec.base ? c.base : 'none'
  const [W, H] = spec.size
  const caseBlk = ids('blk_')
  const ffBlk = ids('blk_')
  const [caseSec, ffSec] = [ids('sec_'), ids('sec_')]
  const box: CaseBox = { blk: caseBlk, stock: c.stock, value: (name) => CASE_NUMBERS.find(([x]) => x === name)?.[3](c) ?? NaN, size: spec.size }

  // The sizes the parts start at; the rules size them to their boxes.
  const { caseW, caseD, inside, housed } = startSizes(box)
  const raised = base === 'none' ? 0 : c.base_h
  const sideH = base === 'separate' ? H - c.base_h : H

  // ── The base ──
  // Separate: the front, the back and the two end rails, in the order the case's record lists them.
  const separate = base === 'separate' ? separateBase(box, ids) : NOTHING
  const baseFront = separate.parts[0] ?? null

  // ── The sides and the back ──
  // A full back is made before the sides that start at it; an inset one after the sides it sits in.
  const [sideL, sideR] = [ids('brd_'), ids('brd_')]
  const back = ids('brd_')
  const k: CaseAt = { ...box, sideL, sideR, back }
  const sides: BoardInput[] = [
    sheet(k, {
      id: sideL,
      name: 'Left side',
      dims: size(sideH, caseD, c.stock_t),
      transform: turned(STANDING),
      place: sidePlace(k, baseFront, c.back),
      links: { 'dims.t': 'case_t' },
    }),
    sheet(k, {
      id: sideR,
      name: 'Right side',
      dims: size(sideH, caseD, c.stock_t),
      transform: turned(STANDING),
      place: { kind: 'mirror', of: sideL, axis: 'x', about: caseBlk },
    }),
  ]
  const full = c.back === 'full'
  const backAt = backPlace(k, baseFront, c.back)
  const backBoard = sheet(
    k,
    {
      id: back,
      name: 'Back',
      dims: size(sideH, full ? caseW : inside + 2 * c.back_rabbet, k.value('back_t')),
      transform: turned(UPRIGHT),
      place: backAt.place,
      links: backAt.links,
    },
    full ? c.full_back_stock : c.back_stock,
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
      transform: turned(UPRIGHT),
      place: { kind: 'axes', x: at('min', ffFace('min')), y: through(ffBlk), z: ffThick },
      links: { 'dims.w': 'stile_w' },
    }),
    frame({
      id: stileR,
      name: 'Right stile',
      dims: size(H - raised, c.ff_stile_w, c.ff_t),
      transform: turned(UPRIGHT),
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
  const bottom = ids('brd_')
  const inCase: BoardInput[] = [
    sheet(k, {
      id: bottom,
      name: 'Bottom',
      dims: size(housed, caseD - k.value('back_t'), c.stock_t),
      transform: turned(LAID),
      place: { kind: 'axes', x: between(sideL, sideR), y: at('max', face(railBottom, 'max')), z: span(face(back, 'max'), caseFace(k, 'max')) },
      links: { 'dims.t': 'case_t' },
    }),
  ]
  const top = topParts(k, spec.top, c.joint, ids)
  inCase.push(...top.boards)
  // Under the back stretcher or the top, against the back.
  const nailer = spec.nailer ? ids('brd_') : null
  if (nailer) {
    inCase.push(
      sheet(k, {
        id: nailer,
        name: 'Nailer',
        dims: size(inside, c.nailer_w, c.stock_t),
        transform: turned(FLAT),
        place: { kind: 'axes', x: between(sideL, sideR), y: at('max', face(top.under, 'min')), z: at('min', face(back, 'max')) },
        links: { 'dims.t': 'case_t', 'dims.w': 'nailer_w' },
      }),
    )
  }
  const kick = base === 'notched' ? toeKick(k, ids) : NOTHING
  inCase.push(...kick.boards)

  // ── The openings ──
  const [ffOpening, caseOpening] = [ids('opn_'), ids('opn_')]
  const openings: Op[] = [
    { op: 'add_opening', opening: { ...rectOpening(ffOpening, { left: stileL, right: stileR, bottom: railBottom, top: railTop }), name: 'Opening' } },
    { op: 'add_opening', opening: { ...rectOpening(caseOpening, { left: sideL, right: sideR, bottom, top: top.lead }), name: 'Interior' } },
  ]

  // ── The joints ──
  const joints: JointInput[] = [
    ...[sideL, sideR].map((side) => caseJoint(c.joint, side, bottom, false, c.dado_d, ids('jnt_'))),
    ...top.joints,
    ...backJoints(k, c.back, ids),
    ...(nailer ? [sideL, sideR].map((side) => butt(ids('jnt_'), side, nailer, 'screw')) : []),
    ...separate.joints,
    ...kick.joints,
    ...[stileL, stileR].flatMap((stile) => [railTop, railBottom].map((rail) => faceFrameJoint(c.ff_joint, stile, rail, 'tenon_len', ids('jnt_')))),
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
    y: faceFrameUp(caseBlk, base),
    z: { rule: 'at', mine: 'min', to: caseFace(k, 'max'), offset: 0, size: n('ff_t') },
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
      top: top.top,
      stretchers: top.stretchers,
      nailer,
      base: [...separate.parts, ...kick.parts],
      supports: [],
    },
    choices: { top: spec.top, back: c.back, base, joint: c.joint },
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
  const backAndSides = full ? [backBoard, ...sides] : [...sides, backBoard]

  return [
    { op: 'set_piece_size', size: [...spec.size] },
    { op: 'set_block', block: caseRecord },
    { op: 'set_block', block: ffRecord },
    ...numbers(CASE_NUMBERS, caseBlk),
    ...numbers(FACE_FRAME_NUMBERS, ffBlk),
    ...(isTenoned(c.ff_joint) ? tenonNumbers(shop, ffBlk) : []),
    ...[...separate.boards, ...backAndSides, ...faceFrame, ...inCase].map((board): Op => ({ op: 'add_board', board })),
    ...openings,
    ...joints.map((joint): Op => ({ op: 'add_joint', joint })),
  ]
}

// ── The edits ────────────────────────────────────────────────────────────────

const addBoard = (board: BoardInput): Op => ({ op: 'add_board', board })
const addJoint = (joint: JointInput): Op => ({ op: 'add_joint', joint })
const removeBoard = (id: string): Op => ({ op: 'remove_board', id })

// Whether two records are the same, whatever order their keys are in.
const canon = (v: unknown): string =>
  JSON.stringify(v, (_key, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => p.localeCompare(q))) : x,
  )
const same = (a: unknown, b: unknown): boolean => canon(a) === canon(b)

// The case block `caseId`, and the case as an edit makes parts against it: its numbers as the piece
// has them, its stock its left side's. Null for a block that isn't a case, or one without its sides.
function openCase(model: Model, caseId: string): { c: CaseBlock; k: CaseAt } | null {
  const c = blockById(model, caseId)
  if (c?.type !== 'case' || !model.piece) return null
  const side = model.boards.find((b) => b.id === c.parts.side_l)
  if (!side || !model.boards.some((b) => b.id === c.parts.side_r)) return null
  const k: CaseAt = {
    blk: c.id,
    stock: side.species,
    value: (name) => findNumber(model, c.id, name)?.value ?? NaN,
    size: model.piece.size,
    sideL: c.parts.side_l,
    sideR: c.parts.side_r,
    back: c.parts.back,
  }
  return { c, k }
}

// The separate base's front, which the sides and the back stand on; null for any other base.
const baseFrontOf = (c: CaseBlock): string | null => (c.choices.base === 'separate' ? (c.parts.base[0] ?? null) : null)

// The board `id` given `place`; nothing when it has it already, or there is no such board.
function placeOps(model: Model, id: string | null, place: Placement): Op[] {
  const board = id === null ? undefined : model.boards.find((b) => b.id === id)
  return board && !same(board.place, place) ? [{ op: 'set_placement', id: board.id, place }] : []
}

// The case's record with the parts `gone` takes out no longer among those Brian named.
const keptNames = (c: CaseBlock, gone: string[]): string[] => c.renamed.filter((id) => !gone.includes(id))

// ── Setting what named one part against another ──

const swapRule = (r: AxisRule, to: (a: Anchor) => Anchor): AxisRule =>
  r.rule === 'at' ? { ...r, to: to(r.to) } : { ...r, from: to(r.from), to: to(r.to) }

// A placement with each anchor `to` gives in place of its own (a drawer's boards moving to a new
// opening: drawer.ts).
export function swapPlace(p: Placement, to: (a: Anchor) => Anchor): Placement {
  if (p.kind === 'axes') return { ...p, x: swapRule(p.x, to), y: swapRule(p.y, to), z: swapRule(p.z, to) }
  if (p.kind === 'fills' && p.across) return { ...p, across: swapRule(p.across, to) }
  return p
}

export function swapBoxAxis(r: BoxAxis, to: (a: Anchor) => Anchor): BoxAxis {
  switch (r.rule) {
    case 'span':
      return { ...r, from: to(r.from), to: to(r.to) }
    case 'at':
      return { ...r, to: to(r.to) }
    case 'longest':
      return { ...r, to: to(r.to), room_to: to(r.room_to) }
  }
}

const pairKey = (a: string, b: string): string => [a, b].sort().join(' ')

// An anchor on a part `swap` takes away, set on the part it gives instead.
const swapper =
  (swap: Map<string, string>) =>
  (a: Anchor): Anchor => {
    const next = swap.get(a.of)
    return next ? { ...a, of: next } : a
  }

// Everything that names a part `swap` takes away, set to name the part it gives instead: each
// board's placement, each rect opening's bounds (the opening keeping its id: taken out and put back),
// each joint (keeping its id; one that would come to join two parts already joined goes) and each
// block's box. The boards in `skip` are left as they are, and their joints with the parts going go
// with them, as do joints between two of the parts going.
function retargetOps(model: Model, swap: Map<string, string>, skip: ReadonlySet<string>): Op[] {
  const to = swapper(swap)
  const ops: Op[] = []
  for (const b of model.boards) {
    if (b.generated || !b.place || swap.has(b.id) || skip.has(b.id)) continue
    ops.push(...placeOps(model, b.id, swapPlace(b.place, to)))
  }
  for (const o of model.openings) {
    if (o.kind !== 'rect') continue
    const lo: [Anchor, Anchor] = [to(o.lo[0]), to(o.lo[1])]
    const hi: [Anchor, Anchor] = [to(o.hi[0]), to(o.hi[1])]
    if (same([lo, hi], [o.lo, o.hi])) continue
    ops.push({ op: 'remove_opening', id: o.id }, { op: 'add_opening', opening: { ...o, lo, hi } })
  }
  const joined = new Set(model.joints.map((j) => pairKey(j.a, j.b)))
  for (const j of model.joints) {
    const [a, b] = [swap.get(j.a) ?? j.a, swap.get(j.b) ?? j.b]
    if (j.generated || (a === j.a && b === j.b)) continue
    if (skip.has(j.a) || skip.has(j.b) || (swap.has(j.a) && swap.has(j.b))) continue
    ops.push({ op: 'remove_joint', id: j.id })
    if (joined.has(pairKey(a, b))) continue
    joined.add(pairKey(a, b))
    ops.push({ op: 'add_joint', joint: { ...j, a, b } })
  }
  for (const block of model.blocks ?? []) {
    if (block.box.kind !== 'axes') continue
    const box: BlockBox = { ...block.box, x: swapBoxAxis(block.box.x, to), y: swapBoxAxis(block.box.y, to), z: swapBoxAxis(block.box.z, to) }
    if (!same(box, block.box)) ops.push({ op: 'set_block', block: { ...block, box } })
  }
  return ops
}

// ── setCaseTop ──

// The case's top → a solid top or two stretchers (D4), one batch:
//   1. the new part or parts (topParts), into the sides by the case's joint;
//   2. the nailer under the Top or the Back stretcher (D4);
//   3. everything else that named the old top part names the new one, the Top or the Front
//      stretcher (retargetOps): the interior's opening, and the partitions' and shelves' spans and
//      dadoes;
//   4. the old part or parts out, their joints to the sides with them;
//   5. the case's record; then the names (withNames).
// Every other part keeps its id. [] for the top the case has, or a block that isn't a case.
export function setCaseTop(model: Model, caseId: string, top: 'stretchers' | 'solid', shop: ShopDefaults, ids: IdMaker): Op[] {
  const open = openCase(model, caseId)
  if (!open || open.c.choices.top === top) return []
  const { c, k } = open
  const made = topParts(k, top, c.choices.joint, ids)
  const old = c.parts.top ? [c.parts.top] : (c.parts.stretchers ?? [])
  const nailer = model.boards.find((b) => b.id === c.parts.nailer)
  const ops: Op[] = [...made.boards.map(addBoard), ...made.joints.map(addJoint)]
  if (nailer?.place) ops.push(...placeOps(model, nailer.id, swapPlace(nailer.place, swapper(new Map(old.map((id) => [id, made.under]))))))
  ops.push(...retargetOps(model, new Map(old.map((id) => [id, made.lead])), new Set([k.sideL, k.sideR, ...(nailer ? [nailer.id] : [])])))
  ops.push(...old.map(removeBoard))
  const parts = { ...c.parts, top: made.top, stretchers: made.stretchers }
  ops.push({ op: 'set_block', block: { ...c, parts, choices: { ...c.choices, top }, renamed: keptNames(c, old) } })
  return withNames(model, ops, ids)
}

// ── setCaseBack ──

// The back → full or inset (D4), one batch. The back keeps its id:
//   - full: back_t How I build's full back thickness; the back in its full back stock, across the
//     whole case box, screwed to each side; the sides start at its front face (the bottom, the top,
//     the stretchers and the nailer already stop there);
//   - inset: back_t How I build's; the back in its back stock, between the sides in their rabbets;
//     the sides the case's depth.
// Then the case's record and the names. [] for the back the case has, or a block that isn't a case.
export function setCaseBack(model: Model, caseId: string, back: 'inset' | 'full', shop: ShopDefaults, ids: IdMaker): Op[] {
  const open = openCase(model, caseId)
  if (!open || open.c.choices.back === back) return []
  const { c } = open
  const choice: Op = { op: 'set_block', block: { ...c, choices: { ...c.choices, back } } }
  const board = model.boards.find((b) => b.id === c.parts.back)
  if (!board) return withNames(model, [choice], ids) // a case with no back has only the choice to change

  const full = back === 'full'
  const backT = full ? shop.cases.full_back_t : shop.cases.back_t
  const k: CaseAt = { ...open.k, value: (name) => (name === 'back_t' ? backT : open.k.value(name)) }
  const ops: Op[] = []
  // Its thickness, How I build's for the back it is now.
  const own = (model.piece?.numbers ?? []).find((x) => x.block === caseId && x.name === 'back_t')
  if (own?.value !== backT) {
    ops.push({ op: 'set_number', name: 'back_t', block: caseId, value: backT, source: 'how_i_build', ...(own ? {} : { label: 'Back thickness', group: 'Back' }) })
  }
  // Its stock; its placement, its links into it going first and coming after (an inset back's rabbets).
  const stock = full ? shop.cases.full_back_stock : shop.cases.back_stock
  if (board.species !== stock) ops.push({ op: 'update_board', id: board.id, patch: { species: stock } })
  const want = backPlace(k, baseFrontOf(c), back)
  const backOps: Op[] = []
  const unlink = Object.keys(board.links ?? {}).filter((path) => path.startsWith('place.') && !(path in want.links))
  if (unlink.length > 0) backOps.push({ op: 'set_links', target: board.id, links: Object.fromEntries(unlink.map((path) => [path, null])) })
  backOps.push(...placeOps(model, board.id, want.place))
  const link = Object.entries(want.links).filter(([path, name]) => board.links?.[path] !== name)
  if (link.length > 0) backOps.push({ op: 'set_links', target: board.id, links: Object.fromEntries(link) })
  // The sides: from its front face, or the case's depth.
  const sideOps = placeOps(model, c.parts.side_l, sidePlace(k, baseFrontOf(c), back))
  // A full back's sides are set against it and an inset back against the sides, so whichever stops
  // reading the other moves first: to a full back the back, to an inset one the sides. Between the
  // two the back and the sides never each read the other, nor do they in the undo, which runs the
  // other way round (invertOps replays each op with the rules evaluated: a cycle there sizes the
  // sides wrong, and the undo is refused).
  ops.push(...(full ? [...backOps, ...sideOps] : [...sideOps, ...backOps]))
  // Its joints to the sides: screwed, or in their rabbets.
  const sides = new Set([k.sideL, k.sideR])
  for (const j of model.joints) {
    if (!j.generated && ((sides.has(j.a) && j.b === board.id) || (sides.has(j.b) && j.a === board.id))) ops.push({ op: 'remove_joint', id: j.id })
  }
  ops.push(...backJoints(k, back, ids).map(addJoint), choice)
  return withNames(model, ops, ids)
}

// ── setCaseBase ──

// The case's base → separate, notched or none (D4), one batch:
//   1. the new base's parts, screwed (a separate base: front, back and end rails; notched sides: a
//      toe kick between them);
//   2. the sides and the back standing on the separate base's front, else on the floor;
//   3. the old base's parts out, the rails before the front and back they sit between;
//   4. the face frame's box raised by base_h over a base or a toe kick, to the floor with none;
//   5. the case's record; then the names.
// [] for the base the case has, or a block that isn't a case.
export function setCaseBase(model: Model, caseId: string, base: 'separate' | 'notched' | 'none', shop: ShopDefaults, ids: IdMaker): Op[] {
  const open = openCase(model, caseId)
  if (!open || open.c.choices.base === base) return []
  const { c, k } = open
  const made = base === 'separate' ? separateBase(k, ids) : base === 'notched' ? toeKick(k, ids) : NOTHING
  const front = base === 'separate' ? (made.parts[0] ?? null) : null
  const ops: Op[] = [...made.boards.map(addBoard), ...made.joints.map(addJoint)]
  ops.push(...placeOps(model, c.parts.side_l, sidePlace(k, front, c.choices.back)))
  ops.push(...placeOps(model, c.parts.back, backPlace(k, front, c.choices.back).place))
  ops.push(...[...c.parts.base].reverse().map(removeBoard))
  const ff = childBlocks(model, caseId).find(isFaceFrame)
  if (ff?.box.kind === 'axes') {
    const box: BlockBox = { ...ff.box, y: faceFrameUp(caseId, base) }
    if (!same(box, ff.box)) ops.push({ op: 'set_block', block: { ...ff, box } })
  }
  const parts = { ...c.parts, base: made.parts }
  ops.push({ op: 'set_block', block: { ...c, parts, choices: { ...c.choices, base }, renamed: keptNames(c, c.parts.base) } })
  return withNames(model, ops, ids)
}

// ── setCaseJoint ──

// The case's joint → dado, rabbet, screws, dowels, pocket screws or dovetails (§5.2), one batch:
// every joint between a part laid across the case (the bottom, the top or a stretcher, a fixed shelf)
// and one it stands in or on (a side, a partition) is made again as the choice makes it (caseJoint)
// with a fresh id, unless it is that kind already; where the top or a stretcher meets a side's end,
// the side is the part cut. Then the case's record and the names. [] for the joint the case has, or
// a block that isn't a case.
export function setCaseJoint(model: Model, caseId: string, joint: CaseJoint, ids: IdMaker): Op[] {
  const open = openCase(model, caseId)
  if (!open || open.c.choices.joint === joint) return []
  const { c, k } = open
  const p = c.parts
  const sides = [p.side_l, p.side_r]
  const tops = [...(p.top ? [p.top] : []), ...(p.stretchers ?? [])]
  const splits = blockSections(c).flatMap((s) => (s.split ? [s.split] : []))
  const dividers = (dir: 'rails' | 'mullions') => splits.filter((s) => s.dir === dir).flatMap((s) => s.dividers)
  const laid = new Set([p.bottom, ...tops, ...dividers('rails')])
  const standing = new Set([...sides, ...dividers('mullions')])
  const removes: Op[] = []
  const adds: Op[] = []
  for (const j of model.joints) {
    if (j.generated || !((laid.has(j.a) && standing.has(j.b)) || (laid.has(j.b) && standing.has(j.a)))) continue
    // The side, where the joint is at one of its ends.
    const side = tops.some((t) => t === j.a || t === j.b) ? sides.find((s) => s === j.a || s === j.b) : undefined
    const [a, b] = side ? [side, side === j.a ? j.b : j.a] : [j.a, j.b]
    const want = caseJoint(joint, a, b, side !== undefined, k.value('dado_d'), j.id, j.enabled !== false)
    if (sameKind(j, want)) continue
    removes.push({ op: 'remove_joint', id: j.id })
    adds.push(addJoint({ ...want, id: ids('jnt_') }))
  }
  return withNames(model, [...removes, ...adds, { op: 'set_block', block: { ...c, choices: { ...c.choices, joint } } }], ids)
}

// ── setFaceFrameJoint ──

// The face frame's joint → pocket screws, mortise and tenon, loose tenons or dowels (§5.3), one
// batch: every joint between two of its parts (a stile and a rail, a divider and what its ends go
// into) is made again as the choice makes it (faceFrameJoint) with a fresh id, unless it is that kind
// already. A tenon follows the face frame's tenon numbers, made first from How I build's rules where
// its scope has none, and at a divider's short end (in another divider, or a mullion's in a rail)
// its split's divider tenon, made first where the split has none (splitTenonOps). Then the names. []
// when every joint is that kind already, or for a block that isn't a face frame.
export function setFaceFrameJoint(
  model: Model,
  ffId: string,
  joint: 'pocket_screws' | 'mt' | 'loose' | 'dowels',
  shop: ShopDefaults,
  ids: IdMaker,
): Op[] {
  const ff = blockById(model, ffId)
  if (ff?.type !== 'frame' || !isFaceFrame(ff)) return []
  const parts = new Set(blockBoards(ff))
  const changing = model.joints.filter(
    (j) => !j.generated && parts.has(j.a) && parts.has(j.b) && !sameKind(j, faceFrameJoint(joint, j.a, j.b, 'tenon_len', j.id)),
  )
  if (changing.length === 0) return []

  const ops: Op[] = []
  let block: FrameBlock = ff
  if (isTenoned(joint)) {
    ops.push(...tenonNumbers(shop, ffId).filter((o) => o.op === 'set_number' && !findNumber(model, ffId, o.name)))
    let m = ops.length > 0 ? applyOps(model, ops).model : model
    for (const { section } of sectionPlaces(ff)) {
      if (!section.split || section.split.tenon) continue
      const made = splitTenonOps(m, ffId, section.id, shop, ids)
      if (made.ops.length === 0) continue
      ops.push(...made.ops)
      m = applyOps(m, made.ops).model
    }
    const now = blockById(m, ffId)
    if (now?.type === 'frame') block = now
  }
  // The number a tenon's length follows: its split's divider tenon at a divider's short end.
  const stiles = [ff.parts.stile_l, ff.parts.stile_r]
  const depth = (j: Joint): string => {
    const split = sectionPlaces(block).find(({ section }) => section.split?.dividers.includes(j.b))?.section.split
    return split?.tenon && !stiles.includes(j.a) ? split.tenon : 'tenon_len'
  }
  ops.push(
    ...changing.map((j): Op => ({ op: 'remove_joint', id: j.id })),
    ...changing.map((j) => addJoint(faceFrameJoint(joint, j.a, j.b, depth(j), ids('jnt_'), j.enabled !== false))),
  )
  return withNames(model, ops, ids)
}
