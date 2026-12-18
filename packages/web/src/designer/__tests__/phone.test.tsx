import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import { makeEmptyModel, STARTER_HARDWARE } from '@tenon/core'
import type { HardwarePlacement, Model } from '@tenon/core'
import { useIsMobile } from '../../lib/useIsMobile.js'
import { useModelStore } from '../../lib/modelStore.js'
import { numberOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { cabinet, change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// The designer on a phone (spec §5.5 "Phone"): the drawing, then the picked part's card and the
// cut list, stacked. It reads the piece and changes nothing: no numbers column, no tray, no Doors
// shelf or save, no choices, steppers or note editor, no hints about changing the door, and its
// sizes are text. Turning and picking still work. On the
// pocket door: the three-panel door from the Doors shelf, 42 × 80 × 1 3/4, two middle rails.

const PHONE = '(max-width: 767px)'
const CUP: HardwarePlacement = {
  id: 'hwp_cup',
  type: STARTER_HARDWARE.find((t) => t.kind === 'flush_pull')!,
  on: 'brd_three_panel_2',
  face: 'front',
  u: { from: 'max', dist: 2.5 },
  v: { from: 'min', dist: 36 },
  placed_by: null,
}
const bare = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const pocket = (): Model => change(bare(), [{ op: 'add_hardware', placement: CUP }])

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const root = () => document.querySelector<HTMLElement>('.dz')!
const banner = () => screen.getByRole('banner')
const stage = () => screen.getByRole('region', { name: 'The door' })
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const cardButtons = () => within(card()).queryAllByRole('button').map((b) => b.textContent)
const faces = (part: string) => [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${part}"]`)]
// The sizes on the drawing: as text, each read out as its name and value.
const sizes = () => [...stage().querySelectorAll<HTMLElement>('.dl .chip')]
const sizeNames = () => sizes().map((c) => c.getAttribute('aria-label'))

// matchMedia as the window answers it: the phone's width matches while `phone` is true, and
// nothing else ever does. `turn` changes it and tells whoever listens, as turning a phone does.
function media(phone: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>()
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return query === PHONE && phone
        },
        media: query,
        onchange: null,
        addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => query === PHONE && listeners.add(fn),
        removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.delete(fn),
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  )
  return {
    turn(to: boolean) {
      phone = to
      act(() => {
        for (const fn of [...listeners]) fn({ matches: to, media: PHONE } as MediaQueryListEvent)
      })
    },
  }
}

async function open(model: Model = pocket()) {
  const harness = renderScreen(model)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await waitFor(() => expect(faces('brd_three_panel_3').length).toBeGreaterThan(0))
  return harness
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useIsMobile', () => {
  it('is true below 768px, as matchMedia says, and follows it when it changes', () => {
    const m = media(false)
    const { result } = renderHook(() => useIsMobile())
    expect(result.current).toBe(false)
    m.turn(true)
    expect(result.current).toBe(true)
    m.turn(false)
    expect(result.current).toBe(false)
  })

  it('starts true on a phone', () => {
    media(true)
    expect(renderHook(() => useIsMobile()).result.current).toBe(true)
  })
})

describe('the designer on a phone', () => {
  beforeEach(() => {
    media(true)
  })

  it('stacks the drawing, then the card and the cut list, with no numbers column and no tray', async () => {
    await open()
    const main = root().querySelector('.main')!
    expect([...main.children].map((c) => c.className)).toEqual(['stage', 'side'])
    expect([...side().children].map((c) => c.getAttribute('aria-label') ?? c.className)).toEqual(['card', "What you'll cut"])
    expect(screen.queryByRole('complementary', { name: 'Your numbers' })).toBeNull()
    expect(screen.queryByRole('contentinfo', { name: 'Hardware to place' })).toBeNull()
    expect(root().querySelector('.nums, .tray')).toBeNull()
  })

  it('the top bar has nothing that changes the piece, the job or the shelf: no Undo, Redo, Doors shelf, save or menu', async () => {
    await open()
    expect(within(banner()).queryAllByRole('button')).toEqual([])
    expect(banner().querySelector('.topacts')).toBeNull()
    expect(within(banner()).getByText('Saved')).toBeTruthy()
  })

  it('the ways out stay: "Tenon" to the jobs board and the job’s name to the job’s page', async () => {
    const model = pocket()
    const job = {
      id: 'job_front_hall',
      title: 'Front hall',
      models: [{ id: model.id, job_id: 'job_front_hall', name: model.name, rev: model.rev, thumbnail: null, created_at: '', updated_at: '' }],
    }
    renderScreen(model, { job })
    await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })

    const jobLink = await within(banner()).findByRole('link', { name: 'Front hall' })
    expect(jobLink.getAttribute('href')).toBe('/jobs/job_front_hall')
    expect(within(banner()).getByRole('link', { name: 'Tenon' }).getAttribute('href')).toBe('/jobs')
    expect(banner().querySelector('.topacts')).toBeNull()
  })

  it('⌘K opens the command palette, which goes places and changes nothing', async () => {
    const { user } = await open()
    await user.keyboard('{Meta>}k{/Meta}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeTruthy()
    await user.keyboard('{Meta>}k{/Meta}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull())
  })

  it('⌘Z and ⇧⌘Z undo and redo nothing, and leave the keys to the browser', async () => {
    const { user } = await open()
    await act(async () => void (await store().dispatch(numberOps(store().model!, 'size.0', 36))))
    useModelStore.setState({ redoStack: store().undoStack })

    expect(fireEvent.keyDown(document.body, { key: 'z', metaKey: true })).toBe(true) // not prevented
    expect(fireEvent.keyDown(document.body, { key: 'z', metaKey: true, shiftKey: true })).toBe(true)
    await user.keyboard('{Meta>}z{/Meta}')

    expect(store().model!.piece!.size[0]).toBe(36)
    expect(store().undoStack).toHaveLength(1)
    expect(store().commit.kind).toBe('edit')
  })

  it('an empty piece keeps its sentence, with no Doors shelf or Cases shelf to start from', async () => {
    renderScreen(makeEmptyModel('mdl_new', 'Untitled'))
    await screen.findByRole('heading', { level: 1, name: 'Untitled' }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    expect(within(stage()).getByText('This piece is empty. Start from the Doors shelf or the Cases shelf.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Doors shelf' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cases shelf' })).toBeNull()
  })

  it('a cabinet has no fronts to hide on a phone: it is drawn whole', async () => {
    const b18 = cabinet('base_drawer_door')
    renderScreen(b18)
    await screen.findByRole('heading', { level: 1, name: b18.name }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    const stage = () => screen.getByRole('region', { name: 'The cabinet' })
    await waitFor(() => expect(stage().querySelectorAll('path[data-part]').length).toBeGreaterThan(0))
    expect(within(stage()).queryByRole('button', { name: 'Hide the fronts' })).toBeNull()
    expect(within(stage()).queryByRole('button', { name: 'Show the fronts' })).toBeNull()
    const drawn = new Set([...stage().querySelectorAll('path[data-part]')].map((p) => p.getAttribute('data-part')))
    for (const b of b18.boards) expect(drawn.has(b.id), b.id).toBe(true)
    expect(within(banner()).queryByRole('button', { name: 'Cases shelf' })).toBeNull()
  })

  it('the hints about changing the door are left off; the ones about turning and close-ups stay', async () => {
    const { user } = await open(bare())
    // Nothing picked: the stage's hint names the magnifier and the card's "sizes and choices".
    expect(stage().querySelector('.hint')).toBeNull()
    expect(card().querySelector('.place')).toBeNull()
    expect(screen.queryByText(/magnifier|sizes and choices/)).toBeNull()
    // No hardware: the cut list's line says to drag it from the tray, which a phone doesn't have.
    const cut = within(side()).getByRole('region', { name: "What you'll cut" })
    expect(within(cut).queryByRole('heading', { name: 'Hardware' })).toBeNull()
    expect(screen.queryByText(/Drag hardware/)).toBeNull()

    await user.click(faces('brd_three_panel_3')[0])
    expect(stage().querySelector('.hint')!.textContent).toBe(
      'Drag to turn the door. The round buttons at the ends of the rail show its joint up close.',
    )
    await user.click(within(stage()).getAllByRole('button', { name: 'See the top rail joint up close' })[0])
    expect(stage().querySelector('.hint')!.textContent).toBe('Drag to turn the joint. Dashed lines are hidden edges.')
  })

  it('the sizes on the drawing are text, not buttons, and nothing on the stage types', async () => {
    const { user } = await open()
    expect(sizeNames()).toEqual(['Width, 42″', 'Height, 80″', 'Thickness, 1 3/4″'])
    for (const chip of sizes()) {
      expect(chip.tagName).toBe('SPAN')
      expect(chip.getAttribute('role')).toBe('img')
      expect(chip.className).toBe('chip sm yours')
    }
    expect(within(stage()).queryAllByRole('button', { name: /Click to (change|see where it comes from)\.$/ })).toEqual([])

    await user.click(sizes()[0])
    expect(within(stage()).queryByRole('textbox')).toBeNull()
    expect(screenState().editing).toBeNull()
  })

  it('a picked rail shows its sizes and its card, with no joint choices, steppers or note editor', async () => {
    const { user } = await open()
    await user.click(faces('brd_three_panel_3')[0])

    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    expect(title()).toBe('Top rail')
    expect(card().querySelector('.sub')!.textContent).toBe('White oak, 1 3/4″ thick')
    expect(card().querySelector('.place')!.textContent).toBe('Runs between the stiles, at the top of the door.')
    expect(cardButtons()).toEqual(['Show the whole door'])
    expect(card().querySelector('.jb, .segs, .sb, .noteline, input, select')).toBeNull()
    // Its sizes, as text: what follows from the numbers reads as it does on a computer.
    expect(sizeNames()).toEqual([
      'Tenon length, 3″',
      'Tenon length, 3″',
      'Between the stiles, 32″',
      'Top rail length, 38″',
      'Top rail width, 5″',
    ])
    expect(sizes().every((c) => c.tagName === 'SPAN')).toBe(true)
  })

  it('a picked middle rail, panel and stile: no stepper, choice or note editor on any of them', async () => {
    const { user } = await open()
    for (const [part, name] of [
      ['brd_three_panel_6', 'Lock rail'],
      ['brd_three_panel_8', 'Panel, bottom section'],
      ['brd_three_panel_1', 'Left stile'],
    ] as const) {
      await user.click(faces(part)[0])
      expect(title()).toBe(name)
      expect(cardButtons()).toEqual(['Show the whole door'])
      expect(card().querySelector('.jb, .segs, .sb, .stepper, .noteline, input, select')).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /middle rail$/ })).toBeNull() // − and +
  })

  it('nothing picked: the door’s card has no wood to choose', async () => {
    await open()
    expect(title()).toBe('Pocket door')
    expect(within(card()).queryByRole('combobox')).toBeNull()
    expect(cardButtons()).toEqual([])
  })

  it('picked hardware shows where it is, with nothing to move or take off', async () => {
    const { user } = await open()
    await user.click(within(side()).getByRole('button', { name: 'Flush cup pull, 2″ round' }))
    expect(screenState().pick).toEqual({ hw: 'hwp_cup' })
    expect(title()).toBe('Flush cup pull')
    expect([...card().querySelectorAll('.sub, .place')].map((p) => p.textContent)).toEqual([
      'On the right stile, front face',
      '36″ up from the bottom of the door, 2 1/2″ from the right edge of the door.',
    ])
    expect(cardButtons()).toEqual(['Show the whole door'])
    expect(sizeNames()).toEqual(['From the right edge of the door, 2 1/2″', 'From the bottom of the door, 36″'])
    expect(sizes().every((c) => c.tagName === 'SPAN')).toBe(true)
  })

  it('a joint up close: its facts, with no choices and no steppers', async () => {
    const { user } = await open()
    await user.click(faces('brd_three_panel_3')[0])
    await user.click(within(stage()).getAllByRole('button', { name: 'See the top rail joint up close' })[0])

    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(title()).toBe('Top rail into the left stile')
    expect(cardButtons()).toEqual(['Back to the whole door'])
    expect(within(card()).queryByRole('group')).toBeNull()
    expect(within(card()).getByRole('heading', { level: 3, name: 'What you see' })).toBeTruthy()
    expect(card().querySelectorAll('.fact').length).toBeGreaterThan(0)
    expect(within(stage()).queryAllByRole('button', { name: /1\/16″ (smaller|bigger)$/ })).toEqual([])
    expect(stage().querySelector('.lstep .sb')).toBeNull() // each size keeps its name over it
    expect(stage().querySelectorAll('.lstep .lname').length).toBeGreaterThan(0)
    expect(sizes().length).toBeGreaterThan(0)
    expect(sizes().every((c) => c.tagName === 'SPAN')).toBe(true)
  })

  it('the drawing still turns, from the stage bar and by dragging, and the cut list still picks', async () => {
    const { user } = await open()
    await user.click(within(within(stage()).getByRole('group', { name: 'View' })).getByRole('button', { name: 'Front' }))
    expect(screenState().view).toEqual({ yaw: 0, pitch: 0 })

    const target = faces('brd_three_panel_3')[0]
    await user.pointer([
      { keys: '[MouseLeft>]', target, coords: { clientX: 300, clientY: 300 } },
      { target, coords: { clientX: 320, clientY: 300 } },
      { target, coords: { clientX: 340, clientY: 300 } },
      { keys: '[/MouseLeft]', target, coords: { clientX: 340, clientY: 300 } },
    ])
    expect(screenState().view).toEqual({ yaw: 18, pitch: 0 })
    expect(screenState().pick).toBeNull()

    const cut = within(side()).getByRole('region', { name: "What you'll cut" })
    await user.click(within(cut).getByRole('button', { name: 'Bottom rail' }))
    expect(screenState().pick).toEqual({ part: 'brd_three_panel_4' })
    expect(title()).toBe('Bottom rail')
    expect(store().undoStack).toHaveLength(0)
  })
})

describe('a phone turned from landscape to portrait', () => {
  it('drops what was being changed: the input, the armed hardware, a refusal, the save popover and the shelf', async () => {
    const m = media(false)
    const { user } = await open()
    const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
    const tray = () => screen.getByRole('contentinfo', { name: 'Hardware to place' })
    await waitFor(() => expect(within(tray()).getAllByRole('button').length).toBeGreaterThan(0))
    await user.click(within(tray()).getByRole('button', { name: /^Flush cup pull/ }))
    await user.click(within(column()).getByRole('button', { name: 'Width, 42″. Click to change.' }))
    expect(screenState().armed).not.toBeNull()
    expect(screenState().editing).toEqual({ key: 'size.0', src: 'col' })

    m.turn(true)
    expect(screenState().editing).toBeNull()
    expect(screenState().armed).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(stage().querySelector('.hint.armed')).toBeNull()
    expect(stage().querySelector('svg.draw')!.getAttribute('class')).toBe('draw')

    m.turn(false)
    await user.click(within(column()).getByRole('button', { name: 'Width, 42″. Click to change.' }))
    await user.paste('wide')
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('alert')).toBeTruthy()

    m.turn(true)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screenState().localRefusal).toBeNull()
    expect(store().undoStack).toHaveLength(0)

    // The save popover and the Doors shelf change the shelf and the job: they close too, for good.
    m.turn(false)
    await user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    expect(screen.getByRole('dialog', { name: 'Save as a new style' })).toBeTruthy()
    m.turn(true)
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()
    m.turn(false)
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()
    await user.click(within(banner()).getByRole('button', { name: 'Doors shelf' }))
    const shelf = await screen.findByRole('dialog', { name: 'Doors shelf' })
    await waitFor(() => expect(within(shelf).getAllByRole('button', { name: 'Start a new door from this' }).length).toBeGreaterThan(0))
    m.turn(true)
    expect(screen.queryByRole('dialog', { name: 'Doors shelf' })).toBeNull()
    expect(screenState()).toMatchObject({ shelfOpen: false, saveOpen: false })
  })
})
