import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor, within, act } from '@testing-library/react'
import { evaluateRules, jointLayout, makeEmptyModel, oldStarters, partNames, sameInSiblings, seqIds, SHOP_DEFAULTS, splitSection, upgradeDoc } from '@tenon/core'
import type { FrameBlock, HardwarePlacement, Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { frac, inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { REMOTE_TOAST } from '../ui/useCommit.js'
import { cutOf } from './fixtures.js'
import type { StarterName } from './fixtures.js'
import { renderScreen } from './harness.js'

// Door design §9 ("Done when"), walked through the screen the way Brian would, with the real engine
// (only the network is the harness's): build 1, doors of any layout, Task 19. One `it` for each of
// the design's eight items, and one for the coverage map's glass-front cabinet door. Every change
// is clicked, typed or stepped on the screen; the model is only read, to tell which part is which.
// After every step: nothing refused, no "NaN" anywhere on the page, and no console error.

type User = ReturnType<typeof renderScreen>['user']
type Harness = ReturnType<typeof renderScreen>

const START = 'Start from this door' // on an empty piece (the Doors shelf, Shelf.tsx)

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => store().model!
const door = (): Door => readDoor(model())!
const banner = () => screen.getByRole('banner')
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const stage = () => screen.getByRole('region', { name: 'The door' })
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const tray = () => screen.getByRole('contentinfo', { name: 'Hardware to place' })
const card = () => side().querySelector<HTMLElement>('.card')!
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const heads = () => within(card()).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const lines = () => [...card().querySelectorAll('.place, .cnote')].map((p) => p.textContent)
const button = (name: string | RegExp) => within(card()).getByRole('button', { name }) as HTMLButtonElement
const group = (name: string) => within(card()).getByRole('group', { name })
const pressed = (of: string) =>
  within(group(of))
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)
const settled = () => waitFor(() => expect(store().saving).toBe(false))

// ── The cut list ──
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const woodRows = () =>
  [...cut().querySelectorAll<HTMLTableRowElement>('table tbody:not(.glassrows) tr')].filter((r) => !r.closest('.hwt') && r.querySelector('th button'))
const glassRows = () => [...cut().querySelectorAll<HTMLTableRowElement>('table tbody.glassrows tr')].filter((r) => r.querySelector('td'))
const hardwareRows = () => [...cut().querySelectorAll<HTMLTableRowElement>('.hwt table tbody tr')]
const rowName = (r: Element) => r.querySelector('th button')?.textContent ?? ''
const qtyOf = (r: Element) => Number(r.querySelectorAll('td')[0].textContent)
const rowNotes = (r: Element): string[] => [...r.querySelectorAll('th .rnote')].map((n) => n.textContent ?? '')
// The rows of the boards called `name`: a row names its boards together ("Left stile / Right stile"), a part in a
// section says which ("Panel, lower section"), and parts of one kind are numbered ("Middle rail 1").
const rowsNamed = (name: string) =>
  woodRows().filter((r) => rowName(r).split(' / ').some((n) => n === name || n.startsWith(`${name},`) || new RegExp(`^${name} \\d+$`).test(n)))
const count = (name: string) => rowsNamed(name).reduce((n, r) => n + qtyOf(r), 0)
// A cut row as written: its count, then its three sizes as they read (the cells' own labels).
const written = (r: Element): string[] => {
  const [qty, ...cells] = [...r.querySelectorAll('td')]
  return [qty.textContent ?? '', ...cells.map((c) => c.getAttribute('aria-label') ?? '')]
}
// The whole cut list as text, row by row: what a person reads.
const cutText = (): string[] =>
  [...cut().querySelectorAll('tr')].map((r) => [...r.querySelectorAll('th, td')].map((c) => c.getAttribute('aria-label') ?? c.textContent ?? '').join(' | '))

// ── The drawing ──
const facesOf = (id: string) => [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${id}"]`)]
// What is drawn, part by part, whatever order the paths come in.
const drawn = (): string[] =>
  [...stage().querySelectorAll<SVGPathElement>('path[data-part]')]
    .map((p) => [p.dataset.part, p.dataset.axis, p.dataset.sign, p.getAttribute('d'), p.getAttribute('fill')].join('|'))
    .sort()

// What a layout is, for comparing one before and after an undo or a redo: its parts and numbers,
// whatever order they are listed in (an undo adds back to the end of a list), with no rev.
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
const shape = (m: Model) => ({
  boards: byId(m.boards),
  joints: byId(m.joints),
  openings: byId(m.openings),
  blocks: byId(m.blocks),
  numbers: [...(m.piece?.numbers ?? [])].sort((p, q) => p.name.localeCompare(q.name)),
  hardware: byId(m.hardware),
})
// `cut` is the cut list's rows in the order they are shown; `rows` the same rows, whatever the order (an undo adds a
// part back to the end of the board list, so two rows of one name can trade places: the contract is by id).
const look = () => ({ shape: shape(model()), cut: cutText(), rows: [...cutText()].sort(), drawn: drawn() })

let errors: ReturnType<typeof vi.spyOn>

// Less motion asked for, and nothing else: the phone's width doesn't match, and the drawing doesn't
// ease from one edit to the next (a face found on the drawing is the face clicked).
beforeEach(() => {
  errors = vi.spyOn(console, 'error')
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

// After every step: nothing refused (not by the engine, not by the screen's own checks), no NaN
// anywhere on the page or in the drawing, and nothing written to the console as an error.
function fine(what: string) {
  expect(screen.queryByRole('alert'), `${what}: a refusal shows`).toBeNull()
  expect(store().refusal, `${what}: the engine refused`).toBeNull()
  expect(screenState().localRefusal, `${what}: the screen refused`).toBeNull()
  expect(document.body.textContent, `${what}: NaN in the text`).not.toMatch(/NaN|Infinity/)
  expect(document.body.innerHTML, `${what}: NaN in the page`).not.toMatch(/NaN/)
  expect(errors, `${what}: a console error`).not.toHaveBeenCalled()
}

// ── Doing things ──

// Opens `m` on the screen and waits for it, and How I build, to arrive.
async function openPiece(m: Model, heading: string): Promise<Harness> {
  const harness = renderScreen(m)
  await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name: heading })
  await waitFor(() => expect(harness.api.getHowIBuild).toHaveBeenCalled())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0)) // the shop's defaults arrive
  })
  return harness
}

// Starts `name` from the Doors shelf on an empty piece: the piece becomes that door.
async function begin(name: StarterName): Promise<Harness> {
  const empty = makeEmptyModel('mdl_hall', 'Untitled')
  const harness = renderScreen(empty)
  const { user, api } = harness
  await screen.findByRole('heading', { level: 1, name: 'Untitled' }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await user.click(within(stage()).getByRole('button', { name: 'Doors shelf' }))
  const shelf = await screen.findByRole('dialog', { name: 'Doors shelf' })
  await waitFor(() => expect(within(shelf).getAllByRole('button', { name: START })).toHaveLength(9)) // the nine starters
  const item = within(shelf).getByRole('img', { name: `${name}, front view` }).closest('.item') as HTMLElement
  await user.click(within(item).getByRole('button', { name: START }))
  await screen.findByRole('heading', { level: 1, name })
  await settled()
  await waitFor(() => expect(api.getHowIBuild).toHaveBeenCalled())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0)) // the shop's defaults arrive
  })
  fine(`start from ${name}`)
  return harness
}

// Clicks a part of the door on the drawing: it is picked and its card opens.
async function pickOn(user: User, id: string) {
  const faces = facesOf(id)
  expect(faces.length, `${id} is drawn`).toBeGreaterThan(0)
  await user.click(faces[0])
  expect(screenState().pick, `${id} is picked`).toEqual({ part: id })
}

// Clicks a number's chip in the column, puts `text` in the input that replaces it and presses Enter.
async function typeNumber(user: User, label: string, text: string) {
  const chip = () => within(column()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) })
  await user.click(chip())
  const box = within(column()).getByRole('textbox', { name: label })
  await user.clear(box)
  await user.paste(text)
  await user.keyboard('{Enter}')
  fine(`${label} ${text}`)
  // The chip came back under the pointer, which a browser would enter and later leave; jsdom's pointer
  // still thinks it is over the chip that was replaced, so it would never leave the new one, and the
  // parts the number lights would stay lit.
  await user.hover(chip())
  await user.unhover(chip())
}

// ── The tray ──
type Face = [part: string, axis: number, sign: number] // a face of the drawing: its part, world axis and which way
const trayItem = (name: string) => within(tray()).getAllByRole('button').find((b) => b.querySelector('.hwn')!.textContent === name)!
function corners(path: SVGPathElement): [number, number][] {
  return [...(path.getAttribute('d') ?? '').matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])])
}
const facePath = ([part, axis, sign]: Face): SVGPathElement => {
  const found = [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${part}"][data-axis="${axis}"][data-sign="${sign}"]`)].filter(
    (p) => corners(p).length === 4,
  )
  expect(found.length, `${part} ${axis} ${sign} is drawn`).toBeGreaterThan(0)
  return found[0]
}
// A point on a face as drawn: `along` of the way down its longer side, half way across the other.
function pointOn(path: SVGPathElement, along: number): { clientX: number; clientY: number } {
  const [p0, p1, , p3] = corners(path)
  const e1 = [p1[0] - p0[0], p1[1] - p0[1]]
  const e2 = [p3[0] - p0[0], p3[1] - p0[1]]
  const [a, b] = Math.hypot(e1[0], e1[1]) >= Math.hypot(e2[0], e2[1]) ? [along, 0.5] : [0.5, along]
  return { clientX: p0[0] + a * e1[0] + b * e2[0], clientY: p0[1] + a * e1[1] + b * e2[1] }
}
// Arms a tray item and clicks a face of the door with it, `along` of the way down the face's longer
// side: the new item is placed there and picked.
async function place(user: User, name: string, face: Face, along: number): Promise<HardwarePlacement> {
  await settled()
  await waitFor(() => expect(within(tray()).getAllByRole('button').length).toBeGreaterThan(0))
  const before = model().hardware.length
  await user.click(trayItem(name))
  const path = facePath(face)
  await user.pointer({ keys: '[MouseLeft]', target: path, coords: pointOn(path, along) })
  fine(`placing ${name}`)
  expect(model().hardware).toHaveLength(before + 1)
  const placed = model().hardware[before]
  expect(screenState().pick).toEqual({ hw: placed.id })
  return placed
}

// ── Reading the layout ──
const mullions = () => door().groups.filter((g) => g.dir === 'mullions').flatMap((g) => g.ids)
const rails = () => door().groups.filter((g) => g.which === 'divider' && g.dir === 'rails').flatMap((g) => g.ids)
const centreOf = (id: string, axis: 0 | 1) => {
  const box = door().partById[id].box
  return (box.min[axis] + box.max[axis]) / 2
}
const sizesOf = (id: string) => door().partById[id].board.dims
// The panels, the highest first.
const panelsFromTop = () => [...door().panels].sort((p, q) => door().partById[q].box.min[1] - door().partById[p].box.min[1])

describe('door design §9: done when', () => {
  it('1. a one-panel door, one mullion, the width changed: the mullion stays centred and both panels follow', async () => {
    const { user } = await begin('Shaker cabinet door')
    expect(door().panels).toHaveLength(1)

    await pickOn(user, door().panels[0])
    expect(heads()[0]).toBe('Divide this panel')
    await user.click(button('Add a mullion'))
    fine('add a mullion')
    await settled()
    expect(door().panels).toHaveLength(2)
    expect(mullions()).toHaveLength(1)
    const [mullion] = mullions()
    expect(centreOf(mullion, 0)).toBeCloseTo(7.5, 6)
    expect(count('Panel')).toBe(2)
    const [panel] = rowsNamed('Panel')
    const before = written(panel)
    const widths = door().panels.map((p) => sizesOf(p).w)

    await typeNumber(user, 'Width', '18')
    await settled()
    expect(model().piece!.size[0]).toBe(18)
    // the mullion is still in the middle, and both panels are 1 1/2″ wider: half of the 3″ added
    expect(centreOf(mullion, 0)).toBeCloseTo(9, 6)
    expect(door().panels).toHaveLength(2)
    door().panels.forEach((p, i) => expect(sizesOf(p).w).toBeCloseTo(widths[i] + 1.5, 6))
    expect(count('Panel')).toBe(2)
    const after = written(rowsNamed('Panel')[0])
    expect(after).not.toEqual(before)
    expect(after[0]).toBe(before[0]) // the same two panels
    fine('the door is 18 wide')
  }, 60_000)

  it('2. layout B: two middle rails, then a mullion in a section and "Do the same in the other 2 panels"', async () => {
    const { user } = await begin('Three-panel door')
    expect(door().panels).toHaveLength(3)
    expect(rails()).toHaveLength(2)

    await pickOn(user, panelsFromTop()[0])
    await user.click(button('Add a mullion'))
    fine('a mullion in the top panel')
    await settled()
    expect(door().panels).toHaveLength(4)
    expect(mullions()).toHaveLength(1)

    await pickOn(user, mullions()[0])
    expect(title()).toBe('Mullion')
    await user.click(button('Do the same in the other 2 panels'))
    fine('the same in the other 2 panels')
    await settled()
    expect(door().panels).toHaveLength(6)
    expect(mullions()).toHaveLength(3)
    expect(rails()).toHaveLength(2)
    expect(count('Panel')).toBe(6)
    // nothing is left to match
    expect(within(card()).queryByRole('button', { name: /^Do the same/ })).toBeNull()
    // a mullion in each of the three rows, in the middle of the door
    for (const m of mullions()) expect(centreOf(m, 0)).toBeCloseTo(21, 6)
    expect(new Set(mullions().map((m) => Math.round(centreOf(m, 1)))).size).toBe(3)
  }, 60_000)

  it('3. layout C: a middle rail, then a mullion in the top section only', async () => {
    const { user } = await begin('Shaker cabinet door')
    await pickOn(user, door().panels[0])
    await user.click(button('Add a rail'))
    fine('a middle rail')
    await settled()
    expect(door().panels).toHaveLength(2)
    expect(rails()).toHaveLength(1)
    const [rail] = rails()

    const [top] = panelsFromTop()
    const bottom = door().panels.find((p) => p !== top)!
    await pickOn(user, top)
    await user.click(button('Add a mullion'))
    fine('a mullion in the top section')
    await settled()
    expect(door().panels).toHaveLength(3)
    expect(mullions()).toHaveLength(1)
    expect(rails()).toEqual([rail])
    // the mullion stands in the top section, above the rail, and the bottom section is still one panel
    const [mullion] = mullions()
    expect(centreOf(mullion, 1)).toBeGreaterThan(door().partById[rail].box.max[1])
    expect(door().partById[mullion].box.max[1]).toBeGreaterThan(door().partById[rail].box.max[1])
    expect(door().panels).toContain(bottom)
    expect(sizesOf(bottom).w).toBeGreaterThan(sizesOf(door().panels.find((p) => p !== bottom)!).w)
    expect(count('Panel')).toBe(3)
    // the model's layout says the same: the root is split by the rail, and only its upper section by a mullion
    const root = (door().block as { root: { split: { dir: string; sections: { split: { dir: string } | null }[] } } }).root
    expect(root.split.dir).toBe('rails')
    expect(root.split.sections.map((s) => s.split?.dir ?? null)).toEqual([null, 'mullions'])
  }, 60_000)

  it('4. a six-panel passage door with the lock rail centred 36" from the bottom', async () => {
    const { user } = await begin('Six-panel door')
    expect(door().panels).toHaveLength(6)
    await user.click(within(cut()).getByRole('button', { name: 'Lock rail' }))
    expect(title()).toBe('Lock rail')
    expect(pressed('Spacing')).toEqual(['Set'])
    expect(within(card()).getByText('Centre, from the bottom of the door')).toBeTruthy()
    expect(button('Lock rail, centre from the bottom, 36″. Click to change.')).toBeTruthy()
    const lock = (screenState().pick as { part: string }).part
    expect(centreOf(lock, 1)).toBeCloseTo(36, 6)
    expect(count('Lock rail')).toBe(1)
    fine('the lock rail')
  }, 60_000)

  it('5. glass in a cabinet door: the rabbet, the stops and the glass in the cut list, held three ways', async () => {
    const { user } = await begin('Glass over panel')
    // the door starts with glass in its top section, held by routing after glue-up
    expect(door().parts.filter((p) => p.role === 'glass')).toHaveLength(1)
    const glass = door().parts.find((p) => p.role === 'glass')!.id
    await user.click(within(glassRows()[0]).getByRole('button', { name: 'Glass' }))
    expect(title()).toBe('Glass')
    expect(screenState().pick).toEqual({ part: glass })
    const heldBy = (name: string) => within(group('How the glass is held')).getByRole('button', { name }) as HTMLButtonElement
    const glassCut = () => glassRows().map((r) => [rowName(r), ...written(r), ...rowNotes(r)])
    const stepped = () => model().joints.filter((j) => j.type === 'mortise_tenon' && (j.params as { step: number }).step > 0)
    const rabbetNotes = () => woodRows().flatMap((r) => rowNotes(r).filter((n) => n.startsWith('Rabbet')))
    const notesOf = (name: string) => rowNotes(rowsNamed(name)[0])
    const SHOULDERS = '10 1/2″ between shoulders'
    const GLASS = ['Glass', '1', '23 1/4', '11 1/8', '1/8', '1/8″ glass']

    // groove, then rout: the parts round the glass say they are routed after glue-up, the shoulders are square
    const ROUT = 'Rabbet 3/8″ × 1/2″ on the back, routed after glue-up inside the glass opening; square the corners by hand.'
    expect(pressed('How the glass is held')).toEqual(['Groove, then rout'])
    expect(count('Glass stop')).toBe(4)
    expect(glassCut()).toEqual([GLASS])
    for (const name of ['Top rail', 'Middle rail']) {
      expect(notesOf(name)).toContain(SHOULDERS)
      expect(notesOf(name)).toContain(ROUT)
    }
    expect(notesOf('Bottom rail').some((n) => n.startsWith('Rabbet'))).toBe(false) // it doesn't touch the glass
    expect(stepped()).toHaveLength(0)
    expect(lines()).toEqual(['Grooved like a panel. After glue-up, rout the back of the groove away and square the corners.'])
    fine('groove, then rout')
    const rout = look()

    // rabbet first: the stepped shoulders appear on the joints, and the rails say how long they are on the back
    await user.click(heldBy('Rabbet first'))
    fine('rabbet first')
    await settled()
    const FIRST = 'Rabbet 3/8″ × 1/2″ on the back before glue-up; long-and-short shoulders.'
    expect(pressed('How the glass is held')).toEqual(['Rabbet first'])
    expect(lines()).toEqual(['Rabbeted before glue-up. The rails get long-and-short shoulders.'])
    expect(stepped()).toHaveLength(4) // the four corners round the glass
    for (const name of ['Top rail', 'Middle rail']) {
      expect(notesOf(name)).toContain(`${SHOULDERS}, 11 1/4″ on the back`)
      expect(notesOf(name)).toContain(FIRST)
      expect(notesOf(name)).not.toContain(ROUT)
    }
    expect(notesOf('Left stile')).toContain(FIRST)
    expect(notesOf('Bottom rail')).not.toContain(FIRST)
    expect(count('Glass stop')).toBe(4)
    expect(glassCut()).toEqual([GLASS])
    expect(model().openings.find((o) => o.name === 'Glass')).toMatchObject({ rabbet: { way: 'first' } })
    const first = look()
    expect(first.cut).not.toEqual(rout.cut)

    // in the groove: no stops, no rabbet anywhere, and the glass says to bed it in silicone
    await user.click(heldBy('In the groove'))
    fine('in the groove')
    await settled()
    expect(pressed('How the glass is held')).toEqual(['In the groove'])
    expect(lines()).toEqual(["Set in the groove. It can't be replaced without taking the door apart."])
    expect(count('Glass stop')).toBe(0)
    expect(door().parts.some((p) => p.role === 'stop')).toBe(false)
    expect(rabbetNotes()).toEqual([])
    expect(stepped()).toHaveLength(0)
    expect(glassCut()).toEqual([[...GLASS, 'The groove is wider than the glass: bed it in glazing silicone.']])
    expect(model().openings.find((o) => o.name === 'Glass')).toMatchObject({ rabbet: null })
    expect(facesOf(door().parts.find((p) => p.role === 'glass')!.id).length).toBeGreaterThan(0) // still drawn
    expect(look().cut).not.toEqual(first.cut)

    // and back to groove, then rout: the cut list is what it was
    await user.click(heldBy('Groove, then rout'))
    fine('groove, then rout again')
    await settled()
    expect(look().cut).toEqual(rout.cut)
  }, 60_000)

  it('6. undo every step back to the start, then redo them all: the drawing and the cut list match at each step', async () => {
    const { user } = await begin('Shaker cabinet door')
    const undo = () => within(banner()).getByRole('button', { name: 'Undo' }) as HTMLButtonElement
    const redo = () => within(banner()).getByRole('button', { name: 'Redo' }) as HTMLButtonElement
    // seen[0] is the door as started from the shelf; each step after adds one entry
    // Nothing picked when one is taken, as an undo leaves the drawing (a picked part is painted another colour).
    const snap = async () => {
      await user.click(stage().querySelector('rect[data-bg]')!)
      expect(screenState().pick).toBeNull()
      return look()
    }
    const seen = [await snap()]
    const steps = store().undoStack.length // the start itself is one step
    expect(steps).toBe(1)
    const step = async (what: string, run: () => Promise<void>) => {
      await run()
      fine(what)
      await settled()
      expect(store().undoStack, `${what} is one undo step`).toHaveLength(steps + seen.length)
      const now = await snap()
      expect(now.shape, `${what} changed the door`).not.toEqual(seen[seen.length - 1].shape)
      seen.push(now)
    }

    // a layout of every kind of edit: a split, a number, a position, a second split, glass held two ways, hardware
    await step('a mullion', async () => {
      await pickOn(user, door().panels[0])
      await user.click(button('Add a mullion'))
    })
    await step('the width', () => typeNumber(user, 'Width', '18'))
    await step('the mullion set', async () => {
      await pickOn(user, mullions()[0])
      await user.click(button('Set'))
    })
    await step('a rail in the right panel', async () => {
      const [, right] = [...door().panels].sort((p, q) => door().partById[p].box.min[0] - door().partById[q].box.min[0])
      await pickOn(user, right)
      await user.click(button('Add a rail'))
    })
    await step('glass in the left panel', async () => {
      const [left] = [...door().panels].sort((p, q) => door().partById[p].box.min[0] - door().partById[q].box.min[0])
      await pickOn(user, left)
      await user.click(within(group('What the section holds')).getByRole('button', { name: 'Glass' }))
    })
    await step('rabbet first', async () => {
      await pickOn(user, door().parts.find((p) => p.role === 'glass')!.id)
      await user.click(within(group('How the glass is held')).getByRole('button', { name: 'Rabbet first' }))
    })
    await step('a hinge', async () => {
      await place(user, 'Butt hinge', [door().stileR!, 0, 1], 0.5)
    })
    const done = seen.length - 1 // the steps after the start
    expect(done).toBe(7)
    expect(store().undoStack).toHaveLength(steps + done)

    // undo every step: the model, the cut list and the drawing are what each earlier step left
    for (let i = done - 1; i >= 0; i--) {
      await user.click(undo())
      await settled()
      fine(`undo to step ${i}`)
      expect(screenState().pick, 'an undo leaves nothing picked').toBeNull()
      const now = look()
      expect(now.shape, `undo to step ${i}`).toEqual(seen[i].shape)
      expect(now.rows, `undo to step ${i}: the cut list`).toEqual(seen[i].rows)
      expect(now.drawn, `undo to step ${i}: the drawing`).toEqual(seen[i].drawn)
    }
    expect(door().panels).toHaveLength(1) // the door as it started
    expect(mullions()).toHaveLength(0)
    expect(model().piece!.size[0]).toBe(15)
    expect(look().cut, 'back at the start: the cut list, row for row').toEqual(seen[0].cut)

    // one more undo takes the door back to the empty piece
    await user.click(undo())
    await settled()
    fine('undo the start')
    expect(model().boards).toHaveLength(0)
    expect(drawn()).toEqual([])
    expect(undo().disabled).toBe(true)

    // redo them all, one by one
    for (let i = 0; i <= done; i++) {
      await user.click(redo())
      await settled()
      fine(`redo to step ${i}`)
      expect(screenState().pick, 'a redo leaves nothing picked').toBeNull()
      const now = look()
      expect(now.shape, `redo to step ${i}`).toEqual(seen[i].shape)
      expect(now.rows, `redo to step ${i}: the cut list`).toEqual(seen[i].rows)
      expect(now.drawn, `redo to step ${i}: the drawing`).toEqual(seen[i].drawn)
    }
    expect(redo().disabled).toBe(true)
    expect(look().cut, 'forward again: the cut list, row for row').toEqual(seen[done].cut)
    expect(store().undoStack).toHaveLength(steps + done)
  }, 90_000)

  it('7. Claude makes layout B through the connector, and it appears on the screen', async () => {
    const { user, api } = await begin('Shaker cabinet door')
    const id = model().id
    const frame = () => api.docs.get(id)!.blocks[0] as FrameBlock
    // what the connector's tools do (split_section, then same_split_in_other_panels): the edits are
    // core's, each one batch; the harness applies it on the server and tells the screen, which refetches
    await api.serverEdit(splitSection(api.docs.get(id)!, frame().id, frame().root.id, 'rails', 2, SHOP_DEFAULTS, seqIds('c1')))
    await waitFor(() => expect(door().panels).toHaveLength(3))
    expect(screenState().toast?.msg).toBe(REMOTE_TOAST)
    expect(count('Panel')).toBe(3)
    fine('two middle rails by the connector')

    const lowest = frame().root.split!.sections[0].id
    await api.serverEdit(splitSection(api.docs.get(id)!, frame().id, lowest, 'mullions', 1, SHOP_DEFAULTS, seqIds('c2')))
    await waitFor(() => expect(door().panels).toHaveLength(4))
    await api.serverEdit(sameInSiblings(api.docs.get(id)!, frame().id, lowest, SHOP_DEFAULTS, seqIds('c3')))
    await waitFor(() => expect(door().panels).toHaveLength(6))
    await settled()

    // the screen has what the server has: six panels, two middle rails, a mullion in each row
    expect(model().rev).toBe(api.docs.get(id)!.rev)
    expect(rails()).toHaveLength(2)
    expect(mullions()).toHaveLength(3)
    expect(count('Panel')).toBe(6)
    expect(count('Middle rail')).toBe(2)
    expect(count('Mullion')).toBe(3)
    for (const part of [...rails(), ...mullions(), ...door().panels]) expect(facesOf(part).length, `${part} is drawn`).toBeGreaterThan(0)
    for (const m of mullions()) expect(centreOf(m, 0)).toBeCloseTo(7.5, 6)
    expect(screenState().toast?.msg).toBe(REMOTE_TOAST)
    fine('layout B by the connector')

    // and it is a layout he can work on: pick one of its mullions on the drawing
    await pickOn(user, mullions()[0])
    expect(title()).toMatch(/^Mullion/)
    fine('the connector layout is picked')
  }, 60_000)

  it('8. the pocket door he already has opens unchanged, its middle rails now separate parts', async () => {
    // The door as the first seeding stored it: one middle rail repeated, one panel repeated. Its cut
    // list and its boards, as the engine has them before the server converts it at start.
    const old = oldStarters().find((o) => o.name === 'Three-panel door')!.doc
    const was = evaluateRules(old).model
    const wasCut = cutOf(was)
    expect(was.blocks).toEqual([])
    expect(was.boards.filter((b) => b.generated).map((b) => b.id)).toEqual(['brd_rail_mid__1', 'brd_panel__1', 'brd_panel__2'])

    const up = upgradeDoc(old)
    expect(up.converted).toBe('frame')
    const { user } = await openPiece(up.doc, 'Three-panel door')
    fine('the converted door opens')

    // the same cut list, to the last note: the engine's rows before and after the conversion
    expect(cutOf(model()).rows).toEqual(wasCut.rows)
    // and as the screen writes it: every size of every row the old door cut
    const sizes = (name: string) => written(woodRows().find((r) => rowName(r).split(' / ').includes(name))!).slice(0, 4)
    const wasRow = (id: string) => wasCut.rows.find((r) => r.boardIds.includes(id))!
    const written4 = (id: string, qty: number) => [String(qty), frac(wasRow(id).finished.l).s, frac(wasRow(id).finished.w).s, frac(wasRow(id).finished.t).s]
    expect(sizes('Left stile')).toEqual(written4('brd_stile_l', 2)) // the two stiles are one row
    expect(sizes('Top rail')).toEqual(written4('brd_rail_top', 1))
    expect(sizes('Bottom rail')).toEqual(written4('brd_rail_bottom', 1))
    expect(sizes('Lock rail')).toEqual(written4('brd_rail_mid', 2)) // two middle rails, cut the same
    // three panels, each glued up from the four strips the old cut list had
    const strip = wasRow('brd_panel').finished
    expect(wasRow('brd_panel').qty).toBe(12)
    expect(sizes('Panel')).toEqual(['3', frac(strip.l).s, frac(strip.w * 4).s, frac(strip.t).s])
    expect(count('Panel')).toBe(3)

    // every board is where it was, the same size, with the id it had (the new rules work a third of
    // a height out in another order, so a size may differ in its last binary digit)
    const near = (got: number[], want: number[], what: string) => got.forEach((x, i) => expect(x, what).toBeCloseTo(want[i], 9))
    for (const b of was.boards) {
      const now = model().boards.find((x) => x.id === b.id)!
      expect(now, b.id).toBeTruthy()
      near([now.dims.l, now.dims.w, now.dims.t], [b.dims.l, b.dims.w, b.dims.t], `${b.id} size`)
      near([...now.transform.pos, ...now.transform.rot], [...b.transform.pos, ...b.transform.rot], `${b.id} place`)
    }
    expect(model().boards).toHaveLength(was.boards.length)

    // the middle rails are separate parts now: two boards of their own, each its own card
    expect(model().boards.filter((b) => b.generated)).toEqual([])
    expect(door().groups.find((g) => g.which === 'divider')!.ids).toEqual(['brd_rail_mid', 'brd_rail_mid__1'])
    await pickOn(user, 'brd_rail_mid')
    expect(title()).toBe('Lock rail')
    await pickOn(user, 'brd_rail_mid__1')
    expect(title()).toBe('Intermediate rail')
    await user.click(within(cut()).getByRole('button', { name: 'Lock rail / Intermediate rail' }))
    expect(title()).toBe('Lock rail')
    expect(door().panels).toEqual(['brd_panel', 'brd_panel__1', 'brd_panel__2'])
    fine('the converted door, part by part')
  }, 60_000)

  it('9. a glass-front cabinet door on two butt hinges: the cut list has the glass, four stops and the hinges', async () => {
    const { user } = await begin('Shaker cabinet door')
    await pickOn(user, door().panels[0])
    await user.click(within(group('What the section holds')).getByRole('button', { name: 'Glass' }))
    fine('the panel is glass')
    await settled()
    expect(door().panels).toHaveLength(0)
    expect(door().parts.filter((p) => p.role === 'glass')).toHaveLength(1)

    // hung on the right stile's edge, near the top and the bottom
    const stile = door().stileR!
    const hinges: HardwarePlacement[] = []
    for (const along of [0.12, 0.88]) hinges.push(await place(user, 'Butt hinge', [stile, 0, 1], along))
    await settled()
    expect(model().hardware.map((h) => [h.type.kind, h.on])).toEqual([
      ['butt_hinge', stile],
      ['butt_hinge', stile],
    ])
    expect(hinges.map((h) => h.id)).toEqual(model().hardware.map((h) => h.id))

    // the cut list: the glass on its own, four stops in the wood, and the hinges
    expect(glassRows()).toHaveLength(1)
    expect(rowName(glassRows()[0])).toBe('Glass')
    expect(count('Glass stop')).toBe(4)
    expect(count('Panel')).toBe(0)
    expect(hardwareRows().map((r) => [rowName(r), r.querySelectorAll('td')[0].textContent])).toEqual([['Butt hinge, 3″', '2']])
    fine('the glass-front door')
  }, 60_000)

  it('10. layout A plus a rail in each column: each rail end, the mortises and the story sticks are the engine’s (R64)', async () => {
    const { user } = await begin('Three-panel door')
    // the middle rails out: one panel; then a mullion (layout A)
    await pickOn(user, rails()[0])
    await user.click(button('Remove these 2 middle rails'))
    fine('the middle rails removed')
    await settled()
    expect(door().panels).toHaveLength(1)
    await pickOn(user, door().panels[0])
    await user.click(button('Add a mullion'))
    fine('a mullion')
    await settled()
    // a rail in each column: each goes from a stile into the mullion
    const [leftPanel, rightPanel] = [...door().panels].sort((p, q) => centreOf(p, 0) - centreOf(q, 0))
    for (const panel of [leftPanel, rightPanel]) {
      await pickOn(user, panel)
      await user.click(button('Add a rail'))
      fine('a rail in a column')
      await settled()
    }
    const [mullion] = mullions()
    const [leftRail, rightRail] = [...rails()].sort((p, q) => centreOf(p, 0) - centreOf(q, 0))
    const { stileL, stileR } = door()
    expect([stileL, stileR].every(Boolean)).toBe(true)

    // The engine's layout of the joint where `b`'s end goes into `a`, and what the screen says of it.
    const lay = (a: string, b: string) => {
      const m = model()
      const board = (id: string) => m.boards.find((x) => x.id === id)!
      const joint = m.joints.find((j) => j.a === a && j.b === b)!
      if (joint.type !== 'mortise_tenon') throw new Error('not a mortise and tenon')
      return jointLayout(board(a), board(b), joint.params)!
    }
    const tenon = (l: ReturnType<typeof lay>) =>
      `tenon ${inT(l.tenonBands[0][1] - l.tenonBands[0][0])} wide, ${inT(l.depth)} long, ${inT(l.tenonThk)} thick`
    const nameOf = (id: string) => partNames(model(), door().block)[id]
    const notesOf = (id: string) => rowNotes(woodRows().find((r) => rowName(r).split(' / ').includes(nameOf(id)))!)
    const stick = (name: string) =>
      [...within(cut()).getByRole('table', { name: `${name} layout (story stick)` }).querySelectorAll('tbody tr')].map((r) =>
        [...r.children].map((c) => c.textContent),
      )
    const span = (b: [number, number]) => `${frac(b[0]).s} to ${frac(b[1]).s}`
    const edges = (id: string) => span([door().partById[id].box.min[1], door().partById[id].box.max[1]])

    // each rail's two ends, each at the engine's length for its own joint
    expect([lay(stileL!, leftRail).depth, lay(mullion, leftRail).depth]).toEqual([3, 2.375])
    expect(notesOf(leftRail)).toContain(`At the stile end, ${tenon(lay(stileL!, leftRail))}; at the mullion end, ${tenon(lay(mullion, leftRail))}`)
    expect(notesOf(leftRail)).toContain('At the stile end, tenon 4″ wide, 3″ long, 1/2″ thick; at the mullion end, tenon 4″ wide, 2 3/8″ long, 1/2″ thick')
    expect(notesOf(rightRail)).toContain(`At the mullion end, ${tenon(lay(mullion, rightRail))}; at the stile end, ${tenon(lay(stileR!, rightRail))}`)
    expect(notesOf(leftRail).join(' ')).not.toContain('at each end')

    // the mullion is mortised for the two rails, the top and bottom rails for the mullion: the engine's depth
    const deep = inT(lay(mullion, leftRail).depth)
    expect(notesOf(mullion)).toContain(`Mortises 1/2″ wide, ${deep} deep; see the mullion layout below`)
    for (const id of [door().groups[0].ids[0], door().groups[1].ids[0]]) {
      expect(notesOf(id)).toContain(`Mortise 1/2″ wide, ${inT(lay(id, mullion).depth)} deep; see the rail layout below`)
    }

    // each stile's stick has its own column's rail; the mullion's has both, at the engine's bands
    const stileRows = (rail: string, into: string) => [nameOf(rail), edges(rail), lay(into, rail).tenonBands.map(span).join(', ')]
    expect(stick('Left stile')).toContainEqual(stileRows(leftRail, stileL!))
    expect(stick('Left stile').map((r) => r[0])).not.toContain(nameOf(rightRail))
    expect(stick('Right stile')).toContainEqual(stileRows(rightRail, stileR!))
    expect(stick('Right stile').map((r) => r[0])).not.toContain(nameOf(leftRail))
    expect(stick(nameOf(mullion))).toEqual([stileRows(leftRail, mullion), stileRows(rightRail, mullion)])

    // then a mullion in the left column, above its rail: the middle rail is mortised for it
    const upperLeft = door().panels.find((p) => centreOf(p, 0) < centreOf(mullion, 0) && centreOf(p, 1) > centreOf(leftRail, 1))!
    await pickOn(user, upperLeft)
    await user.click(button('Add a mullion'))
    fine('a mullion above the left rail')
    await settled()
    const post = mullions().find((id) => id !== mullion)!
    expect(notesOf(leftRail)).toContain(`Mortise 1/2″ wide, ${inT(lay(leftRail, post).depth)} deep; see the rail layout below`)
    expect(notesOf(leftRail)).toContain('At the stile end, tenon 4″ wide, 3″ long, 1/2″ thick; at the mullion end, tenon 4″ wide, 2 3/8″ long, 1/2″ thick')
    expect(notesOf(rightRail).some((n) => n.startsWith('Mortise'))).toBe(false)
    const along = (b: [number, number]) => span([b[0] - door().partById[stileL!].box.min[0], b[1] - door().partById[stileL!].box.min[0]])
    expect(stick(nameOf(leftRail)).map((r) => [r[0], r[2]])).toEqual([[nameOf(post), lay(leftRail, post).tenonBands.map(along).join(', ')]])
    fine('the cut list and the sticks')
  }, 60_000)
})
