import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { removeSplit, sameInSiblings, seqIds, setDividerPosition, setSplitSpacing, SHOP_DEFAULTS, spaceEvenly, splitSection } from '@tenon/core'
import type { FrameBlock, Model, ShopDefaults } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { dividerCentre, ROW_NOTE, splitsInside } from '../model/dividers.js'
import { jointKindOps, midRailCount, midRailsOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { openJoint } from '../ui/transitions.js'
import { REMOTE_TOAST } from '../ui/useCommit.js'
import { change, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// Dividing a panel and the divider card (build 1, door layouts, Task 16; door design §5.3, §5.6):
// the panel's "Divide this panel", the card of a mullion or middle rail a split made (how many,
// width, spacing, joint, the same in the other panels, remove), and the numbers column's
// "Middle rails" when its rails are not evenly spaced. On the Shaker cabinet door (15 × 30, one
// panel) and the pocket door (42 × 80, two middle rails, three panels).

const SHAKER = 'mdl_shaker_cabinet_door'
const SHAKER_BLOCK = 'blk_shaker_1'
const SHAKER_ROOT = 'sec_shaker_1'
const POCKET = 'mdl_three_panel_door'
const POCKET_BLOCK = 'blk_three_panel_1'
const POCKET_ROOT = 'sec_three_panel_1'
const LOCK = 'brd_three_panel_6' // the lower middle rail: the "Lock rail" on this passage-size door
const INTER = 'brd_three_panel_7'
const TOP_PANEL = 'brd_three_panel_10'
const REMOVED = 'Removed: undo brings it back.'

const shaker = (): Model => starter('Shaker cabinet door', { name: 'Shaker door' })
const pocket = (): Model => starter('Three-panel door', { name: 'Pocket door' })
const ids = (tag: string) => seqIds(tag)

// The Shaker door split by one mullion, made the way the screen makes it.
const withMullion = (): Model => change(shaker(), splitSection(shaker(), SHAKER_BLOCK, SHAKER_ROOT, 'mullions', 1, SHOP_DEFAULTS, ids('m')))
// The pocket door with a mullion in each of its three panels (layout B).
function layoutB(): Model {
  const one = change(pocket(), splitSection(pocket(), POCKET_BLOCK, 'sec_three_panel_4', 'mullions', 1, SHOP_DEFAULTS, ids('a')))
  return change(one, sameInSiblings(one, POCKET_BLOCK, 'sec_three_panel_4', SHOP_DEFAULTS, ids('b')))
}
// The pocket door with the lower middle rail set 30″ from the bottom: a lock rail with the other
// rail nested in the section above it.
const lockSet = (): Model => change(pocket(), setDividerPosition(pocket(), POCKET_BLOCK, LOCK, 30, SHOP_DEFAULTS, ids('s')))

const frameSplit = (m: Model) => (m.blocks.find((b) => b.id === POCKET_BLOCK) as FrameBlock).root.split!
const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = (): Door => readDoor(model())!
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const heads = () => within(card()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const lines = () => [...card().querySelectorAll('.place, .cnote')].map((p) => p.textContent)
const button = (name: string | RegExp) => within(card()).getByRole('button', { name })
const noButton = (name: string | RegExp) => expect(within(card()).queryByRole('button', { name })).toBeNull()
const pick = (id: string | null) => act(() => screenState().set({ pick: id ? { part: id } : null, noteEdit: false }))
const mullions = () => door().groups.filter((g) => g.dir === 'mullions').flatMap((g) => g.ids)
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
const settled = () => waitFor(() => expect(store().saving).toBe(false))
// What a layout is, for comparing one before and after an undo: its parts and numbers, whatever order
// they are listed in (an undo adds back to the end of a list), with no rev and nothing else.
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
const shape = (m: Model) => ({
  boards: byId(m.boards),
  joints: byId(m.joints),
  openings: byId(m.openings),
  blocks: byId(m.blocks),
  numbers: [...(m.piece?.numbers ?? [])].sort((p, q) => p.name.localeCompare(q.name)),
  hardware: byId(m.hardware),
})
const centreX = (id: string) => {
  const box = door().partById[id].box
  return (box.min[0] + box.max[0]) / 2
}

async function open(m: Model, heading: string) {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name: heading })
  return harness
}

afterEach(() => vi.restoreAllMocks())

describe('Divide this panel', () => {
  it('Add a mullion on the Shaker panel makes two panels and a mullion card', async () => {
    const { user, api } = await open(shaker(), 'Shaker door')
    await pick('brd_shaker_5')
    expect(heads()[0]).toBe('Divide this panel')
    await user.click(button('Add a mullion'))

    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(door().panels).toHaveLength(2)
    expect(mullions()).toHaveLength(1)
    expect(screenState().pick).toBeNull() // the panel it divided is gone
    await pick(mullions()[0])
    expect(title()).toBe('Mullion')
    expect(within(card()).getByRole('group', { name: 'Mullions here, 1' })).toBeTruthy()
    expect(within(card()).getByText('Mullions here')).toBeTruthy()
    expect(button('Mullion width, 2 1/4″. Click to change.')).toBeTruthy()
    expect(within(card()).getByText('Every mullion here')).toBeTruthy()
    noNaN()
    await settled()
  })

  it('Add a rail makes a middle rail and its card says Middle rails here', async () => {
    const { user } = await open(shaker(), 'Shaker door')
    await pick('brd_shaker_5')
    await user.click(button('Add a rail'))
    const group = door().groups.find((g) => g.which === 'divider')!
    expect(group.dir).toBe('rails')
    expect(door().panels).toHaveLength(2)
    await pick(group.ids[0])
    expect(title()).toBe('Middle rail')
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 1' })).toBeTruthy()
    expect(within(card()).getByText('Every middle rail here')).toBeTruthy()
    expect(button('One fewer middle rail here')).toBeTruthy()
    expect(button('One more middle rail here')).toBeTruthy()
    await settled()
  })

  it('new parts start from How I build: the shop’s mullion width', async () => {
    const shop = { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, mullion_w: 1.5 } }
    const { user, api } = renderScreen(shaker(), { shop })
    await screen.findByRole('heading', { level: 1, name: 'Shaker door' }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    await within(side()).findByRole('heading', { level: 2, name: 'Shaker door' })
    await waitFor(() => expect(api.getHowIBuild).toHaveBeenCalled())
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0)) // the shop's defaults arrive
    })
    await pick('brd_shaker_5')
    await user.click(button('Add a mullion'))
    expect(door().nums.div_w_1).toBe(1.5)
    await settled()
  })
})

describe('the count: − and +', () => {
  it('+ makes three panels; − back to one panel', async () => {
    const { user } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    expect(door().panels).toHaveLength(2)

    await user.click(button('One more mullion here'))
    expect(door().panels).toHaveLength(3)
    expect(mullions()).toHaveLength(2)
    expect(within(card()).getByRole('group', { name: 'Mullions here, 2' })).toBeTruthy()
    expect(screenState().pick).toEqual({ part: mullions()[0] })

    await user.click(button('One fewer mullion here'))
    await user.click(button('One fewer mullion here'))
    expect(door().panels).toHaveLength(1)
    expect(mullions()).toHaveLength(0)
    expect(screenState().pick).toBeNull() // the picked mullion is gone
    expect(title()).toBe('Shaker door')
    await waitFor(() => expect(screenState().toast?.msg).toBe(REMOVED))
    noNaN()
    await settled()
  })

  it('five mullions in the Shaker door is refused: Not changed, door unchanged', async () => {
    const { user, api } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    for (let n = 2; n <= 4; n++) await user.click(button('One more mullion here'))
    expect(mullions()).toHaveLength(4)
    await settled()
    const before = model()
    const posts = api.applyModelOps.mock.calls.length

    await user.click(button('One more mullion here'))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/^Not changed\. There isn't room for 5 × 2 1\/4″/)
    expect(model()).toBe(before)
    expect(mullions()).toHaveLength(4)
    expect(api.applyModelOps.mock.calls).toHaveLength(posts)
    expect(within(card()).getByRole('group', { name: 'Mullions here, 4' })).toBeTruthy()
    noNaN()
  })

  it('− warns first when it would take a divided section with it', async () => {
    const { user } = await open(layoutB(), 'Pocket door')
    await pick(INTER)
    expect(lines()).toContain('− also removes the split in the middle panel.')
    await user.click(button('One fewer middle rail here'))
    // the middle row (with its mullion) went, and the top row moved down
    expect(door().groups.filter((g) => g.dir === 'mullions')).toHaveLength(2)
    expect(door().groups.find((g) => g.key === POCKET_ROOT)!.ids).toHaveLength(1)
    await settled()
  })

  it('an evenly spaced split with nothing divided inside has no such line', async () => {
    await open(pocket(), 'Pocket door')
    await pick(INTER)
    expect(lines().some((l) => l?.startsWith('−'))).toBe(false)
  })
})

describe('spacing', () => {
  it('Set, then type 10 1/2: the mullion’s centre moves; Space evenly again centres it', async () => {
    const { user } = await open(withMullion(), 'Shaker door')
    const id = mullions()[0]
    await pick(id)
    const boxes = (m: Model) => m.boards.map((b) => [b.id, JSON.stringify(readDoor(m)!.partById[b.id].box)])
    const before = boxes(model())
    expect(button('Even').getAttribute('aria-pressed')).toBe('true')

    await user.click(button('Set'))
    expect(button('Set').getAttribute('aria-pressed')).toBe('true')
    expect(boxes(model())).toEqual(before) // set where it is: nothing moves
    expect(within(card()).getByText('Centre, from the left of the door')).toBeTruthy()
    // a divider set to a position has no count to show or step: only Space evenly again
    noButton('One more mullion here')
    noButton('One fewer mullion here')
    expect(within(card()).queryByRole('group', { name: /^Mullions here/ })).toBeNull()
    expect(within(card()).queryByText('Mullions here')).toBeNull()
    expect(button('Space evenly again')).toBeTruthy()

    await user.click(button('Mullion, centre from the left, 7 1/2″. Click to change.'))
    expect(screenState().editing).toEqual({ key: expect.stringMatching(/^pos_\d+$/), src: 'card' })
    const box = within(card()).getByRole('textbox', { name: 'Mullion, centre from the left' })
    await user.clear(box)
    await user.paste('10 1/2')
    await user.keyboard('{Enter}')
    expect(centreX(id)).toBeCloseTo(10.5, 6)
    expect(button('Mullion, centre from the left, 10 1/2″. Click to change.')).toBeTruthy()

    await user.click(button('Space evenly again'))
    expect(centreX(id)).toBeCloseTo(7.5, 6)
    expect(button('Even').getAttribute('aria-pressed')).toBe('true')
    expect(button('Set').getAttribute('aria-pressed')).toBe('false')
    expect(model().piece!.numbers.some((n) => n.name.startsWith('pos_'))).toBe(false) // its position number went with it
    noNaN()
    await settled()
  })

  it('Even in the Spacing choice does what Space evenly again does', async () => {
    const { user } = await open(withMullion(), 'Shaker door')
    const id = mullions()[0]
    await pick(id)
    await user.click(button('Set'))
    await user.click(button('Mullion, centre from the left, 7 1/2″. Click to change.'))
    await user.clear(within(card()).getByRole('textbox', { name: 'Mullion, centre from the left' }))
    await user.paste('9')
    await user.keyboard('{Enter}')
    expect(centreX(id)).toBeCloseTo(9, 6)
    await user.click(button('Even'))
    expect(centreX(id)).toBeCloseTo(7.5, 6)
    await settled()
  })

  it('a rail set in a split: Set shows the centre from the bottom, in the rail’s own words', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(INTER)
    await user.click(button('Set'))
    expect(within(card()).getByText('Centre, from the bottom of the door')).toBeTruthy()
    expect(within(card()).getByRole('button', { name: /^Intermediate rail, centre from the bottom, .* Click to change\.$/ })).toBeTruthy()
    await settled()
  })

  it('the width chip types the split’s width in the card', async () => {
    const { user } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    await user.click(button('Mullion width, 2 1/4″. Click to change.'))
    expect(screenState().editing).toEqual({ key: 'div_w_1', src: 'card' })
    const box = within(card()).getByRole('textbox', { name: 'Mullion width' })
    await user.clear(box)
    await user.paste('1 1/2')
    await user.keyboard('{Enter}')
    expect(door().nums.div_w_1).toBe(1.5)
    expect(button('Mullion width, 1 1/2″. Click to change.')).toBeTruthy()
    await settled()
  })

  it('a width of 0 is refused in words, before anything is sent', async () => {
    const { user, api } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    await user.click(button('Mullion width, 2 1/4″. Click to change.'))
    await user.clear(within(card()).getByRole('textbox', { name: 'Mullion width' }))
    await user.paste('0')
    await user.keyboard('{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Not changed. Mullion width has to be more than 0.OK')
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })
})

describe('the same in the other panels', () => {
  it('Do the same in the other 2 panels makes layout B', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(TOP_PANEL)
    await user.click(button('Add a mullion'))
    expect(door().panels).toHaveLength(4)
    await pick(mullions()[0])
    await user.click(button('Do the same in the other 2 panels'))

    expect(door().panels).toHaveLength(6)
    expect(door().groups.filter((g) => g.dir === 'mullions')).toHaveLength(3)
    noButton(/^Do the same/) // nothing is left to match
    await settled()
  })

  it('says the other panel when there is one', async () => {
    // The two-side door's mullion is in the root: its panels have no row to match. A rail in the
    // left panel of the two-over-one door has one other panel to its row.
    const base = starter('Two panels side by side', { name: 'Two side' })
    const split = change(base, splitSection(base, 'blk_two_side_1', 'sec_two_side_2', 'rails', 1, SHOP_DEFAULTS, ids('r')))
    await open(split, 'Two side')
    await pick(readDoor(model())!.groups.find((g) => g.dir === 'rails' && g.which === 'divider')!.ids[0])
    expect(button('Do the same in the other panel')).toBeTruthy()
  })

  it('the remove button names the splits inside: Remove these 2 middle rails and the splits inside', async () => {
    await open(layoutB(), 'Pocket door')
    await pick(INTER)
    expect(button('Remove these 2 middle rails and the splits inside')).toBeTruthy()
  })

  it('a mullion with nothing divided inside reads Remove this mullion', async () => {
    await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    expect(button('Remove this mullion')).toBeTruthy()
  })

  it('names the one split inside by where it is', async () => {
    // the pocket door's top panel split by two mullions, and the middle panel of that row by a rail
    const base = change(pocket(), splitSection(pocket(), POCKET_BLOCK, 'sec_three_panel_4', 'mullions', 2, SHOP_DEFAULTS, ids('a')))
    const block = readDoor(base)!.block
    if (block.type !== 'frame') throw new Error('not a frame')
    const row = block.root.split!.sections[2].split!
    const next = change(base, splitSection(base, POCKET_BLOCK, row.sections[1].id, 'rails', 1, SHOP_DEFAULTS, ids('b')))
    await open(next, 'Pocket door')
    await pick(readDoor(model())!.groups.find((g) => g.dir === 'mullions')!.ids[0])
    expect(button("Remove these 2 mullions and the split in the top section's middle panel")).toBeTruthy()
    // two mullions: − takes the middle section, and the split in it, away
    expect(lines()).toContain("− also removes the split in the top section's middle panel.")
  })

  it('on the pocket door with the lock rail set, the words are dropped, never doubled', async () => {
    await open(lockSet(), 'Pocket door')
    await pick(LOCK)
    expect(title()).toBe('Lock rail')
    expect(button('Remove this middle rail and the split in that panel')).toBeTruthy()
    expect(card().textContent).not.toMatch(/ {2}|the {2}panel/)
    // the other rail's split is nested in the lock rail's second section, and has nothing in it
    await pick(INTER)
    expect(button('Remove this middle rail')).toBeTruthy()
  })
})

describe('what the words say', () => {
  it('a split nested in its row has no words of its own: that panel', () => {
    const block = readDoor(lockSet())!.block
    if (block.type !== 'frame') throw new Error('not a frame')
    const nested = block.root.split!.sections[1]
    expect(splitsInside(block, [nested])).toBe('the split in that panel')
  })

  it('one split is named by its place, several are "the splits inside", none is nothing', () => {
    const block = readDoor(layoutB())!.block
    if (block.type !== 'frame') throw new Error('not a frame')
    const [bottom, middle, top] = block.root.split!.sections
    expect(splitsInside(block, [])).toBeNull()
    expect(splitsInside(block, [middle])).toBe('the split in the middle panel')
    expect(splitsInside(block, [bottom, top])).toBe('the splits inside')
  })

  it('a divider’s centre is where its board is, from the bottom or the left', () => {
    const m = withMullion()
    expect(dividerCentre(m, mullionOf(m), 'mullions')).toBeCloseTo(7.5, 6)
    const p = pocket()
    expect(dividerCentre(p, INTER, 'rails')!).toBeGreaterThan(dividerCentre(p, LOCK, 'rails')!)
  })
})

function mullionOf(m: Model): string {
  return readDoor(m)!.groups.find((g) => g.dir === 'mullions')!.ids[0]
}

describe('the joint', () => {
  it('Stub tenon on a mullion changes both ends, one batch, and opens no close-up', async () => {
    const { user, api } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    expect(heads()).toContain('Joint')
    noButton('See this joint up close') // the close-up is of a rail into a stile
    const group = door().groups.find((g) => g.dir === 'mullions')!
    const before = group.kind
    expect(before).not.toBe('mt')
    await user.click(within(card()).getByRole('button', { name: /^Tenon Adds/ }))

    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    expect(door().groups.find((g) => g.dir === 'mullions')!.kind).toBe('mt')
    expect(screenState().joint).toBeNull()
    expect(screenState().pick).toEqual({ part: mullions()[0] })
    await settled()
  })

  it('on a middle rail it opens the joint up close, as the rail card did', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(INTER)
    expect(heads()).toEqual(['Joint'])
    await user.click(within(card()).getByRole('button', { name: /^Stub tenon Adds/ }))
    expect(screenState().joint?.key).toBe(POCKET_ROOT)
    await settled()
  })
})

describe('remove', () => {
  it('Remove these N middle rails puts the one panel back, with the toast', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(INTER)
    await user.click(button('Remove these 2 middle rails'))
    expect(door().panels).toHaveLength(1)
    expect(door().groups.some((g) => g.which === 'divider')).toBe(false)
    expect(screenState().pick).toBeNull()
    expect(title()).toBe('Pocket door')
    await waitFor(() => expect(screenState().toast?.msg).toBe(REMOVED))
    noNaN()
    await settled()
  })
})

describe('Claude changes the layout while a part is picked', () => {
  it('Claude removes the picked mullion: the card closes and the changed toast shows', async () => {
    const { api } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    expect(title()).toBe('Mullion')
    await api.serverEdit(removeSplit(api.docs.get(SHAKER)!, SHAKER_BLOCK, SHAKER_ROOT, SHOP_DEFAULTS, ids('t')))

    expect(screenState().pick).toBeNull()
    expect(title()).toBe('Shaker door')
    expect(screenState().toast?.msg).toBe(REMOTE_TOAST)
    noNaN()
  })

  it('Claude removes the picked rail with its close-up open: both close', async () => {
    const { api } = await open(pocket(), 'Pocket door')
    await pick(INTER)
    act(() => openJoint(POCKET_ROOT))
    expect(screenState().joint?.key).toBe(POCKET_ROOT)
    await api.serverEdit(removeSplit(api.docs.get(POCKET)!, POCKET_BLOCK, POCKET_ROOT, SHOP_DEFAULTS, ids('t')))

    expect(screenState().pick).toBeNull()
    expect(screenState().joint).toBeNull()
    expect(title()).toBe('Pocket door')
    expect(screenState().toast?.msg).toBe(REMOTE_TOAST)
  })
})

describe('a phone reads the layout and changes nothing', () => {
  it('no Divide, no divider controls', async () => {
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
    await open(layoutB(), 'Pocket door')
    await pick(door().panels[2])
    expect(heads()).toEqual([])
    expect(within(card()).queryByText('Divide this panel')).toBeNull()
    noButton('Add a mullion')
    noButton('Add a rail')

    await pick(mullions()[0])
    expect(title()).toBe('Mullion, bottom section')
    expect(within(card()).queryByText('Mullions here')).toBeNull()
    expect(within(card()).queryAllByRole('button').map((b) => b.textContent)).toEqual(['Show the whole door'])
    expect(heads()).toEqual([])
  })
})

describe('one undo after each edit restores the drawing', () => {
  async function undoes(m: Model, heading: string, from: string | null, run: (user: Awaited<ReturnType<typeof open>>['user']) => Promise<void>) {
    const { user } = await open(m, heading)
    await pick(from)
    const before = shape(model())
    const steps = store().undoStack.length
    await run(user)
    await settled()
    expect(store().undoStack).toHaveLength(steps + 1)
    expect(shape(model())).not.toEqual(before)
    await act(async () => {
      await store().undo()
    })
    expect(shape(model())).toEqual(before)
  }

  it('Add a mullion', async () => {
    await undoes(shaker(), 'Shaker door', 'brd_shaker_5', (user) => user.click(button('Add a mullion')))
  })
  it('Add a rail', async () => {
    await undoes(shaker(), 'Shaker door', 'brd_shaker_5', (user) => user.click(button('Add a rail')))
  })
  it('+', async () => {
    const m = withMullion()
    await undoes(m, 'Shaker door', mullionOf(m), (user) => user.click(button('One more mullion here')))
  })
  it('−', async () => {
    const m = withMullion() // one mullion: − takes the split away
    await undoes(m, 'Shaker door', mullionOf(m), (user) => user.click(button('One fewer mullion here')))
  })
  it('Set', async () => {
    const m = withMullion()
    await undoes(m, 'Shaker door', mullionOf(m), (user) => user.click(button('Set')))
  })
  it('Space evenly again', async () => {
    const m = lockSet()
    await undoes(m, 'Pocket door', LOCK, (user) => user.click(button('Space evenly again')))
  })
  it('a typed width', async () => {
    const m = withMullion()
    await undoes(m, 'Shaker door', mullionOf(m), async (user) => {
      await user.click(button('Mullion width, 2 1/4″. Click to change.'))
      await user.clear(within(card()).getByRole('textbox', { name: 'Mullion width' }))
      await user.paste('1 1/2')
      await user.keyboard('{Enter}')
    })
  })
  it('a joint', async () => {
    const m = withMullion()
    await undoes(m, 'Shaker door', mullionOf(m), (user) => user.click(within(card()).getByRole('button', { name: /^Tenon Adds/ })))
  })
  it('Do the same in the other panels', async () => {
    const base = change(pocket(), splitSection(pocket(), POCKET_BLOCK, 'sec_three_panel_4', 'mullions', 1, SHOP_DEFAULTS, ids('a')))
    await undoes(base, 'Pocket door', mullionOf(base), (user) => user.click(button('Do the same in the other 2 panels')))
  })
  it('Remove', async () => {
    const m = layoutB()
    await undoes(m, 'Pocket door', INTER, (user) => user.click(button(/^Remove these 2 middle rails/)))
  })
})

describe('names follow the layout in the same batch', () => {
  it('a door made shorter renames its lock and intermediate rails, in the one undo step', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    expect(door().partById[LOCK].name).toBe('Lock rail')
    const steps = store().undoStack.length
    await user.click(within(column()).getByRole('button', { name: /^Height, 80″/ }))
    await user.clear(within(column()).getByRole('textbox', { name: 'Height' }))
    await user.paste('50')
    await user.keyboard('{Enter}')
    await settled()

    expect(door().partById[LOCK].name).toBe('Middle rail 2')
    expect(door().partById[INTER].name).toBe('Middle rail 1')
    expect(store().undoStack).toHaveLength(steps + 1)
    await act(async () => {
      await store().undo()
    })
    expect(door().partById[LOCK].name).toBe('Lock rail')
    expect(door().size[1]).toBe(80)
  })

  it('a layout edit’s batch carries each rename once', async () => {
    const { user, api } = await open(shaker(), 'Shaker door')
    await pick('brd_shaker_5')
    await user.click(button('Add a mullion'))
    const ops = api.applyModelOps.mock.calls[0][2] as { op: string; id?: string; patch?: { name?: string } }[]
    const renames = ops.filter((o) => o.op === 'update_board' && o.patch?.name !== undefined).map((o) => o.id)
    expect(new Set(renames).size).toBe(renames.length)
    await settled()
  })
})

describe('the numbers column: Middle rails when its rails are not evenly spaced', () => {
  const row = () => within(column()).getByText('Middle rails', { selector: '.nlab' }).closest('.nrow') as HTMLElement
  const noteLines = () => [...column().querySelectorAll('.nnote')].map((n) => n.textContent)

  it('a lock rail set: the count with no − or +, and Space evenly again', async () => {
    const { user } = await open(lockSet(), 'Pocket door')
    expect(within(row()).queryByRole('button', { name: 'One fewer middle rail' })).toBeNull()
    expect(within(row()).queryByRole('button', { name: 'One more middle rail' })).toBeNull()
    expect(within(row()).queryByRole('button', { name: /^Middle rails, .*Click to change\.$/ })).toBeNull() // typing it would do nothing either
    expect(row().querySelector('.chip')!.textContent).toBe('2') // the lock rail and the rail nested in the section above it
    await user.click(within(row()).getByRole('button', { name: 'Space evenly again' }))
    await settled()
    // spaced evenly again: the door's two rails are one even split, with + and −
    expect(door().groups.find((g) => g.key === POCKET_ROOT)!.ids).toEqual([LOCK, INTER])
    expect(within(row()).getByRole('button', { name: 'One more middle rail' })).toBeTruthy()
    expect(within(row()).queryByRole('button', { name: 'Space evenly again' })).toBeNull()
  })

  it('the six-panel door’s lock rail is the same', async () => {
    await open(starter('Six-panel door', { name: 'Six-panel' }), 'Six-panel')
    expect(within(row()).queryByRole('button', { name: 'One more middle rail' })).toBeNull()
    expect(within(row()).getByRole('button', { name: 'Space evenly again' })).toBeTruthy()
  })

  it('rails spaced by their opening sizes: the count, and why there is no − or +', async () => {
    const doc = pocket()
    const opened = change(doc, setSplitSpacing(doc, POCKET_BLOCK, POCKET_ROOT, { kind: 'openings', sizes: [18, 18], from: 'min' }))
    await open(opened, 'Pocket door')
    expect(within(row()).queryByRole('button', { name: 'One more middle rail' })).toBeNull()
    expect(within(row()).queryByRole('button', { name: 'Space evenly again' })).toBeNull()
    expect(row().querySelector('.chip')!.textContent).toBe('2')
    expect(noteLines()).toContain('Spacing set by opening sizes')
  })

  it('a refused Space evenly again shows the engine’s words, and the door stays as it was', async () => {
    // the lock rail set at 30, the other rail set at 41: spaced evenly the lock rail would land at 40, on top of it
    const base = lockSet()
    const frieze = change(base, setDividerPosition(base, POCKET_BLOCK, INTER, 41, SHOP_DEFAULTS, ids('f')))
    const { user, api } = await open(frieze, 'Pocket door')
    const before = model()
    await user.click(within(row()).getByRole('button', { name: 'Space evenly again' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/^Not changed\. Panel, middle section can't fill its opening\./)
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('the same on the lock rail’s own card', async () => {
    const base = lockSet()
    const frieze = change(base, setDividerPosition(base, POCKET_BLOCK, INTER, 41, SHOP_DEFAULTS, ids('f')))
    const { user } = await open(frieze, 'Pocket door')
    await pick(LOCK)
    const before = model()
    await user.click(button('Space evenly again'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Not changed\. Panel, middle section can't fill its opening\./)
    expect(model()).toBe(before)
  })
})

describe('rails spaced by their opening sizes', () => {
  it('the card shows the count as text, and says why there is no − or +', async () => {
    const doc = pocket()
    const opened = change(doc, setSplitSpacing(doc, POCKET_BLOCK, POCKET_ROOT, { kind: 'openings', sizes: [18, 18], from: 'min' }))
    await open(opened, 'Pocket door')
    await pick(INTER)
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 2' })).toBeTruthy()
    noButton('One fewer middle rail here')
    noButton('One more middle rail here')
    expect(lines()).toContain('Spacing set by opening sizes')
    expect(within(card()).queryByRole('group', { name: 'Spacing' })).toBeNull() // there is no Even or Set to choose
  })
})

// ── R44: the column keeps the door-wide numbers ─────────────────────────────

// The pocket door with a mullion in its top panel: it has its own width and divider tenon length.
const topMullion = (): Model => change(pocket(), splitSection(pocket(), POCKET_BLOCK, 'sec_three_panel_4', 'mullions', 1, SHOP_DEFAULTS, ids('t')))
const SPLIT_OWNED_ROWS = '[id^="lab-div_w_"], [id^="lab-div_tenon_"], [id^="lab-pos_"]'

describe('the numbers column: a split’s own numbers live on its divider’s card', () => {
  const labels = () => [...column().querySelectorAll('.nlab')].map((n) => n.textContent)

  it('a mullion’s width and tenon length are not in the column, the door-wide ones are', async () => {
    const m = topMullion()
    expect(m.piece!.numbers.map((n) => n.name)).toEqual(expect.arrayContaining(['div_w_1', 'div_tenon_1']))
    await open(m, 'Pocket door')
    expect(column().querySelector(SPLIT_OWNED_ROWS)).toBeNull()
    expect(labels()).toEqual(expect.arrayContaining(['Stile width', 'Middle rail width', 'Tenon length', 'Tenon thickness']))
    expect(labels().some((l) => /top section/.test(l!))).toBe(false)
  })

  it('a rail’s own width, made with its split, is not in the column either', async () => {
    const m = change(pocket(), splitSection(pocket(), POCKET_BLOCK, 'sec_three_panel_4', 'rails', 1, SHOP_DEFAULTS, ids('r')))
    await open(m, 'Pocket door')
    expect(column().querySelector(SPLIT_OWNED_ROWS)).toBeNull()
    expect(column().querySelector('[id="lab-mid_rail_w"]')).not.toBeNull() // the door-wide middle rail width stays
  })

  it('the position of a divider set at one is not in the column', async () => {
    const { user } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    await user.click(within(card()).getByRole('button', { name: 'Set' }))
    await settled()
    expect(Object.keys(door().nums).some((k) => /^pos_/.test(k))).toBe(true)
    expect(column().querySelector(SPLIT_OWNED_ROWS)).toBeNull()
  })

  it('a refusal about a split’s number still goes with it when Claude takes the split away', async () => {
    const { user, api } = await open(withMullion(), 'Shaker door')
    await pick(mullions()[0])
    await user.click(button('Mullion width, 2 1/4″. Click to change.'))
    await user.clear(within(card()).getByRole('textbox', { name: 'Mullion width' }))
    await user.paste('0')
    await user.keyboard('{Enter}')
    await screen.findByRole('alert')
    await api.serverEdit(removeSplit(api.docs.get(SHAKER)!, SHAKER_BLOCK, SHAKER_ROOT, SHOP_DEFAULTS, ids('x')))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})

describe('the divider card: the tenon length', () => {
  it('a mullion with a tenon has a Tenon chip on its Joint row, and typing it is one batch', async () => {
    const { user, api } = await open(topMullion(), 'Pocket door')
    const mullion = door().groups.find((g) => g.dir === 'mullions')!.ids[0]
    await pick(mullion)
    expect(heads()).toContain('Joint')
    expect(within(card()).getByText('Tenon', { selector: '.clab' })).toBeTruthy()
    const was = door().nums.div_tenon_1
    expect(was).toBeGreaterThan(2)
    await user.click(button(/^Divider tenon length, top section, .*Click to change\.$/))
    expect(screenState().editing).toEqual({ key: 'div_tenon_1', src: 'card' })
    const box = within(card()).getByRole('textbox', { name: 'Divider tenon length, top section' })
    await user.clear(box)
    await user.paste('2')
    await user.keyboard('{Enter}')
    await settled()
    expect(door().nums.div_tenon_1).toBe(2)
    expect(api.applyModelOps).toHaveBeenCalledTimes(1)
    await act(async () => {
      await store().undo()
    })
    expect(door().nums.div_tenon_1).toBe(was)
  })

  it('a tenon length of 0 is refused in words, before anything is sent', async () => {
    const { user, api } = await open(topMullion(), 'Pocket door')
    await pick(door().groups.find((g) => g.dir === 'mullions')!.ids[0])
    await user.click(button(/^Divider tenon length, top section, .*Click to change\.$/))
    await user.clear(within(card()).getByRole('textbox', { name: 'Divider tenon length, top section' }))
    await user.paste('0')
    await user.keyboard('{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Not changed. Divider tenon length, top section has to be more than 0.OK')
    expect(api.applyModelOps).not.toHaveBeenCalled()
  })

  it('a mullion with no tenon length has no Tenon chip', async () => {
    await open(withMullion(), 'Shaker door') // stub tenons: the groove's depth
    await pick(mullions()[0])
    expect(within(card()).queryByText('Tenon', { selector: '.clab' })).toBeNull()
  })
})

// ── R45: Middle rails counts the root row through nesting ───────────────────

describe('the middle rails count: the root row, through the splits nested in it', () => {
  it('a lock rail set counts the rail nested above it too: 2, never the top split’s own 1', () => {
    expect(frameSplit(lockSet()).dividers).toHaveLength(1)
    expect(midRailCount(lockSet())).toBe(2)
  })
  it('a door with an even root row counts its own', () => {
    expect(midRailCount(pocket())).toBe(2)
  })
  it('splits in the panels that are not part of the row add none', () => {
    expect(midRailCount(layoutB())).toBe(2) // mullions in the panels
    const railInPanel = change(pocket(), splitSection(pocket(), POCKET_BLOCK, 'sec_three_panel_4', 'rails', 1, SHOP_DEFAULTS, ids('r')))
    expect(midRailCount(railInPanel)).toBe(2) // a rail of its own width, in a panel
  })
  it('rails spaced by their opening sizes count as two', () => {
    const doc = pocket()
    expect(midRailCount(change(doc, setSplitSpacing(doc, POCKET_BLOCK, POCKET_ROOT, { kind: 'openings', sizes: [18, 18], from: 'min' })))).toBe(2)
  })
})

// ── R46: layout edits wait for How I build ──────────────────────────────────

describe('layout edits wait for How I build to load', () => {
  // Opens the piece with the shop's defaults held back until `release()`.
  async function openHolding(m: Model, heading: string, shop?: ShopDefaults) {
    let release!: () => void
    const wait = new Promise<void>((resolve) => (release = resolve))
    const harness = renderScreen(m, { shopWait: wait, shop })
    await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    await within(side()).findByRole('heading', { level: 2, name: heading })
    // the read lands and the screen takes it, inside act
    const arrive = () =>
      act(async () => {
        release()
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    return { ...harness, release: arrive }
  }

  it('Add a rail and Add a mullion are disabled while it loads, and a click does nothing', async () => {
    const { user, api, release } = await openHolding(shaker(), 'Shaker door')
    await pick('brd_shaker_5')
    const rail = button('Add a rail') as HTMLButtonElement
    const mullion = button('Add a mullion') as HTMLButtonElement
    expect(rail.disabled).toBe(true)
    expect(mullion.disabled).toBe(true)
    const before = model()
    await user.click(mullion)
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect((button('Add a mullion') as HTMLButtonElement).disabled).toBe(false))
    await user.click(button('Add a mullion'))
    expect(mullions()).toHaveLength(1)
    await settled()
  })

  it('what arrives is what the new mullion starts from', async () => {
    const shop = { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, mullion_w: 1.5 } }
    const { user, release } = await openHolding(shaker(), 'Shaker door', shop)
    await pick('brd_shaker_5')
    expect((button('Add a mullion') as HTMLButtonElement).disabled).toBe(true)
    await release()
    await waitFor(() => expect((button('Add a mullion') as HTMLButtonElement).disabled).toBe(false))
    await user.click(button('Add a mullion'))
    expect(door().nums.div_w_1).toBe(1.5)
    await settled()
  })

  it('the count’s − and + on the card, and the column’s, are disabled too', async () => {
    const { user, api, release } = await openHolding(pocket(), 'Pocket door')
    await pick(INTER)
    for (const name of ['One fewer middle rail here', 'One more middle rail here']) {
      expect((button(name) as HTMLButtonElement).disabled).toBe(true)
    }
    for (const name of ['One fewer middle rail', 'One more middle rail']) {
      expect((within(column()).getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true)
    }
    const before = model()
    await user.click(within(column()).getByRole('button', { name: 'One more middle rail' }))
    expect(model()).toBe(before)
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect((within(column()).getByRole('button', { name: 'One more middle rail' }) as HTMLButtonElement).disabled).toBe(false))
    await user.click(within(column()).getByRole('button', { name: 'One more middle rail' }))
    expect(midRailCount(model())).toBe(3)
    await settled()
  })

  it('"Add one" in the column waits too: the middle rails’ and the mullions’', async () => {
    const { user, api, release } = await openHolding(shaker(), 'Shaker door')
    const adds = () => within(column()).getAllByRole('button', { name: 'Add one' }) as HTMLButtonElement[]
    expect(adds()).toHaveLength(2)
    for (const add of adds()) {
      expect(add.disabled).toBe(true)
      await user.click(add)
    }
    expect(api.applyModelOps).not.toHaveBeenCalled()
    await release()
    await waitFor(() => expect(adds().every((add) => !add.disabled)).toBe(true))
  })

  it('a divider’s joint buttons wait too, since a tenon there takes the shop’s divider tenon (R68); a rail’s do not', async () => {
    const { user, api, release } = await openHolding(withMullion(), 'Shaker door')
    await pick(door().groups.find((g) => g.which !== 'divider')!.ids[0])
    expect([...card().querySelectorAll<HTMLButtonElement>('.jb')].some((b) => b.disabled)).toBe(false)
    await pick(mullions()[0])
    const tenon = () => within(card()).getByRole('button', { name: /^Tenon Adds/ }) as HTMLButtonElement
    expect([...card().querySelectorAll<HTMLButtonElement>('.jb')].every((b) => b.disabled)).toBe(true)
    await user.click(tenon())
    expect(api.applyModelOps).not.toHaveBeenCalled()

    await release()
    await waitFor(() => expect(tenon().disabled).toBe(false))
    await user.click(tenon())
    const split = (model().blocks.find((b) => b.id === SHAKER_BLOCK) as FrameBlock).root.split!
    expect(split.tenon).toMatch(/^div_tenon_/)
    expect(door().nums[split.tenon!]).toBeGreaterThan(0)
    await settled()
  })

  it('when it can’t be read, the standard defaults apply and the buttons work', async () => {
    const failed = Promise.reject(new Error('the server is down'))
    failed.catch(() => undefined)
    const { user } = renderScreen(shaker(), { shopWait: failed })
    await screen.findByRole('heading', { level: 1, name: 'Shaker door' }, { timeout: 5000 })
    await waitFor(() => expect(store().loading).toBe(false))
    await within(side()).findByRole('heading', { level: 2, name: 'Shaker door' })
    await act(async () => {
      screenState().set({ pick: { part: 'brd_shaker_5' }, noteEdit: false })
      await new Promise((resolve) => setTimeout(resolve, 20)) // the card's own reader tries again, and fails again
    })
    await waitFor(() => expect((button('Add a mullion') as HTMLButtonElement).disabled).toBe(false))
    await user.click(button('Add a mullion'))
    expect(door().nums.div_w_1).toBe(2.25) // the standard defaults: the stile's width
    await settled()
  })

  it('a copy the app already has is never waited for', async () => {
    const { user } = await open(shaker(), 'Shaker door') // the designer read it
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await pick('brd_shaker_5')
    expect((button('Add a mullion') as HTMLButtonElement).disabled).toBe(false)
    await user.click(button('Add a mullion'))
    expect(mullions()).toHaveLength(1)
    await settled()
  })
})

// ── R48: the column steps the root row only when it is one plain even split ──

// The pocket door with the lock rail set at 30, the upper rail set at 60, and then the lock rail
// spaced evenly again: the root is even with one divider of its own, the upper rail still set and
// nested in its row.
function lockEvenUpperSet(): Model {
  const base = lockSet()
  const both = change(base, setDividerPosition(base, POCKET_BLOCK, INTER, 60, SHOP_DEFAULTS, ids('u')))
  return change(both, spaceEvenly(both, POCKET_BLOCK, LOCK))
}
// The lock rail set, the upper rail joined another way (stub tenons), the lock rail spaced evenly
// again: the upper rail can't join its row, so it stays an even split of its own.
function lockEvenUpperStub(): Model {
  const base = lockSet()
  const open = readDoor(base)!
  const upper = open.groups.find((g) => g.ids.includes(INTER))!.key
  const stubbed = change(base, jointKindOps(base, open, upper, 'stub'))
  return change(stubbed, spaceEvenly(stubbed, POCKET_BLOCK, LOCK))
}

describe('the numbers column: Middle rails steps only one plain even row', () => {
  const row = () => within(column()).getByText('Middle rails', { selector: '.nlab' }).closest('.nrow') as HTMLElement
  const noteLines = () => [...column().querySelectorAll('.nnote')].map((n) => n.textContent)
  const held = () => {
    expect(within(row()).queryByRole('button', { name: 'One fewer middle rail' })).toBeNull()
    expect(within(row()).queryByRole('button', { name: 'One more middle rail' })).toBeNull()
    expect(within(row()).queryByRole('button', { name: /^Middle rails, .*Click to change\.$/ })).toBeNull()
  }

  it('lock rail Set, upper rail Set, lock rail Space evenly again: the count is held; the upper rail too: it is live, 2', async () => {
    const { user } = await open(pocket(), 'Pocket door')
    await pick(LOCK)
    await user.click(button('Set'))
    await pick(INTER)
    await user.click(button('Set'))
    await pick(LOCK)
    await user.click(button('Space evenly again'))
    await settled()

    // the root is even with one divider of its own, the upper rail set and nested in its row
    expect(frameSplit(model())).toMatchObject({ dividers: [LOCK], spacing: { kind: 'even' } })
    expect(frameSplit(model()).sections[1].split).toMatchObject({ dividers: [INTER], spacing: { kind: 'set' } })
    expect(midRailCount(model())).toBe(2)
    held()
    expect(row().querySelector('.chip')!.textContent).toBe('2')
    expect(within(row()).getByRole('button', { name: 'Space evenly again' })).toBeTruthy()

    // the upper rail spaced evenly again: one even row of both rails
    await pick(INTER)
    await user.click(button('Space evenly again'))
    await settled()
    expect(frameSplit(model())).toMatchObject({ dividers: [LOCK, INTER], spacing: { kind: 'even' } })
    expect(frameSplit(model()).sections.every((s) => s.split === null)).toBe(true)
    expect(within(row()).queryByRole('button', { name: 'Space evenly again' })).toBeNull()
    expect(within(row()).getByRole('button', { name: 'Middle rails, 2. Click to change.' })).toBeTruthy()

    // − gives 1; back, and + gives 3
    await user.click(within(row()).getByRole('button', { name: 'One fewer middle rail' }))
    await settled()
    expect(midRailCount(model())).toBe(1)
    await act(async () => {
      await store().undo()
    })
    expect(midRailCount(model())).toBe(2)
    await user.click(within(row()).getByRole('button', { name: 'One more middle rail' }))
    await settled()
    expect(midRailCount(model())).toBe(3)
    expect(frameSplit(model()).dividers).toHaveLength(3)
    noNaN()
  })

  it('the column’s own Space evenly again takes the set rails one at a time until the row is one even split', async () => {
    const { user } = await open(lockEvenUpperSet(), 'Pocket door')
    held()
    await user.click(within(row()).getByRole('button', { name: 'Space evenly again' })) // the upper rail
    await settled()
    expect(frameSplit(model())).toMatchObject({ dividers: [LOCK, INTER], spacing: { kind: 'even' } })
    expect(within(row()).getByRole('button', { name: 'One more middle rail' })).toBeTruthy()
  })

  it('a row of more than one split any other way: the count, held, with its note', async () => {
    const m = lockEvenUpperStub()
    expect(frameSplit(m)).toMatchObject({ dividers: [LOCK], spacing: { kind: 'even' } })
    expect(frameSplit(m).sections[1].split).toMatchObject({ dividers: [INTER], spacing: { kind: 'even' } })
    await open(m, 'Pocket door')
    held()
    expect(row().querySelector('.chip')!.textContent).toBe('2')
    expect(within(row()).queryByRole('button', { name: 'Space evenly again' })).toBeNull() // no set rail to space
    expect(noteLines()).toContain('Spaced in separate groups. Change each one on its card.')
    expect(ROW_NOTE).toBe('Spaced in separate groups. Change each one on its card.') // mullions read the same: it names no kind of divider
  })

  it('midRailsOps gives nothing for such a row, so − and + never build a dead or refused edit', () => {
    const opened = change(pocket(), setSplitSpacing(pocket(), POCKET_BLOCK, POCKET_ROOT, { kind: 'openings', sizes: [18, 18], from: 'min' }))
    for (const m of [lockSet(), lockEvenUpperSet(), lockEvenUpperStub(), opened]) {
      for (const count of [0, 1, 3]) expect(midRailsOps(m, count, SHOP_DEFAULTS, ids('z'))).toEqual([])
    }
    expect(midRailsOps(pocket(), 3, SHOP_DEFAULTS, ids('z')).length).toBeGreaterThan(0) // one plain even row steps
  })
})

describe('a set divider’s card has no count, only Space evenly again', () => {
  it('the lock rail set: no Middle rails here row, no − or +, the link', async () => {
    await open(lockSet(), 'Pocket door')
    await pick(LOCK)
    expect(within(card()).queryByText('Middle rails here')).toBeNull()
    expect(within(card()).queryByRole('group', { name: /^Middle rails here/ })).toBeNull()
    noButton('One fewer middle rail here')
    noButton('One more middle rail here')
    expect(button('Space evenly again')).toBeTruthy()
    expect(within(column()).getByText('Middle rails', { selector: '.nlab' })).toBeTruthy() // the door's count is in the column, 2
  })

  it('a split spaced by its openings keeps its count and the note', async () => {
    const doc = pocket()
    await open(change(doc, setSplitSpacing(doc, POCKET_BLOCK, POCKET_ROOT, { kind: 'openings', sizes: [18, 18], from: 'min' })), 'Pocket door')
    await pick(INTER)
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 2' })).toBeTruthy()
    expect(lines()).toContain('Spacing set by opening sizes')
  })
})
