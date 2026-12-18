import { describe, it, expect } from 'vitest'
import {
  ALL_LOCKED,
  SHOP_DEFAULTS,
  blockBoards,
  blockById,
  blockWords,
  buildStarter,
  builtInSources,
  cabinetWoodOf,
  invertOps,
  isDoorBlock,
  isFaceFrame,
  lockedWoodNote,
  setCabinetWood,
  setDoorStyle,
  setDrawerSlide,
  setOpeningFill,
  seqIds,
  validateOps,
  woodenRunners,
} from '../../index.js'
import type { Block, Board, CaseBlock, DrawerBoxBlock, Fill, FrameBlock, Model, Op, Sources } from '../../index.js'
import { change, roundTrip, settled, storedByBuild1 } from '../blocks/__tests__/helpers.js'

// The cabinet's wood (build 2a, Task 18b; plan D3, cabinets design "Materials"): the face frame, the
// doors and the drawer and fixed fronts are the cabinet's wood, the face frame's left stile's, and so
// are the slide supports, spacers and wooden runners (plan D4's notes: "solid, in the cabinet's wood").
// The case's sheet goods and the drawer boxes keep their own stock, and glass is not wood.
// setCabinetWood changes them all in one batch. The cabinets are the Cases shelf's starters, made
// from How I build's defaults with the Shaker cabinet door in white oak, so changing to cherry
// changes something.

const shop = SHOP_DEFAULTS
const sources = builtInSources(shop)
const OAK = 'spc_white_oak'
const CHERRY = 'spc_black_cherry'
const WALNUT = 'spc_black_walnut'

// A door in `species`: every board but the rules' copies and mirrors, which follow their sources (as
// build 1's Wood select changes a door on its own).
const inWood = (door: Model, species: string): Model =>
  change(
    door,
    door.boards
      .filter((b) => !b.generated && b.place?.kind !== 'mirror' && b.species !== species)
      .map((b) => ({ op: 'update_board', id: b.id, patch: { species } })),
  )
const oakSources: Sources = { ...sources, door: inWood(sources.door, OAK) }

// A Cases shelf starter in white oak: B18 (base_drawer_door), B36 (base_drawers_pair).
const cabinet = (key: string, from: Sources = oakSources): Model => buildStarter(key, shop, from).doc

const blocks = (m: Model): Block[] => m.blocks ?? []
const faceFrameOf = (m: Model): FrameBlock => blocks(m).find((b): b is FrameBlock => isFaceFrame(b))!
const caseOf = (m: Model): CaseBlock => blocks(m).find((b): b is CaseBlock => b.type === 'case')!
const drawerBoxes = (m: Model): DrawerBoxBlock[] => blocks(m).filter((b): b is DrawerBoxBlock => b.type === 'drawer_box')
// The doors and fronts the face frame's openings hold.
const frontsOf = (m: Model): Block[] => blocks(m).filter((b) => isDoorBlock(b) && b.parent === faceFrameOf(m).id)
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const name = (m: Model, id: string): string => board(m, id).name
// A drawer box's own boards: its front, sides, back and bottom (not the spacers and runners it rides on).
const boxOwn = (d: DrawerBoxBlock): string[] => [d.parts.front, d.parts.side_l, d.parts.side_r, d.parts.back, d.parts.bottom].filter((id): id is string => id !== null)
const supportsOf = (m: Model): string[] => caseOf(m).parts.supports.map((s) => s.board)
// The case's own boards: its sheet goods, less the slide supports.
const caseOwn = (m: Model): string[] => blockBoards(caseOf(m)).filter((id) => !supportsOf(m).includes(id))
const speciesOf = (m: Model): Map<string, string> => new Map(m.boards.map((b) => [b.id, b.species]))
const changedFrom = (before: Model, after: Model): string[] =>
  after.boards.filter((b) => b.species !== speciesOf(before).get(b.id)).map((b) => b.id).sort()
const ruleErrors = (m: Model) => validateOps([], m).rule_errors
// The lower opening of B18's face frame (a door), and the fill there.
const lowerOf = (m: Model): string => faceFrameOf(m).root.split!.sections[0].id
const fillAt = (m: Model, section: string): Fill => faceFrameOf(m).root.split!.sections.find((s) => s.id === section)!.fill!

// An edit as the screen and the connector send it: accepted with no refusal and no rule error, and
// written as validateOps hands it over (so undo inverts exactly what was sent).
function edit(m: Model, ops: Op[]): Model {
  expect(ops.length).toBeGreaterThan(0)
  const v = validateOps(ops, m)
  expect(v.errors).toEqual([])
  expect(v.rule_errors).toEqual([])
  expect(v.ops).toEqual(ops)
  return change(m, ops)
}

describe('setCabinetWood', () => {
  it('the base cabinet changes wood: the face frame, the door and the drawer front, and nothing else', () => {
    const m = cabinet('base_drawer_door')
    expect(cabinetWoodOf(m)).toBe(OAK)
    expect(frontsOf(m).map((b) => blockWords(m, b.id)).sort()).toEqual(['Door, lower', 'Drawer front, upper'])
    const before = speciesOf(m)

    const after = edit(m, setCabinetWood(m, CHERRY, seqIds('wood')))
    expect(cabinetWoodOf(after)).toBe(CHERRY)

    // Every board of the face frame, the door and the drawer front is cherry, and so are the drawer's
    // slide spacers (they are solid, in the cabinet's wood: ruling 1).
    const spacers = drawerBoxes(after).flatMap((d) => d.parts.spacers)
    expect(spacers).toHaveLength(2)
    const takes = [...blockBoards(faceFrameOf(after)), ...frontsOf(after).flatMap(blockBoards), ...spacers]
    for (const id of takes) expect(board(after, id).species, name(after, id)).toBe(CHERRY)

    // Every case board, the back and the base among them, and every drawer box board keeps its species.
    const caseBoards = caseOwn(after)
    expect(caseBoards.map((id) => name(after, id))).toEqual(expect.arrayContaining(['Left side', 'Back', 'Base front', 'Left base rail']))
    const boxBoards = drawerBoxes(after).flatMap(boxOwn)
    expect(boxBoards).toHaveLength(5)
    for (const id of [...caseBoards, ...boxBoards]) {
      expect(board(after, id).species, name(after, id)).toBe(before.get(id))
      expect(board(after, id).species, name(after, id)).not.toBe(CHERRY)
    }

    // Nothing else: the boards that changed are those, each once.
    expect(changedFrom(m, after)).toEqual([...new Set(takes)].sort())
    expect(ruleErrors(after)).toEqual([])
  })

  it('glass keeps its own', () => {
    // B18 in white oak, its door the Glass over panel (cherry, glass and all) placed by setDoorStyle:
    // the door takes the cabinet's oak, and its glass keeps the cherry it came with.
    const m0 = cabinet('base_drawer_door')
    const glassOverPanel = buildStarter('glass_over_panel', shop, sources).doc
    const lower = lowerOf(m0)
    const m = edit(m0, setDoorStyle(m0, faceFrameOf(m0).id, lower, glassOverPanel, seqIds('glass')))
    const fill = fillAt(m, lower)
    const door = blockById(m, fill.kind === 'door' ? fill.block : '')!
    const glass = blockBoards(door).map((id) => board(m, id)).filter((b) => b.kind === 'glass')
    expect(glass).toHaveLength(1)
    expect(glass[0].species).toBe(CHERRY)
    expect(board(m, (door as FrameBlock).parts.stile_l).species).toBe(OAK)

    const after = edit(m, setCabinetWood(m, WALNUT, seqIds('wood')))
    expect(board(after, glass[0].id).species).toBe(CHERRY)
    for (const id of blockBoards(door).filter((id) => id !== glass[0].id)) expect(board(after, id).species, name(after, id)).toBe(WALNUT)
  })

  it('slide supports and spacers take the wood', () => {
    // B36: two drawers by a mullion, one Slide support behind it, a spacer at each case side.
    const m = cabinet('base_drawers_pair')
    const supports = supportsOf(m)
    const spacers = drawerBoxes(m).flatMap((d) => d.parts.spacers)
    expect(supports.map((id) => name(m, id))).toEqual(['Slide support'])
    expect(spacers.map((id) => name(m, id))).toEqual(['Slide spacer', 'Slide spacer'])
    for (const id of [...supports, ...spacers]) expect(board(m, id).species).toBe(OAK)
    const before = speciesOf(m)

    const after = edit(m, setCabinetWood(m, CHERRY, seqIds('wood')))
    for (const id of [...supports, ...spacers]) expect(board(after, id).species, name(after, id)).toBe(CHERRY)
    for (const id of [...caseOwn(after), ...drawerBoxes(after).flatMap(boxOwn)]) expect(board(after, id).species, name(after, id)).toBe(before.get(id))
    expect(ruleErrors(after)).toEqual([])
  })

  it('wooden runners take the wood', () => {
    const m0 = cabinet('base_drawer_door')
    const upper = faceFrameOf(m0).root.split!.sections[1].id
    const m = edit(m0, setDrawerSlide(m0, faceFrameOf(m0).id, upper, woodenRunners(shop), shop, seqIds('runners')))
    const runners = drawerBoxes(m).flatMap((d) => d.parts.runners)
    expect(runners.map((id) => name(m, id))).toEqual(['Runner', 'Runner'])

    const after = edit(m, setCabinetWood(m, CHERRY, seqIds('wood')))
    for (const id of runners) expect(board(after, id).species).toBe(CHERRY)
    for (const id of drawerBoxes(after).flatMap(boxOwn)) expect(board(after, id).species).toBe(board(m, id).species)
  })

  it('one undo step', () => {
    const m = cabinet('base_drawer_door')
    const ops = setCabinetWood(m, CHERRY, seqIds('wood'))
    // One batch of species changes, each part once, none of them a mirror or a copy the rules made.
    expect(ops.every((o) => o.op === 'update_board' && Object.keys(o.patch).join() === 'species')).toBe(true)
    const ids = ops.map((o) => (o.op === 'update_board' ? o.id : ''))
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(board(m, id).generated ?? null, name(m, id)).toBeNull()
    for (const id of ids) expect(board(m, id).place?.kind, name(m, id)).not.toBe('mirror')

    // invertOps of the batch gives back the same boards.
    const after = roundTrip(m, ops)
    const back = change(after, invertOps(ops, m))
    expect(back.boards).toEqual(m.boards)
    expect(settled(back)).toEqual(settled(m))
  })

  it('already that wood is nothing to change', () => {
    const m = cabinet('base_drawer_door')
    expect(setCabinetWood(m, OAK, seqIds('wood'))).toEqual([])
    const cherry = edit(m, setCabinetWood(m, CHERRY, seqIds('wood')))
    expect(setCabinetWood(cherry, CHERRY, seqIds('wood'))).toEqual([])
  })

  it('a door on its own has no cabinet wood', () => {
    for (const door of [buildStarter('three_panel', shop, sources).doc, storedByBuild1(buildStarter('glass_over_panel', shop, sources).doc)]) {
      expect(cabinetWoodOf(door)).toBeNull()
      expect(setCabinetWood(door, CHERRY, seqIds('wood'))).toEqual([])
      expect(lockedWoodNote(door)).toBeNull()
    }
  })
})

describe('locked parts', () => {
  const lock = (m: Model, id: string): Model => change(m, [{ op: 'update_board', id, patch: { locked: true } }])

  it('a locked part keeps its wood and the rest change, said once under the wood', () => {
    const m0 = cabinet('base_drawer_door')
    const rail = faceFrameOf(m0).parts.rail_top
    const m = lock(m0, rail)
    // The engine refuses any change to a locked board but unlocking it, so the edit leaves it out.
    const refused = validateOps([{ op: 'update_board', id: rail, patch: { species: CHERRY } }], m)
    expect(refused.ok).toBe(false)
    expect(refused.errors[0]).toMatch(/is locked/)
    expect(lockedWoodNote(m)).toBeNull() // all one wood: nothing to say

    const ops = setCabinetWood(m, CHERRY, seqIds('wood'))
    expect(ops.some((o) => o.op === 'update_board' && o.id === rail)).toBe(false)
    const after = edit(m, ops)
    expect(board(after, rail).species).toBe(OAK)
    expect(board(after, faceFrameOf(after).parts.rail_bottom).species).toBe(CHERRY)
    expect(cabinetWoodOf(after)).toBe(CHERRY)
    expect(lockedWoodNote(after)).toBe('Locked, so it keeps its own wood: Top rail · Face frame.')
  })

  it('a locked left stile keeps its wood, and so does the cabinet’s, which is its', () => {
    const m0 = cabinet('base_drawer_door')
    const ff = faceFrameOf(m0)
    const door = frontsOf(m0).find((b) => blockWords(m0, b.id) === 'Door, lower')!
    const m = lock(lock(m0, ff.parts.stile_l), door.type === 'frame' ? door.parts.stile_l : '')

    const after = edit(m, setCabinetWood(m, CHERRY, seqIds('wood')))
    expect(board(after, ff.parts.stile_l).species).toBe(OAK)
    expect(board(after, ff.parts.stile_r).species).toBe(OAK) // it mirrors the left
    expect(board(after, ff.parts.rail_top).species).toBe(CHERRY)
    expect(cabinetWoodOf(after)).toBe(OAK)
    expect(lockedWoodNote(after)).toBe('Locked, so they keep their own wood: Left stile · Face frame; Hinge stile · Door, lower.')
    // The rest is cherry already: nothing more to change.
    expect(setCabinetWood(after, CHERRY, seqIds('wood'))).toEqual([])
  })
})

describe('every part locked', () => {
  it('changes nothing, and says they are all locked', () => {
    const m0 = cabinet('base_drawer_door')
    const parts = setCabinetWood(m0, CHERRY, seqIds('wood')).map((o) => (o.op === 'update_board' ? o.id : ''))
    const m = change(m0, parts.map((id) => ({ op: 'update_board', id, patch: { locked: true } })))
    expect(setCabinetWood(m, CHERRY, seqIds('wood'))).toEqual([])
    expect(lockedWoodNote(m)).toBe(ALL_LOCKED)
  })
})

describe('new fronts', () => {
  it('a door placed after the wood changed is the new wood', () => {
    // B18 in oak, from the oak door, changed to cherry; then a pair in its lower opening, made from
    // that oak door: the new doors are cherry.
    const m0 = cabinet('base_drawer_door')
    const m = edit(m0, setCabinetWood(m0, CHERRY, seqIds('wood')))
    const lower = lowerOf(m)
    const paired = edit(m, setOpeningFill(m, faceFrameOf(m).id, lower, { kind: 'pair' }, oakSources, shop, seqIds('pair')))
    const fill = fillAt(paired, lower)
    expect(fill.kind).toBe('pair')
    const doors = fill.kind === 'pair' ? fill.blocks.map((id) => blockById(paired, id)!) : []
    const boards = doors.flatMap(blockBoards)
    expect(boards.length).toBeGreaterThan(0)
    for (const id of boards) expect(board(paired, id).species, name(paired, id)).toBe(CHERRY)
  })
})
