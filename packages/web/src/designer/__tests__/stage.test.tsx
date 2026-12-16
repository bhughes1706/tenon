import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { evaluateRules, makeEmptyModel, removeSplit, seqIds, SHOP_DEFAULTS } from '@tenon/core'
import type { Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { partsUsing } from '../model/affected.js'
import { readDoor } from '../model/door.js'
import { midRailsOps, numberOps, shapeNoteOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// The stage (digest §1.3, §2.3–2.7, §2.13): the drawing, the stage bar, turning it, picking parts,
// sizes on the drawing, hover lighting, badges, pins and the hint; a model that is not a door
// (Review Focus 1); another writer changing the piece (Review Focus 2); the commit animation. On
// the pocket door: the three-panel door from the Doors shelf, 42 × 80 × 1 3/4, two middle rails.

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const MID = 'sec_three_panel_1' // the door's root section: its split is the middle rails
const DRAWING = 'Drawing of the pocket door. Drag to turn it; click a part to pick it.'
const DEFAULT_HINT =
  'Drag to turn the door. Click a part to see its sizes, or the magnifier beside a joint size to see a joint up close.'
const RAIL_HINT = 'Drag to turn the door. The round buttons at the ends of the rail show its joint up close.'
const REMOTE = 'Claude or another window changed this piece.'

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const stage = () => screen.getByRole('region', { name: 'The door' })
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const drawing = (name = DRAWING) => within(stage()).getByRole('img', { name })
const faces = (part?: string) =>
  [...stage().querySelectorAll<SVGPathElement>(part ? `path[data-part="${part}"]` : 'path[data-part]')]
const background = () => stage().querySelector<SVGRectElement>('rect[data-bg]')!
// The sizes on the drawing: every label's chip.
const chips = () => within(stage()).queryAllByRole('button', { name: /\. Click to (change|see where it comes from)\.$/ })
const pins = (name: string) => within(stage()).queryAllByRole('button', { name })
const hint = () => stage().querySelector('.hint')!.textContent
const row = (label: string) => within(column()).getByText(label, { selector: '.nlab' }).closest('.nrow')!
const noNaN = () => expect(stage().innerHTML).not.toMatch(/NaN|Infinity/)

// How wide a part is drawn on the stage, in px: the spread of its paths' points across the screen.
function drawnWidth(part: string): number {
  const xs = faces(part).flatMap((p) => [...(p.getAttribute('d') ?? '').matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])))
  return Math.max(...xs) - Math.min(...xs)
}

async function open(m: Model = pocket(), heading = 'Pocket door') {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await waitFor(() => expect(faces().length).toBeGreaterThan(0))
  return harness
}

// Presses on `target` at (x, y), moves to (x + dx, y + dy) and lets go.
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

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the drawing', () => {
  it('draws the door as faces that say what part they are, at 772 × 756 when the stage measures nothing', async () => {
    await open()
    const svg = drawing()
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['772', '756'])
    expect(faces().length).toBeGreaterThan(20)
    for (const f of faces()) {
      expect(['0', '1', '2']).toContain(f.getAttribute('data-axis'))
      expect(['1', '-1']).toContain(f.getAttribute('data-sign'))
    }
    expect(new Set(faces().map((f) => f.getAttribute('data-part')))).toEqual(new Set(model().boards.map((b) => b.id)))
    // nothing picked: the door's three sizes, and the default hint
    expect(chips().map((c) => c.getAttribute('aria-label'))).toEqual([
      'Width, 42″. Click to change.',
      'Height, 80″. Click to change.',
      'Thickness, 1 3/4″. Click to change.',
    ])
    expect(hint()).toBe(DEFAULT_HINT)
    noNaN()
  })

  it('the stage bar: Corner is pressed; Front turns the door to the front', async () => {
    const { user } = await open()
    const views = within(stage()).getByRole('group', { name: 'View' })
    const pressed = () => within(views).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
    expect(within(views).getAllByRole('button').map((b) => b.textContent)).toEqual(['Corner', 'Front', 'Side', 'Top'])
    expect(pressed()).toEqual(['Corner'])

    await user.click(within(views).getByRole('button', { name: 'Front' }))
    expect(screenState().view).toEqual({ yaw: 0, pitch: 0 })
    expect(pressed()).toEqual(['Front'])
    await user.click(within(views).getByRole('button', { name: 'Top' }))
    expect(screenState().view).toEqual({ yaw: 0, pitch: 88 })
    expect(pressed()).toEqual(['Top'])
    noNaN()
  })

  it('“Pull the parts apart” pulls them apart and back, with no undo step', async () => {
    const { user } = await open()
    const apart = within(stage()).getByRole('button', { name: 'Pull the parts apart' })
    expect(apart.getAttribute('aria-pressed')).toBe('false')
    const together = faces().length

    await user.click(apart)
    expect(screenState().apart).toBe(true)
    expect(apart.getAttribute('aria-pressed')).toBe('true')
    expect(faces().length).toBeGreaterThan(40)
    expect(faces().length).toBeGreaterThan(together) // the tenons stick out of the rails
    expect(store().undoStack).toHaveLength(0)

    await user.click(apart)
    expect(screenState().apart).toBe(false)
    expect(faces().length).toBe(together)
    expect(store().undoStack).toHaveLength(0)
  })

  it('dragging turns the door: 40px right is 18° more yaw, and nothing is picked', async () => {
    const { user } = await open()
    await drag(user, faces('brd_three_panel_3')[0], 40, 0)
    expect(screenState().view).toEqual({ yaw: 48, pitch: 14 })
    expect(screenState().pick).toBeNull()
    expect(screenState().hoverPart).toBeNull() // a drag lights nothing it passes over (the mockup)
    // A plain move over a part afterwards does.
    await user.pointer({ target: faces('brd_three_panel_4')[0], coords: { clientX: 320, clientY: 500 } })
    expect(screenState().hoverPart).toBe('brd_three_panel_4')
  })

  it('dragging down raises the pitch, held to −12…88', async () => {
    const { user } = await open()
    await drag(user, background(), 0, 20)
    expect(screenState().view.yaw).toBe(30)
    expect(screenState().view.pitch).toBeCloseTo(21, 9)
    await drag(user, background(), 0, 1000)
    expect(screenState().view.pitch).toBe(88)
    await drag(user, background(), 0, -1000)
    expect(screenState().view.pitch).toBe(-12)
    noNaN()
  })

  it('a drag closes the why popover', async () => {
    const { user } = await open()
    act(() => screenState().set({ why: { x: 10, y: 10, stack: [] } }))
    await drag(user, background(), 10, 0)
    expect(screenState().why).toBeNull()
  })
})

describe('picking and the sizes on the drawing', () => {
  it('a click on the top rail picks it: its five sizes, two pins, its hidden tenons and the rail hint', async () => {
    const { user } = await open()
    act(() => screenState().set({ why: { x: 10, y: 10, stack: [] } }))
    await user.click(faces('brd_three_panel_3')[0])

    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    expect(screenState().why).toBeNull()
    expect(chips().map((c) => c.getAttribute('aria-label'))).toEqual([
      'Tenon length, 3″. Click to change.',
      'Tenon length, 3″. Click to change.',
      'Between the stiles, 32″. Click to see where it comes from.',
      'Top rail length, 38″. Click to see where it comes from.',
      'Top rail width, 5″. Click to change.',
    ])
    expect(pins('See the top rail joint up close')).toHaveLength(2)
    expect(stage().querySelectorAll('path[stroke-dasharray="5 4"]').length).toBeGreaterThan(0)
    expect(faces('brd_three_panel_3').some((f) => f.getAttribute('stroke') === '#5B3FD1')).toBe(true)
    expect(hint()).toBe(RAIL_HINT)
  })

  it('a pin opens that rail’s joint up close', async () => {
    const { user } = await open()
    await user.click(faces('brd_three_panel_4')[0])
    await user.click(pins('See the bottom rail joint up close')[1])
    expect(screenState().joint).toEqual({ key: 'bottom', yaw: -32, pitch: 22 })
  })

  it('a click on the background unpicks, and closes the why popover', async () => {
    const { user } = await open()
    await user.click(faces('brd_three_panel_3')[0])
    act(() => screenState().set({ why: { x: 10, y: 10, stack: [] } }))

    await user.click(background())
    expect(screenState().pick).toBeNull()
    expect(screenState().why).toBeNull()
    expect(chips()).toHaveLength(3)
    expect(pins('See the top rail joint up close')).toEqual([])
    expect(hint()).toBe(DEFAULT_HINT)
  })

  it('a click on hardware picks the hardware', async () => {
    const { user, api } = await open()
    await api.serverEdit([
      {
        op: 'add_hardware',
        placement: {
          id: 'hwp_cup',
          type: { kind: 'flush_pull', name: 'Flush cup pull', size: [2, 2, 0.125] },
          on: 'brd_three_panel_1',
          face: 'front',
          u: { from: 'min', dist: 2.5 },
          v: { from: 'min', dist: 36 },
        },
      },
    ])
    act(() => screenState().set({ noteEdit: true, why: { x: 1, y: 1, stack: [] } }))
    await user.click(faces('hw:hwp_cup')[0])
    expect(screenState().pick).toEqual({ hw: 'hwp_cup' })
    // picking closes the note editor and the why popover, as any pick does (digest §2.4)
    expect(screenState().noteEdit).toBe(false)
    expect(screenState().why).toBeNull()
  })

  it('a white size opens where it comes from: the 38 opens “Top rail length”', async () => {
    const { user } = await open()
    await user.click(faces('brd_three_panel_3')[0])
    await user.click(within(stage()).getByRole('button', { name: 'Top rail length, 38″. Click to see where it comes from.' }))

    const pop = screen.getByRole('dialog', { name: 'Top rail length' })
    expect(within(pop).getByRole('button', { name: 'value, 38″' })).toBeTruthy()
    expect(screenState().why!.stack).toHaveLength(1)
  })

  it('a violet size types in place: 3 1/4 for Tenon length, and the top rail reads 38 1/2', async () => {
    const { user, api } = await open()
    await user.click(faces('brd_three_panel_3')[0])
    await user.click(within(stage()).getAllByRole('button', { name: 'Tenon length, 3″. Click to change.' })[0])

    const box = within(stage()).getByRole('textbox', { name: 'Tenon length, 3″. Click to change.' }) as HTMLInputElement
    expect(box.value).toBe('3')
    expect(screenState().editing).toEqual({ key: 'tenon_len', src: 'draw', lid: 'tenon-a' })
    expect(screenState().joint).toBeNull() // typed on the drawing: no close-up
    await user.clear(box)
    await user.type(box, '3 1/4{Enter}')

    await waitFor(() =>
      expect(api.applyModelOps).toHaveBeenCalledWith('mdl_three_panel_door', expect.any(Number), [
        { op: 'set_number', name: 'tenon_len', value: 3.25 },
      ]),
    )
    expect(within(stage()).queryByRole('textbox')).toBeNull()
    expect(within(stage()).getByRole('button', { name: 'Top rail length, 38 1/2″. Click to see where it comes from.' })).toBeTruthy()
    await settled()
  })

  it('a violet size typed as 0 is refused in the screen’s words, against its row', async () => {
    const { user, api } = await open()
    await user.click(within(stage()).getByRole('button', { name: 'Height, 80″. Click to change.' }))
    const box = within(stage()).getByRole('textbox', { name: 'Height, 80″. Click to change.' })
    await user.clear(box)
    await user.type(box, '0{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Not changed. Height has to be more than 0.OK')
    expect(row('Height').className).toContain('bad')
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('hovering the Width row lights every part the width moves; a cut row lights its boards', async () => {
    const { user } = await open()
    const lit = (ids: string[]) => {
      const strokes = (id: string) =>
        faces(id).filter((f) => f.getAttribute('fill') !== 'none' && f.getAttribute('stroke') !== 'none').map((f) => f.getAttribute('stroke'))
      for (const b of model().boards) {
        const s = strokes(b.id)
        if (ids.includes(b.id)) expect(s.every((c) => c === '#6A50DA'), b.id).toBe(true)
        else expect(s.includes('#6A50DA'), b.id).toBe(false)
      }
    }
    const width = partsUsing(evaluateRules(model()).model, 'size.0')
    expect(width.length).toBeGreaterThan(0)

    await user.hover(row('Width'))
    expect(screenState().hoverNum).toBe('size.0')
    lit(width)

    await user.unhover(row('Width'))
    lit([])

    act(() => screenState().set({ hoverRow: 'panels' }))
    lit(['brd_three_panel_8', 'brd_three_panel_9', 'brd_three_panel_10'])
  })

  it('hovering a size on the drawing makes its number hot', async () => {
    const { user } = await open()
    const width = within(stage()).getByRole('button', { name: 'Width, 42″. Click to change.' })
    await user.hover(width)
    expect(screenState().hoverNum).toBe('size.0')
    expect(row('Width').className).toContain('hot')
    expect(width.className).toContain('hot')
    await user.unhover(width)
    expect(screenState().hoverNum).toBeNull()
  })

  it('a “shaped later” note on the top rail shows as a badge on it', async () => {
    const m = pocket()
    await open(change(m, shapeNoteOps(readDoor(m)!, 'brd_three_panel_3', 'Arched, 1 1/2 rise')))
    const badge = within(stage()).getByTitle('Shaped later: Arched, 1 1/2 rise')
    expect(badge.getAttribute('aria-label')).toBe('Shaped later: Arched, 1 1/2 rise')
    expect(badge.className).toBe('badge')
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

  it('two free boards: drawn, picked, sized, and a length typed sends update_board', async () => {
    const { user, api } = await open(planks(), 'Two planks')
    drawing('Drawing of the two planks. Drag to turn it; click a part to pick it.')
    expect(new Set(faces().map((f) => f.getAttribute('data-part')))).toEqual(new Set(['brd_a', 'brd_b']))
    expect(chips()).toEqual([]) // no piece, nothing picked: no sizes

    await user.click(faces('brd_a')[0])
    expect(screenState().pick).toEqual({ part: 'brd_a' })
    expect(chips().map((c) => c.getAttribute('aria-label'))).toEqual([
      'Plank A length, 24″. Click to change.',
      'Plank A width, 5 1/2″. Click to change.',
      'Plank A thickness, 3/4″. Click to change.',
    ])

    await user.click(within(stage()).getByRole('button', { name: 'Plank A length, 24″. Click to change.' }))
    const box = within(stage()).getByRole('textbox', { name: 'Plank A length, 24″. Click to change.' })
    await user.clear(box)
    await user.type(box, '30{Enter}')
    await waitFor(() =>
      expect(api.applyModelOps).toHaveBeenCalledWith('mdl_planks', expect.any(Number), [
        { op: 'update_board', id: 'brd_a', patch: { dims: { l: 30, w: 5.5, t: 0.75 } } },
      ]),
    )
    expect(within(stage()).getByRole('button', { name: 'Plank A length, 30″. Click to change.' })).toBeTruthy()
    noNaN()
    await settled()
  })

  it('a board’s length typed as 0 is refused in the screen’s words', async () => {
    const { user, api } = await open(planks(), 'Two planks')
    await user.click(faces('brd_b')[0])
    await user.click(within(stage()).getByRole('button', { name: 'Plank B length, 18″. Click to change.' }))
    const box = within(stage()).getByRole('textbox', { name: 'Plank B length, 18″. Click to change.' })
    await user.clear(box)
    await user.type(box, '0{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Not changed. Plank B length has to be more than 0.OK')
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })
})

describe('when another writer changes the piece (Review Focus 2)', () => {
  it('takes away the picked second middle rail (2 middle rails → 1): the pick goes, with no error', async () => {
    const errors = vi.spyOn(console, 'error')
    const { user, api } = await open()
    await user.click(faces('brd_three_panel_7')[0])
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_7' })
    expect(pins('See the middle rail joint up close')).toHaveLength(2)

    const doc = api.docs.get('mdl_three_panel_door')!
    await api.serverEdit(midRailsOps(doc, 1, SHOP_DEFAULTS, seqIds('t')))

    expect(model().boards.some((b) => b.id === 'brd_three_panel_7')).toBe(false)
    expect(screenState().pick).toBeNull()
    expect(faces('brd_three_panel_7')).toEqual([])
    expect(pins('See the middle rail joint up close')).toEqual([])
    expect(chips()).toHaveLength(3)
    expect(screen.getByText(REMOTE)).toBeTruthy()
    expect(errors).not.toHaveBeenCalled()
    noNaN()
  })

  it('a refusal whose row is gone goes too: Middle rail width, then the middle rail is removed', async () => {
    const { user, api } = await open()
    await user.click(within(column()).getByRole('button', { name: 'Middle rail width, 5″. Click to change.' }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Middle rail width' }))
    await user.keyboard('70{Enter}')
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(store().refusal).not.toBeNull()
    expect(screenState().refusalKey).toBe('mid_rail_w')

    const doc = api.docs.get('mdl_three_panel_door')!
    await api.serverEdit(removeSplit(doc, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t')))

    expect(within(column()).queryByText('Middle rail width', { selector: '.nlab' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(store().refusal).toBeNull()
    expect(screenState().refusalKey).toBeNull()
  })

  it('so does the screen’s own refusal (a parse error) on a row that goes', async () => {
    const { user, api } = await open()
    await user.click(within(column()).getByRole('button', { name: 'Middle rail width, 5″. Click to change.' }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Middle rail width' }))
    await user.keyboard('wide{Enter}')
    expect(screenState().localRefusal).toEqual({ msg: 'Tenon reads inches, like 41 1/2, 41-1/2 or 41.5.', key: 'mid_rail_w' })

    const doc = api.docs.get('mdl_three_panel_door')!
    await api.serverEdit(removeSplit(doc, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t')))

    expect(screenState().localRefusal).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a refusal whose row is still there stays, and so does the pick', async () => {
    const { user, api } = await open()
    await user.click(faces('brd_three_panel_3')[0])
    await user.click(within(column()).getByRole('button', { name: 'Stile width, 5″. Click to change.' }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Stile width' }))
    await user.keyboard('22{Enter}')
    const refusal = store().refusal
    expect(refusal).not.toBeNull()

    const doc = api.docs.get('mdl_three_panel_door')!
    await api.serverEdit(midRailsOps(doc, 1, SHOP_DEFAULTS, seqIds('t')))

    expect(store().refusal).toBe(refusal)
    expect(screenState().refusalKey).toBe('stile_w')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(row('Stile width').className).toContain('bad')
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
  })
})

describe('typing on the drawing', () => {
  const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' }) // false when it was handled

  it('while a size on the drawing is typed in, Escape on the screen leaves the why popover open', async () => {
    await open()
    act(() => screenState().set({ editing: { key: 'size.0', src: 'draw', lid: 'size.0' }, why: { x: 300, y: 200, stack: [] } }))
    expect(within(stage()).getByRole('textbox', { name: 'Width, 42″. Click to change.' })).toBeTruthy()

    expect(escape()).toBe(true) // the screen leaves the key alone
    expect(screenState().why).not.toBeNull()
    expect(screenState().editing).toEqual({ key: 'size.0', src: 'draw', lid: 'size.0' })
  })

  it('the input cancels itself on Escape', async () => {
    const { user, api } = await open()
    await user.click(within(stage()).getByRole('button', { name: 'Width, 42″. Click to change.' }))
    await user.keyboard('30{Escape}')
    expect(screenState().editing).toBeNull()
    expect(within(stage()).queryByRole('textbox')).toBeNull()
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('a size whose label goes from the drawing takes its input with it, so Escape works again', async () => {
    await open()
    act(() => screenState().set({ editing: { key: 'size.2', src: 'draw', lid: 'size.2' } }))
    expect(within(stage()).getByRole('textbox', { name: 'Thickness, 1 3/4″. Click to change.' })).toBeTruthy()

    act(() => screenState().set({ view: { yaw: 0, pitch: 0 } })) // from the front the thickness is a point
    expect(within(stage()).queryByRole('textbox')).toBeNull()
    expect(screenState().editing).toBeNull()

    act(() => screenState().set({ why: { x: 1, y: 1, stack: [] } }))
    expect(escape()).toBe(false)
    expect(screenState().why).toBeNull()
  })
})

describe('the commit animation (digest §2.13)', () => {
  it('under reduced motion a commit redraws at once', async () => {
    reducedMotion()
    await open()
    const before = drawnWidth('brd_three_panel_3')

    act(() => void store().dispatch(numberOps(model(), 'stile_w', 6))) // the top rail: 32″ → 30″ between the stiles
    const now = drawnWidth('brd_three_panel_3')
    expect(now).toBeLessThan(before)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))
    })
    expect(drawnWidth('brd_three_panel_3')).toBe(now)
    await settled()
  })

  it('otherwise the drawing eases from the old door to the new over 320 ms', async () => {
    await open()
    const before = drawnWidth('brd_three_panel_3')
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })

    act(() => void store().dispatch(numberOps(model(), 'stile_w', 6)))
    expect(drawnWidth('brd_three_panel_3')).toBeCloseTo(before, 1) // the first frame: the door as it was
    act(() => void vi.advanceTimersByTime(160))
    const halfway = drawnWidth('brd_three_panel_3')
    act(() => void vi.advanceTimersByTime(400))
    const after = drawnWidth('brd_three_panel_3')

    expect(after).toBeLessThan(before)
    expect(halfway).toBeGreaterThan(after)
    expect(halfway).toBeLessThan(before)
    vi.useRealTimers()
    await settled()
  })

  it('undo redraws at once', async () => {
    await open()
    act(() => void store().dispatch(numberOps(model(), 'stile_w', 6)))
    await settled()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))
    })
    const six = drawnWidth('brd_three_panel_3')

    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    await act(async () => void (await store().undo()))
    expect(model().piece!.numbers.find((n) => n.name === 'stile_w')!.value).toBe(5)
    expect(drawnWidth('brd_three_panel_3')).toBeGreaterThan(six + 1)
    vi.useRealTimers()
    await settled()
  })
})

describe('extremes', () => {
  it('a 1000″ wide door fits the stage, with no NaN or Infinity in the drawing or its sizes', async () => {
    const { user } = await open()
    await user.click(within(column()).getByRole('button', { name: 'Width, 42″. Click to change.' }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Width' }))
    await user.keyboard('1000{Enter}')
    await waitFor(() => expect(model().piece!.size[0]).toBe(1000))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400)) // the animation ends
    })
    await user.click(faces('brd_three_panel_3')[0])

    expect(within(stage()).getByRole('button', { name: 'Top rail length, 996″. Click to see where it comes from.' })).toBeTruthy()
    noNaN()
    const xs = faces().flatMap((p) => [...(p.getAttribute('d') ?? '').matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])))
    expect(xs.every(Number.isFinite)).toBe(true)
    await settled()
  })
})
