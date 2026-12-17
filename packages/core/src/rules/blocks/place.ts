// Placing a door into a piece, and taking one out (build 2a, Task 5; cabinets design §5.1 and §5.10).
// A cabinet's door comes from a Doors shelf entry, a door on its own, copied into a box in the
// cabinet; "Save this door as a new style" takes one back out as a door of its own. It is the same
// door either way: its parts are placed against its own block's box, which on its own is the piece's.
//   placeDoorOps — the door's block and everything it names, copied with fresh ids onto a new block
//                  in the box it is given: its anchors to the piece and to its old block rebased onto
//                  the new one, its numbers the new block's own;
//   extractDoor  — a block and everything it names as a door on its own: its box the piece's, and
//                  the piece the size its box was.
// What a door holds is its block and what the record names: its boards, the openings its fills
// name, the joints between its boards and the hardware Brian placed on them (not what a fill placed),
// never the copies the rules make.
// A part placed against anything else can't come with it: both throw, naming it (a door the edits
// made never has one).

import { makeEmptyModel, type Model } from '../../model.js'
import type { Board } from '../../board.js'
import type { Joint } from '../../joint.js'
import type { Op } from '../../ops.js'
import { evaluateRules } from '../evaluate.js'
import type { SetNumberOp } from '../ops.js'
import type { Anchor, AxisRule, HardwarePlacement, NamedNumber, Opening, Placement } from '../schema.js'
import { findNumber, numbersOwnedBy } from '../scope.js'
import type { BlockAt, BoardInput, IdMaker, JointInput } from './frame.js'
import type { Block, Fill, FrameBlock, Section, SlabBlock } from './schema.js'
import { blockBoards, blockById, blockOpenings, blockSections, isDoorBlock, topBlocks } from './tree.js'

// Where a door goes: its box, the block it sits in and the block whose numbers it reads (BlockAt);
// the block's name; the wood every board but glass takes (D3: the cabinet's), left out the door's
// own; and the numbers its place gives it (door_t, overlay, …), their block filled in.
export type PlaceInto = BlockAt & {
  name: string
  wood?: string
  numbers?: SetNumberOp[]
}

// The numbers a door's place in a cabinet gives it, which a door on its own has no use for.
const FIT_NUMBERS = new Set(['door_t', 'overlay', 'inset_gap', 'pair_gap'])

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

type DoorBlock = FrameBlock | SlabBlock
type Door = { block: DoorBlock; boards: Board[]; openings: Opening[]; joints: Joint[]; hardware: HardwarePlacement[] }

// ── What a door holds ────────────────────────────────────────────────────────

const ruleReads = (r: AxisRule): string[] => (r.rule === 'at' ? [r.to.of] : [r.from.of, r.to.of])

// The boards, blocks and openings (and the piece) a placement or an opening is set against.
function placeReads(p: Placement | null): string[] {
  if (!p) return []
  switch (p.kind) {
    case 'axes':
      return [...ruleReads(p.x), ...ruleReads(p.y), ...ruleReads(p.z)]
    case 'mirror':
      return p.about ? [p.of, p.about] : [p.of]
    case 'fills':
      return [p.opening, ...(p.across ? ruleReads(p.across) : [])]
  }
}
const openingReads = (o: Opening): string[] => (o.kind === 'rect' ? [...o.lo, ...o.hi].map((a) => a.of) : [o.of])

// The door block `block` holds in `model`, as copies. Throws when one of its parts or openings is set
// against something that isn't the door's (the piece and its own block are). Its hardware is what is
// on its boards that Brian placed: a hinge a fill placed (`placed_by`) belongs to the fill, which makes
// it again as the door changes, so it is neither copied with the door nor taken out with it.
function doorOf(model: Model, block: DoorBlock): Door {
  const boards = new Set(blockBoards(block))
  const openings = new Set(blockOpenings(block))
  const door: Door = clone({
    block,
    boards: model.boards.filter((b) => !b.generated && boards.has(b.id)),
    openings: model.openings.filter((o) => openings.has(o.id)),
    joints: model.joints.filter((j) => !j.generated && boards.has(j.a) && boards.has(j.b)),
    hardware: (model.hardware ?? []).filter((h) => boards.has(h.on) && !h.placed_by),
  })
  const own = new Set(['piece', block.id, ...door.boards.map((b) => b.id), ...door.openings.map((o) => o.id)])
  const words = (id: string): string =>
    model.boards.find((b) => b.id === id)?.name ?? model.openings.find((o) => o.id === id)?.name ?? blockById(model, id)?.name ?? id
  const reads = [
    ...door.boards.map((b) => ({ who: `${b.name} is placed against`, ids: placeReads(b.place) })),
    ...door.openings.map((o) => ({ who: `opening “${o.name}” is bounded by`, ids: openingReads(o) })),
  ]
  for (const { who, ids } of reads) {
    const out = ids.find((id) => !own.has(id))
    if (out !== undefined) throw new Error(`The door's ${who} ${words(out)}, which isn't part of the door.`)
  }
  return door
}

// Every id a model holds: its boards and their grooves, joints, openings, hardware, blocks and
// their sections.
const everyId = (m: Model): string[] => [
  ...m.boards.flatMap((b) => [b.id, ...b.edge_grooves.map((g) => g.id)]),
  ...m.joints.map((j) => j.id),
  ...m.openings.map((o) => o.id),
  ...(m.hardware ?? []).map((h) => h.id),
  ...(m.blocks ?? []).flatMap((b) => [b.id, ...blockSections(b).map((s) => s.id)]),
]

// The ids `ids` makes, less any the model has already, so every id a placement makes is fresh.
function freshIds(model: Model, ids: IdMaker): IdMaker {
  const taken = new Set(everyId(model))
  return (prefix) => {
    for (let tries = 0; tries < 1000; tries++) {
      const id = ids(prefix)
      if (!taken.has(id)) {
        taken.add(id)
        return id
      }
    }
    throw new Error(`placeDoorOps: the ids it was given keep being ones the piece has (${prefix}…).`)
  }
}

// The door's boards and openings, each after those it is set against, in the door's own order
// otherwise: validateOps finds what an op names only once an earlier op has made it. A cycle (the
// rules refuse it, in words) keeps the door's order. Taken out, they go in the reverse order
// (openingFill.ts clearFillOps).
export type Part = { board: Board } | { opening: Opening }
export function inOrder(door: Pick<Door, 'boards' | 'openings'>): Part[] {
  const items = new Map<string, { item: Part; reads: string[] }>([
    ...door.boards.map((board) => [board.id, { item: { board }, reads: placeReads(board.place) }] as const),
    ...door.openings.map((opening) => [opening.id, { item: { opening }, reads: openingReads(opening) }] as const),
  ])
  const out: Part[] = []
  const seen = new Set<string>()
  const visit = (id: string): void => {
    const at = items.get(id)
    if (!at || seen.has(id)) return
    seen.add(id)
    at.reads.forEach(visit)
    out.push(at.item)
  }
  for (const id of items.keys()) visit(id)
  return out
}

// The numbers a door reads, each once: its block's own, then the piece's own (numbers made with no
// block, which a door on its own reads too) where its block has none of that name.
const doorNumbers = (door: Model, blockId: string): NamedNumber[] =>
  (door.piece?.numbers ?? []).filter((n) => findNumber(door, blockId, n.name) === n)

// A number as set_number makes it again, owned by `block`.
const numberOp = (n: NamedNumber, block: string): SetNumberOp => ({
  op: 'set_number',
  name: n.name,
  value: n.value,
  rule: clone(n.rule ?? null),
  follows: n.follows ?? true,
  label: n.label,
  ...(n.group !== undefined ? { group: n.group } : {}),
  block,
  source: n.source ?? null,
})

// ── placeDoorOps ─────────────────────────────────────────────────────────────

// The one door a library entry holds, the frame or slab block of a model holding one block; or why
// it can't be placed, in shop words: a cabinet, more than one block, or a part set against something
// that isn't the door's (doorOf). The screen and the connector say it before placing one; an edit
// that places one (openingFill.ts) changes nothing for an entry that isn't one door.
const CABINET_ENTRY = 'That library entry is a cabinet, not a door: pick a door from the Doors shelf.'
function entryDoor(door: Model): { src: DoorBlock; own: Door } | { refusal: string } {
  const all = door.blocks ?? []
  const src = all.length === 1 ? topBlocks(door)[0] : undefined
  if (all.some((b) => b.type === 'case')) return { refusal: CABINET_ENTRY }
  if (!src || (src.type !== 'frame' && src.type !== 'slab')) {
    return { refusal: `That library entry isn't a door: it holds ${all.length} block${all.length === 1 ? '' : 's'}.` }
  }
  try {
    return { src, own: doorOf(door, src) }
  } catch (e) {
    return { refusal: (e as Error).message }
  }
}

// Why `door` can't be placed as a door (entryDoor), or null when it can.
export function doorEntryRefusal(door: Model): string | null {
  const entry = entryDoor(door)
  return 'refusal' in entry ? entry.refusal : null
}

// A stand-alone door (`door`: a model holding one block, a frame or a slab) → the ops that copy it
// into `model`, one batch: the block record first, with the box, parent, partner and name `into`
// gives (validateOps finds a block an anchor names only once it is made); its numbers; its boards
// and openings, each after those it is set against; its joints; and its hardware. Every id is fresh
// (one `model` has is passed over), and every reference in the copies is to the copies: the
// record's parts, sections, fills and renamed boards, the placements, openings and joints. Anchors
// to the piece or to the door's own block are to the new block, and a mirror reflects about its
// middle. Every board but glass takes `into.wood`, when given.
//
// The door's numbers (its block's, and the piece's own it reads) are the new block's, as they were;
// the piece's thickness becomes door_t, "Door thickness", unless `into.numbers` gives one; then
// `into.numbers`, owned by the new block. A block that `shares` its partner's numbers (a pair's
// second door) has none of its own: only `into.numbers`, when given. Throws when `door` isn't one
// door, or a part of it is set against something that isn't the door's.
export function placeDoorOps(model: Model, door: Model, into: PlaceInto, ids: IdMaker): { ops: Op[]; block: string } {
  const entry = entryDoor(door)
  if ('refusal' in entry) throw new Error(entry.refusal)
  const { src, own } = entry

  const fresh = freshIds(model, ids)
  const blk = fresh('blk_')
  const to = new Map<string, string>([
    ['piece', blk],
    [src.id, blk],
  ])
  for (const s of blockSections(src)) to.set(s.id, fresh('sec_'))
  for (const b of own.boards) to.set(b.id, fresh('brd_'))
  for (const o of own.openings) to.set(o.id, fresh('opn_'))
  for (const j of own.joints) to.set(j.id, fresh('jnt_'))
  for (const h of own.hardware) to.set(h.id, fresh('hwp_'))
  const re = (id: string): string => to.get(id) ?? id // every id the door reads is its own (doorOf)

  const anchor = (a: Anchor): Anchor => ({ of: re(a.of), at: a.at })
  const rule = (r: AxisRule): AxisRule => (r.rule === 'at' ? { ...r, to: anchor(r.to) } : { ...r, from: anchor(r.from), to: anchor(r.to) })
  const place = (p: Placement): Placement => {
    switch (p.kind) {
      case 'axes':
        return { kind: 'axes', x: rule(p.x), y: rule(p.y), z: rule(p.z) }
      case 'mirror':
        return { ...p, of: re(p.of), about: blk }
      case 'fills':
        return p.across ? { ...p, opening: re(p.opening), across: rule(p.across) } : { ...p, opening: re(p.opening) }
    }
  }
  const fill = (f: Fill): Fill => {
    switch (f.kind) {
      case 'panel':
        return { ...f, board: re(f.board), opening: re(f.opening) }
      case 'glass':
        return { ...f, board: re(f.board), opening: re(f.opening), stops: f.stops.map(re) }
      default:
        // A door's sections hold panels and glass only (blockRefusals refuses any other fill in one).
        throw new Error(`placeDoorOps: a door's section holds a panel or glass, not ${f.kind}.`)
    }
  }
  const section = (s: Section): Section => ({
    id: re(s.id),
    split: s.split && { ...s.split, dividers: s.split.dividers.map(re), sections: s.split.sections.map(section) },
    fill: s.fill && fill(s.fill),
  })

  const base = {
    id: blk,
    name: into.name,
    box: clone(into.box),
    parent: into.parent,
    shares: into.shares ?? null,
    renamed: src.renamed.filter((id) => to.has(id)).map(re),
  }
  const block: Block =
    src.type === 'frame'
      ? {
          ...base,
          type: 'frame',
          use: 'door',
          parts: { stile_l: re(src.parts.stile_l), stile_r: re(src.parts.stile_r), rail_top: re(src.parts.rail_top), rail_bottom: re(src.parts.rail_bottom) },
          root: section(src.root),
        }
      : { ...base, type: 'slab', parts: { slab: re(src.parts.slab) } }

  const given = into.numbers ?? []
  const numbers = new Map<string, SetNumberOp>()
  if (!into.shares) {
    for (const n of doorNumbers(door, src.id)) numbers.set(n.name, numberOp(n, blk))
    if (door.piece && !given.some((n) => n.name === 'door_t')) {
      const t = door.piece.size[2]
      numbers.set('door_t', { op: 'set_number', name: 'door_t', value: t, label: 'Door thickness', group: 'Size', block: blk, source: 'piece' })
    }
  }
  for (const n of given) numbers.set(n.name, { ...n, block: blk })

  // The grooves' ids are made as each board is copied. A mirror has none of its own: the rules give
  // it its source's, ids and all.
  const board = (b: Board): BoardInput => ({
    ...b,
    id: re(b.id),
    species: into.wood !== undefined && b.kind !== 'glass' ? into.wood : b.species,
    edge_grooves: b.place?.kind === 'mirror' ? [] : b.edge_grooves.map((g) => ({ ...g, id: fresh('egv_') })),
    place: b.place && place(b.place),
    generated: null,
  })
  const opening = (o: Opening): Opening =>
    o.kind === 'rect'
      ? { ...o, id: re(o.id), lo: [anchor(o.lo[0]), anchor(o.lo[1])], hi: [anchor(o.hi[0]), anchor(o.hi[1])] }
      : { ...o, id: re(o.id), of: re(o.of) }
  const joint = (j: Joint): JointInput => ({ ...j, id: re(j.id), a: re(j.a), b: re(j.b), generated: null })

  const ops: Op[] = [
    { op: 'set_block', block },
    ...numbers.values(),
    ...inOrder(own).map((x): Op => ('board' in x ? { op: 'add_board', board: board(x.board) } : { op: 'add_opening', opening: opening(x.opening) })),
    ...own.joints.map((j): Op => ({ op: 'add_joint', joint: joint(j) })),
    ...own.hardware.map((h): Op => ({ op: 'add_hardware', placement: { ...h, id: re(h.id), on: re(h.on) } })),
  ]
  return { ops, block: blk }
}

// ── extractDoor ──────────────────────────────────────────────────────────────

// Door `blockId` of `model` (evaluated) as a door on its own, model `id` named `name`, evaluated:
// the block (named `name`) and everything it names, with the hardware on its boards; its box the
// piece's, in no other block and sharing no numbers; the piece the size its box was, from nowhere.
// Its anchors to its own block stay: the block's box is the piece's, so they read the same. Its
// numbers are its block's own, and a pair's second door its partner's, less the numbers its place
// gave it (door_t, overlay, inset_gap, pair_gap). Throws when the model has no such door, its box
// can't be worked out, or a part of it is set against something that isn't the door's.
export function extractDoor(model: Model, blockId: string, id: string, name: string): Model {
  const { model: m, boxes } = evaluateRules(model)
  const block = blockById(m, blockId)
  if (!block || !isDoorBlock(block)) throw new Error(`extractDoor: the piece has no door ${blockId}.`)
  const box = boxes[blockId]
  if (!box) throw new Error(`${block.name}'s size can't be worked out, so it can't be taken out as a door: fix what the piece refuses first.`)
  const door = doorOf(m, block)

  const owned = numbersOwnedBy(m, blockId)
  const partner = block.shares ? numbersOwnedBy(m, block.shares).filter((n) => !owned.some((o) => o.name === n.name)) : []
  const numbers = [...owned, ...partner].filter((n) => !FIT_NUMBERS.has(n.name)).map((n) => ({ ...clone(n), block: blockId }))
  const size: [number, number, number] = [0, 1, 2].map((i) => box.max[i] - box.min[i]) as [number, number, number]

  return evaluateRules({
    ...makeEmptyModel(id, name),
    piece: { size, numbers, from: null },
    boards: door.boards,
    joints: door.joints,
    openings: door.openings,
    hardware: door.hardware,
    blocks: [{ ...door.block, name, box: { kind: 'piece' }, parent: null, shares: null }],
  }).model
}
