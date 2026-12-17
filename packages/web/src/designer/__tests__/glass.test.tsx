import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { SHOP_DEFAULTS, makeEmptyModel, seqIds, setSectionFill } from '@tenon/core'
import type { Model, ShopDefaults } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readDoor } from '../model/door.js'
import type { Door, DoorPart } from '../model/door.js'
import { jointKindOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// Glass on the card and in the cut list (build 1, door layouts, Task 17; door design §5.5, §5.6): a
// panel's "Holds" (Panel or Glass), the glass card with "Held by" (groove then rout, rabbet first, in
// the groove), the "Glass" group of the cut list under the wood, the stops, and the numbers glass adds.
// On the Shaker cabinet door (15 × 30, one panel).

const SHAKER_BLOCK = 'blk_shaker_1'
const SHAKER_ROOT = 'sec_shaker_1'
const PANEL = 'brd_shaker_5'
const SUB = '11 1/8″ × 25 5/8″, 1/8″ glass'
const PLACES = {
  rout_after: 'Grooved like a panel. After glue-up, rout the back of the groove away and square the corners.',
  rabbet_first: 'Rabbeted before glue-up. The rails get long-and-short shoulders.',
  in_groove: "Set in the groove. It can't be replaced without taking the door apart.",
} as const
const RABBET_FIRST_NOTE = 'Rabbet 3/8″ × 1/2″ on the back before glue-up; long-and-short shoulders.'
const ROUT_NOTE = 'Rabbet 3/8″ × 1/2″ on the back, routed after glue-up inside the glass opening; square the corners by hand.'
const GLASS_NUMBERS = ['Glass thickness', 'Glass clearance', 'Glass rabbet width', 'Glass seat', 'Glass stop thickness']

const shaker = (): Model => starter('Shaker cabinet door', { name: 'Shaker door' })
// The Shaker door with its one panel glass, held `held` the way the screen makes it.
const withGlass = (held: 'rout_after' | 'rabbet_first' | 'in_groove', m: Model = shaker()): Model =>
  change(m, setSectionFill(m, SHAKER_BLOCK, SHAKER_ROOT, { kind: 'glass', held }, SHOP_DEFAULTS, seqIds('g')))

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = (): Door => readDoor(model())!
const glassPart = (): DoorPart => door().parts.find((p) => p.role === 'glass')!
const stops = (): DoorPart[] => door().parts.filter((p) => p.role === 'stop')
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const heads = () => within(card()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const lines = () => [...card().querySelectorAll('.place')].map((p) => p.textContent)
const sub = () => card().querySelector('.sub')!.textContent
const group = (name: string) => within(card()).getByRole('group', { name })
const choice = (of: string, name: string) => within(group(of)).getByRole('button', { name }) as HTMLButtonElement
const holds = (name: string) => choice('What the section holds', name)
const heldBy = (name: string) => choice('How the glass is held', name)
const pressed = (of: string) =>
  within(group(of))
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)
const pick = (id: string | null) => act(() => screenState().set({ pick: id ? { part: id } : null, noteEdit: false }))
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// A size cell as it is drawn: the whole number, then the stacked fraction as n/d.
const shown = (cell: Element): string =>
  [
    cell.querySelector('.num > span')?.textContent ?? '',
    ...[...cell.querySelectorAll('.fr')].map((f) => `${f.querySelector('.fn')!.textContent}/${f.querySelector('.fd')!.textContent}`),
  ]
    .filter(Boolean)
    .join(' ')
const woodRows = () => [...cut().querySelectorAll<HTMLTableRowElement>('table tbody:not(.glassrows) tr')]
const glassRows = () => [...cut().querySelectorAll<HTMLTableRowElement>('table tbody.glassrows tr')].filter((r) => r.querySelector('td'))
const nameOf = (r: Element) => r.querySelector('th button')?.textContent
const rowNamed = (name: string) => woodRows().find((r) => nameOf(r) === name)!
const rowNotes = (r: Element): string[] => [...r.querySelectorAll('th .rnote')].map((n) => n.textContent ?? '')
const qtyOf = (r: Element) => Number(r.querySelectorAll('td')[0].textContent)
const stage = () => screen.getByRole('region', { name: 'The door' })
const faces = (part: string) => [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${part}"]`)]
const columnLabels = () => [...column().querySelectorAll('.nlab')].map((l) => l.textContent)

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

async function open(m: Model, heading = 'Shaker door') {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name: heading })
  return harness
}

// Opens the piece with the shop's defaults held back until `release()` (R46).
async function openHolding(m: Model, shop?: ShopDefaults) {
  let release!: () => void
  const wait = new Promise<void>((resolve) => (release = resolve))
  const harness = renderScreen(m, { shopWait: wait, shop })
  await screen.findByRole('heading', { level: 1, name: 'Shaker door' }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name: 'Shaker door' })
  const arrive = () =>
    act(async () => {
      release()
      await new Promise((resolve) => setTimeout(resolve, 20)) // the read lands and the screen takes it
    })
  return { ...harness, release: arrive }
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

describe('Holds: a panel or glass', () => {
  it('Glass on the Shaker panel: a glass card, a Glass row, four stop rows', async () => {
    const { user, api } = await open(shaker())
    await pick(PANEL)
    expect(heads().slice(0, 2)).toEqual(['Divide this panel', 'Holds'])
    expect(pressed('What the section holds')).toEqual(['Panel'])

    await user.click(holds('Glass'))
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(door().panels).toHaveLength(0)

    // the pane is picked, and its card is the glass card
    expect(screenState().pick).toEqual({ part: glassPart().id })
    expect(title()).toBe('Glass')
    expect(sub()).toBe(SUB)
    expect(heads()).toEqual(['Holds', 'Held by'])
    expect(pressed('What the section holds')).toEqual(['Glass'])
    expect(pressed('How the glass is held')).toEqual(['Groove, then rout']) // How I build's default
    expect(lines()).toEqual([PLACES.rout_after])

    // the cut list: the stops are wood (4 of them, in two rows), the glass its own group below
    const stopRows = woodRows().filter((r) => nameOf(r) === 'Glass stop')
    expect(stopRows).toHaveLength(2)
    expect(stopRows.reduce((n, r) => n + qtyOf(r), 0)).toBe(4)
    expect(stops()).toHaveLength(4)
    expect(woodRows().some((r) => nameOf(r) === 'Glass')).toBe(false)

    const heading = within(cut().querySelector('tbody.glassrows')!.querySelector('tr')!).getByRole('rowheader', { name: 'Glass' })
    expect(heading.getAttribute('scope')).toBe('rowgroup') // heads the group's rows (R55)
    const rows = glassRows()
    expect(rows).toHaveLength(1)
    expect(nameOf(rows[0])).toBe('Glass')
    const cells = [...rows[0].querySelectorAll('td')]
    expect(cells).toHaveLength(4) // the count and the three sizes: no board feet
    expect([cells[0].textContent, ...cells.slice(1).map(shown)]).toEqual(['1', '25 5/8', '11 1/8', '1/8'])
    expect(rowNotes(rows[0])[0]).toBe('1/8″ glass')
    expect(cut().querySelector('.bf')!.textContent).toMatch(/^About \d+(\.\d)? board feet of black cherry, before waste\.$/)

    // what changed, in the strip: the glass and its stops came in (and the panel went: "and 1 more")
    const strip = screen.getByRole('status')
    expect(within(strip).getByText('Glass: added')).toBeTruthy()
    expect(within(strip).getAllByText('Glass stop: added')).toHaveLength(2) // two rows of two
    expect(within(strip).getByText('and 1 more')).toBeTruthy()
    noNaN()
    await settled()
  })

  it('the drawing paints the pane in the glass colour at 0.6, and the stops as wood', async () => {
    await open(withGlass('rout_after'))
    const pane = faces(glassPart().id)
    expect(pane.length).toBeGreaterThan(0)
    for (const f of pane) {
      expect(f.getAttribute('fill')).toBe('var(--dz-glass)')
      expect(f.getAttribute('fill-opacity')).toBe('0.6')
    }
    for (const stop of stops()) {
      expect(faces(stop.id).length).toBeGreaterThan(0)
      for (const f of faces(stop.id)) {
        expect(f.getAttribute('fill')).toMatch(/^rgb\(/)
        expect(f.hasAttribute('fill-opacity')).toBe(false)
      }
    }
  })

  it('the row of the glass picks the pane, and hovering it lights the pane', async () => {
    const { user } = await open(withGlass('rout_after'))
    await user.hover(glassRows()[0])
    expect(screenState().hoverRow).toBe(`row:${glassPart().id}`)
    await user.click(within(glassRows()[0]).getByRole('button', { name: 'Glass' }))
    expect(screenState().pick).toEqual({ part: glassPart().id })
    expect(title()).toBe('Glass')
    expect(glassRows()[0].className).toContain('picked')
  })

  it('Panel on the glass card puts a panel back, and the pane and its stops go', async () => {
    const { user } = await open(withGlass('rout_after'))
    await pick(glassPart().id)
    await user.click(holds('Panel'))
    expect(door().panels).toHaveLength(1)
    expect(door().parts.some((p) => p.role === 'glass' || p.role === 'stop')).toBe(false)
    expect(screenState().pick).toEqual({ part: door().panels[0] })
    expect(title()).toBe('Panel')
    expect(glassRows()).toHaveLength(0)
    expect(cut().querySelector('tbody.glassrows')).toBeNull()
    await settled()
  })

  it('a stop shows the glass card’s choices; changing the way picks the new pane', async () => {
    const { user } = await open(withGlass('rout_after'))
    await pick(stops()[0].id)
    expect(title()).toBe('Glass stop')
    expect(lines()).toEqual(['Holds the glass in its rabbet.']) // a stop's own words, not the pane's (R56c)
    expect(heads()).toEqual(['Holds', 'Held by'])
    await user.click(heldBy('In the groove'))
    expect(stops()).toHaveLength(0)
    expect(screenState().pick).toEqual({ part: glassPart().id })
    expect(title()).toBe('Glass')
    await settled()
  })

  it('Glass starts held the way How I build says', async () => {
    const shop = { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, glass_held: 'in_groove' as const } }
    const { user, api } = renderScreen(shaker(), { shop })
    await screen.findByRole('heading', { level: 1, name: 'Shaker door' }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    await within(side()).findByRole('heading', { level: 2, name: 'Shaker door' })
    await waitFor(() => expect(api.getHowIBuild).toHaveBeenCalled())
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0)) // the shop's defaults arrive
    })
    await pick(PANEL)
    await user.click(holds('Glass'))
    expect(pressed('How the glass is held')).toEqual(['In the groove'])
    expect(stops()).toHaveLength(0)
    await settled()
  })
})

describe('Held by: the three ways', () => {
  it('Rabbet first adds the long-and-short note to the rails’ rows', async () => {
    const { user } = await open(withGlass('rout_after'))
    await pick(glassPart().id)
    // routed after glue-up: the parts round the glass say so, and the rails' shoulders are square
    expect(rowNotes(rowNamed('Top rail'))).toContain(ROUT_NOTE)
    expect(rowNotes(rowNamed('Top rail'))).toContain('10 1/2″ between shoulders')

    await user.click(heldBy('Rabbet first'))
    expect(pressed('How the glass is held')).toEqual(['Rabbet first'])
    expect(lines()).toEqual([PLACES.rabbet_first])
    for (const name of ['Top rail', 'Bottom rail']) {
      const notes = rowNotes(rowNamed(name))
      expect(notes).toContain('10 1/2″ between shoulders, 11 1/4″ on the back')
      expect(notes).toContain(RABBET_FIRST_NOTE)
      expect(notes).not.toContain(ROUT_NOTE)
    }
    expect(rowNotes(rowNamed('Left stile / Right stile'))).toContain(RABBET_FIRST_NOTE)
    expect(stops()).toHaveLength(4)
    // the engine's steps at the four corners
    const stepped = model().joints.filter((j) => j.type === 'mortise_tenon' && (j.params as { step: number }).step > 0)
    expect(stepped).toHaveLength(4)
    noNaN()
    await settled()
  })

  it('Groove, then rout takes the long-and-short note away again', async () => {
    const { user } = await open(withGlass('rabbet_first'))
    await pick(glassPart().id)
    expect(pressed('How the glass is held')).toEqual(['Rabbet first'])
    await user.click(heldBy('Groove, then rout'))
    const notes = rowNotes(rowNamed('Top rail'))
    expect(notes).toContain('10 1/2″ between shoulders')
    expect(notes.some((n) => n.includes('between shoulders,'))).toBe(false) // square shoulders: the one length
    expect(notes).toContain(ROUT_NOTE)
    await settled()
  })

  it('In the groove: no stops', async () => {
    const { user } = await open(withGlass('rout_after'))
    await pick(glassPart().id)
    expect(stops()).toHaveLength(4)
    await user.click(heldBy('In the groove'))
    expect(pressed('How the glass is held')).toEqual(['In the groove'])
    expect(lines()).toEqual([PLACES.in_groove])
    expect(stops()).toHaveLength(0)
    expect(woodRows().some((r) => nameOf(r) === 'Glass stop')).toBe(false)
    expect(glassRows()).toHaveLength(1)
    // no rabbet round the glass: the rows carry no rabbet note
    expect(woodRows().flatMap(rowNotes).some((n) => n.startsWith('Rabbet'))).toBe(false)
    expect(model().openings.find((o) => o.name === 'Glass')).toMatchObject({ rabbet: null })
    noNaN()
    await settled()
  })

  it('a way the corner joints can’t take is refused in shop words, and the glass stays as it was', async () => {
    const base = withGlass('rout_after')
    const loose = change(base, jointKindOps(base, readDoor(base)!, 'top', 'loose'))
    const { user, api } = await open(loose)
    await pick(glassPart().id)
    await settled()
    const before = model()
    const posts = api.applyModelOps.mock.calls.length

    await user.click(heldBy('Rabbet first'))

    const alert = await screen.findByRole('alert')
    expect(alert.querySelector('.rmsg')!.textContent).toBe(
      "Not changed. Rabbet first needs long-and-short shoulders where Top rail meets Left stile, and a loose tenon can't take them. " +
        'Hold the glass by routing after glue-up, or in the groove.',
    )
    expect(model()).toBe(before)
    expect(api.applyModelOps.mock.calls).toHaveLength(posts)
    expect(pressed('How the glass is held')).toEqual(['Groove, then rout'])
    noNaN()
  })
})

describe('one undo after each change', () => {
  it('Panel again round-trips; one undo per change', async () => {
    const { user } = await open(shaker())
    await pick(PANEL)
    const start = shape(model())
    const steps = store().undoStack.length
    const startRows = [...woodRows()].map((r) => [nameOf(r), qtyOf(r), ...[...r.querySelectorAll('td.n')].map(shown), ...rowNotes(r)])

    const shapes = [start]
    const changes: (() => Promise<void>)[] = [
      () => user.click(holds('Glass')),
      () => user.click(heldBy('Rabbet first')),
      () => user.click(heldBy('In the groove')),
      () => user.click(holds('Panel')),
    ]
    for (const [i, run] of changes.entries()) {
      await run()
      await settled()
      expect(store().undoStack).toHaveLength(steps + i + 1)
      expect(shape(model())).not.toEqual(shapes[i])
      shapes.push(shape(model()))
    }

    // Panel again: the door as it began, apart from the new panel's own ids
    expect(door().panels).toHaveLength(1)
    expect(shapes[4].numbers).toEqual(start.numbers) // the glass numbers went with the glass
    expect(shapes[4].joints).toEqual(start.joints) // and the steps with the stepped shoulders
    const byName = (m: typeof start) => [...m.boards].sort((p, q) => p.name.localeCompare(q.name)).map((b) => [b.name, b.dims, b.transform])
    expect(byName(shapes[4])).toEqual(byName(start))
    expect([...woodRows()].map((r) => [nameOf(r), qtyOf(r), ...[...r.querySelectorAll('td.n')].map(shown), ...rowNotes(r)])).toEqual(startRows)

    // one undo each, the exact model back every time
    for (let i = 3; i >= 0; i--) {
      await act(async () => {
        await store().undo()
      })
      expect(shape(model())).toEqual(shapes[i])
    }
    expect(store().undoStack).toHaveLength(steps)
    // and redo takes them forward again
    await act(async () => {
      await store().redo()
    })
    expect(shape(model())).toEqual(shapes[1])
  })
})

describe('the numbers glass adds', () => {
  it('are door-wide: in the column while the door has glass, gone with it', async () => {
    const { user } = await open(shaker())
    expect(columnLabels()).not.toContain('Glass thickness')
    await pick(PANEL)
    await user.click(holds('Glass'))
    for (const label of GLASS_NUMBERS) expect(columnLabels()).toContain(label)
    expect(within(column()).getByRole('button', { name: 'Glass thickness, 1/8″. Click to change.' })).toBeTruthy()
    expect(model().piece!.numbers.filter((n) => n.name.startsWith('glass_') || n.name === 'stop_t').every((n) => n.block === 'blk_shaker_1')).toBe(true)

    await user.click(holds('Panel'))
    for (const label of GLASS_NUMBERS) expect(columnLabels()).not.toContain(label)
    await settled()
  })

  it('in the groove: no rabbet, no stops, so no rabbet or stop numbers', async () => {
    await open(withGlass('in_groove'))
    expect(columnLabels()).toEqual(expect.arrayContaining(['Glass thickness', 'Glass clearance', 'Glass seat']))
    expect(columnLabels()).not.toContain('Glass rabbet width')
    expect(columnLabels()).not.toContain('Glass stop thickness')
  })

  it('typing the glass thickness moves the pane and the card’s size', async () => {
    const { user } = await open(withGlass('rout_after'))
    await pick(glassPart().id)
    await user.click(within(column()).getByRole('button', { name: 'Glass thickness, 1/8″. Click to change.' }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Glass thickness' }))
    await user.paste('3/16')
    await user.keyboard('{Enter}')
    expect(sub()).toBe('11 1/8″ × 25 5/8″, 3/16″ glass')
    await settled()
  })
})

describe('layout edits wait for How I build to load (R46)', () => {
  it('Holds and Held by are disabled while it loads; Glass takes the shop that arrives', async () => {
    const shop = { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, glass_held: 'rabbet_first' as const } }
    const { user, api, release } = await openHolding(shaker(), shop)
    await pick(PANEL)
    expect(holds('Glass').disabled).toBe(true)
    const before = model()
    await user.click(holds('Glass'))
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect(holds('Glass').disabled).toBe(false))
    await user.click(holds('Glass'))
    expect(pressed('How the glass is held')).toEqual(['Rabbet first']) // the loaded shop's, not the standard default
    await settled()
  })

  it('on the glass card too', async () => {
    const { user, api, release } = await openHolding(withGlass('rout_after'))
    await pick(glassPart().id)
    for (const name of ['Groove, then rout', 'Rabbet first', 'In the groove']) expect(heldBy(name).disabled).toBe(true)
    expect(holds('Panel').disabled).toBe(true)
    const before = model()
    await user.click(heldBy('In the groove'))
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect(heldBy('In the groove').disabled).toBe(false))
    await user.click(heldBy('In the groove'))
    expect(stops()).toHaveLength(0)
    await settled()
  })
})

describe('a phone reads the glass and changes nothing', () => {
  it('phone: the glass card reads, with no Holds or Held by controls', async () => {
    mockPhone()
    await open(withGlass('rabbet_first'))
    await pick(glassPart().id)
    expect(title()).toBe('Glass')
    expect(sub()).toBe(SUB)
    expect(lines()).toEqual([PLACES.rabbet_first])
    expect(heads()).toEqual([])
    expect(within(card()).queryByText('Holds')).toBeNull()
    expect(within(card()).queryByText('Held by')).toBeNull()
    expect(within(card()).queryAllByRole('button').map((b) => b.textContent)).toEqual(['Show the whole door'])

    // the glass is in the cut list on the phone too
    expect(glassRows()).toHaveLength(1)
    noNaN()
  })

  it('and a panel’s card has no Holds', async () => {
    mockPhone()
    await open(shaker())
    await pick(PANEL)
    expect(within(card()).queryByText('Holds')).toBeNull()
    expect(within(card()).queryByRole('button', { name: 'Glass' })).toBeNull()
  })
})

describe('a model that is not a door', () => {
  it('a glass board has its own Glass group under the wood rows, and no board feet', async () => {
    const board = (kind: 'board' | 'glass', id: string, name: string, t: number) => ({
      op: 'add_board',
      board: { id, name, kind, dims: { l: 24, w: 5.5, t }, species: 'spc_white_oak', transform: { pos: [0, kind === 'glass' ? 10 : 0, 0], rot: [0, 0, 0] } },
    })
    const m: Model = {
      ...change(makeEmptyModel('mdl_pane', 'A pane'), [board('glass', 'brd_pane', 'Pane', 0.125), board('board', 'brd_plank', 'Plank', 0.75)]),
      doc_version: 1,
    }
    renderScreen(m)
    await screen.findByRole('heading', { level: 1, name: 'A pane' }, { timeout: 5000 })
    await within(cut()).findByRole('heading', { level: 2, name: "What you'll cut" })
    expect(woodRows().map(nameOf)).toEqual(['Plank'])
    expect(glassRows().map(nameOf)).toEqual(['Pane'])
    expect(within(cut().querySelector('tbody.glassrows')!).getByText('Glass')).toBeTruthy()
    expect(rowNotes(glassRows()[0])[0]).toBe('1/8″ glass')
    expect(glassRows()[0].querySelectorAll('td')).toHaveLength(4)
    expect(cut().querySelector('.sub')!.textContent).toBe('White oak.')
  })
})
