// The cut list by block (build 2a, Task 13; cabinets design §5.8, plan D4): the rows of cutlist.ts
// grouped by the block each board belongs to, the hardware the piece takes, and the notes a block
// carries. The engine owns every number and word in it: the screen only formats them.
//
// The groups, in this order:
//   - for each top-level block, in the model's order: its own group, then the groups of what sits in
//     it. A case is two: "Case" (its sides, back, bottom, stretchers or top, nailer, shelves and
//     slide supports) and "Base" (its base parts). What sits in a face frame's openings follows the
//     face frame, in the order of its sections (tree.ts sectionPlaces): a door, a pair's two doors, a
//     fixed front, and a drawer as one group of its front, its box, its slide spacers and runners.
//     A stand-alone door is one group;
//   - "Other parts": the boards no block names;
//   - "Glass": every pane of glass. It is bought cut to size and counts no wood, so it is in no block's
//     group but the cut list's own.
// A group is named by its block's words (tree.ts blockWords: "Door, lower"), or the block's own name.
// Blocks that come out the same (the two doors of a pair, two drawers side by side) are one group:
// `count` of them, named for what they are ("Door", "Drawer"), its rows one block's in size and count,
// each holding that row's boards from every one of them (the first block's first).
//
// A model reaches the screen and the server as it was stored, so every field build 2a added is read as
// the default that means "as before": a missing `parent` is the piece's, a missing `placed_by` is
// none, a hardware type with no `what` is what its kind says (whatOf), and one with no `key` has its
// kind and name.

import type { Board } from '../board.js'
import type { Model } from '../model.js'
import type { HardwareType } from '../rules/schema.js'
import type { Block, CaseBlock } from '../rules/blocks/schema.js'
import { whatOf } from '../rules/schema.js'
import { holeNotes, isHinge } from '../rules/hardware.js'
import { findNumber } from '../rules/scope.js'
import {
  blockBoards,
  blockSections,
  blockWords,
  childBlocks,
  heldName,
  isFaceFrame,
  sectionPlaces,
  topBlocks,
} from '../rules/blocks/tree.js'
import type { CutlistRow } from './cutlist.js'
import { fmtInches } from './format.js'

// One kind of block's rows, as one block of it makes them: `count` of them in the piece.
export interface CutlistGroup {
  key: string // the first block's id (a case's base: its id and "~base"); "other" and "glass" for those two
  name: string
  count: number
  blocks: string[] // every block id the group covers
  rows: CutlistRow[] // for one block; a row's boardIds are every block's (the first's first)
  notes: string[]
}

// A hardware item the piece takes: how many, and what they cost (null when nobody gave the entry a cost).
export interface CutlistHardwareRow {
  key: string
  name: string
  what: string
  count: number
  unitCost: number | null
  cost: number | null
  supplier: string | null
  notes: string[]
}

// The rows a set of boards makes (cutlist.ts), the panes of glass among them apart.
export type RowsOf = (boards: Board[]) => { rows: CutlistRow[]; panes: CutlistRow[] }

const round2 = (n: number): number => Math.round(n * 100) / 100
const round4 = (n: number): number => Math.round(n * 10000) / 10000

// ── Notes ────────────────────────────────────────────────────────────────────

const FACE_FRAME_NOTE = 'Fix to the case with glue and pocket screws from inside the case.'
const FIXED_FRONT_NOTE = 'Held by clips: no box behind it.'
// The shelf-pin holes: 1/4″ across, 1 1/2″ in from the front and the back.
const SHELF_PIN_HOLE = 0.25
const SHELF_PIN_FROM_EDGE = 1.5

// "a", "a and b", "a, b and c".
const listOf = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)

// What the case needs said: shelf-pin holes for its adjustable shelves, the toe-kick notch in sides that
// have no base, and where an inset back is nailed.
function caseNotes(model: Model, c: CaseBlock): string[] {
  const notes: string[] = []
  const shelves = blockSections(c).reduce((n, s) => n + (s.fill?.kind === 'shelves' ? s.fill.boards.length : 0), 0)
  if (shelves > 0) {
    notes.push(
      `Shelf-pin holes: ${fmtInches(SHELF_PIN_HOLE)}, two rows on each side, ${fmtInches(SHELF_PIN_FROM_EDGE)} from the front and the back, ` +
        `for ${shelves} adjustable ${shelves === 1 ? 'shelf' : 'shelves'}.`,
    )
  }
  if (c.choices.base === 'notched') {
    const height = findNumber(model, c.id, 'base_h')
    const setback = findNumber(model, c.id, 'base_setback')
    if (height && setback) {
      notes.push(`Notched sides: cut a ${fmtInches(height.value)} × ${fmtInches(setback.value)} toe-kick notch at the front of each side (not drawn).`)
    }
  }
  if (c.choices.back === 'inset' && c.parts.back) {
    // The back runs the sides' full height; the parts that stop at its front face are nailed to it.
    const top = c.parts.top ? ['the top'] : c.parts.stretchers ? ['the stretchers'] : []
    notes.push(`Back: nail it to ${listOf(['the bottom', ...top, ...(c.parts.nailer ? ['the nailer'] : [])])}.`)
  }
  return notes
}

// What the hinges a door's fill placed bore, for the hinges it has: each type's hole notes (a hinge with
// no holes, a butt hinge, says nothing).
function hingeNotes(model: Model, blockId: string): string[] {
  const types = new Map<string, { type: HardwareType; count: number }>()
  for (const p of model.hardware ?? []) {
    if ((p.placed_by ?? null) !== blockId || !isHinge(p.type)) continue
    const key = typeKey(p.type)
    const seen = types.get(key)
    if (seen) seen.count += 1
    else types.set(key, { type: p.type, count: 1 })
  }
  return [...types.values()].flatMap(({ type, count }) => holeNotes(type, count, fmtInches))
}

// ── Hardware ─────────────────────────────────────────────────────────────────

// An entry is known by its starter key, which a rename keeps; one Brian made has none, so its kind and name.
const typeKey = (t: HardwareType): string => t.key ?? `${t.kind}~${t.name}`

// Every placement, and a slide for each drawer that rides on one (a wooden runner is cut from stock, so
// it is no hardware): each kind once, with how many. An entry edited since some of its copies were made
// has more than one cost or name, so those are rows of their own, each with a key of its own.
export function cutlistHardware(model: Model): { rows: CutlistHardwareRow[]; cost: number } {
  const found: { type: HardwareType; count: number }[] = []
  const byIdentity = new Map<string, { type: HardwareType; count: number }>()
  const add = (type: HardwareType): void => {
    const identity = JSON.stringify([typeKey(type), type.name, type.unit_cost ?? null, type.supplier ?? null])
    const seen = byIdentity.get(identity)
    if (seen) {
      seen.count += 1
      return
    }
    const entry = { type, count: 1 }
    byIdentity.set(identity, entry)
    found.push(entry)
  }
  for (const p of model.hardware ?? []) add(p.type)
  for (const block of model.blocks ?? []) {
    for (const s of blockSections(block)) if (s.fill?.kind === 'drawer' && whatOf(s.fill.slide) === 'slide') add(s.fill.slide)
  }

  const taken = new Map<string, number>()
  const rows = found.map(({ type, count }): CutlistHardwareRow => {
    const base = typeKey(type)
    const n = (taken.get(base) ?? 0) + 1
    taken.set(base, n)
    const unitCost = type.unit_cost ?? null
    return {
      key: n === 1 ? base : `${base}~${n}`,
      name: type.name,
      what: whatOf(type) ?? type.kind,
      count,
      unitCost,
      cost: unitCost === null ? null : round2(unitCost * count),
      supplier: type.supplier ?? null,
      notes: holeNotes(type, count, fmtInches),
    }
  })
  return { rows, cost: round2(rows.reduce((sum, r) => sum + (r.cost ?? 0), 0)) }
}

// ── Groups ───────────────────────────────────────────────────────────────────

// What becomes a group: a block (a case's base, and a drawer's front and box, together), the boards
// its blocks name, and what to say of it. `role` is the word a group of several like it is named for;
// only what sits in an opening has one, and only such units can be merged.
type Unit = { key: string; name: string; role: string | null; blocks: string[]; ids: string[]; notes: string[] }

// The units of the model, in the order of the groups.
function unitsOf(model: Model): Unit[] {
  const units: Unit[] = []
  const done = new Set<string>()
  const blocks = new Map((model.blocks ?? []).map((b) => [b.id, b]))
  const boardsOf = (ids: string[]): string[] => ids.flatMap((id) => (blocks.has(id) ? blockBoards(blocks.get(id)!) : []))

  const visit = (block: Block): void => {
    if (done.has(block.id)) return
    done.add(block.id)
    if (block.type === 'case') {
      const base = block.parts.base
      units.push({
        key: block.id,
        name: blockWords(model, block.id),
        role: null,
        blocks: [block.id],
        ids: blockBoards(block).filter((id) => !base.includes(id)),
        notes: caseNotes(model, block),
      })
      units.push({ key: `${block.id}~base`, name: 'Base', role: null, blocks: [block.id], ids: [...base], notes: [] })
    } else {
      const notes = isFaceFrame(block) ? [FACE_FRAME_NOTE] : []
      units.push({ key: block.id, name: blockWords(model, block.id), role: null, blocks: [block.id], ids: blockBoards(block), notes })
    }

    // What sits in its openings, in the order of its sections.
    if (block.type === 'frame' || block.type === 'case') {
      const held = (id: string, role: string, notes: string[]): void => {
        done.add(id)
        units.push({ key: id, name: blockWords(model, id), role, blocks: [id], ids: boardsOf([id]), notes })
      }
      for (const place of sectionPlaces(block)) {
        const fill = place.section.fill
        if (!fill) continue
        switch (fill.kind) {
          case 'door':
            held(fill.block, 'Door', hingeNotes(model, fill.block))
            break
          case 'pair':
            for (const id of fill.blocks) held(id, 'Door', hingeNotes(model, id))
            break
          case 'fixed':
            held(fill.block, 'Fixed front', [FIXED_FRONT_NOTE])
            break
          case 'drawer':
            done.add(fill.front)
            done.add(fill.box)
            units.push({
              key: fill.front,
              name: heldName('Drawer', place.words),
              role: 'Drawer',
              blocks: [fill.front, fill.box],
              ids: boardsOf([fill.front, fill.box]),
              notes: [],
            })
            break
          case 'panel':
          case 'glass':
          case 'open':
          case 'shelves':
            break
        }
      }
    }
    // Anything else that sits in it, in the model's order.
    for (const child of childBlocks(model, block.id)) visit(child)
  }

  for (const block of topBlocks(model)) visit(block)
  for (const block of model.blocks ?? []) visit(block) // a block whose parent the model lacks
  return units
}

// A row as two blocks' rows are compared by: its size, species, kind, count and notes. A row holds
// boards of one size and notes, so it names none: the two doors of a pair, one the other's mirror,
// have a hinge stile and a lock stile each, and are alike.
const likeness = (r: CutlistRow) => [round4(r.finished.l), round4(r.finished.w), round4(r.finished.t), r.species, r.kind, r.qty, r.notes]

// The rows of a block as two blocks are compared by: each row's likeness, in an order of their own.
function sameness(rows: CutlistRow[]): string {
  return JSON.stringify(rows.map(likeness).sort((p, q) => JSON.stringify(p).localeCompare(JSON.stringify(q))))
}

// A block found alike to a group's first: each of its rows' boards join the group's row it was compared
// with (the first of that likeness not yet joined), after the boards already there. A row stays one
// block's size and count; its boards are every block's, so a part of any of them finds its row.
function joinBoards(into: CutlistRow[], rows: CutlistRow[]): void {
  const joined = new Set<CutlistRow>()
  for (const row of rows) {
    const like = JSON.stringify(likeness(row))
    const mate = into.find((r) => !joined.has(r) && JSON.stringify(likeness(r)) === like)
    if (!mate) continue // never: the two blocks were found alike, row for row
    joined.add(mate)
    mate.boardIds.push(...row.boardIds)
  }
}

// The cut list's groups (see the top of the file). `rowsOf` makes rows of a set of boards as the cut
// list makes its own; `model` is the evaluated model the cut list is of.
export function cutlistGroups(model: Model, rowsOf: RowsOf): CutlistGroup[] {
  const units = unitsOf(model)
  const byId = new Map(model.boards.map((b) => [b.id, b]))

  // A board belongs to the unit that names it; a copy a rule made belongs where the board it was made
  // from does.
  const unitOfName = new Map<string, Unit>()
  for (const unit of units) for (const id of unit.ids) if (!unitOfName.has(id)) unitOfName.set(id, unit)
  const unitOf = (board: Board): Unit | undefined => {
    const seen = new Set<string>()
    for (let at: Board | undefined = board; at && !seen.has(at.id); at = at.generated ? byId.get(at.generated.from) : undefined) {
      seen.add(at.id)
      const unit = unitOfName.get(at.id)
      if (unit) return unit
    }
    return undefined
  }

  const boardsOfUnit = new Map<Unit, Board[]>()
  const other: Board[] = []
  const glass: Board[] = []
  for (const board of model.boards) {
    if (board.kind === 'glass') {
      glass.push(board)
      continue
    }
    const unit = unitOf(board)
    if (!unit) {
      other.push(board)
      continue
    }
    const mine = boardsOfUnit.get(unit)
    if (mine) mine.push(board)
    else boardsOfUnit.set(unit, [board])
  }

  const groups: CutlistGroup[] = []
  const alike = new Map<string, CutlistGroup>()
  for (const unit of units) {
    const boards = boardsOfUnit.get(unit)
    if (!boards) continue
    const { rows } = rowsOf(boards)
    const group: CutlistGroup = { key: unit.key, name: unit.name, count: 1, blocks: [...unit.blocks], rows, notes: unit.notes }
    if (unit.role) {
      const signature = JSON.stringify([unit.role, sameness(rows), unit.notes])
      const same = alike.get(signature)
      if (same) {
        same.count += 1
        same.blocks.push(...unit.blocks)
        same.name = unit.role
        joinBoards(same.rows, rows)
        continue
      }
      alike.set(signature, group)
    }
    groups.push(group)
  }

  if (other.length > 0) groups.push({ key: 'other', name: 'Other parts', count: 1, blocks: [], rows: rowsOf(other).rows, notes: [] })
  if (glass.length > 0) groups.push({ key: 'glass', name: 'Glass', count: 1, blocks: [], rows: rowsOf(glass).panes, notes: [] })
  return groups
}
