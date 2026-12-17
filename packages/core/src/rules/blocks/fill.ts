// What a door section holds (build 1, door layouts, Task 9; door design §5.5): a panel, or one pane
// of glass held one of three ways, chosen for each section (How I build has the default):
//   - rout_after, groove then rout: the parts are grooved as for a panel and the joints are as they
//     were; after glue-up the back lip of the groove is routed away inside the opening and the
//     corners squared by hand, leaving a rabbet (the opening's rabbet, way 'after');
//   - rabbet_first: the parts round the glass are rabbeted on the back before glue-up (way 'first'),
//     so the joints at its corners get long-and-short (stepped) shoulders (frame.ts shoulderOps);
//   - in_groove: the pane sits in the panel groove, with no rabbet and no stops.
// With the two rabbet ways four wooden stops hold the pane from the back. However it is held, the
// pane is sized with a small clearance and no movement allowance. setSectionFill switches a section
// between panel and glass, and between the ways: one batch, one undo step, the section keeping its
// id. Like the other edits it gives [] when nothing would change, never throws, and leaves refusing
// to validateOps.

import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import type { ShopDefaults } from '../../shop.js'
import { evalNumberRule, type NumberExpr, type NumberRule } from '../numberRules.js'
import type { AxisRule, NamedNumber, OpeningRabbet } from '../schema.js'
import {
  FLAT,
  UPRIGHT,
  boardInput,
  face,
  randomIds,
  rectOpening,
  replaceSection,
  startSize,
  type BoardInput,
  type IdMaker,
  type SectionBounds,
} from './frame.js'
import { withNames } from './names.js'
import type { Fill } from './schema.js'
import { onFrame, openBlock, type FrameLaid } from './kits.js'
import { GLASS_NUMBERS, clearOps, dropUnused, fillSection, keptNames, numberOwner, numberValue, openingSize, ownedNumbers, ownsNumber } from './split.js'
import { isFaceFrame } from './tree.js'

export type GlassHeld = Extract<Fill, { kind: 'glass' }>['held']
export type FillChoice = { kind: 'panel' } | { kind: 'glass'; held: GlassHeld }

// ── Numbers ──────────────────────────────────────────────────────────────────

type GlassNumber = (typeof GLASS_NUMBERS)[number]
const follow = (expr: NumberExpr): NumberRule => ({ expr, round: 'none' })

// Each glass number's words and where it starts: the shop's figure (How I build), or a rule it
// follows (the block's own). In the order they are made, each after those its rule reads.
const GLASS: Record<GlassNumber, { label: string; from: (shop: ShopDefaults) => number | NumberRule }> = {
  glass_t: { label: 'Glass thickness', from: (shop) => shop.doors.glass_t },
  glass_clear: { label: 'Glass clearance', from: (shop) => shop.doors.glass_clear },
  // From the back face to the groove's front wall: the groove is in the middle of the thickness.
  glass_rabbet_w: {
    label: 'Glass rabbet width',
    from: () => follow({ op: 'add', a: { op: 'div', a: { size: 2 }, b: 2 }, b: { op: 'div', a: { n: 'groove_w' }, b: 2 } }),
  },
  // How far the pane reaches past the opening all round: the groove's depth less the clearance.
  glass_seat: { label: 'Glass seat', from: () => follow({ op: 'sub', a: { n: 'groove_d' }, b: { n: 'glass_clear' } }) },
  // The stops fill the rabbet behind the pane.
  stop_t: { label: 'Glass stop thickness', from: () => follow({ op: 'sub', a: { n: 'glass_rabbet_w' }, b: { n: 'glass_t' } }) },
}

// The numbers each way reads: the pane's thickness and seat; with a rabbet, its width and the stops'.
const READS: Record<GlassHeld, readonly GlassNumber[]> = {
  rout_after: GLASS_NUMBERS,
  rabbet_first: GLASS_NUMBERS,
  in_groove: ['glass_t', 'glass_clear', 'glass_seat'],
}

// The glass numbers a way reads that the door lacks (in its own scope: split.ts ownsNumber), made
// door-wide (owned by the block that owns its numbers: numberOwner), and the value each number will
// have (NaN where the rules won't take it: validateOps refuses that batch).
function glassNumbers(door: FrameLaid, held: GlassHeld): { ops: Op[]; value: (name: GlassNumber) => number } {
  const blk = door.block.id
  const owner = numberOwner(door.model, blk)
  const numbers: NamedNumber[] = [...(door.model.piece?.numbers ?? [])]
  const scratch: Model = { ...door.model, piece: door.model.piece && { ...door.model.piece, numbers } }
  const ops: Op[] = []
  for (const name of READS[held]) {
    if (ownsNumber(scratch, blk, name)) continue
    const { label, from } = GLASS[name]
    const start = from(door.shop)
    const made = { op: 'set_number', name, label, group: 'Panels', block: owner } as const
    ops.push(typeof start === 'number' ? { ...made, value: start, source: 'how_i_build' } : { ...made, rule: start, source: 'block' })
    const value = typeof start === 'number' ? start : evalNumberRule(start, scratch, blk)
    numbers.push({ name, label, value: typeof value === 'number' ? value : NaN, rule: null, follows: true, block: owner, source: null })
  }
  return { ops, value: (name) => numberValue(scratch, blk, name) }
}

// ── Parts ────────────────────────────────────────────────────────────────────

// A number as a start value: the rules write the real one from the link.
const orZero = (v: number): number => (Number.isFinite(v) ? v : 0)

// The glass opening: the section's, named for the glass, with its rabbet (none in the groove).
function glassOpening(id: string, bounds: SectionBounds, held: GlassHeld) {
  const rabbet: OpeningRabbet | null =
    held === 'in_groove' ? null : { way: held === 'rout_after' ? 'after' : 'first', depth: 'groove_d', width: 'glass_rabbet_w' }
  return { ...rectOpening(id, bounds), name: 'Glass', rabbet }
}

// The pane: spanning the section's opening each way and on past it by the glass seat at both ends,
// as thick as the glass number. In a rabbet its front face is the rabbet's front wall (the glass
// rabbet width from the back face); in the groove it is in the middle of the door's thickness.
// Glass, in the door's species (the cut list lists it as glass), its long side along its length.
function glassBoard(door: FrameLaid, id: string, bounds: SectionBounds, held: GlassHeld, value: (name: GlassNumber) => number): BoardInput {
  const { x, y } = openingSize(door, bounds)
  const [across, up] = [x[1] - x[0], y[1] - y[0]]
  const seat = orZero(value('glass_seat'))
  const blk = door.block.id
  const seated = (lo: string, hi: string): AxisRule => ({ rule: 'span', from: face(lo, 'max'), to: face(hi, 'min'), extend: [seat, seat] })
  const z: AxisRule =
    held === 'in_groove'
      ? { rule: 'at', mine: 'mid', to: face(blk, 'mid'), offset: 0 }
      : { rule: 'at', mine: 'max', to: face(blk, 'min'), offset: orZero(value('glass_rabbet_w')) }
  const seatLinks = (axis: 'x' | 'y') => ({ [`place.${axis}.extend.0`]: 'glass_seat', [`place.${axis}.extend.1`]: 'glass_seat' })
  return boardInput({
    id,
    name: 'Glass',
    kind: 'glass',
    species: door.boards.get(door.block.parts.stile_l)!.species,
    dims: { l: startSize(Math.max(across, up) + 2 * seat), w: startSize(Math.min(across, up) + 2 * seat), t: startSize(value('glass_t')) },
    transform: { pos: [0, 0, 0], rot: up >= across ? UPRIGHT : FLAT },
    place: { kind: 'axes', x: seated(bounds.left, bounds.right), y: seated(bounds.bottom, bounds.top), z },
    links: {
      'dims.t': 'glass_t',
      ...seatLinks('x'),
      ...seatLinks('y'),
      ...(held === 'in_groove' ? {} : { 'place.z.offset': 'glass_rabbet_w' }),
    },
  })
}

// The four stops behind the pane, top, bottom, left and right, in the door's species: each as wide
// as the rabbet is deep (the groove depth), as thick as the rabbet less the glass, from the back
// face. Each lies against the opening's edge and runs out into the rabbet of the part on that side.
// The top and bottom run on into the rabbet at both ends; the sides fit between them. Their corners
// are mitred in the shop and drawn square.
function stopBoards(door: FrameLaid, ids: string[], b: SectionBounds, value: (name: GlassNumber) => number): BoardInput[] {
  const { x, y } = openingSize(door, b)
  const [across, up] = [x[1] - x[0], y[1] - y[0]]
  const depth = orZero(numberValue(door.model, door.block.id, 'groove_d'))
  const species = door.boards.get(door.block.parts.stile_l)!.species
  const back: AxisRule = { rule: 'at', mine: 'min', to: face(door.block.id, 'min'), offset: 0 }
  const against = (mine: 'min' | 'max', of: string): AxisRule => ({ rule: 'at', mine, to: face(of, mine), offset: 0 })
  const between = (lo: string, hi: string, extend: number): AxisRule => ({ rule: 'span', from: face(lo, 'max'), to: face(hi, 'min'), extend: [extend, extend] })
  const stop = (id: string, flat: boolean, px: AxisRule, py: AxisRule, length: number): BoardInput =>
    boardInput({
      id,
      name: 'Glass stop',
      species,
      dims: { l: startSize(length), w: startSize(depth), t: startSize(value('stop_t')) },
      transform: { pos: [0, 0, 0], rot: flat ? FLAT : UPRIGHT },
      place: { kind: 'axes', x: px, y: py, z: back },
      links: {
        'dims.w': 'groove_d',
        'dims.t': 'stop_t',
        ...(flat ? { 'place.x.extend.0': 'groove_d', 'place.x.extend.1': 'groove_d' } : {}),
      },
    })
  const [top, bottom, left, right] = ids
  return [
    stop(top, true, between(b.left, b.right, depth), against('min', b.top), across + 2 * depth),
    stop(bottom, true, between(b.left, b.right, depth), against('max', b.bottom), across + 2 * depth),
    stop(left, false, against('max', b.left), between(b.bottom, b.top, 0), up),
    stop(right, false, against('min', b.right), between(b.bottom, b.top, 0), up),
  ]
}

// ── The edit ─────────────────────────────────────────────────────────────────

// A filled section → filled with `fill`, one batch:
//   1. the old fill out: its panel, or its glass and stops, then its opening;
//   2. a panel: a new opening and a panel, as a new split makes them (split.ts fillSection);
//      glass: the glass numbers the way reads that the door lacks, the opening with its rabbet, the
//      pane, and with a rabbet the four stops;
//   3. the block, the section keeping its id; the glass numbers no fill reads any more go;
//   4. the names, number labels and stepped shoulders that follow (withNames): the joints at the
//      corners of rabbet-first glass step, those that no longer are stop.
// [] for a section that is split (a split's sections hold the fills), or that holds `fill` already,
// or a block that isn't a door's frame (a face frame's openings hold doors and drawers: Task 11).
export function setSectionFill(
  model: Model,
  blockId: string,
  sectionId: string,
  fill: FillChoice,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  const laid = openBlock(model, blockId, shop, ids)
  const door = laid && onFrame(laid) && !isFaceFrame(laid.block) ? laid : null
  const place = door?.places.find((p) => p.section.id === sectionId)
  const old = place?.section.fill
  if (!door || !place || !old || place.section.split) return []
  if (old.kind === fill.kind && (fill.kind === 'panel' || (old.kind === 'glass' && old.held === fill.held))) return []

  const { bounds } = place
  const ops: Op[] = clearOps(door, place.section)
  const removedAt = ops.length
  let next: Fill
  if (fill.kind === 'panel') {
    const { x, y } = openingSize(door, bounds)
    const made = fillSection(door, place.section, [], [[x[1] - x[0], y[1] - y[0]]], 0, bounds, sectionId)
    ops.push(...made.ops)
    next = made.section.fill!
  } else {
    const numbers = glassNumbers(door, fill.held)
    const opening = ids('opn_')
    const glass = ids('brd_')
    const stops = fill.held === 'in_groove' ? [] : [ids('brd_'), ids('brd_'), ids('brd_'), ids('brd_')]
    ops.push(
      ...numbers.ops,
      { op: 'add_opening', opening: glassOpening(opening, bounds, fill.held) },
      { op: 'add_board', board: glassBoard(door, glass, bounds, fill.held, numbers.value) },
      ...(stops.length > 0 ? stopBoards(door, stops, bounds, numbers.value) : []).map((board): Op => ({ op: 'add_board', board })),
    )
    next = { kind: 'glass', board: glass, opening, held: fill.held, stops }
  }
  ops.push({ op: 'set_block', block: replaceSection(keptNames(door.block, ops), sectionId, { id: sectionId, split: null, fill: next }) })
  return withNames(model, dropUnused(model, blockId, ops, ownedNumbers(place.section), removedAt), ids)
}
