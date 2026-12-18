import { describe, it, expect, afterEach, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { evaluateRules, hardwareWarnings, makeHardwarePlacementId, STARTER_HARDWARE, validateOps, WarningCode } from '@tenon/core'
import type { HardwarePlacement, HardwareType, Model, Op } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { LibrarySummary } from '../../lib/libraryApi.js'
import { useScreenStore } from '../screenStore.js'
import { openJoint } from '../ui/transitions.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// Hardware on the door (digest §1.6, §2.4, §2.12, §4.6): the tray along the bottom, arming an item
// and clicking a face, dragging one onto a face, the hardware card, its twin on the other face,
// taking it off and typing its distances. On the pocket door: the three-panel door from the Doors
// shelf, 42 × 80 × 1 3/4, 5″ stiles, two middle rails.

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const type = (kind: HardwareType['kind']): HardwareType => STARTER_HARDWARE.find((t) => t.kind === kind)!
const CUP = type('flush_pull')

const DEFAULT_HINT =
  'Drag to turn the door. Click a part to see its sizes, or the magnifier beside a joint size to see a joint up close.'
const ARMED_HINT = 'Click a face of the door to place the flush cup pull. It snaps to the middle of a stile and to 36″ up.'
const TRAY_HINT = 'Drag hardware onto a face of the door, or click one and then click a face.'
const MEASURED = 'Measured from the door’s edges, so it stays put when the door changes size. Click a violet number on the drawing to change one.'
const MIRROR = 'Put one on the other face too'
const REMOVE = 'Take it off the door'
const DROP_FILL = 'rgb(176,160,240)'

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const stage = () => screen.getByRole('region', { name: 'The door' })
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const tray = () => screen.getByRole('contentinfo', { name: 'Hardware to place' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const sub = () => card().querySelector('.sub')!.textContent
const places = () => [...card().querySelectorAll('.place')].map((p) => p.textContent)
const warnings = () => [...card().querySelectorAll('.warn')].map((p) => p.textContent)
const hint = () => stage().querySelector('.hint > span')!.textContent
const drawing = () => stage().querySelector('svg.draw')!
const background = () => stage().querySelector<SVGRectElement>('rect[data-bg]')!
const chips = () => within(stage()).queryAllByRole('button', { name: /\. Click to (change|see where it comes from)\.$/ })
const faces = () => [...stage().querySelectorAll<SVGPathElement>('path[data-part]')]
const face = (part: string, axis: number, sign: number) =>
  stage().querySelector<SVGPathElement>(`path[data-part="${part}"][data-axis="${axis}"][data-sign="${sign}"]`)!
const stileFront = () => face('brd_three_panel_1', 2, 1)

// The tray's items, as [name, note]; one by its name.
const items = () => within(tray()).queryAllByRole('button')
const itemWords = () => items().map((b) => [b.querySelector('.hwn')!.textContent, b.querySelector('.hws')!.textContent])
const item = (name: string) => items().find((b) => b.querySelector('.hwn')!.textContent === name)!
const pressed = () => items().filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.querySelector('.hwn')!.textContent)

// The middle of a face as drawn: the stage projects without perspective, so the mean of its four
// corners is where the face's centre lands.
function centre(path: SVGPathElement): [number, number] {
  const pts = [...(path.getAttribute('d') ?? '').matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])])
  expect(pts).toHaveLength(4)
  return [pts.reduce((s, p) => s + p[0], 0) / 4, pts.reduce((s, p) => s + p[1], 0) / 4]
}

// A library listing's hardware item.
const shelfItem = (id: string, t: HardwareType): LibrarySummary => ({
  id, shelf: 'hardware', name: t.name, thumbnail: null, created_at: null, updated_at: null, hardware_type: t,
})

async function open(m: Model = pocket(), opts: Parameters<typeof renderScreen>[1] = {}, before?: (h: ReturnType<typeof renderScreen>) => void) {
  const harness = renderScreen(m, opts)
  before?.(harness)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await waitFor(() => expect(faces().length).toBeGreaterThan(0))
  await waitFor(() => expect(items().length).toBeGreaterThan(0))
  return harness
}

// The posts the screen has sent settle (the server's answer lands).
const settled = () => waitFor(() => expect(store().saving).toBe(false))
const lastOps = (api: ReturnType<typeof renderScreen>['api']): Op[] => api.applyModelOps.mock.calls.at(-1)![2]

// Arms the flush cup pull and clicks the middle of the left stile's front: (2 1/2, 40) on the door.
async function placeCup(user: ReturnType<typeof renderScreen>['user']): Promise<HardwarePlacement> {
  await user.click(item('Flush cup pull'))
  expect(pressed()).toEqual(['Flush cup pull'])
  const [x, y] = centre(stileFront())
  await user.pointer({ keys: '[MouseLeft]', target: stileFront(), coords: { clientX: x, clientY: y } })
  expect(model().hardware).toHaveLength(1)
  return model().hardware[0]
}

afterEach(() => {
  vi.restoreAllMocks()
  delete (document as { elementFromPoint?: unknown }).elementFromPoint
})

describe('the tray (digest §1.6)', () => {
  it('lists the library’s hardware shelf, in its order, each with its name and note', async () => {
    const { api } = await open(pocket(), {
      library: [shelfItem('lib_hw_bar', type('bar_pull')), shelfItem('lib_hw_knob', type('knob')), shelfItem('lib_hw_hinge', type('butt_hinge'))],
    })
    expect(api.listLibrary).toHaveBeenCalledWith('hardware')
    expect(itemWords()).toEqual([
      ['Bar pull', '5″'],
      ['Knob', '1¼″'],
      ['Butt hinge', '3″'],
    ])
    expect(within(tray()).getByText(TRAY_HINT)).toBeTruthy()
    expect(pressed()).toEqual([])
  })

  it('offers the starter hardware when the library can’t be read', async () => {
    await open(pocket(), {}, ({ api }) => api.listLibrary.mockRejectedValue(new Error('The library is not there.')))
    // The six it started with: the slides and concealed hinges build 2a added are placed by fills.
    expect(itemWords()).toEqual([
      ['Pocket door hanger', 'Top edge'],
      ['Flush cup pull', '2″ round'],
      ['Edge pull', 'Leading edge'],
      ['Butt hinge', '3″'],
      ['Knob', '1¼″'],
      ['Bar pull', '5″'],
    ])
  })

  it('leaves off what a fill places: slides, runners and concealed hinges; butt hinges, pulls, knobs and hangers stay', async () => {
    const slide = STARTER_HARDWARE.find((t) => t.key === 'slide_under')!
    const concealed = STARTER_HARDWARE.find((t) => t.key === 'hinge_ff_half')!
    // A type as build 1 stored it: no what, slide or hinge (they come from its kind).
    const oldButt = { name: 'Butt hinge, 3″', kind: 'butt_hinge', size: [3, 1, 0.125] } as unknown as HardwareType
    // Wooden runners: a slide by what it is, whatever figures it has.
    const runners = { ...type('knob'), name: 'Wooden runners', kind: 'runners', what: 'runners', mount: 'between' } as HardwareType
    const { api } = await open(pocket(), {
      library: [
        shelfItem('lib_hw_slide', slide),
        shelfItem('lib_hw_old_butt', oldButt),
        shelfItem('lib_hw_concealed', concealed),
        shelfItem('lib_hw_runners', runners),
        shelfItem('lib_hw_bar', type('bar_pull')),
        shelfItem('lib_hw_hanger', type('pocket_hanger')),
        shelfItem('lib_hw_knob', type('knob')),
      ],
    })
    expect(api.listLibrary).toHaveBeenCalledWith('hardware')
    expect(itemWords()).toEqual([
      ['Butt hinge', '3″'],
      ['Bar pull', '5″'],
      ['Pocket door hanger', 'Top edge'],
      ['Knob', '1¼″'],
    ])
  })

  it('Enter arms an item and Escape disarms it; arming one disarms another (run.cjs #77–78)', async () => {
    const { user } = await open()
    act(() => item('Flush cup pull').focus())
    await user.keyboard('{Enter}')
    expect(pressed()).toEqual(['Flush cup pull'])
    expect(screenState().armed?.type).toEqual(CUP)
    expect(drawing().getAttribute('class')).toBe('draw armed')

    act(() => item('Knob').focus())
    await user.keyboard(' ')
    expect(pressed()).toEqual(['Knob'])

    await user.keyboard('{Escape}')
    expect(pressed()).toEqual([])
    expect(screenState().armed).toBeNull()
    expect(drawing().getAttribute('class')).toBe('draw')
  })

  it('armed: the hint says what a click places and where it snaps, with Cancel; pressed again it disarms', async () => {
    const { user } = await open()
    expect(hint()).toBe(DEFAULT_HINT)
    await user.click(item('Flush cup pull'))
    expect(hint()).toBe(ARMED_HINT)
    expect(stage().querySelector('.hint')!.classList.contains('armed')).toBe(true)
    await user.click(within(stage()).getByRole('button', { name: 'Cancel' }))
    expect(pressed()).toEqual([])
    expect(hint()).toBe(DEFAULT_HINT)

    await user.click(item('Flush cup pull'))
    await user.click(item('Flush cup pull'))
    expect(pressed()).toEqual([])
  })

  it('pressing an item, or Enter on one, leaves the close-up and keeps the pick', async () => {
    const { user } = await open()
    await user.click(face('brd_three_panel_3', 2, 1))
    act(() => openJoint('top'))
    expect(screenState().joint).not.toBeNull()
    await user.pointer({ keys: '[MouseLeft>]', target: item('Knob') })
    expect(screenState().joint).toBeNull()
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    await user.pointer({ keys: '[/MouseLeft]', target: item('Knob') })
    expect(pressed()).toEqual(['Knob'])

    act(() => openJoint('bottom'))
    expect(screenState().armed).toBeNull() // opening a close-up disarms (digest §3.1)
    act(() => item('Flush cup pull').focus())
    await user.keyboard('{Enter}')
    expect(screenState().joint).toBeNull()
    expect(pressed()).toEqual(['Flush cup pull'])
  })
})

describe('placing (digest §2.12)', () => {
  it('a click on a stile’s face while armed places one item there, picks it and shows its card (run.cjs #70–71)', async () => {
    const { user, api } = await open()
    const p = await placeCup(user)
    expect(p).toEqual({
      id: expect.stringMatching(/^hwp_/),
      type: CUP,
      on: 'brd_three_panel_1',
      face: 'front',
      u: { from: 'min', dist: 2.5 },
      v: { from: 'min', dist: 40 },
      placed_by: null,
    })
    expect(store().undoStack).toHaveLength(1)
    expect(screenState().pick).toEqual({ hw: p.id })
    expect(screenState().armed).toBeNull()
    expect(drawing().getAttribute('class')).toBe('draw')
    expect(faces().some((f) => f.getAttribute('data-part') === `hw:${p.id}`)).toBe(true)

    expect(title()).toBe('Flush cup pull')
    expect(within(card()).getByRole('button', { name: 'Show the whole door' })).toBeTruthy()
    expect(sub()).toBe('On the left stile, front face')
    expect(places()).toEqual(['40″ up from the bottom of the door, 2 1/2″ from the left edge of the door.', MEASURED])
    expect(warnings()).toEqual([])
    expect(within(card()).getByRole('button', { name: MIRROR })).toBeTruthy()
    expect(within(card()).getByRole('button', { name: REMOVE })).toBeTruthy()
    expect(chips().map((c) => c.getAttribute('aria-label'))).toEqual([
      'From the left edge of the door, 2 1/2″. Click to change.',
      'From the bottom of the door, 40″. Click to change.',
    ])

    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(lastOps(api)).toEqual([{ op: 'add_hardware', placement: p }])
  })

  it('armed, a click on the background or on hardware places nothing and stays armed', async () => {
    const { user, api } = await open()
    const p = await placeCup(user)
    await user.click(item('Flush cup pull'))
    await user.click(background())
    await user.click(faces().find((f) => f.getAttribute('data-part') === `hw:${p.id}`)!)
    expect(model().hardware).toHaveLength(1)
    expect(pressed()).toEqual(['Flush cup pull'])
    expect(screenState().pick).toEqual({ hw: p.id })
    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
  })

  it('a click on a panel is refused in the engine’s words, without its locator, and disarms', async () => {
    const { user, api } = await open()
    // The engine's refusal of hardware on that board: where it is on doesn't change it.
    const LOCATOR = 'ops[0] (add_hardware): '
    const engine = (on: string) => {
      const placement = { type: CUP, on, face: 'front' as const, u: { from: 'min' as const, dist: 20 }, v: { from: 'min' as const, dist: 20 } }
      const raw = validateOps([{ op: 'add_hardware', placement }], evaluateRules(model()).model).errors[0]
      expect(raw.startsWith(LOCATOR)).toBe(true)
      return raw.slice(LOCATOR.length)
    }
    for (const [part, says] of [
      ['brd_three_panel_8', /^Panel, bottom section is a floating panel\. Hardware goes on a stile/],
      ['brd_three_panel_10', /^Panel, top section is a floating panel\. Hardware goes on a stile/],
    ] as const) {
      await user.click(item('Flush cup pull'))
      const target = face(part, 2, 1)
      const [x, y] = centre(target)
      await user.pointer({ keys: '[MouseLeft]', target, coords: { clientX: x, clientY: y } })
      const alert = await screen.findByRole('alert')
      expect(engine(part)).toMatch(says)
      expect(alert.textContent).toBe(`Not changed. ${engine(part)}OK`)
      expect(model().hardware).toHaveLength(0)
      expect(pressed()).toEqual([])
      expect(screenState().pick).toBeNull()
      await user.click(within(alert).getByRole('button', { name: 'OK' }))
    }
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('a drag from the tray shows the ghost and lights the face under it, and the drop places it there', async () => {
    const { user, api } = await open()
    document.elementFromPoint = vi.fn(() => stileFront())
    const [x, y] = centre(stileFront())
    await user.pointer([
      { keys: '[MouseLeft>]', target: item('Flush cup pull'), coords: { clientX: 120, clientY: 820 } },
      { target: item('Flush cup pull'), coords: { clientX: 123, clientY: 820 } }, // under 5px: not a drag yet
    ])
    expect(screen.queryByText(/^Place: /)).toBeNull()
    await user.pointer({ target: item('Flush cup pull'), coords: { clientX: x, clientY: y } })
    expect(screen.getByText('Place: flush cup pull')).toBeTruthy()
    expect(stileFront().getAttribute('fill')).toBe(DROP_FILL)
    expect(document.elementFromPoint).toHaveBeenCalledWith(x, y)

    await user.pointer({ keys: '[/MouseLeft]', target: item('Flush cup pull'), coords: { clientX: x, clientY: y } })
    expect(screen.queryByText(/^Place: /)).toBeNull()
    expect(stileFront().getAttribute('fill')).not.toBe(DROP_FILL)
    expect(pressed()).toEqual([]) // a drag doesn't arm
    expect(model().hardware).toEqual([
      { id: expect.stringMatching(/^hwp_/), type: CUP, on: 'brd_three_panel_1', face: 'front', u: { from: 'min', dist: 2.5 }, v: { from: 'min', dist: 40 }, placed_by: null },
    ])
    expect(screenState().pick).toEqual({ hw: model().hardware[0].id })
    await settled()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
  })

  it('a drag let go off the door places nothing', async () => {
    const { user, api } = await open()
    document.elementFromPoint = vi.fn(() => background())
    await user.pointer([
      { keys: '[MouseLeft>]', target: item('Knob'), coords: { clientX: 120, clientY: 820 } },
      { target: item('Knob'), coords: { clientX: 300, clientY: 300 } },
    ])
    expect(screen.getByText('Place: knob')).toBeTruthy()
    await user.pointer({ keys: '[/MouseLeft]', target: item('Knob'), coords: { clientX: 300, clientY: 300 } })
    expect(screen.queryByText(/^Place: /)).toBeNull()
    expect(model().hardware).toHaveLength(0)
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })
})

describe('the hardware card (digest §4.6)', () => {
  it('"Put one on the other face too" puts a twin on the back, says so, and is gone once there is one (run.cjs #72–73)', async () => {
    const { user, api } = await open()
    const p = await placeCup(user)
    await settled()
    await user.click(within(card()).getByRole('button', { name: MIRROR }))
    expect(model().hardware).toEqual([p, { ...p, id: expect.stringMatching(/^hwp_/), face: 'back' }])
    expect(await screen.findByText('Put a flush cup pull on the back face too, in the same place.')).toBeTruthy()
    expect(within(card()).queryByRole('button', { name: MIRROR })).toBeNull()
    expect(screenState().pick).toEqual({ hw: p.id })
    expect(store().undoStack).toHaveLength(2)
    expect(lastOps(api)).toEqual([{ op: 'add_hardware', placement: model().hardware[1] }])
  })

  it('a cup at (2 1/2, 7) over the bottom rail’s tenon: the engine’s warning for that one item (run.cjs #74)', async () => {
    const at = (on: string, u: number, id = makeHardwarePlacementId()): HardwarePlacement => ({
      id, type: CUP, on, face: 'front', u: { from: u < 21 ? 'min' : 'max', dist: u < 21 ? u : 42 - u }, v: { from: 'min', dist: 7 }, placed_by: null,
    })
    const cup = at('brd_three_panel_1', 2.5)
    const other = at('brd_three_panel_2', 39.5)
    const m = change(pocket(), [{ op: 'add_hardware', placement: cup }, { op: 'add_hardware', placement: other }])
    const evaluated = evaluateRules(m).model
    const expected = hardwareWarnings({ ...evaluated, hardware: [cup] })
      .filter((w) => w.code === WarningCode.HARDWARE_OVER_TENON)
      .map((w) => w.msg)
    expect(expected).toHaveLength(1)
    expect(expected[0]).toMatch(/^Flush cup pull, 2″ round on Left stile sits over the tenon of the joint between Bottom rail and Left stile\. A recess for it can go 5\/8″ deep/)

    const { user } = await open(m)
    await user.click(faces().find((f) => f.getAttribute('data-part') === `hw:${cup.id}`)!)
    expect(screenState().pick).toEqual({ hw: cup.id })
    expect(warnings()).toEqual(expected)
  })

  it('"Take it off the door" removes it as one step and goes back to the whole door', async () => {
    const { user, api } = await open()
    const p = await placeCup(user)
    await user.click(within(card()).getByRole('button', { name: REMOVE }))
    expect(model().hardware).toEqual([])
    expect(screenState().pick).toBeNull()
    expect(title()).toBe('Pocket door')
    expect(store().undoStack).toHaveLength(2)
    await settled()
    expect(lastOps(api)).toEqual([{ op: 'remove_hardware', id: p.id }])
  })

  it('a distance on the drawing types in place and moves the item: one update_hardware', async () => {
    const { user, api } = await open()
    const p = await placeCup(user)
    const label = 'From the bottom of the door, 40″. Click to change.'
    await user.click(within(stage()).getByRole('button', { name: label }))
    const input = within(stage()).getByRole('textbox', { name: label })
    expect((input as HTMLInputElement).value).toBe('40')
    await user.clear(input)
    await user.paste('36')
    await user.keyboard('{Enter}')
    expect(model().hardware[0].v).toEqual({ from: 'min', dist: 36 })
    expect(places()[0]).toBe('36″ up from the bottom of the door, 2 1/2″ from the left edge of the door.')
    expect(screenState().editing).toBeNull()
    await settled()
    expect(lastOps(api)).toEqual([{ op: 'update_hardware', id: p.id, patch: { v: { from: 'min', dist: 36 } } }])
  })

  it('a distance that doesn’t read, or is under 0, is refused in the digest’s words and changes nothing', async () => {
    const { user, api } = await open()
    await placeCup(user)
    await settled()
    for (const text of ['left', '-2']) {
      await user.click(within(stage()).getByRole('button', { name: /^From the left edge of the door, 2 1\/2″/ }))
      const input = within(stage()).getByRole('textbox', { name: /^From the left edge of the door/ })
      await user.clear(input)
      await user.paste(text)
      await user.keyboard('{Enter}')
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toBe('Not changed. Type a distance in inches, 0 or more, like 36 or 2 1/2.OK')
      expect(model().hardware[0].u).toEqual({ from: 'min', dist: 2.5 })
      await user.click(within(alert).getByRole('button', { name: 'OK' }))
    }
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
  })
})
