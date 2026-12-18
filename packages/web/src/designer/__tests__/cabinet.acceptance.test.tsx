import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { blockById, doorEntryRefusal, evaluateRules, makeEmptyModel, numberKey, worldAABB } from '@tenon/core'
import type { Block, Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readCabinet } from '../model/cabinet.js'
import type { Cabinet } from '../model/cabinet.js'
import { useScreenStore } from '../screenStore.js'
import { HARNESS_SHOP_SPECIES, renderScreen } from './harness.js'
import type { HarnessJob } from './harness.js'

// The cabinets design's "done when" (§10, build 2a), walked through the screen the way Brian would,
// with the real engine (only the network is the harness's): Task 22. Every change is clicked, typed or
// picked on the screen; the model is only read, to tell which part is which and to check the
// engine's figures. After every step: nothing refused (by the engine or the screen), no "NaN" on the
// page, no rule error, and nothing written to the console as an error.
//
// One walk for items 1 to 7a, in one job with four empty pieces, as Brian would have them on the live
// app: the 18″ base cabinet (B18) on the first, the drawer bank on the second, the wall cabinet (W3030)
// on the third; back to B18; every step undone and redone on each piece; then the Hardware page and How
// I build changed, and a new drawer bank on the fourth. Item 7b on its own: B18's door saved as a style
// and hung in the 36″ base cabinet's pair (B36).
//
// Items 8 and 9 are not walked here: 8 (Claude makes a sink base, a fixed front over a pair, through
// the connector) is packages/server/src/mcp/cabinetTools.test.ts's 'make a sink base'; 9 (the doors he
// already has open unchanged, with the same cut lists) is core's rules/__tests__/door.golden.test.ts and
// the starter documents before and after (Task 3), and the server's stored-door tests on a version-7
// database (Task 15: lib/convertDocs, lib/library).
//
// Where the engine's words or figures differ from the plan's (its section words "upper" and "lower",
// B36's slide support 22 1/4″ long), the test has the engine's; the build notes list them.

type User = ReturnType<typeof renderScreen>['user']
type Harness = ReturnType<typeof renderScreen>

const must = <T,>(v: T | null | undefined, what = 'a value'): T => {
  if (v == null) throw new Error(`expected ${what}`)
  return v
}

const B18 = 'Base cabinet, drawer over door'
const B36 = 'Base cabinet, two drawers over a pair'
const BANK = 'Drawer bank, four drawers'
const WALL = 'Wall cabinet, a pair and two shelves'
const HINGE = 'Concealed hinge, face frame, 1/2″ overlay'
const SIDE = 'Side-mount slide, full extension'
const UNDER = 'Undermount slide, full extension'
const START = 'Start from this cabinet' // on an empty piece (the Cases shelf, Shelf.tsx)

const screenState = () => useScreenStore.getState()
const store = () => useModelStore.getState()
const model = () => must(store().model, 'a model')
const banner = () => screen.getByRole('banner')
const stage = () => screen.getByRole('region', { name: /^The (door|cabinet)$/ })
const side = () => screen.getByRole('complementary', { name: 'The picked part and the cut list' })
const card = () => must(side().querySelector<HTMLElement>('.card'), 'a card')
const title = () => within(card()).getByRole('heading', { level: 2 }).textContent
const subs = () => [...card().querySelectorAll('.sub')].map((s) => s.textContent)
const link = (name: string) => within(card()).getByRole('button', { name })
const group = (name: string) => within(card()).getByRole('group', { name })
const choice = (groupName: string, name: string) => within(group(groupName)).getByRole('button', { name })
const pressed = (groupName: string) => [...group(groupName).querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)
const column = () => screen.getByRole('complementary', { name: 'Your numbers' })
const settled = () => waitFor(() => expect(store().saving).toBe(false))
const tabs = () => within(within(banner()).getByRole('navigation')).getAllByRole('button')
const undoButton = () => within(banner()).getByRole('button', { name: 'Undo' }) as HTMLButtonElement
const redoButton = () => within(banner()).getByRole('button', { name: 'Redo' }) as HTMLButtonElement

// ── The cut panel (CutPanel.tsx): a heading and a table body for each block, then the notes and the hardware ──
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const cutTable = () => must(cut().querySelector('table'), 'the cut table')
const groupTitles = () => [...cutTable().querySelectorAll('tr.grouphead th')].map((th) => th.textContent)
const bodyOf = (name: string): HTMLElement =>
  must(
    [...cutTable().querySelectorAll<HTMLElement>('tbody')].find((b) => b.querySelector('tr.grouphead th')?.textContent === name),
    `the cut list's "${name}" group`,
  )
const rowName = (r: Element) => must(r.querySelector('th button'), 'a row name').textContent ?? ''
const rowsOf = (name: string) => [...bodyOf(name).querySelectorAll<HTMLTableRowElement>('tr')].filter((r) => r.querySelector('th button'))
// A row as written: its name, its count, then its three sizes as they read (the cells' own labels).
const written = (r: Element): string[] => {
  const [qty, ...cells] = [...r.querySelectorAll('td')]
  return [rowName(r), qty.textContent ?? '', ...cells.map((c) => c.getAttribute('aria-label') ?? '')]
}
const rowIn = (group: string, name: string) =>
  must(rowsOf(group).find((r) => rowName(r) === name), `"${name}" in ${group} (it has ${rowsOf(group).map(rowName).join('; ')})`)
const rowNamed = (group: string, name: string): string[] => written(rowIn(group, name))
const rowNotes = (group: string, name: string): string[] => [...rowIn(group, name).querySelectorAll('th .rnote')].map((n) => n.textContent ?? '')
const notes = () => [...cut().querySelectorAll('.gnotes li')].map((li) => li.textContent)
const hwTable = () => must(cut().querySelector('.hwt table'), 'the hardware table')
const hwRows = () =>
  [...hwTable().querySelectorAll('tbody tr')].map((r) => [
    r.querySelector('th .rowpick, th .rowname')?.textContent ?? '',
    ...[...r.querySelectorAll('td')].map((c) => c.textContent),
  ])
// The whole cut list as a person reads it, row by row, whatever order the rows come in (an undo adds a
// part back at the end of the board list, so two rows of a group can trade places).
const cutText = (): string[] =>
  [...cut().querySelectorAll('tr')].map((r) => [...r.querySelectorAll('th, td')].map((c) => c.getAttribute('aria-label') ?? c.textContent ?? '').join(' | ')).sort()

// ── The drawing ──
const faces = (id: string) => [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${id}"]`)]
const outline = (block: string, section: string) => must(stage().querySelector<SVGPathElement>(`path[data-opening="${block}:${section}"]`), 'an outline')
const stageButton = (name: string) => within(stage()).getByRole('button', { name })

// ── The cabinet as the engine has it ──
const now = (): Cabinet => must(readCabinet(evaluateRules(model()).model), 'a cabinet')
const named = (cab: Cabinet, words: string): string => must(cab.blocks.find((b) => b.words === words), `the block "${words}"`).id
const boxOf = (cab: Cabinet, words: string) => must(must(cab.blocks.find((b) => b.words === words), `the block "${words}"`).box, `${words}'s box`)
const sizeOf = (box: { min: number[]; max: number[] }): number[] => box.max.map((v, i) => v - box.min[i])
const blockOf = <T extends Block['type']>(m: Model, id: string, type: T): Extract<Block, { type: T }> => {
  const b = must(blockById(m, id), `block ${id}`)
  if (b.type !== type) throw new Error(`${id} is a ${b.type}, not a ${type}`)
  return b as Extract<Block, { type: T }>
}
const ffOpening = (cab: Cabinet, words: string) => must(cab.openings.find((o) => o.block === cab.faceFrameId && o.words === words), `the opening "${words}"`)
const widthOf = (o: { rect: { min: number[]; max: number[] } }) => o.rect.max[0] - o.rect.min[0]
const heightOf = (o: { rect: { min: number[]; max: number[] } }) => o.rect.max[1] - o.rect.min[1]

// What a model is, for comparing one before and after an undo or a redo: its piece, its parts and its
// numbers, whatever order they are listed in (an undo adds back to the end of a list), with no rev.
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
const shape = (m: Model) => ({
  name: m.name,
  piece: m.piece && { ...m.piece, numbers: [...m.piece.numbers].sort((p, q) => numberKey(p).localeCompare(numberKey(q))) },
  boards: byId(m.boards),
  joints: byId(m.joints),
  openings: byId(m.openings),
  blocks: byId(m.blocks ?? []),
  hardware: byId(m.hardware),
  groups: byId(m.groups),
})
type Look = { shape: ReturnType<typeof shape>; cut: string[] }
const look = (): Look => ({ shape: shape(model()), cut: cutText() })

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

// After every step: nothing refused (not by the engine, not by the screen's own checks), no NaN anywhere
// on the page, no rule error on the piece, and nothing written to the console as an error.
function fine(what: string) {
  expect(screen.queryByRole('alert'), `${what}: a refusal shows`).toBeNull()
  expect(store().refusal, `${what}: the engine refused`).toBeNull()
  expect(screenState().localRefusal, `${what}: the screen refused`).toBeNull()
  expect(document.body.textContent, `${what}: NaN in the text`).not.toMatch(/NaN|Infinity/)
  expect(document.body.innerHTML, `${what}: NaN in the page`).not.toMatch(/NaN/)
  if (store().model) expect(evaluateRules(model()).errors, `${what}: the rules refuse the piece`).toEqual([])
  expect(errors, `${what}: a console error`).not.toHaveBeenCalled()
}

// ── Doing things ──

// A job with these empty pieces, the first open, and the species the shop's stock comes from.
function openJob(pieces: { id: string; name: string }[]): Harness {
  const job: HarnessJob = {
    id: 'job_kitchen',
    title: 'Kitchen',
    models: pieces.map(({ id, name }) => ({ id, job_id: 'job_kitchen', name, rev: 0, thumbnail: null, created_at: '', updated_at: '' })),
  }
  const [first, ...rest] = pieces.map(({ id, name }) => makeEmptyModel(id, name))
  const harness = renderScreen(first, { job, species: HARNESS_SHOP_SPECIES })
  for (const m of rest) harness.api.docs.set(m.id, m)
  return harness
}

// Waits for the piece called `name` to be open, and How I build and the library entries it names read.
async function opened(name: string) {
  await screen.findByRole('heading', { level: 1, name }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(side()).findByRole('heading', { level: 2, name }) // the piece's card, nothing picked
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0)) // the shop's defaults and the entries arrive
  })
}

// Opens the job's piece in tab `index` (its tab in the top bar), with its own undo history.
async function openTab(user: User, index: number, name: string) {
  await settled()
  await user.click(tabs()[index])
  await opened(name)
}

// The empty piece open becomes the cabinet `name` from the Cases shelf: one undo step, built fresh from
// How I build and the entries it names.
async function startCabinet(user: User, name: string) {
  await user.click(stageButton('Cases shelf'))
  const dialog = await screen.findByRole('dialog', { name: 'Cases shelf' })
  const item = must(within(dialog).getByRole('img', { name: `${name}, front view` }).closest<HTMLElement>('.item'), 'the shelf item')
  const start = await waitFor(() => {
    const b = within(item).getByRole('button', { name: START }) as HTMLButtonElement
    expect(b.disabled).toBe(false)
    return b
  })
  await user.click(start)
  await screen.findByText(`Started this piece from ${name}. Undo takes it back to empty.`)
  await settled()
  expect(store().undoStack).toHaveLength(1)
  fine(`start ${name}`)
}

// Clicks a part on the drawing: it is picked and its card opens.
async function pickOn(user: User, id: string) {
  const drawn = faces(id)
  expect(drawn.length, `${id} is drawn`).toBeGreaterThan(0)
  await user.click(drawn[0])
  expect(screenState().pick, `${id} is picked`).toEqual({ part: id })
}

// Clicks a number's chip in the column, puts `text` in its input and presses Enter.
async function typeNumber(user: User, label: string, text: string) {
  const chip = () => within(column()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) })
  await user.click(chip())
  const box = within(column()).getByRole('textbox', { name: label })
  await user.clear(box)
  await user.paste(text)
  await user.keyboard('{Enter}')
  await settled()
  // The chip came back under the pointer, which a browser would enter and later leave (as build 1's walk).
  await user.hover(chip())
  await user.unhover(chip())
}

// Types `text` in the card's own size field (an opening's height) and presses Enter.
async function typeOnCard(user: User, label: string, text: string) {
  await user.click(within(card()).getByRole('button', { name: new RegExp(`^${label}, .*Click to change\\.$`) }))
  const box = within(card()).getByRole('textbox', { name: label })
  await user.clear(box)
  await user.paste(text)
  await user.keyboard('{Enter}')
  await settled()
}

// The drawer card's line for its box ("Box 17 × 4 × 22 (from the opening and the slide)").
const boxLine = () => [...card().querySelectorAll('p')].map((p) => p.textContent).find((t) => t?.startsWith('Box '))

// ── Undo and redo, piece by piece ──

// Undoes every step on the piece open, back to the empty piece it was, then redoes them all: after each,
// the model and the cut list are the ones recorded at that step, and nothing is picked (build 1: an undo
// or a redo leaves nothing picked). `seen[0]` is the cabinet as started.
async function undoAndRedo(user: User, what: string, seen: Look[]) {
  expect(store().undoStack, `${what}: one undo step each`).toHaveLength(seen.length)
  expect(redoButton().disabled).toBe(true)
  for (let i = seen.length - 2; i >= 0; i--) {
    await user.click(undoButton())
    await settled()
    fine(`${what}: undo to step ${i}`)
    expect(screenState().pick, `${what}: an undo leaves nothing picked`).toBeNull()
    const at = look()
    expect(at.shape, `${what}: undo to step ${i}`).toEqual(seen[i].shape)
    expect(at.cut, `${what}: undo to step ${i}, the cut list`).toEqual(seen[i].cut)
  }
  // One more takes it back to the empty piece.
  await user.click(undoButton())
  await settled()
  fine(`${what}: undo the start`)
  expect(model().boards).toEqual([])
  expect(model().blocks).toEqual([])
  expect(model().hardware).toEqual([])
  expect(undoButton().disabled).toBe(true)
  // Forward again, one step at a time.
  for (let i = 0; i < seen.length; i++) {
    await user.click(redoButton())
    await settled()
    fine(`${what}: redo to step ${i}`)
    expect(screenState().pick, `${what}: a redo leaves nothing picked`).toBeNull()
    const at = look()
    expect(at.shape, `${what}: redo to step ${i}`).toEqual(seen[i].shape)
    expect(at.cut, `${what}: redo to step ${i}, the cut list`).toEqual(seen[i].cut)
  }
  expect(redoButton().disabled).toBe(true)
  expect(store().undoStack).toHaveLength(seen.length)
}

// What is recorded after each step: the model and its cut list, nothing picked (as an undo leaves it).
async function record(user: User, seen: Look[], what: string) {
  await settled()
  fine(what)
  await user.click(must(stage().querySelector('rect[data-bg]'), 'the stage background'))
  expect(screenState().pick).toBeNull()
  seen.push(look())
  expect(store().undoStack, `${what} is one undo step`).toHaveLength(seen.length)
}

describe('cabinets design §10: done when', () => {
  it('1–7a. B18, the drawer bank and the wall cabinet, every step undone and redone, then the Hardware page and How I build', async () => {
    const PIECES = [
      { id: 'mdl_hall', name: 'Hall base' }, // B18 (items 1, 2, 3 and 6)
      { id: 'mdl_drawers', name: 'Hall drawers' }, // the drawer bank (item 4)
      { id: 'mdl_wall', name: 'Kitchen wall' }, // W3030 (item 5)
      { id: 'mdl_bench', name: 'Bench drawers' }, // the new drawer bank (item 7a)
    ]
    const { user, api, router } = openJob(PIECES)
    await opened('Hall base')
    expect(tabs().map((t) => t.textContent)).toEqual(PIECES.map((p) => p.name))
    const seen: Record<string, Look[]> = { hall: [], drawers: [], wall: [] }

    // ── 1. Start "Base cabinet, drawer over door" on an empty piece, then make it 21″ wide ──
    await startCabinet(user, B18)
    let cab = now()
    expect(sizeOf(boxOf(cab, 'Door, lower'))[0]).toBe(16) // 18″ wide: the door 16, as D4
    await record(user, seen.hall, 'B18 started')

    await typeNumber(user, 'Width', '21')
    fine('the width 21')
    expect(model().piece!.size).toEqual([21, 34.5, 24])
    cab = now()
    // The face frame's rails are 18, and its two openings 18 wide.
    expect(rowNamed('Face frame', 'Top rail / Bottom rail / Middle rail')).toEqual(['Top rail / Bottom rail / Middle rail', '3', '18', '1 1/2', '3/4'])
    expect(rowNamed('Face frame', 'Left stile / Right stile')).toEqual(['Left stile / Right stile', '2', '30 1/2', '1 1/2', '3/4'])
    expect(widthOf(ffOpening(cab, 'upper section'))).toBe(18)
    expect(widthOf(ffOpening(cab, 'lower section'))).toBe(18)
    // The door 19 (the 18″ opening and 1/2″ overlay each side), on its card.
    expect(sizeOf(boxOf(cab, 'Door, lower'))[0]).toBe(19)
    const door = blockOf(model(), named(cab, 'Door, lower'), 'frame')
    await pickOn(user, door.parts.stile_l)
    expect(title()).toBe('Hinge stile · Door, lower')
    await user.click(link('‹ Door, lower'))
    expect(title()).toBe('Door, lower')
    expect(subs()[0]).toMatch(/^19″ × 22″ × 3\/4″, /)
    // The drawer front 19: a 6″ slab, glued from two strips (the engine's max-strip rule).
    expect(sizeOf(boxOf(cab, 'Drawer front, upper')).slice(0, 2)).toEqual([19, 6])
    expect(rowNamed('Drawer, upper', 'Drawer front')).toEqual(['Drawer front', '1', '19', '6', '3/4'])
    expect(rowNotes('Drawer, upper', 'Drawer front')).toContain('Glued from 2 strips')
    // The drawer box is the opening less 1″, and its depth a slide length: 17 × 4 × 22.
    expect(sizeOf(boxOf(cab, 'Drawer box, upper'))).toEqual([17, 4, 22])
    const front = blockOf(model(), named(cab, 'Drawer front, upper'), 'slab')
    await pickOn(user, front.parts.slab)
    await user.click(link('‹ Drawer front, upper'))
    expect(title()).toBe('Drawer · upper')
    expect(boxLine()).toBe('Box 17 × 4 × 22 (from the opening and the slide)')
    expect(rowNamed('Drawer, upper', 'Box front')).toEqual(['Box front', '1', '17', '4', '1/2'])
    fine('item 1')
    await record(user, seen.hall, 'the width 21')

    // ── 2. The door's stile width 2 1/4″ → 2 1/2″: its rails shorten by 1/2″, the face frame's stiles stay ──
    const railsBefore = rowNamed('Door, lower', 'Top rail')
    expect(railsBefore).toEqual(['Top rail', '1', '15 1/4', '2 1/4', '3/4'])
    await pickOn(user, door.parts.stile_l)
    expect(within(column()).getByRole('button', { name: 'Stile width, 2 1/4″. Click to change.' })).toBeTruthy()
    await typeNumber(user, 'Stile width', '2 1/2')
    fine('the door’s stile width')
    expect(rowNamed('Door, lower', 'Top rail')).toEqual(['Top rail', '1', '14 3/4', '2 1/4', '3/4'])
    expect(rowNamed('Door, lower', 'Bottom rail')).toEqual(['Bottom rail', '1', '14 3/4', '2 3/4', '3/4'])
    expect(rowNamed('Door, lower', 'Hinge stile / Lock stile')).toEqual(['Hinge stile / Lock stile', '2', '22', '2 1/2', '3/4'])
    // Only that door: the face frame's stiles stay 1 1/2″, its rails 18.
    expect(rowNamed('Face frame', 'Left stile / Right stile')).toEqual(['Left stile / Right stile', '2', '30 1/2', '1 1/2', '3/4'])
    expect(rowNamed('Face frame', 'Top rail / Bottom rail / Middle rail')).toEqual(['Top rail / Bottom rail / Middle rail', '3', '18', '1 1/2', '3/4'])
    await pickOn(user, blockOf(model(), now().faceFrameId, 'frame').parts.stile_l)
    expect(within(column()).getByRole('button', { name: 'Stile width, 1 1/2″. Click to change.' })).toBeTruthy()
    await record(user, seen.hall, 'the door’s stile width')

    // ── 3. The door switched to inset: 17 7/8″ wide (the 18″ opening less 1/16″ each side), the hinge note shows ──
    await pickOn(user, door.parts.stile_l)
    await user.click(link('‹ Door, lower'))
    await user.click(link('This opening'))
    expect(title()).toBe('Opening · lower')
    expect(subs()[0]).toBe('18 × 21')
    expect(pressed('Fit')).toEqual(['Overlay 1/2″'])
    await user.click(choice('Fit', 'Inset 1/16″'))
    await settled()
    fine('inset')
    expect(pressed('Fit')).toEqual(['Inset 1/16″'])
    expect(subs()).toContain('This hinge is for an overlay door; this door is inset.')
    cab = now()
    expect(sizeOf(boxOf(cab, 'Door, lower')).slice(0, 2)).toEqual([17.875, 20.875])
    expect(rowNamed('Door, lower', 'Hinge stile / Lock stile')).toEqual(['Hinge stile / Lock stile', '2', '20 7/8', '2 1/2', '3/4'])
    expect(rowNamed('Door, lower', 'Top rail')).toEqual(['Top rail', '1', '13 5/8', '2 1/4', '3/4']) // 17 7/8 − 2 × 2 1/2 + 2 × 3/8
    // Flush in the opening: set back from the face frame's front, inside the opening's rectangle.
    const lower = ffOpening(cab, 'lower section')
    const doorBox = boxOf(cab, 'Door, lower')
    expect(doorBox.min[0] - lower.rect.min[0]).toBe(0.0625)
    expect(lower.rect.max[0] - doorBox.max[0]).toBe(0.0625)
    expect(doorBox.max[2]).toBe(24) // the face frame's front
    await record(user, seen.hall, 'inset')

    // ── 4. The drawer bank: four drawers to five, graduated; then the top opening 5″, its front 6 tall ──
    await openTab(user, 1, 'Hall drawers')
    await startCabinet(user, BANK)
    await record(user, seen.drawers, 'the drawer bank started')
    cab = now()
    const ff = blockOf(model(), cab.faceFrameId, 'frame')
    const rows = () => now().openings.filter((o) => o.block === cab.faceFrameId && o.fill.kind === 'drawer')
    expect(rows().map(heightOf).sort()).toEqual([4.25, 5.25, 6.25, 7.25]) // D4: DB18
    await pickOn(user, must(ff.root.split).dividers[0])
    expect(title()).toMatch(/· Face frame$/)
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 3' })).toBeTruthy()
    await user.click(link('One more middle rail here'))
    await settled()
    fine('five drawers')
    expect(within(card()).getByRole('group', { name: 'Middle rails here, 4' })).toBeTruthy()
    // Five drawers, graduated still: each opening 1″ bigger than the one above it.
    const split = must(blockOf(model(), cab.faceFrameId, 'frame').root.split)
    expect(split.spacing).toEqual({ kind: 'graduated', step: 1, from: 'max' })
    const fromTop = () => [...rows()].sort((p, q) => q.rect.min[1] - p.rect.min[1])
    expect(fromTop()).toHaveLength(5)
    const graduated = fromTop().map(heightOf)
    for (let k = 1; k < 5; k++) expect(graduated[k] - graduated[k - 1]).toBeCloseTo(1, 9)
    expect(groupTitles()).toEqual(expect.arrayContaining([1, 2, 3, 4, 5].map((n) => `Drawer, row ${n} from the top`)))
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([[SIDE, '5', '$18.00', '$90.00']])
    await record(user, seen.drawers, 'five drawers')

    // The top opening 5″: picked through its drawer, then the opening's own height typed.
    const top = fromTop()[0]
    expect(top.words).toBe('row 1 from the top')
    const topFront = blockOf(model(), named(now(), 'Drawer front, row 1 from the top'), 'slab')
    await pickOn(user, topFront.parts.slab)
    await user.click(link('‹ Drawer front, row 1 from the top'))
    expect(title()).toBe('Drawer · row 1 from the top')
    await user.click(link('This opening'))
    expect(title()).toBe('Opening · row 1 from the top')
    await typeOnCard(user, 'Opening height', '5')
    fine('the top opening 5″')
    expect(within(card()).getByRole('button', { name: 'Opening height, 5″. Click to change.' })).toBeTruthy()
    expect(heightOf(fromTop()[0])).toBe(5)
    expect(sizeOf(boxOf(now(), 'Drawer front, row 1 from the top'))[1]).toBe(6)
    // Its front: a 6″ slab, glued from two strips (the engine's max-strip rule: a call for Brian).
    expect(rowNamed('Drawer, row 1 from the top', 'Drawer front')).toEqual(['Drawer front', '1', '16', '6', '3/4'])
    expect(rowNotes('Drawer, row 1 from the top', 'Drawer front')).toContain('Glued from 2 strips')
    await record(user, seen.drawers, 'the top opening 5″')

    // ── 5. The wall cabinet: the fronts hidden, the inside picked, two adjustable shelves set ──
    await openTab(user, 2, 'Kitchen wall')
    await startCabinet(user, WALL)
    await record(user, seen.wall, 'the wall cabinet started')
    cab = now()
    const root = blockOf(model(), cab.caseId, 'case').root.id
    await user.click(stageButton('Hide the fronts'))
    expect(screenState().fronts).toBe(false)
    expect(stageButton('Show the fronts')).toBeTruthy()
    await user.click(outline(cab.caseId, root))
    expect(screenState().pick).toEqual({ opening: { block: cab.caseId, section: root } })
    expect(title()).toBe('Inside')
    await user.click(choice('Holds', 'Nothing'))
    await settled()
    fine('the inside holds nothing')
    expect(pressed('Holds')).toEqual(['Nothing'])
    await record(user, seen.wall, 'no shelves')
    await user.click(outline(cab.caseId, root))
    await user.click(choice('Holds', 'Adjustable shelves'))
    await settled()
    fine('one adjustable shelf')
    expect(pressed('Holds')).toEqual(['Adjustable shelves'])
    expect(card().querySelector('.step')?.textContent).toBe('−1+')
    await record(user, seen.wall, 'one shelf')
    await user.click(outline(cab.caseId, root))
    await user.click(link('One more shelf'))
    await settled()
    fine('two adjustable shelves')
    expect(card().querySelector('.step')?.textContent).toBe('−2+')
    // Two shelves, 27 7/8 × 10, spaced evenly (D4: W3030).
    const shelved = must(now().openings.find((o) => o.block === cab.caseId && o.section === root))
    const shelves = shelved.fill.kind === 'shelves' ? shelved.fill.boards : []
    expect(shelves.map((id) => worldAABB(must(model().boards.find((b) => b.id === id))).min[1]).sort()).toEqual([10.25, 19.75])
    // The cut list, grouped by block: the two doors as "Door ×2", the hinges counted with their cost, and
    // the shelf-pin and hinge-cup notes.
    expect(groupTitles()).toEqual(['Case', 'Face frame', 'Door ×2'])
    expect(rowNamed('Case', 'Adjustable shelf')).toEqual(['Adjustable shelf', '2', '27 7/8', '10', '3/4'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([[HINGE, '4', '$6.00', '$24.00']])
    expect(must(cut().querySelector('.hwcost'), 'the hardware cost').textContent).toBe('Hardware $24.00')
    expect(notes()).toContain('Case: Shelf-pin holes: 1/4″, two rows on each side, 1 1/2″ from the front and the back, for 2 adjustable shelves.')
    expect(notes()).toContain('Door ×2: Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2')
    await record(user, seen.wall, 'two shelves')
    await user.click(stageButton('Show the fronts'))

    // ── 6. Back on B18, 21″ wide: the drawer's slide to undermount, its box the opening less 5/16″ each side ──
    await openTab(user, 0, 'Hall base')
    expect(store().undoStack).toHaveLength(seen.hall.length) // its own history, kept
    expect(model().piece!.size[0]).toBe(21)
    await pickOn(user, front.parts.slab)
    await user.click(link('‹ Drawer front, upper'))
    expect(title()).toBe('Drawer · upper')
    const slide = within(card()).getByRole('combobox', { name: 'Slide' }) as HTMLSelectElement
    await waitFor(() => expect([...slide.options].map((o) => o.textContent)).toContain(UNDER))
    expect(slide.selectedOptions[0].textContent).toBe(SIDE)
    await user.selectOptions(slide, UNDER)
    await settled()
    fine('the undermount slide')
    expect(boxLine()).toBe('Box 17 3/8 × 4 1/4 × 21 (from the opening and the slide)')
    expect(sizeOf(boxOf(now(), 'Drawer box, upper'))).toEqual([17.375, 4.25, 21])
    expect(rowNamed('Drawer, upper', 'Box front')).toEqual(['Box front', '1', '17 3/8', '4 1/4', '1/2'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([
      [HINGE, '2', '$6.00', '$12.00'],
      [UNDER, '1', '$45.00', '$45.00'],
    ])
    await record(user, seen.hall, 'the undermount slide')

    // ── 7. Undo every step back to the start, and redo it: on each piece, each model as recorded ──
    // B18: started, 21″ wide, the door's stiles, inset, undermount; the bank: started, five drawers, the
    // top opening; the wall cabinet: started, no shelves, one, two.
    expect([seen.hall.length, seen.drawers.length, seen.wall.length]).toEqual([5, 3, 4])
    await undoAndRedo(user, 'B18', seen.hall)
    await openTab(user, 1, 'Hall drawers')
    await undoAndRedo(user, 'the drawer bank', seen.drawers)
    await openTab(user, 2, 'Kitchen wall')
    await undoAndRedo(user, 'the wall cabinet', seen.wall)
    const bankBefore = structuredClone(must(api.docs.get('mdl_drawers'), 'the drawer bank'))

    // ── 7a. The Hardware page and How I build: a new drawer bank takes the undermount slide; the old one is unchanged ──
    await user.click(within(banner()).getByRole('button', { name: 'Kitchen wall', expanded: false }))
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Hardware' }))
    await screen.findByRole('heading', { level: 1, name: 'Hardware' })
    const entry = await screen.findByRole('region', { name: SIDE })
    await user.click(within(entry).getByRole('button', { name: SIDE, expanded: false }))
    const clearance = within(entry).getByRole('textbox', { name: 'Side clearance' }) as HTMLInputElement
    expect(clearance.value).toBe('1/2″')
    await user.clear(clearance)
    await user.type(clearance, '7/16{Enter}')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenCalledWith('lib_hw_slide_side_full', { slide: { side_clear: 0.4375 } }))
    await waitFor(() => expect(clearance.value).toBe('7/16″'))
    fine('the side-mount slide’s side clearance 7/16″')

    await user.click(screen.getByRole('button', { name: 'How I build' }))
    await screen.findByRole('heading', { level: 1, name: 'How I build' })
    const slideSetting = () => screen.getByRole('combobox', { name: 'Slide' }) as HTMLSelectElement
    await waitFor(() => expect(slideSetting().disabled).toBe(false))
    await user.selectOptions(slideSetting(), UNDER)
    await waitFor(() => expect(api.putHowIBuild).toHaveBeenLastCalledWith({ drawers: { slide: 'lib_hw_slide_under' } }))
    await waitFor(() => expect(slideSetting().selectedOptions[0].textContent).toBe(UNDER))
    fine('How I build’s slide undermount')

    // A new drawer bank, on the fourth piece (opened from the job): its four boxes are their 15″
    // openings less the undermount slide's 5/16″ each side, 14 3/8″.
    await act(async () => {
      await router.navigate('/designer/mdl_bench')
    })
    await opened('Bench drawers')
    await startCabinet(user, BANK)
    cab = now()
    const boxes = cab.blocks.filter((b) => b.type === 'drawer_box')
    expect(boxes).toHaveLength(4)
    for (const b of boxes) expect(sizeOf(must(b.box, `${b.words}'s box`))[0]).toBe(14.375)
    for (const n of [1, 2, 3, 4]) expect(rowNamed(`Drawer, row ${n} from the top`, 'Box front').slice(1, 3)).toEqual(['1', '14 3/8'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([[UNDER, '4', '$45.00', '$180.00']])
    fine('a new drawer bank')

    // The bank started in item 4 is unchanged: its side-mount slides keep the 1/2″ they were placed
    // with, so its boxes are 14″ still.
    await openTab(user, 1, 'Hall drawers')
    expect(api.docs.get('mdl_drawers')).toEqual(bankBefore)
    expect(look()).toEqual(must(seen.drawers.at(-1)))
    for (const n of [1, 2, 3, 4, 5]) expect(rowNamed(`Drawer, row ${n} from the top`, 'Box front').slice(1, 3)).toEqual(['1', '14'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([[SIDE, '5', '$18.00', '$90.00']])
    fine('the drawer bank of item 4')
  }, 300_000)

  it('7b. B18’s door saved as a style and hung in B36’s pair: one slide support at the mullion, which both drawers’ slides screw to', async () => {
    const { user, api } = openJob([
      { id: 'mdl_hall', name: 'Hall base' },
      { id: 'mdl_island', name: 'Island base' },
    ])
    await opened('Hall base')
    await startCabinet(user, B18)
    const b18 = now()
    const door = blockOf(model(), named(b18, 'Door, lower'), 'frame')
    // His door: its stiles 2 1/2″, so the style is plainly his.
    await pickOn(user, door.parts.stile_l)
    await typeNumber(user, 'Stile width', '2 1/2')
    fine('the door’s stile width')

    // Saved from its card as "My cabinet door": the door alone, on the Doors shelf.
    await user.click(link('‹ Door, lower'))
    expect(title()).toBe('Door, lower')
    const name = within(card()).getByRole('textbox', { name: 'Name on the Doors shelf' })
    await user.clear(name)
    await user.paste('My cabinet door')
    await user.click(link('Save this door as a new style'))
    await screen.findByText('Saved to the Doors shelf.')
    expect(api.saveToLibrary).toHaveBeenCalledWith({ shelf: 'doors', name: 'My cabinet door', model_id: 'mdl_hall', block_id: door.id })
    const saved = must([...api.items.values()].find((i) => i.name === 'My cabinet door'), 'the saved door')
    expect(saved.shelf).toBe('doors')
    expect(doorEntryRefusal(saved.doc as Model)).toBeNull() // one door, not the cabinet
    fine('the door saved')

    // B36 on the island's piece; its pair takes "My cabinet door" as its Door style.
    await openTab(user, 1, 'Island base')
    await startCabinet(user, B36)
    let cab = now()
    const left = blockOf(model(), named(cab, 'Left door, lower'), 'frame')
    await pickOn(user, left.parts.stile_l)
    await user.click(link('‹ Left door, lower'))
    await user.click(link('This opening'))
    expect(title()).toBe('Opening · lower')
    expect(pressed('Holds')).toEqual(['Pair'])
    const style = within(card()).getByRole('combobox', { name: 'Door style' }) as HTMLSelectElement
    await waitFor(() => expect([...style.options].map((o) => o.textContent)).toContain('My cabinet door'))
    await user.selectOptions(style, 'My cabinet door')
    await settled()
    fine('the pair’s door style')
    expect(store().undoStack).toHaveLength(2)
    // Both doors are his: 2 1/2″ stiles, as one group of two.
    expect(groupTitles()).toEqual(['Case', 'Base', 'Face frame', 'Door ×2', 'Drawer ×2'])
    const stiles = rowsOf('Door ×2').filter((r) => /stile/.test(rowName(r)))
    expect(stiles.length).toBeGreaterThan(0)
    for (const r of stiles) expect(written(r).slice(2), rowName(r)).toEqual(['22', '2 1/2', '3/4'])

    // The cut list's Case group has one slide support, 22 1/4 × 3 × 1 1/2 (it starts at the nailer's
    // front face, which its height overlaps), and each drawer one spacer: the one against the case side.
    expect(rowsOf('Case').filter((r) => rowName(r) === 'Slide support').map(written)).toEqual([['Slide support', '1', '22 1/4', '3', '1 1/2']])
    expect(rowNamed('Drawer ×2', 'Slide spacer').slice(1, 2)).toEqual(['1'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([
      [HINGE, '4', '$6.00', '$24.00'],
      [SIDE, '2', '$18.00', '$36.00'],
    ])

    // Both drawers' slides screw to it: it stands behind the mullion, as wide as the mullion, centred on
    // both boxes' height, and each box's inner side is the slide's clearance (1/2″) from its face.
    cab = now()
    const record = blockOf(model(), cab.caseId, 'case')
    expect(record.parts.supports).toHaveLength(1)
    const [{ board: support, mullion }] = record.parts.supports
    const at = (id: string) => worldAABB(must(model().boards.find((b) => b.id === id), id))
    const [s, m] = [at(support), at(mullion)]
    expect([s.min[0], s.max[0]]).toEqual([m.min[0], m.max[0]])
    expect(s.max[2]).toBe(m.min[2]) // against the face frame's back face
    const [leftBox, rightBox] = cab.blocks
      .filter((b) => b.type === 'drawer_box')
      .map((b) => must(b.box, b.words))
      .sort((p, q) => p.min[0] - q.min[0])
    for (const box of [leftBox, rightBox]) expect((box.min[1] + box.max[1]) / 2).toBe((s.min[1] + s.max[1]) / 2)
    expect(s.min[0] - leftBox.max[0]).toBe(0.5)
    expect(rightBox.min[0] - s.max[0]).toBe(0.5)
    fine('B36 with his door')
  }, 120_000)

  // Spec §5.5–5.6 (final review I2): with How I build left at its defaults, a new drawer rides on the
  // Hardware shelf's side-mount slide as he has it, so a clearance changed on the Hardware page reaches
  // a new drawer bank: its 15″ openings less 7/16″ each side, 14 1/8″.
  it('7c. the side-mount slide’s clearance changed on the Hardware page reaches a new drawer bank, How I build at its defaults', async () => {
    const { user, api, router } = openJob([
      { id: 'mdl_hall', name: 'Hall base' },
      { id: 'mdl_bench', name: 'Bench drawers' },
    ])
    await opened('Hall base')
    await user.click(within(banner()).getByRole('button', { name: 'Hall base', expanded: false }))
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Hardware' }))
    await screen.findByRole('heading', { level: 1, name: 'Hardware' })
    const entry = await screen.findByRole('region', { name: SIDE })
    await user.click(within(entry).getByRole('button', { name: SIDE, expanded: false }))
    const clearance = within(entry).getByRole('textbox', { name: 'Side clearance' }) as HTMLInputElement
    await user.clear(clearance)
    await user.type(clearance, '7/16{Enter}')
    await waitFor(() => expect(api.updateHardwareEntry).toHaveBeenCalledWith('lib_hw_slide_side_full', { slide: { side_clear: 0.4375 } }))
    await waitFor(() => expect(clearance.value).toBe('7/16″'))
    fine('the side-mount slide’s side clearance 7/16″')

    await act(async () => {
      await router.navigate('/designer/mdl_bench')
    })
    await opened('Bench drawers')
    await startCabinet(user, BANK)
    const boxes = now().blocks.filter((b) => b.type === 'drawer_box')
    expect(boxes).toHaveLength(4)
    for (const b of boxes) expect(sizeOf(must(b.box, `${b.words}'s box`))[0]).toBe(14.125)
    for (const n of [1, 2, 3, 4]) expect(rowNamed(`Drawer, row ${n} from the top`, 'Box front').slice(1, 3)).toEqual(['1', '14 1/8'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([[SIDE, '4', '$18.00', '$72.00']])
    expect(api.putHowIBuild).not.toHaveBeenCalled()
    fine('a new drawer bank on the edited slide')
  }, 120_000)
})
