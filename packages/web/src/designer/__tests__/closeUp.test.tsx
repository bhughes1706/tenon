import { describe, it, expect } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { frameBlock, removeSplit, seqIds, SHOP_DEFAULTS, splitSection } from '@tenon/core'
import type { Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readDoor } from '../model/door.js'
import { haunchOps, haunchRefusal, jointKindOps, throughOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { leaveCloseUp, openJoint, unpick } from '../ui/transitions.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// The joint close-up (digest §3; run.cjs #192–231, D§9.6): the ways in, the joint bar, the
// steppers on the drawing, the close-up's card with its joint choices, Blind or Through and the
// facts, its modes and views, the next joint, and the ways out. On the pocket door: the
// three-panel door from the Doors shelf, 42 × 80 × 1 3/4, two middle rails, a 3″ tenon on the top
// rail, double tenons on the bottom, a 1/2″ groove 1/2″ deep. Pressing a tray item also leaves the
// close-up; the tray is Task 15's, and its test is there.

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const ID = 'mdl_three_panel_door'
const MID = 'sec_three_panel_1' // the door's root section: its split is the middle rails
const TOP_TITLE = 'Top rail into the left stile'
const CLOSE_UP = 'Close-up of the top rail into the left stile. Drag to turn it.'
const DOOR_DRAWING = 'Drawing of the pocket door. Drag to turn it; click a part to pick it.'
const HINT = 'Drag to turn the joint. Dashed lines are hidden edges.'
const SUB = 'White oak, 1 3/4″ stock. The right end is the same, mirrored.'
const PLACE = 'Step the sizes on the drawing 1/16″ at a time with − and +, or click a number to type it.'
const STEPPERS = ['Tenon length, all rails', 'Tenon thickness, all rails', 'Haunch width', 'Groove depth', 'Groove width', 'Panel thickness']

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = () => readDoor(model())!
const stage = () => screen.getByRole('region', { name: 'The door' })
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const card = () => side().querySelector<HTMLElement>('.card')!
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const heads = () => within(card()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const sub = () => card().querySelector('.sub')!.textContent
const place = () => card().querySelector('.place')?.textContent
const hint = () => stage().querySelector('.hint')!.textContent
const faces = () => [...stage().querySelectorAll('svg path[data-axis]')]
const dashed = () => [...stage().querySelectorAll('path[stroke-dasharray="5 4"]')]
const row = (label: string) => within(column()).getByText(label, { selector: '.nlab' }).closest('.nrow')!
const colChip = (label: string) => within(column()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) })
// The sizes on the drawing, by what each says: "Tenon length, 3″. Click to change."
const labels = () =>
  within(stage())
    .queryAllByRole('button', { name: /\. Click to (change|see where it comes from)\.$/ })
    .map((b) => b.getAttribute('aria-label'))
const label = (name: string) => within(stage()).getByRole('button', { name })
const steppers = () => [...stage().querySelectorAll<HTMLElement>('.lstep')]
const stepper = (name: string) => steppers().find((s) => s.querySelector('.lname')!.textContent === name)
const step = (name: string, dir: 'smaller' | 'bigger') =>
  within(stepper(name)!).getByRole('button', { name: new RegExp(`1/16″ ${dir}$`) })
const bar = () => stage().querySelector<HTMLElement>('.jbar')
const barButton = (name: string) => within(bar()!).getByRole('button', { name })
const pressed = (within_: HTMLElement, group: string) =>
  within(within(within_).getByRole('group', { name: group }))
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)
const facts = () =>
  [...card().querySelectorAll('.fact')].map((f) => ({
    k: f.querySelector('.fk')!.textContent,
    v: f.querySelector('.fv')!.textContent,
    bad: f.classList.contains('bad'),
  }))
const fact = (k: string) => facts().find((f) => f.k === k)
// A cut row's length cell, as it reads.
const cutLength = (name: string) => {
  const r = [...cut().querySelectorAll('tbody tr')].find((tr) => tr.querySelector('th button')?.textContent === name)
  return r?.querySelectorAll('td')[1].getAttribute('aria-label')
}
const cutNames = () => [...cut().querySelectorAll('tbody th button')].map((b) => b.textContent)
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)

async function open(m: Model = pocket()) {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await waitFor(() => expect(faces().length).toBeGreaterThan(0))
  return harness
}

// The top rail's joint up close, from Groove depth's magnifier.
async function openTop(user: ReturnType<typeof renderScreen>['user']) {
  await user.click(within(column()).getByRole('button', { name: 'See the groove depth on a joint up close' }))
  expect(screenState().joint?.key).toBe('top')
}

// Presses on `target`, moves (dx, dy) and lets go.
async function drag(user: ReturnType<typeof renderScreen>['user'], target: Element, dx: number, dy: number) {
  const [x, y] = [300, 300]
  await user.pointer([
    { keys: '[MouseLeft>]', target, coords: { clientX: x, clientY: y } },
    { target, coords: { clientX: x + dx / 2, clientY: y + dy / 2 } },
    { target, coords: { clientX: x + dx, clientY: y + dy } },
    { keys: '[/MouseLeft]', target, coords: { clientX: x + dx, clientY: y + dy } },
  ])
}

// The posts the screen has sent settle (the server's answer lands).
const settled = () => waitFor(() => expect(store().saving).toBe(false))

describe('the ways in (digest §3.1)', () => {
  it('starts on the whole door, with no joint bar', async () => {
    await open()
    expect(screenState().joint).toBeNull()
    expect(bar()).toBeNull()
    expect(within(stage()).getByRole('img', { name: DOOR_DRAWING })).toBeTruthy()
  })

  it('the magnifier on Groove depth opens the top rail’s joint without typing: the close-up and its card', async () => {
    const { user } = await open()
    await openTop(user)
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screenState().editing).toBeNull()

    expect(within(stage()).getByRole('img', { name: CLOSE_UP })).toBeTruthy()
    expect(faces().length).toBeGreaterThan(40)
    expect(hint()).toBe(HINT)
    expect(stage().querySelector('.stagebar')).toBeNull() // the joint bar replaces the stage bar
    expect(title()).toBe(TOP_TITLE)
    noNaN()
  })

  it('clicking the Tenon length chip opens it and types in the column; cancelled, the close-up stays', async () => {
    const { user } = await open()
    await user.click(colChip('Tenon length'))
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screenState().editing).toEqual({ key: 'tenon_len', src: 'col' })
    expect(within(column()).getByRole('textbox')).toBeTruthy()

    await user.keyboard('{Escape}')
    expect(screenState().editing).toBeNull()
    expect(screenState().joint?.key).toBe('top')
    expect(faces().length).toBeGreaterThan(40)
  })

  it('the rail card’s joint choice opens it: Double tenons on the top rail', async () => {
    const { user } = await open()
    act(() => screenState().set({ pick: { part: 'brd_three_panel_3' } }))
    await user.click(within(card()).getByRole('button', { name: /^Double tenons Adds/ }))
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(door().groups.find((r) => r.key === 'top')!.kind).toBe('twin')
    expect(title()).toBe(TOP_TITLE)
    await settled()
  })

  it('the pins open it: the bottom rail’s', async () => {
    const { user } = await open()
    act(() => screenState().set({ pick: { part: 'brd_three_panel_4' } }))
    const pins = within(stage()).getAllByRole('button', { name: 'See the bottom rail joint up close' })
    expect(pins).toHaveLength(2)
    await user.click(pins[1])
    expect(screenState().joint).toEqual({ key: 'bottom', yaw: -32, pitch: 22 })
    expect(title()).toBe('Bottom rail into the left stile')
    expect(within(stage()).queryAllByRole('button', { name: 'See the bottom rail joint up close' })).toEqual([])
  })

  it('opening again turns it back to the corner, and keeps how it was shown', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(within(bar()!).getByRole('button', { name: 'Front' }))
    await user.click(barButton('Together'))
    expect(screenState().joint).toEqual({ key: 'top', yaw: 0, pitch: 0 })
    await user.click(barButton('Whole door'))
    expect(screenState().joint).toBeNull()

    await openTop(user)
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screenState().jointMode).toBe('together')
    expect(pressed(bar()!, 'How the joint is shown')).toEqual(['Together'])
    expect(pressed(bar()!, 'View')).toEqual(['Corner'])
  })
})

describe('the joint bar and the card (digest §3.2, §3.7)', () => {
  it('Whole door, Apart / Together / Cut in half, the views and Next joint', async () => {
    const { user } = await open()
    await openTop(user)
    const buttons = within(bar()!).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Whole door', 'Apart', 'Together', 'Cut in half', 'Corner', 'Front', 'Side', 'Top', 'Next joint',
    ])
    expect(pressed(bar()!, 'How the joint is shown')).toEqual(['Apart'])
    expect(pressed(bar()!, 'View')).toEqual(['Corner'])
    const next = barButton('Next: bottom rail')
    expect([next.textContent, next.getAttribute('title')]).toEqual(['Next joint', 'Next: bottom rail'])
  })

  it('the card: the rail into the left stile, its wood and stock, the joint row, Blind, and what you see', async () => {
    const { user } = await open()
    await openTop(user)
    expect(title()).toBe(TOP_TITLE)
    expect(within(card()).getByRole('button', { name: 'Back to the whole door' })).toBeTruthy()
    expect(sub()).toBe(SUB)
    expect(place()).toBe(PLACE)
    expect(heads()).toEqual(['Both ends of the top rail', 'Tenons on every rail', 'What you see'])

    const joints = within(within(card()).getByRole('group', { name: 'Joint' })).getAllByRole('button')
    expect(joints.map((b) => [b.textContent, b.getAttribute('title')])).toEqual([
      ['Tenon', 'Adds 3″ at each end'],
      ['Double', 'Adds 3″ at each end'],
      ['Stub', 'Adds 1/2″, the groove depth'],
      ['Loose', 'Adds nothing; a separate tenon'],
      ['Butt', 'Adds nothing; needs screws or dowels'],
    ])
    expect(pressed(card(), 'Joint')).toEqual(['Tenon'])
    expect(pressed(card(), 'How far the tenons go')).toEqual(['Blind'])
    expect(within(card()).queryByRole('button', { name: /^Back to a quarter/ })).toBeNull() // the haunch follows
    expect(within(card()).queryByRole('button', { name: /shaped later/i })).toBeNull() // no note in the close-up

    expect(facts()[0]).toEqual({ k: 'Tenon', v: '3 3/8″ wide, 3″ long, 1/2″ thick', bad: false })
    expect(fact('Haunch')!.v).toMatch(/^1 1\/8″ wide/)
    expect(fact('If it isn’t pinned')!.bad).toBe(true)
    noNaN()
  })

  it('“Back to the whole door” leaves the close-up', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(within(card()).getByRole('button', { name: 'Back to the whole door' }))
    expect(screenState().joint).toBeNull()
    expect(title()).toBe('Pocket door')
  })
})

describe('the sizes on the close-up (digest §3.4)', () => {
  it('exactly six steppers, each named, with − and + that say what they step', async () => {
    const { user } = await open()
    await openTop(user)
    expect(steppers().map((s) => s.querySelector('.lname')!.textContent)).toEqual(STEPPERS)
    for (const name of STEPPERS) {
      const what = name === 'Tenon length, all rails' ? 'tenon length' : name === 'Tenon thickness, all rails' ? 'tenon thickness' : name.toLowerCase()
      const [dec, inc] = within(stepper(name)!).getAllByRole('button').filter((b) => b.textContent === '−' || b.textContent === '+')
      expect([dec.getAttribute('aria-label'), dec.getAttribute('title')]).toEqual([`Make the ${what} 1/16″ smaller`, `Make the ${what} 1/16″ smaller`])
      expect(inc.getAttribute('aria-label')).toBe(`Make the ${what} 1/16″ bigger`)
    }
    // the haunch follows the rail until you step it; the stile width is a chip, no stepper; the
    // panel's hold at its driest follows
    const haunch = label('Haunch width, 1 1/8″. Click to see where it comes from.')
    expect(haunch.className).toContain('follows')
    expect(haunch.closest('.lstep')).not.toBeNull()
    expect(label('Stile width, 5″. Click to change.').closest('.lstep')).toBeNull()
    expect(label('Panel in the groove at its driest, 11/32″. Click to see where it comes from.').className).toContain('follows')
    noNaN()
  })

  it('+ on Tenon length: 3 1/16, still up close, the top rail 38 1/8 and the strip says so; − back to 3', async () => {
    const { user, api } = await open()
    await openTop(user)
    await user.click(step('Tenon length, all rails', 'bigger'))
    expect(door().nums.tenon_len).toBe(3.0625)
    expect(api.applyModelOps).toHaveBeenLastCalledWith(ID, expect.any(Number), [{ op: 'set_number', name: 'tenon_len', value: 3.0625 }])
    expect(screenState().joint?.key).toBe('top')
    expect(cutLength('Top rail')).toBe('38 1/8')
    expect(screen.getByRole('status').textContent).toContain('Top rail: 38 1/8″ long (was 38″)')
    expect(label('Tenon length, 3 1/16″. Click to change.')).toBeTruthy()

    await user.click(step('Tenon length, all rails', 'smaller'))
    expect(door().nums.tenon_len).toBe(3)
    expect(cutLength('Top rail')).toBe('38')
    expect(store().undoStack).toHaveLength(2)
    await settled()
  })

  it('+ on Haunch width: both top joints get 1 3/16, the label is yours, and “Back to a quarter” undoes it', async () => {
    const { user, api } = await open()
    await openTop(user)
    const wanted = haunchOps(door(), 'top', 1.1875)
    expect(wanted).toHaveLength(2)
    await user.click(step('Haunch width', 'bigger'))
    expect(api.applyModelOps).toHaveBeenLastCalledWith(ID, expect.any(Number), wanted)
    expect(door().groups.find((r) => r.key === 'top')!.haunchLen).toBe(1.1875)
    expect(label('Haunch width, 1 3/16″. Click to change.').className).toContain('yours')
    expect(fact('Haunch')!.v).toMatch(/\(yours\)$/)

    const reset = within(card()).getByRole('button', { name: 'Back to a quarter of the rail (1 1/8″)' })
    const back = haunchOps(door(), 'top', null)
    await user.click(reset)
    expect(api.applyModelOps).toHaveBeenLastCalledWith(ID, expect.any(Number), back)
    expect(door().groups.find((r) => r.key === 'top')!.haunchLen).toBeNull()
    expect(label('Haunch width, 1 1/8″. Click to see where it comes from.').className).toContain('follows')
    expect(within(card()).queryByRole('button', { name: /^Back to a quarter/ })).toBeNull()
    await settled()
  })

  it('a haunch typed too wide is refused in the screen’s words, against the haunch, the door unchanged', async () => {
    const { user, api } = await open()
    await openTop(user)
    await user.click(step('Haunch width', 'bigger'))
    await settled()
    const calls = api.applyModelOps.mock.calls.length
    await user.click(label('Haunch width, 1 3/16″. Click to change.'))
    const box = within(stage()).getByRole('textbox', { name: 'Haunch width, 1 3/16″. Click to change.' }) as HTMLInputElement
    expect(box.value).toBe('1 3/16')
    expect(stepper('Haunch width')).toBeUndefined() // the input stands where the stepper was
    await user.clear(box)
    await user.type(box, '4 1/4{Enter}')

    const words = haunchRefusal(model(), door(), 'top', 4.25)
    expect(words).toBe('A 4 1/4″ haunch leaves only 1/4″ for the tenon. Keep the haunch 4″ or less.')
    expect((await screen.findByRole('alert')).textContent).toBe(`Not changed. ${words}OK`)
    expect(screenState().localRefusal).toEqual({ msg: words, key: 'haunch:top' })
    expect(api.applyModelOps).toHaveBeenCalledTimes(calls)
    expect(door().groups.find((r) => r.key === 'top')!.haunchLen).toBe(1.1875)
  })

  it('a haunch that doesn’t read says so in the haunch’s words; one typed right is sent', async () => {
    const { user, api } = await open()
    await openTop(user)
    await user.click(step('Haunch width', 'bigger'))
    await settled()
    await user.click(label('Haunch width, 1 3/16″. Click to change.'))
    let box = within(stage()).getByRole('textbox')
    await user.clear(box)
    await user.type(box, 'wide{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Not changed. Tenon reads inches, like 1 1/8, 1-1/8 or 1.125.OK')

    await user.click(label('Haunch width, 1 3/16″. Click to change.'))
    expect(screen.queryByRole('alert')).toBeNull() // starting to type clears the refusal
    box = within(stage()).getByRole('textbox')
    await user.clear(box)
    await user.type(box, '1 1/4{Enter}')
    expect(api.applyModelOps).toHaveBeenLastCalledWith(ID, expect.any(Number), haunchOps(door(), 'top', 1.25))
    await settled()
  })

  it('the haunch while it follows opens where it comes from', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(label('Haunch width, 1 1/8″. Click to see where it comes from.'))
    expect(screen.getByRole('dialog', { name: 'Haunch width' })).toBeTruthy()
  })

  it('Groove depth − twice: 3/8, and the panel’s hold goes short at 7/32 on the drawing and in the facts', async () => {
    const { user } = await open()
    await openTop(user)
    expect(fact('Panel into the rail grooves')).toEqual({ k: 'Panel into the rail grooves', v: '11/32″ at its driest, pinned at mid-height', bad: false })
    await user.click(step('Groove depth', 'smaller'))
    await user.click(step('Groove depth', 'smaller'))
    expect(door().nums.groove_d).toBe(0.375)
    const hold = label('Panel in the groove at its driest, 7/32″. Click to see where it comes from.')
    expect(hold.className).toContain('short')
    expect(hold.querySelector('.pre')).toBeNull() // 7/32 exactly: no "under"
    expect(fact('Panel into the rail grooves')!.bad).toBe(true)
    await settled()
  })

  it('Panel thickness + to 9/16 in a 1/2 groove: no refusal, the panel is rabbeted', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(step('Panel thickness', 'bigger'))
    expect(door().nums.panel_t).toBe(0.5625)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fact('Panel in the groove')!.v).toMatch(/^Rabbeted on the front/)
    await settled()
  })

  it('a stepper typed in place: Groove width’s chip types where the stepper was', async () => {
    const { user, api } = await open()
    await openTop(user)
    await user.click(label('Groove width, 1/2″. Click to change.'))
    expect(screenState().editing).toEqual({ key: 'groove_w', src: 'draw', lid: 'groove-width' })
    const box = within(stage()).getByRole('textbox', { name: 'Groove width, 1/2″. Click to change.' })
    await user.clear(box)
    await user.type(box, '9/16{Enter}')
    expect(api.applyModelOps).toHaveBeenLastCalledWith(ID, expect.any(Number), [{ op: 'set_number', name: 'groove_w', value: 0.5625 }])
    expect(screenState().joint?.key).toBe('top')
    await settled()
  })

  it('a stepper to 0 is refused in the screen’s words', async () => {
    const m = change(pocket(), [{ op: 'set_number', name: 'tenon_t', value: 0.0625 }])
    const { user, api } = await open(m)
    await openTop(user)
    await user.click(step('Tenon thickness, all rails', 'smaller'))
    expect((await screen.findByRole('alert')).textContent).toBe('Not changed. Tenon thickness has to be more than 0.OK')
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })
})

describe('through tenons (digest §3.7)', () => {
  it('5 for Tenon length: “Make it a through tenon”, Through pressed, the top rail 42, the length follows the stile; Blind → 38', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(colChip('Tenon length'))
    expect(screenState().joint?.key).toBe('top') // already up close: it stays as it was
    const input = within(column()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, '5{Enter}')

    const box = await screen.findByRole('alert')
    await user.click(within(box).getByRole('button', { name: 'Make it a through tenon' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(pressed(card(), 'How far the tenons go')).toEqual(['Through, showing on the edge'])
    expect(cutLength('Top rail')).toBe('42')
    expect(stepper('Tenon length, all rails')).toBeUndefined()
    expect(label('Through tenon length, 5″. Click to see where it comes from.').className).toContain('follows')
    expect(fact('Into the stile')!.v).toBe('All the way through the 5″ stile; the end shows on its outer edge')
    // the column: the tenon's thickness, and a note for its length
    expect(within(column()).queryByText('Tenon length', { selector: '.nlab' })).toBeNull()
    expect(row('Tenon thickness')).toBeTruthy()
    await settled()

    await user.click(within(card()).getByRole('button', { name: 'Blind' }))
    expect(pressed(card(), 'How far the tenons go')).toEqual(['Blind'])
    expect(cutLength('Top rail')).toBe('38')
    expect(stepper('Tenon length, all rails')).toBeTruthy()
    await settled()
  })

  it('choosing what the door already has sends nothing', async () => {
    const { user, api } = await open()
    await openTop(user)
    await user.click(within(card()).getByRole('button', { name: 'Blind' }))
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('a door that is through already shows Through pressed', async () => {
    const m = pocket()
    const { user } = await open(change(m, throughOps(m, readDoor(m)!, true)))
    await openTop(user)
    expect(pressed(card(), 'How far the tenons go')).toEqual(['Through, showing on the edge'])
    expect(labels()).toContain('Through tenon length, 5″. Click to see where it comes from.')
  })
})

describe('modes and views (digest §3.3, §2.6)', () => {
  it('Together dashes the tenons hidden in the stile; Cut in half drops the sizes through the thickness', async () => {
    const { user } = await open()
    await openTop(user)
    expect(dashed().length).toBeGreaterThan(0) // apart: the mortises
    await user.click(barButton('Together'))
    expect(screenState().jointMode).toBe('together')
    expect(pressed(bar()!, 'How the joint is shown')).toEqual(['Together'])
    expect(dashed().length).toBeGreaterThan(0)

    await user.click(barButton('Cut in half'))
    expect(dashed()).toEqual([])
    const shown = labels()
    expect(shown.some((l) => /^(Groove width|Panel thickness|Tenon thickness),/.test(l!))).toBe(false)
    expect(shown).toContain('Tenon length, 3″. Click to change.')
    expect(stage().querySelectorAll('path[stroke-width="0.8"][fill="none"]').length).toBeGreaterThan(0) // the hatching
    expect(store().undoStack).toHaveLength(0)
    noNaN()
  })

  it('Front turns the joint, not the door', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(within(bar()!).getByRole('button', { name: 'Front' }))
    expect(screenState().joint).toEqual({ key: 'top', yaw: 0, pitch: 0 })
    expect(screenState().view).toEqual({ yaw: 30, pitch: 14 })
    expect(pressed(bar()!, 'View')).toEqual(['Front'])
  })

  it('dragging turns the joint, pitch held to −70…88; a click picks nothing', async () => {
    const { user } = await open()
    await openTop(user)
    const svg = within(stage()).getByRole('img', { name: CLOSE_UP })
    await drag(user, svg, 40, 0)
    expect(screenState().joint).toEqual({ key: 'top', yaw: -14, pitch: 22 })
    expect(screenState().view).toEqual({ yaw: 30, pitch: 14 })
    await drag(user, svg, 0, -1000)
    expect(screenState().joint!.pitch).toBe(-70)

    act(() => screenState().set({ why: { x: 1, y: 1, stack: [] } }))
    await user.click(faces()[0])
    expect(screenState().pick).toBeNull()
    expect(screenState().why).toBeNull()
    expect(screenState().joint?.key).toBe('top')
  })
})

describe('the next joint (digest §3.10)', () => {
  it('top → bottom (double tenons) → middle rail (no haunch) → top', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(barButton('Together'))
    await user.click(barButton('Next: bottom rail'))
    expect(screenState().joint?.key).toBe('bottom')
    expect(screenState().jointMode).toBe('together')
    expect(title()).toBe('Bottom rail into the left stile')
    expect(heads()[0]).toBe('Both ends of the bottom rail')
    expect(pressed(card(), 'Joint')).toEqual(['Double'])

    await user.click(barButton('Next: middle rail'))
    expect(screenState().joint?.key).toBe(MID)
    expect(title()).toBe('Middle rail into the left stile')
    expect(sub()).toBe('White oak, 1 3/4″ stock. Every middle rail here is joined the same way at both ends.')
    expect(heads()[0]).toBe('Every middle rail, both ends')
    expect(stepper('Haunch width')).toBeUndefined()
    expect(labels().some((l) => l!.startsWith('Haunch width'))).toBe(false)

    await user.click(barButton('Next: top rail'))
    expect(screenState().joint?.key).toBe('top')
    noNaN()
  })

  it('a door with no middle rail goes from the bottom back to the top', async () => {
    const m = pocket()
    const { user } = await open(change(m, removeSplit(m, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t'))))
    await openTop(user)
    await user.click(barButton('Next: bottom rail'))
    await user.click(barButton('Next: top rail'))
    expect(screenState().joint?.key).toBe('top')
  })
})

describe('joint choices in the close-up (digest §2.17)', () => {
  it('Stub then Loose: still up close, the view as you turned it; the tenon length goes and comes back', async () => {
    const { user, api } = await open()
    await openTop(user)
    await drag(user, within(stage()).getByRole('img', { name: CLOSE_UP }), 40, 20)
    const turned = screenState().joint
    expect(turned).toEqual({ key: 'top', yaw: -14, pitch: 29 })

    const before = model()
    await user.click(within(card()).getByRole('button', { name: 'Stub' }))
    expect(api.applyModelOps).toHaveBeenLastCalledWith(ID, expect.any(Number), jointKindOps(before, readDoor(before)!, 'top', 'stub'))
    expect(door().groups.find((r) => r.key === 'top')!.kind).toBe('stub')
    expect(screenState().joint).toEqual(turned)
    expect(pressed(card(), 'Joint')).toEqual(['Stub'])
    expect(labels().some((l) => l!.startsWith('Tenon length'))).toBe(false)
    expect(heads()).toEqual(['Both ends of the top rail', 'What you see']) // no Blind or Through for a stub
    await settled()

    await user.click(within(card()).getByRole('button', { name: 'Loose' }))
    expect(door().groups.find((r) => r.key === 'top')!.kind).toBe('loose')
    expect(screenState().joint).toEqual(turned)
    expect(labels()).toContain('Tenon length, 3″. Click to change.')
    expect(cutNames()).toContain('Loose tenons for the top rail')
    await settled()

    const calls = api.applyModelOps.mock.calls.length
    await user.click(within(card()).getByRole('button', { name: 'Loose' }))
    expect(api.applyModelOps).toHaveBeenCalledTimes(calls) // the current kind: nothing sent
    expect(screenState().joint).toEqual(turned)
  })
})

// Final review R64 and R67: the close-up shows a rail's left joint, and says what the right end is
// from that end's own joint: "the same, mirrored" only when it is. Layout A on the pocket door (its
// middle rails taken out, one mullion), then a rail in each column: each goes from a stile (the
// door's 3″ tenon) into the mullion (the split's 2 3/8″ divider tenon).
describe('the close-up says the right end from its own joint (R64, R67)', () => {
  const BLOCK = 'blk_three_panel_1'
  const columns = (m: Model): string[] => frameBlock(m)!.root.split!.sections.map((s) => s.id)
  const nested = (): Model => {
    const ids = seqIds('r67')
    const m = pocket()
    const one = change(m, removeSplit(m, BLOCK, MID))
    const mulled = change(one, splitSection(one, BLOCK, MID, 'mullions', 1, SHOP_DEFAULTS, ids))
    const left = change(mulled, splitSection(mulled, BLOCK, columns(mulled)[0], 'rails', 1, SHOP_DEFAULTS, ids))
    return change(left, splitSection(left, BLOCK, columns(left)[1], 'rails', 1, SHOP_DEFAULTS, ids))
  }

  it('a rail between a stile and the mullion names its right end and what is cut there', async () => {
    const m = nested()
    const [leftKey, rightKey] = columns(m)
    await open(m)
    act(() => openJoint(leftKey))
    expect(title()).toBe('Middle rail into the left stile')
    expect(sub()).toBe('White oak, 1 3/4″ stock. Its right end goes into the mullion: tenon 4″ wide, 2 3/8″ long, 1/2″ thick.')
    act(() => openJoint(rightKey))
    expect(title()).toBe('Middle rail into the mullion')
    expect(sub()).toBe('White oak, 1 3/4″ stock. Its right end goes into the stile: tenon 4″ wide, 3″ long, 1/2″ thick.')
    act(() => openJoint('top'))
    expect(sub()).toBe(SUB) // both ends into the stiles: the same, mirrored
  })
})

describe('the ways out (digest §3.1, §2.14)', () => {
  it('Escape goes back to the whole door and its three sizes', async () => {
    const { user } = await open()
    await openTop(user)
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false) // taken
    expect(screenState().joint).toBeNull()
    expect(within(stage()).getByRole('img', { name: DOOR_DRAWING })).toBeTruthy()
    expect(labels()).toEqual(['Width, 42″. Click to change.', 'Height, 80″. Click to change.', 'Thickness, 1 3/4″. Click to change.'])
    expect(stage().querySelector('.stagebar')).toBeTruthy()
  })

  it('“Whole door” leaves it and keeps the rail picked', async () => {
    const { user } = await open()
    act(() => screenState().set({ pick: { part: 'brd_three_panel_3' } }))
    await user.click(within(stage()).getAllByRole('button', { name: 'See the top rail joint up close' })[0])
    await user.click(barButton('Whole door'))
    expect(screenState().joint).toBeNull()
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    expect(title()).toBe('Top rail')
  })

  it('picking a cut row leaves it: the panels', async () => {
    const { user } = await open()
    await openTop(user)
    await user.click(within(cut()).getByRole('button', { name: 'Panel' }))
    expect(screenState().joint).toBeNull()
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_8' })
    expect(title()).toBe('Panel, bottom section')
  })

  it('the shared moves: going back to the whole piece closes it too; leaving keeps the pick', async () => {
    const { user } = await open()
    await openTop(user)
    act(() => screenState().set({ pick: { part: 'brd_three_panel_3' }, noteEdit: true }))
    act(() => leaveCloseUp())
    expect(screenState().joint).toBeNull()
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })

    await openTop(user)
    act(() => unpick())
    expect(screenState().joint).toBeNull()
    expect(screenState().pick).toBeNull()
    expect(screenState().noteEdit).toBe(false)
  })
})

describe('hover (digest §2.3)', () => {
  it('hovering the Tenon length row rings its stepper; hovering the Groove width stepper lights its row', async () => {
    const { user } = await open()
    await openTop(user)
    await user.hover(row('Tenon length'))
    expect(stepper('Tenon length, all rails')!.className).toContain('hot')
    expect(stepper('Groove width')!.className).not.toContain('hot')
    await user.unhover(row('Tenon length'))
    expect(stepper('Tenon length, all rails')!.className).not.toContain('hot')

    await user.hover(stepper('Groove width')!)
    expect(screenState().hoverNum).toBe('groove_w')
    expect(row('Groove width').className).toContain('hot')
    await user.unhover(stepper('Groove width')!)
    expect(row('Groove width').className).not.toContain('hot')
  })
})
