import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { makeEmptyModel, STARTER_HARDWARE } from '@tenon/core'
import type { HardwareType } from '@tenon/core'
import { HARNESS_SHOP_SPECIES, renderScreen } from '../../designer/__tests__/harness.js'
import { starter } from '../../designer/__tests__/fixtures.js'
import type { LibraryItem } from '../../lib/libraryApi.js'

// The Hardware page (build 2a, Task 21): the Hardware shelf's entries, grouped by what each is, each
// opening to change its figures, one field and one PUT at a time; and a copy of one, named. It runs in
// the app's own routes on the harness's fake server, which edits and copies an entry as the server's
// PUT /api/library/:id/hardware and POST /api/library/:id/copy do.

const PHONE = '(max-width: 767px)'
const SIDE = 'Side-mount slide, full extension'
const SIDE_ID = 'lib_hw_slide_side_full' // the harness's id for the starter, by its key
const HINGE = 'Concealed hinge, face frame, 1/2″ overlay'
const HINGE_ID = 'lib_hw_hinge_ff_half'
const NOTE = "Common practice: check against your own, and the maker's sheet. A change reaches new drawers and doors only."

const starterType = (key: string): HardwareType => structuredClone(STARTER_HARDWARE.find((h) => h.key === key)!)

async function open() {
  const harness = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/hardware' })
  await screen.findByRole('heading', { level: 1, name: 'Hardware' })
  await screen.findByRole('region', { name: SIDE }) // the shelf has arrived
  return harness
}

const entry = (name: string) => screen.getByRole('region', { name })
const box = (within_: HTMLElement, label: string) => within(within_).getByRole('textbox', { name: label }) as HTMLInputElement
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)

// Opens an entry to change it.
async function openEntry(user: Awaited<ReturnType<typeof open>>['user'], name: string): Promise<HTMLElement> {
  const it = entry(name)
  await user.click(within(it).getByRole('button', { name, expanded: false }))
  return it
}

// Types `text` where the figure was, then Enter.
async function type(user: Awaited<ReturnType<typeof open>>['user'], at: HTMLElement, label: string, text: string) {
  await user.clear(box(at, label))
  await user.type(box(at, label), `${text}{Enter}`)
}

// matchMedia as the window answers it: the phone's width matches.
function phone() {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === PHONE,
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

afterEach(() => vi.restoreAllMocks())

describe('the Hardware page', () => {
  it('lists the shelf by what each entry is, with its cost and supplier, and the note', async () => {
    await open()

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Hinges', 'Slides', 'Pulls and knobs', 'Other'])
    const names = (group: string) =>
      within(screen.getByRole('list', { name: group }))
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'))
    expect(names('Hinges')).toEqual(['Butt hinge, 3″', HINGE, 'Concealed hinge, inset'])
    expect(names('Slides')).toEqual([SIDE, 'Undermount slide, full extension'])
    expect(names('Pulls and knobs')).toEqual(['Flush cup pull, 2″ round', 'Edge pull', 'Knob, 1¼″', 'Bar pull, 5″'])
    expect(names('Other')).toEqual(['Pocket door hanger'])

    expect(within(entry(SIDE)).getByText('$18.00')).toBeTruthy()
    expect(within(entry(SIDE)).getByText('No supplier')).toBeTruthy()
    expect(within(entry('Knob, 1¼″')).getByText('No cost')).toBeTruthy()
    expect(document.body.textContent).toContain(NOTE)
    // Shut until opened: no figures to change yet.
    expect(screen.queryAllByRole('textbox')).toEqual([])
    noNaN()
  })

  it("the Hardware page edits the side-mount slide's side clearance", async () => {
    const { user, api } = await open()
    const before = api.items.get(SIDE_ID)!.doc as HardwareType

    const side = await openEntry(user, SIDE)
    expect(Object.fromEntries(within(side).getAllByRole('textbox').map((t) => [t.getAttribute('aria-label'), (t as HTMLInputElement).value]))).toEqual({
      Cost: '$18.00',
      Supplier: '',
      'Side clearance': '1/2″',
      'Top clearance': '1/2″',
      'Bottom clearance': '1/2″',
      'Back clearance': '1″',
      Lengths: '10, 12, 14, 16, 18, 20, 22, 24',
      'Bottom recess': '',
    })

    await type(user, side, 'Side clearance', '5/8')

    // Only the field that changed is sent: the slide's one figure, never the entry or its key.
    expect(api.updateHardwareEntry).toHaveBeenCalledTimes(1)
    expect(api.updateHardwareEntry).toHaveBeenCalledWith(SIDE_ID, { slide: { side_clear: 0.625 } })
    await waitFor(() => expect(box(side, 'Side clearance').value).toBe('5/8″'))
    // The other figures stand as they were, the recess left out (null) included.
    const after = api.items.get(SIDE_ID)!.doc as HardwareType
    expect(after).toEqual({ ...before, slide: { ...before.slide!, side_clear: 0.625 } })
    expect(after.key).toBe('slide_side_full')
    expect(box(side, 'Top clearance').value).toBe('1/2″')
    expect(box(side, 'Bottom recess').value).toBe('')
    expect(screen.queryByRole('alert')).toBeNull()
    noNaN()
  })

  it('each field saves on its own: lengths as a list, a recess, a cost and a supplier', async () => {
    const { user, api } = await open()
    const side = await openEntry(user, SIDE)

    await type(user, side, 'Lengths', '12, 15, 18 1/2, 21')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(SIDE_ID, { slide: { lengths: [12, 15, 18.5, 21] } }))
    await waitFor(() => expect(box(side, 'Lengths').value).toBe('12, 15, 18 1/2, 21'))

    await type(user, side, 'Bottom recess', '1/2')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(SIDE_ID, { slide: { bottom_recess: 0.5 } }))
    await waitFor(() => expect(box(side, 'Bottom recess').value).toBe('1/2″'))
    await type(user, side, 'Bottom recess', '')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(SIDE_ID, { slide: { bottom_recess: null } }))

    await type(user, side, 'Cost', '21.5')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(SIDE_ID, { unit_cost: 21.5 }))
    await waitFor(() => expect(box(side, 'Cost').value).toBe('$21.50'))
    expect(within(side).getByText('$21.50')).toBeTruthy()

    await type(user, side, 'Supplier', 'Rockler')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(SIDE_ID, { supplier: 'Rockler' }))
    await waitFor(() => expect(within(side).getByText('Rockler')).toBeTruthy())

    expect(api.updateHardwareEntry).toHaveBeenCalledTimes(5)
    expect(api.items.get(SIDE_ID)!.doc).toMatchObject({ unit_cost: 21.5, supplier: 'Rockler', slide: { ...starterType('slide_side_full').slide, lengths: [12, 15, 18.5, 21], bottom_recess: null } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('lengths that do not read, or go backwards, are refused in words, and nothing is sent', async () => {
    const { user, api } = await open()
    const side = await openEntry(user, SIDE)

    for (const text of ['10, twelve, 14', '10, , 14', '14, 12', '0, 12']) {
      await type(user, side, 'Lengths', text)
      expect(within(side).getByRole('alert').textContent).toMatch(/^Not saved: /)
      expect(box(side, 'Lengths').value).toBe('10, 12, 14, 16, 18, 20, 22, 24') // the old list stays
    }
    await type(user, side, 'Side clearance', '-1/8')
    expect(within(side).getAllByRole('alert').map((a) => a.textContent).join(' ')).toContain("Side clearance can't be less than 0″.")
    expect(api.updateHardwareEntry).not.toHaveBeenCalled()
    noNaN()
  })

  it("a hinge's figures: its overlays, gap, the hinges per door as three rows, each row saving the whole count", async () => {
    const { user, api } = await open()
    const hinge = await openEntry(user, HINGE)
    expect(within(hinge).getByText('Hinges per door')).toBeTruthy()
    expect(Object.fromEntries(within(hinge).getAllByRole('textbox').map((t) => [t.getAttribute('aria-label'), (t as HTMLInputElement).value]))).toEqual({
      Cost: '$6.00',
      Supplier: '',
      Overlays: '1/2″',
      Gap: '1/8″',
      'Hinges, row 1': '2',
      'Up to, row 1': '40″',
      'Hinges, row 2': '3',
      'Up to, row 2': '60″',
      'Hinges, row 3': '4',
      'From the ends': '3″',
      'Cup from the edge': '7/8″',
    })
    expect(within(hinge).getByText('above')).toBeTruthy()

    await type(user, hinge, 'Up to, row 2', '54')
    await waitFor(() =>
      expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(HINGE_ID, {
        hinge: { counts: [{ up_to: 40, count: 2 }, { up_to: 54, count: 3 }, { up_to: null, count: 4 }] },
      }),
    )
    await waitFor(() => expect(box(hinge, 'Up to, row 2').value).toBe('54″'))

    await type(user, hinge, 'Hinges, row 3', '5')
    await waitFor(() =>
      expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(HINGE_ID, {
        hinge: { counts: [{ up_to: 40, count: 2 }, { up_to: 54, count: 3 }, { up_to: null, count: 5 }] },
      }),
    )

    await type(user, hinge, 'Overlays', '1/2, 3/4')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(HINGE_ID, { hinge: { overlays: [0.5, 0.75] } }))
    await waitFor(() => expect(box(hinge, 'Overlays').value).toBe('1/2″, 3/4″'))

    // A height out of order, or a count that isn't a whole number, is refused before anything is sent.
    const sent = api.updateHardwareEntry.mock.calls.length
    await type(user, hinge, 'Up to, row 1', '60')
    expect(within(hinge).getByRole('alert').textContent).toMatch(/^Not saved: /)
    expect(box(hinge, 'Up to, row 1').value).toBe('40″')
    await type(user, hinge, 'Hinges, row 1', '2.5')
    expect(api.updateHardwareEntry).toHaveBeenCalledTimes(sent)

    const { hinge: spec } = api.items.get(HINGE_ID)!.doc as HardwareType
    expect(spec).toEqual({ ...starterType('hinge_ff_half').hinge, overlays: [0.5, 0.75], counts: [{ up_to: 40, count: 2 }, { up_to: 54, count: 3 }, { up_to: null, count: 5 }] })
  })

  it('a save on its way shows it; one the server refuses says so in its words, and the old figure stays', async () => {
    const { user, api } = await open()
    const side = await openEntry(user, SIDE)
    let release!: (item: LibraryItem) => void
    api.updateHardwareEntry.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))

    await type(user, side, 'Top clearance', '3/8')
    expect(within(side).getByRole('status').textContent).toBe('Saving…')
    expect(box(side, 'Top clearance').disabled).toBe(true)
    const item = api.items.get(SIDE_ID)!
    await act(async () => release({ ...item, doc: { ...(item.doc as HardwareType), slide: { ...(item.doc as HardwareType).slide!, top_clear: 0.375 } } }))
    await waitFor(() => expect(within(side).queryByRole('status')).toBeNull())
    expect(box(side, 'Top clearance').value).toBe('3/8″')

    api.updateHardwareEntry.mockRejectedValueOnce(new Error('the server is down'))
    await type(user, side, 'Back clearance', '3/4')
    expect((await within(side).findByRole('alert')).textContent).toBe('Not saved: the server is down')
    expect(box(side, 'Back clearance').value).toBe('1″')
  })

  it('the Hardware page copies an entry', async () => {
    const { user, api } = await open()

    await user.click(within(entry(SIDE)).getByRole('button', { name: `Copy ${SIDE}` }))
    const dialog = await screen.findByRole('dialog', { name: `Copy ${SIDE}` })
    const name = within(dialog).getByRole('textbox', { name: 'Name' }) as HTMLInputElement
    expect(name.value).toBe(`${SIDE} (copy)`)
    await user.clear(name)
    await user.type(name, 'Shop slide, 18″')
    await user.click(within(dialog).getByRole('button', { name: 'Copy' }))

    expect(api.copyHardwareEntry).toHaveBeenCalledTimes(1)
    expect(api.copyHardwareEntry).toHaveBeenCalledWith(SIDE_ID, 'Shop slide, 18″')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // The copy is on the shelf, with the slides, open to change, its figures the entry's own; it is his:
    // no key. The entry it came from is as it was.
    const copy = await screen.findByRole('region', { name: 'Shop slide, 18″' })
    expect(within(screen.getByRole('list', { name: 'Slides' })).getAllByRole('region').at(-1)).toBe(copy)
    expect(box(copy, 'Side clearance').value).toBe('1/2″')
    expect(box(copy, 'Lengths').value).toBe('10, 12, 14, 16, 18, 20, 22, 24')
    const stored = [...api.items.values()].find((i) => i.name === 'Shop slide, 18″')!
    expect(stored.doc).toEqual({ ...starterType('slide_side_full'), name: 'Shop slide, 18″', key: null })
    expect(api.items.get(SIDE_ID)!.doc).toEqual(starterType('slide_side_full'))

    // The copy changes on its own.
    await type(user, copy, 'Side clearance', '9/16')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenLastCalledWith(stored.id, { slide: { side_clear: 0.5625 } }))
    expect((api.items.get(SIDE_ID)!.doc as HardwareType).slide!.side_clear).toBe(0.5)
  })

  it('a copy the server refuses says why and keeps the dialog; Cancel copies nothing', async () => {
    const { user, api } = await open()
    api.copyHardwareEntry.mockRejectedValueOnce(new Error('name is required: say what to call this on the shelf.'))

    await user.click(within(entry(HINGE)).getByRole('button', { name: `Copy ${HINGE}` }))
    const dialog = await screen.findByRole('dialog', { name: `Copy ${HINGE}` })
    await user.click(within(dialog).getByRole('button', { name: 'Copy' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Not copied: name is required: say what to call this on the shelf.')

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.copyHardwareEntry).toHaveBeenCalledTimes(1)
    expect(within(screen.getByRole('list', { name: 'Hinges' })).getAllByRole('region')).toHaveLength(3)
  })
})

describe('the links to the Hardware page', () => {
  it('the nav has Hardware', async () => {
    const { user, router } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/settings' })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })

    const nav = screen.getByRole('button', { name: 'Hardware' })
    expect(nav.previousElementSibling?.textContent).toBe('How I build')
    expect(nav.nextElementSibling?.textContent).toBe('Settings')

    await user.click(nav)

    expect(router.state.location.pathname).toBe('/hardware')
    expect(await screen.findByRole('heading', { level: 1, name: 'Hardware' })).toBeTruthy()
  })

  it('the model menu has Hardware', async () => {
    const pocket = starter('Three-panel door', { name: 'Pocket door' })
    const { user, router } = renderScreen(pocket)
    await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })

    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Pocket door', expanded: false }))
    const menu = await screen.findByRole('menu')
    const items = within(menu).getAllByRole('menuitem').map((i) => i.textContent?.trim())
    expect(items.indexOf('Hardware')).toBe(items.indexOf('How I build') + 1)
    await user.click(within(menu).getByRole('menuitem', { name: 'Hardware' }))

    expect(router.state.location.pathname).toBe('/hardware')
    expect(await screen.findByRole('heading', { level: 1, name: 'Hardware' })).toBeTruthy()
  })

  it('the command palette has Hardware', async () => {
    const { user, router } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/settings' })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })

    await user.keyboard('{Control>}k{/Control}')
    const palette = await screen.findByRole('dialog', { name: 'Command palette' })
    expect(within(palette).getByText('Hardware')).toBeTruthy()
    await user.keyboard('hardware{Enter}')

    expect(router.state.location.pathname).toBe('/hardware')
    expect(await screen.findByRole('heading', { level: 1, name: 'Hardware' })).toBeTruthy()
  })
})

describe('on a phone', () => {
  it('read-only on the phone', async () => {
    phone()
    renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/hardware' })
    await screen.findByRole('heading', { level: 1, name: 'Hardware' })
    const side = await screen.findByRole('region', { name: SIDE })

    // Every figure shown as it is, nothing to change: no fields, no buttons, no Copy.
    expect(screen.queryAllByRole('textbox')).toEqual([])
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryAllByRole('combobox')).toEqual([])
    for (const said of ['$18.00', 'No supplier', '1/2″', '1″', '10, 12, 14, 16, 18, 20, 22, 24', 'None']) {
      expect(within(side).getAllByText(said).length, said).toBeGreaterThan(0)
    }
    expect(within(entry(HINGE)).getByText('2 up to 40″, 3 up to 60″, 4 above')).toBeTruthy()
    expect(document.body.textContent).toContain(NOTE)
  })

  it("How I build's cabinet topics are read-only on the phone too", async () => {
    phone()
    renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/how-i-build', species: HARNESS_SHOP_SPECIES })
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    await screen.findByText('Baltic Birch Ply 3/4", 3/4″') // the saved set and the species have arrived

    for (const topic of ['Cases', 'Drawers']) expect(screen.getByRole('heading', { level: 2, name: topic })).toBeTruthy()
    expect(screen.queryAllByRole('textbox')).toEqual([])
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryAllByRole('combobox')).toEqual([])
    for (const said of ['Overlay', 'Shaker cabinet door (built in)', 'Dado', 'Separate base', 'Pocket screws', 'Half-blind dovetails', 'Applied', '1/32″']) {
      expect(screen.getAllByText(said).length, said).toBeGreaterThan(0)
    }
  })
})
