import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { makeEmptyModel } from '@tenon/core'
import type { Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { jointKindOps, numberOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// What you'll cut (digest §5, §2.13): the live cut list with its flashes and the "what changed"
// strip, the stile's story stick, and the hardware list. On the pocket door: the three-panel door
// from the Doors shelf, 42 × 80 × 1 3/4, two middle rails, three panels.

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const SHALLOW = 'At its driest it sits 7/32″ into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels.'
const NO_HARDWARE = 'Nothing on the door yet. Drag hardware from the bottom of the screen onto a face.'
const SWING = "Panels allow for a 4% seasonal swing in the wood's moisture. Change it in Settings."
const CUP = 'Flush cup pull, 2″ round'
// The rows' names, from the names of the parts each holds (cutView's rowNameOf).
const STILES = 'Left stile / Right stile'
const MIDS = 'Lock rail / Intermediate rail'
const PANELS = 'Panel'

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const banner = () => screen.getByRole('banner')
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const tables = () => [...cut().querySelectorAll('table')]
const cutTable = () => tables()[0]
const rows = (table: Element = cutTable()) => [...table.querySelectorAll<HTMLTableRowElement>('tbody tr')]
const rowOf = (name: string) => rows().find((r) => r.querySelector('th button')?.textContent === name)!
const stripOf = () => screen.queryByRole('status')
// A size cell as it is drawn: the whole number, then the stacked fraction as n/d.
const shown = (cell: Element): string =>
  [
    cell.querySelector('.num > span')?.textContent ?? '',
    ...[...cell.querySelectorAll('.fr')].map((f) => `${f.querySelector('.fn')!.textContent}/${f.querySelector('.fd')!.textContent}`),
  ]
    .filter(Boolean)
    .join(' ')
// A row as written: name, count, then its three sizes.
const written = (r: Element): string[] => {
  const cells = [...r.querySelectorAll('td')]
  return [r.querySelector('th button')!.textContent!, cells[0].textContent!, ...cells.slice(1).map(shown)]
}
const rowNotes = (r: Element): string[] => [...r.querySelectorAll('th .rnote')].map((n) => n.textContent!)
const flashed = () => rows().filter((r) => /flash[AB]/.test(r.className)).map((r) => r.querySelector('th button')!.textContent)
const hasMore = (n: number) => within(stripOf()!).getByText(`and ${n} more`)
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/)

async function open(m: Model = pocket(), heading = 'Pocket door') {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(cut()).findByRole('heading', { level: 2, name: "What you'll cut" })
  return harness
}

// The posts the screen has sent settle (the server's answer lands).
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// matchMedia answering yes to "prefers reduced motion"; restore it after.
function reducedMotion() {
  return vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  )
}

// Types a new width in the numbers column and presses Enter. Synchronous (fireEvent), so it can
// run with the timers faked: user-event waits on timers that nobody advances.
function setWidth(value: string) {
  const column = screen.getByRole('complementary', { name: 'Your numbers' })
  fireEvent.click(within(column).getByRole('button', { name: /^Width, .*Click to change\.$/ }))
  const box = within(column).getByRole('textbox', { name: /^Width/ })
  fireEvent.change(box, { target: { value } })
  fireEvent.keyDown(box, { key: 'Enter' })
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const doorOf = (m: Model): Door => readDoor(m)!
const withKind = (m: Model, key: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), key, kind))
const placement = (id: string, face: 'front' | 'back', on = 'brd_three_panel_1') => ({
  op: 'add_hardware',
  placement: {
    id,
    type: { kind: 'flush_pull', name: CUP, size: [2, 2, 0.125], unit_cost: null, supplier: null },
    on,
    face,
    u: { from: 'min', dist: 2.5 },
    v: { from: 'min', dist: 36 },
  },
})

describe('the table', () => {
  it('is a section called “What you’ll cut”, with the wood and the stock under the heading', async () => {
    await open()
    expect(cut().tagName).toBe('SECTION')
    expect(within(cut()).getByRole('heading', { level: 2 }).textContent).toBe("What you'll cut")
    expect(cut().querySelector('.sub')!.textContent).toBe('White oak. Frame from 1 3/4″ stock, panels 1/2″ thick.')
    noNaN()
  })

  it('has the columns Part, No., Length, Width and Thick', async () => {
    await open()
    const heads = [...cutTable().querySelectorAll('thead th')]
    expect(heads.map((h) => h.textContent)).toEqual(['Part', 'No.', 'Length', 'Width', 'Thick'])
    expect(heads.every((h) => h.getAttribute('scope') === 'col')).toBe(true)
  })

  it('has five rows for the three-panel door, with the digest’s sizes and no ″ in a size cell', async () => {
    await open()
    expect(rows().map(written)).toEqual([
      [STILES, '2', '80', '5', '1 3/4'],
      ['Top rail', '1', '38', '5', '1 3/4'],
      ['Bottom rail', '1', '38', '10', '1 3/4'],
      [MIDS, '2', '38', '5', '1 3/4'],
      [PANELS, '3', '32 7/8', '19 1/32', '1/2'],
    ])
    for (const r of rows()) for (const c of [...r.querySelectorAll('td.n')]) expect(c.textContent).not.toContain('″')
    expect(rows().every((r) => r.querySelector('th')!.getAttribute('scope') === 'row')).toBe(true)
  })

  it('reads a size cell out as the number, not as its stacked pieces', async () => {
    await open()
    const cells = [...rowOf(PANELS).querySelectorAll('td.n')]
    expect(cells.map((c) => c.getAttribute('aria-label'))).toEqual(['32 7/8', '19 1/32', '1/2'])
  })

  it('writes the notes under each name, in the digest’s words', async () => {
    await open()
    expect(rowNotes(rowOf(STILES))).toEqual([
      'Groove 1/2″ wide, 1/2″ deep on the inside edge',
      'Mortises 1/2″ wide, 3″ deep; see the stile layout below',
    ])
    expect(rowNotes(rowOf('Top rail'))).toEqual([
      '32″ between shoulders',
      'Tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long, at each end',
      'Groove 1/2″ wide, 1/2″ deep along the bottom edge',
    ])
    expect(rowNotes(rowOf(PANELS))).toEqual([
      'Glued from 4 strips, grain along the length',
      'Sized for stock cut dry, as in a heated shop in winter; allows 5/16″ for movement, flat-sawn',
      'Pin each panel at mid-height through each stile, so it stays centred and keeps 11/32″ in every groove',
    ])
  })

  it('gives the board feet and the swing, with Settings a link to /settings', async () => {
    await open()
    expect(cut().querySelector('.bf')!.textContent).toBe('About 42 board feet of white oak, before waste.')
    const fine = cut().querySelector('.fine')!
    expect(fine.textContent).toBe(SWING)
    const link = within(fine as HTMLElement).getByRole('link', { name: 'Settings' })
    expect(link.getAttribute('href')).toBe('/settings')
  })

  it('shows the panels’ warning in orange when the groove is 3/8″ deep, in the digest’s sentence', async () => {
    await open(change(pocket(), numberOps(pocket(), 'groove_d', 0.375)))
    const warn = rowOf(PANELS).querySelector('.rwarn')!
    expect(warn.textContent).toBe(SHALLOW)
    expect(warn.textContent).not.toMatch(/sawn:/) // not the engine's connector wording
    for (const r of rows()) if (r !== rowOf(PANELS)) expect(r.querySelector('.rwarn')).toBeNull()
  })

  it('has no warning on a door whose panels hold well', async () => {
    await open()
    expect(cut().querySelector('.rwarn')).toBeNull()
  })
})

describe('rows and parts', () => {
  it('clicking a row’s name picks the first part of it and closes the close-up', async () => {
    const { user } = await open()
    act(() => screenState().set({ joint: { key: 'top', yaw: -32, pitch: 22 }, why: { x: 1, y: 1, stack: [] } }))

    await user.click(within(rowOf(PANELS) as HTMLElement).getByRole('button', { name: PANELS }))
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_8' })
    expect(screenState().joint).toBeNull()
    expect(screenState().why).toBeNull()

    for (const [name, id] of [[STILES, 'brd_three_panel_1'], ['Top rail', 'brd_three_panel_3'], ['Bottom rail', 'brd_three_panel_4'], [MIDS, 'brd_three_panel_6']]) {
      await user.click(within(rowOf(name) as HTMLElement).getByRole('button', { name }))
      expect(screenState().pick).toEqual({ part: id })
    }
  })

  it('closes the note editor and any input, as picking on the drawing does', async () => {
    const { user } = await open()
    act(() => screenState().set({ noteEdit: true, editing: { key: 'size.0', src: 'col' } }))
    await user.click(within(rowOf('Top rail') as HTMLElement).getByRole('button', { name: 'Top rail' }))
    expect(screenState().noteEdit).toBe(false)
    expect(screenState().editing).toBeNull()
  })

  it('hovering a row sets hoverRow, and leaving clears it; the row is .hot', async () => {
    const { user } = await open()
    await user.hover(rowOf(PANELS))
    expect(screenState().hoverRow).toBe('panels')
    expect(rowOf(PANELS).className).toContain('hot')
    expect(rowOf(STILES).className).not.toContain('hot')

    await user.hover(rowOf(STILES))
    expect(screenState().hoverRow).toBe('stiles')
    await user.unhover(rowOf(STILES))
    expect(screenState().hoverRow).toBeNull()
    expect(rows().some((r) => r.className.includes('hot'))).toBe(false)
  })

  it('the picked part’s row is .picked, whichever of its boards is picked', async () => {
    await open()
    for (const [id, name] of [['brd_three_panel_8', PANELS], ['brd_three_panel_9', PANELS], ['brd_three_panel_2', STILES], ['brd_three_panel_7', MIDS], ['brd_three_panel_3', 'Top rail']]) {
      act(() => screenState().set({ pick: { part: id } }))
      expect(rows().filter((r) => r.className.includes('picked')).map((r) => r.querySelector('th button')!.textContent)).toEqual([name])
    }
    act(() => screenState().set({ pick: null }))
    expect(rows().some((r) => r.className.includes('picked'))).toBe(false)
  })

  it('a loose tenon row picks its rail, and the rail’s own row is the one marked picked', async () => {
    const { user } = await open(withKind(pocket(), 'top', 'loose'))
    const name = 'Loose tenons for the top rail'
    expect(written(rowOf(name)).slice(0, 2)).toEqual([name, '2'])

    await user.click(within(rowOf(name) as HTMLElement).getByRole('button', { name }))
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    expect(rows().filter((r) => r.className.includes('picked')).map((r) => r.querySelector('th button')!.textContent)).toEqual(['Top rail'])
  })

  it('a picked row stays picked while the mouse is on it (the pick wins over hover)', async () => {
    const { user } = await open()
    act(() => screenState().set({ pick: { part: 'brd_three_panel_8' } }))
    await user.hover(rowOf(PANELS))
    expect(rowOf(PANELS).className).toContain('picked')
    expect(rowOf(PANELS).className).not.toContain('hot')
  })
})

describe('after a change', () => {
  it('flashes the changed rows for 1300 ms, and the strip says what changed for 7000 ms', async () => {
    await open()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) // the commit's flash and strip clear on timers

    setWidth('36')
    expect(model().piece!.size[0]).toBe(36)
    expect(flashed()).toEqual(['Top rail', 'Bottom rail', MIDS, PANELS])
    expect(rowOf(STILES).className).not.toMatch(/flash/)
    expect(rowOf('Top rail').className).toMatch(/flash[AB]/)

    const strip = stripOf()!
    expect(strip.textContent).toBe(
      'What changed in the cut list' + 'Top rail: 32″ long (was 38″)' + 'Bottom rail: 32″ long (was 38″)' + `${MIDS}: 32″ long (was 38″)` + 'and 1 more',
    )
    expect(within(strip).getByText('What changed in the cut list').tagName).toBe('STRONG')
    expect(strip.className).toBe('changed')
    expect(screenState().flash).not.toBeNull()

    act(() => void vi.advanceTimersByTime(1299))
    expect(flashed()).toHaveLength(4)
    act(() => void vi.advanceTimersByTime(1))
    expect(screenState().flash).toBeNull()
    expect(flashed()).toEqual([])
    expect(stripOf()).toBe(strip) // the strip stays

    act(() => void vi.advanceTimersByTime(7000 - 1300 - 1))
    expect(stripOf()).not.toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(stripOf()).toBeNull()
    expect(screenState().changed).toBeNull()

    vi.useRealTimers()
    await settled()
  })

  it('the table shows the new sizes as they land', async () => {
    await open()
    setWidth('36')
    expect(written(rowOf('Top rail'))).toEqual(['Top rail', '1', '32', '5', '1 3/4'])
    expect(written(rowOf(PANELS))[2]).toBe('26 7/8')
    expect(written(rowOf(STILES))[2]).toBe('80')
    noNaN()
    await settled()
  })

  it('lists at most three changes, then “and {n} more”', async () => {
    await open()
    setWidth('36')
    const spans = [...stripOf()!.querySelectorAll('span')].map((s) => s.textContent)
    expect(spans).toEqual(['Top rail: 32″ long (was 38″)', 'Bottom rail: 32″ long (was 38″)', `${MIDS}: 32″ long (was 38″)`, 'and 1 more'])
    expect(hasMore(1)).toBeTruthy()
    await settled()
  })

  it('shows every change when there are three or fewer, with no “more”', async () => {
    await open()
    act(() => screenState().set({ changed: { items: ['Panels: added', 'Top rail: gone'], n: 99 } }))
    expect([...stripOf()!.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['Panels: added', 'Top rail: gone'])
    act(() => screenState().set({ changed: { items: ['a', 'b', 'c', 'd', 'e', 'f'], n: 100 } }))
    expect([...stripOf()!.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['a', 'b', 'c', 'and 3 more'])
  })

  it('has no strip until something has changed', async () => {
    await open()
    expect(stripOf()).toBeNull()
  })

  it('an undo clears the strip with no flash', async () => {
    const { user } = await open()
    setWidth('36')
    expect(stripOf()).not.toBeNull()
    expect(flashed().length).toBeGreaterThan(0)

    await user.click(within(banner()).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(store().commit.kind).toBe('undo'))
    expect(stripOf()).toBeNull()
    expect(flashed()).toEqual([])
    expect(written(rowOf('Top rail'))[2]).toBe('38')
    await settled()
  })

  it('the flash class alternates from one commit to the next, so a repeat restarts it', async () => {
    await open()
    setWidth('36')
    const a = rowOf('Top rail').className.match(/flash[AB]/)![0]
    setWidth('30')
    const b = rowOf('Top rail').className.match(/flash[AB]/)![0]
    expect(b).not.toBe(a)
    await settled()
  })

  it('under reduced motion a changed row has no flash class, and the strip is still shown', async () => {
    reducedMotion()
    await open()
    setWidth('36')
    expect(screenState().flash).not.toBeNull()
    expect(rows().some((r) => /flash/.test(r.className))).toBe(false)
    expect(stripOf()).not.toBeNull()
    await settled()
  })
})

describe('the stile layouts (story sticks)', () => {
  const sticks = (k = 1) => rows(tables()[k]).map((r) => [...r.children].map((c) => c.textContent))
  const notes = () => [...cut().querySelectorAll('.layn')].map((p) => p.textContent)

  it('each stile has its own, a row for each rail, bottom to top, in the digest’s numbers, with no ″', async () => {
    await open()
    expect(within(cut()).getByRole('heading', { level: 3, name: 'Left stile layout (story stick)' })).toBeTruthy()
    expect(within(cut()).getByRole('heading', { level: 3, name: 'Right stile layout (story stick)' })).toBeTruthy()
    expect(notes()).toEqual([
      'Inches up from the bottom of the stile. Mortises 1/2″ wide, 3″ deep, centred on the inside edge; the groove fills the rest.',
      'Inches up from the bottom of the stile. Mortises 1/2″ wide, 3″ deep, centred on the inside edge; the groove fills the rest.',
    ])
    expect([...tables()[1].querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['Rail', 'Rail edges', 'Mortises'])
    expect(sticks()).toEqual([
      ['Bottom rail', '0 to 10', '2 3/8 to 4 3/4, 7 1/8 to 9 1/2'],
      ['Lock rail', '28 11/32 to 33 11/32', '28 27/32 to 32 27/32'],
      ['Intermediate rail', '51 21/32 to 56 21/32', '52 5/32 to 56 5/32'],
      ['Top rail', '75 to 80', '75 1/2 to 78 7/8'],
    ])
    expect(tables()[1].textContent).not.toContain('″')
    expect(sticks(2)).toEqual(sticks(1)) // the right stile's: on this door, the same rails at the same heights
  })

  it('says None when every joint is a stub, and the note is only the measure', async () => {
    const stubs = ['top', 'bottom', 'sec_three_panel_1'].reduce((m, key) => withKind(m, key, 'stub'), pocket())
    await open(stubs)
    expect(sticks().map((r) => r[2])).toEqual(['None', 'None', 'None', 'None'])
    expect(sticks(2).map((r) => r[2])).toEqual(['None', 'None', 'None', 'None'])
    expect(notes()).toEqual(['Inches up from the bottom of the stile.', 'Inches up from the bottom of the stile.'])
  })

  it('follows an edit: a taller door moves the top rail’s edges', async () => {
    await open()
    act(() => void store().dispatch(numberOps(model(), 'size.1', 84)))
    await waitFor(() => expect(sticks()[3].slice(0, 2)).toEqual(['Top rail', '79 to 84']))
    await settled()
  })

  it('is not there for a slab door, which has no rails', async () => {
    await open(starter('Slab door'), 'Slab door')
    expect(within(cut()).queryByRole('heading', { level: 3, name: /layout \(story stick\)$/ })).toBeNull()
    expect(tables()).toHaveLength(1)
    expect(rows().map(written)).toEqual([['Door', '1', '30', '15', '3/4']])
    expect(cut().querySelector('.sub')!.textContent).toBe('Black cherry, 3/4″ thick.')
  })
})

describe('the hardware list', () => {
  const hw = () => within(cut()).getByRole('heading', { level: 3, name: 'Hardware' })
  const hwTable = () => cut().querySelector('.hwt table')

  it('says so when nothing is on the door', async () => {
    await open()
    expect(hw()).toBeTruthy()
    expect(within(cut()).getByText(NO_HARDWARE)).toBeTruthy()
    expect(hwTable()).toBeNull()
  })

  it('lists two flush pulls, front and back, as one row with where they are', async () => {
    const m = change(pocket(), [placement('hwp_cup_front', 'front'), placement('hwp_cup_back', 'back')])
    await open(m)
    expect(within(cut()).queryByText(NO_HARDWARE)).toBeNull()
    expect([...hwTable()!.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['Item', 'No.', 'On'])
    const hrows = [...hwTable()!.querySelectorAll('tbody tr')]
    expect(hrows).toHaveLength(1)
    const [item, count, on] = [...hrows[0].children]
    expect(item.querySelector('button')!.textContent).toBe(CUP)
    expect(item.querySelector('.rnote')!.textContent).toBe('From the drawing')
    expect([count.textContent, on.textContent]).toEqual(['2', 'Left stile, front; Left stile, back'])
    noNaN()
  })

  it('counts each kind of hardware once, in the order first placed', async () => {
    const edge = {
      op: 'add_hardware',
      placement: {
        id: 'hwp_edge',
        type: { kind: 'edge_pull', name: 'Edge pull', size: [3.5, 1, 0.125], unit_cost: null, supplier: null },
        on: 'brd_three_panel_2',
        face: 'right',
        u: { from: 'min', dist: 36 },
        v: { from: 'min', dist: 0.875 },
      },
    }
    await open(change(pocket(), [placement('hwp_a', 'front'), edge, placement('hwp_b', 'front', 'brd_three_panel_2')]))
    const hrows = [...hwTable()!.querySelectorAll('tbody tr')]
    expect(hrows.map((r) => [r.querySelector('th button')!.textContent, r.children[1].textContent, r.children[2].textContent])).toEqual([
      [CUP, '2', 'Left stile, front; Right stile, front'],
      ['Edge pull', '1', 'Right stile'],
    ])
  })

  it('clicking a hardware row picks its first piece and closes the close-up; the row is .picked', async () => {
    const m = change(pocket(), [placement('hwp_cup_front', 'front'), placement('hwp_cup_back', 'back')])
    const { user } = await open(m)
    act(() => screenState().set({ joint: { key: 'top', yaw: -32, pitch: 22 }, why: { x: 1, y: 1, stack: [] } }))

    await user.click(within(hwTable() as HTMLElement).getByRole('button', { name: CUP }))
    expect(screenState().pick).toEqual({ hw: 'hwp_cup_front' })
    expect(screenState().joint).toBeNull()
    expect(screenState().why).toBeNull()
    expect(hwTable()!.querySelector('tbody tr')!.className).toContain('picked')

    act(() => screenState().set({ pick: { hw: 'hwp_cup_back' } }))
    expect(hwTable()!.querySelector('tbody tr')!.className).toContain('picked')
    act(() => screenState().set({ pick: { part: 'brd_three_panel_1' } }))
    expect(hwTable()!.querySelector('tbody tr')!.className).not.toContain('picked')
  })

  it('follows the model: hardware added by another writer joins the list', async () => {
    const { api } = await open()
    expect(hwTable()).toBeNull()
    await api.serverEdit([placement('hwp_cup_front', 'front')])
    await waitFor(() => expect(hwTable()).not.toBeNull())
    expect(hwTable()!.querySelector('tbody tr')!.children[2].textContent).toBe('Left stile, front')
  })
})

describe('a model that is not a door', () => {
  const plank = (id: string, name: string, l: number, y: number) => ({
    op: 'add_board',
    board: { id, name, dims: { l, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, y, 0], rot: [0, 0, 0] } },
  })
  const planks = (): Model => ({
    ...change(makeEmptyModel('mdl_planks', 'Two planks'), [plank('brd_a', 'Plank A', 24, 0), plank('brd_b', 'Plank B', 18, 10)]),
    doc_version: 1,
  })

  it('lists the boards as they come, picks one, and has no story stick or hardware', async () => {
    const { user } = await open(planks(), 'Two planks')
    expect(rows().map((r) => r.querySelector('th button')!.textContent)).toEqual(['Plank A', 'Plank B'])
    expect(rows().map(written)).toEqual([
      ['Plank A', '1', '24', '5 1/2', '3/4'],
      ['Plank B', '1', '18', '5 1/2', '3/4'],
    ])
    expect(cut().querySelector('.sub')!.textContent).toBe('White oak.')
    expect(tables()).toHaveLength(1)
    expect(within(cut()).queryByRole('heading', { level: 3 })).toBeNull()
    expect(within(cut()).queryByText(NO_HARDWARE)).toBeNull()

    await user.click(within(rowOf('Plank B') as HTMLElement).getByRole('button', { name: 'Plank B' }))
    expect(screenState().pick).toEqual({ part: 'brd_b' })
    expect(rowOf('Plank B').className).toContain('picked')
    noNaN()
  })

  it('an empty piece has no table to show', async () => {
    renderScreen(makeEmptyModel('mdl_empty', 'Empty'))
    await screen.findByRole('heading', { level: 1, name: 'Empty' }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    expect(screen.queryByRole('region', { name: "What you'll cut" })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
