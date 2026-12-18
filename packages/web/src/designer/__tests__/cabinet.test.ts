import { describe, it, expect } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { blockBoards, blockById, builtInSources, evaluateRules, findNumber, removeSplit, seqIds, setDoorStyle, setOpeningFill, SHOP_DEFAULTS } from '@tenon/core'
import type { Model } from '@tenon/core'
import { doorOfPart, pickAfter, readCabinet } from '../model/cabinet.js'
import type { Cabinet } from '../model/cabinet.js'
import { railOf, readDoor } from '../model/door.js'
import { jointKindOps } from '../model/doorOps.js'
import type { Door } from '../model/door.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useScreenStore } from '../screenStore.js'
import type { Pick } from '../screenStore.js'
import { jointAdds } from '../ui/RailCard.js'
import { REMOTE_TOAST } from '../ui/useCommit.js'
import { designerData } from '../ui/useDesignerData.js'
import { cabinet, change, CUT_OPTS, starter, storedByBuild1 } from './fixtures.js'
import { renderScreen } from './harness.js'

// The screen reads a cabinet (build 2a, Task 17): every block of the piece with its words and its box,
// the face frame's openings and the case's interior with their rectangles, a door in an opening read
// as a door of its own, and a pick that falls back when the cabinet changes under it.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

// The block a cabinet names with these words. The words are the engine's own (core's blockWords): a
// two-section face frame names its sections "lower" and "upper", so the drawer over the door is
// "Drawer front, upper" and "Drawer box, upper".
const named = (cab: Cabinet, words: string): string => must(cab.blocks.find((b) => b.words === words)).id

// A batch as the server takes it, then evaluated, as the screen reads every model.
const after = (model: Model, ops: unknown[]): Model => evaluateRules(change(model, ops)).model

describe('readCabinet', () => {
  it('readCabinet: the blocks of the base cabinet, with their words', () => {
    // The 18″ base cabinet, a drawer over a door: 18 × 34 1/2 × 24 (plan D4).
    const model = cabinet('base_drawer_door')
    const cab = must(readCabinet(model))
    expect(cab.blocks.map((b) => [b.words, b.type, b.use])).toEqual([
      ['Case', 'case', null],
      ['Face frame', 'frame', 'face_frame'],
      ['Door, lower', 'frame', 'door'],
      ['Drawer front, upper', 'slab', null],
      ['Drawer box, upper', 'drawer_box', null],
    ])
    const [caseId, ffId] = [named(cab, 'Case'), named(cab, 'Face frame')]
    expect([cab.caseId, cab.faceFrameId]).toEqual([caseId, ffId])
    // The case is the piece's; the face frame sits in it, and the fronts and the drawer box in the face frame.
    expect(cab.blocks.map((b) => b.parent)).toEqual([null, caseId, ffId, ffId, ffId])

    // Each block's box, as the engine works it out (plan D4's table).
    const box = (words: string) => must(cab.blocks.find((b) => b.words === words)?.box)
    expect(box('Case')).toEqual({ min: [0.25, 0, 0], max: [17.75, 34.5, 23.25] })
    expect(box('Face frame')).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })
    expect(box('Door, lower')).toEqual({ min: [1, 5, 24], max: [17, 27, 24.75] })
    expect(box('Drawer front, upper')).toEqual({ min: [1, 27.5, 24], max: [17, 33.5, 24.75] })
    expect(box('Drawer box, upper')).toEqual({ min: [2, 28.5, 2], max: [16, 32.5, 24] })

    // The face frame's two openings, with their rectangles (x across, y up): the door's 15 × 21 and
    // the drawer's 15 × 5. The case's interior is an opening too (its fill is open), for its shelves.
    const ff = cab.openings.filter((o) => o.block === ffId)
    expect(ff.map((o) => [o.words, o.fill.kind, o.rect])).toEqual([
      ['lower section', 'door', { min: [1.5, 5.5], max: [16.5, 26.5] }],
      ['upper section', 'drawer', { min: [1.5, 28], max: [16.5, 33] }],
    ])
    expect(cab.openings.filter((o) => o.block === caseId).map((o) => [o.words, o.fill.kind, o.rect])).toEqual([
      ['whole case interior', 'open', { min: [1, 5.5], max: [17, 33.75] }],
    ])
    // Each opening names its section and the opening its fill names.
    for (const o of cab.openings) {
      const block = must(blockById(model, o.block))
      expect(block.type === 'frame' || block.type === 'case').toBe(true)
      expect(o.fill.opening).toBe(o.opening)
      expect(model.openings.some((x) => x.id === o.opening)).toBe(true)
    }

    // Every board of the cabinet is in its block: the case's sides, the face frame's stiles, the
    // door's panel, the drawer box's sides.
    for (const b of model.blocks ?? []) for (const id of blockBoards(b)) expect(cab.blockOfPart.get(id), id).toBe(b.id)
    expect(cab.blockOfPart.size).toBe(model.boards.length)
  })

  it('reads every starter cabinet, its blocks boxed and its openings sized', () => {
    for (const key of ['base_drawer_door', 'base_drawers_pair', 'drawer_bank', 'sink_base', 'wall_pair'] as const) {
      const model = cabinet(key)
      const cab = must(readCabinet(model))
      expect(cab.blocks.map((b) => b.id), key).toEqual((model.blocks ?? []).map((b) => b.id))
      for (const b of cab.blocks) {
        const box = must(b.box)
        expect([...box.min, ...box.max].every(Number.isFinite), `${key} ${b.words}`).toBe(true)
      }
      expect(cab.openings.length, key).toBeGreaterThan(0)
      for (const o of cab.openings) expect([...o.rect.min, ...o.rect.max].every(Number.isFinite), `${key} ${o.words}`).toBe(true)
    }
  })

  it('readCabinet of a door is null, and readDoor of a door is as before', () => {
    // A door on its own, and one as build 1 stored it (no `use`, `parent` or `shares`), read unparsed.
    for (const model of [starter('Three-panel door'), evaluateRules(storedByBuild1(starter('Three-panel door'))).model]) {
      expect(readCabinet(model)).toBeNull()
      const door = must(readDoor(model))
      expect(door.block.id).toBe('blk_three_panel_1')
      // Its block named: the same door, every board of the piece in it.
      expect(readDoor(model, 'blk_three_panel_1')).toEqual(door)
      expect(door.parts.map((p) => p.id)).toEqual(model.boards.map((b) => b.id))
      expect(door.size).toEqual(model.piece!.size)
      expect(door.name).toBe(model.name)
      // A stile's door is that door.
      expect(doorOfPart(model, 'brd_three_panel_1')).toEqual(door)
    }
    // Its numbers are the piece's, as before: each the one its name has.
    const model = starter('Three-panel door')
    expect(must(readDoor(model)).nums).toEqual(Object.fromEntries(model.piece!.numbers.map((n) => [n.name, n.value])))
    // The rest is door.test.ts, run unchanged with every web test.
  })

  it("readDoor of a door in a cabinet holds that door's parts only", () => {
    const model = cabinet('base_drawer_door')
    const cab = must(readCabinet(model))
    const [ffId, doorId, frontId, boxId] = ['Face frame', 'Door, lower', 'Drawer front, upper', 'Drawer box, upper'].map((w) => named(cab, w))
    const ids = (d: Door) => d.parts.map((p) => p.id)
    const own = (block: string) => model.boards.filter((b) => cab.blockOfPart.get(b.id) === block).map((b) => b.id)

    // The cabinet has no door of its own: its doors sit in the face frame's openings.
    expect(readDoor(model)).toBeNull()

    const door = must(readDoor(model, doorId))
    expect(door.kind).toBe('frame')
    expect(door.block.id).toBe(doorId)
    expect(ids(door)).toEqual(own(doorId))
    expect(ids(door)).toHaveLength(5)
    expect(door.parts.map((p) => [p.name, p.role, p.which])).toEqual([
      ['Hinge stile', 'stile', 'left'],
      ['Lock stile', 'stile', 'right'],
      ['Top rail', 'rail', 'top'],
      ['Bottom rail', 'rail', 'bottom'],
      ['Panel', 'panel', null],
    ])
    expect(door.groups.map((g) => g.key)).toEqual(['top', 'bottom'])
    expect(door.panels).toHaveLength(1)
    // Its size is its box's (16 × 22, 3/4″ thick), its name its words.
    expect(door.size).toEqual([16, 22, 0.75])
    expect(door.name).toBe('Door, lower')
    // Its numbers are its own: its stile width, not the face frame's.
    expect(door.nums.stile_w).toBe(must(findNumber(model, doorId, 'stile_w')).value)
    expect(door.nums.stile_w).toBe(2.25)
    expect(must(findNumber(model, ffId, 'stile_w')).value).toBe(1.5)

    // The drawer front is a slab door of its own.
    const front = must(readDoor(model, frontId))
    expect(front.kind).toBe('slab')
    expect(ids(front)).toEqual(own(frontId))
    expect(front.size).toEqual([16, 6, 0.75])

    // The case, the face frame and the drawer box are not doors.
    for (const id of [cab.caseId, ffId, boxId]) expect(readDoor(model, id), id).toBeNull()
    expect(readDoor(model, 'blk_none')).toBeNull()
  })

  it('doorOfPart finds the door of a stile in a cabinet', () => {
    const model = cabinet('base_drawer_door')
    const cab = must(readCabinet(model))
    const doorId = named(cab, 'Door, lower')
    const ff = must(blockById(model, cab.faceFrameId))
    const door = must(blockById(model, doorId))
    if (door.type !== 'frame' || ff.type !== 'frame') throw new Error('expected frames')

    const found = must(doorOfPart(model, door.parts.stile_l))
    expect(found.block.id).toBe(doorId)
    expect(found.partById[door.parts.stile_l].role).toBe('stile')
    expect(found).toEqual(readDoor(model, doorId))
    // The drawer front's slab: the drawer front.
    const front = must(blockById(model, named(cab, 'Drawer front, upper')))
    if (front.type !== 'slab') throw new Error('expected a slab')
    expect(must(doorOfPart(model, front.parts.slab)).block.id).toBe(front.id)
    // A face frame stile, a case side and a drawer box side are in no door.
    const box = must(blockById(model, named(cab, 'Drawer box, upper')))
    const caseBlock = must(blockById(model, cab.caseId))
    if (box.type !== 'drawer_box' || caseBlock.type !== 'case') throw new Error('expected a drawer box and a case')
    for (const id of [ff.parts.stile_l, caseBlock.parts.side_l, box.parts.side_l]) expect(doorOfPart(model, id), id).toBeNull()
    expect(doorOfPart(model, 'brd_none')).toBeNull()
  })

  it("the screen's door is the door of the picked part's block", () => {
    const model = cabinet('base_drawer_door')
    const cab = must(readCabinet(model))
    const doorId = named(cab, 'Door, lower')
    const door = must(blockById(model, doorId))
    const ff = must(blockById(model, cab.faceFrameId))
    if (door.type !== 'frame' || ff.type !== 'frame') throw new Error('expected frames')
    const hinge = must(model.hardware.find((h) => h.on === door.parts.stile_l))

    const data = (pick: Pick) => designerData(model, CUT_OPTS, pick)
    expect(data(null).cabinet).toEqual(cab)
    expect(data(null).door).toBeNull() // nothing picked: the cabinet
    expect(data({ part: door.parts.rail_top }).door?.block.id).toBe(doorId)
    expect(data({ block: doorId }).door?.block.id).toBe(doorId)
    // A hinge on the door's stile is the door's: its card measures from the door's edges (Task 18).
    expect(data({ hw: hinge.id }).door?.block.id).toBe(doorId)
    // A part of the face frame, the face frame itself and its openings read the face frame as a door
    // (Task 18: its part cards are build 1's); the case reads none.
    const lower = must(cab.openings.find((o) => o.block === cab.faceFrameId && o.words === 'lower section'))
    expect(data({ part: ff.parts.stile_l }).door?.block.id).toBe(cab.faceFrameId)
    expect(data({ block: cab.faceFrameId }).door?.block.id).toBe(cab.faceFrameId)
    expect(data({ opening: { block: cab.faceFrameId, section: lower.section } }).door?.block.id).toBe(cab.faceFrameId)
    expect(data({ block: cab.caseId }).door).toBeNull()
    // The numbers the column shows are the pick's block's: the case's with nothing picked.
    expect(data(null).scope).toEqual({ block: cab.caseId, owner: cab.caseId, words: 'Case' })
    expect(data({ hw: hinge.id }).scope).toEqual({ block: doorId, owner: doorId, words: 'Door, lower' })
    // The cut list is the whole cabinet's, whatever is picked.
    expect(data({ part: door.parts.rail_top }).cutRows).toBe(data(null).cutRows)

    // A door on its own is its door whatever is picked, as before.
    const pocket = starter('Three-panel door')
    const base = designerData(pocket, CUT_OPTS)
    expect(base.cabinet).toBeNull()
    expect(base.door?.block.id).toBe('blk_three_panel_1')
    for (const pick of [null, { part: 'brd_three_panel_3' }, { block: 'blk_three_panel_1' }]) expect(designerData(pocket, CUT_OPTS, pick)).toBe(base)
  })
})

describe('a pick when the cabinet changes under it', () => {
  it('a pick of a block that is gone falls back to the cabinet', () => {
    const was = cabinet('base_drawer_door')
    const cab = must(readCabinet(was))
    const ff = cab.faceFrameId
    const [doorId, frontId, boxId] = ['Door, lower', 'Drawer front, upper', 'Drawer box, upper'].map((w) => named(cab, w))
    const upper = must(cab.openings.find((o) => o.block === ff && o.words === 'upper section'))
    const front = must(blockById(was, frontId))
    if (front.type !== 'slab') throw new Error('expected a slab')

    // Claude hangs a door where the drawer was: the drawer's front and box are gone.
    const now = after(was, setOpeningFill(was, ff, upper.section, { kind: 'door' }, builtInSources(SHOP_DEFAULTS), SHOP_DEFAULTS, seqIds('t')))
    expect(blockById(now, frontId)).toBeUndefined()
    expect(blockById(now, boxId)).toBeUndefined()

    // A block that is gone, or a part of one: the nearest block still there, up the blocks it sat in.
    expect(pickAfter({ block: frontId }, was, now)).toEqual({ block: ff })
    expect(pickAfter({ block: boxId }, was, now)).toEqual({ block: ff })
    expect(pickAfter({ part: front.parts.slab }, was, now)).toEqual({ block: ff })
    // What is still there stays picked: the other door, a part of it, the face frame, the opening.
    const door = must(blockById(was, doorId))
    if (door.type !== 'frame') throw new Error('expected a frame')
    for (const pick of [{ block: doorId }, { part: door.parts.stile_l }, { block: ff }, { opening: { block: ff, section: upper.section } }]) {
      expect(pickAfter(pick, was, now)).toEqual(pick)
    }

    // The face frame's openings taken away (its middle rail removed): an opening whose section is
    // gone falls back to its block.
    const frame = must(blockById(was, ff))
    if (frame.type !== 'frame') throw new Error('expected a frame')
    expect(frame.root.split).not.toBeNull()
    const whole = after(was, removeSplit(was, ff, frame.root.id, SHOP_DEFAULTS, seqIds('u')))
    expect(pickAfter({ opening: { block: ff, section: upper.section } }, was, whole)).toEqual({ block: ff })
    expect(pickAfter({ part: door.parts.stile_l }, was, whole)).toEqual({ block: ff })

    // With the blocks it sat in gone too, nothing is picked: the cabinet as a whole.
    const bare: Model = { ...now, blocks: [] }
    expect(pickAfter({ block: frontId }, was, bare)).toBeNull()
    expect(pickAfter({ opening: { block: ff, section: upper.section } }, was, bare)).toBeNull()
    expect(pickAfter({ part: 'brd_none' }, was, now)).toBeNull()
  })

  it('on a door of its own, a part that is gone leaves nothing picked, as before', () => {
    const was = starter('Three-panel door')
    const now: Model = { ...was, boards: was.boards.filter((b) => b.id !== 'brd_three_panel_6') }
    expect(pickAfter({ part: 'brd_three_panel_6' }, was, now)).toBeNull()
    expect(pickAfter({ part: 'brd_three_panel_3' }, was, now)).toEqual({ part: 'brd_three_panel_3' })
    expect(pickAfter({ hw: 'hwp_none' }, was, now)).toBeNull()
    expect(pickAfter(null, was, now)).toBeNull()
    expect(pickAfter({ part: 'brd_three_panel_3' }, was, null)).toBeNull()
  })
})

describe('the screen on a cabinet', () => {
  const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
  const card = () => side().querySelector<HTMLElement>('.card')!
  const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
  const sub = () => card().querySelector('.sub')?.textContent
  const numbers = () => within(screen.getByRole('complementary', { name: 'Your numbers' })).queryAllByText(/./, { selector: '.nlab' }).map((l) => l.textContent)
  const picked = (p: Pick) => act(() => useScreenStore.getState().set({ pick: p, noteEdit: false }))
  const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)

  async function open(model: Model) {
    const harness = renderScreen(model)
    await screen.findByRole('heading', { level: 1, name: model.name }, { timeout: 5000 })
    await waitFor(() => expect(useModelStore.getState().loading).toBe(false))
    return harness
  }

  it("a part of a door has its door's card and numbers; the face frame, the case and an opening, their own", async () => {
    const model = cabinet('base_drawer_door')
    const cab = must(readCabinet(model))
    const door = must(blockById(model, named(cab, 'Door, lower')))
    const ff = must(blockById(model, cab.faceFrameId))
    const caseBlock = must(blockById(model, cab.caseId))
    if (door.type !== 'frame' || ff.type !== 'frame' || caseBlock.type !== 'case') throw new Error('expected the base cabinet')
    await open(model)

    // Nothing picked: the piece. The numbers column has each number a change by name reaches: the
    // case's, and none of the stile widths the face frame and the door each have.
    expect(title()).toBe(model.name)
    expect(numbers()).toContain('Case stock')
    expect(numbers()).not.toContain('Stile width')

    // A stile of the door: the door's part card, its block named (Task 18), and the door's own numbers.
    await picked({ part: door.parts.stile_l })
    expect(title()).toBe('Hinge stile · Door, lower')
    expect(numbers()).toEqual(expect.arrayContaining(['Stile width', 'Door thickness', 'Overlay']))
    expect(numbers()).not.toContain('Case stock')
    const stile = within(screen.getByRole('complementary', { name: 'Your numbers' })).getByRole('button', { name: /^Stile width, / })
    expect(stile.getAttribute('aria-label')).toBe('Stile width, 2 1/4″. Click to change.')
    noNaN()

    // Its card's link steps up to the whole door: its block, named by its words, its box's size.
    fireEvent.click(within(card()).getByRole('button', { name: '‹ Door, lower' }))
    expect(useScreenStore.getState().pick).toEqual({ block: door.id })
    expect(title()).toBe('Door, lower')
    expect(sub()).toMatch(/^16″ × 22″ × 3\/4″/)
    noNaN()

    // A stile of the face frame, the face frame, an opening, the case: each its own card and its
    // block's numbers (Task 18); an opening's are its face frame's.
    const lower = must(cab.openings.find((o) => o.block === ff.id && o.words === 'lower section'))
    await picked({ part: ff.parts.stile_l })
    expect(title()).toBe('Left stile · Face frame')
    const cards: [Pick, string, string][] = [
      [{ block: ff.id }, 'Face frame', 'Stile width'],
      [{ block: caseBlock.id }, 'Case', 'Case stock'],
      [{ opening: { block: ff.id, section: lower.section } }, 'Opening · lower', 'Stile width'],
    ]
    for (const [p, words, number] of cards) {
      await picked(p)
      expect(title()).toBe(words)
      expect(numbers()).toContain(number)
    }
    noNaN()
  })

  it('Claude hangs a door where the picked drawer was: the pick falls back to the face frame, and the screen says it changed', async () => {
    const model = cabinet('base_drawer_door')
    const cab = must(readCabinet(model))
    const front = must(blockById(model, named(cab, 'Drawer front, upper')))
    if (front.type !== 'slab') throw new Error('expected a slab')
    const upper = must(cab.openings.find((o) => o.block === cab.faceFrameId && o.words === 'upper section'))
    const { api } = await open(model)

    await picked({ part: front.parts.slab })
    expect(title()).toBe('Drawer front · Drawer front, upper')
    const stored = must(api.docs.get(model.id))
    await api.serverEdit(setOpeningFill(stored, cab.faceFrameId, upper.section, { kind: 'door' }, builtInSources(SHOP_DEFAULTS), SHOP_DEFAULTS, seqIds('claude')))
    await waitFor(() => expect(useScreenStore.getState().pick).toEqual({ block: cab.faceFrameId }))
    expect(useScreenStore.getState().toast?.msg).toBe(REMOTE_TOAST)
    expect(title()).toBe('Face frame') // the face frame's own card (Task 18)
    noNaN()
  })

  it("each door's rail card says what its own tenon adds", async () => {
    const { model, lower, upper } = twoDoors()
    await open(model)
    const topRail = async (door: string) => {
      const block = must(blockById(model, door))
      if (block.type !== 'frame') throw new Error('expected a frame door')
      await picked({ part: block.parts.rail_top })
      expect(title()).toMatch(/^Top rail · /) // its door named (Task 18)
      return [...card().querySelectorAll('.jb')][0]?.textContent
    }
    expect(await topRail(lower)).toBe(`Tenon ${LOWER_ADDS}`)
    expect(await topRail(upper)).toBe(`Tenon ${UPPER_ADDS}`)
    expect(await topRail(lower)).toBe(`Tenon ${LOWER_ADDS}`)
    noNaN()
  })

  it("a cabinet door's card has no Wood: its doors take the cabinet's wood", async () => {
    const model = cabinet('base_drawer_door')
    const door = named(must(readCabinet(model)), 'Door, lower')
    await open(model)
    await picked({ block: door })
    expect(title()).toBe('Door, lower')
    expect(within(card()).queryByRole('combobox', { name: 'Wood' })).toBeNull()
    expect(within(card()).queryByRole('heading', { level: 3, name: 'Wood' })).toBeNull()
    noNaN()
  })

  it('a door on its own keeps its Wood on its card, as in build 1', async () => {
    const model = starter('Three-panel door')
    await open(model)
    expect(title()).toBe(model.name)
    expect(await within(card()).findByRole('combobox', { name: 'Wood' })).toBeTruthy()
  })
})

// A Shaker door, its rails tenoned, its tenon `len` long: a Doors shelf entry.
function tenoned(len: number): Model {
  let door = builtInSources(SHOP_DEFAULTS).door
  for (const key of ['top', 'bottom']) door = change(door, jointKindOps(door, must(readDoor(door)), key, 'mt'))
  return change(door, [{ op: 'set_number', name: 'tenon_len', value: len }])
}

// The base cabinet with a tenoned door below, its tenon 1 1/4″, and another hung in its upper opening
// where the drawer was, its tenon 1″: two frame doors in one cabinet, each with a rail its card calls
// "top", their tenons of different lengths.
const LOWER_ADDS = 'Adds 1 1/4″ at each end'
const UPPER_ADDS = 'Adds 1″ at each end'
function twoDoors(): { model: Model; lower: string; upper: string } {
  const was = cabinet('base_drawer_door')
  const cab = must(readCabinet(was))
  const section = (words: string) => must(cab.openings.find((o) => o.block === cab.faceFrameId && o.words === words)).section
  const styled = change(was, setDoorStyle(was, cab.faceFrameId, section('lower section'), tenoned(1.25), seqIds('s')))
  const sources = { ...builtInSources(SHOP_DEFAULTS), door: tenoned(1) }
  const model = change(styled, setOpeningFill(styled, cab.faceFrameId, section('upper section'), { kind: 'door' }, sources, SHOP_DEFAULTS, seqIds('t')))
  const doors = must(readCabinet(evaluateRules(model).model))
  return { model, lower: named(doors, 'Door, lower'), upper: named(doors, 'Door, upper') }
}

describe('two frame doors in one cabinet', () => {
  it("what a tenon adds is each door's own, whichever door is asked first", () => {
    const { model: stored, lower, upper } = twoDoors()
    const model = evaluateRules(stored).model
    const doorOf = (id: string): Door => must(readDoor(model, id))
    expect([doorOf(lower).nums.tenon_len, doorOf(upper).nums.tenon_len]).toEqual([1.25, 1])
    const adds = (id: string) => jointAdds(model, doorOf(id), 'mt', must(railOf(doorOf(id), 'top')))
    expect(adds(lower)).toBe(LOWER_ADDS)
    expect(adds(upper)).toBe(UPPER_ADDS)
    expect(adds(lower)).toBe(LOWER_ADDS)
  })
})
