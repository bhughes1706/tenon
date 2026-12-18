import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { blockParts, buildStarter, buildStarterPieces, builtInSources, evaluateRules, makeEmptyModel, seqIds, setOpeningFill, SHOP_DEFAULTS } from '@tenon/core'
import type { Model, ShopDefaults } from '@tenon/core'
import * as evaluate from '../../../../core/dist/rules/evaluate.js'
import { useModelStore } from '../../lib/modelStore.js'
import type { LibrarySummary } from '../../lib/libraryApi.js'
import { doorDims } from '../drawing/dims.js'
import { drawCabinet } from '../drawing/cabinetScene.js'
import { drawDoor, hwPart } from '../drawing/doorScene.js'
import type { DoorDrawOpts } from '../drawing/doorScene.js'
import { readCabinet } from '../model/cabinet.js'
import type { Cabinet } from '../model/cabinet.js'
import { closeUpRail, groupOf, readDoor } from '../model/door.js'
import { useScreenStore } from '../screenStore.js'
import { designerData } from '../ui/useDesignerData.js'
import { cabinet, change, CUT_OPTS, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// Drawing a cabinet, its fronts shown or hidden, and the Cases shelf (build 2a, Task 19): every board
// of the cabinet as the engine places it, its doors and drawer fronts drawn as doors, an open opening
// as a faint outline that picks it; "Hide the fronts" leaving the case, the face frame and the drawer
// boxes, with the case's inside to pick; an empty piece started from the Cases shelf, built fresh from
// How I build, in one undo step; a cabinet saved to the Cases shelf. A door on its own draws and starts
// as it did. On the 18″ base cabinet (B18: a drawer over a door) and the 36″ one (B36: two drawers over
// a pair), made fresh from How I build's defaults.

// The starters are built fresh from How I build only when one is used: the shelf lists the library's
// items by their names (spied on, never changed).
vi.mock('@tenon/core', async (original) => {
  const real = await original<typeof import('@tenon/core')>()
  return { ...real, buildStarterPieces: vi.fn(real.buildStarterPieces), buildStarter: vi.fn(real.buildStarter) }
})
// The engine's one evaluation, counted where every caller in the engine reaches it (spied on, never
// changed): drawing a cabinet's many hinges must not evaluate it again for each.
vi.mock('../../../../core/dist/rules/evaluate.js', async (original) => {
  const real = await original<typeof import('../../../../core/dist/rules/evaluate.js')>()
  return { ...real, evaluateRules: vi.fn(real.evaluateRules) }
})

const must = <T,>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

const B18 = 'Base cabinet, drawer over door'
const EMPTY_NOTE = 'This piece is empty. Start from the Doors shelf or the Cases shelf.'
const CABINETS = [
  'Base cabinet, drawer over door',
  'Base cabinet, two drawers over a pair',
  'Drawer bank, four drawers',
  'Sink base, fixed front over a pair',
  'Wall cabinet, a pair and two shelves',
]

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => must(store().model)
const banner = () => screen.getByRole('banner')
const stage = () => screen.getByRole('region', { name: /^The (door|cabinet)$/ }) // its words by piece: the last test
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const title = () => within(must(side().querySelector<HTMLElement>('.card'))).getByRole('heading', { level: 2 }).textContent
const faces = (part?: string) => [...stage().querySelectorAll<SVGPathElement>(part ? `path[data-part="${part}"]` : 'path[data-part]')]
const drawnParts = () => new Set(faces().map((f) => f.getAttribute('data-part')!).filter((p) => !p.startsWith('hw:')))
const drawnHardware = () => new Set(faces().map((f) => f.getAttribute('data-part')!).filter((p) => p.startsWith('hw:')))
const outlines = () => [...stage().querySelectorAll<SVGPathElement>('path[data-opening]')]
const outline = (block: string, section: string) => outlines().filter((p) => p.getAttribute('data-opening') === `${block}:${section}`)
const bar = (name: string) => within(stage()).queryByRole('button', { name })
const chips = () => within(stage()).queryAllByRole('button', { name: /\. Click to (change|see where it comes from)\.$/ })
const shelf = (name: string) => screen.getByRole('dialog', { name })
const itemOf = (dialog: HTMLElement, name: string): HTMLElement => must(within(dialog).getByRole('img', { name: `${name}, front view` }).closest<HTMLElement>('.item'))
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/)
// Every path that says what it is, in the order the stage paints them (back to front).
const painted = () => [...stage().querySelectorAll<SVGPathElement>('path[data-part], path[data-opening]')]
// A part's last path: the one on top where it shows.
const topOf = (part: string): SVGPathElement => must(faces(part).at(-1))
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// The block a cabinet names with these words (the engine's: core's blockWords), and the boards in it.
const named = (cab: Cabinet, words: string): string => must(cab.blocks.find((b) => b.words === words)).id
const boardsIn = (cab: Cabinet, block: string): string[] => [...cab.blockOfPart].filter(([, b]) => b === block).map(([id]) => id)
const opening = (cab: Cabinet, block: string, words: string) => must(cab.openings.find((o) => o.block === block && o.words === words))
// The case's carcass, from its record: its parts but the slide supports, which stand in its inside.
function carcass(m: Model, cab: Cabinet): string[] {
  const record = must((m.blocks ?? []).find((b) => b.id === cab.caseId))
  if (record.type !== 'case') throw new Error('not a case')
  const supports = new Set(record.parts.supports.map((s) => s.board))
  return boardsIn(cab, cab.caseId).filter((id) => blockParts(record).includes(id) && !supports.has(id))
}
// The outline of an opening is under what sits in it and over what bounds it: every carcass board's
// paths are painted before it; a board in it has a path painted after it, inside the outline's own
// group (clipped to the opening), and a click on that path picks the board.
async function inFrontOf(user: Awaited<ReturnType<typeof open>>['user'], key: string, under: string[], inIt: string[]) {
  const line = must(outlines().find((p) => p.getAttribute('data-opening') === key))
  const at = painted().indexOf(line)
  expect(at).toBeGreaterThan(0)
  for (const id of under) for (const f of faces(id)) expect(painted().indexOf(f), `${id} under ${key}`).toBeLessThan(at)
  for (const id of inIt) {
    const top = topOf(id)
    expect(painted().indexOf(top), `${id} over ${key}`).toBeGreaterThan(at)
    expect(top.closest(`g[data-over="${key}"]`), `${id} in ${key}'s group`).toBeTruthy()
    await user.click(top)
    expect(screenState().pick, id).toEqual({ part: id })
  }
}

// B18 as the engine has it, and the blocks and openings the tests use (each read when it is asked for:
// with its lower opening left open, B18 has no door).
function b18(m: Model = cabinet('base_drawer_door')) {
  const cab = must(readCabinet(m))
  return {
    m,
    cab,
    ff: cab.faceFrameId,
    caseId: cab.caseId,
    get door() {
      return named(cab, 'Door, lower')
    },
    get front() {
      return named(cab, 'Drawer front, upper')
    },
    get box() {
      return named(cab, 'Drawer box, upper')
    },
    lower: opening(cab, cab.faceFrameId, 'lower section'),
    inside: opening(cab, cab.caseId, 'whole case interior'),
  }
}

// B18 with its lower opening left open: no door in it.
function openBelow(): Model {
  const { m, ff, lower } = b18()
  const ops = setOpeningFill(m, ff, lower.section, { kind: 'open' }, builtInSources(SHOP_DEFAULTS), SHOP_DEFAULTS, seqIds('t'))
  expect(ops.length).toBeGreaterThan(0)
  const { model: next, errors } = evaluateRules(change(m, ops))
  expect(errors).toEqual([])
  return next
}

async function open(m: Model, opts?: Parameters<typeof renderScreen>[1]) {
  const harness = renderScreen(m, opts)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: m.name }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  return harness
}

// How I build with the drawer slide set to the Hardware shelf's undermount entry (the harness's id).
const undermount = (): ShopDefaults => ({ ...SHOP_DEFAULTS, drawers: { ...SHOP_DEFAULTS.drawers, slide: 'lib_hw_slide_under' } })

// The B18 drawer box's width, as the engine works it out, on the piece on screen.
const drawerBoxWidth = (): number => {
  const cab = must(readCabinet(evaluateRules(model()).model))
  const box = must(must(cab.blocks.find((b) => b.words === 'Drawer box, upper')).box)
  return box.max[0] - box.min[0]
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('drawing a cabinet', () => {
  it("the cabinet draws every board and the open opening's outline, and the outline picks the opening", async () => {
    const m = openBelow()
    const { cab, ff, lower } = b18(m)
    const { user } = await open(m)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))

    // Every board, each face saying what part it is; and its hardware.
    expect(drawnParts()).toEqual(new Set(m.boards.map((b) => b.id)))
    expect(drawnHardware()).toEqual(new Set(m.hardware.map((h) => hwPart(h.id))))
    // The open opening, and only it: the drawer's is filled and the case's inside is behind the fronts.
    expect(outlines().map((p) => p.getAttribute('data-opening'))).toEqual([`${ff}:${lower.section}`])
    expect(cab.openings.filter((o) => o.fill.kind === 'open' && o.block === ff)).toHaveLength(1)
    const [faint] = outline(ff, lower.section)
    expect(faint.getAttribute('data-part')).toBeNull()
    expect(Number(faint.getAttribute('fill-opacity'))).toBeLessThan(0.2)

    await user.click(faint)
    expect(screenState().pick).toEqual({ opening: { block: ff, section: lower.section } })
    expect(title()).toBe('Opening · lower')
    // Picked, it is marked as a picked part is.
    expect(outline(ff, lower.section)[0].getAttribute('stroke')).toBe('#5B3FD1')
    noNaN()
  })

  it('the wall cabinet’s shelves are picked through the inside’s outline, from the corner and from the front', async () => {
    const m = cabinet('wall_pair')
    const cab = must(readCabinet(m))
    const shelved = must(cab.openings.find((o) => o.block === cab.caseId && o.fill.kind === 'shelves'))
    const shelves = shelved.fill.kind === 'shelves' ? shelved.fill.boards : []
    expect(shelves.length).toBe(2)
    const key = `${cab.caseId}:${shelved.section}`
    const { user } = await open(m)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    await user.click(must(bar('Hide the fronts')))

    for (const view of ['Corner', 'Front']) {
      await user.click(within(stage()).getByRole('button', { name: view }))
      expect(outlines().map((p) => p.getAttribute('data-opening')), view).toEqual([key])
      // Seen through the case's front: one rectangle.
      expect(stage().querySelectorAll(`g[data-over="${key}"] > clipPath`)).toHaveLength(1)
      await inFrontOf(user, key, carcass(m, cab), shelves)
      // Where the inside is empty, a click picks the inside.
      await user.click(outline(cab.caseId, shelved.section)[0])
      expect(screenState().pick, view).toEqual({ opening: { block: cab.caseId, section: shelved.section } })
      expect(title()).toBe('Inside')
    }
    noNaN()
  })

  it('on B36 with its fronts hidden, a slide support and a drawer box are picked through the inside’s outline', async () => {
    const m = cabinet('base_drawers_pair')
    const cab = must(readCabinet(m))
    const record = must((m.blocks ?? []).find((b) => b.id === cab.caseId))
    const supports = record.type === 'case' ? record.parts.supports.map((s) => s.board) : []
    expect(supports.length).toBeGreaterThan(0)
    const box = must(cab.blocks.find((b) => b.type === 'drawer_box')).id
    const inside = must(cab.openings.find((o) => o.block === cab.caseId))
    const key = `${cab.caseId}:${inside.section}`
    const { user } = await open(m)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    await user.click(must(bar('Hide the fronts')))
    for (const view of ['Corner', 'Front']) {
      await user.click(within(stage()).getByRole('button', { name: view }))
      await inFrontOf(user, key, carcass(m, cab), [supports[0], ...boardsIn(cab, box)])
    }
    // The face frame stands in front of the case: its parts are picked over the inside's outline too.
    await inFrontOf(user, key, [], boardsIn(cab, cab.faceFrameId).slice(0, 2))
  })

  it('a shelf behind an open opening of the face frame is picked through its outline, with the fronts shown', async () => {
    const wall = cabinet('wall_pair')
    const before = must(readCabinet(wall))
    const pair = must(before.openings.find((o) => o.block === before.faceFrameId && o.fill.kind === 'pair'))
    const ops = setOpeningFill(wall, before.faceFrameId, pair.section, { kind: 'open' }, builtInSources(SHOP_DEFAULTS), SHOP_DEFAULTS, seqIds('t'))
    const { model: m, errors } = evaluateRules(change(wall, ops))
    expect(errors).toEqual([])
    const cab = must(readCabinet(m))
    const shelved = must(cab.openings.find((o) => o.block === cab.caseId && o.fill.kind === 'shelves'))
    const shelves = shelved.fill.kind === 'shelves' ? shelved.fill.boards : []
    const key = `${cab.faceFrameId}:${pair.section}`
    const { user } = await open(m)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    expect(screenState().fronts).toBe(true)
    for (const view of ['Corner', 'Front']) {
      await user.click(within(stage()).getByRole('button', { name: view }))
      expect(outlines().map((p) => p.getAttribute('data-opening')), view).toEqual([key])
      // Seen through the face frame's depth: its rectangle in the frame's front plane and in its back plane.
      expect(stage().querySelectorAll(`g[data-over="${key}"] > clipPath`)).toHaveLength(2)
      // Over the case and the face frame round it; under the shelves.
      await inFrontOf(user, key, [...carcass(m, cab), ...boardsIn(cab, cab.faceFrameId)], shelves)
      await user.click(outline(cab.faceFrameId, pair.section)[0])
      expect(screenState().pick, view).toEqual({ opening: { block: cab.faceFrameId, section: pair.section } })
    }
  })

  it('draws each door through the door’s own drawing, so its panel is a panel', () => {
    const { m, cab, door } = b18()
    const data = designerData(m, CUT_OPTS)
    const o = plain()
    const drawn = drawCabinet(must(data.model), must(data.cabinet), { ...o, fronts: true })
    const own = drawDoor(must(data.model), must(readDoor(must(data.model), door)), o)
    for (const id of boardsIn(cab, door)) {
      expect(drawn.shapes.find((s) => s.id === id), id).toEqual(own.shapes.find((s) => s.id === id))
    }
    // The door's grooves are drawn on it, as on a door.
    expect(drawn.decals.filter((d) => boardsIn(cab, door).some((id) => d.id.startsWith(`${id}:`))).length).toBeGreaterThan(0)
    // Each board once.
    const ids = drawn.shapes.filter((s) => s.kind === 'part').map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(ids)).toEqual(new Set(m.boards.map((b) => b.id)))
    // Each piece of hardware once.
    expect(drawn.shapes.filter((s) => s.kind === 'hw').map((s) => s.id).sort()).toEqual(m.hardware.map((h) => h.id).sort())
  })

  it('hiding the fronts hides the doors and the drawer fronts only, and the inside can be picked', async () => {
    const { m, cab, ff, caseId, door, front, box, inside } = b18()
    const { user } = await open(m)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    const fronts = new Set([...boardsIn(cab, door), ...boardsIn(cab, front)])
    expect(fronts.size).toBeGreaterThan(0)
    expect(boardsIn(cab, box).length).toBeGreaterThan(0)
    expect(outlines()).toEqual([])
    expect(bar('Show the fronts')).toBeNull()
    // A part of the door picked: hiding the door lets it go.
    const stile = boardsIn(cab, door)[0]
    await user.click(faces(stile)[0])
    expect(screenState().pick).toEqual({ part: stile })

    await user.click(must(bar('Hide the fronts')))
    expect(screenState().fronts).toBe(false)
    expect(screenState().pick).toBeNull()
    expect(bar('Hide the fronts')).toBeNull()
    expect(bar('Show the fronts')).toBeTruthy()
    // The door and the drawer front are gone, with the hinges on the door; the case, the face frame and
    // the drawer box stay.
    expect(drawnParts()).toEqual(new Set(m.boards.map((b) => b.id).filter((id) => !fronts.has(id))))
    expect(drawnHardware()).toEqual(new Set(m.hardware.filter((h) => !fronts.has(h.on)).map((h) => hwPart(h.id))))
    expect(drawnHardware().size).toBe(0) // B18's two hinges are on its door
    for (const id of boardsIn(cab, box)) expect(faces(id).length, id).toBeGreaterThan(0)
    // The case's inside is an outline that picks it. It is painted over the case and under the face frame
    // and what the case holds, so the drawer box is picked through it.
    expect(outlines().map((p) => p.getAttribute('data-opening'))).toEqual([`${caseId}:${inside.section}`])
    await inFrontOf(user, `${caseId}:${inside.section}`, carcass(m, cab), [...boardsIn(cab, box), ...boardsIn(cab, ff)])
    await user.click(outline(caseId, inside.section)[0])
    expect(screenState().pick).toEqual({ opening: { block: caseId, section: inside.section } })
    expect(title()).toBe('Inside')
    noNaN()

    // Shown again: as it was. Neither is an undo step.
    await user.click(must(bar('Show the fronts')))
    expect(screenState().fronts).toBe(true)
    expect(drawnParts()).toEqual(new Set(m.boards.map((b) => b.id)))
    expect(outlines()).toEqual([])
    expect(store().undoStack).toHaveLength(0)
  })

  it('a hinge the opening hung keeps its distances on the drawing, which follow and can’t be typed', async () => {
    const { m, door } = b18()
    const hinge = must(m.hardware.find((h) => (h.placed_by ?? null) === door))
    const { user } = await open(m)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    await user.click(faces(hwPart(hinge.id))[0])
    expect(screenState().pick).toEqual({ hw: hinge.id })

    const distances = within(stage()).getAllByRole('button', { name: /^From the / })
    expect(distances.length).toBeGreaterThan(0)
    for (const d of distances) {
      expect(d.className).toContain('follows')
      expect(d.getAttribute('aria-label')).not.toMatch(/Click to change/)
      expect((d as HTMLButtonElement).disabled).toBe(true)
    }
    expect(chips().filter((c) => /^From the /.test(c.getAttribute('aria-label') ?? ''))).toEqual([])
    await user.click(distances[0])
    expect(screenState().editing).toBeNull()
    // In the engine's words too: placed hardware's distances follow; Brian's own stay his.
    const data = designerData(m, CUT_OPTS)
    for (const dim of doorDims(must(data.model), null, must(data.result).explain, { hw: hinge.id })) {
      expect(dim.kind).toBe('follows')
      expect(dim.editHw).toBeUndefined()
    }
    const mine = { ...hinge, id: 'hwp_mine', placed_by: null }
    const withMine = change(m, [{ op: 'add_hardware', placement: mine }])
    const mineData = designerData(withMine, CUT_OPTS)
    const own = doorDims(must(mineData.model), null, must(mineData.result).explain, { hw: 'hwp_mine' })
    expect(own.length).toBeGreaterThan(0)
    for (const dim of own) expect(dim.kind).toBe('yours')
  })

  it('drawing B36, its hinges picked in turn and its fronts hidden, evaluates the model no more than once', () => {
    const m = cabinet('base_drawers_pair')
    expect(m.hardware.length).toBeGreaterThanOrEqual(4)
    const evals = vi.mocked(evaluate.evaluateRules)
    evals.mockClear()
    const data = designerData(m, CUT_OPTS)
    const model = must(data.model)
    const explain = must(data.result).explain
    const cab = must(data.cabinet)
    expect(evals.mock.calls.length).toBeLessThanOrEqual(1) // designerData's own
    evals.mockClear()
    for (const fronts of [true, false]) {
      for (const pick of [null, ...m.hardware.map((h) => ({ hw: h.id }))]) {
        const drawn = drawCabinet(model, cab, { ...plain(), pick, fronts })
        expect(drawn.shapes.length).toBeGreaterThan(0)
        doorDims(model, null, explain, pick)
      }
    }
    expect(evals).not.toHaveBeenCalled()
  })

  it('undo and redo leave nothing picked, as on a door', async () => {
    const m = openBelow()
    const { ff, lower } = b18(m)
    const { user } = await open(m)
    await waitFor(() => expect(outline(ff, lower.section).length).toBe(1))
    await act(async () => void (await store().dispatch([{ op: 'set_model_meta', patch: { name: 'B18 for the hall' } }])))
    await settled()
    await user.click(outline(ff, lower.section)[0])
    expect(screenState().pick).toEqual({ opening: { block: ff, section: lower.section } })
    await user.click(within(banner()).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(model().name).toBe(B18))
    expect(screenState().pick).toBeNull()
  })
})

describe('the empty piece and the shelves', () => {
  it('the empty piece offers both shelves, and the top bar has both', async () => {
    const { user, api } = await open(makeEmptyModel('mdl_new', 'Untitled'))
    expect(within(stage()).getByText(EMPTY_NOTE)).toBeTruthy()
    expect(within(stage()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Doors shelf', 'Cases shelf'])
    expect(within(banner()).getByRole('button', { name: 'Doors shelf' })).toBeTruthy()
    expect(within(banner()).getByRole('button', { name: 'Cases shelf' })).toBeTruthy()

    vi.mocked(buildStarterPieces).mockClear()
    vi.mocked(buildStarter).mockClear()
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    await waitFor(() => expect(within(dialog).getAllByRole('button', { name: 'Start from this cabinet' })).toHaveLength(CABINETS.length))
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Cases shelf' })).toBeTruthy()
    expect(
      within(dialog).getByText('Drawn to the same scale, so you can see their real sizes side by side. Starting from one makes this empty piece that cabinet.'),
    ).toBeTruthy()
    // The Cases shelf's items, in its order, each drawn; and no door on it.
    expect(api.listLibrary).toHaveBeenCalledWith('cases')
    expect(within(dialog).getAllByRole('img').map((p) => p.getAttribute('aria-label'))).toEqual(CABINETS.map((n) => `${n}, front view`))
    // Its size, and its wood: the face frame's (core's cabinetWoodOf), the built-in door's cherry.
    expect(within(itemOf(dialog, B18)).getByText('18 × 34 1/2 × 24″, black cherry')).toBeTruthy()
    // Listed by the names the library gives them: no starter is built to read its name.
    expect(buildStarterPieces).not.toHaveBeenCalled()
    expect(buildStarter).not.toHaveBeenCalled()
    noNaN()
  })

  it('an empty piece starts a cabinet from the Cases shelf in one undo step, from How I build', async () => {
    const empty = makeEmptyModel('mdl_blank', 'Untitled')
    const { user, api } = await open(empty, { shop: undermount() })
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    const start = await waitFor(() => {
      const b = within(itemOf(dialog, B18)).getByRole('button', { name: 'Start from this cabinet' }) as HTMLButtonElement
      expect(b.disabled).toBe(false)
      return b
    })
    // The shelf's copy was built with the side-mount slide: its drawer box is 14″ wide.
    const stored = must(readCabinet(evaluateRules(must(api.items.get('lib_base_cabinet_drawer_over_door')).doc as Model).model))
    const storedBox = must(must(stored.blocks.find((b) => b.words === 'Drawer box, upper')).box)
    expect(storedBox.max[0] - storedBox.min[0]).toBe(14)

    await user.click(start)

    expect(await screen.findByRole('heading', { level: 1, name: B18 })).toBeTruthy()
    expect(await screen.findByText(`Started this piece from ${B18}. Undo takes it back to empty.`)).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Cases shelf' })).toBeNull()
    expect(api.createModel).not.toHaveBeenCalled()
    await settled()
    expect(store().modelId).toBe('mdl_blank')
    expect(store().undoStack).toHaveLength(1)
    expect(model().piece?.from).toEqual({ library_id: 'lib_base_cabinet_drawer_over_door', name: B18 })
    // Built fresh from How I build: the undermount slide wants 5/16″ each side of a 15″ opening.
    expect(drawerBoxWidth()).toBe(14.375)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    expect(bar('Hide the fronts')).toBeTruthy()

    // One undo step back to the empty piece; redo makes the cabinet again.
    await user.click(within(banner()).getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText(EMPTY_NOTE)).toBeTruthy()
    expect(model().boards).toEqual([])
    expect(model().blocks).toEqual([])
    await user.click(within(banner()).getByRole('button', { name: 'Redo' }))
    expect(await screen.findByRole('heading', { level: 1, name: B18 })).toBeTruthy()
    expect(drawerBoxWidth()).toBe(14.375)
    noNaN()
  })

  it('waits for the slide How I build names, and never starts from the built-in one in its place', async () => {
    const empty = makeEmptyModel('mdl_blank', 'Untitled')
    const { user, api } = await open(empty, { shop: undermount() })
    // The Hardware shelf doesn't answer.
    const real = must(api.listLibrary.getMockImplementation())
    api.listLibrary.mockImplementation(async (s) => {
      if (s === 'hardware') throw new TypeError('Failed to fetch')
      return real(s)
    })
    const { resetCabinetSources } = await import('../../lib/useCabinetSources.js')
    act(() => resetCabinetSources())
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    const start = await waitFor(() => within(itemOf(dialog, B18)).getByRole('button', { name: 'Start from this cabinet' }) as HTMLButtonElement)
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))
    expect(start.disabled).toBe(true)
    await user.click(start)
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(model().boards).toEqual([])

    // It answers: the next reader reads it, and the cabinet starts on the slide How I build names.
    api.listLibrary.mockImplementation(real)
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    const again = await screen.findByRole('dialog', { name: 'Cases shelf' })
    const ready = await waitFor(() => {
      const b = within(itemOf(again, B18)).getByRole('button', { name: 'Start from this cabinet' }) as HTMLButtonElement
      expect(b.disabled).toBe(false)
      return b
    })
    await user.click(ready)
    expect(await screen.findByRole('heading', { level: 1, name: B18 })).toBeTruthy()
    expect(drawerBoxWidth()).toBe(14.375)
  })

  it('a starter How I build makes impossible is refused in the server’s words, and nothing is started', async () => {
    const short: ShopDefaults = {
      ...SHOP_DEFAULTS,
      cases: { ...SHOP_DEFAULTS.cases, ff_joint: 'mt' },
      joints: { ...SHOP_DEFAULTS.joints, tenon_len_fraction: 0.3 },
    }
    const { user, api } = await open(makeEmptyModel('mdl_blank', 'Untitled'), { shop: short })
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    const start = await waitFor(() => {
      const b = within(itemOf(dialog, B18)).getByRole('button', { name: 'Start from this cabinet' }) as HTMLButtonElement
      expect(b.disabled).toBe(false)
      return b
    })
    await user.click(start)

    const toast = await screen.findByText(new RegExp(`^"${B18}" can't be built with How I build as it is: `))
    expect(toast.textContent).toContain('Top rail engages Left stile by only 0.438')
    expect(toast.textContent).not.toMatch(/ops\[|\(add_joint\)|RULE_|Fix that step|core\/src|\.ts\b/)
    expect(api.applyModelOps).not.toHaveBeenCalled()
    expect(store().undoStack).toHaveLength(0)
    expect(model().boards).toEqual([])
    expect(screen.getByRole('dialog', { name: 'Cases shelf' })).toBeTruthy()
  })

  it('a cabinet Brian saved is copied as stored, not built fresh', async () => {
    const mine = { ...cabinet('base_drawer_door'), name: 'My B18' }
    const listing: LibrarySummary = { id: 'lib_my_b18', shelf: 'cases', name: 'My B18', thumbnail: null, created_at: null, updated_at: null, starter_key: null }
    const { user, api } = await open(makeEmptyModel('mdl_blank', 'Untitled'), { shop: undermount(), library: [listing] })
    api.items.set('lib_my_b18', { ...listing, doc: mine })
    vi.mocked(buildStarter).mockClear()
    await user.click(within(stage()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    const start = await waitFor(() => within(itemOf(dialog, 'My B18')).getByRole('button', { name: 'Start from this cabinet' }))
    expect(within(dialog).getByText('Saved by you')).toBeTruthy()
    await user.click(start)
    expect(await screen.findByRole('heading', { level: 1, name: 'My B18' })).toBeTruthy()
    expect(buildStarter).not.toHaveBeenCalled()
    expect(drawerBoxWidth()).toBe(14) // its own side-mount slide, not How I build's undermount
  })

  it('on a piece that isn’t empty, the Cases shelf starts a new cabinet in the job', async () => {
    const door = starter('Slab door')
    const job = { id: 'job_kitchen', title: 'Kitchen', models: [{ id: door.id, job_id: 'job_kitchen', name: door.name, rev: door.rev, thumbnail: null, created_at: '', updated_at: '' }] }
    const { user, api } = await open(door, { job })
    await user.click(within(banner()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    await waitFor(() => expect(within(dialog).getAllByRole('button', { name: 'Start a new cabinet from this' })).toHaveLength(CABINETS.length))
    expect(
      within(dialog).getByText(
        'Drawn to the same scale, so you can see their real sizes side by side. Starting from one adds a new cabinet to the Kitchen job; the piece you have open stays in its tab.',
      ),
    ).toBeTruthy()
    await user.click(within(itemOf(dialog, B18)).getByRole('button', { name: 'Start a new cabinet from this' }))
    expect(await screen.findByRole('heading', { level: 1, name: B18 })).toBeTruthy()
    expect(api.createModel).toHaveBeenCalledWith({ name: B18, job_id: 'job_kitchen', from_library_id: 'lib_base_cabinet_drawer_over_door' })
    expect(await screen.findByText(`Started a new cabinet from ${B18} in the Kitchen job. Your other pieces are in the tabs at the top.`)).toBeTruthy()
    // The cabinet open is tagged on its shelf.
    await user.click(within(banner()).getByRole('button', { name: 'Cases shelf' }))
    const tagged = await screen.findByRole('dialog', { name: 'Cases shelf' })
    await waitFor(() => expect(within(itemOf(tagged, B18)).getByText('Your open cabinet started from this')).toBeTruthy())
  })

  it('a new cabinet the server can’t build is refused in the server’s words, and the shelf stays open', async () => {
    const door = starter('Slab door')
    const job = { id: 'job_kitchen', title: 'Kitchen', models: [{ id: door.id, job_id: 'job_kitchen', name: door.name, rev: door.rev, thumbnail: null, created_at: '', updated_at: '' }] }
    const { user, api } = await open(door, { job })
    // The server answers 400 with its words (lib/library.ts freshStarter), as the harness answers a throw.
    const words = `"${B18}" can't be built with How I build as it is: Top rail engages Left stile by only 0.438″.`
    api.createModel.mockRejectedValueOnce(new Error(words))
    await user.click(within(banner()).getByRole('button', { name: 'Cases shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
    const start = await waitFor(() => within(itemOf(dialog, B18)).getByRole('button', { name: 'Start a new cabinet from this' }))
    await user.click(start)

    expect(await screen.findByText(words)).toBeTruthy()
    expect(screen.queryByText(/POST|\/api\/models|400/)).toBeNull()
    expect(api.createModel).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog', { name: 'Cases shelf' })).toBeTruthy()
    expect(model().id).toBe(door.id)
  })

  it('a door still draws and starts as before', async () => {
    const pocket = starter('Three-panel door', { name: 'Pocket door' })
    await open(pocket)
    await waitFor(() => expect(faces().length).toBeGreaterThan(0))
    expect(drawnParts()).toEqual(new Set(pocket.boards.map((b) => b.id)))
    expect(outlines()).toEqual([])
    expect(bar('Hide the fronts')).toBeNull()
    expect(bar('Show the fronts')).toBeNull()
    expect(bar('Pull the parts apart')).toBeTruthy()
    // The door draws as drawDoor draws it: the stage, stage.test.tsx and shelf.test.tsx hold the rest.
    const data = designerData(pocket, CUT_OPTS)
    expect(data.cabinet).toBeNull()
  })

  it('an empty piece still starts a door from the Doors shelf, as before', async () => {
    const { user, api } = await open(makeEmptyModel('mdl_blank', 'Untitled'))
    await user.click(within(stage()).getByRole('button', { name: 'Doors shelf' }))
    const dialog = await screen.findByRole('dialog', { name: 'Doors shelf' })
    await waitFor(() => expect(within(dialog).getAllByRole('button', { name: 'Start from this door' }).length).toBe(9))
    expect(api.listLibrary).toHaveBeenCalledWith('doors')
    expect(within(dialog).queryByRole('img', { name: `${B18}, front view` })).toBeNull()
    await user.click(within(itemOf(dialog, 'Slab door')).getByRole('button', { name: 'Start from this door' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Slab door' })).toBeTruthy()
    expect(await screen.findByText('Started this piece from Slab door. Undo takes it back to empty.')).toBeTruthy()
    await settled()
    expect(store().undoStack).toHaveLength(1)
    expect(model().boards.length).toBe(starter('Slab door').boards.length)
  })
})

describe('the stage’s words', () => {
  const HINT = (piece: string) =>
    `Drag to turn the ${piece}. Click a part to see its sizes, or the magnifier beside a joint size to see a joint up close.`
  const RAIL_HINT = (piece: string) => `Drag to turn the ${piece}. The round buttons at the ends of the rail show its joint up close.`

  it('say cabinet on a cabinet: the stage, its hint and a picked rail’s hint', async () => {
    const { m, door } = b18()
    const { user } = await open(m)
    const region = screen.getByRole('region', { name: 'The cabinet' })
    expect(screen.queryByRole('region', { name: 'The door' })).toBeNull()
    expect(within(region).getByText(HINT('cabinet'))).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/turn the door/)

    // A rail of its door picked: the round buttons show, and the hint says so, of the cabinet.
    const hung = must(readDoor(designerData(m, CUT_OPTS).model!, door))
    const rail = must(hung.parts.find((p) => p.role === 'rail' && closeUpRail(hung, groupOf(hung, p.id)?.key ?? '')))
    await user.click(faces(rail.id)[0])
    expect(screenState().pick).toEqual({ part: rail.id })
    expect(within(region).getAllByRole('button', { name: /^See the .* joint up close$/ }).length).toBeGreaterThan(0)
    expect(within(region).getByText(RAIL_HINT('cabinet'))).toBeTruthy()
  })

  it('say door on a door, as before', async () => {
    const { user } = await open(starter('Three-panel door', { name: 'Pocket door' }))
    const region = screen.getByRole('region', { name: 'The door' })
    expect(screen.queryByRole('region', { name: 'The cabinet' })).toBeNull()
    expect(within(region).getByText(HINT('door'))).toBeTruthy()
    await user.click(faces('brd_three_panel_4')[0])
    expect(within(region).getByText(RAIL_HINT('door'))).toBeTruthy()
  })
})

describe('saving', () => {
  it('a cabinet saves to the Cases shelf', async () => {
    const { m } = b18()
    const { user, api } = await open(m)
    await user.click(within(banner()).getByRole('button', { name: 'Save as a new style' }))
    const pop = screen.getByRole('dialog', { name: 'Save as a new style' })
    const name = within(pop).getByLabelText('Name on the Cases shelf') as HTMLInputElement
    expect(name.value).toBe(`${B18}, 18 × 34 1/2`)
    expect(
      within(pop).getByText('Saves this cabinet as it is now: its numbers, joints and hardware. Cabinets already made from a style never change when the style does.'),
    ).toBeTruthy()
    await user.click(within(pop).getByRole('button', { name: 'Save to the Cases shelf' }))

    expect(await screen.findByText(`Saved “${B18}, 18 × 34 1/2” to the Cases shelf.`)).toBeTruthy()
    expect(api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'cases', name: `${B18}, 18 × 34 1/2`, model_id: m.id })
    expect(store().undoStack).toHaveLength(0)
  })
})

// The drawing's options with nothing picked, lit or hovered.
function plain(): DoorDrawOpts {
  return { apart: false, pick: null, hoverPart: null, lit: new Set(), dropFace: null }
}
