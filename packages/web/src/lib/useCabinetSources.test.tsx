import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { builtInSources, SHOP_DEFAULTS, woodenRunners } from '@tenon/core'
import type { HardwareType, ShopDefaults } from '@tenon/core'
import { resetHowIBuild } from './useHowIBuild.js'
import { resetCabinetSources, useCabinetSources } from './useCabinetSources.js'

// Where a cabinet's new door, hinge and slide come from, read as the server reads them (Task 18, fix
// round 1): a read that fails keeps nothing, so the edits that need the entries wait and the next
// reader to mount reads again; the designer reads again each time it mounts, so an entry changed on
// the server is the one its next edit uses; and the built-in one stands in only where the server's
// would, for a setting that names nothing or an entry that can't be used.

const builtIn = builtInSources(SHOP_DEFAULTS)
const figures = (side_clear: number): HardwareType => ({
  ...builtIn.slide,
  key: null,
  name: 'Shop slide, 18″',
  slide: { ...builtIn.slide.slide!, side_clear },
})

let shop: ShopDefaults
let slide: HardwareType
let starters: { id: string; starter_key: string; hardware_type: HardwareType }[] // the Hardware shelf's starter entries listed
let hardwareFails: boolean
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const hardwareReads = () => fetchMock.mock.calls.filter(([url]) => url === '/api/library?shelf=hardware').length

beforeEach(() => {
  shop = { ...SHOP_DEFAULTS, drawers: { ...SHOP_DEFAULTS.drawers, slide: 'lib_shop_slide' } }
  slide = figures(0.5)
  starters = []
  hardwareFails = false
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/how-i-build') return reply(200, shop)
    if (url === '/api/library?shelf=hardware') {
      if (hardwareFails) throw new TypeError('Failed to fetch') // the network itself
      return reply(200, [
        ...starters.map((e) => ({ ...e, shelf: 'hardware', name: e.hardware_type.name, thumbnail: null, created_at: null, updated_at: null })),
        { id: 'lib_shop_slide', shelf: 'hardware', name: slide.name, thumbnail: null, created_at: null, updated_at: null, starter_key: null, hardware_type: slide },
      ])
    }
    return reply(404, { error: `There is no library item ${url.split('/').pop()}.` })
  })
  vi.stubGlobal('fetch', fetchMock)
  resetHowIBuild()
  resetCabinetSources()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useCabinetSources', () => {
  it('a read that fails keeps nothing: it says so, and the next reader to mount reads again', async () => {
    hardwareFails = true
    const first = renderHook(() => useCabinetSources())
    await waitFor(() => expect(hardwareReads()).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0)) // the failed read lands
    expect(first.result.current.failed).toBe(true) // not the built-in slide: the edits that need it are refused, in words (useBlockEdit)
    first.unmount()

    hardwareFails = false
    const second = renderHook(() => useCabinetSources())
    await waitFor(() => expect(second.result.current.loading).toBe(false))
    expect(hardwareReads()).toBe(2)
    expect(second.result.current.sources.slide.name).toBe('Shop slide, 18″')
  })

  it('the designer reads the entries again each time it mounts, and uses what changed', async () => {
    const first = renderHook(() => useCabinetSources({ revalidate: true }))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    expect(first.result.current.sources.slide.slide?.side_clear).toBe(0.5)
    first.unmount()

    slide = figures(0.625) // the entry changed on the server (the Hardware page, update_hardware_entry)
    const second = renderHook(() => useCabinetSources({ revalidate: true }))
    expect(second.result.current.loading).toBe(false) // the copy the app has, at once, while it reads again
    await waitFor(() => expect(second.result.current.sources.slide.slide?.side_clear).toBe(0.625))
    expect(hardwareReads()).toBe(2)
  })

  it("an entry the shelf doesn't have is the built-in one, as the server's is", async () => {
    shop = { ...shop, doors: { ...shop.doors, cabinet_door: 'lib_gone' } }
    const { result } = renderHook(() => useCabinetSources())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.sources.door.name).toBe(builtInSources(shop).door.name)
    expect(result.current.sources.slide.name).toBe('Shop slide, 18″')
  })

  it("How I build's wooden runners take no shelf entry: the runners come from its own clearances", async () => {
    shop = { ...SHOP_DEFAULTS, drawers: { ...SHOP_DEFAULTS.drawers, slide: 'runners', runner_side: 0.0625 } }
    starters = [{ id: 'lib_side', starter_key: 'slide_side_full', hardware_type: figures(0.4375) }]
    const { result } = renderHook(() => useCabinetSources({ revalidate: true }))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.sources.slide).toEqual(woodenRunners(shop))
  })

  it('a reader that skips reads nothing', async () => {
    const { result } = renderHook(() => useCabinetSources({ revalidate: true, skip: true }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0))) // How I build's read lands
    expect(result.current.failed).toBe(false)
    expect(hardwareReads()).toBe(0)
  })
})

// With How I build naming no hinge or slide, a new cabinet takes the Hardware shelf's starter entry for
// the role, as he edited it, as the server does (final review I2); the copy in code only when the
// listing has no usable one. The listing is a read the edits wait for.
describe('useCabinetSources: the Hardware shelf starters', () => {
  const asStarter = (key: string, t: HardwareType) => ({ id: `lib_${key}`, starter_key: key, hardware_type: { ...t, key } })

  it('the slide is the shelf\'s side-mount starter, as he edited it, and the edits wait for it', async () => {
    shop = SHOP_DEFAULTS
    starters = [asStarter('slide_side_full', { ...builtIn.slide, slide: { ...builtIn.slide.slide!, side_clear: 0.4375 } })]
    const { result } = renderHook(() => useCabinetSources())
    await waitFor(() => expect(hardwareReads()).toBe(1))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.sources.slide.slide?.side_clear).toBe(0.4375)
    expect(result.current.sources.slide.key).toBe('slide_side_full')
  })

  it("with the side-mount starter gone from the shelf, or not a slide, the slide is the built-in one", async () => {
    shop = SHOP_DEFAULTS
    const first = renderHook(() => useCabinetSources())
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    expect(first.result.current.sources.slide).toEqual(builtIn.slide)
    first.unmount()

    starters = [asStarter('slide_side_full', { ...builtIn.slide, what: 'pull', kind: 'bar_pull', slide: null })]
    const second = renderHook(() => useCabinetSources({ revalidate: true }))
    await waitFor(() => expect(hardwareReads()).toBe(2))
    await waitFor(() => expect(second.result.current.loading).toBe(false))
    expect(second.result.current.sources.slide).toEqual(builtIn.slide)
  })

  it('the hinge is the shelf\'s starter for the fit, as he edited it; gone, the built-in one', async () => {
    for (const [fit, key] of [['overlay', 'hinge_ff_half'], ['inset', 'hinge_inset']] as const) {
      shop = { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, cabinet_fit: fit } }
      const builtInHinge = builtInSources(shop).hinge
      starters = [
        asStarter('hinge_ff_half', { ...builtInSources(SHOP_DEFAULTS).hinge, unit_cost: 7.5 }),
        asStarter('hinge_inset', { ...builtInSources({ ...shop, doors: { ...shop.doors, cabinet_fit: 'inset' } }).hinge, unit_cost: 8.5 }),
      ]
      resetHowIBuild()
      resetCabinetSources()
      const there = renderHook(() => useCabinetSources())
      await waitFor(() => expect(there.result.current.loading, fit).toBe(false))
      expect(there.result.current.sources.hinge, fit).toMatchObject({ key, unit_cost: fit === 'inset' ? 8.5 : 7.5 })
      there.unmount()

      starters = []
      resetHowIBuild()
      resetCabinetSources()
      const gone = renderHook(() => useCabinetSources())
      await waitFor(() => expect(gone.result.current.loading, fit).toBe(false))
      expect(gone.result.current.sources.hinge, fit).toEqual(builtInHinge)
      gone.unmount()
    }
  })
})

// A first read that fails says so, and can be tried again: it never leaves the edits waiting with no
// words (final review M8).
describe('useCabinetSources: a read that fails', () => {
  it('is `failed`, not loading; Try again reads again, and so does the window taking the focus', async () => {
    shop = SHOP_DEFAULTS
    hardwareFails = true
    const { result } = renderHook(() => useCabinetSources())
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.loading).toBe(false)
    expect(hardwareReads()).toBe(1)

    act(() => window.dispatchEvent(new Event('focus')))
    await waitFor(() => expect(hardwareReads()).toBe(2))
    await waitFor(() => expect(result.current.failed).toBe(true))

    hardwareFails = false
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.failed).toBe(false))
    expect(result.current.loading).toBe(false)
    expect(hardwareReads()).toBe(3)
    expect(result.current.sources.slide).toEqual(builtIn.slide)
  })
})
