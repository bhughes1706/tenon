import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { applyOps, makeEmptyModel, removeSplit, seqIds, SHOP_DEFAULTS, validateOps } from '@tenon/core'
import type { Model, OpResult } from '@tenon/core'
import { AppContextProvider } from '../../lib/AppContext.js'
import { useModelStore } from '../../lib/modelStore.js'
import type { ModelMeta } from '../../lib/jobsApi.js'
import { midRailsOps, numberOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { useCommit } from '../ui/useCommit.js'
import { starter } from './fixtures.js'
import { renderScreen, type HarnessJob } from './harness.js'

// The pocket door: the three-panel door from the Doors shelf, renamed, in the Front hall job with
// a second door, the closet door.
const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
const MID = 'sec_three_panel_1' // the door's root section: its split is the middle rails
const closet = (): Model => ({ ...starter('Shaker cabinet door', { name: 'Closet door' }) })
const meta = (m: Model): ModelMeta => ({
  id: m.id, job_id: 'job_front_hall', name: m.name, rev: m.rev, thumbnail: null, created_at: '', updated_at: '',
})
const frontHall = (...models: Model[]): HarnessJob => ({ id: 'job_front_hall', title: 'Front hall', models: models.map(meta) })

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const banner = () => screen.getByRole('banner')
const stage = () => screen.getByRole('region', { name: 'The door' })
const tabs = () => within(banner()).getByRole('navigation', { name: 'Doors in this job' })

// The screen with the piece loaded (the designer chunk and the piece arrive asynchronously).
async function openPocket(opts: Parameters<typeof renderScreen>[1] = { job: frontHall(pocket(), closet()) }) {
  const harness = renderScreen(pocket(), opts)
  await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  return harness
}

// useCommit from a tiny component in the app's providers, beside the screen.
function commitHook(): () => ReturnType<typeof useCommit> {
  let commit: ReturnType<typeof useCommit> | null = null
  function Probe() {
    commit = useCommit()
    return null
  }
  const router = createMemoryRouter([{ element: <AppContextProvider />, children: [{ path: '*', element: <Probe /> }] }])
  render(<RouterProvider router={router} />)
  return () => commit!
}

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

describe('the top bar', () => {
  it('shows the brand, the job, and the job’s doors as tabs with the open one current', async () => {
    await openPocket()

    const top = banner()
    expect(within(top).getByText('Tenon')).toBeTruthy()
    expect(await within(top).findByText('Front hall')).toBeTruthy()
    const nav = within(top).getByRole('navigation', { name: 'Doors in this job' })
    const [open, other] = within(nav).getAllByRole('button')
    expect(open.textContent).toBe('Pocket door')
    expect(open.getAttribute('aria-current')).toBe('true')
    expect(other.textContent).toBe('Closet door')
    expect(other.getAttribute('aria-current')).toBeNull()
  })

  it('the job’s name leads out to the job’s page', async () => {
    const { user, router } = await openPocket()

    await user.click(await within(banner()).findByRole('link', { name: 'Front hall' }))

    expect(router.state.location.pathname).toBe('/jobs/job_front_hall')
    expect(await screen.findByRole('heading', { level: 1, name: 'Front hall' })).toBeTruthy()
    expect(document.querySelector('.dz')).toBeNull()
  })

  it('"Tenon" leads out to the jobs board; with no job it is the only way out', async () => {
    const { user, router } = await openPocket({})
    expect(within(banner()).getAllByRole('link').map((a) => a.textContent)).toEqual(['Tenon'])

    await user.click(within(banner()).getByRole('link', { name: 'Tenon' }))

    expect(router.state.location.pathname).toBe('/jobs')
    await waitFor(() => expect(document.querySelector('.dz')).toBeNull())
  })

  it('lays out the regions the later parts fill', async () => {
    await openPocket()
    expect(screen.getByRole('complementary', { name: 'Your numbers' })).toBeTruthy()
    expect(stage()).toBeTruthy()
    expect(screen.getByRole('complementary', { name: 'The picked part and the cut list' })).toBeTruthy()
    expect(screen.getByRole('contentinfo', { name: 'Hardware to place' })).toBeTruthy()
  })

  it('a tab opens that door, at /designer/:id, and clears what pointed into the last one', async () => {
    const { user, api, router } = await openPocket()
    api.docs.set('mdl_shaker_cabinet_door', closet())
    act(() => screenState().set({ pick: { part: 'brd_three_panel_3' }, hoverPart: 'brd_three_panel_3', view: { yaw: 0, pitch: 0 } }))

    await user.click(within(tabs()).getByRole('button', { name: 'Closet door' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Closet door' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/designer/mdl_shaker_cabinet_door')
    expect(within(tabs()).getByRole('button', { name: 'Closet door' }).getAttribute('aria-current')).toBe('true')
    expect(screenState().pick).toBeNull()
    expect(screenState().hoverPart).toBeNull()
    expect(screenState().view).toEqual({ yaw: 0, pitch: 0 }) // the view stays
  })

  it('says where the piece is saved: in its job, Saving… while a post is out, or just Saved', async () => {
    const { api } = await openPocket()
    expect(await within(banner()).findByText('Saved in the Front hall job')).toBeTruthy()

    const release = holdNextPost(api)
    act(() => void store().dispatch(numberOps(store().model!, 'size.0', 36)))
    expect(within(banner()).getByText('Saving…')).toBeTruthy()
    await release()
    expect(await within(banner()).findByText('Saved in the Front hall job')).toBeTruthy()
  })

  it('says Saved for a piece in no job, and Not saved after a network failure', async () => {
    const { api } = await openPocket({})
    expect(within(banner()).getByText('Saved')).toBeTruthy()
    expect(within(banner()).queryByRole('navigation')).toBeNull()

    api.applyModelOps.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await act(async () => void (await store().dispatch(numberOps(store().model!, 'size.0', 36))))
    expect(await within(banner()).findByText('Not saved: Failed to fetch')).toBeTruthy()
  })

  it('Undo and Redo are disabled with nothing to undo or redo, and step through the history', async () => {
    const { user } = await openPocket()
    const undo = () => within(banner()).getByRole('button', { name: 'Undo' }) as HTMLButtonElement
    const redo = () => within(banner()).getByRole('button', { name: 'Redo' }) as HTMLButtonElement
    expect(undo().disabled).toBe(true)
    expect(redo().disabled).toBe(true)

    await act(async () => void (await store().dispatch(numberOps(store().model!, 'size.0', 36))))
    expect(undo().disabled).toBe(false)
    await user.click(undo())
    await waitFor(() => expect(store().model!.piece!.size[0]).toBe(42))
    expect(undo().disabled).toBe(true)
    expect(redo().disabled).toBe(false)
  })

  it('"Doors shelf" and "Save as a new style" open their popovers in the screen state', async () => {
    const { user } = await openPocket()
    act(() => screenState().set({ why: { x: 0, y: 0, stack: [] } }))
    await user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    expect(screenState().saveOpen).toBe(true)

    await user.click(within(banner()).getByRole('button', { name: 'Doors shelf' }))
    expect(screenState().shelfOpen).toBe(true)
    expect(screenState().saveOpen).toBe(false)
    expect(screenState().why).toBeNull()
  })

  it('the piece menu opens the classic designer at /designer/:id/classic', async () => {
    const { user, router } = await openPocket()
    const menu = within(banner()).getByRole('button', { name: 'Pocket door', expanded: false })

    await user.click(menu)
    await user.click(await screen.findByRole('menuitem', { name: 'Open in the classic designer' }))

    expect(router.state.location.pathname).toBe('/designer/mdl_three_panel_door/classic')
    expect(await screen.findByText('Search commands…')).toBeTruthy() // the classic designer's top bar
    expect(screen.queryByRole('region', { name: 'The door' })).toBeNull()
  })
})

describe('the command palette', () => {
  const palette = () => screen.queryByRole('dialog', { name: 'Command palette' })

  it('⌘K opens it with the global commands; a second ⌘K, or Escape, closes it', async () => {
    const { user } = await openPocket()

    await user.keyboard('{Meta>}k{/Meta}')
    const open = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(open).getByPlaceholderText('Search commands…')).toBeTruthy()
    expect(within(open).getByText('Models')).toBeTruthy()
    expect(within(open).getByText('New Job')).toBeTruthy()
    await user.keyboard('{Meta>}k{/Meta}')
    await waitFor(() => expect(palette()).toBeNull())

    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeTruthy()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(palette()).toBeNull())
  })

  it('Escape closes the palette first, and leaves what the screen has open for the next Escape', async () => {
    const { user } = await openPocket()
    act(() => screenState().set({ why: { x: 1, y: 2, stack: [] } }))
    await user.keyboard('{Meta>}k{/Meta}')
    await screen.findByRole('dialog', { name: 'Command palette' })

    await user.keyboard('{Escape}')
    await waitFor(() => expect(palette()).toBeNull())
    expect(screenState().why).not.toBeNull()

    await user.keyboard('{Escape}')
    expect(screenState().why).toBeNull()
  })

  it('a command in it runs: Jobs opens the jobs board', async () => {
    const { user, router } = await openPocket()
    await user.keyboard('{Meta>}k{/Meta}')
    await screen.findByRole('dialog', { name: 'Command palette' })

    await user.keyboard('jobs{Enter}')

    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs'))
    expect(palette()).toBeNull()
  })

  it('⌘K on the designer leaves no palette to open on the jobs board', async () => {
    const { user, router } = await openPocket()
    await user.keyboard('{Meta>}k{/Meta}')

    await act(() => router.navigate('/jobs'))

    expect(await screen.findByRole('button', { name: 'Jobs' })).toBeTruthy() // the app's top bar
    expect(palette()).toBeNull()
  })
})

describe('⌘Z and ⇧⌘Z', () => {
  const width = () => store().model!.piece!.size[0]
  const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
  const press = (target: Element, shift = false) => fireEvent.keyDown(target, { key: 'z', metaKey: true, shiftKey: shift })

  it('undo and redo as the top bar’s Undo and Redo do, clearing what they clear', async () => {
    const { user } = await openPocket()
    const commit = commitHook()
    await act(async () => void (await commit()(numberOps(store().model!, 'size.0', 36))))
    expect(width()).toBe(36)
    const busy = {
      pick: { part: 'brd_three_panel_3' },
      why: { x: 1, y: 2, stack: [] },
      localRefusal: { msg: 'Width reads inches.', key: 'size.0' },
      refusalKey: 'size.0',
    }

    act(() => screenState().set(busy))
    await user.keyboard('{Meta>}z{/Meta}')
    await waitFor(() => expect(store().commit.kind).toBe('undo'))
    expect(width()).toBe(42)
    const s = screenState()
    expect([s.pick, s.why, s.localRefusal, s.refusalKey, s.editing, s.changed, s.flash]).toEqual([
      null, null, null, null, null, null, null,
    ])

    act(() => screenState().set(busy))
    await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
    await waitFor(() => expect(store().commit.kind).toBe('redo'))
    expect(width()).toBe(36)
    expect(screenState().pick).toBeNull()

    await user.keyboard('{Control>}z{/Control}')
    await waitFor(() => expect(width()).toBe(42))
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await waitFor(() => expect(width()).toBe(36))
  })

  it('takes the key from the browser only when there is something to undo or redo', async () => {
    await openPocket()
    expect(press(document.body)).toBe(true) // not prevented
    expect(press(document.body, true)).toBe(true)

    await act(async () => void (await store().dispatch(numberOps(store().model!, 'size.0', 36))))
    let prevented = false
    await act(async () => void (prevented = !press(document.body)))
    expect(prevented).toBe(true)
    await waitFor(() => expect(width()).toBe(42))
  })

  it('⌘Z while typing in a number leaves the piece alone: the browser undoes the typing', async () => {
    const { user, api } = await openPocket()
    await act(async () => void (await store().dispatch(numberOps(store().model!, 'size.0', 36))))
    await user.click(within(column()).getByRole('button', { name: 'Width, 36″. Click to change.' }))
    const input = within(column()).getByRole('textbox')
    expect(document.activeElement).toBe(input)

    expect(press(input)).toBe(true) // not prevented
    await user.keyboard('{Meta>}z{/Meta}')

    expect(width()).toBe(36)
    expect(store().undoStack).toHaveLength(1)
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
  })
})

describe('routes', () => {
  it('?render= still renders the chrome-less RenderShell, its canvas first', async () => {
    window.__tenonRenderReady = undefined
    renderScreen(pocket(), { path: '/designer/mdl_three_panel_door?render=iso' })

    await waitFor(() => expect(window.__tenonRenderReady).toBe(false))
    await waitFor(() => expect(store().model?.id).toBe('mdl_three_panel_door'))
    expect(document.querySelector('canvas')).not.toBeNull()
    expect(screen.queryByRole('banner')).toBeNull()
    expect(screen.queryByText('Search commands…')).toBeNull()
  })

  it('/designer/:id/classic renders the classic designer', async () => {
    renderScreen(pocket(), { path: '/designer/mdl_three_panel_door/classic' })
    expect(await screen.findByText('Search commands…')).toBeTruthy()
    expect(screen.queryByRole('banner')).toBeNull()
  })
})

describe('a piece that will not load', () => {
  it('a deleted piece says so, with no door drawn and no save line', async () => {
    renderScreen(pocket(), { path: '/designer/mdl_gone' })

    expect(await within(await screen.findByRole('region', { name: 'The door' }, { timeout: 5000 })).findByText(
      'This piece was deleted.',
    )).toBeTruthy()
    expect(stage().querySelector('svg.draw')).toBeNull()
    expect(within(banner()).queryByText(/Saved|Not saved/)).toBeNull()
  })

  it('a tab to a door deleted meanwhile leaves nothing of the last door on screen, and an edit goes nowhere', async () => {
    const { user, api } = await openPocket() // the closet door is in the job, but not on the server
    const before = store().model!

    await user.click(within(tabs()).getByRole('button', { name: 'Closet door' }))

    expect(await within(stage()).findByText('This piece was deleted.')).toBeTruthy()
    expect(stage().querySelector('svg.draw')).toBeNull()
    expect(store().model).toBeNull()
    // The open tab is named for the closet door, not for the pocket door before it.
    const open = within(tabs()).getByRole('button', { name: 'Closet door' })
    expect(open.getAttribute('aria-current')).toBe('true')
    expect(within(banner()).queryByText(/Saved|Not saved/)).toBeNull()

    let ok: boolean | undefined
    await act(async () => void (ok = await store().dispatch(numberOps(before, 'size.0', 36))))
    expect(ok).toBe(false)
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })
})

describe('an empty piece', () => {
  it('the stage says so and offers the Doors shelf and the Cases shelf', async () => {
    const { user } = renderScreen(makeEmptyModel('mdl_new', 'Untitled'))
    expect(await within(await screen.findByRole('region', { name: 'The door' })).findByText(
      'This piece is empty. Start from the Doors shelf or the Cases shelf.',
    )).toBeTruthy()

    await user.click(within(stage()).getByRole('button', { name: 'Doors shelf' }))
    expect(screenState().shelfOpen).toBe(true)
    expect(screenState().shelf).toBe('doors')
    act(() => screenState().set({ shelfOpen: false }))
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    expect(screenState()).toMatchObject({ shelfOpen: true, shelf: 'cases' })
  })
})

describe('useCommit', () => {
  it('an accepted edit closes the input, why and note editor, clears refusals, and marks what changed', async () => {
    const { api } = await openPocket()
    const commit = commitHook()
    act(() =>
      screenState().set({
        pick: { part: 'brd_three_panel_3' },
        why: { x: 1, y: 2, stack: [] },
        editing: { key: 'size.0', src: 'col' },
        noteEdit: true,
        localRefusal: { msg: 'Width reads inches.', key: 'size.0' },
        refusalKey: 'stile_w',
      }),
    )

    let ok: boolean | undefined
    await act(async () => {
      ok = await commit()(numberOps(store().model!, 'size.0', 36), { key: 'size.0' })
    })

    expect(ok).toBe(true)
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    const s = screenState()
    expect(s.why).toBeNull()
    expect(s.editing).toBeNull()
    expect(s.noteEdit).toBe(false)
    expect(s.localRefusal).toBeNull()
    expect(s.refusalKey).toBeNull()
    expect(s.pick).toEqual({ part: 'brd_three_panel_3' }) // still there
    expect(s.changed!.items).toEqual([
      'Top rail: 32″ long (was 38″)',
      'Bottom rail: 32″ long (was 38″)',
      'Lock rail / Intermediate rail: 32″ long (was 38″)',
      'Panel: 26 7/8″ long (was 32 7/8″)',
    ])
    expect(s.flash!.keys.sort()).toEqual(['panels', 'railBottom', 'railTop', `split:${MID}`])
    expect(s.flash!.n).toBe(s.changed!.n)
  })

  it('drops the pick and the close-up when the edit takes away what they point at, and toasts on request', async () => {
    await openPocket()
    const commit = commitHook()
    act(() => screenState().set({ pick: { part: 'brd_three_panel_7' }, joint: { key: MID, yaw: -32, pitch: 22 } }))

    const model = store().model!
    await act(async () => {
      await commit()(removeSplit(model, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t')), { key: 'mid_rails', toast: 'Removed the middle rail.' })
    })

    expect(screenState().pick).toBeNull()
    expect(screenState().joint).toBeNull()
    expect(screen.getByText('Removed the middle rail.')).toBeTruthy()
  })

  it('a commit that changes no cut row keeps the last strip', async () => {
    await openPocket()
    const commit = commitHook()
    await act(async () => void (await commit()(numberOps(store().model!, 'size.0', 36))))
    const strip = screenState().changed

    await act(async () => void (await commit()([{ op: 'set_model_meta', patch: { name: 'Hall door' } }])))
    expect(screenState().changed).toBe(strip)
  })

  it('a refused edit keys the refusal to its row, closes the input, and leaves the door as it was', async () => {
    const { api } = await openPocket()
    const commit = commitHook()
    const before = store().model
    act(() => screenState().set({ editing: { key: 'stile_w', src: 'col' } }))

    let ok: boolean | undefined
    await act(async () => {
      ok = await commit()(numberOps(before!, 'stile_w', 22), { key: 'stile_w' })
    })

    expect(ok).toBe(false)
    expect(store().refusal!.ruleErrors[0].code).toBe('RULE_SPAN_TOO_SHORT')
    expect(screenState().refusalKey).toBe('stile_w')
    expect(screenState().editing).toBeNull()
    expect(screenState().changed).toBeNull()
    expect(store().model).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('a refusal from the server keys the row too, with no toast: the refusal explains it', async () => {
    const { api } = await openPocket()
    const commit = commitHook()
    const refusal: OpResult = {
      ok: false, rev: 1, applied: [], warnings: [], errors: ['RULE_SPAN_TOO_SHORT: the server says no'],
      rule_errors: [{ code: 'RULE_SPAN_TOO_SHORT', msg: 'the server says no' }],
    }
    api.applyModelOps.mockResolvedValueOnce(refusal)

    let ok: boolean | undefined
    await act(async () => {
      ok = await commit()(numberOps(store().model!, 'size.0', 36), { key: 'size.0' })
    })

    expect(ok).toBe(false)
    expect(store().refusal!.errors).toEqual(refusal.errors)
    expect(store().model!.piece!.size[0]).toBe(42) // the server's model
    expect(screenState().refusalKey).toBe('size.0')
    expect(screenState().toast).toBeNull()
  })
})

describe('when the piece changes under the screen', () => {
  it('another writer takes away the picked part: pick, close-up and why go, and a toast says why', async () => {
    const { api } = await openPocket()
    act(() =>
      screenState().set({
        pick: { part: 'brd_three_panel_7' },
        joint: { key: MID, yaw: -32, pitch: 22 },
        why: { x: 1, y: 2, stack: [] },
      }),
    )
    const model = api.docs.get('mdl_three_panel_door')!

    await api.serverEdit(removeSplit(model, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t')))

    expect(store().commit.kind).toBe('remote')
    expect(screenState().pick).toBeNull()
    expect(screenState().joint).toBeNull()
    expect(screenState().why).toBeNull()
    expect(screen.getByText('Claude or another window changed this piece.')).toBeTruthy()
    expect(screen.queryByText('Model updated externally — undo history cleared')).toBeNull()
  })

  it('another writer’s edit keeps a pick that is still there', async () => {
    const { api } = await openPocket()
    act(() => screenState().set({ pick: { part: 'brd_three_panel_3' }, joint: { key: 'top', yaw: -32, pitch: 22 } }))
    const model = api.docs.get('mdl_three_panel_door')!

    await api.serverEdit(midRailsOps(model, 1, SHOP_DEFAULTS, seqIds('t')))

    expect(screenState().pick).toEqual({ part: 'brd_three_panel_3' })
    expect(screenState().joint).toEqual({ key: 'top', yaw: -32, pitch: 22 })
    expect(screen.getByText('Claude or another window changed this piece.')).toBeTruthy()
  })

  it('another writer got in before a post of ours (409): the screen says so in its own words', async () => {
    const { api } = await openPocket()
    const release = holdNextPost(api)
    let sent!: Promise<boolean>
    act(() => void (sent = store().dispatch(numberOps(store().model!, 'size.0', 36))))
    const model = api.docs.get('mdl_three_panel_door')!
    await api.serverEdit(midRailsOps(model, 1, SHOP_DEFAULTS, seqIds('t'))) // its echo waits: ours is out

    await release()
    let ok: boolean | undefined
    await act(async () => void (ok = await sent))

    expect(ok).toBe(false)
    expect(store().commit.kind).toBe('remote')
    expect(store().model!.rev).toBe(2) // the other writer's rev, the one our optimistic edit had too
    expect(await screen.findByText('Claude or another window changed this piece.')).toBeTruthy()
    expect(screen.queryByText('Model updated externally — undo history cleared')).toBeNull()
  })

  it('a late echo of the first of two posts of ours, after both landed, changes nothing and says nothing', async () => {
    const { api } = await openPocket()
    await act(async () => {
      await Promise.all([
        store().dispatch(numberOps(store().model!, 'size.0', 36)),
        store().dispatch(numberOps(store().model!, 'size.1', 84)),
      ])
    })
    expect(store().saving).toBe(false)
    expect(store().model!.rev).toBe(3)
    const reads = api.fetchModelRow.mock.calls.length

    await act(async () => {
      api.emit('model_changed', { id: 'mdl_three_panel_door', rev: 2 })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(api.fetchModelRow.mock.calls.length).toBe(reads)
    expect(store().undoStack).toHaveLength(2)
    expect(screen.queryByText('Claude or another window changed this piece.')).toBeNull()
  })

  it('a reconnect keeps the store’s words when the piece is as it was, and says another writer’s when not', async () => {
    const { api } = await openPocket()
    const reconnect = async () => {
      act(() => api.emit('error', {}))
      await act(async () => {
        api.emit('open', {})
        await new Promise((resolve) => setTimeout(resolve, 0)) // the refetch lands
      })
    }

    await reconnect()
    expect(store().commit.kind).toBe('remote')
    expect(screen.getByText('Reconnected — model refreshed')).toBeTruthy()
    expect(screen.queryByText('Claude or another window changed this piece.')).toBeNull()

    // Changed on the server while the stream was down: no event came for it.
    const doc = api.docs.get('mdl_three_panel_door')!
    const v = validateOps(midRailsOps(doc, 1, SHOP_DEFAULTS, seqIds('t')), doc)
    if (!v.ok) throw new Error(v.errors.join('; '))
    api.docs.set(doc.id, applyOps(doc, v.ops).model)
    await reconnect()
    expect(store().model!.rev).toBe(2)
    expect(screen.getByText('Claude or another window changed this piece.')).toBeTruthy()
    expect(screen.queryByText('Reconnected — model refreshed')).toBeNull()
  })

  it('undo and redo clear the pick, why, refusals, input and strip, with no flash', async () => {
    const { user } = await openPocket()
    const commit = commitHook()
    await act(async () => void (await commit()(numberOps(store().model!, 'size.0', 36))))
    expect(screenState().changed).not.toBeNull()
    const busy = {
      pick: { part: 'brd_three_panel_3' },
      why: { x: 1, y: 2, stack: [] },
      localRefusal: { msg: 'Width reads inches.', key: 'size.0' },
      refusalKey: 'size.0',
      editing: { key: 'size.1', src: 'col' as const },
    }

    for (const button of ['Undo', 'Redo']) {
      act(() => screenState().set(busy))
      await user.click(within(banner()).getByRole('button', { name: button }))
      await waitFor(() => expect(store().commit.kind).toBe(button.toLowerCase()))
      const s = screenState()
      expect([s.pick, s.why, s.localRefusal, s.refusalKey, s.editing, s.changed, s.flash]).toEqual([
        null, null, null, null, null, null, null,
      ])
    }
  })
})

describe('the toast', () => {
  it('shows for 2800 ms, and only the newest toast’s timer clears it', async () => {
    await openPocket()
    vi.useFakeTimers()

    act(() => screenState().showToast('First.'))
    expect(screen.getByRole('status').textContent).toBe('First.')
    act(() => void vi.advanceTimersByTime(2000))
    act(() => screenState().showToast('Second.'))
    act(() => void vi.advanceTimersByTime(1000)) // the first toast's time is up
    expect(screen.getByText('Second.')).toBeTruthy()
    act(() => void vi.advanceTimersByTime(1799))
    expect(screen.getByText('Second.')).toBeTruthy()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.queryByText('Second.')).toBeNull()
  })
})
