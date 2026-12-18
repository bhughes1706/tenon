import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, screen, waitFor, within } from '@testing-library/react'
import { makeEmptyModel, SHOP_DEFAULTS } from '@tenon/core'
import type { HardwareType, ShopDefaults } from '@tenon/core'
import { cabinet, starter } from '../../designer/__tests__/fixtures.js'
import { readDoor } from '../../designer/model/door.js'
import { useScreenStore } from '../../designer/screenStore.js'
import { useModelStore } from '../../lib/modelStore.js'
import { HARNESS_SHOP_SPECIES, renderScreen } from '../../designer/__tests__/harness.js'
import { INCHES_PARSE_ERROR } from '../../designer/ui/InlineInch.js'
import { resetHowIBuild, useHowIBuild } from '../../lib/useHowIBuild.js'

// "How I build" (build 1, door layouts, Task 15): the shop's defaults page and the hook the designer
// reads them through. The page runs in the app's own routes on the harness's fake server, which
// keeps the shop's saved set the way GET and PUT /api/how-i-build do.

const PHONE = '(max-width: 767px)'

const shopWith = (joints: Partial<ShopDefaults['joints']> = {}, doors: Partial<ShopDefaults['doors']> = {}): ShopDefaults => ({
  ...SHOP_DEFAULTS,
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
      Overlay: '1/2″',
      'Inset gap': '1/16″',
      'Gap between a pair': '1/8″',
      'Case stock thickness': '3/4″',
      'Inset back thickness': '1/4″',
      'Full back thickness': '1/2″',
      'Back rabbet depth': '3/8″',
      'Dado depth': '1/4″',
      'Stretcher width': '3 1/2″',
      'Base height': '4″',
      'Toe-kick depth': '3″',
      'Nailer width': '3 1/2″',
      'Face frame thickness': '3/4″',
      'Face frame stile width': '1 1/2″',
      'Face frame rail width': '1 1/2″',
      'Face frame overhang': '1/4″',
      'Shelf end clearance': '1/16″',
      'Shelf setback': '1″',
      'Box thickness': '1/2″',
      'Bottom thickness': '1/4″',
      'Bottom up from the edge': '1/2″',
      'Dado and groove depth': '1/4″',
      'Back in from the end': '1/2″',
      'Runner side clearance': '1/32″',
      'Runner top clearance': '1/16″',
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

// Build 2a (Task 21): the cabinet's topics. Cases and Drawers, and the cabinet door's values on Doors.
describe('How I build: cases and drawers', () => {
  const NOTE = 'Common practice: check against your own. A change reaches new parts only.'
  const combo = (label: string) => screen.getByRole('combobox', { name: label }) as HTMLSelectElement
  const options = (label: string) => [...combo(label).options].map((o) => o.textContent)
  const SHEETS = ['Baltic Birch Ply 1/2"', 'Baltic Birch Ply 3/4"', 'MDF 3/4"', 'Plywood 1/4"']

  // The page, with the species How I build's stock comes from, once its selects have their lists.
  async function openShop(shop?: ShopDefaults, model = makeEmptyModel('mdl_empty', 'Empty')) {
    const harness = renderScreen(model, { path: '/how-i-build', shop, species: HARNESS_SHOP_SPECIES })
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    await waitFor(() => expect(box('Dado depth').disabled).toBe(false))
    await waitFor(() => expect(options('Case stock')).toEqual(SHEETS))
    await waitFor(() => expect(combo('Cabinet door style').disabled).toBe(false))
    await waitFor(() => expect(combo('Slide').disabled).toBe(false))
    return harness
  }

  it('How I build shows the Cases and Drawers topics and saves one value', async () => {
    const { user, api } = await openShop()

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Joints', 'Doors', 'Cases', 'Drawers'])
    for (const label of [
      'Cabinet door fit', 'Overlay', 'Inset gap', 'Gap between a pair', 'Cabinet door style', 'Hinge',
      'Case stock', 'Back', 'Back thickness', 'Back rabbet depth',
      'Case joints', 'Dado depth', 'Stretcher width',
      'Base', 'Base height', 'Toe-kick depth', 'Nailer width',
      'Face frame thickness', 'Face frame stile width', 'Face frame rail width', 'Face frame joint', 'Face frame overhang',
      'Shelf end clearance', 'Shelf setback',
      'Box stock', 'Box thickness', 'Bottom', 'Bottom thickness', 'Bottom up from the edge', 'Dado and groove depth',
      'Back in from the end', 'Front joint', 'Back joint', 'Front attached', 'Slide', 'Runner side clearance', 'Runner top clearance',
    ]) {
      expect(screen.getAllByText(label, { exact: true }).length, label).toBeGreaterThan(0)
    }
    // Each section ends with the common-practice note.
    const sections = screen.getAllByRole('heading', { level: 2 }).map((h) => h.closest('section')!)
    for (const section of sections) expect(section.lastElementChild?.textContent).toBe(NOTE)

    // The choices as How I build's defaults have them.
    expect(pick('Overlay').getAttribute('aria-pressed')).toBe('true')
    expect(within(screen.getByRole('group', { name: 'Back' })).getByRole('button', { name: 'Inset' }).getAttribute('aria-pressed')).toBe('true')
    expect(pick('Separate base').getAttribute('aria-pressed')).toBe('true')
    expect(pick('Applied').getAttribute('aria-pressed')).toBe('true')
    expect(combo('Case stock').value).toBe('spc_bb_ply_34')
    expect(combo('Inset back stock').value).toBe('spc_ply_14')
    expect(combo('Full back stock').value).toBe('spc_bb_ply_12')
    expect(combo('Box stock').value).toBe('spc_hard_maple')
    expect(combo('Bottom').value).toBe('spc_ply_14')
    expect(combo('Case joints').selectedOptions[0].textContent).toBe('Dado')
    expect(combo('Face frame joint').selectedOptions[0].textContent).toBe('Pocket screws')
    expect(combo('Front joint').selectedOptions[0].textContent).toBe('Half-blind dovetails')
    expect(combo('Back joint').selectedOptions[0].textContent).toBe('Dado')
    expect(combo('Cabinet door style').selectedOptions[0].textContent).toBe('Shaker cabinet door (built in)')
    expect(api.putHowIBuild).not.toHaveBeenCalled()

    await type(user, 'Dado depth', '3/8')

    expect(api.putHowIBuild).toHaveBeenCalledTimes(1)
    expect(api.putHowIBuild).toHaveBeenCalledWith({ cases: { dado_d: 0.375 } })
    await waitFor(() => expect(box('Dado depth').value).toBe('3/8″'))
    expect(screen.queryByRole('alert')).toBeNull()
    noNaN()
  })

  it('the stock is a select of species: sheet goods for the case and its back, solid woods and sheet goods for the box', async () => {
    const { user, api } = await openShop()

    for (const label of ['Case stock', 'Inset back stock', 'Full back stock']) expect(options(label), label).toEqual(SHEETS)
    expect(options('Box stock')).toEqual(['White Oak', 'Black Cherry', 'Hard Maple', ...SHEETS])
    expect(options('Bottom')).toEqual([...SHEETS, 'White Oak', 'Black Cherry', 'Hard Maple'])

    await user.selectOptions(combo('Case stock'), 'MDF 3/4"')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ cases: { stock: 'spc_mdf_34' } }))
    await waitFor(() => expect(combo('Case stock').value).toBe('spc_mdf_34'))
    await user.selectOptions(combo('Box stock'), 'White Oak')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ drawers: { stock: 'spc_white_oak' } }))
    await user.click(within(screen.getByRole('group', { name: 'Back' })).getByRole('button', { name: 'Full' }))
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ cases: { back: 'full' } }))
    await type(user, 'Full back thickness', '3/8')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ cases: { full_back_t: 0.375 } }))
    await user.selectOptions(combo('Face frame joint'), 'Loose tenons')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ cases: { ff_joint: 'loose' } }))
    expect(api.putHowIBuild).toHaveBeenCalledTimes(5)
  })

  it('the door style, the hinge and the slide are the shelf entries each can be, and the default one', async () => {
    // A cabinet saved on the Doors shelf isn't a door a cabinet can hang.
    const { user, api } = renderScreen(cabinet('wall_pair'), { path: '/settings', species: HARNESS_SHOP_SPECIES })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    await api.saveToLibrary({ shelf: 'doors', name: 'Wall cabinet, saved', model_id: cabinet('wall_pair').id })
    await user.click(pick('How I build'))
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    await waitFor(() => expect(combo('Cabinet door style').disabled).toBe(false))
    await waitFor(() => expect(combo('Slide').disabled).toBe(false))

    const doors = (await api.listLibrary('doors')).map((d) => d.name).filter((n) => n !== 'Wall cabinet, saved')
    expect(options('Cabinet door style')).toEqual(['Shaker cabinet door (built in)', ...doors])
    expect(options('Hinge')).toEqual(['Concealed hinge, face frame, 1/2″ overlay (from the Hardware shelf, for the fit)', 'Concealed hinge, face frame, 1/2″ overlay', 'Concealed hinge, inset'])
    expect(options('Slide')).toEqual(['Side-mount slide, full extension (from the Hardware shelf)', 'Wooden runners', 'Side-mount slide, full extension', 'Undermount slide, full extension'])

    await user.selectOptions(combo('Cabinet door style'), 'Slab door')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { cabinet_door: 'lib_slab_door' } }))
    await user.selectOptions(combo('Hinge'), 'Concealed hinge, inset')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { hinge: 'lib_hw_hinge_inset' } }))
    await user.selectOptions(combo('Slide'), 'Wooden runners')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ drawers: { slide: 'runners' } }))
    await waitFor(() => expect(combo('Slide').selectedOptions[0].textContent).toBe('Wooden runners'))
    await user.selectOptions(combo('Cabinet door style'), 'Shaker cabinet door (built in)')
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ doors: { cabinet_door: null } }))
    expect(api.putHowIBuild).toHaveBeenCalledTimes(4)
  })

  // Left as it is, the hinge and the slide are the Hardware shelf's starters (final review I2 and M12):
  // the label names the entry, and says "(built in)" only when the shelf has none it can use. An entry
  // the sources take is never called one that can't be used.
  it('the default hinge and slide name the shelf entry, the built-in one only when it is gone, and none is falsely unusable', async () => {
    const { user, api } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), {
      path: '/settings',
      species: HARNESS_SHOP_SPECIES,
      shop: { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, cabinet_fit: 'inset', hinge: 'lib_OLDBUTT0001' } },
    })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })
    // The side-mount starter deleted from the shelf; a butt hinge stored by build 1 (no hinge figures:
    // the page doesn't offer it, but a cabinet's door takes it, as the server does).
    const butt = {
      id: 'lib_OLDBUTT0001', shelf: 'hardware', name: 'Old butt hinge', thumbnail: null, created_at: null, updated_at: null, starter_key: null,
      hardware_type: { name: 'Old butt hinge', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null } as unknown as HardwareType,
    }
    const listed = [...(await api.listLibrary()).filter((i) => i.id !== 'lib_hw_slide_side_full'), butt]
    api.listLibrary.mockImplementation(async (shelf?: string) => listed.filter((i) => !shelf || i.shelf === shelf))
    await user.click(pick('How I build'))
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    await waitFor(() => expect(combo('Slide').disabled).toBe(false))
    await waitFor(() => expect(combo('Hinge').disabled).toBe(false))

    expect(options('Slide')[0]).toBe('Side-mount slide, full extension (built in)')
    expect(options('Hinge')[0]).toBe('Concealed hinge, inset (from the Hardware shelf, for the fit)')
    expect(combo('Hinge').selectedOptions[0].textContent).toBe('Old butt hinge')
    expect(document.body.textContent).not.toContain("can't be used")
  })

  it('a choice the server refuses keeps the old one and says why', async () => {
    const { user, api } = await openShop()
    api.putHowIBuild.mockRejectedValueOnce(new Error("That isn't a slide on the Hardware shelf."))

    await user.selectOptions(combo('Slide'), 'Undermount slide, full extension')

    expect((await screen.findByRole('alert')).textContent).toBe("Not saved: That isn't a slide on the Hardware shelf.")
    expect(combo('Slide').selectedOptions[0].textContent).toBe('Side-mount slide, full extension (from the Hardware shelf)')
  })
})

describe('How I build: the links to it', () => {
  it('the nav has How I build', async () => {
    const { user, router } = renderScreen(makeEmptyModel('mdl_empty', 'Empty'), { path: '/settings' })
    await screen.findByRole('heading', { level: 1, name: 'Settings' })

    const nav = pick('How I build')
    expect(nav.previousElementSibling?.textContent).toBe('Models')
    expect(nav.nextElementSibling?.textContent).toBe('Hardware')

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

// The page and the designer start from the copy the app has and read the saved set again when they
// open, since it may have been changed in another tab (useHowIBuild's revalidate).
describe('How I build: opening the page or the designer reads the saved set again', () => {
  it('the page shows what the app had, then what the server has now', async () => {
    const pocket = starter('Three-panel door', { name: 'Pocket door' })
    const { user, api, router } = renderScreen(pocket)
    await screen.findByRole('heading', { level: 1, name: 'Pocket door' }, { timeout: 5000 })
    await waitFor(() => expect(api.getHowIBuild).toHaveBeenCalledTimes(1)) // the designer's read

    await api.putHowIBuild({ joints: { double_tenon_over: 9 } }) // another tab saves it
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Pocket door', expanded: false }))
    await user.click(await screen.findByRole('menuitem', { name: 'How I build' }))
    expect(router.state.location.pathname).toBe('/how-i-build')
    await screen.findByRole('heading', { level: 1, name: 'How I build' })

    await waitFor(() => expect(box('Double tenons over').value).toBe('9″'))
    expect(api.getHowIBuild).toHaveBeenCalledTimes(2)
  })

  it('the designer builds with what the server has now, not what the app had', async () => {
    const shaker = starter('Shaker cabinet door', { name: 'Shaker door' })
    const { user, api, router } = renderScreen(shaker, { path: '/how-i-build' })
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    await waitFor(() => expect(box('Double tenons over').disabled).toBe(false))
    expect(api.getHowIBuild).toHaveBeenCalledTimes(1)

    await api.putHowIBuild({ doors: { mullion_w: 1.5 } }) // another tab saves it
    await act(async () => {
      await router.navigate('/designer/mdl_shaker_cabinet_door')
    })
    await screen.findByRole('heading', { level: 1, name: 'Shaker door' }, { timeout: 5000 })
    await waitFor(() => expect(useModelStore.getState().loading).toBe(false))
    await waitFor(() => expect(api.getHowIBuild).toHaveBeenCalledTimes(2))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0)) // the newer set arrives
    })

    act(() => useScreenStore.getState().set({ pick: { part: 'brd_shaker_5' } }))
    await user.click(await screen.findByRole('button', { name: 'Add a mullion' }))
    expect(readDoor(useModelStore.getState().model!)!.nums.div_w_1).toBe(1.5)
    await waitFor(() => expect(useModelStore.getState().saving).toBe(false))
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

  // The designer and the page start from the copy they have and read again (stale while
  // revalidating), since the set may have been changed in another tab.
  describe('revalidating', () => {
    it('a reader that asks shows the copy it has at once, reads again, and every reader takes the newer one', async () => {
      const first = renderHook(() => useHowIBuild())
      await waitFor(() => expect(first.result.current.loading).toBe(false))
      expect(calls).toHaveLength(1)

      const newer = shopWith({ double_tenon_over: 9 })
      let release!: () => void
      answers.push(() => new Promise((resolve) => (release = () => resolve({ body: newer }))))
      const second = renderHook(() => useHowIBuild({ revalidate: true }))

      expect(second.result.current.shop).toEqual(SHOP_DEFAULTS) // what it has, with nothing to wait for
      expect(second.result.current.loading).toBe(false)
      await waitFor(() => expect(calls).toHaveLength(2))
      expect(second.result.current.shop).toEqual(SHOP_DEFAULTS) // still, while the read is on its way
      await act(async () => release())

      await waitFor(() => expect(second.result.current.shop).toEqual(newer))
      expect(first.result.current.shop).toEqual(newer)
      expect(second.result.current.error).toBeNull()
    })

    it('a reader that does not ask reads only when there is nothing yet', async () => {
      const first = renderHook(() => useHowIBuild())
      await waitFor(() => expect(first.result.current.loading).toBe(false))
      renderHook(() => useHowIBuild())
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(calls).toHaveLength(1)
    })

    it('two readers that ask together read once', async () => {
      renderHook(() => useHowIBuild({ revalidate: true }))
      const second = renderHook(() => useHowIBuild({ revalidate: true }))
      await waitFor(() => expect(second.result.current.loading).toBe(false))
      expect(calls).toHaveLength(1)
    })

    it('a read that fails keeps the copy and says nothing', async () => {
      const first = renderHook(() => useHowIBuild())
      await waitFor(() => expect(first.result.current.loading).toBe(false))
      answers.push(async () => ({ status: 500, body: { error: 'down' } }))
      const second = renderHook(() => useHowIBuild({ revalidate: true }))
      await waitFor(() => expect(calls).toHaveLength(2))
      await new Promise((resolve) => setTimeout(resolve, 20))

      expect(second.result.current.shop).toEqual(SHOP_DEFAULTS)
      expect(second.result.current.error).toBeNull()
      expect(second.result.current.loading).toBe(false)
    })

    it('a read that lands after a save does not overwrite it', async () => {
      const saved = shopWith({ double_tenon_over: 8 })
      let release!: () => void
      answers.push(() => new Promise((resolve) => (release = () => resolve({ body: SHOP_DEFAULTS })))) // a slow read, from before the save
      const { result } = renderHook(() => useHowIBuild())
      await waitFor(() => expect(calls).toHaveLength(1))

      answers.push(async () => ({ body: saved }))
      await act(async () => result.current.save({ joints: { double_tenon_over: 8 } }))
      expect(result.current.shop).toEqual(saved)

      await act(async () => release())
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(result.current.shop).toEqual(saved) // the older answer is left
      expect(result.current.loading).toBe(false)
      expect(result.current.error).toBeNull()
    })

    it('nor does one answered while a save is still on its way', async () => {
      const first = renderHook(() => useHowIBuild())
      await waitFor(() => expect(first.result.current.loading).toBe(false))
      const saved = shopWith({ double_tenon_over: 8 })
      let release!: () => void
      let releaseSave!: () => void
      answers.push(() => new Promise((resolve) => (release = () => resolve({ body: SHOP_DEFAULTS }))))
      answers.push(() => new Promise((resolve) => (releaseSave = () => resolve({ body: saved }))))
      const second = renderHook(() => useHowIBuild({ revalidate: true }))
      await waitFor(() => expect(calls).toHaveLength(2))

      let saving!: Promise<void>
      act(() => {
        saving = second.result.current.save({ joints: { double_tenon_over: 8 } })
      })
      await waitFor(() => expect(calls).toHaveLength(3))
      await act(async () => release()) // the read answers first, with the set as it was
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(second.result.current.shop).toEqual(SHOP_DEFAULTS)

      await act(async () => {
        releaseSave()
        await saving
      })
      expect(second.result.current.shop).toEqual(saved)
    })

    it('a first read answered while a save is on its way is left, and a save that then fails brings a new read', async () => {
      const later = shopWith({ divider_tenon_clear: 0.5 })
      let releaseRead!: () => void
      let failSave!: () => void
      answers.push(() => new Promise((resolve) => (releaseRead = () => resolve({ body: SHOP_DEFAULTS }))))
      answers.push(() => new Promise((resolve) => (failSave = () => resolve({ status: 400, body: { error: 'no' } }))))
      answers.push(async () => ({ body: later }))
      const { result } = renderHook(() => useHowIBuild())
      await waitFor(() => expect(calls).toHaveLength(1))

      let saving!: Promise<unknown>
      act(() => {
        saving = result.current.save({ joints: { double_tenon_over: -1 } }).catch(() => undefined)
      })
      await waitFor(() => expect(calls).toHaveLength(2))
      await act(async () => releaseRead())
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(result.current.loading).toBe(true) // the answer was left: the save may have changed the set

      await act(async () => {
        failSave()
        await saving
      })
      await waitFor(() => expect(result.current.shop).toEqual(later))
      expect(calls).toHaveLength(3)
      expect(result.current.loading).toBe(false)
    })

  })
})
