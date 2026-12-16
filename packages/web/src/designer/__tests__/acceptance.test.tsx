import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { fitPanel, makeEmptyModel } from '@tenon/core'
import type { HardwarePlacement, Model, Op } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { ModelMeta } from '../../lib/jobsApi.js'
import { railOf, readDoor } from '../model/door.js'
import { frac } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { SPECIES, starter, SWING } from './fixtures.js'
import { renderScreen } from './harness.js'
import type { HarnessJob } from './harness.js'

// Spec §9 slice 1, walked through the screen the way Brian would, with the real engine (only the
// network is the harness's): start the pocket door from the Doors shelf, size it, fit its hangers
// and pulls, read its cut list, resize the same style to a 15 × 30 cabinet door and save that as a
// new style. Every change is typed, stepped, clicked or dragged on the screen.
//
// The leading stile is the right one: neither the spec nor the digest names it, and the digest's
// own edge pull sits on the right stile (D§2.12, "edge pull at x 40 on the right stile").
//
// The walk asks for less motion, so the drawing doesn't ease from one edit to the next: a face
// found on the drawing is the face clicked (the stage keys its paths by their order, which an
// easing drawing can change between the two).

type User = ReturnType<typeof renderScreen>['user']
type Face = [part: string, axis: number, sign: number] // a face of the drawing: its part, world axis and which way

const START = 'Start from this door' // on an empty piece (DoorsShelf)
const JOB: HarnessJob = { id: 'job_front_hall', title: 'Front hall', models: [] }
const meta = (m: Model): ModelMeta => ({
  id: m.id, job_id: JOB.id, name: m.name, rev: m.rev, thumbnail: null, created_at: '', updated_at: '',
})

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const banner = () => screen.getByRole('banner')
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const stage = () => screen.getByRole('region', { name: 'The door' })
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const tray = () => screen.getByRole('contentinfo', { name: 'Hardware to place' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const places = () => [...card().querySelectorAll('.place')].map((p) => p.textContent)
const sub = () => card().querySelector('.sub')!.textContent

// ── The column ──
const chip = (label: string) => within(column()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) })
const says = (label: string) => chip(label).getAttribute('aria-label')
const input = (label: string) => within(column()).getByRole('textbox', { name: label }) as HTMLInputElement

// ── The cut list ──
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const tables = () => [...cut().querySelectorAll('table')]
const bodyRows = (table: Element) => [...table.querySelectorAll<HTMLTableRowElement>('tbody tr')]
const rowName = (r: Element) => r.querySelector('th button')!.textContent!
const cutRows = () => bodyRows(tables()[0])
const cutRow = (name: string) => cutRows().find((r) => rowName(r) === name)!
// A cut row as written: its count, then its three sizes as they read (the cells' own labels).
const written = (name: string) => {
  const [qty, ...cells] = [...cutRow(name).querySelectorAll('td')]
  return [qty.textContent, ...cells.map((c) => c.getAttribute('aria-label'))]
}
const rowNotes = (name: string) => [...cutRow(name).querySelectorAll('th .rnote')].map((n) => n.textContent!)
const strip = () => within(side()).queryByRole('status')

// ── The drawing ──
const facePath = (part: string, axis: number, sign: number): SVGPathElement => {
  const found = [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${part}"][data-axis="${axis}"][data-sign="${sign}"]`)].filter(
    (p) => corners(p).length === 4,
  )
  expect(found.length, `${part} ${axis} ${sign} is drawn`).toBeGreaterThan(0)
  return found[0]
}
function corners(path: SVGPathElement): [number, number][] {
  return [...(path.getAttribute('d') ?? '').matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])])
}
// A point on a face as drawn: `along` of the way down its longer side, half way across the other.
// The stage projects without perspective, so a face is a parallelogram on the screen.
function pointOn(path: SVGPathElement, along: number): { clientX: number; clientY: number } {
  const [p0, p1, , p3] = corners(path)
  const e1 = [p1[0] - p0[0], p1[1] - p0[1]]
  const e2 = [p3[0] - p0[0], p3[1] - p0[1]]
  const [a, b] = Math.hypot(e1[0], e1[1]) >= Math.hypot(e2[0], e2[1]) ? [along, 0.5] : [0.5, along]
  return { clientX: p0[0] + a * e1[0] + b * e2[0], clientY: p0[1] + a * e1[1] + b * e2[1] }
}

// ── The tray ──
const trayItem = (name: string) =>
  within(tray()).getAllByRole('button').find((b) => b.querySelector('.hwn')!.textContent === name)!

// ── Doing things ──

// The posts the screen has sent settle (the server's answer lands).
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// Nothing refused: no refusal on screen, from the engine or the screen's own checks.
function accepted(what: string) {
  expect(screen.queryByRole('alert'), what).toBeNull()
  expect(store().refusal, what).toBeNull()
  expect(screenState().localRefusal, what).toBeNull()
}

// Clicks a number's chip in the column, puts `text` in the input that replaces it and presses Enter.
async function type(user: User, label: string, text: string) {
  await user.click(chip(label))
  await user.clear(input(label))
  await user.paste(text)
  await user.keyboard('{Enter}')
  accepted(`${label} ${text}`)
}

// Clicks a hardware distance on the drawing, types `text` and presses Enter.
async function typeDistance(user: User, name: RegExp, text: string) {
  await user.click(within(stage()).getByRole('button', { name }))
  const box = within(stage()).getByRole('textbox', { name })
  await user.clear(box)
  await user.paste(text)
  await user.keyboard('{Enter}')
  accepted(`${name} ${text}`)
}

// Arms a tray item and clicks a face of the door with it, `along` of the way down the face's longer
// side: the new item is placed there and picked.
async function place(user: User, name: string, [part, axis, sign]: Face, along = 0.5): Promise<HardwarePlacement> {
  await settled()
  const before = model().hardware.length
  await user.click(trayItem(name))
  const face = facePath(part, axis, sign) // the drawing as it is now
  await user.pointer({ keys: '[MouseLeft]', target: face, coords: pointOn(face, along) })
  accepted(`placing ${name}`)
  expect(model().hardware).toHaveLength(before + 1)
  const placed = model().hardware[before]
  expect(screenState().pick).toEqual({ hw: placed.id })
  return placed
}

// Less motion asked for, and nothing else: the phone's width doesn't match.
beforeEach(() => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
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
})

afterEach(() => {
  vi.restoreAllMocks()
})

const hardwareNow = (id: string) => model().hardware.find((h) => h.id === id)!
// The cut rows of the middle rails and the panels, by the names of the parts each holds.
const MIDS = 'Lock rail, Intermediate rail'
const PANELS = 'Panel, bottom section, Panel, middle section, Panel, top section'

describe('slice 1 acceptance (spec §9): the pocket door, then a cabinet door from the same style', () => {
  it('walks every step through the screen, and the engine accepts each one', async () => {
    // 1. Start from the Three-panel door on the Doors shelf, from an empty piece in the job.
    const empty = makeEmptyModel('mdl_hall', 'Untitled')
    const { user, api, router } = renderScreen(empty, { job: { ...JOB, models: [meta(empty)] } })
    await screen.findByRole('heading', { level: 1, name: 'Untitled' }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    await user.click(within(stage()).getByRole('button', { name: 'Doors shelf' }))
    const shelf = await screen.findByRole('dialog', { name: 'Doors shelf' })
    // The empty piece itself becomes the door (no second piece is made).
    await waitFor(() => expect(within(shelf).getAllByRole('button', { name: START })).toHaveLength(9)) // the nine starters
    const three = within(shelf).getByRole('img', { name: 'Three-panel door, front view' }).closest('.item') as HTMLElement
    await user.click(within(three).getByRole('button', { name: START }))

    await screen.findByRole('heading', { level: 1, name: 'Three-panel door' })
    expect(api.createModel).not.toHaveBeenCalled()
    const id = 'mdl_hall'
    expect(router.state.location.pathname).toBe(`/designer/${id}`)
    expect(store().modelId).toBe(id)
    await waitFor(() => expect(store().saving).toBe(false))
    const shelved = starter('Three-panel door')
    const byId = (bs: typeof shelved.boards) => [...bs].sort((a, b) => a.id.localeCompare(b.id))
    expect(byId(model().boards)).toEqual(byId(shelved.boards))
    expect(byId(api.docs.get(id)!.boards)).toEqual(byId(shelved.boards))
    expect(model().piece).toEqual({ ...shelved.piece, from: { library_id: 'lib_three_panel_door', name: 'Three-panel door' } })
    expect(sub()).toBe('42″ × 80″ × 1 3/4″, white oak. Started from the Three-panel door on the Doors shelf.')

    // 2. 42 × 80 × 1 3/4, the bottom rail on double tenons, two middle rails and three panels.
    await within(column()).findByText('Width', { selector: '.nlab' })
    expect(['Width', 'Height', 'Thickness'].map(says)).toEqual([
      'Width, 42″. Click to change.',
      'Height, 80″. Click to change.',
      'Thickness, 1 3/4″. Click to change.',
    ])
    await user.click(facePath('brd_three_panel_4', 2, 1))
    expect(title()).toBe('Bottom rail')
    const pressedJoints = () =>
      [...card().querySelectorAll('.jb')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.querySelector('.jl')!.textContent)
    expect(pressedJoints()).toEqual(['Double tenons'])
    expect(says('Middle rails')).toBe('Middle rails, 2. Click to change.')
    expect(written(PANELS)[0]).toBe('3')
    expect(readDoor(model())!.panels).toHaveLength(3)

    await type(user, 'Height', '84')
    expect(says('Height')).toBe('Height, 84″. Click to change.')
    await type(user, 'Height', '80')
    expect(says('Height')).toBe('Height, 80″. Click to change.')
    await settled()
    expect(model().piece!.size).toEqual([42, 80, 1.75])

    // 3. Width 36: the rails follow to 32, the panels to 26 7/8 long, and the strip says so.
    await type(user, 'Width', '36')
    expect(written('Top rail').slice(0, 2)).toEqual(['1', '32'])
    expect(written('Bottom rail').slice(0, 2)).toEqual(['1', '32'])
    expect(written(MIDS).slice(0, 2)).toEqual(['2', '32'])
    expect(written(PANELS).slice(0, 2)).toEqual(['3', '26 7/8'])
    expect(strip()!.textContent).toBe(
      'What changed in the cut list' +
        'Top rail: 32″ long (was 38″)' +
        'Bottom rail: 32″ long (was 38″)' +
        `${MIDS}: 32″ long (was 38″)` +
        'and 1 more',
    )
    expect(screenState().changed!.items).toEqual([
      'Top rail: 32″ long (was 38″)',
      'Bottom rail: 32″ long (was 38″)',
      `${MIDS}: 32″ long (was 38″)`,
      `${PANELS}: 26 7/8″ long (was 32 7/8″)`,
    ])
    await settled()

    // 4. The hardware. Two pocket door hangers on the top rail's top edge, 6″ from each side:
    //    clicked near each end, then the distance typed on its label.
    await waitFor(() => expect(within(tray()).getAllByRole('button').length).toBeGreaterThan(0))
    const hangers: string[] = []
    for (const along of [0.15, 0.85]) {
      const hanger = await place(user, 'Pocket door hanger', ['brd_three_panel_3', 1, 1], along)
      expect(sub()).toBe('On the top rail, top edge')
      await typeDistance(user, /^From the (left|right) edge of the door, .*Click to change\.$/, '6')
      hangers.push(hanger.id)
    }
    expect(hangers.map((h) => hardwareNow(h).u)).toEqual([
      { from: 'min', dist: 6 },
      { from: 'max', dist: 6 },
    ])
    expect(places()[0]).toBe('6″ from the right edge of the door, centred in the thickness.')

    //    Flush cup pulls on the leading stile's front and back at 36″: clicked on its front, the
    //    height typed, then put on the back with the card's button.
    const cup = await place(user, 'Flush cup pull', ['brd_three_panel_2', 2, 1])
    await typeDistance(user, /^From the bottom of the door, .*Click to change\.$/, '36')
    expect(places()[0]).toBe('36″ up from the bottom of the door, 2 1/2″ from the right edge of the door.')
    await user.click(within(card()).getByRole('button', { name: 'Put one on the other face too' }))
    accepted('the cup pull on the back')
    expect(await screen.findByText('Put a flush cup pull on the back face too, in the same place.')).toBeTruthy()
    const cups = model().hardware.filter((h) => h.type.kind === 'flush_pull')
    expect(cups.map((h) => [h.on, h.face, h.u, h.v])).toEqual([
      ['brd_three_panel_2', cup.face, { from: 'max', dist: 2.5 }, { from: 'min', dist: 36 }],
      ['brd_three_panel_2', cup.face === 'front' ? 'back' : 'front', { from: 'max', dist: 2.5 }, { from: 'min', dist: 36 }],
    ])

    //    An edge pull on the leading stile's edge.
    await place(user, 'Edge pull', ['brd_three_panel_2', 0, 1])
    expect(sub()).toBe('On the right stile, right edge')
    await settled()

    //    The hardware list: three rows. The posts carried every item, as the screen holds it.
    const hardwareRows = bodyRows(cut().querySelector('.hwt table')!)
    expect(hardwareRows.map((r) => [rowName(r), r.querySelectorAll('td')[0].textContent])).toEqual([
      ['Pocket door hanger', '2'],
      ['Flush cup pull, 2″ round', '2'],
      ['Edge pull', '1'],
    ])
    const posted = api.applyModelOps.mock.calls.flatMap(([, , ops]) => ops as Op[])
    const added = posted.flatMap((o) => (o.op === 'add_hardware' ? [o.placement.id] : []))
    expect(added).toEqual(model().hardware.map((h) => h.id))
    expect(posted.filter((o) => o.op === 'update_hardware')).toHaveLength(3) // two hangers moved, one cup
    expect(api.docs.get(id)!.hardware).toEqual(model().hardware)

    // 5. The panels in the cut list: glued from 4 strips, with 5/16″ allowed for movement.
    expect(rowNotes(PANELS)).toEqual(
      expect.arrayContaining(['Glued from 4 strips, grain along the length', expect.stringMatching(/allows 5\/16″ for movement/)]),
    )

    // 6. Resized to the 15 × 30 cabinet door (door.golden.test.ts), the parts first, then the
    //    door: each step on its own is accepted.
    await type(user, 'Tenon length', '1 1/4')
    await type(user, 'Tenon thickness', '1/4')
    await type(user, 'Stile width', '2 1/4')
    await type(user, 'Top rail width', '2 1/4')
    await type(user, 'Bottom rail width', '2 3/4')
    await type(user, 'Middle rail width', '2 1/4')
    await user.click(within(column()).getByRole('button', { name: 'One fewer middle rail' }))
    accepted('one fewer middle rail')
    expect(says('Middle rails')).toBe('Middle rails, 1. Click to change.')
    await type(user, 'Panel thickness', '1/4')
    await type(user, 'Groove width', '1/4')
    await type(user, 'Groove depth', '3/8')
    await type(user, 'Width', '15')
    await type(user, 'Height', '30')
    await type(user, 'Thickness', '3/4')
    await settled()
    accepted('the cabinet door')

    expect(model().piece!.size).toEqual([15, 30, 0.75])
    const nums = Object.fromEntries(model().piece!.numbers.map((n) => [n.name, n.value]))
    expect(nums).toMatchObject({
      stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, mid_rail_w: 2.25,
      panel_t: 0.25, groove_d: 0.375, groove_w: 0.25, tenon_len: 1.25, tenon_t: 0.25,
    })
    //    Rails 13 long: the top, the bottom and one middle rail (on a door this short, "Middle rail").
    const door = readDoor(model())!
    expect(railOf(door, 'sec_three_panel_1')!.ids).toHaveLength(1)
    const panels = 'Panel, lower section, Panel, upper section'
    expect(cutRows().map(rowName)).toEqual(['Left stile, Right stile', 'Top rail', 'Bottom rail', 'Middle rail', panels])
    for (const rail of ['Top rail', 'Bottom rail', 'Middle rail']) expect(written(rail).slice(0, 2)).toEqual(['1', '13'])
    //    Two panels, each cut to the blank the engine fits.
    expect(door.panels).toHaveLength(2)
    const panel = door.partById[door.panels[0]].board
    const blank = fitPanel(panel, SPECIES[panel.species], SWING)
    expect(written(panels)).toEqual(['2', frac(blank.l).s, frac(blank.w).s, frac(0.25).s])
    //    The bottom rail is still on double tenons.
    await user.click(within(cut()).getByRole('button', { name: 'Bottom rail' }))
    expect(title()).toBe('Bottom rail')
    expect(pressedJoints()).toEqual(['Double tenons'])
    expect(api.docs.get(id)!.piece!.size).toEqual([15, 30, 0.75])

    // 7. Saved as a new style, "Cabinet door, 15 × 30".
    await user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    const pop = screen.getByRole('dialog', { name: 'Save as a new style' })
    const name = within(pop).getByLabelText('Name on the Doors shelf') as HTMLInputElement
    expect(name.value).toBe('Three-panel door, 15 × 30')
    await user.clear(name)
    await user.paste('Cabinet door, 15 × 30')
    await user.keyboard('{Enter}')

    expect(await screen.findByText('Saved “Cabinet door, 15 × 30” to the Doors shelf.')).toBeTruthy()
    expect(api.saveToLibrary).toHaveBeenCalledTimes(1)
    expect(api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'doors', name: 'Cabinet door, 15 × 30', model_id: id })
    const saved = await api.saveToLibrary.mock.results[0].value
    expect((saved.doc as Model).piece!.size).toEqual([15, 30, 0.75])
    expect((saved.doc as Model).hardware).toHaveLength(5)
  }, 60_000)
})
