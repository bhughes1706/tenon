import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { blockById, buildStarter, builtInSources, isFaceFrame, seqIds, setCabinetWood, SHOP_DEFAULTS } from '@tenon/core'
import type { Block, Board, FrameBlock, Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readCabinet } from '../model/cabinet.js'
import { speciesOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import type { Pick } from '../screenStore.js'
import { change } from './fixtures.js'
import { renderScreen } from './harness.js'

// The cabinet's wood on screen (build 2a, Task 18b; plan D3): with nothing picked, the cabinet's card
// has a Wood select, and so does the face frame's card. Its value is the cabinet's wood (core's
// cabinetWoodOf, the face frame's left stile's), it offers the solid woods a door's Wood offers, and
// choosing one is core's setCabinetWood, one commit and one undo step. A phone has no select. On the
// 18″ base cabinet (B18: a drawer over a door), made from the Shaker cabinet door in white oak, so
// that cherry is a change.

const OAK = 'spc_white_oak'
const CHERRY = 'spc_black_cherry'
const WOOD_SUB = 'The face frame, the doors and the fronts. The case and the drawer boxes keep their own stock.'

const must = <T,>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

const store = () => useModelStore.getState()
const model = () => must(store().model)
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const heads = () => within(card()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const subs = () => [...card().querySelectorAll('.sub')].map((s) => s.textContent)
const woodSelect = () => within(card()).queryByRole('combobox', { name: 'Wood' }) as HTMLSelectElement | null
const alert = () => screen.queryByRole('alert')
const picked = (p: Pick) => act(() => useScreenStore.getState().set({ pick: p, noteEdit: false }))
const settled = () => waitFor(() => expect(store().saving).toBe(false))
const board = (m: Model, id: string): Board => must(m.boards.find((b) => b.id === id))
const frame = (m: Model, id: string): FrameBlock => {
  const b: Block = must(blockById(m, id))
  if (b.type !== 'frame') throw new Error('expected a frame')
  return b
}

// B18 made from the Shaker cabinet door in white oak (build 1's Wood select changed it), and its
// blocks: the face frame and the door.
function oakB18() {
  const sources = builtInSources(SHOP_DEFAULTS)
  const oakDoor = change(sources.door, speciesOps(sources.door, OAK))
  const m = buildStarter('base_drawer_door', SHOP_DEFAULTS, { ...sources, door: oakDoor }).doc
  const cab = must(readCabinet(m))
  return { m, ff: cab.faceFrameId, door: must(cab.blocks.find((b) => b.words === 'Door, lower')).id }
}

async function open(m: Model) {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: m.name }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  return harness
}

// The Wood select once the solid woods have come and the edits can be made.
async function wood(): Promise<HTMLSelectElement> {
  const select = (await within(card()).findByRole('combobox', { name: 'Wood' })) as HTMLSelectElement
  await waitFor(() => expect([...select.options].map((o) => o.textContent)).toEqual(['White Oak', 'Black Cherry']))
  await waitFor(() => expect(select.disabled).toBe(false))
  return select
}

// matchMedia as a phone answers it: the phone's width matches, and nothing else does.
function phone() {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(max-width: 767px)',
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("the cabinet's wood", () => {
  it("the cabinet's card shows Wood with the face frame's species, and choosing cherry re-woods the door's stiles in one undo step", async () => {
    const { m, door } = oakB18()
    const { api, user } = await open(m)
    expect(title()).toBe(m.name)
    expect(heads()).toEqual(['Wood'])
    const select = await wood()
    expect(select.value).toBe(OAK)
    expect(subs()).toEqual(['18″ × 34 1/2″ × 24″', WOOD_SUB])

    const before = model()
    const steps = store().undoStack.length
    await user.selectOptions(select, 'Black Cherry')
    await settled()
    expect(alert()).toBeNull()
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(api.applyModelOps).toHaveBeenCalledWith(m.id, expect.any(Number), setCabinetWood(before, CHERRY, seqIds('screen')))
    expect(store().undoStack).toHaveLength(steps + 1)
    const { stile_l, stile_r } = frame(model(), door).parts
    expect([board(model(), stile_l).species, board(model(), stile_r).species]).toEqual([CHERRY, CHERRY])
    expect(must(woodSelect()).value).toBe(CHERRY)
    expect(subs()).toEqual(['18″ × 34 1/2″ × 24″', WOOD_SUB]) // nothing locked: nothing more to say

    await act(() => store().undo())
    expect([board(model(), stile_l).species, board(model(), stile_r).species]).toEqual([OAK, OAK])
    expect(must(woodSelect()).value).toBe(OAK)
  })

  it('FaceFrameCard shows the same select', async () => {
    const { m, ff } = oakB18()
    const { user } = await open(m)
    await picked({ block: ff })
    expect(title()).toBe('Face frame')
    expect(heads()).toContain('Wood')
    const select = await wood()
    expect(select.value).toBe(OAK)
    expect(subs()).toContain(WOOD_SUB)

    await user.selectOptions(select, 'Black Cherry')
    await settled()
    expect(alert()).toBeNull()
    expect(board(model(), frame(model(), ff).parts.stile_l).species).toBe(CHERRY)
    expect(title()).toBe('Face frame')
    expect(must(woodSelect()).value).toBe(CHERRY)
  })

  it('a locked part keeps its wood, and the card says so', async () => {
    const { m: oak, ff } = oakB18()
    const rail = frame(oak, ff).parts.rail_top
    const m = change(oak, [{ op: 'update_board', id: rail, patch: { locked: true } }])
    const { user } = await open(m)
    expect(subs()).toEqual(['18″ × 34 1/2″ × 24″', WOOD_SUB])

    await user.selectOptions(await wood(), 'Black Cherry')
    await settled()
    expect(alert()).toBeNull()
    expect(board(model(), rail).species).toBe(OAK)
    expect(board(model(), frame(model(), ff).parts.rail_bottom).species).toBe(CHERRY)
    expect(subs()).toEqual(['18″ × 34 1/2″ × 24″', WOOD_SUB, 'Locked, so it keeps its own wood: Top rail · Face frame.'])
  })

  it('on the phone there is no Wood select', async () => {
    phone()
    const { m, ff } = oakB18()
    await open(m)
    expect(screen.queryByRole('complementary', { name: 'Your numbers' })).toBeNull() // a phone: no numbers column
    expect(title()).toBe(m.name)
    expect(woodSelect()).toBeNull()
    expect(heads()).not.toContain('Wood')
    expect(subs()).not.toContain(WOOD_SUB)

    await picked({ block: ff })
    expect(title()).toBe('Face frame')
    expect(woodSelect()).toBeNull()
    expect(heads()).not.toContain('Wood')
    expect(isFaceFrame(must(blockById(model(), ff)))).toBe(true)
  })
})
