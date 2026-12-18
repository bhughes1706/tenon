// Doors, pairs and fixed fronts in a face frame's openings (build 2a, Task 11; cabinets design §5.4,
// plan D4 and D5). An opening holds nothing, a door, a pair of doors, a drawer (drawer.ts, Task 12) or
// a fixed front; each front is a block of its own, in a box the opening and the fit give:
//   - overlay: the opening grown by `overlay` each side, in front of the face frame, `door_t` thick;
//   - inset: the opening shrunk by `inset_gap` each side, flush with the face frame's front;
//   - a pair: the left door from the opening's left edge to its middle, the right from the middle to
//     its right edge, each `pair_gap`/2 short of the middle; the right door `shares` the left's
//     numbers and owns none.
// A door is a Doors shelf entry placed into its box (place.ts placeDoorOps), in the cabinet's wood (D3:
// the face frame's left stile's); a fixed front a slab. Its numbers are its own: the door's, its
// thickness, and the fit's (D5). The hinges a door or a pair hangs on are the fill's: hingeOps places
// them on the hinge stile's back (a slab's back at its hinge edge), as many as the hinge entry gives
// for the door's height, and withNames (names.ts) brings them into line after every edit, so they
// follow the door as it changes. So too each placed front's panels: glued from the strips their size
// in the front's box calls for (glueWork), as a door made fresh at that size is. Every edit is one
// batch, ending with withNames.

import type { Board } from '../../board.js'
import type { Model } from '../../model.js'
import type { Op, SetNumberOp } from '../../ops.js'
import type { ShopDefaults } from '../../shop.js'
import { fmtInches } from '../../cutlist/format.js'
import type { BoxOf } from '../anchors.js'
import { boxesOf } from '../blockBoxes.js'
import { hingeCount, isHinge } from '../hardware.js'
import type { NumberExpr } from '../numberRules.js'
import type { Anchor, HardwarePlacement, HardwareType, NamedNumber } from '../schema.js'
import { numbersOwnedBy, findNumber } from '../scope.js'
import type { Sources } from '../starters/sources.js'
import { swapBoxAxis } from './case.js'
import { face, glueUp, makeSlabDoorOps, randomIds, rectOpening, replaceSection, type BlockAt, type IdMaker } from './frame.js'
import { registerFill } from './fillRegistry.js'
import { hooksOf, onFrame, openBlock, type FillHooks, type Laid } from './kits.js'
import { withNames } from './names.js'
import { doorEntryRefusal, extractDoor, inOrder, placeDoorOps } from './place.js'
import { drawerIn } from './drawer.js'
import type { Block, BlockBox, Fill, FrameBlock } from './schema.js'
import { openingSize } from './split.js'
import {
  blockBoards,
  blockById,
  blockOpenings,
  blockSections,
  childBlocks,
  heldBlocks,
  heldName,
  holderOf,
  isDoorBlock,
  isFaceFrame,
  sectionPlaces,
  type SectionPlace,
} from './tree.js'

// What an opening can hold, as the opening card offers it.
export type OpeningChoice =
  | { kind: 'open' }
  | { kind: 'door'; hinged?: 'left' | 'right' }
  | { kind: 'pair' }
  | { kind: 'drawer' }
  | { kind: 'fixed' }

// The child blocks a fill holds.
export { heldBlocks as fillBlocks } from './tree.js'

export type Fit = 'overlay' | 'inset'
type Side = 'left' | 'right'
type Front = Extract<Fill, { kind: 'door' | 'pair' | 'fixed' }>
const isFront = (fill: Fill): fill is Front => fill.kind === 'door' || fill.kind === 'pair' || fill.kind === 'fixed'

// ── The fit ──────────────────────────────────────────────────────────────────

// The fit numbers a front's place gives it (D5), owned by its first block, with How I build's value.
type FitName = 'overlay' | 'inset_gap' | 'pair_gap'
const FIT_LABELS: Record<FitName, string> = { overlay: 'Overlay', inset_gap: 'Gap', pair_gap: 'Gap between the doors' }
const FIT_NAMES = new Set<string>(Object.keys(FIT_LABELS))
export const fitName = (fit: Fit): FitName => (fit === 'overlay' ? 'overlay' : 'inset_gap')
export const fitNumber = (name: FitName, shop: ShopDefaults, block: string | null = null): SetNumberOp => ({
  op: 'set_number',
  name,
  value: shop.doors[name],
  label: FIT_LABELS[name],
  group: 'Fit',
  block,
  source: 'how_i_build',
})

// A block's own numbers as they stand (those named `names`, else all of them), made again for the
// block that takes its place (a new style, a new section's copy, a drawer box made again): its value,
// rule and words kept. A front's own fit numbers are keptFitNumbers.
export const keptNumbers = (model: Model, blockId: string, names?: ReadonlySet<string>): SetNumberOp[] =>
  numbersOwnedBy(model, blockId)
    .filter((n) => !names || names.has(n.name))
    .map((n: NamedNumber): SetNumberOp => ({
      op: 'set_number',
      name: n.name,
      value: n.value,
      rule: n.rule ?? null,
      follows: n.follows ?? true,
      label: n.label,
      ...(n.group !== undefined ? { group: n.group } : {}),
      block: null,
      source: n.source ?? null,
    }))
export const keptFitNumbers = (model: Model, blockId: string): SetNumberOp[] => keptNumbers(model, blockId, FIT_NAMES)

// Where a front's block sits (D4): across the opening, or the left or right half of it for a pair;
// grown by the overlay or shrunk by the gap; in front of the face frame (overlay) or flush with its
// front (inset), `door_t` thick. Its expressions read the front's numbers (the right door of a pair
// reads the left's).
export type Part = 'whole' | 'left' | 'right'
const minus = (e: NumberExpr): NumberExpr => ({ op: 'sub', a: 0, b: e })
function frontBox(ffId: string, opening: string, fit: Fit, part: Part): BlockBox {
  const edge = (): NumberExpr => (fit === 'overlay' ? { n: 'overlay' } : minus({ n: 'inset_gap' }))
  const gap = (): NumberExpr => minus({ op: 'div', a: { n: 'pair_gap' }, b: 2 })
  const [from, to, extend]: [Anchor['at'], Anchor['at'], [NumberExpr, NumberExpr]] =
    part === 'whole' ? ['min', 'max', [edge(), edge()]] : part === 'left' ? ['min', 'mid', [edge(), gap()]] : ['mid', 'max', [gap(), edge()]]
  return {
    kind: 'axes',
    x: { rule: 'span', from: face(opening, from), to: face(opening, to), extend },
    y: { rule: 'span', from: face(opening, 'min'), to: face(opening, 'max'), extend: [edge(), edge()] },
    z: { rule: 'at', mine: fit === 'overlay' ? 'min' : 'max', to: face(ffId, 'max'), offset: 0, size: { n: 'door_t' } },
  }
}

// The blocks of a front, each with the part of the opening it takes.
const partsOf = (fill: Front): [string, Part][] =>
  fill.kind === 'pair' ? [[fill.blocks[0], 'left'], [fill.blocks[1], 'right']] : [[fill.block, 'whole']]

// ── Placing a front ──────────────────────────────────────────────────────────

// What a new front is: its kind, fit and side, its hinge (none for a fixed front), and the fit numbers
// its first block takes.
type Make = { kind: Front['kind']; fit: Fit; hinged: Side; hinge: HardwareType | null; numbers: SetNumberOp[] }
// What it is made from: a door style (a Doors shelf entry, or a front taken out as one: extractDoor),
// or, for a new fixed front or drawer front, a slab of this starting size (the rules size it to its
// box) and wood.
export type Style = { door: Model } | { slab: [number, number, number]; species: string }

// The cabinet's wood (D3): its face frame's left stile's.
export const woodOf = (model: Model, ff: FrameBlock): string | undefined => model.boards.find((b) => b.id === ff.parts.stile_l)?.species

// A new slab front for section `place` of `laid`'s face frame `ff`, fitted `fit`: the opening grown by
// the overlay (or shrunk by the gap) each side, `t` thick, in the cabinet's wood (else `species`). Null
// for a face frame with no left stile and no wood given: one the edits can't find their way around.
export function slabStyle(laid: Pick<Laid, 'model' | 'boards'>, ff: FrameBlock, place: SectionPlace, fit: Fit, shop: ShopDefaults, t: number, species?: string): Style | null {
  const { x, y } = openingSize(laid, place.bounds)
  const grow = fit === 'overlay' ? shop.doors.overlay : -shop.doors.inset_gap
  const start = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 1)
  const wood = woodOf(laid.model, ff) ?? species
  if (wood === undefined) return null
  return { slab: [start(x[1] - x[0] + 2 * grow), start(y[1] - y[0] + 2 * grow), start(t)], species: wood }
}

// A slab front in its box: the slab door (frame.ts makeSlabDoorOps), its board named for its role
// (`role`: the "Fixed front", the "Drawer front"), and its numbers, its thickness and `numbers`, after
// its block (a block that shares has none).
function slabOps(
  size: [number, number, number],
  species: string,
  at: BlockAt & { name: string },
  role: string,
  numbers: SetNumberOp[],
  ids: IdMaker,
): { ops: Op[]; block: string } {
  const made = makeSlabDoorOps({ name: at.name, size, species }, ids, at)
  const block = made.flatMap((o) => (o.op === 'set_block' ? [o.block.id] : []))[0]
  const own: SetNumberOp[] = at.shares
    ? []
    : [
        { op: 'set_number', name: 'door_t', value: size[2], label: 'Door thickness', group: 'Size', block, source: 'piece' },
        ...numbers.map((n) => ({ ...n, block })),
      ]
  const ops = made.flatMap((o): Op[] =>
    o.op === 'set_block' ? [o, ...own] : o.op === 'add_board' ? [{ ...o, board: { ...o.board, name: role } }] : [o],
  )
  return { ops, block }
}

// One front block in the opening `opening` of face frame `ff` (its section's words `words`): `style`
// in the box `part` of the opening takes for `fit`, in the cabinet's wood, named for its role there
// (`role`: "Door", "Left door", "Fixed front", "Drawer front"), reading `shares`'s numbers or owning
// `numbers` and its own.
export function placeFrontBlock(
  model: Model,
  ff: FrameBlock,
  words: string[],
  opening: string,
  fit: Fit,
  part: Part,
  role: string,
  style: Style,
  shares: string | null,
  numbers: SetNumberOp[],
  ids: IdMaker,
): { ops: Op[]; block: string } {
  const wood = woodOf(model, ff)
  const into = { box: frontBox(ff.id, opening, fit, part), parent: ff.id, shares, name: heldName(role, words) }
  if ('door' in style) return placeDoorOps(model, style.door, { ...into, ...(wood !== undefined ? { wood } : {}), numbers }, ids)
  return slabOps(style.slab, style.species, into, role, numbers, ids)
}

// A front placed in the opening `opening` of face frame `ff` (its section's words `words`): each
// block in its box, named for its role there, and the fill that holds them.
function placeFront(model: Model, ff: FrameBlock, words: string[], opening: string, make: Make, style: Style, ids: IdMaker): { ops: Op[]; fill: Front } {
  const place = (role: string, part: Part, shares: string | null, numbers: SetNumberOp[]): { ops: Op[]; block: string } =>
    placeFrontBlock(model, ff, words, opening, make.fit, part, role, style, shares, numbers, ids)
  const { fit, hinged } = make
  const hinge = (): HardwareType => {
    if (!make.hinge) throw new Error(`placeFront: a ${make.kind} hangs on a hinge.`)
    return make.hinge
  }
  switch (make.kind) {
    case 'door': {
      const door = place('Door', 'whole', null, make.numbers)
      return { ops: door.ops, fill: { kind: 'door', opening, block: door.block, fit, hinged, hinge: hinge() } }
    }
    case 'fixed': {
      const front = place('Fixed front', 'whole', null, make.numbers)
      return { ops: front.ops, fill: { kind: 'fixed', opening, block: front.block, fit } }
    }
    case 'pair': {
      const left = place('Left door', 'left', null, make.numbers)
      const right = place('Right door', 'right', left.block, [])
      return { ops: [...left.ops, ...right.ops], fill: { kind: 'pair', opening, blocks: [left.block, right.block], fit, hinge: hinge() } }
    }
  }
}

// The face frame `ffId`'s section `sectionId` and what it holds; null when the block isn't a face
// frame, or the section isn't one of its filled ones.
export function openingAt(model: Model, ffId: string, sectionId: string): { ff: FrameBlock; place: SectionPlace; fill: Fill } | null {
  const ff = blockById(model, ffId)
  if (ff?.type !== 'frame' || !isFaceFrame(ff)) return null
  const place = sectionPlaces(ff).find((p) => p.section.id === sectionId)
  return place?.section.fill ? { ff, place, fill: place.section.fill } : null
}

export const withFill = (ff: FrameBlock, place: SectionPlace, fill: Fill): Op => ({
  op: 'set_block',
  block: replaceSection(ff, place.section.id, { ...place.section, fill }),
})

// ── The edits ────────────────────────────────────────────────────────────────

// Section `sectionId` of face frame `ffId` → what `choice` says, one batch: what it holds taken out
// (its kind's clear hook), then the new front, its opening kept; then the face frame's record, and the
// names, hinges and slide supports (withNames). A new front's fit is How I build's
// (shop.doors.cabinet_fit), with its overlay or gap, and a pair's gap; a door or a pair is
// `sources.door` hung on `sources.hinge`, a door on the left unless `choice` says; a fixed front is a
// slab as thick as `sources.door`; a drawer is a slab front like it and a box on `sources.slide`
// (drawer.ts drawerIn). [] for the kind it holds (a door's side, when `choice` gives one, is
// setHinged's), a section that isn't a face frame's filled one, a door or pair from a library entry
// that isn't one door (doorEntryRefusal says why), or a drawer on a slide entry with no slide figures.
export function setOpeningFill(
  model: Model,
  ffId: string,
  sectionId: string,
  choice: OpeningChoice,
  sources: Sources,
  shop: ShopDefaults,
  ids: IdMaker,
): Op[] {
  const at = openingAt(model, ffId, sectionId)
  const laid = at && openBlock(model, ffId, shop, ids)
  if (!at || !laid) return []
  const { ff, place, fill } = at
  if (fill.kind === choice.kind) return choice.kind === 'door' && choice.hinged ? setHinged(model, ffId, sectionId, choice.hinged) : []
  if ((choice.kind === 'door' || choice.kind === 'pair') && doorEntryRefusal(sources.door) !== null) return []

  const ops: Op[] = hooksOf(fill.kind).clear(laid, fill)
  if (choice.kind === 'open') return withNames(model, [...ops, withFill(ff, place, { kind: 'open', opening: fill.opening })], ids)

  const fit = shop.doors.cabinet_fit
  const numbers = [fitNumber(fitName(fit), shop), ...(choice.kind === 'pair' ? [fitNumber('pair_gap', shop)] : [])]
  let style: Style = { door: sources.door }
  if (choice.kind === 'fixed' || choice.kind === 'drawer') {
    const t = sources.door.piece?.size[2] ?? 0.75
    const slab = slabStyle(laid, ff, place, fit, shop, t, sources.door.boards.find((b) => b.kind !== 'glass')?.species)
    if (!slab) return []
    style = slab
  }
  if (choice.kind === 'drawer') {
    const drawer = drawerIn(laid, ff, place, { fit, style, numbers, slide: sources.slide })
    return drawer ? withNames(model, [...ops, ...drawer.ops, withFill(ff, place, drawer.fill)], ids) : []
  }
  const make: Make = { kind: choice.kind, fit, hinged: choice.kind === 'door' ? (choice.hinged ?? 'left') : 'left', hinge: sources.hinge, numbers }
  const made = placeFront(model, ff, place.words, fill.opening, make, style, ids)
  return withNames(model, [...ops, ...made.ops, withFill(ff, place, made.fill)], ids)
}

// The front in the section → `fit`: each of its blocks' boxes for the fit, its first block's fit
// number for the fit (How I build's value) in place of the old one, and the fill's fit, keeping
// everything else, the hinge and the side among them. [] for the fit it has, or a section that holds
// no door, pair or fixed front.
export function setFit(model: Model, ffId: string, sectionId: string, fit: Fit, shop: ShopDefaults, ids: IdMaker): Op[] {
  const at = openingAt(model, ffId, sectionId)
  if (!at || !isFront(at.fill) || at.fill.fit === fit) return []
  const { ff, place, fill } = at
  const [owner] = heldBlocks(fill)
  const was = fitName(fill.fit)
  const ops: Op[] = [fitNumber(fitName(fit), shop, owner)]
  for (const [id, part] of partsOf(fill)) {
    const block = blockById(model, id)
    if (block) ops.push({ op: 'set_block', block: { ...block, box: frontBox(ff.id, fill.opening, fit, part) } })
  }
  if (numbersOwnedBy(model, owner).some((n) => n.name === was)) ops.push({ op: 'remove_number', name: was, block: owner })
  ops.push(withFill(ff, place, { ...fill, fit }))
  return withNames(model, ops, ids)
}

// The door in the section hinged on `side`: the fill's side; withNames moves its hinges and the stiles'
// names follow. [] for the side it has, or a section that holds no door.
export function setHinged(model: Model, ffId: string, sectionId: string, side: Side): Op[] {
  const at = openingAt(model, ffId, sectionId)
  if (!at || at.fill.kind !== 'door' || at.fill.hinged === side) return []
  return withNames(model, [withFill(at.ff, at.place, { ...at.fill, hinged: side })])
}

// The front in the section (both doors, for a pair) swapped for `door`, a Doors shelf entry: the old
// taken out (clearFillOps), the new placed in the same boxes, keeping the fit, the side, the hinge and
// the fit numbers as they stand; its thickness the new door's. [] for a section that holds no door,
// pair or fixed front, or an entry that isn't one door (doorEntryRefusal says why: the screen and the
// connector say it).
export function setDoorStyle(model: Model, ffId: string, sectionId: string, door: Model, ids: IdMaker): Op[] {
  const at = openingAt(model, ffId, sectionId)
  if (!at || !isFront(at.fill) || doorEntryRefusal(door) !== null) return []
  const { ff, place, fill } = at
  const [owner] = heldBlocks(fill)
  const make = makeLike(fill, keptFitNumbers(model, owner))
  const made = placeFront(model, ff, place.words, fill.opening, make, { door }, ids)
  return withNames(model, [...clearFillOps(model, fill), ...made.ops, withFill(ff, place, made.fill)], ids)
}

// A front like `fill`: its kind, fit, side and hinge, with `numbers` for its first block.
const makeLike = (fill: Front, numbers: SetNumberOp[]): Make => ({
  kind: fill.kind,
  fit: fill.fit,
  hinged: fill.kind === 'door' ? fill.hinged : 'left',
  hinge: fill.kind === 'fixed' ? null : fill.hinge,
  numbers,
})

// ── Taking a front out ───────────────────────────────────────────────────────

// Everything `fill` holds, one batch (clearBlocksOps of the blocks it holds).
export const clearFillOps = (model: Model, fill: Fill): Op[] => clearBlocksOps(model, heldBlocks(fill))

// The blocks `blockIds` taken out, one batch: each and every block in it (a child block, a block a
// section of theirs holds), deepest first; the hardware on their boards or placed by them; their
// boards and openings, each before what it is set against; their numbers; then the blocks. A board's
// joints go with it, and the copies the rules made with their sources.
export function clearBlocksOps(model: Model, blockIds: readonly string[]): Op[] {
  const blocks: Block[] = []
  const seen = new Set<string>()
  const visit = (id: string): void => {
    const block = blockById(model, id)
    if (!block || seen.has(id)) return
    seen.add(id)
    for (const child of childBlocks(model, id)) visit(child.id)
    for (const s of blockSections(block)) if (s.fill) heldBlocks(s.fill).forEach(visit)
    blocks.push(block)
  }
  blockIds.forEach(visit)

  const ids = new Set(blocks.map((b) => b.id))
  const boards = new Set(blocks.flatMap(blockBoards))
  const openings = new Set(blocks.flatMap(blockOpenings))
  const parts = inOrder({
    boards: model.boards.filter((b) => !b.generated && boards.has(b.id)),
    openings: model.openings.filter((o) => openings.has(o.id)),
  }).reverse()
  return [
    ...(model.hardware ?? [])
      .filter((h) => boards.has(h.on) || ids.has(h.placed_by ?? ''))
      .map((h): Op => ({ op: 'remove_hardware', id: h.id })),
    ...parts.map((p): Op => ('board' in p ? { op: 'remove_board', id: p.board.id } : { op: 'remove_opening', id: p.opening.id })),
    ...blocks.flatMap((b) => numbersOwnedBy(model, b.id)).map((n): Op => ({ op: 'remove_number', name: n.name, block: n.block ?? null })),
    ...blocks.map((b): Op => ({ op: 'remove_block', id: b.id })),
  ]
}

// ── Hinges ───────────────────────────────────────────────────────────────────

type Offset = HardwarePlacement['u']
type Hinge = Pick<HardwarePlacement, 'type' | 'on' | 'face' | 'u' | 'v'>

// The hinges each hinged door should have, by its block: a door fill's door on its side, a pair's left
// door on the left and its right door on the right. A door hung on an entry with no hinge figures has
// none. A door whose box the rules can't work out (or that the piece lacks) is `unknown`: its hinges
// stay as they are.
function wantedHinges(model: Model, boxOf: BoxOf): { want: Map<string, Hinge[]>; unknown: Set<string> } {
  const want = new Map<string, Hinge[]>()
  const unknown = new Set<string>()
  const hang = (id: string, side: Side, type: HardwareType): void => {
    const door = blockById(model, id)
    const box = boxOf(id)
    const height = box ? box.max[1] - box.min[1] : NaN
    if (!door || !isDoorBlock(door) || !Number.isFinite(height) || height <= 0) {
      unknown.add(id)
      return
    }
    const spec = isHinge(type) ? (type.hinge ?? null) : null
    if (!spec) {
      want.set(id, [])
      return
    }
    const on = door.type === 'slab' ? door.parts.slab : side === 'left' ? door.parts.stile_l : door.parts.stile_r
    const u: Offset = { from: side === 'left' ? 'min' : 'max', dist: spec.cup_from_edge }
    const n = hingeCount(spec, height)
    const fe = spec.from_ends
    const along = (k: number): Offset =>
      k > 0 && k === n - 1 ? { from: 'max', dist: fe } : { from: 'min', dist: Math.round((fe + (k * (height - 2 * fe)) / Math.max(n - 1, 1)) * 1e9) / 1e9 }
    want.set(id, Array.from({ length: n }, (_, k) => ({ type, on, face: 'back', u, v: along(k) })))
  }
  for (const holder of model.blocks ?? []) {
    if (!isFaceFrame(holder)) continue
    for (const { fill } of blockSections(holder)) {
      if (fill?.kind === 'door') hang(fill.block, fill.hinged ?? 'left', fill.hinge)
      if (fill?.kind === 'pair') {
        hang(fill.blocks[0], 'left', fill.hinge)
        hang(fill.blocks[1], 'right', fill.hinge)
      }
    }
  }
  return { want, unknown }
}

// A value as JSON with its keys in order, to tell two parsed values apart whatever order their keys
// came in.
export const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x,
  )

// The hinge ops for `model` (evaluated; `boxOf` its blocks' boxes), and its hardware once they apply.
// Each hinged door's hinges (placed_by: its block) are kept in order by id: the first n placed where
// the first n should be (moved, update_hardware, where one is off), the rest added (ids from `ids`)
// or taken away. A hinge placed by a block an opening holds that isn't a hinged door any more (a fixed
// front, say), or by a block the piece no longer has, goes.
export function hingeWork(model: Model, boxOf: BoxOf, ids: IdMaker): { ops: Op[]; hardware: HardwarePlacement[] } {
  const { want, unknown } = wantedHinges(model, boxOf)
  let hardware = [...(model.hardware ?? [])]
  const ops: Op[] = []
  const remove = (h: HardwarePlacement): void => {
    ops.push({ op: 'remove_hardware', id: h.id })
    hardware = hardware.filter((x) => x.id !== h.id)
  }
  for (const [block, wanted] of want) {
    const had = hardware.filter((h) => (h.placed_by ?? null) === block && isHinge(h.type))
    wanted.forEach((w, k) => {
      const h = had[k]
      if (!h) {
        const placement: HardwarePlacement = { id: ids('hwp_'), ...w, placed_by: block }
        ops.push({ op: 'add_hardware', placement })
        hardware.push(placement)
        return
      }
      const patch = Object.fromEntries(Object.entries(w).filter(([key, v]) => canon(v) !== canon(h[key as keyof Hinge])))
      if (Object.keys(patch).length === 0) return
      ops.push({ op: 'update_hardware', id: h.id, patch })
      hardware = hardware.map((x) => (x.id === h.id ? { ...x, ...patch } : x))
    })
    had.slice(wanted.length).forEach(remove)
  }
  for (const h of model.hardware ?? []) {
    const by = h.placed_by ?? null
    if (by === null || !isHinge(h.type) || want.has(by) || unknown.has(by)) continue
    if (!blockById(model, by) || holderOf(model, by) !== null) remove(h)
  }
  return { ops, hardware }
}

// Each panel of a front an opening holds (a block with a parent), by id, with the narrower side of
// the size its strips are worked out from: the panel opening's for a frame door's panel, the box's
// for a slab's board.
function placedPanels(model: Model, boxOf: BoxOf): Map<string, number> {
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const out = new Map<string, number>()
  for (const block of model.blocks ?? []) {
    if (!block.parent || !isDoorBlock(block)) continue
    if (block.type === 'slab') {
      const box = boxOf(block.id)
      if (box) out.set(block.parts.slab, Math.min(box.max[0] - box.min[0], box.max[1] - box.min[1]))
      continue
    }
    for (const { section, bounds } of sectionPlaces(block)) {
      if (section.fill?.kind !== 'panel') continue
      const { x, y } = openingSize({ boards }, bounds)
      out.set(section.fill.board, Math.min(x[1] - x[0], y[1] - y[0]))
    }
  }
  return out
}

const SAME_SIZE = 1e-6 // in: a panel's size that moved less than this hasn't changed

// The strips each panel of a front an opening holds (a block with a parent) is glued from, as its size
// in the front's box calls for: glueUp of the panel opening's narrower side for a frame door's panel
// (makeFrameDoorOps; kits.ts panelBoard), of the box's for a slab's board (makeSlabDoorOps). So a
// placed door's cut list is a fresh door's of its size, whatever strips its source had, and stays so
// as the cabinet changes size. Given `was` (the model before the batch, and its boxes), only a panel
// that is new, whose size changed, or that the batch unlocked is set: a count Brian chose on the
// panel's card ("Glued from − N strips +") stays through every other edit, until the panel's size
// changes. A door on its own keeps the strips it has (build 1: his), and so does a locked panel (a
// locked board refuses every edit, so changing its strips would refuse the whole batch: names.ts
// renames leaves it the same way). A size the rules can't work out leaves the strips as they are.
// The update_board ops for the panels whose strips are off, and the model's boards once they apply.
export function glueWork(model: Model, boxOf: BoxOf, was?: { model: Model; boxOf: BoxOf }): { ops: Op[]; boards: Board[] } {
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const want = placedPanels(model, boxOf)
  const then = was ? placedPanels(was.model, was.boxOf) : null
  const before = was ? new Map(was.model.boards.map((b) => [b.id, b])) : null
  // Whether a panel is as it was: there before, not locked then, and the same size.
  const asItWas = (id: string, across: number): boolean => {
    const size = then?.get(id)
    return !!before?.get(id) && !before.get(id)!.locked && size !== undefined && Math.abs(size - across) < SAME_SIZE
  }
  const ops: Op[] = []
  for (const [id, across] of want) {
    const panel = boards.get(id)
    if (!panel || panel.locked || !Number.isFinite(across) || across <= 0 || asItWas(id, across)) continue
    const glue_up = glueUp(across) ?? null
    if (canon(glue_up) === canon(panel.glue_up ?? null)) continue
    ops.push({ op: 'update_board', id, patch: { glue_up } })
    boards.set(id, { ...panel, glue_up })
  }
  return { ops, boards: ops.length > 0 ? model.boards.map((b) => boards.get(b.id) ?? b) : model.boards }
}

// The ops that bring every hinged door's hinges into line with the door (hingeWork); [] when they are.
// withNames does this after every edit.
export const hingeOps = (model: Model, ids: IdMaker = randomIds): Op[] => hingeWork(model, boxesOf(model), ids).ops

// A quiet note for the opening card when the door's hinge doesn't suit its fit: an overlay door whose
// overlay isn't one the hinge gives, or an inset door on a hinge for overlay doors. Null otherwise: a
// section that holds no door or pair, a hinge entry with no hinge figures, or one that lists no
// overlays (nothing to check against).
export function hingeNote(model: Model, ffId: string, sectionId: string): string | null {
  const at = openingAt(model, ffId, sectionId)
  const fill = at?.fill
  if (fill?.kind !== 'door' && fill?.kind !== 'pair') return null
  const overlays = (isHinge(fill.hinge) ? fill.hinge.hinge?.overlays : undefined) ?? []
  if (overlays.length === 0) return null
  const is = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9
  if (fill.fit === 'inset') return overlays.some((o) => is(o, 0)) ? null : 'This hinge is for an overlay door; this door is inset.'
  const overlay = findNumber(model, heldBlocks(fill)[0], 'overlay')?.value
  if (overlay === undefined || !Number.isFinite(overlay) || overlays.some((o) => is(o, overlay))) return null
  const list = overlays.map(fmtInches)
  const gives = list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`
  return `This hinge gives a ${gives} overlay; the door laps ${fmtInches(overlay)}.`
}

// ── The fill hooks ───────────────────────────────────────────────────────────

// A door's, a pair's and a fixed front's hooks (kits.ts FillHooks; a drawer's are drawer.ts's):
//   - fillNew: a new section's front like `template`, its style copied (extractDoor of its first block,
//     then placed: its fit, side, hinge and fit numbers kept), named for its role (withNames adds where
//     it is); with no template of its kind, what the block's kit holds with nothing to copy;
//   - clear: clearFillOps;
//   - move: each of its blocks' box anchors to the old opening set against the new one.
function frontHooks(kind: Front['kind']): FillHooks {
  return {
    fillNew: (laid, template, bounds, opening, room) => {
      if (template?.kind !== kind || !isFront(template) || !onFrame(laid)) return hooksOf(laid.kit.emptyFill).fillNew(laid, null, bounds, opening, room)
      const [first] = heldBlocks(template)
      const style = extractDoor(laid.model, first, 'mdl_style', 'Style')
      const made = placeFront(laid.model, laid.block, [], opening, makeLike(template, keptFitNumbers(laid.model, first)), { door: style }, laid.ids)
      return { ops: [{ op: 'add_opening', opening: { ...rectOpening(opening, bounds), name: 'Opening' } }, ...made.ops], fill: made.fill }
    },
    clear: (laid, fill) => clearFillOps(laid.model, fill),
    move: (laid, fill, toOpening) =>
      heldBlocks(fill).flatMap((id): Op[] => {
        const block = blockById(laid.model, id)
        if (block?.box.kind !== 'axes') return []
        const swap = (a: Anchor): Anchor => (a.of === fill.opening ? { ...a, of: toOpening } : a)
        const box: BlockBox = { ...block.box, x: swapBoxAxis(block.box.x, swap), y: swapBoxAxis(block.box.y, swap), z: swapBoxAxis(block.box.z, swap) }
        return canon(box) === canon(block.box) ? [] : [{ op: 'set_block', block: { ...block, box } }]
      }),
  }
}

registerFill('door', frontHooks('door'))
registerFill('pair', frontHooks('pair'))
registerFill('fixed', frontHooks('fixed'))
