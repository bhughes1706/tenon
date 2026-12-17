import { describe, it, expect } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { fitPanel, frameBlock, makeEmptyModel, removeSplit, seqIds, SHOP_DEFAULTS, splitSection } from '@tenon/core'
import type { Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { cutView } from '../model/cutView.js'
import { readDoor } from '../model/door.js'
import type { JointKind } from '../model/door.js'
import { jointAdds } from '../ui/RailCard.js'
import { jointKindOps, midRailsOps, panelOps, shapeNoteOps, speciesOps, throughOps } from '../model/doorOps.js'
import { parseIn, r32 } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { change, cutOf, SPECIES, starter, SWING } from './fixtures.js'
import { renderScreen } from './harness.js'

// The card for what is picked (digest §1.4, §2.16, §2.17, §4): the whole piece when nothing is,
// then a stile, a rail, a panel, the slab and the "shaped later" note. On the pocket door: the
// three-panel door from the Doors shelf, 42 × 80 × 1 3/4, two middle rails, three panels.

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const ID = 'mdl_three_panel_door'
const MID = 'sec_three_panel_1' // the door's root section: its split is the middle rails
const REMOVED = 'Removed: undo brings it back.'
const WHOLE_DOOR = 'Show the whole door'
const NOTE_PLACEHOLDER = 'Arched top rail, 1 1/2 in rise'
const ADD_NOTE = 'Add a “shaped later” note, for an arch or curve the drawing can’t show'

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = () => readDoor(model())!
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const heads = () => within(card()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const sub = () => card().querySelector('.sub')!.textContent
const place = () => card().querySelector('.place')?.textContent
const board = (id: string) => model().boards.find((b) => b.id === id)!
const pick = (id: string | null) => act(() => screenState().set({ pick: id ? { part: id } : null, noteEdit: false }))
const cutRow = (key: string) => {
  const m = model()
  return cutView(m, readDoor(m), cutOf(m), SPECIES, SWING).rows.find((r) => r.key === key)
}
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/)

async function open(m: Model = pocket(), heading = 'Pocket door') {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name: heading })
  return harness
}

// The posts the screen has sent settle (the server's answer lands).
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// The joint buttons, by their name (the label and what it adds).
const joint = (label: string) => within(card()).getByRole('button', { name: new RegExp(`^${label} (Adds|Through)`) })
const jointGrid = () => [...card().querySelectorAll('.jb')].map((b) => b.textContent)
const pressed = (group: string) =>
  within(within(card()).getByRole('group', { name: group }))
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)

// A panel equation, as the screen writes it: its tokens' values and its operators, joined, without
// the inch marks ("18 11/32 + 2 × 1/2 − 5/16 = 19 1/32").
const eqRow = (name: string) => within(card()).getByText(name, { selector: '.eqname' }).closest('.eqrow') as HTMLElement
const eqTokens = (name: string): string[] =>
  [...eqRow(name).querySelectorAll('.eq > *')].map((el) =>
    el.classList.contains('op')
      ? el.textContent!
      : el.querySelector('button')!.getAttribute('aria-label')!.replace(/^[^,]*, /, '').replace(/\. Click.*$/, ''),
  )
const eq = (name: string) => eqTokens(name).join(' ').replace(/″/g, '')
// ...and as numbers: inches or counts as they read, a percent without its sign
const values = (name: string): number[] =>
  eqTokens(name)
    .filter((t) => !/^[+−×=÷]$/.test(t))
    .map((t) => (t.endsWith('%') ? parseFloat(t) : parseIn(t)))

describe('nothing picked: the whole piece', () => {
  it('names the piece, its size and wood, where it started, and what to do', async () => {
    await open()
    expect(title()).toBe('Pocket door')
    expect(within(card()).queryByRole('button', { name: WHOLE_DOOR })).toBeNull()
    expect(sub()).toBe('42″ × 80″ × 1 3/4″, white oak. Started from the Three-panel door on the Doors shelf.')
    expect(place()).toBe('Click a part on the drawing, or a row below, to see its sizes and choices.')
    expect(heads()).toEqual(['Wood'])
    expect(within(card()).queryByText(ADD_NOTE)).toBeNull() // a note is a part's
    noNaN()
  })

  it('Wood is a select of the solid woods; Black Cherry changes the door’s wood and the panels’ blank', async () => {
    const { user, api } = await open()
    const wood = (await within(card()).findByRole('combobox', { name: 'Wood' })) as HTMLSelectElement
    await waitFor(() => expect([...wood.options].map((o) => o.textContent)).toEqual(['White Oak', 'Black Cherry']))
    expect(wood.value).toBe('spc_white_oak')

    const before = model()
    await user.selectOptions(wood, 'Black Cherry')
    expect(api.applyModelOps).toHaveBeenCalledWith(ID, expect.any(Number), speciesOps(before, 'spc_black_cherry'))
    expect(door().species).toBe('spc_black_cherry')
    expect(wood.value).toBe('spc_black_cherry')
    expect(sub()).toBe('42″ × 80″ × 1 3/4″, black cherry. Started from the Three-panel door on the Doors shelf.')
    // cherry moves less than oak, so the blank is wider (the strip's own words are Task 13's)
    expect(screenState().changed!.items).toEqual(['Panel: 19 5/32″ wide (was 19 1/32″)'])
    await settled()
  })

  it('a door that did not start from the shelf says only its size and wood', async () => {
    await open(starter('Three-panel door', { name: 'Pocket door' }))
    expect(sub()).toBe('42″ × 80″ × 1 3/4″, white oak.')
  })

  it('the slab door’s card is the same: its size and wood', async () => {
    await open(starter('Slab door', { fromLibraryId: 'lib_slab_door' }), 'Slab door')
    expect(title()).toBe('Slab door')
    expect(sub()).toBe('15″ × 30″ × 3/4″, black cherry. Started from the Slab door on the Doors shelf.')
    expect(heads()).toEqual(['Wood'])
  })

  it('the link goes back to it: Show the whole door unpicks', async () => {
    const { user } = await open()
    await pick('brd_three_panel_1')
    await user.click(within(card()).getByRole('button', { name: WHOLE_DOOR }))
    expect(screenState().pick).toBeNull()
    expect(title()).toBe('Pocket door')
  })
})

describe('a stile', () => {
  it('the left stile: its wood and stock, where it runs, and a note to add', async () => {
    await open()
    await pick('brd_three_panel_1')
    expect(title()).toBe('Left stile')
    expect(sub()).toBe('White oak, 1 3/4″ thick')
    expect(place()).toBe('Runs the full height of the door on the left. The right stile mirrors it.')
    expect(within(card()).getByRole('button', { name: WHOLE_DOOR })).toBeTruthy()
    expect(heads()).toEqual([]) // a stile has no choices
    expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
  })

  it('the right stile mirrors it', async () => {
    await open()
    await pick('brd_three_panel_2')
    expect(title()).toBe('Right stile')
    expect(place()).toBe('Mirrors the left stile. Change either one and both change.')
  })
})

describe('a rail', () => {
  it('the top rail: both ends, five joints with what each adds, the one it has pressed', async () => {
    await open()
    await pick('brd_three_panel_3')
    expect(title()).toBe('Top rail')
    expect(sub()).toBe('White oak, 1 3/4″ thick')
    expect(place()).toBe('Runs between the stiles, at the top of the door.')
    expect(heads()).toEqual(['Both ends'])
    expect(jointGrid()).toEqual([
      'Tenon Adds 3″ at each end',
      'Double tenons Adds 3″ at each end',
      'Stub tenon Adds 1/2″, the groove depth',
      'Loose tenon Adds nothing; a separate tenon',
      'Butt joint Adds nothing; needs screws or dowels',
    ])
    expect(joint('Tenon').getAttribute('aria-pressed')).toBe('true')
    expect(joint('Stub tenon').getAttribute('aria-pressed')).toBe('false')
    expect(within(card()).getByRole('button', { name: 'See this joint up close' })).toBeTruthy()
    expect(within(card()).queryByRole('button', { name: 'One more middle rail' })).toBeNull()
    noNaN()
  })

  it('the bottom rail is a double tenon; a through door says what through adds', async () => {
    const m = pocket()
    await open(change(m, throughOps(m, readDoor(m)!, true)))
    await pick('brd_three_panel_4')
    expect(place()).toBe('Runs between the stiles, at the bottom of the door.')
    expect(joint('Double tenons').getAttribute('aria-pressed')).toBe('true')
    expect(jointGrid().slice(0, 2)).toEqual(['Tenon Through: adds 5″ at each end', 'Double tenons Through: adds 5″ at each end'])
  })

  it('Stub tenon: one batch, the top rail 33 long, the strip says so, and the joint opens up close', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_3')
    const before = model()
    const undos = store().undoStack.length
    await user.click(joint('Stub tenon'))

    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(api.applyModelOps.mock.calls[0][0]).toBe(ID)
    expect(store().undoStack).toHaveLength(undos + 1)
    expect(model().joints).toEqual(change(before, jointKindOps(before, readDoor(before)!, 'top', 'stub')).joints)
    expect(door().groups.find((r) => r.key === 'top')!.kind).toBe('stub')
    expect(cutRow('railTop')!.l).toBe(33)
    expect(screenState().changed!.items).toContain('Top rail: 33″ long (was 38″)')
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    // the close-up's card stands in for the rail's while it is open
    expect(title()).toBe('Top rail into the left stile')
    expect(pressed('Joint')).toEqual(['Stub'])
    await settled()
  })

  it('the current joint only opens the close-up: no batch, no undo step', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_4')
    await user.click(joint('Double tenons'))
    expect(screenState().joint).toEqual({ key: 'bottom', yaw: -32, pitch: 22 })
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(store().undoStack).toHaveLength(0)
  })

  it('“See this joint up close” opens that rail’s close-up without a batch', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_4')
    await user.click(within(card()).getByRole('button', { name: 'See this joint up close' }))
    expect(screenState().joint?.key).toBe('bottom')
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('a joint the engine refuses leaves the door as it was, the refusal on Tenon length, and the close-up shut', async () => {
    // every rail butt-jointed, the tenon length set longer than the stile: a tenon on any rail is too long
    let m = pocket()
    for (const key of ['top', 'bottom', MID]) m = change(m, jointKindOps(m, readDoor(m)!, key, 'butt'))
    m = change(m, [{ op: 'set_number', name: 'tenon_len', value: 6 }])
    const { user, api } = await open(m)
    await pick('brd_three_panel_3')
    const before = model()
    await user.click(joint('Tenon'))

    expect(store().refusal!.ruleErrors[0].code).toBe('RULE_TENON_TOO_LONG')
    expect(screenState().refusalKey).toBe('tenon_len')
    expect(screenState().joint).toBeNull()
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(joint('Butt joint').getAttribute('aria-pressed')).toBe('true')
  })

  it('a door with no tenon numbers: the tenon’s size is what choosing it gives, a 1 5/16″ tenon', async () => {
    const { user } = await open(starter('Shaker cabinet door'), 'Shaker cabinet door')
    await pick('brd_shaker_3')
    expect(joint('Stub tenon').getAttribute('aria-pressed')).toBe('true')
    expect(jointGrid()[0]).toBe('Tenon Adds 1 5/16″ at each end')
    expect(jointGrid()[2]).toBe('Stub tenon Adds 3/8″, the groove depth')
    await user.click(joint('Tenon'))
    expect(door().nums.tenon_len).toBe(1.3125)
    // the joint opened up close: its card's Tenon says the same
    const tenon = within(within(card()).getByRole('group', { name: 'Joint' })).getByRole('button', { name: 'Tenon' })
    expect(tenon.getAttribute('title')).toBe('Adds 1 5/16″ at each end')
    noNaN()
    await settled()
  })

  it('a middle rail has the divider card: how many here, its width, spacing, joint and remove', async () => {
    await open()
    await pick('brd_three_panel_7')
    expect(title()).toBe('Intermediate rail')
    expect(heads()).toEqual(['Joint'])
    expect(place()).toBe('2 middle rails, spaced evenly between the bottom and top rails.')
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 2' })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: 'One fewer middle rail here' })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: 'One more middle rail here' })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: 'Middle rail width, 5″. Click to change.' })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: 'Remove these 2 middle rails' })).toBeTruthy()
    expect(jointGrid()[0]).toBe('Tenon Adds 3″ at each end')
    expect(within(card()).getByRole('button', { name: 'See this joint up close' })).toBeTruthy()

    await pick('brd_three_panel_6')
    expect(title()).toBe('Lock rail')
    expect(place()).toBe('2 middle rails, spaced evenly between the bottom and top rails.')
  })

  it('+ makes three middle rails, and the card counts them', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_6')
    await user.click(within(card()).getByRole('button', { name: 'One more middle rail here' }))
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(door().groups.find((r) => r.key === MID)!.ids).toHaveLength(3)
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 3' })).toBeTruthy()
    expect(place()).toContain('3 middle rails, spaced evenly')
    // the column's own row says the same
    expect(within(screen.getByRole('complementary', { name: 'Your numbers' })).getByRole('button', { name: 'Middle rails, 3. Click to change.' })).toBeTruthy()
    await settled()
  })

  it('− at one middle rail removes it: the toast, one panel, and the card goes back to the door', async () => {
    const { user } = await open()
    await pick('brd_three_panel_6')
    const fewer = () => within(card()).getByRole('button', { name: 'One fewer middle rail here' })
    await user.click(fewer())
    expect(door().groups.find((r) => r.key === MID)!.ids).toHaveLength(1)
    await user.click(fewer())
    await waitFor(() => expect(screenState().toast?.msg).toBe(REMOVED))
    expect(door().groups.some((r) => r.key === MID)).toBe(false)
    expect(door().panels).toHaveLength(1)
    expect(screenState().pick).toBeNull() // the picked rail is gone
    expect(title()).toBe('Pocket door')
    await settled()
  })

  it('another writer takes the picked rail away: the card is the whole door’s, with no error', async () => {
    const { api } = await open()
    await pick('brd_three_panel_7')
    const doc = api.docs.get(ID)!
    await api.serverEdit(midRailsOps(doc, 1, SHOP_DEFAULTS, seqIds('t'))) // takes the second rail away
    expect(screenState().pick).toBeNull()
    expect(title()).toBe('Pocket door')
  })
})

// Final review R64 and R67: what a joint adds is said for each end from the joint the engine lays out
// there, in the cut list's words: "at each end" only when the two ends are alike. Layout A on the
// pocket door (its middle rails taken out, one mullion), then a rail in each column: each rail goes
// from a stile (the door's 3″ tenon) into the mullion (the split's 2 3/8″ divider tenon).
describe('what a joint adds, end by end (R64, R67)', () => {
  const BLOCK = 'blk_three_panel_1'
  const columns = (m: Model): string[] => frameBlock(m)!.root.split!.sections.map((s) => s.id)
  const layoutA = (m: Model): Model => {
    const ids = seqIds('r67')
    const one = change(m, removeSplit(m, BLOCK, MID))
    const mulled = change(one, splitSection(one, BLOCK, MID, 'mullions', 1, SHOP_DEFAULTS, ids))
    const left = change(mulled, splitSection(mulled, BLOCK, columns(mulled)[0], 'rails', 1, SHOP_DEFAULTS, ids))
    return change(left, splitSection(left, BLOCK, columns(left)[1], 'rails', 1, SHOP_DEFAULTS, ids))
  }
  const nested = layoutA(pocket())
  const d = readDoor(nested)!
  const group = (key: string) => d.groups.find((g) => g.key === key)!
  const [leftKey, rightKey] = columns(nested)
  const adds = (m: Model, key: string, kind: JointKind) => jointAdds(m, readDoor(m)!, kind, readDoor(m)!.groups.find((g) => g.key === key)!)

  it('a rail from a stile into the mullion says each end, named by the part it goes into, at core’s lengths', () => {
    expect(jointAdds(nested, d, 'mt', group(leftKey))).toBe('At the stile end, adds 3″; at the mullion end, adds 2 3/8″')
    expect(jointAdds(nested, d, 'twin', group(leftKey))).toBe('At the stile end, adds 3″; at the mullion end, adds 2 3/8″')
    expect(jointAdds(nested, d, 'mt', group(rightKey))).toBe('At the mullion end, adds 2 3/8″; at the stile end, adds 3″')
    // the other kinds say what they said
    expect(jointAdds(nested, d, 'loose', group(leftKey))).toBe('Adds nothing; a separate tenon')
    expect(jointAdds(nested, d, 'butt', group(leftKey))).toBe('Adds nothing; needs screws or dowels')
  })

  it('through goes through the stile only: the mullion end stays blind', () => {
    const through = change(nested, throughOps(nested, readDoor(nested)!, true))
    expect(adds(through, leftKey, 'mt')).toBe('At the stile end, through: adds 5″; at the mullion end, adds 2 3/8″')
    expect(adds(through, 'top', 'mt')).toBe('Through: adds 5″ at each end')
  })

  it('a plain rail, both ends into the stiles, keeps "at each end"; so does the mullion, both ends into rails', () => {
    expect(jointAdds(nested, d, 'mt', group('top'))).toBe('Adds 3″ at each end')
    expect(jointAdds(nested, d, 'twin', group('bottom'))).toBe('Adds 3″ at each end')
    expect(jointAdds(nested, d, 'mt', group(MID))).toBe('Adds 2 3/8″ at each end')
    const plain = pocket()
    expect(adds(plain, 'top', 'mt')).toBe('Adds 3″ at each end')
    expect(adds(plain, MID, 'mt')).toBe('Adds 3″ at each end')
  })

  it('the divider card shows it: the left column’s rail', async () => {
    await open(nested)
    await pick(group(leftKey).ids[0])
    expect(jointGrid()[0]).toBe('Tenon At the stile end, adds 3″; at the mullion end, adds 2 3/8″')
    expect(jointGrid()[2]).toBe('Stub tenon Adds 1/2″, the groove depth')
    noNaN()
  })
})

describe('a panel', () => {
  const panel = () => board('brd_three_panel_8')
  const fit = () => fitPanel(panel(), SPECIES[panel().species], SWING)

  it('stock, when it is cut, the grain, strips, and the blank for each panel', async () => {
    await open()
    await pick('brd_three_panel_8')
    expect(title()).toBe('Panel, bottom section')
    expect(sub()).toBe('White oak, 1/2″ thick, flat-sawn')
    expect(place()).toBe('Fills the space between the rails and sits in the grooves.')
    expect(heads()).toEqual(['Divide this panel', 'Holds', 'Stock', 'Cut when the stock is', 'Grain runs', 'Glued from', 'Blank for each panel'])
    expect(pressed('How the panel stock is sawn')).toEqual(['Flat-sawn'])
    expect(pressed('How damp the stock is when you cut the panels')).toEqual(['Dry'])
    expect(pressed('Which way the panel grain runs')).toEqual(['Across the door'])
    expect(within(card()).getByRole('button', { name: 'One fewer strip' })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: 'One more strip' })).toBeTruthy()
    expect(card().querySelector('.cnt')!.textContent).toBe('4')
    expect(card().querySelector('.stepper')!.textContent).toBe('−4strips+')
    expect(within(card()).getAllByText(/./, { selector: '.eqname' }).map((e) => e.textContent)).toEqual([
      'Across the grain',
      'Along the grain',
      'Movement',
    ])
    noNaN()
  })

  it('the equations are the engine’s numbers, and the across-the-grain ones add up (run.cjs #64)', async () => {
    await open()
    await pick('brd_three_panel_8')
    expect(eq('Across the grain')).toBe('18 11/32 + 2 × 1/2 − 5/16 = 19 1/32')
    expect(eq('Along the grain')).toBe('32 + 2 × 1/2 − 1/8 = 32 7/8')
    expect(eq('Movement')).toBe('18 11/32 × 10.5% ÷ 30 × 4% = 5/16')

    // the five across-grain numbers, read back from the screen: n0 + n1 × n2 − n3 = n4
    const [n0, n1, n2, n3, n4] = values('Across the grain')
    expect(n0 + n1 * n2 - n3).toBeCloseTo(n4, 9)
    // ...and they are fitPanel's: the opening to 1/32, the groove, the movement and the blank
    const f = fit()
    expect([n0, n1, n2, n3, n4]).toEqual([r32(panel().dims.w), 2, f.grooveDepth, f.movement, f.w])

    // the along-the-grain and movement sums add up as written too, to fitPanel's blank and movement
    const [a0, a1, a2, a3, a4] = values('Along the grain')
    expect(a0 + a1 * a2 - a3).toBeCloseTo(a4, 9)
    expect(a4).toBe(f.l)
    const [opening, pct, saturation, swing, moved] = values('Movement')
    expect(Math.ceil((((opening * pct) / 100) / saturation) * swing * 16 - 1e-9) / 16).toBe(moved)
    expect([pct, saturation, swing, moved]).toEqual([10.5, 30, 4, f.movement])
  })

  it('the equations’ captions: what each number is, and the blank at the end', async () => {
    await open()
    await pick('brd_three_panel_8')
    const captions = (name: string) => [...eqRow(name).querySelectorAll('.tok small')].map((s) => s.textContent)
    expect(captions('Across the grain')).toEqual(['opening height', '', 'groove depth', 'movement', 'blank'])
    expect(captions('Along the grain')).toEqual(['opening width', '', 'groove depth', '1/16″ at each end', 'blank'])
    expect(captions('Movement')).toEqual(['across the grain', 'shrinkage', '', 'swing', 'rounded up to 1/16″'])
  })

  it('only the groove depth is yours; the other numbers are inert here', async () => {
    const { user } = await open()
    await pick('brd_three_panel_8')
    const row = eqRow('Across the grain')
    const buttons = [...row.querySelectorAll('button')]
    expect(buttons.filter((b) => !b.disabled).map((b) => b.getAttribute('aria-label'))).toEqual([
      'groove depth, 1/2″. Click to change.',
    ])
    expect(buttons.filter((b) => b.disabled)).toHaveLength(4) // opening, 2, movement, the blank
    await user.click(within(row).getByRole('button', { name: 'groove depth, 1/2″. Click to change.' }))
    expect(screenState().editing).toEqual({ key: 'groove_d', src: 'col' })
  })

  it('Quartersawn: it moves less, 3/16, and the blank is wider', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_8')
    const before = model()
    await user.click(within(card()).getByRole('button', { name: 'Quartersawn' }))
    expect(api.applyModelOps).toHaveBeenCalledWith(
      ID,
      expect.any(Number),
      panelOps(before, readDoor(before)!, { sawn: 'quarter' }),
    )
    expect(panel().sawn).toBe('quarter')
    expect(sub()).toBe('White oak, 1/2″ thick, quartersawn')
    expect(pressed('How the panel stock is sawn')).toEqual(['Quartersawn'])
    expect(eq('Movement')).toBe('18 11/32 × 5.6% ÷ 30 × 4% = 3/16')
    expect(eq('Across the grain')).toBe('18 11/32 + 2 × 1/2 − 3/16 = 19 5/32')
    expect(fit().movement).toBe(3 / 16)
    await settled()
  })

  it('Cut when the stock is: in between halves the movement; humid drops the − and says so', async () => {
    const { user } = await open()
    await pick('brd_three_panel_8')
    const cutAt = (name: string) => user.click(within(card()).getByRole('button', { name }))

    await cutAt('In between')
    expect(panel().panel_fit!.cut_at).toBe('mid')
    expect(eq('Across the grain')).toBe('18 11/32 + 2 × 1/2 − 5/16 ÷ 2 = 19 3/16')
    expect(eqTokens('Across the grain').filter((t) => t === '÷')).toHaveLength(1)
    expect(within(eqRow('Across the grain')).getByText('cut in between')).toBeTruthy()
    expect(place()).toBe('Fills the space between the rails and sits in the grooves.')
    expect(card().textContent).toContain('Sized for stock cut in between dry and humid. At its widest it just fills both grooves.')

    await cutAt('Humid')
    expect(panel().panel_fit!.cut_at).toBe('humid')
    expect(eq('Across the grain')).toBe('18 11/32 + 2 × 1/2 = 19 11/32')
    expect(eqTokens('Across the grain')).not.toContain('−')
    expect(card().textContent).toContain('Sized for stock cut humid, as in a summer shop. At its widest it just fills both grooves.')
    expect(pressed('How damp the stock is when you cut the panels')).toEqual(['Humid'])
    // the movement's own equation does not change with how the stock is cut
    expect(eq('Movement')).toBe('18 11/32 × 10.5% ÷ 30 × 4% = 5/16')

    await cutAt('Dry')
    expect(card().textContent).toContain('Sized for stock cut dry, as in a heated shop in winter.')
    await settled()
  })

  it('the bearing line: green and pinned at mid-height, with what an unpinned panel leaves', async () => {
    await open()
    await pick('brd_three_panel_8')
    const line = card().querySelector('p.ok')!
    expect(line.textContent).toBe(
      'At its driest it still sits 11/32″ into each groove. Pin it at mid-height through each stile: unpinned, it could drop and leave 3/16″ in the top groove.',
    )
    expect(card().querySelector('p.warn')).toBeNull()
  })

  it('a groove too shallow for the panel to hold turns the line orange, and says what to try', async () => {
    const m = change(pocket(), [{ op: 'set_number', name: 'groove_d', value: 3 / 8 }])
    await open(m)
    await pick('brd_three_panel_8')
    const line = card().querySelector('p.warn')!
    expect(line.textContent).toBe(
      'At its driest it sits 7/32″ into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels. Pin it at mid-height through each stile: unpinned, it could drop and leave 1/16″ in the top groove.',
    )
    expect(card().querySelector('p.ok')).toBeNull()
  })

  it('Grain runs up and down: the opening swaps, and there is nothing to unpin', async () => {
    const { user } = await open()
    await pick('brd_three_panel_8')
    await user.click(within(card()).getByRole('button', { name: 'Up and down' }))
    expect(pressed('Which way the panel grain runs')).toEqual(['Up and down'])
    expect(fit().crossGrainVertical).toBe(false)
    expect(eqTokens('Across the grain')[0]).toBe('32″')
    expect(within(eqRow('Across the grain')).getByText('opening width')).toBeTruthy()
    expect(within(eqRow('Along the grain')).getByText('opening height')).toBeTruthy()
    // every number is still fitPanel's
    const f = fit()
    const across = f.crossGrainAxis!
    const result = (name: string) => parseIn(eqTokens(name).slice(-1)[0])
    expect(result('Across the grain')).toBe(f[across])
    expect(result('Along the grain')).toBe(f[across === 'w' ? 'l' : 'w'])
    expect(card().querySelector('p.ok, p.warn')!.textContent).not.toContain('Pin it at mid-height')
    noNaN()
    await settled()
  })

  it('Glued from: + and − step the strips', async () => {
    const { user } = await open()
    await pick('brd_three_panel_8')
    await user.click(within(card()).getByRole('button', { name: 'One more strip' }))
    expect(panel().glue_up?.strips).toBe(5)
    expect(card().querySelector('.cnt')!.textContent).toBe('5')
    await user.click(within(card()).getByRole('button', { name: 'One fewer strip' }))
    await user.click(within(card()).getByRole('button', { name: 'One fewer strip' }))
    expect(panel().glue_up?.strips).toBe(3)
    await settled()
  })

  it('a choice the panel already has sends nothing', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_8')
    await user.click(within(card()).getByRole('button', { name: 'Flat-sawn' }))
    await user.click(within(card()).getByRole('button', { name: 'Dry' }))
    await user.click(within(card()).getByRole('button', { name: 'Across the door' }))
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(store().undoStack).toHaveLength(0)
  })

  it('four undos put back the grain, how it is cut and how it is sawn (run.cjs #65–69)', async () => {
    const { user } = await open()
    await pick('brd_three_panel_8')
    const button = (name: string) => within(card()).getByRole('button', { name })
    await user.click(button('Quartersawn'))
    await user.click(button('Humid'))
    await user.click(button('Up and down'))
    await user.click(button('One more strip'))
    expect(panel().sawn).toBe('quarter')
    expect(panel().panel_fit!.cut_at).toBe('humid')
    expect(fit().crossGrainVertical).toBe(false)
    expect(panel().glue_up?.strips).toBe(5)
    expect(store().undoStack).toHaveLength(4)

    for (let i = 0; i < 4; i++) {
      await act(async () => {
        await store().undo()
      })
    }
    await settled()
    pick('brd_three_panel_8')
    expect(panel().sawn).toBe('flat')
    expect(panel().panel_fit!.cut_at).toBe('dry')
    expect(fit().crossGrainVertical).toBe(true)
    expect(panel().glue_up?.strips).toBe(4)
    expect(pressed('How the panel stock is sawn')).toEqual(['Flat-sawn'])
    expect(pressed('How damp the stock is when you cut the panels')).toEqual(['Dry'])
    expect(pressed('Which way the panel grain runs')).toEqual(['Across the door'])
  })

  it('another panel: the same card, and the choices go to every panel', async () => {
    const { user } = await open()
    await pick('brd_three_panel_9')
    expect(title()).toBe('Panel, middle section')
    expect(place()).toBe('Fills the space between the rails and sits in the grooves.')
    await user.click(within(card()).getByRole('button', { name: 'Quartersawn' }))
    expect(panel().sawn).toBe('quarter')
    expect(board('brd_three_panel_9').sawn).toBe('quarter')
    expect(board('brd_three_panel_10').sawn).toBe('quarter')
    await settled()
  })
})

describe('the slab', () => {
  const slabDoor = () => starter('Slab door', { fromLibraryId: 'lib_slab_door' })
  const strips = () => board('brd_slab_1').glue_up?.strips

  it('the “Door”: its wood and thickness, what it is, and the strips', async () => {
    await open(slabDoor(), 'Slab door')
    await pick('brd_slab_1')
    expect(title()).toBe('Door')
    expect(sub()).toBe('Black cherry, 3/4″ thick')
    expect(place()).toBe('One glued-up board the size of the whole door.')
    expect(heads()).toEqual(['Glued from'])
    expect(card().querySelector('.cnt')!.textContent).toBe('3')
    expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
  })

  it('+ and − step the strips between 1 and 12 and do nothing at the ends', async () => {
    const { user, api } = await open(slabDoor(), 'Slab door')
    await pick('brd_slab_1')
    const more = () => within(card()).getByRole('button', { name: 'One more strip' })
    const fewer = () => within(card()).getByRole('button', { name: 'One fewer strip' })

    await user.click(more())
    expect(strips()).toBe(4)
    for (let i = 0; i < 8; i++) await user.click(more())
    expect(strips()).toBe(12)
    expect(card().querySelector('.cnt')!.textContent).toBe('12')
    const posts = api.applyModelOps.mock.calls.length
    const steps = store().undoStack.length
    await user.click(more())
    expect(strips()).toBe(12)
    expect(store().undoStack).toHaveLength(steps)
    expect(api.applyModelOps.mock.calls.length).toBe(posts)
    expect(screen.queryByRole('alert')).toBeNull()

    for (let i = 0; i < 11; i++) await user.click(fewer())
    expect(strips() ?? 1).toBe(1)
    const after = store().undoStack.length
    await user.click(fewer())
    expect(strips() ?? 1).toBe(1)
    expect(store().undoStack).toHaveLength(after)
    expect(screen.queryByRole('alert')).toBeNull()
    await settled()
  })
})

describe('a “shaped later” note', () => {
  const noteOf = (id: string) => board(id).shape_note
  const add = (user: ReturnType<typeof renderScreen>['user']) =>
    user.click(within(card()).getByRole('button', { name: ADD_NOTE }))
  const input = () => within(card()).getByRole('textbox', { name: 'Shaped later note' }) as HTMLInputElement

  it('is added with a link, an input with its hint, and Save note', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_3')
    await add(user)
    expect(screenState().noteEdit).toBe(true)
    expect(within(card()).queryByRole('button', { name: ADD_NOTE })).toBeNull()
    expect(input().placeholder).toBe(NOTE_PLACEHOLDER)
    expect(document.activeElement).toBe(input())

    const before = model()
    await user.type(input(), '  Arched, 1 1/2 rise ')
    await user.click(within(card()).getByRole('button', { name: 'Save note' }))
    expect(api.applyModelOps).toHaveBeenCalledWith(ID, expect.any(Number), shapeNoteOps(readDoor(before)!, 'brd_three_panel_3', 'Arched, 1 1/2 rise'))
    expect(noteOf('brd_three_panel_3')).toBe('Arched, 1 1/2 rise')
    expect(screenState().noteEdit).toBe(false)
    expect(within(card()).queryByRole('textbox')).toBeNull()
    expect(card().querySelector('.noteline')!.textContent).toBe('Shaped later: Arched, 1 1/2 riseChangeRemove')
    expect(within(card()).getByRole('button', { name: 'Change' })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: 'Remove' })).toBeTruthy()
    expect(within(card()).queryByRole('button', { name: ADD_NOTE })).toBeNull()
    await settled()
  })

  it('Enter saves; Change starts from the note; Remove takes it away, as one step each', async () => {
    const { user } = await open()
    await pick('brd_three_panel_1')
    await add(user)
    await user.type(input(), 'Cove the inside edge{Enter}')
    expect(noteOf('brd_three_panel_1')).toBe('Cove the inside edge')
    expect(store().undoStack).toHaveLength(1)

    await user.click(within(card()).getByRole('button', { name: 'Change' }))
    expect(input().value).toBe('Cove the inside edge')
    await user.clear(input())
    await user.type(input(), 'Bead the inside edge{Enter}')
    expect(noteOf('brd_three_panel_1')).toBe('Bead the inside edge')
    expect(store().undoStack).toHaveLength(2)

    await user.click(within(card()).getByRole('button', { name: 'Remove' }))
    expect(noteOf('brd_three_panel_1')).toBeNull()
    expect(store().undoStack).toHaveLength(3)
    expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
    await settled()
  })

  it('a blank note, or the one already there, only closes the editor', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_3')
    await add(user)
    await user.type(input(), '   {Enter}')
    expect(screenState().noteEdit).toBe(false)
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
  })

  it('Escape closes the editor through the screen’s one handler, without saving', async () => {
    const { user, api } = await open()
    await pick('brd_three_panel_3')
    await add(user)
    await user.type(input(), 'half a thought')
    const prevented = !fireEvent.keyDown(input(), { key: 'Escape' }) // the screen handled it: it called preventDefault
    expect(prevented).toBe(true)
    expect(screenState().noteEdit).toBe(false)
    expect(within(card()).queryByRole('textbox')).toBeNull()
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
  })

  it('on the second middle rail it is saved on that rail alone: the rails are separate boards', async () => {
    const { user } = await open()
    await pick('brd_three_panel_7')
    await add(user)
    await user.type(input(), 'Arched{Enter}')
    expect(noteOf('brd_three_panel_7')).toBe('Arched')
    expect(noteOf('brd_three_panel_6')).toBeNull()
    expect(card().querySelector('.noteline')!.textContent).toContain('Shaped later: Arched')
    await pick('brd_three_panel_6')
    expect(card().textContent).not.toContain('Shaped later: Arched')
    expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
    await settled()
  })

  it('a panel, a rail and the slab all take one; hardware and the whole piece do not', async () => {
    await open()
    for (const id of ['brd_three_panel_8', 'brd_three_panel_4', 'brd_three_panel_2']) {
      await pick(id)
      expect(within(card()).getByRole('button', { name: ADD_NOTE })).toBeTruthy()
    }
    await pick(null)
    expect(within(card()).queryByRole('button', { name: ADD_NOTE })).toBeNull()
  })
})

describe('a model that is not a door (Review Focus 1)', () => {
  const plank = (id: string, name: string, l: number, y: number) => ({
    op: 'add_board',
    board: { id, name, dims: { l, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, y, 0], rot: [0, 0, 0] } },
  })
  const planks = (): Model => ({
    ...change(makeEmptyModel('mdl_planks', 'Two planks'), [plank('brd_a', 'Plank A', 24, 0), plank('brd_b', 'Plank B', 18, 10)]),
    doc_version: 1,
  })

  it('two free boards: the card names the piece, then the board picked, and never throws', async () => {
    const { user } = await open(planks(), 'Two planks')
    expect(title()).toBe('Two planks')
    expect(heads()).toEqual([])
    expect(place()).toBe('Click a part on the drawing, or a row below, to see its sizes and choices.')
    await pick('brd_a')
    expect(title()).toBe('Plank A')
    expect(sub()).toBe('White oak, 24″ × 5 1/2″ × 3/4″')
    expect(place()).toBeUndefined() // a board is picked: no hint to pick one
    expect(within(card()).queryByRole('button', { name: 'See this joint up close' })).toBeNull()
    expect(within(card()).queryByRole('button', { name: ADD_NOTE })).toBeNull() // notes are a door's
    await user.click(within(card()).getByRole('button', { name: 'Show the whole piece' }))
    expect(title()).toBe('Two planks')
    noNaN()
  })

  it('an empty piece: just its name', async () => {
    await open(makeEmptyModel('mdl_empty', 'Nothing yet'), 'Nothing yet')
    expect(title()).toBe('Nothing yet')
    expect(card().querySelector('.sub')).toBeNull()
    noNaN()
  })
})
