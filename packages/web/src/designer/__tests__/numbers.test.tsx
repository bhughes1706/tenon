import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { evaluateRules, frameBlock, makeEmptyModel, STARTER_HARDWARE, validateOps } from '@tenon/core'
import type { Model, Op } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { cutView } from '../model/cutView.js'
import { readDoor, railOf } from '../model/door.js'
import { jointKindOps, throughOps } from '../model/doorOps.js'
import { railLengthWhy, whyForAxis } from '../model/why.js'
import type { Why } from '../model/why.js'
import { useScreenStore } from '../screenStore.js'
import { change, cutOf, SPECIES, starter, SWING } from './fixtures.js'
import { renderScreen } from './harness.js'

// The left column (digest §1.2), typing a number (§2.1), refusals and their fixes (§2.15), the
// why popover (§2.5) and the Escape order (§2.14), on the pocket door: the three-panel door from
// the Doors shelf, 42 × 80 × 1 3/4, two middle rails.

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const ID = 'mdl_three_panel_door'
const REMOVED = 'Removed the middle rail: the door has one panel now. Undo brings it back.'
const INCHES = 'Tenon reads inches, like 41 1/2, 41-1/2 or 41.5.'
const WHOLE = 'Type a whole number, like 2.'
const MID = 'sec_three_panel_1' // the door's root section: its split is the middle rails

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = () => readDoor(model())!
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const banner = () => screen.getByRole('banner')
const alert = () => screen.queryByRole('alert')
const labels = () => within(column()).queryAllByText(/./, { selector: '.nlab' }).map((l) => l.textContent)
const notes = () => within(column()).queryAllByText(/./, { selector: '.nnote' }).map((l) => l.textContent)
const row = (label: string) => within(column()).getByText(label, { selector: '.nlab' }).closest('.nrow')!
const input = (label: string) => within(column()).getByRole('textbox', { name: label }) as HTMLInputElement
const chip = (label: string) => within(column()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) })
const midIds = () => railOf(door(), MID)?.ids ?? []
const panels = () => door().panels.length
const cutRow = (key: string) => {
  const m = model()
  return cutView(m, readDoor(m), cutOf(m), SPECIES, SWING).rows.find((r) => r.key === key)
}
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)
// The tray's flush cup pull, armed to place.
const CUP = { key: 'starter:1', type: STARTER_HARDWARE[1] }

async function open(m: Model = pocket(), heading = 'Pocket door') {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(column()).findByText('Width', { selector: '.nlab' })
  return harness
}

// Clicks a number's chip in the column, puts `text` in the input that replaces it (pasted, so 400
// digits are one input event), then presses `key`.
async function type(user: ReturnType<typeof renderScreen>['user'], label: string, text: string, key = '{Enter}') {
  await user.click(chip(label))
  await user.clear(input(label))
  if (text) await user.paste(text)
  await user.keyboard(key)
}

// The posts the screen has sent settle (the server's answer lands).
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// The why behind the top rail's length, from the engine's explain: 38″ = 32″ + 3″ + 3″.
function topRailWhy(): Why {
  const result = evaluateRules(model())
  return railLengthWhy(result.model, result.explain, readDoor(result.model)!, 'brd_three_panel_3')
}

describe('the column', () => {
  it('groups your numbers under Size, Frame, Panels and the joints, under the lede', async () => {
    await open()
    const col = column()
    expect(within(col).getByRole('heading', { level: 2 }).textContent).toBe('Your numbers')
    expect(within(col).getByText('Every other size on the door follows from these.')).toBeTruthy()
    expect(within(col).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Size', 'Frame', 'Panels', 'Joints, the same on every rail',
    ])
    expect(labels()).toEqual([
      'Width', 'Height', 'Thickness',
      'Stile width', 'Top rail width', 'Bottom rail width', 'Middle rails', 'Mullions', 'Middle rail width',
      'Panel thickness', 'Groove depth', 'Groove width',
      'Tenon length', 'Tenon thickness',
    ])
    expect(within(col).getByRole('button', { name: 'Width, 42″. Click to change.' })).toBeTruthy()
    expect(within(col).getByRole('button', { name: 'Thickness, 1 3/4″. Click to change.' })).toBeTruthy()
  })

  it('a magnifier only beside the five joint sizes', async () => {
    await open()
    const looks = within(column()).getAllByRole('button', { name: /on a joint up close$/ })
    expect(looks.map((b) => b.getAttribute('aria-label'))).toEqual([
      'See the panel thickness on a joint up close',
      'See the groove depth on a joint up close',
      'See the groove width on a joint up close',
      'See the tenon length on a joint up close',
      'See the tenon thickness on a joint up close',
    ])
    expect(looks.every((b) => b.getAttribute('title') === b.getAttribute('aria-label'))).toBe(true)
  })

  it('a magnifier opens that joint up close without typing, and the magnifiers go while it is open', async () => {
    const { user } = await open()
    await user.click(within(column()).getByRole('button', { name: 'See the groove depth on a joint up close' }))
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screenState().editing).toBeNull()
    expect(within(column()).queryAllByRole('button', { name: /on a joint up close$/ })).toEqual([])
  })

  it('Middle rails is − , a count chip and +', async () => {
    await open()
    const r = within(row('Middle rails') as HTMLElement)
    expect(r.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'One fewer middle rail', 'Middle rails, 2. Click to change.', 'One more middle rail',
    ])
    expect(r.getByRole('button', { name: 'Middle rails, 2. Click to change.' }).textContent).toBe('2')
  })
})

describe('typing a number', () => {
  it('36 into Width + Enter sends the piece’s new size, and the rails follow', async () => {
    const { user, api } = await open()
    await type(user, 'Width', '36')

    await waitFor(() =>
      expect(api.applyModelOps).toHaveBeenCalledWith(ID, expect.any(Number), [{ op: 'set_piece_size', size: [36, 80, 1.75] }]),
    )
    await settled()
    expect(within(column()).queryByRole('textbox')).toBeNull()
    expect(chip('Width').getAttribute('aria-label')).toBe('Width, 36″. Click to change.')
    expect(cutRow(`split:${MID}`)!.l).toBe(32)
  })

  it('starts from the number as it is, selected, and the same number again just closes the input', async () => {
    const { user, api } = await open()
    await user.click(chip('Thickness'))
    const box = input('Thickness')
    expect(box.value).toBe('1 3/4')
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 5])

    await user.keyboard('{Enter}')
    expect(within(column()).queryByRole('textbox')).toBeNull()
    await user.click(chip('Width'))
    await user.clear(input('Width'))
    await user.type(input('Width'), '42.0{Enter}')
    expect(within(column()).queryByRole('textbox')).toBeNull()
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(store().undoStack).toHaveLength(0)
    expect(alert()).toBeNull()
  })

  it('Escape cancels without a commit', async () => {
    const { user, api } = await open()
    await type(user, 'Width', '30', '{Escape}')
    expect(within(column()).queryByRole('textbox')).toBeNull()
    expect(model().piece!.size[0]).toBe(42)
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(screenState().editing).toBeNull()
  })

  it('a joint size typed from the column opens its joint up close and keeps typing in the column', async () => {
    const { user } = await open()
    await user.click(chip('Tenon length'))
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screenState().editing).toEqual({ key: 'tenon_len', src: 'col' })
    expect(input('Tenon length').value).toBe('3')
  })

  it('with a rail picked, the joint up close is that rail’s', async () => {
    const { user } = await open()
    const opened: Record<string, string | undefined> = {}
    for (const part of ['brd_three_panel_4', 'brd_three_panel_7']) {
      act(() => screenState().set({ pick: { part }, joint: null, editing: null }))
      await user.click(chip('Groove width'))
      opened[part] = screenState().joint?.key
      await user.keyboard('{Escape}')
    }
    expect(opened).toEqual({ brd_three_panel_4: 'bottom', brd_three_panel_7: MID })
  })
})

describe('parse errors', () => {
  it('5½ for Width: a refusal in the screen’s words, no fix, the door as it was', async () => {
    const { user, api } = await open()
    const before = model()
    await type(user, 'Width', '5½')

    const box = await screen.findByRole('alert')
    expect(box.textContent).toBe(`Not changed. ${INCHES}OK`)
    expect(within(box).getByText('Not changed.').tagName).toBe('STRONG')
    expect(within(box).getAllByRole('button').map((b) => b.textContent)).toEqual(['OK'])
    expect(row('Width').className).toContain('bad')
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await user.click(within(box).getByRole('button', { name: 'OK' }))
    expect(alert()).toBeNull()
    expect(row('Width').className).not.toContain('bad')
  })

  it('a count of 1/2: "Type a whole number, like 2."', async () => {
    const { user } = await open()
    await type(user, 'Middle rails', '1/2')
    expect((await screen.findByRole('alert')).textContent).toBe(`Not changed. ${WHOLE}OK`)
    expect(row('Middle rails').className).toContain('bad')
    expect(midIds()).toHaveLength(2)
  })
})

describe('refusals', () => {
  it('22 for Stile width: the engine’s words, OK and no fix, and the row marked', async () => {
    const { user, api } = await open()
    const before = model()
    await type(user, 'Stile width', '22')

    const box = await screen.findByRole('alert')
    const refusal = store().refusal!
    expect(refusal.ruleErrors[0].code).toBe('RULE_SPAN_TOO_SHORT')
    expect(box.textContent).toBe(`Not changed. ${refusal.ruleErrors[0].msg}OK`)
    expect(within(box).getAllByRole('button').map((b) => b.textContent)).toEqual(['OK'])
    expect(row('Stile width').className).toContain('bad')
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await user.click(within(box).getByRole('button', { name: 'OK' }))
    expect(alert()).toBeNull()
    expect(store().refusal).toBeNull()
    expect(row('Stile width').className).not.toContain('bad')
  })

  it('an engine refusal that says where in the batch it was found is shown without that locator', async () => {
    await open()
    const ops: Op[] = [{ op: 'remove_hardware', id: 'hwp_nothing' }]
    const raw = validateOps(ops, model()).errors[0]
    const locator = 'ops[0] (remove_hardware): '
    expect(raw.startsWith(locator)).toBe(true)
    act(() => void store().dispatch(ops))
    expect(store().refusal!.errors[0]).toBe(raw) // the store keeps the engine's string as it is
    const box = await screen.findByRole('alert')
    expect(box.textContent).toBe(`Not changed. ${raw.slice(locator.length)}OK`)
  })

  it('5 for Tenon length offers “Make it a through tenon”, which commits and clears the refusal', async () => {
    const { user } = await open()
    await type(user, 'Tenon length', '5')

    const box = await screen.findByRole('alert')
    expect(store().refusal!.ruleErrors[0].code).toBe('RULE_TENON_TOO_LONG')
    expect(box.className).toContain('low') // the close-up is open: typed from the column
    await user.click(within(box).getByRole('button', { name: 'Make it a through tenon' }))

    expect(alert()).toBeNull()
    expect(model().boards.find((b) => b.id === 'brd_three_panel_3')!.dims.l).toBe(42)
    expect(door().nums.tenon_len).toBe(3) // the typed length is dropped
    expect(notes()).toContain('Through tenons: they run the full 5″ stile width.')
    await settled()
  })

  it('0 for Middle rails removes them, as − at one does: one panel, and the toast', async () => {
    const { user } = await open()
    await type(user, 'Middle rails', '0')

    expect(alert()).toBeNull()
    expect(panels()).toBe(1)
    expect(midIds()).toEqual([])
    expect(await screen.findByText(REMOVED)).toBeTruthy()
  })
})

describe('middle rails', () => {
  it('− twice takes the count to 1, then removes the rail with a toast; Undo brings it back', async () => {
    const { user } = await open()
    await user.click(within(column()).getByRole('button', { name: 'One fewer middle rail' }))
    expect(midIds()).toHaveLength(1)
    await user.click(within(column()).getByRole('button', { name: 'One fewer middle rail' }))

    expect(alert()).toBeNull()
    expect(midIds()).toEqual([])
    expect(panels()).toBe(1)
    const r = within(row('Middle rails') as HTMLElement)
    expect(r.getByText('None')).toBeTruthy()
    expect(r.getByRole('button', { name: 'Add one' })).toBeTruthy()
    expect(labels()).not.toContain('Middle rail width')
    expect(await screen.findByText(REMOVED)).toBeTruthy() // run.cjs #59

    await user.click(within(banner()).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(midIds()).toHaveLength(1)) // run.cjs #60
    expect(within(column()).getByRole('button', { name: 'Middle rails, 1. Click to change.' })).toBeTruthy()
  })

  it('“Add one” puts one middle rail back on a door with none', async () => {
    const { user } = await open()
    await user.click(within(column()).getByRole('button', { name: 'One fewer middle rail' }))
    await user.click(within(column()).getByRole('button', { name: 'One fewer middle rail' }))
    expect(midIds()).toEqual([])

    await user.click(within(row('Middle rails') as HTMLElement).getByRole('button', { name: 'Add one' }))
    expect(midIds()).toHaveLength(1)
    expect(panels()).toBe(2)
    expect(within(column()).getByRole('button', { name: 'Middle rails, 1. Click to change.' })).toBeTruthy()
    expect(labels()).toContain('Middle rail width')
    await settled()
  })
})

// Mullions across the whole door (Brian, 2026-12-18: "you add mullions for the entire door"): the
// middle rails run through, and every panel between them takes the same mullions, lined up.
describe('mullions', () => {
  const mullions = () => within(row('Mullions') as HTMLElement)
  // Each panel row's mullions' centres across the door, from its left edge.
  const centres = () =>
    (frameBlock(model())?.root.split?.sections ?? []).map((r) =>
      (r.split?.dividers ?? []).map((id) => {
        const b = door().partById[id]?.box
        return b ? (b.min[0] + b.max[0]) / 2 : NaN
      }),
    )

  it('“None” and “Add one” on the pocket door: a mullion in each of the three panels, lined up, one undo step', async () => {
    const { user } = await open()
    expect(mullions().getByText('None')).toBeTruthy()
    await user.click(mullions().getByRole('button', { name: 'Add one' }))

    expect(alert()).toBeNull()
    expect(panels()).toBe(6)
    expect(centres()).toEqual([[21], [21], [21]])
    expect(mullions().getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'One fewer mullion', 'Mullions, 1. Click to change.', 'One more mullion',
    ])
    expect(midIds()).toHaveLength(2) // the middle rails run through

    await user.click(within(banner()).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(panels()).toBe(3))
    expect(mullions().getByText('None')).toBeTruthy()
    await settled()
  })

  it('+ makes two in every panel, typing 0 takes them all away', async () => {
    const { user } = await open()
    await user.click(mullions().getByRole('button', { name: 'Add one' }))
    await user.click(mullions().getByRole('button', { name: 'One more mullion' }))
    expect(panels()).toBe(9)
    expect(chip('Mullions').textContent).toBe('2')

    await type(user, 'Mullions', '0')
    expect(alert()).toBeNull()
    expect(panels()).toBe(3)
    expect(midIds()).toHaveLength(2)
    expect(mullions().getByText('None')).toBeTruthy()
    await settled()
  })

  it('panels that differ (two over one): no count to change, and where to change them', async () => {
    await open(starter('Two over one'), 'Two over one')
    expect(mullions().getByText('Varies')).toBeTruthy()
    expect(mullions().queryAllByRole('button')).toEqual([])
    expect(notes()).toContain('Not the same in every panel. Change them on a mullion’s card.')
  })

  it('“Add one” middle rail on a door whose mullion runs full height: the rail runs through it', async () => {
    const { user } = await open(starter('Two panels side by side'), 'Two panels side by side')
    expect(chip('Mullions').textContent).toBe('1')
    await user.click(within(row('Middle rails') as HTMLElement).getByRole('button', { name: 'Add one' }))

    expect(alert()).toBeNull()
    expect(panels()).toBe(4)
    expect(chip('Middle rails').textContent).toBe('1')
    expect(chip('Mullions').textContent).toBe('1')
    await settled()
  })
})

describe('which rows the column shows (digest §1.2)', () => {
  it('all butt joints: a note, and no tenon rows', async () => {
    let m = pocket()
    for (const key of ['top', 'bottom', MID]) m = change(m, jointKindOps(m, readDoor(m)!, key, 'butt'))
    await open(m)
    expect(notes()).toEqual(['Butt joints add no hidden length.'])
    expect(labels()).not.toContain('Tenon length')
    expect(labels()).not.toContain('Tenon thickness')
    expect(within(column()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toContain(
      'Joints, the same on every rail',
    )
  })

  it('through tenons: a note in place of Tenon length', async () => {
    const m = pocket()
    await open(change(m, throughOps(m, readDoor(m)!, true)))
    expect(notes()).toEqual(['Through tenons: they run the full 5″ stile width.'])
    expect(labels()).not.toContain('Tenon length')
    expect(labels().slice(-1)).toEqual(['Tenon thickness'])
  })

  it('stub tenons (the Shaker door): the stub note, and Middle rails “None”', async () => {
    await open(starter('Shaker cabinet door'), 'Shaker cabinet door')
    expect(notes()).toEqual(['Stub tenons are as long as the groove is deep, and as thick as it is wide.'])
    expect(labels()).toEqual([
      'Width', 'Height', 'Thickness',
      'Stile width', 'Top rail width', 'Bottom rail width', 'Middle rails', 'Mullions',
      'Panel thickness', 'Groove depth', 'Groove width',
    ])
    expect(within(row('Middle rails') as HTMLElement).getByText('None')).toBeTruthy()
  })

  it('a piece that is not a door: its size and its numbers under their own groups, typed the same way', async () => {
    const box = change(makeEmptyModel('mdl_box', 'Box'), [
      { op: 'set_piece_size', size: [20, 10, 5] },
      { op: 'set_number', name: 'side_t', value: 0.75, label: 'Side thickness', group: 'Sides' },
    ])
    const { user, api } = await open(box, 'Box')
    expect(within(column()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Size', 'Sides'])
    expect(labels()).toEqual(['Width', 'Height', 'Thickness', 'Side thickness'])
    expect(within(column()).queryAllByRole('button', { name: /on a joint up close$/ })).toEqual([])

    await type(user, 'Side thickness', '7/8')
    await waitFor(() =>
      expect(api.applyModelOps).toHaveBeenCalledWith('mdl_box', expect.any(Number), [{ op: 'set_number', name: 'side_t', value: 0.875 }]),
    )
    expect(chip('Side thickness').getAttribute('aria-label')).toBe('Side thickness, 7/8″. Click to change.')
    await settled()
  })

  it('a slab door: its size only, and no magnifiers', async () => {
    await open(starter('Slab door'), 'Slab door')
    expect(within(column()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Size'])
    expect(labels()).toEqual(['Width', 'Height', 'Thickness'])
    expect(within(column()).queryAllByRole('button', { name: /on a joint up close$/ })).toEqual([])
  })
})

describe('hover', () => {
  it('hovering the Stile width row makes stile_w the hot number', async () => {
    const { user } = await open()
    await user.hover(row('Stile width')!)
    expect(screenState().hoverNum).toBe('stile_w')
    expect(row('Stile width').className).toContain('hot')

    await user.unhover(row('Stile width')!)
    expect(screenState().hoverNum).toBeNull()
    expect(row('Stile width').className).not.toContain('hot')
  })
})

describe('the why popover', () => {
  const dialog = (name: string) => screen.getByRole('dialog', { name })

  it('shows the result, the arithmetic with captions, and the footer, placed by the label', async () => {
    await open()
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [topRailWhy()] } }))

    const pop = dialog('Top rail length')
    const result = within(pop).getByRole('button', { name: 'value, 38″' }) as HTMLButtonElement
    expect(result.className).toBe('chip sm result')
    expect(result.disabled).toBe(true)
    expect(within(pop).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Close',
      'value, 38″',
      'between the stiles, 32″. Click to see where it comes from.',
      'tenon, 3″. Click to change.',
      'tenon, 3″. Click to change.',
    ])
    expect([...pop.querySelectorAll('.tok small')].map((s) => s.textContent)).toEqual(['', 'between the stiles', 'tenon', 'tenon'])
    expect([...pop.querySelectorAll('.op')].map((s) => s.textContent)).toEqual(['=', '+', '+'])
    expect(within(pop).getByText(
      'Violet numbers are yours: click one to change it. Click a white one to see where it comes from.',
    )).toBeTruthy()
    // x = clamp(label x − 40, 10, stage width − 450), y = label y + 22; the stage is 772 × 756.
    expect([pop.style.left, pop.style.top]).toEqual(['260px', '222px'])
  })

  it('sits above a label near the bottom of the stage', async () => {
    await open()
    act(() => screenState().set({ why: { x: 760, y: 600, stack: [topRailWhy()] } }))
    const pop = dialog('Top rail length')
    expect([pop.style.left, pop.style.top]).toEqual(['322px', '410px']) // unmeasured: 600 − 190
  })

  // The popover is placed from its own height, as drawn (jsdom draws nothing, so each test says it).
  describe('placed from its measured height (a note under the equation makes it taller)', () => {
    afterEach(() => vi.restoreAllMocks())
    const measured = (h: number) =>
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('why') ? h : 0
      })
    const openAt = async (y: number, h: number) => {
      await open()
      measured(h)
      act(() => screenState().set({ why: { x: 300, y, stack: [topRailWhy()] } }))
      return dialog('Top rail length')
    }

    it('a tall one near the bottom opens above its label, whole', async () => {
      // 480 + 22 is in the band the old fixed 200 let through, and 502 + 260 is past the 756 stage
      const pop = await openAt(480, 260)
      expect(pop.style.top).toBe('208px') // 480 − 260 − 12
      expect(pop.style.maxHeight).toBe('538px')
    })

    it('a short one in the same spot opens below', async () => {
      const pop = await openAt(480, 150)
      expect(pop.style.top).toBe('502px') // 480 + 22: 150 fits under it
    })

    it('one that fits neither way sits as low as it goes inside the stage, and scrolls', async () => {
      const pop = await openAt(400, 700)
      expect(pop.style.top).toBe('60px') // under the stage's bar: 756 − 700 − 10 is above it
      expect(pop.style.maxHeight).toBe('686px') // 756 − 60 − 10
      expect(pop.style.overflowY).toBe('auto')
    })

    it('one that just fits below stays below', async () => {
      const pop = await openAt(480, 756 - 502 - 10)
      expect(pop.style.top).toBe('502px')
    })
  })

  it('a size off the 1/32″ grid reads ≈, so the arithmetic shown never claims to add up exactly (R57)', async () => {
    await open()
    // the lower panel's height: the lock rail's bottom edge, 28 1/3″, less the bottom rail: 18 1/3″
    const result = evaluateRules(model())
    const why = whyForAxis(result.model, result.explain, readDoor(result.model)!, 'brd_three_panel_8', 'y', 'Panel height')!
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [why] } }))
    const pop = dialog('Panel height')
    expect(within(pop).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Close',
      'value, about 18 11/32″',
      'Lock rail bottom edge, about 28 11/32″',
      'bottom rail, 10″. Click to change.',
    ])
    // the mark is in the chip, in front of the number: the two off the grid have it, the 10″ has not
    expect([...pop.querySelectorAll('.chip')].map((c) => c.querySelector('.approx')?.textContent ?? '')).toEqual(['≈', '≈', ''])
  })

  it('a white number with its own why opens it; Back goes back', async () => {
    const { user } = await open()
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [topRailWhy()] } }))
    expect(within(dialog('Top rail length')).queryByRole('button', { name: 'Back' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'between the stiles, 32″. Click to see where it comes from.' }))
    const pop = dialog('Between the stiles')
    expect(within(pop).getAllByRole('button', { name: /Click to change\.$/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'door width, 42″. Click to change.',
      'stile, 5″. Click to change.',
      'stile, 5″. Click to change.',
    ])
    expect(screenState().why!.stack).toHaveLength(2)

    await user.click(within(pop).getByRole('button', { name: 'Back' }))
    expect(dialog('Top rail length')).toBeTruthy()
    expect(screenState().why!.stack).toHaveLength(1)
  })

  it('a violet number closes the popover and types that number in the column', async () => {
    const { user } = await open()
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [topRailWhy()] } }))
    await user.click(screen.getByRole('button', { name: 'between the stiles, 32″. Click to see where it comes from.' }))
    await user.click(screen.getByRole('button', { name: 'door width, 42″. Click to change.' }))

    expect(screenState().why).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screenState().editing).toEqual({ key: 'size.0', src: 'col' })
    expect(screenState().joint).toBeNull()
    expect(input('Width').value).toBe('42')
  })

  it('a violet joint size opens its joint up close too', async () => {
    const { user } = await open()
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [topRailWhy()] } }))
    await user.click(screen.getAllByRole('button', { name: 'tenon, 3″. Click to change.' })[0])
    expect(screenState().why).toBeNull()
    expect(screenState().editing).toEqual({ key: 'tenon_len', src: 'col' })
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
  })

  it('plain numbers, percents and inert tokens', async () => {
    await open()
    const movement: Why = {
      title: 'Movement, rounded up to 1/16″',
      result: 5 / 16,
      unit: 'in',
      tokens: [
        { t: 'num', v: 18.34375, label: 'across the grain', kind: 'follows', unit: 'in' },
        { t: 'op', s: '×' },
        { t: 'num', v: 10.5, label: 'shrinkage', kind: 'const', unit: 'pct' },
        { t: 'op', s: '÷' },
        { t: 'num', v: 30, label: '', kind: 'const', unit: 'n' },
        { t: 'op', s: '×' },
        { t: 'num', v: 4, label: 'swing', kind: 'const', unit: 'pct' },
        { t: 'op', s: '+' },
        { t: 'num', v: NaN, label: 'nothing', kind: 'const', unit: 'n' },
      ],
    }
    act(() => screenState().set({ why: { x: 0, y: 0, stack: [movement] } }))
    const pop = dialog('Movement, rounded up to 1/16″')
    const toks = within(pop).getAllByRole('button').slice(1) // after Close
    expect(toks.map((b) => [b.getAttribute('aria-label'), b.textContent, (b as HTMLButtonElement).disabled])).toEqual([
      ['value, 5/16″', '516″', true],
      ['across the grain, 18 11/32″', '181132″', true],
      ['shrinkage, 10.5%', '10.5%', true],
      ['value, 30', '30', true],
      ['swing, 4%', '4%', true],
      ['nothing, ?', '?', true],
    ])
    noNaN()
  })

  it('Escape closes it, and so does ×', async () => {
    const { user } = await open()
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [topRailWhy()] } }))
    await user.keyboard('{Escape}')
    expect(screenState().why).toBeNull()

    act(() => screenState().set({ why: { x: 300, y: 200, stack: [topRailWhy()] } }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Escape (digest §2.14)', () => {
  const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' }) // false when it was handled

  it('closes one thing at a time: why, refusal, save, shelf, armed hardware, note editor, close-up', async () => {
    await open()
    act(() => void store().dispatch([{ op: 'set_number', name: 'stile_w', value: 22 }]))
    expect(store().refusal).not.toBeNull()
    act(() =>
      screenState().set({
        why: { x: 300, y: 200, stack: [topRailWhy()] },
        refusalKey: 'stile_w',
        saveOpen: true,
        shelfOpen: true,
        armed: CUP,
        noteEdit: true,
        joint: { key: 'top', yaw: -32, pitch: 22 },
      }),
    )
    const open_ = () => {
      const s = screenState()
      return {
        why: s.why !== null,
        refusal: store().refusal !== null,
        save: s.saveOpen,
        shelf: s.shelfOpen,
        armed: s.armed !== null,
        note: s.noteEdit,
        joint: s.joint !== null,
      }
    }
    const steps: string[] = []
    for (let i = 0; i < 7; i++) {
      const was = open_()
      expect(escape()).toBe(false)
      const now = open_()
      const closed = (Object.keys(was) as (keyof typeof was)[]).filter((k) => was[k] && !now[k])
      steps.push(closed.join('+'))
    }
    expect(steps).toEqual(['why', 'refusal', 'save', 'shelf', 'armed', 'note', 'joint'])
    expect(screenState().refusalKey).toBeNull()
    expect(alert()).toBeNull()

    expect(escape()).toBe(true) // nothing left: the key is not taken
  })

  it('a parse error’s refusal is dismissed by Escape too', async () => {
    const { user } = await open()
    await type(user, 'Width', 'wide')
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(escape()).toBe(false)
    expect(alert()).toBeNull()
    expect(screenState().localRefusal).toBeNull()
  })

  it('while typing, Escape only cancels the input: the close-up typing opened stays for the next one', async () => {
    const { user } = await open()
    act(() => screenState().set({ armed: CUP }))
    await user.click(chip('Tenon length'))
    expect(screenState().joint).not.toBeNull()
    expect(screenState().armed).toBeNull() // opening a close-up disarms the tray (digest §3.1)

    await user.keyboard('{Escape}')
    expect(screenState().editing).toBeNull()
    expect(screenState().joint).not.toBeNull()
    expect(within(column()).queryByRole('textbox')).toBeNull()

    expect(escape()).toBe(false)
    expect(screenState().joint).toBeNull()
  })
})

describe('nonsense (review focus 4)', () => {
  it('−3, 0, an empty Width and 400 nines for Middle rails each end in a refusal; the door stays as it was', async () => {
    const { user, api } = await open()
    const boards = JSON.stringify(model().boards)
    // `ours`: the screen's own words (a parse error, or a size that must be more than 0), with no
    // refusal from the engine; else the engine's.
    const tries: [string, string, RegExp | string, boolean][] = [
      ['Width', '-3', 'Not changed. Width has to be more than 0.OK', true],
      ['Width', '0', 'Not changed. Width has to be more than 0.OK', true],
      ['Width', '', `Not changed. ${INCHES}OK`, true],
      ['Tenon length', '0', 'Not changed. Tenon length has to be more than 0.OK', true],
      ['Middle rails', '9'.repeat(400), `Not changed. ${WHOLE}OK`, true],
      ['Middle rails', '1.5', `Not changed. ${WHOLE}OK`, true],
      ['Stile width', '1000', /^Not changed\. .*no room between.*OK$/, false],
    ]
    for (const [label, text, says, ours] of tries) {
      await type(user, label, text)
      const box = await screen.findByRole('alert')
      if (typeof says === 'string') expect(box.textContent).toBe(says)
      else expect(box.textContent).toMatch(says)
      expect(store().refusal === null, `${label} ${text.slice(0, 8)}`).toBe(ours)
      expect(row(label).className).toContain('bad')
      expect(JSON.stringify(model().boards)).toBe(boards)
      noNaN()
      await user.click(within(box).getByRole('button', { name: 'OK' }))
    }
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('1000 for Width is a door the engine takes: the rails follow, with no NaN anywhere', async () => {
    const { user } = await open()
    await type(user, 'Width', '1000')
    expect(alert()).toBeNull()
    expect(model().boards.find((b) => b.id === 'brd_three_panel_3')!.dims.l).toBe(996)
    expect(chip('Width').getAttribute('aria-label')).toBe('Width, 1000″. Click to change.')
    noNaN()
    await settled()
  })
})
