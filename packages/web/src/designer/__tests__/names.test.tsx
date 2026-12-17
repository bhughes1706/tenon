import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { evaluateRules, seqIds, setDividerPosition, SHOP_DEFAULTS, splitSection } from '@tenon/core'
import type { FrameBlock, Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { railLengthWhy } from '../model/why.js'
import { useScreenStore } from '../screenStore.js'
import { leaveCloseUp, openJoint } from '../ui/transitions.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// Names, and the rules behind numbers (build 1, door layouts, Task 18; door design §5.2, §5.5): a
// part is renamed by hand and keeps its name through later layout edits; a set divider's position
// label says the name its divider has; a number that follows a rule says so in the why popover and
// can be made to follow it again; the next joint walks each split; and the story stick lists each
// mullion along the rail it meets. On the Shaker cabinet door (15 × 30, one panel) and the pocket
// door (42 × 80, two middle rails, three panels).

const SHAKER_BLOCK = 'blk_shaker_1'
const SHAKER_ROOT = 'sec_shaker_1'
const STILE_L = 'brd_shaker_1'
const STILE_R = 'brd_shaker_2'
const PANEL = 'brd_shaker_5'
const POCKET_BLOCK = 'blk_three_panel_1'
const TOP_SECTION = 'sec_three_panel_4' // the pocket door's top panel
const LOCK = 'brd_three_panel_6' // the lower middle rail: the "Lock rail" on this passage-size door
const INTER = 'brd_three_panel_7'
const TOP_RAIL = 'brd_three_panel_3'
const RULE = '0.6 × stile width, rounded down to 1/16″'

const shaker = (): Model => starter('Shaker cabinet door', { name: 'Shaker door' })
const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door' })
// The pocket door with the lower middle rail set 30″ from the bottom: a lock rail with a "Lock rail,
// centre from the bottom" number of its own, and the other rail nested in the section above it.
const lockSet = (): Model => change(pocket(), setDividerPosition(pocket(), POCKET_BLOCK, LOCK, 30, SHOP_DEFAULTS, seqIds('s')))
// The Shaker door split by one mullion.
const withMullion = (): Model => change(shaker(), splitSection(shaker(), SHAKER_BLOCK, SHAKER_ROOT, 'mullions', 1, SHOP_DEFAULTS, seqIds('m')))

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = (): Door => readDoor(model())!
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const stage = () => screen.getByRole('region', { name: 'The door' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const button = (name: string | RegExp) => within(card()).getByRole('button', { name })
const pick = (id: string | null) => act(() => screenState().set({ pick: id ? { part: id } : null, noteEdit: false }))
const settled = () => waitFor(() => expect(store().saving).toBe(false))
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
const cutNames = () => [...cut().querySelectorAll('tbody th button')].map((b) => b.textContent)
// The cut list's row for these boards names them together: "Left stile / Right stile".
const cutRow = (name: string) => cutNames().find((n) => n?.split(' / ').includes(name))
const block = (id: string): FrameBlock => model().blocks.find((b) => b.id === id) as FrameBlock
const nameOf = (id: string) => door().partById[id].name
const number = (name: string) => model().piece!.numbers.find((n) => n.name === name)!
const bannerAlert = () => screen.queryByRole('alert')

// What a layout is, for comparing one before and after an undo: its parts and numbers, whatever order
// they are listed in (an undo adds back to the end of a list), with no rev and nothing else.
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
const shape = (m: Model) => ({
  boards: byId(m.boards),
  joints: byId(m.joints),
  openings: byId(m.openings),
  blocks: byId(m.blocks),
  numbers: [...(m.piece?.numbers ?? [])].sort((p, q) => p.name.localeCompare(q.name)),
  hardware: byId(m.hardware),
})

// A phone has no numbers column: it only reads.
async function open(m: Model, heading = 'Shaker door', phone = false) {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name: heading })
  if (!phone) await within(column()).findByText('Width', { selector: '.nlab' })
  return harness
}

type User = Awaited<ReturnType<typeof open>>['user']

// Renames the picked part: opens Rename, puts `text` in the name's input (pasted), and saves with
// the Save button, or the key given.
async function rename(user: User, text: string, save: 'button' | '{Enter}' = 'button') {
  await user.click(button('Rename'))
  const box = within(card()).getByRole('textbox', { name: 'Part name' })
  await user.clear(box)
  if (text) await user.paste(text)
  if (save === 'button') await user.click(button('Save'))
  else await user.keyboard(save)
}

const mockPhone = () =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(max-width: 767px)',
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  )

afterEach(() => vi.restoreAllMocks())

describe('rename a part', () => {
  it('rename the left stile; a later split keeps the name; the cut list shows it', async () => {
    const { user, api } = await open(shaker())
    await pick(STILE_L)
    expect(title()).toBe('Left stile')
    expect(cutRow('Left stile')).toBe('Left stile / Right stile')
    const before = shape(model())
    const steps = store().undoStack.length

    await rename(user, 'Hinge-side stile')
    await settled()
    // the card, the drawing's part and the cut list say the name; the block knows Brian chose it
    expect(title()).toBe('Hinge-side stile')
    expect(nameOf(STILE_L)).toBe('Hinge-side stile')
    expect(block(SHAKER_BLOCK).renamed).toEqual([STILE_L])
    expect(cutRow('Hinge-side stile')).toBe('Hinge-side stile / Right stile')
    expect(cutRow('Left stile')).toBeUndefined()
    expect(within(card()).queryByRole('textbox')).toBeNull() // the input is gone, the link is back
    expect(button('Rename')).toBeTruthy()

    // one batch, one undo step: the new name, and the block's note of it
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    const ops = api.applyModelOps.mock.calls[0][2] as { op: string; id?: string; patch?: { name?: string } }[]
    expect(ops.map((o) => o.op)).toEqual(['update_board', 'set_block'])
    expect(ops[0]).toMatchObject({ id: STILE_L, patch: { name: 'Hinge-side stile' } })
    expect(store().undoStack).toHaveLength(steps + 1)

    // a later split: the layout's names are worked out again and his name stays
    await pick(PANEL)
    await user.click(button('Add a mullion'))
    await settled()
    expect(door().groups.some((g) => g.dir === 'mullions')).toBe(true)
    expect(nameOf(STILE_L)).toBe('Hinge-side stile')
    expect(nameOf(STILE_R)).toBe('Right stile')
    expect(block(SHAKER_BLOCK).renamed).toEqual([STILE_L])
    expect(cutRow('Hinge-side stile')).toBe('Hinge-side stile / Right stile')
    expect(cutRow('Mullion')).toBe('Mullion')

    // undoing the split, then the rename, is back where it began
    await act(async () => {
      await store().undo()
    })
    expect(nameOf(STILE_L)).toBe('Hinge-side stile')
    await act(async () => {
      await store().undo()
    })
    expect(shape(model())).toEqual(before)
    noNaN()
  })

  it('Enter saves, with the name trimmed; the right stile is named on its own', async () => {
    const { user } = await open(shaker())
    await pick(STILE_R)
    await rename(user, '  Latch stile  ', '{Enter}')
    await settled()
    expect(nameOf(STILE_R)).toBe('Latch stile')
    expect(nameOf(STILE_L)).toBe('Left stile')
    expect(block(SHAKER_BLOCK).renamed).toEqual([STILE_R])
    expect(title()).toBe('Latch stile')
  })

  it('a name with nothing in it is refused here, and nothing is sent', async () => {
    const { user, api } = await open(shaker())
    await pick(STILE_L)
    const steps = store().undoStack.length
    await rename(user, '   ')
    expect(within(screen.getByRole('alert')).getByText('Not changed.')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('A part needs a name.')
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(store().undoStack).toHaveLength(steps)
    expect(nameOf(STILE_L)).toBe('Left stile')
    // the input is still open, so the name can be written
    expect(within(card()).getByRole('textbox', { name: 'Part name' })).toBeTruthy()
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'OK' }))
    expect(bannerAlert()).toBeNull()
    await user.clear(within(card()).getByRole('textbox', { name: 'Part name' }))
    await user.paste('Jamb')
    await user.click(button('Save'))
    await settled()
    expect(nameOf(STILE_L)).toBe('Jamb')
  })

  it('Cancel and Escape close it and send nothing; Escape leaves the pick alone', async () => {
    const { user, api } = await open(shaker())
    await pick(STILE_L)
    await user.click(button('Rename'))
    await user.clear(within(card()).getByRole('textbox', { name: 'Part name' }))
    await user.paste('Something else')
    await user.click(button('Cancel'))
    expect(within(card()).queryByRole('textbox')).toBeNull()
    expect(title()).toBe('Left stile')

    await user.click(button('Rename'))
    expect((within(card()).getByRole('textbox', { name: 'Part name' }) as HTMLInputElement).value).toBe('Left stile') // starts from its name
    await user.keyboard('{Escape}')
    expect(within(card()).queryByRole('textbox')).toBeNull()
    expect(screenState().pick).toEqual({ part: STILE_L })
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(nameOf(STILE_L)).toBe('Left stile')
  })

  it('saving the name it has sends nothing', async () => {
    const { user, api } = await open(shaker())
    await pick(STILE_L)
    await rename(user, 'Left stile')
    expect(within(card()).queryByRole('textbox')).toBeNull()
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(block(SHAKER_BLOCK).renamed).toEqual([])
  })

  it('picking another part closes it', async () => {
    const { user } = await open(shaker())
    await pick(STILE_L)
    await user.click(button('Rename'))
    expect(within(card()).getByRole('textbox', { name: 'Part name' })).toBeTruthy()
    await pick(PANEL)
    expect(within(card()).queryByRole('textbox')).toBeNull()
  })

  it('phone: no Rename', async () => {
    mockPhone()
    await open(shaker(), 'Shaker door', true)
    await pick(STILE_L)
    expect(title()).toBe('Left stile')
    expect(within(card()).queryByRole('button', { name: 'Rename' })).toBeNull()
    expect(within(card()).queryAllByRole('button').map((b) => b.textContent)).toEqual(['Show the whole door'])
  })

  it('a rail renamed by hand is left out when the others are worked out again', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(LOCK)
    expect(title()).toBe('Lock rail')
    await rename(user, 'Handle rail')
    await settled()
    expect(nameOf(LOCK)).toBe('Handle rail')
    expect(nameOf(INTER)).toBe('Intermediate rail')

    // a shorter door: its middle rails are no longer lock and intermediate rails
    await user.click(within(column()).getByRole('button', { name: /^Height, 80″/ }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Height' }))
    await user.paste('50')
    await user.keyboard('{Enter}')
    await settled()
    expect(nameOf(LOCK)).toBe('Handle rail')
    expect(nameOf(INTER)).toBe('Middle rail')
  })
})

describe('a set divider’s position label follows its name', () => {
  const chip = (name: string) => button(new RegExp(`^${name}, centre from the bottom, 30″\\. Click to change\\.$`))

  it('a door made shorter renames its lock rail; its position chip says the new name', async () => {
    const { user } = await open(lockSet(), 'Pocket door')
    await pick(LOCK)
    expect(title()).toBe('Lock rail')
    expect(number('pos_1').label).toBe('Lock rail, centre from the bottom')
    expect(chip('Lock rail')).toBeTruthy()

    const steps = store().undoStack.length
    await user.click(within(column()).getByRole('button', { name: /^Height, 80″/ }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Height' }))
    await user.paste('50')
    await user.keyboard('{Enter}')
    await settled()
    const renamedTo = nameOf(LOCK)
    expect(renamedTo).not.toBe('Lock rail')
    expect(renamedTo).toMatch(/^Middle rail/)
    expect(title()).toBe(renamedTo)
    expect(number('pos_1').label).toBe(`${renamedTo}, centre from the bottom`)
    expect(button(new RegExp(`^${renamedTo}, centre from the bottom, 30″\\. Click to change\\.$`))).toBeTruthy()
    // the rename and its relabel are in the one undo step
    expect(store().undoStack).toHaveLength(steps + 1)
    await act(async () => {
      await store().undo()
    })
    expect(nameOf(LOCK)).toBe('Lock rail')
    expect(number('pos_1').label).toBe('Lock rail, centre from the bottom')
  })

  it('a rename by hand says the same; one undo step, and the label is back with it', async () => {
    const { user } = await open(lockSet(), 'Pocket door')
    await pick(LOCK)
    const before = shape(model())
    const steps = store().undoStack.length
    await rename(user, 'Handle rail')
    await settled()
    expect(title()).toBe('Handle rail')
    expect(number('pos_1').label).toBe('Handle rail, centre from the bottom')
    expect(chip('Handle rail')).toBeTruthy()
    expect(store().undoStack).toHaveLength(steps + 1)
    await act(async () => {
      await store().undo()
    })
    expect(shape(model())).toEqual(before)
  })
})

describe('number rules in the why popover', () => {
  const dialog = (name: string) => screen.getByRole('dialog', { name })
  // The top rail's length label on the drawing: a click opens where it comes from.
  const lengthLabel = () => within(stage()).getByRole('button', { name: /^Top rail length, .*Click to see where it comes from\.$/ })
  const notes = (pop: HTMLElement) => [...pop.querySelectorAll('.rulenote p')].map((p) => p.textContent)

  it('tenon length shows its rule; typing 2 1/2 makes it yours; Follow the rule again brings 3 back', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(TOP_RAIL)
    expect(number('tenon_len')).toMatchObject({ value: 3, follows: true, source: 'how_i_build' })

    // it follows: the rule, and where it started
    await user.click(lengthLabel())
    let pop = dialog('Top rail length')
    expect(notes(pop)).toEqual(['Tenon length, 3″', `Follows: ${RULE}.`, 'From How I build.'])
    expect(within(pop).queryByRole('button', { name: 'Follow the rule again' })).toBeNull()

    // type 2 1/2 in the violet tenon: the number is yours now and keeps its rule
    await user.click(within(pop).getAllByRole('button', { name: 'tenon, 3″. Click to change.' })[0])
    const box = within(column()).getByRole('textbox', { name: 'Tenon length' })
    await user.clear(box)
    await user.paste('2 1/2')
    await user.keyboard('{Enter}')
    await settled()
    expect(number('tenon_len')).toMatchObject({ value: 2.5, follows: false })
    expect(number('tenon_len').rule).not.toBeNull()

    // a joint size typed in the column opens its close-up; back out to the door for the label
    expect(screenState().joint?.key).toBe('top')
    act(() => leaveCloseUp())

    // the popover now says it is yours, what the rule would give, and offers to follow it again
    await user.click(lengthLabel())
    pop = dialog('Top rail length')
    expect(notes(pop)).toEqual(['Tenon length, 2 1/2″', `Yours. Its rule would give 3″: ${RULE}.`, 'From How I build.'])
    const steps = store().undoStack.length
    await user.click(within(pop).getByRole('button', { name: 'Follow the rule again' }))
    await settled()
    expect(number('tenon_len')).toMatchObject({ value: 3, follows: true })
    expect(store().undoStack).toHaveLength(steps + 1)
    expect(screen.queryByRole('dialog')).toBeNull() // an edit closes the popover

    // and it reads as it did
    await user.click(lengthLabel())
    expect(notes(dialog('Top rail length'))).toEqual(['Tenon length, 3″', `Follows: ${RULE}.`, 'From How I build.'])
    noNaN()
  })

  it('a phone is not offered Follow the rule again', async () => {
    mockPhone()
    await open(change(pocket(), [{ op: 'set_number', name: 'tenon_len', value: 2.5 }]), 'Pocket door', true)
    const m = model()
    const why = railLengthWhy(m, evaluateRules(m).explain, door(), TOP_RAIL)
    act(() => screenState().set({ why: { x: 300, y: 200, stack: [why] } }))
    const pop = dialog('Top rail length')
    expect(notes(pop)).toContain(`Yours. Its rule would give 3″: ${RULE}.`)
    expect(within(pop).queryByRole('button', { name: 'Follow the rule again' })).toBeNull()
  })

  it('a number with no rule has no note: the sum between the stiles', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(TOP_RAIL)
    await user.click(lengthLabel())
    await user.click(within(dialog('Top rail length')).getByRole('button', { name: 'between the stiles, 32″. Click to see where it comes from.' }))
    const pop = dialog('Between the stiles')
    expect(pop.querySelector('.rulenote')).toBeNull()
  })
})

describe('the next joint', () => {
  it('Next joint walks top, bottom, then each split', async () => {
    const { user } = await open(lockSet(), 'Pocket door')
    act(() => openJoint('top'))
    const bar = () => stage().querySelector<HTMLElement>('.jbar')!
    const keys: string[] = []
    const titles: string[] = []
    const rails = door().groups.filter((g) => g.dir === 'rails')
    for (let i = 0; i < rails.length; i++) {
      keys.push(screenState().joint!.key)
      titles.push(title()!)
      await user.click(within(bar()).getByRole('button', { name: /^Next: / }))
    }
    // the door's groups in order: the top rail, the bottom rail, then each split of rails
    expect(rails.length).toBeGreaterThanOrEqual(4)
    expect(keys).toEqual(rails.map((g) => g.key))
    expect(keys.slice(0, 2)).toEqual(['top', 'bottom'])
    expect(new Set(keys).size).toBe(keys.length)
    expect(titles[0]).toBe('Top rail into the left stile')
    expect(titles[1]).toBe('Bottom rail into the left stile')
    expect(titles.slice(2).every((t) => /^(Lock rail|Intermediate rail|Middle rail) into the left stile$/.test(t))).toBe(true)
    // one more press is back at the top
    expect(screenState().joint!.key).toBe('top')
  })
})

describe('the story stick', () => {
  const tables = () => [...cut().querySelectorAll('table')]
  const stick = (name: string) => within(cut()).getByRole('table', { name })
  const rows = (t: HTMLElement) => [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent))
  const stickNames = () => tables().map((t) => t.getAttribute('aria-label')).filter((n) => n?.endsWith('(story stick)'))

  it('the story stick lists the mullion along its rail', async () => {
    // the top panel of the pocket door split by one mullion: it goes into the intermediate rail
    // below it and the top rail above it, each with a mortise for its tenon
    const base = pocket()
    await open(change(base, splitSection(base, POCKET_BLOCK, TOP_SECTION, 'mullions', 1, SHOP_DEFAULTS, seqIds('a'))), 'Pocket door')
    // each stile's own stick is as it was: the four rails
    for (const s of ['Left stile', 'Right stile']) {
      expect(rows(stick(`${s} layout (story stick)`)).map((r) => r[0])).toEqual(['Bottom rail', 'Lock rail', 'Intermediate rail', 'Top rail'])
    }

    // each rail the mullion goes into lists it, measured along from the left edge of the door
    expect(stickNames()).toEqual([
      'Left stile layout (story stick)',
      'Right stile layout (story stick)',
      'Intermediate rail layout (story stick)',
      'Top rail layout (story stick)',
    ])
    const inter = stick('Intermediate rail layout (story stick)')
    expect([...inter.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['Mullion', 'Mullion edges', 'Mortises'])
    expect(rows(inter)).toEqual([['Mullion', '18 1/2 to 23 1/2', '19 to 23']])
    expect(rows(stick('Top rail layout (story stick)'))).toEqual([['Mullion', '18 1/2 to 23 1/2', '19 to 23']])
    expect(within(cut()).getAllByText(/^Inches along from the left edge of the door\. Mortises 1\/2″ wide, 2 3\/8″ deep, centred on the edge the mullions meet\.$/)).toHaveLength(2)
    noNaN()
  })

  it('a mullion with a stub tenon has no mortise to cut', async () => {
    await open(withMullion())
    expect(stickNames()).toEqual([
      'Left stile layout (story stick)',
      'Right stile layout (story stick)',
      'Bottom rail layout (story stick)',
      'Top rail layout (story stick)',
    ])
    expect(rows(stick('Bottom rail layout (story stick)'))).toEqual([['Mullion', '6 3/8 to 8 5/8', 'None']])
    expect(within(cut()).getAllByText('Inches along from the left edge of the door.')).toHaveLength(2)
  })

  it('a rename shows on the stick; a door with no mullion has none of these', async () => {
    const { user } = await open(withMullion())
    const mull = door().groups.find((g) => g.dir === 'mullions')!.ids[0]
    await pick(mull)
    await rename(user, 'Centre post')
    await settled()
    expect(rows(stick('Bottom rail layout (story stick)'))[0][0]).toBe('Centre post')
  })

  it('a door with no mullion has only the stiles’', async () => {
    await open(pocket(), 'Pocket door')
    expect(tables().map((t) => t.getAttribute('aria-label')).filter(Boolean)).toEqual(['Left stile layout (story stick)', 'Right stile layout (story stick)'])
  })
})

describe('a rail that goes into a mullion says so', () => {
  // The Shaker door split by a mullion, and its right section by a rail: the rail's left end goes
  // into the mullion, its right end into the right stile.
  const nested = (): { m: Model; right: string } => {
    const base = withMullion()
    const right = (base.blocks[0] as FrameBlock).root.split!.sections[1].id
    return { m: change(base, splitSection(base, SHAKER_BLOCK, right, 'rails', 1, SHOP_DEFAULTS, seqIds('r'))), right }
  }
  const labels = () =>
    within(stage())
      .queryAllByRole('button', { name: /\. Click to (change|see where it comes from)\.$/ })
      .map((b) => b.getAttribute('aria-label'))

  it('the close-up: Middle rail into the mullion, from the names, never "stile"', async () => {
    const { m, right } = nested()
    await open(m)
    act(() => openJoint(right))
    expect(title()).toBe('Middle rail into the mullion')
    expect(card().textContent).not.toMatch(/into the (left )?stile/i)
    const facts = [...card().querySelectorAll('.fact')].map((f) => f.querySelector('.fk')!.textContent)
    expect(facts.join(' ')).toMatch(/mullion/)
    expect(facts.join(' ')).not.toMatch(/stile/i)
    // the sizes on the drawing say what the rail goes into too
    expect(labels().some((l) => l!.startsWith('Mullion width, '))).toBe(true)
    expect(labels().some((l) => l!.startsWith('Stile width, '))).toBe(false)
  })

  const factKeys = () => [...card().querySelectorAll('.fact')].map((f) => f.querySelector('.fk')!.textContent!)
  const factTexts = () => [...card().querySelectorAll('.fact')].map((f) => `${f.querySelector('.fk')!.textContent}: ${f.querySelector('.fv')!.textContent}`)

  it('a stile Brian renamed "Stile B" is still the stile in the facts (R59)', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick('brd_three_panel_1')
    await rename(user, 'Stile B')
    await settled()
    act(() => openJoint('top'))
    expect(title()).toBe('Top rail into the stile b') // the title says the board's name
    expect(factKeys()).toEqual(expect.arrayContaining(['End of the stile', 'Into the stile', 'Panel into the stile grooves']))
    expect(factTexts().join('\n')).not.toMatch(/\bthe b\b|\bof b\b/i)
    expect(labels().some((l) => l!.startsWith('Stile width, '))).toBe(true)
  })

  it('a mullion Brian renamed "Mullion B" is still the mullion in the facts (R59)', async () => {
    const { m, right } = nested()
    const { user } = await open(m)
    const mullion = door().groups.find((g) => g.dir === 'mullions')!.ids[0]
    await pick(mullion)
    await rename(user, 'Mullion B')
    await settled()
    act(() => openJoint(right))
    expect(factKeys().some((k) => /mullion/.test(k))).toBe(true)
    expect(factTexts().join('\n')).not.toMatch(/\bthe b\b|\bof b\b|\bthe stile\b/i)
    expect(labels().some((l) => l!.startsWith('Mullion width, '))).toBe(true)
  })

  it('on the door: the rail is between the mullion and the stile', async () => {
    const { m, right } = nested()
    await open(m)
    await pick(door().groups.find((g) => g.key === right)!.ids[0])
    expect(labels().some((l) => l!.startsWith('Between the mullion and the stile, '))).toBe(true)
    expect(labels().some((l) => l!.startsWith('Between the stiles'))).toBe(false)
  })
})
