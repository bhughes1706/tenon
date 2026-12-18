import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { applyOps, blockById, builtInSources, doorEntryRefusal, evaluateRules, findNumber, seqIds, setOpeningFill, SHOP_DEFAULTS, splitSection, validateOps } from '@tenon/core'
import type { Block, HardwarePlacement, Model, Op } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { LibraryItem } from '../../lib/libraryApi.js'
import { readCabinet } from '../model/cabinet.js'
import type { Cabinet } from '../model/cabinet.js'
import { useScreenStore } from '../screenStore.js'
import type { Pick } from '../screenStore.js'
import { REMOTE_TOAST } from '../ui/useCommit.js'
import { cabinet } from './fixtures.js'
import { renderScreen } from './harness.js'

// The cabinet's cards and the numbers column by block (build 2a, Task 18): the first line of every
// card says where the pick is and steps up a block; an opening, a drawer, the case and the face frame
// each have a card whose choices are core's cabinet edits, one undo step each; and the numbers column
// shows the picked block's numbers, each change carrying its block. On the 18″ base cabinet (B18: a
// drawer over a door), the wall cabinet with a pair (W3030) and the 36″ base cabinet with two drawers
// over a pair (B36), made fresh from How I build's defaults.

const must = <T,>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

const store = () => useModelStore.getState()
const model = () => must(store().model)
const pick = () => useScreenStore.getState().pick
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const subs = () => [...card().querySelectorAll('.sub')].map((s) => s.textContent)
const places = () => [...card().querySelectorAll('.place')].map((s) => s.textContent)
const link = (name: string) => within(card()).getByRole('button', { name })
const group = (name: string) => within(card()).getByRole('group', { name })
const choice = (groupName: string, name: string) => within(group(groupName)).getByRole('button', { name })
const pressed = (groupName: string) => [...group(groupName).querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)
const choices = (groupName: string) => within(group(groupName)).getAllByRole('button').map((b) => b.textContent)
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const headings = () => within(column()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const labels = () => within(column()).queryAllByText(/./, { selector: '.nlab' }).map((l) => l.textContent)
const chip = (label: string) => within(column()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) })
const alert = () => screen.queryByRole('alert')
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)
const picked = (p: Pick) => act(() => useScreenStore.getState().set({ pick: p, noteEdit: false }))
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// The block a cabinet names with these words (the engine's: core's blockWords).
const named = (cab: Cabinet, words: string): string => must(cab.blocks.find((b) => b.words === words)).id
const blockOf = <T extends Block['type']>(m: Model, id: string, type: T): Extract<Block, { type: T }> => {
  const b = must(blockById(m, id))
  if (b.type !== type) throw new Error(`expected a ${type}`)
  return b as Extract<Block, { type: T }>
}
// A face frame opening by where it is ("lower section", "upper section").
const opening = (cab: Cabinet, words: string) => must(cab.openings.find((o) => o.block === cab.faceFrameId && o.words === words))
// The cabinet as it is on screen, read again.
const now = (): Cabinet => must(readCabinet(evaluateRules(model()).model))
// `m` with `ops` applied, as the engine takes them (a cabinet changed before it is opened).
function applied(m: Model, ops: Op[]): Model {
  const checked = validateOps(ops, m)
  if (!checked.ok) throw new Error(checked.errors.join(' '))
  return applyOps(m, checked.ops).model
}

async function open(m: Model, opts?: Parameters<typeof renderScreen>[1]) {
  const harness = renderScreen(m, opts)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: m.name }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  return harness
}

// Clicks a number's chip in the column, pastes `text` in its input and presses Enter.
async function type(user: ReturnType<typeof renderScreen>['user'], label: string, text: string) {
  await user.click(chip(label))
  const input = within(column()).getByRole('textbox', { name: label })
  await user.clear(input)
  await user.paste(text)
  await user.keyboard('{Enter}')
}

// The B18 cabinet and the ids its tests use.
function b18() {
  const m = cabinet('base_drawer_door')
  const cab = must(readCabinet(m))
  return {
    m,
    cab,
    ff: cab.faceFrameId,
    caseId: cab.caseId,
    door: blockOf(m, named(cab, 'Door, lower'), 'frame'),
    front: named(cab, 'Drawer front, upper'),
    box: named(cab, 'Drawer box, upper'),
    lower: opening(cab, 'lower section'),
    upper: opening(cab, 'upper section'),
  }
}

describe('the first line of each card', () => {
  it('a stile of the door says "Left stile · Door, lower" and steps up to the door, the face frame and the cabinet', async () => {
    const { m, ff, caseId, door, box } = b18()
    await open(m)

    // Nothing picked: the cabinet, its name and its overall size, and its wood (Task 18b).
    expect(title()).toBe(m.name)
    expect(subs()).toEqual(['18″ × 34 1/2″ × 24″', 'The face frame, the doors and the fronts. The case and the drawer boxes keep their own stock.'])
    expect(places()).toContain('Pick a part, an opening or the case.')

    // The door's left stile is the one it hangs on: the engine names it "Hinge stile".
    await picked({ part: door.parts.stile_l })
    expect(title()).toBe('Hinge stile · Door, lower')
    fireEvent.click(link('‹ Door, lower'))
    expect(pick()).toEqual({ block: door.id })
    expect(title()).toBe('Door, lower')
    fireEvent.click(link('‹ Face frame'))
    expect(pick()).toEqual({ block: ff })
    expect(title()).toBe('Face frame')
    fireEvent.click(link('‹ Cabinet'))
    expect(pick()).toBeNull()
    expect(title()).toBe(m.name)

    // A part of the case, and of the drawer box: the plain part card, its block named, a step up to it.
    const caseBlock = blockOf(m, caseId, 'case')
    await picked({ part: caseBlock.parts.side_l })
    expect(title()).toBe('Left side · Case')
    expect(subs()[0]).toMatch(/30 1\/2″ × 23 1\/4″ × 3\/4″$/)
    fireEvent.click(link('‹ Case'))
    expect(title()).toBe('Case')
    expect(link('‹ Cabinet')).toBeTruthy()
    await picked({ part: blockOf(m, box, 'drawer_box').parts.side_l })
    expect(title()).toBe('Left side · Drawer box, upper')
    fireEvent.click(link('‹ Drawer box, upper'))
    expect(pick()).toEqual({ block: box })
    expect(title()).toBe('Drawer · upper')
    expect(link('‹ Face frame')).toBeTruthy()
    noNaN()
  })
})

describe('the opening card', () => {
  it('the opening card puts a pair in the lower opening in one undo step', async () => {
    const { m, ff, lower } = b18()
    const { api } = await open(m)
    await picked({ opening: { block: ff, section: lower.section } })
    expect(title()).toBe('Opening · lower')
    expect(subs()[0]).toBe('15 × 21')
    expect(choices('Holds')).toEqual(['Door', 'Pair', 'Drawer', 'Fixed', 'Nothing'])
    expect(pressed('Holds')).toEqual(['Door'])
    expect(choices('Hinged')).toEqual(['Left', 'Right'])
    expect(within(card()).getByRole('combobox', { name: 'Door style' })).toBeTruthy()
    expect(choices('Divide this opening')).toEqual(['Add a rail', 'Add a mullion'])
    // The lower opening is one of a row: its height is a number to type.
    expect(within(card()).getByRole('button', { name: 'Opening height, 21″. Click to change.' })).toBeTruthy()

    const steps = store().undoStack.length
    fireEvent.click(choice('Holds', 'Pair'))
    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(store().undoStack).toHaveLength(steps + 1)
    expect(now().openings.find((o) => o.section === lower.section)?.fill.kind).toBe('pair')
    expect(title()).toBe('Opening · lower')
    expect(pressed('Holds')).toEqual(['Pair'])
    expect(within(card()).queryByRole('group', { name: 'Hinged' })).toBeNull() // a pair hangs on both sides
    expect(alert()).toBeNull()
    noNaN()

    await act(() => store().undo())
    expect(now().openings.find((o) => o.section === lower.section)?.fill.kind).toBe('door')
  })

  it('inset shows the hinge note and refuses nothing', async () => {
    const { m, ff, lower } = b18()
    await open(m)
    await picked({ opening: { block: ff, section: lower.section } })
    // The overlay is the door's own; the gap an inset door would have is How I build's.
    expect(choices('Fit')).toEqual(['Overlay 1/2″', 'Inset 1/16″'])
    expect(pressed('Fit')).toEqual(['Overlay 1/2″'])
    expect(subs()).not.toContain('This hinge is for an overlay door; this door is inset.')

    fireEvent.click(choice('Fit', 'Inset 1/16″'))
    await settled()
    expect(alert()).toBeNull()
    expect(pressed('Fit')).toEqual(['Inset 1/16″'])
    expect(subs()).toContain('This hinge is for an overlay door; this door is inset.')

    fireEvent.click(choice('Hinged', 'Right'))
    await settled()
    expect(pressed('Hinged')).toEqual(['Right'])
    const fill = now().openings.find((o) => o.section === lower.section)?.fill
    expect(fill?.kind === 'door' && [fill.fit, fill.hinged]).toEqual(['inset', 'right'])
    noNaN()
  })

  it("an opening's height refused in the engine's words, and the same height changes nothing", async () => {
    const { m, ff, upper } = b18()
    const { api, user } = await open(m)
    await picked({ opening: { block: ff, section: upper.section } })
    const field = () => within(card()).getByRole('button', { name: /^Opening height, / })
    expect(field().getAttribute('aria-label')).toBe('Opening height, 5″. Click to change.')

    // The same height: nothing to change, and nothing said.
    await user.click(field())
    await user.keyboard('{Enter}')
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(alert()).toBeNull()

    // No room for it: the engine's words, without where in the batch it was found or its code.
    await user.click(field())
    const input = within(card()).getByRole('textbox', { name: 'Opening height' })
    await user.clear(input)
    await user.paste('40')
    await user.keyboard('{Enter}')
    const said = must(alert()).textContent ?? ''
    expect(said).toMatch(/^Not changed\. The openings can't be spaced as set/)
    expect(said).not.toMatch(/ops\[|RULE_|set_block/)
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('typing the height the opening has, to within a millionth, changes nothing and says nothing (final review M7)', async () => {
    const { m, ff, upper } = b18()
    const { api, user } = await open(m)
    await picked({ opening: { block: ff, section: upper.section } })
    const typeHeight = async (text: string) => {
      await user.click(within(card()).getByRole('button', { name: /^Opening height, / }))
      const input = within(card()).getByRole('textbox', { name: 'Opening height' })
      await user.clear(input)
      await user.paste(text)
      await user.keyboard('{Enter}')
    }
    await typeHeight('5.1')
    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    // The engine lays it out a hair off what was typed (5.100000000000001), so the field holds that.
    const height = (o: { rect: { min: number[]; max: number[] } }) => o.rect.max[1] - o.rect.min[1]
    expect(height(must(now().openings.find((o) => o.section === upper.section)))).not.toBe(5.1)

    await typeHeight('5.1')
    expect(alert()).toBeNull()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(within(card()).getByRole('button', { name: /^Opening height, / })).toBeTruthy() // the field is closed
  })

  it("a door style that isn't one door is refused in its own words", async () => {
    const { m, ff, lower } = b18()
    const { api } = await open(m)
    // A cabinet saved on the Doors shelf.
    const wrong: LibraryItem = { id: 'lib_wall_cabinet', shelf: 'doors', name: 'Wall cabinet', doc: cabinet('wall_pair'), thumbnail: null, created_at: null, updated_at: null }
    api.items.set(wrong.id, wrong)
    const listed = must(api.listLibrary.getMockImplementation())
    api.listLibrary.mockImplementation(async (shelf) => [...(await listed(shelf)), ...(shelf === 'doors' ? [{ ...wrong, doc: undefined }] : [])])

    await picked({ opening: { block: ff, section: lower.section } })
    const style = within(card()).getByRole('combobox', { name: 'Door style' }) as HTMLSelectElement
    await waitFor(() => expect([...style.options].map((o) => o.textContent)).toContain('Wall cabinet'))
    fireEvent.change(style, { target: { value: wrong.id } })
    await waitFor(() => expect(alert()).not.toBeNull())
    expect(alert()?.textContent).toContain(must(doorEntryRefusal(cabinet('wall_pair'))))
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('the inside of the wall cabinet holds its adjustable shelves, one more a step', async () => {
    const m = cabinet('wall_pair')
    const cab = must(readCabinet(m))
    const root = blockOf(m, cab.caseId, 'case').root.id
    await open(m)
    await picked({ opening: { block: cab.caseId, section: root } })
    expect(title()).toBe('Inside')
    expect(choices('Holds')).toEqual(['Nothing', 'Adjustable shelves'])
    expect(pressed('Holds')).toEqual(['Adjustable shelves'])
    expect(choices('Divide this space')).toEqual(['Add a shelf', 'Add a partition'])
    expect(card().querySelector('.step')?.textContent).toBe('−2+')
    fireEvent.click(within(card()).getByRole('button', { name: 'One more shelf' }))
    await settled()
    const fill = now().openings.find((o) => o.section === root)?.fill
    expect(fill?.kind === 'shelves' && fill.boards).toHaveLength(3)
    expect(card().querySelector('.step')?.textContent).toBe('−3+')
    noNaN()
  })
})

describe('the drawer card', () => {
  it("the drawer card's slide picker resizes the box", async () => {
    const { m, ff, front, upper } = b18()
    const { api } = await open(m)
    const boxLine = () => [...card().querySelectorAll('p')].map((p) => p.textContent).find((t) => t?.startsWith('Box '))
    await picked({ block: front })
    // The engine names a section of a two-section split "upper": the drawer over the door.
    expect(title()).toBe('Drawer · upper')
    expect(boxLine()).toBe('Box 14 × 4 × 22 (from the opening and the slide)')

    // Each size says where it comes from, in the engine's words.
    fireEvent.click(within(card()).getByRole('button', { name: 'Why the box is 14″ wide' }))
    expect(places()).toContain("14: the opening's 15 less 1/2″ each side for the slide")

    const slide = within(card()).getByRole('combobox', { name: 'Slide' }) as HTMLSelectElement
    await waitFor(() =>
      expect([...slide.options].map((o) => o.textContent)).toEqual(['Side-mount slide, full extension', 'Undermount slide, full extension', 'Wooden runners']),
    )
    expect(slide.value).toBe('lib_hw_slide_side_full')
    fireEvent.change(slide, { target: { value: 'lib_hw_slide_under' } })
    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(boxLine()).toBe('Box 14 3/8 × 4 1/4 × 21 (from the opening and the slide)')
    expect(slide.value).toBe('lib_hw_slide_under')

    // The front, its joints and its style.
    expect(choices('Front')).toEqual(['Applied', 'Integral'])
    expect(pressed('Front')).toEqual(['Applied'])
    expect(choices('Front joint')).toEqual(['Half-blind dovetails', 'Through dovetails', 'Box joints', 'Rabbet', 'Dowels'])
    expect(pressed('Front joint')).toEqual(['Half-blind dovetails'])
    expect(choices('Back joint')).toEqual(['Dado', 'Through dovetails', 'Box joints', 'Rabbet'])
    expect(pressed('Back joint')).toEqual(['Dado'])
    fireEvent.click(choice('Front joint', 'Box joints'))
    await settled()
    expect(pressed('Front joint')).toEqual(['Box joints'])
    const style = within(card()).getByRole('combobox', { name: 'Front style' }) as HTMLSelectElement
    expect(style.value).toBe('slab')
    expect(alert()).toBeNull()
    noNaN()

    fireEvent.click(link('This opening'))
    expect(pick()).toEqual({ opening: { block: ff, section: upper.section } })
    expect(title()).toBe('Opening · upper')
  })
})

describe('the case card and the face frame card', () => {
  it('the case card changes the top, the back and the base', async () => {
    const { m, caseId } = b18()
    const { api } = await open(m)
    const choicesNow = () => blockOf(model(), caseId, 'case').choices
    await picked({ block: caseId })
    expect(title()).toBe('Case')
    expect(choices('Top')).toEqual(['Stretchers', 'Solid top'])
    expect(choices('Back')).toEqual(['Inset 1/4″', 'Full 1/2″'])
    expect(choices('Base')).toEqual(['Separate base', 'Notched sides', 'None'])
    expect(choices('Case joints')).toEqual(['Dado', 'Rabbet', 'Screws', 'Dowels', 'Pocket screws', 'Dovetails'])
    expect([pressed('Top'), pressed('Back'), pressed('Base'), pressed('Case joints')]).toEqual([['Stretchers'], ['Inset 1/4″'], ['Separate base'], ['Dado']])
    expect(places()).not.toContain('Notched sides are drawn plain until shapes come.')

    fireEvent.click(choice('Top', 'Solid top'))
    await settled()
    fireEvent.click(choice('Back', 'Full 1/2″'))
    await settled()
    fireEvent.click(choice('Base', 'Notched sides'))
    await settled()
    expect(alert()).toBeNull()
    expect(api.applyModelOps).toHaveBeenCalledTimes(3)
    expect(store().undoStack).toHaveLength(3)
    expect(choicesNow()).toMatchObject({ top: 'solid', back: 'full', base: 'notched' })
    expect([pressed('Top'), pressed('Back'), pressed('Base')]).toEqual([['Solid top'], ['Full 1/2″'], ['Notched sides']])
    expect(places()).toContain('Notched sides are drawn plain until shapes come.')
    noNaN()

    fireEvent.click(link('The inside'))
    expect(pick()).toEqual({ opening: { block: caseId, section: blockOf(m, caseId, 'case').root.id } })
    expect(title()).toBe('Inside')
  })

  it("the face frame card's joint is the whole face frame's", async () => {
    const { m, ff } = b18()
    await open(m)
    await picked({ block: ff })
    expect(title()).toBe('Face frame')
    expect(choices('Joint')).toEqual(['Pocket screws', 'Mortise and tenon', 'Loose tenons', 'Dowels'])
    expect(pressed('Joint')).toEqual(['Pocket screws'])
    expect(places()).toContain('Fixed to the case with glue and pocket screws from inside the case.')
    fireEvent.click(choice('Joint', 'Dowels'))
    await settled()
    expect(alert()).toBeNull()
    expect(pressed('Joint')).toEqual(['Dowels'])
    noNaN()
  })

  it('a face frame divider offers "Do the same in the other opening"', async () => {
    const m = cabinet('base_drawers_pair')
    const cab = must(readCabinet(m))
    const ffBlock = blockOf(m, cab.faceFrameId, 'frame')
    const upper = must(ffBlock.root.split?.sections.find((s) => s.split?.dir === 'mullions'))
    const mullion = must(upper.split?.dividers[0])
    await open(m)
    await picked({ part: mullion })
    expect(title()).toBe('Mullion · Face frame')
    expect(link('Do the same in the other opening')).toBeTruthy()
    // Its joint is the face frame's: the face frame's four, not a door rail's five.
    expect(choices('Joint')).toEqual(['Pocket screws', 'Mortise and tenon', 'Loose tenons', 'Dowels'])
    expect(within(card()).queryByText('See this joint up close')).toBeNull()
    noNaN()
  })
})

describe('the numbers column by block', () => {
  it("the numbers column shows the picked block's numbers and changes only that block's", async () => {
    const { m, ff, caseId, door } = b18()
    const { api, user } = await open(m)

    // Nothing picked: the cabinet's size, then the case's numbers.
    expect(headings()).toEqual(['Size', 'Case'])
    expect(labels()).toEqual(expect.arrayContaining(['Width', 'Height', 'Depth', 'Case stock']))
    expect(labels()).not.toContain('Stile width')

    await picked({ part: door.parts.stile_l })
    expect(headings()).toEqual(['Size', 'Door, lower'])
    expect(labels()).toEqual(expect.arrayContaining(['Stile width', 'Door thickness', 'Overlay']))
    expect(labels()).not.toContain('Case stock')
    expect(chip('Stile width').getAttribute('aria-label')).toBe('Stile width, 2 1/4″. Click to change.')

    // A name the face frame has too: the change is the door's, and the engine takes it.
    await type(user, 'Stile width', '2 1/2')
    await settled()
    expect(alert()).toBeNull()
    expect(api.applyModelOps.mock.calls[0][2]).toContainEqual(expect.objectContaining({ op: 'set_number', name: 'stile_w', block: door.id, value: 2.5 }))
    expect(must(findNumber(model(), door.id, 'stile_w')).value).toBe(2.5)
    expect(must(findNumber(model(), ff, 'stile_w')).value).toBe(1.5)
    expect(chip('Stile width').getAttribute('aria-label')).toBe('Stile width, 2 1/2″. Click to change.')

    // The face frame's stile: the face frame's numbers, its stile width as it was.
    await picked({ part: blockOf(m, ff, 'frame').parts.stile_l })
    expect(headings()).toEqual(['Size', 'Face frame'])
    expect(chip('Stile width').getAttribute('aria-label')).toBe('Stile width, 1 1/2″. Click to change.')
    await picked({ block: caseId })
    expect(headings()).toEqual(['Size', 'Case'])
    noNaN()
  })

  it("a pair's right door shows the left door's numbers", async () => {
    const m = cabinet('wall_pair')
    const cab = must(readCabinet(m))
    await open(m)
    await picked({ block: named(cab, 'Right door') })
    expect(headings()).toEqual(['Size', 'Left door'])
    expect(labels()).toEqual(expect.arrayContaining(['Stile width', 'Gap between the doors']))
  })

  it("a fixed shelf's thickness is on the shelf's card, not in the case's column", async () => {
    const plain = cabinet('wall_pair')
    const caseId = must(readCabinet(plain)).caseId
    const m = applied(plain, splitSection(plain, caseId, blockOf(plain, caseId, 'case').root.id, 'rails', 1, SHOP_DEFAULTS, seqIds('fix')))
    const shelf = must(blockOf(m, caseId, 'case').root.split?.dividers[0])
    await open(m)
    expect(headings()).toEqual(['Size', 'Case'])
    expect(labels()).not.toContain('Shelf thickness')

    await picked({ part: shelf })
    expect(title()).toBe('Shelf · Case')
    expect(within(card()).getByRole('button', { name: 'Shelf thickness, 3/4″. Click to change.' })).toBeTruthy()
    expect(headings()).toEqual(['Size', 'Case'])
    expect(labels()).not.toContain('Shelf thickness')
    noNaN()
  })
})

describe('Claude changes the cabinet', () => {
  it('Claude replaces the picked drawer: the pick falls back to the face frame and the changed toast shows', async () => {
    const { m, ff, front, upper } = b18()
    const { api } = await open(m)
    await picked({ block: front })
    expect(title()).toBe('Drawer · upper')
    const stored = must(api.docs.get(m.id))
    await api.serverEdit(setOpeningFill(stored, ff, upper.section, { kind: 'pair' }, builtInSources(SHOP_DEFAULTS), SHOP_DEFAULTS, seqIds('claude')))
    await waitFor(() => expect(pick()).toEqual({ block: ff }))
    expect(useScreenStore.getState().toast?.msg).toBe(REMOTE_TOAST)
    expect(title()).toBe('Face frame')
    expect(headings()).toEqual(['Size', 'Face frame'])
    noNaN()
  })
})

describe('hardware on a part of no door', () => {
  it('an item on the case has its facts and its block, with no distances and nothing to move it by', async () => {
    const { m: plain, caseId } = b18()
    const side = blockOf(plain, caseId, 'case').parts.side_l
    const placement: HardwarePlacement = {
      ...must(plain.hardware[0]),
      id: 'hwp_case_item',
      on: side,
      face: 'right',
      u: { from: 'min', dist: 2 },
      v: { from: 'min', dist: 10 },
      placed_by: null,
    }
    const m = applied(plain, [{ op: 'add_hardware', placement }])
    await open(m)
    await picked({ hw: placement.id })
    expect(title()).toBe('Concealed hinge · Case')
    expect(subs()[0]).toMatch(/^On the left side, /)
    expect(places().join(' ')).not.toMatch(/ from the /)
    expect(within(card()).getAllByRole('button').map((b) => b.textContent)).toEqual(['‹ Case'])
    fireEvent.click(link('‹ Case'))
    expect(pick()).toEqual({ block: caseId })
    noNaN()
  })
})

describe('the library entries How I build names', () => {
  // A library read that fails (final review M8): the screen says so, with Try again; an edit that takes
  // a door, hinge or slide from the library is refused in words, never made with the built-in one; an
  // edit that takes none goes ahead.
  it("a slide that can't be read says so, refuses the edits that need it in words, and is never the built-in one", async () => {
    const { m, ff, lower } = b18()
    const shop = { ...SHOP_DEFAULTS, drawers: { ...SHOP_DEFAULTS.drawers, slide: 'lib_hw_slide_under' } }
    // How I build is held until the Hardware shelf is made to fail, so the first read of the slide fails.
    let release = () => {}
    const shopWait = new Promise<void>((resolve) => (release = resolve))
    const { api } = await open(m, { shop, shopWait })
    const listed = must(api.listLibrary.getMockImplementation())
    let answers = false
    api.listLibrary.mockImplementation(async (shelf) =>
      shelf === 'hardware' && !answers ? Promise.reject(new Error('The library is not answering.')) : listed(shelf),
    )
    release()
    await waitFor(() => expect(api.listLibrary).toHaveBeenCalledWith('hardware'))
    const line = await within(side()).findByRole('status')
    expect(line.textContent).toBe("The library couldn't be read, so changes that take a door, a hinge or a slide from it are waiting. Try again")

    await picked({ opening: { block: ff, section: lower.section } })
    const drawer = choice('Holds', 'Drawer') as HTMLButtonElement
    expect(drawer.disabled).toBe(false) // never disabled with no words
    fireEvent.click(drawer)
    expect(alert()?.textContent).toContain("The library couldn't be read, and this takes a door, a hinge or a slide from it.")
    await settled()
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(now().openings.find((o) => o.section === lower.section)?.fill.kind).toBe('door')

    // Adding a rail takes nothing from the library: it goes ahead.
    fireEvent.click(within(card()).getByRole('button', { name: 'Add a rail' }))
    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    await act(() => store().undo())
    await settled()

    // The library answers: Try again reads it, the line goes, and the drawer rides on the undermount slide.
    answers = true
    fireEvent.click(within(line).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(within(side()).queryByRole('status')).toBeNull())
    await picked({ opening: { block: ff, section: lower.section } })
    fireEvent.click(choice('Holds', 'Drawer'))
    await settled()
    expect(now().openings.find((o) => o.section === lower.section)?.fill.kind).toBe('drawer')
    // Its box is the opening's 15 less the undermount slide's 5/16″ each side (the side-mount's 1/2″ would make it 14).
    const widths = now().blocks.filter((b) => b.type === 'drawer_box').map((b) => must(b.box).max[0] - must(b.box).min[0])
    expect(widths.sort((a, b) => a - b)).toEqual([14, 14.375])
    noNaN()
  })
})

describe('what a cabinet door keeps from build 1', () => {
  it("a hinge on a cabinet door has the hardware card, measured from its door, with nothing to move it by", async () => {
    const { m, door } = b18()
    const hinge = must(m.hardware.find((h) => h.on === door.parts.stile_l))
    await open(m)
    await picked({ hw: hinge.id })
    expect(title()).toBe('Concealed hinge · Door, lower')
    expect(subs()[0]).toBe('On the hinge stile, back face')
    expect(places()[0]).toMatch(/(up from the bottom|down from the top) of the door/)
    // The opening hangs it: its door's hinge side and size place it.
    expect(within(card()).queryByRole('button', { name: 'Take it off the door' })).toBeNull()
    fireEvent.click(link('‹ Door, lower'))
    expect(pick()).toEqual({ block: door.id })
    noNaN()
  })

  it("a cabinet door's rail opens up close with every size a number", async () => {
    const { m, door } = b18()
    await open(m)
    await picked({ part: door.parts.rail_top })
    fireEvent.click(within(card()).getByRole('button', { name: 'See this joint up close' }))
    expect(useScreenStore.getState().joint?.key).toBe('top')
    expect(title()).toBe('Top rail into the hinge stile')
    noNaN()
  })

  it("the strips on a cabinet door's panel stay when the door is hung on the other side", async () => {
    const { m, ff, door, lower } = b18()
    await open(m)
    const panel = must(m.boards.find((b) => b.id === must(door.root.fill?.kind === 'panel' ? door.root.fill.board : null)))
    const strips = () => card().querySelector('.stepper .cnt')?.textContent
    await picked({ part: panel.id })
    const was = Number(strips())
    fireEvent.click(within(card()).getByRole('button', { name: 'One more strip' }))
    await settled()
    expect(strips()).toBe(String(was + 1))

    await picked({ opening: { block: ff, section: lower.section } })
    fireEvent.click(choice('Hinged', 'Right'))
    await settled()
    await picked({ part: panel.id })
    expect(strips()).toBe(String(was + 1))
  })

  it("the door's card saves the door as a new style", async () => {
    const { m, door } = b18()
    const { api, user } = await open(m)
    await picked({ block: door.id })
    expect(link('This opening')).toBeTruthy()
    const name = within(card()).getByRole('textbox', { name: 'Name on the Doors shelf' })
    await user.clear(name)
    await user.paste('Shaker base door')
    fireEvent.click(link('Save this door as a new style'))
    await waitFor(() => expect(useScreenStore.getState().toast?.msg).toBe('Saved to the Doors shelf.'))
    expect(api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'doors', name: 'Shaker base door', model_id: m.id, block_id: door.id })
  })
})

// ── On a phone ───────────────────────────────────────────────────────────────

const PHONE = '(max-width: 767px)'
afterEach(() => {
  vi.restoreAllMocks()
})

describe('on a phone', () => {
  it('on the phone the cards have no controls', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === PHONE,
          media: query,
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    )
    const { m, ff, caseId, door, front, box, lower } = b18()
    const hinge = must(m.hardware.find((h) => h.on === door.parts.stile_l))
    await open(m)
    const picks: Pick[] = [
      null,
      { part: door.parts.stile_l },
      { part: door.parts.rail_top },
      { block: door.id },
      { block: ff },
      { block: caseId },
      { block: front },
      { block: box },
      { opening: { block: ff, section: lower.section } },
      { opening: { block: caseId, section: blockOf(m, caseId, 'case').root.id } },
      { part: blockOf(m, caseId, 'case').parts.side_l },
      { hw: hinge.id },
    ]
    for (const p of picks) {
      await picked(p)
      const buttons = within(card()).queryAllByRole('button').map((b) => b.textContent ?? '')
      // Only the first line's step up a block, which changes nothing.
      expect(buttons.every((t) => t.startsWith('‹ ')), `${JSON.stringify(p)}: ${buttons.join(', ')}`).toBe(true)
      expect(within(card()).queryByRole('combobox')).toBeNull()
      expect(within(card()).queryByRole('textbox')).toBeNull()
      expect(card().querySelector('[role="group"]'), JSON.stringify(p)).toBeNull()
    }
    noNaN()
  })
})
