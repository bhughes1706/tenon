import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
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
let hardwareFails: boolean
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const hardwareReads = () => fetchMock.mock.calls.filter(([url]) => url === '/api/library?shelf=hardware').length

beforeEach(() => {
  shop = { ...SHOP_DEFAULTS, drawers: { ...SHOP_DEFAULTS.drawers, slide: 'lib_shop_slide' } }
  slide = figures(0.5)
  hardwareFails = false
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/how-i-build') return reply(200, shop)
    if (url === '/api/library?shelf=hardware') {
      if (hardwareFails) throw new TypeError('Failed to fetch') // the network itself
      return reply(200, [{ id: 'lib_shop_slide', shelf: 'hardware', name: slide.name, thumbnail: null, created_at: null, updated_at: null, hardware_type: slide }])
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
  it('a read that fails keeps nothing: the edits wait, and the next reader to mount reads again', async () => {
    hardwareFails = true
    const first = renderHook(() => useCabinetSources())
    await waitFor(() => expect(hardwareReads()).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0)) // the failed read lands
    expect(first.result.current.loading).toBe(true) // not the built-in slide: the edits wait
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

  it("How I build's wooden runners read no shelf: the runners come from its own clearances", async () => {
    shop = { ...SHOP_DEFAULTS, drawers: { ...SHOP_DEFAULTS.drawers, slide: 'runners', runner_side: 0.0625 } }
    const { result } = renderHook(() => useCabinetSources({ revalidate: true }))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.sources.slide).toEqual(woodenRunners(shop))
    expect(hardwareReads()).toBe(0)
  })
})
