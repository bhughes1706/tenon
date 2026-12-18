import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { makeEmptyModel } from '@tenon/core'
import type { Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { ModelMeta } from '../../lib/jobsApi.js'
import { numberOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { change, starter } from './fixtures.js'
import { renderScreen, type HarnessJob } from './harness.js'

// The pocket door: the three-panel door from the Doors shelf, renamed, in the Front hall job.
const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const closet = (): Model => starter('Shaker cabinet door', { name: 'Closet door' })
const meta = (m: Model): ModelMeta => ({
  id: m.id, job_id: 'job_front_hall', name: m.name, rev: m.rev, thumbnail: null, created_at: '', updated_at: '',
})
const frontHall = (...models: Model[]): HarnessJob => ({ id: 'job_front_hall', title: 'Front hall', models: models.map(meta) })

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const banner = () => screen.getByRole('banner')
const shelf = () => screen.getByRole('dialog', { name: 'Doors shelf' })
const popover = () => screen.getByRole('dialog', { name: 'Save as a new style' })
const nameInput = () => within(popover()).getByLabelText('Name on the Doors shelf') as HTMLInputElement
const START = 'Start a new door from this'
// The starters on the shelf, in the shelf's order.
const STARTERS = [
  'Three-panel door',
  'Shaker cabinet door',
  'Two panels side by side',
  'Four-panel door',
  'Five-panel door',
  'Six-panel door',
  'Two over one',
  'Glass over panel',
  'Slab door',
]

// The screen with the piece loaded (the designer chunk and the piece arrive asynchronously).
async function open(model: Model = pocket(), opts: Parameters<typeof renderScreen>[1] = { job: frontHall(pocket()) }) {
  const harness = renderScreen(model, opts)
  await screen.findByRole('heading', { level: 1, name: model.name }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  return harness
}

// The shelf opened from the top bar, its starters (and any saved styles) on it.
async function openShelf(h: Awaited<ReturnType<typeof open>>, items = STARTERS.length) {
  await h.user.click(within(banner()).getByRole('button', { name: 'Doors shelf' }))
  await waitFor(() => expect(within(shelf()).getAllByRole('button', { name: START })).toHaveLength(items))
}

// One item of the open shelf: the part of the dialog that holds its picture.
const itemOf = (name: string): HTMLElement => within(shelf()).getByRole('img', { name: `${name}, front view` }).closest('.item') as HTMLElement

// A post the test lets go of when it chooses.
function holdNextPost(api: ReturnType<typeof renderScreen>['api']): () => Promise<void> {
  const real = api.applyModelOps.getMockImplementation()!
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  api.applyModelOps.mockImplementationOnce(async (...args) => {
    await gate
    return real(...args)
  })
  return async () => {
    await act(async () => {
      release()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the Doors shelf (digest §2.9)', () => {
  it('opens a dialog whose lede names the job, with the starters in order', async () => {
    const h = await open()
    await openShelf(h)

    const dialog = shelf()
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Doors shelf' })).toBeTruthy()
    expect(
      within(dialog).getByText(
        'Drawn to the same scale, so you can see their real sizes side by side. Starting from one adds a new door to the Front hall job; the door you have open stays in its tab.',
      ),
    ).toBeTruthy()
    expect(within(dialog).getAllByRole('img').map((p) => p.getAttribute('aria-label'))).toEqual(STARTERS.map((n) => `${n}, front view`))
    expect(within(dialog).getAllByRole('button', { name: 'Close' })).toHaveLength(1)
    expect(h.api.listLibrary).toHaveBeenCalledWith('doors')
  })

  it('each item has its name, a size line and the Start button', async () => {
    const h = await open()
    await openShelf(h)

    const three = itemOf('Three-panel door')
    expect(within(three).getByText('Three-panel door')).toBeTruthy()
    expect(within(three).getByText('42 × 80 × 1 3/4″, white oak')).toBeTruthy()
    expect(within(three).getByRole('button', { name: START })).toBeTruthy()
    const shaker = itemOf('Shaker cabinet door')
    expect(within(shaker).getByText('15 × 30 × 3/4″, black cherry')).toBeTruthy()
    expect(within(shaker).getByRole('button', { name: START })).toBeTruthy()
    expect(within(itemOf('Slab door')).getByRole('button', { name: START })).toBeTruthy()
  })

  it('draws each door at 2.7 px an inch through the stage’s own painter, on the ledge', async () => {
    const h = await open()
    await openShelf(h)

    const three = within(shelf()).getByRole('img', { name: 'Three-panel door, front view' })
    expect(three.getAttribute('width')).toBe(String(Math.round(42 * 2.7)))
    expect(three.getAttribute('height')).toBe(String(Math.round(80 * 2.7)))
    expect(three.closest('.pic')).not.toBeNull() // the picture's area, with the ledge as its floor
    const paths = [...three.querySelectorAll('path')]
    expect(paths.length).toBeGreaterThanOrEqual(8) // two stiles, three rails, three panels, facing front
    for (const p of paths) {
      expect(p.getAttribute('d')).not.toMatch(/NaN|Infinity/)
      expect(p.getAttribute('fill')).toMatch(/^rgb\(|^#|^none$/)
    }
    // Every point lies on the picture: its left at 0, its top at 0, 2.7 px to the inch.
    const xy = paths.flatMap((p) => [...p.getAttribute('d')!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]))
    expect(Math.min(...xy.map(([x]) => x))).toBeCloseTo(0, 1)
    expect(Math.min(...xy.map(([, y]) => y))).toBeCloseTo(0, 1)
    expect(Math.max(...xy.map(([x]) => x))).toBeCloseTo(42 * 2.7, 1)
    expect(Math.max(...xy.map(([, y]) => y))).toBeCloseTo(80 * 2.7, 1)
    const shaker = within(shelf()).getByRole('img', { name: 'Shaker cabinet door, front view' })
    expect(shaker.getAttribute('width')).toBe(String(Math.round(15 * 2.7)))
    expect(shaker.getAttribute('height')).toBe(String(Math.round(30 * 2.7)))
  })

  it('draws the glass in Glass over panel translucent, as the stage does (R55)', async () => {
    const h = await open()
    await openShelf(h)

    const glassy = [...within(shelf()).getByRole('img', { name: 'Glass over panel, front view' }).querySelectorAll('path')]
    const panes = glassy.filter((p) => p.getAttribute('fill') === 'var(--dz-glass)')
    expect(panes.length).toBeGreaterThan(0)
    for (const p of panes) expect(p.getAttribute('fill-opacity')).toBe('0.6')
    // Only the glass: the wood is opaque.
    for (const p of glassy.filter((q) => q.getAttribute('fill') !== 'var(--dz-glass)')) expect(p.getAttribute('fill-opacity')).toBeNull()
    // And a door with no glass has none.
    const plain = [...within(shelf()).getByRole('img', { name: 'Three-panel door, front view' }).querySelectorAll('path')]
    expect(plain.some((p) => p.getAttribute('fill-opacity') !== null)).toBe(false)
  })

  it('tags the item the open door came from, and nothing else on the starters', async () => {
    const h = await open()
    await openShelf(h)

    expect(within(shelf()).getAllByText('Your open door started from this')).toHaveLength(1)
    expect(within(itemOf('Three-panel door')).getByText('Your open door started from this')).toBeTruthy()
    expect(within(shelf()).queryByText('Saved by you')).toBeNull()
  })

  it('tags an item whose name is not a starter’s “Saved by you”, after the starters', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}')
    await waitFor(() => expect(h.api.saveToLibrary).toHaveBeenCalledTimes(1))
    await openShelf(h, STARTERS.length + 1)

    const saved = itemOf('Pocket door, 42 × 80')
    expect(within(saved).getByText('Saved by you')).toBeTruthy()
    expect(within(saved).getByText('42 × 80 × 1 3/4″, white oak')).toBeTruthy()
    expect(within(shelf()).getAllByText('Saved by you')).toHaveLength(1)
    expect(within(shelf()).getAllByRole('img').map((p) => p.getAttribute('aria-label'))[STARTERS.length]).toBe('Pocket door, 42 × 80, front view')
  })

  it('closes with Escape, with Close and with a click on the scrim, but not with a click on the dialog', async () => {
    const h = await open()
    await openShelf(h)
    await h.user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Doors shelf' })).toBeNull()
    expect(screenState().shelfOpen).toBe(false)

    await openShelf(h)
    await h.user.click(within(shelf()).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Doors shelf' })).toBeNull()
    expect(screenState().shelfOpen).toBe(false)

    await openShelf(h)
    await h.user.click(within(shelf()).getByRole('heading', { name: 'Doors shelf' }))
    expect(screenState().shelfOpen).toBe(true)
    await h.user.click(shelf().parentElement!)
    expect(screen.queryByRole('dialog', { name: 'Doors shelf' })).toBeNull()
    expect(screenState().shelfOpen).toBe(false)
  })

  it('one Escape closes exactly the shelf, leaving a refusal that was up for the next one', async () => {
    const h = await open()
    act(() => screenState().set({ localRefusal: { msg: 'Nope.', key: null } }))
    await openShelf(h)
    await h.user.keyboard('{Escape}') // the refusal goes first (D§2.14)
    expect(screenState().localRefusal).toBeNull()
    expect(screenState().shelfOpen).toBe(true)
    await h.user.keyboard('{Escape}')
    expect(screenState().shelfOpen).toBe(false)
  })

  it('the empty piece’s “Doors shelf” button opens it, and with no job the lede says no job', async () => {
    const h = await open(makeEmptyModel('mdl_new', 'Untitled'), {})
    await h.user.click(within(screen.getByRole('region', { name: 'The door' })).getByRole('button', { name: 'Doors shelf' }))

    const dialog = await screen.findByRole('dialog', { name: 'Doors shelf' })
    // On an empty piece each door is offered for this piece (see "an empty piece started from …").
    await waitFor(() => expect(within(dialog).getAllByRole('button', { name: 'Start from this door' })).toHaveLength(STARTERS.length))
    expect(within(dialog).queryByText(/job/)).toBeNull()
  })

  it('draws a piece that is not a door as plain boards', async () => {
    const plank = (id: string, l: number, y: number) => ({
      op: 'add_board',
      board: { id, name: id, dims: { l, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, y, 0], rot: [0, 0, 0] } },
    })
    const planks: Model = {
      ...change(makeEmptyModel('mdl_planks', 'Two planks'), [plank('brd_a', 24, 0), plank('brd_b', 18, 10)]),
      doc_version: 1,
    }
    const h = await open(planks, {})
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}')
    await waitFor(() => expect(h.api.saveToLibrary).toHaveBeenCalledTimes(1))
    await openShelf(h, STARTERS.length + 1)

    const pic = within(shelf()).getByRole('img', { name: 'Two planks, front view' })
    expect(pic.querySelectorAll('path').length).toBeGreaterThanOrEqual(2)
    expect(Number(pic.getAttribute('width'))).toBe(Math.round(24 * 2.7))
    for (const p of pic.querySelectorAll('path')) expect(p.getAttribute('d')).not.toMatch(/NaN|Infinity/)
  })
})

describe('a library that can not be read in full', () => {
  it('leaves off a style whose read fails, keeps the rest, and the toast says why', async () => {
    const h = await open()
    const real = h.api.getLibraryItem.getMockImplementation()!
    h.api.getLibraryItem.mockImplementation(async (id) => {
      if (id === 'lib_slab_door') throw new Error('That style is gone.')
      return real(id)
    })
    await openShelf(h, STARTERS.length - 1)

    expect(within(shelf()).getAllByRole('img').map((p) => p.getAttribute('aria-label'))).toEqual(
      STARTERS.filter((n) => n !== 'Slab door').map((n) => `${n}, front view`),
    )
    expect(await screen.findByText('That style is gone.')).toBeTruthy()
    expect(shelf()).toBeTruthy()
  })

  it('shows nothing on the ledge, and the toast says why, when the listing fails', async () => {
    const h = await open()
    const real = h.api.listLibrary.getMockImplementation()!
    h.api.listLibrary.mockImplementation(async (shelfName) => {
      if (shelfName === 'doors') throw new Error('The library is down.')
      return real(shelfName)
    })
    await h.user.click(within(banner()).getByRole('button', { name: 'Doors shelf' }))

    expect(await screen.findByText('The library is down.')).toBeTruthy()
    expect(within(shelf()).queryAllByRole('button', { name: START })).toHaveLength(0)
    expect(within(shelf()).getByRole('button', { name: 'Close' })).toBeTruthy()
  })
})

describe('starting a door from the shelf (digest §2.9)', () => {
  it('creates a new door in this job from the item, opens it, says so, closes the shelf and resets the screen', async () => {
    const h = await open(pocket(), { job: frontHall(pocket()) })
    act(() => screenState().set({ pick: { part: 'brd_three_panel_3' }, hoverPart: 'brd_three_panel_3' }))
    await openShelf(h)

    await h.user.click(within(itemOf('Slab door')).getByRole('button', { name: START }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Slab door' })).toBeTruthy()
    expect(h.api.createModel).toHaveBeenCalledTimes(1)
    expect(h.api.createModel).toHaveBeenCalledWith({ name: 'Slab door', job_id: 'job_front_hall', from_library_id: 'lib_slab_door' })
    const made = await h.api.createModel.mock.results[0].value
    expect(h.router.state.location.pathname).toBe(`/designer/${made.id}`)
    expect(
      await screen.findByText('Started a new door from Slab door in the Front hall job. Your other doors are in the tabs at the top.'),
    ).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Doors shelf' })).toBeNull()
    expect(screenState().shelfOpen).toBe(false)
    expect(screenState().pick).toBeNull()
    expect(screenState().hoverPart).toBeNull()
    expect(store().modelId).toBe(made.id)
    // The other door stays in its tab, and so does the new one.
    const tabs = within(banner()).getByRole('navigation', { name: 'Doors in this job' })
    await waitFor(() => expect(within(tabs).getAllByRole('button').map((b) => b.textContent)).toEqual(['Pocket door', 'Slab door']))
  })

  it('the toast outlives the navigation and goes away after its 2800 ms', async () => {
    const h = await open(pocket(), { job: frontHall(pocket()) })
    await openShelf(h)
    await h.user.click(within(itemOf('Three-panel door')).getByRole('button', { name: START }))

    const toast = await screen.findByText(/^Started a new door from Three-panel door in the Front hall job/)
    expect(toast.closest('.toast')).not.toBeNull()
    await screen.findByRole('heading', { level: 1, name: 'Three-panel door' })
    expect(screen.queryByText(/^Started a new door from Three-panel door/)).not.toBeNull()
    await waitFor(() => expect(screen.queryByText(/^Started a new door from/)).toBeNull(), { timeout: 4000 })
  })

  it('a door started in no job is made in no job, and says so in fewer words', async () => {
    const h = await open(pocket(), {})
    await openShelf(h)
    await h.user.click(within(itemOf('Slab door')).getByRole('button', { name: START }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Slab door' })).toBeTruthy()
    expect(h.api.createModel).toHaveBeenCalledWith({ name: 'Slab door', from_library_id: 'lib_slab_door' })
    expect(await screen.findByText('Started a new door from Slab door.')).toBeTruthy()
  })

  it('starts only one door from two quick clicks', async () => {
    const h = await open(pocket(), { job: frontHall(pocket()) })
    await openShelf(h)
    const button = within(itemOf('Slab door')).getByRole('button', { name: START })

    await h.user.dblClick(button)

    await screen.findByRole('heading', { level: 1, name: 'Slab door' })
    expect(h.api.createModel).toHaveBeenCalledTimes(1)
  })

  it('a request that fails shows what failed in the toast and keeps the shelf open', async () => {
    const h = await open(pocket(), { job: frontHall(pocket()) })
    await openShelf(h)
    h.api.createModel.mockRejectedValueOnce(new Error('That job is closed.')) // the server's 400, in its words

    await h.user.click(within(itemOf('Slab door')).getByRole('button', { name: START }))

    expect(await screen.findByText('That job is closed.')).toBeTruthy()
    expect(screen.queryByText(/POST|\/api\/models|400/)).toBeNull()
    expect(screenState().shelfOpen).toBe(true)
    expect(h.router.state.location.pathname).toBe('/designer/mdl_three_panel_door')
  })
})

describe('an empty piece started from a door on the shelf', () => {
  const FILL = 'Start from this door'
  const blank = () => makeEmptyModel('mdl_blank', 'Untitled')
  const stage = () => screen.getByRole('region', { name: 'The door' })
  const EMPTY_NOTE = 'This piece is empty. Start from the Doors shelf or the Cases shelf.'

  async function openEmptyShelf(h: Awaited<ReturnType<typeof open>>) {
    await h.user.click(within(stage()).getByRole('button', { name: 'Doors shelf' }))
    await waitFor(() => expect(within(shelf()).getAllByRole('button', { name: FILL })).toHaveLength(STARTERS.length))
  }

  it('says the empty piece becomes the door, and offers each door for it', async () => {
    const h = await open(blank(), { job: frontHall(blank()) })
    await openEmptyShelf(h)
    expect(
      within(shelf()).getByText(
        'Drawn to the same scale, so you can see their real sizes side by side. Starting from one makes this empty piece that door.',
      ),
    ).toBeTruthy()
    expect(within(shelf()).queryByRole('button', { name: START })).toBeNull()
  })

  it('makes this piece the door: no new piece, same tab, the door’s name, and says so', async () => {
    const h = await open(blank(), { job: frontHall(blank()) })
    await openEmptyShelf(h)

    await h.user.click(within(itemOf('Slab door')).getByRole('button', { name: FILL }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Slab door' })).toBeTruthy()
    expect(await screen.findByText('Started this piece from Slab door. Undo takes it back to empty.')).toBeTruthy()
    expect(h.api.createModel).not.toHaveBeenCalled()
    expect(h.router.state.location.pathname).toBe('/designer/mdl_blank')
    expect(store().modelId).toBe('mdl_blank')
    expect(screen.queryByRole('dialog', { name: 'Doors shelf' })).toBeNull()
    expect(screen.queryByText(EMPTY_NOTE)).toBeNull()
    await waitFor(() => expect(store().saving).toBe(false))
    // The piece got its size, then the door: two edits, both on this piece.
    expect(h.api.applyModelOps.mock.calls.map((c) => c[0])).toEqual(['mdl_blank', 'mdl_blank'])
    expect(store().model?.piece?.from).toEqual({ library_id: 'lib_slab_door', name: 'Slab door' })
    expect(store().model?.boards.length).toBe(starter('Slab door').boards.length)
    const tabs = within(banner()).getByRole('navigation', { name: 'Doors in this job' })
    expect(within(tabs).getAllByRole('button').map((b) => b.textContent)).toEqual(['Slab door'])
  })

  it('is one undo step back to the empty piece, and redo makes the door again', async () => {
    const h = await open(blank(), { job: frontHall(blank()) })
    await openEmptyShelf(h)
    await h.user.click(within(itemOf('Shaker cabinet door')).getByRole('button', { name: FILL }))
    await screen.findByRole('heading', { level: 1, name: 'Shaker cabinet door' })
    await waitFor(() => expect(store().saving).toBe(false))
    expect(store().undoStack).toHaveLength(1)

    await h.user.click(within(banner()).getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText(EMPTY_NOTE)).toBeTruthy()
    expect(await screen.findByRole('heading', { level: 1, name: 'Untitled' })).toBeTruthy()
    expect(store().model?.boards).toEqual([])

    await h.user.click(within(banner()).getByRole('button', { name: 'Redo' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Shaker cabinet door' })).toBeTruthy()
    expect(screen.queryByText(EMPTY_NOTE)).toBeNull()
  })

  it('keeps a name someone gave the piece', async () => {
    const named = makeEmptyModel('mdl_blank', 'Pantry left door')
    const h = await open(named, { job: frontHall(named) })
    await openEmptyShelf(h)
    await h.user.click(within(itemOf('Slab door')).getByRole('button', { name: FILL }))
    expect(await screen.findByText('Started this piece from Slab door. Undo takes it back to empty.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Pantry left door' })).toBeTruthy()
  })
})

describe('a door being made when the shelf is closed', () => {
  it('is made, but the person is not taken to it or told', async () => {
    const h = await open(pocket(), { job: frontHall(pocket()) })
    await openShelf(h)
    const real = h.api.createModel.getMockImplementation()!
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    h.api.createModel.mockImplementationOnce(async (...args) => {
      await gate
      return real(...args)
    })

    await h.user.click(within(itemOf('Slab door')).getByRole('button', { name: START }))
    await h.user.keyboard('{Escape}')
    expect(screenState().shelfOpen).toBe(false)
    await act(async () => {
      release()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(h.api.createModel).toHaveBeenCalledTimes(1)
    expect(h.router.state.location.pathname).toBe('/designer/mdl_three_panel_door')
    expect(store().modelId).toBe('mdl_three_panel_door')
    expect(screen.queryByText(/^Started a new door from/)).toBeNull()
  })
})

describe('Save as a new style (digest §2.10)', () => {
  it('opens a popover with the name filled in, its label, the fine print and two buttons', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))

    const input = nameInput()
    expect(input.value).toBe('Pocket door, 42 × 80')
    expect(document.activeElement).toBe(input)
    expect(
      within(popover()).getByText(
        'Saves this door as it is now: its numbers, joints and hardware. Doors already made from a style never change when the style does.',
      ),
    ).toBeTruthy()
    expect(within(popover()).getByRole('button', { name: 'Save to the Doors shelf' })).toBeTruthy()
    expect(within(popover()).getByRole('button', { name: 'Cancel' })).toBeTruthy()
  })

  it('fills in the size the door is now, to 1/32″', async () => {
    const h = await open()
    await act(async () => void (await store().dispatch(numberOps(store().model!, 'size.0', 36.5))))
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    expect(nameInput().value).toBe('Pocket door, 36 1/2 × 80')
  })

  it('Enter saves to the Doors shelf under the trimmed name, toasts, and closes', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.clear(nameInput())
    await h.user.type(nameInput(), '  Hall door  {Enter}')

    expect(await screen.findByText('Saved “Hall door” to the Doors shelf.')).toBeTruthy()
    expect(h.api.saveToLibrary).toHaveBeenCalledTimes(1)
    expect(h.api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'doors', name: 'Hall door', model_id: 'mdl_three_panel_door' })
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()
    expect(screenState().saveOpen).toBe(false)
  })

  it('the primary button saves the name as it stands', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.click(within(popover()).getByRole('button', { name: 'Save to the Doors shelf' }))

    expect(await screen.findByText('Saved “Pocket door, 42 × 80” to the Doors shelf.')).toBeTruthy()
    expect(h.api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'doors', name: 'Pocket door, 42 × 80', model_id: 'mdl_three_panel_door' })
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()
  })

  it('an empty name does nothing, and the popover stays', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.clear(nameInput())
    await h.user.keyboard('{Enter}')
    await h.user.click(within(popover()).getByRole('button', { name: 'Save to the Doors shelf' }))
    await h.user.type(nameInput(), '   {Enter}')

    expect(h.api.saveToLibrary).not.toHaveBeenCalled()
    expect(popover()).toBeTruthy()
    expect(screenState().toast).toBeNull()
  })

  it('Escape closes it, with the key reaching the screen from the input; so does Cancel', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    expect(document.activeElement).toBe(nameInput())
    await h.user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()
    expect(screenState().saveOpen).toBe(false)

    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.click(within(popover()).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()
    expect(h.api.saveToLibrary).not.toHaveBeenCalled()
  })

  it('the top bar button toggles it, and a name typed before is gone when it opens again', async () => {
    const h = await open()
    const button = () => within(banner()).getByRole('button', { name: 'Save as a new style' })
    await h.user.click(button())
    await h.user.type(nameInput(), ' extra')
    await h.user.click(button())
    expect(screen.queryByRole('dialog', { name: 'Save as a new style' })).toBeNull()

    await h.user.click(button())
    expect(nameInput().value).toBe('Pocket door, 42 × 80')
  })

  it('is not an undo step, and sends no edit', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}')
    await screen.findByText('Saved “Pocket door, 42 × 80” to the Doors shelf.')

    expect(store().undoStack).toHaveLength(0)
    expect(store().redoStack).toHaveLength(0)
    expect((within(banner()).getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true)
    expect(h.api.applyModelOps).not.toHaveBeenCalled()
    expect(store().model!.rev).toBe(pocket().rev)
  })

  it('a refused save shows the server’s words in the toast, and keeps the name for another try', async () => {
    const h = await open()
    h.api.saveToLibrary.mockRejectedValueOnce(new Error('A style named “Pocket door, 42 × 80” is already on the Doors shelf.'))
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}')

    expect(await screen.findByText('A style named “Pocket door, 42 × 80” is already on the Doors shelf.')).toBeTruthy()
    expect(screen.queryByText(/^Saved “/)).toBeNull()
    expect(nameInput().value).toBe('Pocket door, 42 × 80')

    await h.user.keyboard('{Enter}') // and the next try goes through
    expect(await screen.findByText('Saved “Pocket door, 42 × 80” to the Doors shelf.')).toBeTruthy()
    expect(h.api.saveToLibrary).toHaveBeenCalledTimes(2)
  })

  it('saves once from two quick presses', async () => {
    const h = await open()
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}{Enter}')

    await screen.findByText('Saved “Pocket door, 42 × 80” to the Doors shelf.')
    expect(h.api.saveToLibrary).toHaveBeenCalledTimes(1)
  })

  it('waits for the edits still on their way, so it saves the door as it is now', async () => {
    const h = await open()
    const release = holdNextPost(h.api)
    act(() => void store().dispatch(numberOps(store().model!, 'size.0', 36)))
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    expect(nameInput().value).toBe('Pocket door, 36 × 80')
    await h.user.keyboard('{Enter}')
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))
    expect(h.api.saveToLibrary).not.toHaveBeenCalled()

    await release()

    await waitFor(() => expect(h.api.saveToLibrary).toHaveBeenCalledTimes(1))
    const saved = await h.api.saveToLibrary.mock.results[0].value
    expect((saved.doc as Model).piece!.size[0]).toBe(36)
    expect(await screen.findByText('Saved “Pocket door, 36 × 80” to the Doors shelf.')).toBeTruthy()
  })

  it('a tab clicked with the popover open gives it the new door’s name, and saves that door', async () => {
    const h = await open(pocket(), { job: frontHall(pocket(), closet()) })
    h.api.docs.set('mdl_shaker_cabinet_door', closet())
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    expect(nameInput().value).toBe('Pocket door, 42 × 80')

    const tabs = within(banner()).getByRole('navigation', { name: 'Doors in this job' })
    await h.user.click(within(tabs).getByRole('button', { name: 'Closet door' }))
    await screen.findByRole('heading', { level: 1, name: 'Closet door' })

    await waitFor(() => expect(nameInput().value).toBe('Closet door, 15 × 30'))
    expect(screenState().saveOpen).toBe(true) // a piece change keeps the popover open
    await h.user.keyboard('{Enter}')
    expect(await screen.findByText('Saved “Closet door, 15 × 30” to the Doors shelf.')).toBeTruthy()
    expect(h.api.saveToLibrary).toHaveBeenCalledTimes(1)
    expect(h.api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'doors', name: 'Closet door, 15 × 30', model_id: 'mdl_shaker_cabinet_door' })
  })

  it('does not save if the popover was closed while the edits were being posted', async () => {
    const h = await open()
    const release = holdNextPost(h.api)
    act(() => void store().dispatch(numberOps(store().model!, 'size.0', 36)))
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}')
    await h.user.keyboard('{Escape}')
    expect(screenState().saveOpen).toBe(false)

    await release()
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))

    expect(h.api.saveToLibrary).not.toHaveBeenCalled()
    expect(screen.queryByText(/^Saved “/)).toBeNull()
  })

  it('does not save the door that opened in the meantime under the name of the one that was open', async () => {
    const h = await open(pocket(), { job: frontHall(pocket(), closet()) })
    h.api.docs.set('mdl_shaker_cabinet_door', closet())
    const release = holdNextPost(h.api)
    act(() => void store().dispatch(numberOps(store().model!, 'size.0', 36)))
    await h.user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    await h.user.keyboard('{Enter}')
    const tabs = within(banner()).getByRole('navigation', { name: 'Doors in this job' })
    await h.user.click(within(tabs).getByRole('button', { name: 'Closet door' }))
    await screen.findByRole('heading', { level: 1, name: 'Closet door' })

    await release()
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))

    expect(h.api.saveToLibrary).not.toHaveBeenCalled()
    expect(screen.queryByText(/^Saved “/)).toBeNull()
  })
})
