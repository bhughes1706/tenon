import { describe, it, expect, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { SHOP_DEFAULTS } from '@tenon/core'
import type { Model, ShopDefaults } from '@tenon/core'
import { partsUsing } from '../model/affected.js'
import { midRailsOps } from '../model/doorOps.js'
import { starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// The hover preview of the middle rails' count works out the layout edit with the shop's loaded
// "How I build" defaults, the ones the click would use (build 1, door layouts, Task 16, R46).

vi.mock('../model/affected.js', async (original) => {
  const real = await original<typeof import('../model/affected.js')>()
  return { ...real, partsUsing: vi.fn(real.partsUsing) }
})
vi.mock('../model/doorOps.js', async (original) => {
  const real = await original<typeof import('../model/doorOps.js')>()
  return { ...real, midRailsOps: vi.fn(real.midRailsOps) }
})

const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door' })
const withMullion = (mullion_w: number): ShopDefaults => ({ ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, mullion_w } })

describe('the hover preview uses the loaded shop', () => {
  it('hovering Middle rails in the column previews + with the shop How I build gave', async () => {
    const shop = withMullion(1.5)
    const { user } = renderScreen(pocket(), { shop })
    await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })
    const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
    const row = () => within(column()).getByText('Middle rails', { selector: '.nlab' }).closest('.nrow') as HTMLElement
    await waitFor(() => expect(row()).toBeTruthy())
    await user.hover(row())
    await waitFor(() => {
      const calls = vi.mocked(partsUsing).mock.calls.filter(([, key]) => key === 'mid_rails')
      expect(calls.length).toBeGreaterThan(0)
      expect(calls[calls.length - 1][2]).toEqual(shop) // the loaded one, not the standard defaults
    })
  })
})

describe('partsUsing', () => {
  it('works the middle rails’ + out with the shop it is given, once for each model and shop', async () => {
    const real = await vi.importActual<typeof import('../model/affected.js')>('../model/affected.js')
    const calls = vi.mocked(midRailsOps).mock.calls
    const m = pocket()
    const mine = withMullion(1.5)
    calls.length = 0
    real.partsUsing(m, 'mid_rails', mine)
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.every((c) => c[2] === mine)).toBe(true)

    const worked = calls.length
    real.partsUsing(m, 'mid_rails', mine)
    expect(calls.length).toBe(worked) // the same model and shop: worked out once

    const other = withMullion(3)
    real.partsUsing(m, 'mid_rails', other)
    expect(calls.length).toBeGreaterThan(worked) // another shop: worked out again, with that one
    expect(calls.at(-1)![2]).toBe(other)

    real.partsUsing(m, 'mid_rails') // none given: the standard defaults
    expect(calls.at(-1)![2]).toBe(SHOP_DEFAULTS)
  })
})
