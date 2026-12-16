import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, screen, waitFor, within } from '@testing-library/react'
import { makeEmptyModel, SHOP_DEFAULTS } from '@tenon/core'
import type { ShopDefaults } from '@tenon/core'
import { starter } from '../../designer/__tests__/fixtures.js'
import { renderScreen } from '../../designer/__tests__/harness.js'
import { INCHES_PARSE_ERROR } from '../../designer/ui/InlineInch.js'
import { resetHowIBuild, useHowIBuild } from '../../lib/useHowIBuild.js'

// "How I build" (build 1, door layouts, Task 15): the shop's defaults page and the hook the designer
// reads them through. The page runs in the app's own routes on the harness's fake server, which
// keeps the shop's saved set the way GET and PUT /api/how-i-build do.

const PHONE = '(max-width: 767px)'

const shopWith = (joints: Partial<ShopDefaults['joints']> = {}, doors: Partial<ShopDefaults['doors']> = {}): ShopDefaults => ({
  joints: { ...SHOP_DEFAULTS.joints, ...joints },
  doors: { ...SHOP_DEFAULTS.doors, ...doors },
})

async function open(shop?: ShopDefaults) {
  const harness = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/how-i-build', shop })
  await screen.findByRole('heading', { level: 1, name: 'How I build' })
  await waitFor(() => expect(box('Double tenons over').disabled).toBe(false)) // the saved set has arrived
  return harness
}

const box = (label: string) => screen.getByRole('textbox', { name: label }) as HTMLInputElement
const pick = (name: string) => screen.getByRole('button', { name })
const shown = () => Object.fromEntries(screen.getAllByRole('textbox').map((t) => [t.getAttribute('aria-label'), (t as HTMLInputElement).value]))
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)

// Types `text` where the number was, then Enter.
async function type(user: Awaited<ReturnType<typeof open>>['user'], label: string, text: string) {
  await user.clear(box(label))
  await user.type(box(label), `${text}{Enter}`)
}

// matchMedia as the window answers it: the phone's width matches while `phone` is true.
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

describe('How I build: the page', () => {
  it('the page shows the defaults and saves a change', async () => {
    const { user, api } = await open()

    expect(shown()).toEqual({
      'Tenon thickness': '1/3',
      'Tenon length': '0.6',
      'Double tenons over': '6″',
      'Gap between meeting tenons': '1/4″',
      'Mullion width': '',
      'Glass thickness': '1/8″',
      'Glass clearance': '1/16″',
    })
    expect(pick('Same as the stiles').getAttribute('aria-pressed')).toBe('true')
    expect(pick('Groove, then rout').getAttribute('aria-pressed')).toBe('true')
    expect(pick('Rabbet first').getAttribute('aria-pressed')).toBe('false')
    expect(pick('Dry').getAttribute('aria-pressed')).toBe('true')
    expect(api.putHowIBuild).not.toHaveBeenCalled()

    await type(user, 'Double tenons over', '7')

    expect(api.putHowIBuild).toHaveBeenCalledTimes(1)
    expect(api.putHowIBuild).toHaveBeenCalledWith({ joints: { double_tenon_over: 7 } })
    await waitFor(() => expect(box('Double tenons over').value).toBe('7″'))
    expect(screen.queryByRole('alert')).toBeNull()
    noNaN()
  })

  it('says what the page does, and what each setting is used for', async () => {
    await open()
    const text = document.body.textContent ?? ''

    for (const section of ['Joints', 'Doors']) expect(screen.getByRole('heading', { level: 2, name: section })).toBeTruthy()
    expect(text).toContain("Changes here apply to parts you make from now on. Doors you've already drawn keep their numbers.")
    for (const used of [
      "New mortise-and-tenon joints start this share of the stock's thickness, to the nearest 1/16″.",
      "New tenons into a stile start this share of the stile's width, rounded down to 1/16″.",
      'A new rail wider than this starts with double tenons.',
      'Tenons entering a mullion or middle rail from both sides stop this far apart.',
      'New mullions start this wide.',
      'New glass sections start this way.',
      'New panes start this thick.',
      'Room left around a pane on each side.',
      'New panels are sized for wood cut in this season.',
    ]) {
      expect(text).toContain(used)
    }
    for (const label of ['Tenon thickness', 'Tenon length', 'Double tenons over', 'Gap between meeting tenons', 'Mullion width', 'Glass held by', 'Glass thickness', 'Glass clearance', 'Panels cut at']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
  })

  describe('a bad value is refused before saving', () => {
    it.each(['0', '-1', '−1', 'abc', '1/0'])('"%s" for an inch value shows the parse message', async (text) => {
      const { user, api } = await open()

      await type(user, 'Double tenons over', text)

      expect(screen.getByRole('alert').textContent).toContain(INCHES_PARSE_ERROR)
      expect(api.putHowIBuild).not.toHaveBeenCalled()
      expect(box('Double tenons over').value).toBe('6″') // the old value stays
      noNaN()
    })

    it('says in words what a zero or negative value lacks', async () => {
      const { user } = await open()

      await type(user, 'Double tenons over', '0')
      expect(screen.getByRole('alert').textContent).toBe(`${INCHES_PARSE_ERROR} Double tenons over has to be more than 0″.`)

      await type(user, 'Glass clearance', '-1/16')
      expect(screen.getAllByRole('alert').map((a) => a.textContent)).toContain(`${INCHES_PARSE_ERROR} Glass clearance can't be less than 0″.`)
    })

    it('a gap or a clearance of nothing is allowed', async () => {
      const { user, api } = await open()

      await type(user, 'Gap between meeting tenons', '0')
      await waitFor(() => expect(api.putHowIBuild).toHaveBeenCalledWith({ joints: { divider_tenon_clear: 0 } }))
      await waitFor(() => expect(box('Gap between meeting tenons').value).toBe('0″'))
      await type(user, 'Glass clearance', '0')
      await waitFor(() => expect(api.putHowIBuild).toHaveBeenCalledWith({ doors: { glass_clear: 0 } }))
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('a tenon share outside its range is refused in words', async () => {
      const { user, api } = await open()
      const share = (label: string) => screen.getAllByRole('alert').map((a) => a.textContent).find((t) => t?.startsWith(label))

      for (const text of ['0', '1', '3/2', '-1/3']) {
        await type(user, 'Tenon thickness', text)
        expect(share('Tenon thickness is a share of the stock')).toContain('more than 0 and less than 1')
        expect(box('Tenon thickness').value).toBe('1/3')
      }
      for (const text of ['0', '1.2', '7/6']) {
        await type(user, 'Tenon length', text)
        expect(share('Tenon length is a share of the stile')).toContain('more than 0 and at most 1')
        expect(box('Tenon length').value).toBe('0.6')
      }
      await type(user, 'Tenon length', 'long')
      expect(share('Tenon reads a share')).toContain('1/3, 3/5 or 0.6')
      expect(api.putHowIBuild).not.toHaveBeenCalled()
    })
  })

  it('a tenon share is typed as a fraction or a decimal, and a whole of the stile is allowed', async () => {
    const { user, api } = await open()

    await type(user, 'Tenon thickness', '2/5')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ joints: { tenon_t_fraction: 0.4 } }))
    await waitFor(() => expect(box('Tenon thickness').value).toBe('0.4'))

    await type(user, 'Tenon length', '3/4')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ joints: { tenon_len_fraction: 0.75 } }))
    await waitFor(() => expect(box('Tenon length').value).toBe('0.75'))

    await type(user, 'Tenon length', '1')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ joints: { tenon_len_fraction: 1 } }))
    await waitFor(() => expect(box('Tenon length').value).toBe('1'))
    expect(api.putHowIBuild).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a tenon share is shown the way it was stored', async () => {
    await open(shopWith({ tenon_t_fraction: 2 / 3, tenon_len_fraction: 0.55 }))
    expect(box('Tenon thickness').value).toBe('2/3')
    expect(box('Tenon length').value).toBe('0.55')
  })

  it('an odd share is shown whole, not rounded', async () => {
    await open(shopWith({ tenon_t_fraction: 0.123456789 }))
    expect(box('Tenon thickness').value).toBe('0.123456789')
  })

  it('a value typed again as it was, or Escape, saves nothing', async () => {
    const { user, api } = await open()

    await type(user, 'Tenon thickness', '1/3')
    await type(user, 'Tenon length', '3/5')
    await type(user, 'Double tenons over', '6')
    await user.clear(box('Glass thickness'))
    await user.type(box('Glass thickness'), '1/2{Escape}')

    expect(api.putHowIBuild).not.toHaveBeenCalled()
    expect(box('Glass thickness').value).toBe('1/8″')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('an inch value off the 1/32 marks is kept as typed, and written as it is', async () => {
    const { user, api } = await open()

    await type(user, 'Glass thickness', '0.118')

    await waitFor(() => expect(api.putHowIBuild).toHaveBeenCalledWith({ doors: { glass_t: 0.118 } }))
    await waitFor(() => expect(box('Glass thickness').value).toBe('0.118″'))
  })

  it('the choices save as they are picked, each on its own', async () => {
    const { user, api } = await open()

    await user.click(pick('Rabbet first'))
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { glass_held: 'rabbet_first' } }))
    await waitFor(() => expect(pick('Rabbet first').getAttribute('aria-pressed')).toBe('true'))
    expect(pick('Groove, then rout').getAttribute('aria-pressed')).toBe('false')

    await user.click(pick('In the groove'))
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { glass_held: 'in_groove' } }))

    await user.click(pick('In between'))
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { panel_cut_at: 'mid' } }))
    await user.click(pick('Humid'))
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { panel_cut_at: 'humid' } }))
    await waitFor(() => expect(pick('Humid').getAttribute('aria-pressed')).toBe('true'))

    await user.click(pick('Humid')) // already the choice
    expect(api.putHowIBuild).toHaveBeenCalledTimes(4)
  })

  it('a mullion is as wide as the stiles, or as wide as a width you set', async () => {
    const { user, api } = await open(shopWith({}, { mullion_w: 2 }))
    expect(box('Mullion width').value).toBe('2″')
    expect(pick('Same as the stiles').getAttribute('aria-pressed')).toBe('false')

    await user.click(pick('Same as the stiles'))
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { mullion_w: 'stile' } }))
    await waitFor(() => expect(pick('Same as the stiles').getAttribute('aria-pressed')).toBe('true'))
    expect(box('Mullion width').value).toBe('')

    await user.click(pick('Same as the stiles')) // already the choice
    expect(api.putHowIBuild).toHaveBeenCalledTimes(1)

    await type(user, 'Mullion width', '1 3/4')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { mullion_w: 1.75 } }))
    await waitFor(() => expect(box('Mullion width').value).toBe('1 3/4″'))
    expect(pick('Same as the stiles').getAttribute('aria-pressed')).toBe('false')

    await type(user, 'Mullion width', '0') // a mullion has width
    expect(screen.getByRole('alert').textContent).toContain('Mullion width has to be more than 0″.')
    expect(api.putHowIBuild).toHaveBeenCalledTimes(2)
  })

  it('a save on its way shows it, and the control waits', async () => {
    const { user, api } = await open()
    let release!: (shop: ShopDefaults) => void
    api.putHowIBuild.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))

    await type(user, 'Double tenons over', '7')

    expect(screen.getByRole('status').textContent).toBe('Saving…')
    expect(box('Double tenons over').disabled).toBe(true)
    expect(box('Double tenons over').value).toBe('7') // what was typed, until the server has it

    await act(async () => release(shopWith({ double_tenon_over: 7 })))

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(box('Double tenons over').disabled).toBe(false)
    expect(box('Double tenons over').value).toBe('7″')
  })

  it('a save that fails says so in the server’s words, and the old value stays', async () => {
    const { user, api } = await open()
    api.putHowIBuild.mockRejectedValueOnce(new Error('double_tenon_over: must be a number'))

    await type(user, 'Double tenons over', '7')

    expect((await screen.findByRole('alert')).textContent).toBe('Not saved: double_tenon_over: must be a number')
    expect(box('Double tenons over').value).toBe('6″')
    expect(box('Double tenons over').disabled).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()

    await type(user, 'Double tenons over', '8') // another try is its own save
    await waitFor(() => expect(box('Double tenons over').value).toBe('8″'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a choice that fails to save keeps the old choice', async () => {
    const { user, api } = await open()
    api.putHowIBuild.mockRejectedValueOnce(new Error('the server is down'))

    await user.click(pick('Rabbet first'))

    expect((await screen.findByRole('alert')).textContent).toBe('Not saved: the server is down')
    expect(pick('Groove, then rout').getAttribute('aria-pressed')).toBe('true')
    expect(pick('Rabbet first').getAttribute('aria-pressed')).toBe('false')
  })

  it('a load that fails says so, shows the standard defaults, and leaves the controls shut', async () => {
    const { user, api } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/settings' })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    api.getHowIBuild.mockRejectedValueOnce(new Error('the server is down'))

    await user.click(pick('How I build'))

    const banner = await screen.findByRole('alert')
    expect(banner.textContent).toContain('the server is down')
    expect(banner.textContent).toContain('The standard ones are shown')
    expect(box('Tenon thickness').value).toBe('1/3')
    expect(box('Double tenons over').value).toBe('6″')
    expect(box('Double tenons over').disabled).toBe(true)
    expect(pick('Rabbet first').hasAttribute('disabled')).toBe(true)
  })

  it('on a phone it is read, not changed', async () => {
    phone()
    renderScreen(makeEmptyModel('mdl_empty', 'Empty'), {
      path: '/how-i-build',
      shop: shopWith({ tenon_t_fraction: 0.25 }, { mullion_w: 2.5, glass_held: 'in_groove', panel_cut_at: 'humid' }),
    })
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    await screen.findByText('0.25 of the stock') // the saved set has arrived

    expect(screen.queryAllByRole('textbox')).toEqual([])
    for (const choice of ['Same as the stiles', 'Groove, then rout', 'Rabbet first', 'In the groove', 'Dry', 'In between', 'Humid']) {
      expect(screen.queryByRole('button', { name: choice })).toBeNull()
    }
    for (const value of ['6″', '2 1/2″', 'In the groove', 'Humid']) expect(screen.getAllByText(value).length).toBeGreaterThan(0)
  })
})

describe('How I build: the links to it', () => {
  it('the nav has How I build', async () => {
    const { user, router } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/settings' })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })

    const nav = pick('How I build')
    expect(nav.previousElementSibling?.textContent).toBe('Models')
    expect(nav.nextElementSibling?.textContent).toBe('Settings')

    await user.click(nav)

    expect(router.state.location.pathname).toBe('/how-i-build')
    expect(await screen.findByRole('heading', { level: 1, name: 'How I build' })).toBeTruthy()
  })

  it('Settings links to it', async () => {
    const { user, router } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/settings' })
    await user.click(await screen.findByRole('link', { name: 'How I build: your joints and door defaults' }))

    expect(router.state.location.pathname).toBe('/how-i-build')
    expect(await screen.findByRole('heading', { level: 1, name: 'How I build' })).toBeTruthy()
  })

  it('the model menu has How I build', async () => {
    const pocket = starter('Three-panel door', { name: 'Pocket door' })
    const { user, router } = renderScreen(pocket)
    await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })

    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Pocket door', expanded: false }))
    await user.click(await screen.findByRole('menuitem', { name: 'How I build' }))

    expect(router.state.location.pathname).toBe('/how-i-build')
    expect(await screen.findByRole('heading', { level: 1, name: 'How I build' })).toBeTruthy()
  })
})

// The hook the designer reads the shop's defaults through. Its own fake server, so each test says
// what the server answers; the module's cache is emptied before each.
describe('useHowIBuild', () => {
  type Answer = { status?: number; body?: unknown }
  let calls: { method: string; body: unknown }[]
  let answers: (() => Promise<Answer>)[]

  beforeEach(() => {
    resetHowIBuild()
    calls = []
    answers = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
        const a = await (answers.shift() ?? (async (): Promise<Answer> => ({ body: SHOP_DEFAULTS })))()
        const status = a.status ?? 200
        return { ok: status < 300, status, json: async () => a.body }
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  // The words a save is turned down with (undefined if it was taken).
  async function refusal(save: () => Promise<void>): Promise<string | undefined> {
    let words: string | undefined
    await act(async () => {
      await save().catch((e: Error) => (words = e.message))
    })
    return words
  }

  it('gives the standard defaults until the saved ones arrive, then those', async () => {
    const saved = shopWith({ tenon_len_fraction: 0.5 })
    answers.push(async () => ({ body: saved }))
    const { result } = renderHook(() => useHowIBuild())

    expect(result.current.shop).toEqual(SHOP_DEFAULTS)
    expect(result.current.loading).toBe(true)
    expect(result.current.error).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.shop).toEqual(saved)
    expect(result.current.error).toBeNull()
  })

  it('falls back to the standard defaults, saying why, when the saved ones will not load', async () => {
    answers.push(async () => ({ status: 500, body: { error: 'the database is locked' } }))
    const { result } = renderHook(() => useHowIBuild())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.shop).toEqual(SHOP_DEFAULTS)
    expect(result.current.error).toBe('the database is locked')
  })

  it('reads once for every reader, and a save reaches all of them', async () => {
    const saved = shopWith({ double_tenon_over: 8 })
    const first = renderHook(() => useHowIBuild())
    const second = renderHook(() => useHowIBuild())
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    await waitFor(() => expect(second.result.current.loading).toBe(false))
    expect(calls).toEqual([{ method: 'GET', body: undefined }])

    answers.push(async () => ({ body: saved }))
    await act(async () => first.result.current.save({ joints: { double_tenon_over: 8 } }))

    expect(calls[1]).toEqual({ method: 'PUT', body: { joints: { double_tenon_over: 8 } } })
    expect(first.result.current.shop).toEqual(saved)
    expect(second.result.current.shop).toEqual(saved)

    const third = renderHook(() => useHowIBuild()) // a reader that comes later has it at once
    expect(third.result.current.shop).toEqual(saved)
    expect(third.result.current.loading).toBe(false)
    expect(calls).toHaveLength(2)
  })

  it('a save the server refuses rejects with its words and changes nothing', async () => {
    const { result } = renderHook(() => useHowIBuild())
    await waitFor(() => expect(result.current.loading).toBe(false))

    answers.push(async () => ({ status: 400, body: { error: 'joints.double_tenon_over: Too small' } }))
    expect(await refusal(() => result.current.save({ joints: { double_tenon_over: -1 } }))).toBe('joints.double_tenon_over: Too small')
    expect(result.current.shop).toEqual(SHOP_DEFAULTS)

    answers.push(async () => ({ status: 502 })) // no words at all
    expect(await refusal(() => result.current.save({ joints: { double_tenon_over: 5 } }))).toBe('the server answered 502')
    expect(result.current.shop).toEqual(SHOP_DEFAULTS)
  })

  it('saves go one after another, so the last one sent is the one that stays', async () => {
    const { result } = renderHook(() => useHowIBuild())
    await waitFor(() => expect(result.current.loading).toBe(false))
    const one = shopWith({ double_tenon_over: 7 })
    const two = shopWith({ double_tenon_over: 7, divider_tenon_clear: 0.5 })
    let release!: () => void
    answers.push(() => new Promise((resolve) => (release = () => resolve({ body: one }))))
    answers.push(async () => ({ body: two }))

    let both!: Promise<unknown>
    act(() => {
      both = Promise.all([result.current.save({ joints: { double_tenon_over: 7 } }), result.current.save({ joints: { divider_tenon_clear: 0.5 } })])
    })
    await waitFor(() => expect(calls).toHaveLength(2)) // the read, and the first save
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toHaveLength(2) // the second waits for the first

    await act(async () => {
      release()
      await both
    })
    expect(calls.map((c) => c.body)).toEqual([undefined, { joints: { double_tenon_over: 7 } }, { joints: { divider_tenon_clear: 0.5 } }])
    expect(result.current.shop).toEqual(two)
  })

  it('a failed save does not hold up the next', async () => {
    const { result } = renderHook(() => useHowIBuild())
    await waitFor(() => expect(result.current.loading).toBe(false))
    const saved = shopWith({ divider_tenon_clear: 0.5 })
    answers.push(async () => ({ status: 400, body: { error: 'no' } }))
    answers.push(async () => ({ body: saved }))

    let words: string | undefined
    await act(async () => {
      const bad = result.current.save({ joints: { double_tenon_over: -1 } }).catch((e: Error) => (words = e.message))
      const good = result.current.save({ joints: { divider_tenon_clear: 0.5 } })
      await Promise.all([bad, good])
    })

    expect(words).toBe('no')
    expect(result.current.shop).toEqual(saved)
  })

  it('a read that fails is tried again by the next reader', async () => {
    answers.push(async () => ({ status: 500, body: { error: 'down' } }))
    const first = renderHook(() => useHowIBuild())
    await waitFor(() => expect(first.result.current.error).toBe('down'))
    first.unmount()

    const saved = shopWith({}, { glass_t: 0.25 })
    answers.push(async () => ({ body: saved }))
    const second = renderHook(() => useHowIBuild())
    await waitFor(() => expect(second.result.current.shop).toEqual(saved))
    expect(second.result.current.error).toBeNull()
  })
})
