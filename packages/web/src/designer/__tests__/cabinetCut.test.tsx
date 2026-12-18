import { describe, it, expect } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { blockById, evaluateRules } from '@tenon/core'
import type { Block, Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { readCabinet } from '../model/cabinet.js'
import type { Cabinet } from '../model/cabinet.js'
import { readDoor } from '../model/door.js'
import { railLengthWhy, whyForAxis } from '../model/why.js'
import type { Tok, Why } from '../model/why.js'
import { useScreenStore } from '../screenStore.js'
import type { Pick } from '../screenStore.js'
import { cabinet, change, cutOf, starter } from './fixtures.js'
import { renderScreen } from './harness.js'

// The cut list by block (build 2a, Task 20; cabinets design §5.8): the cut panel's rows under a heading
// for each block (Case, Base, Face frame, each door, each drawer), then Glass, then what each block
// needs said, and the hardware the piece takes with its cost, all as the engine gives them (core's
// CutlistResult.groups, .hardware and .hardwareCost). A door on its own is one group with no heading,
// as before. And the why popover reads a block's own box: the opening it is measured from, its
// number expressions, and a drawer box's depth in the engine's words (core's drawerBoxWhy). On the 18″
// base cabinet (B18: a drawer over a door) and the wall cabinet with a pair (W3030), made fresh from
// How I build's defaults.

const must = <T,>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

const store = () => useModelStore.getState()
const pick = () => useScreenStore.getState().pick
const picked = (p: Pick) => act(() => useScreenStore.getState().set({ pick: p, noteEdit: false }))
const noNaN = () => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/)

// ── The cut panel ──
const cut = () => screen.getByRole('region', { name: "What you'll cut" })
const cutTable = () => must(cut().querySelector('table'))
// The group headings, in order: one row heading each group's own table body.
const groupHeads = () => [...cutTable().querySelectorAll('tr.grouphead th')]
const titles = () => groupHeads().map((th) => th.textContent)
const bodyOf = (title: string): HTMLElement =>
  must([...cutTable().querySelectorAll<HTMLElement>('tbody')].find((b) => b.querySelector('tr.grouphead th')?.textContent === title))
// A group's rows as written: the name, the count, then the three sizes as they read.
const rowsOf = (title: string) => [...bodyOf(title).querySelectorAll<HTMLTableRowElement>('tr')].filter((r) => r.querySelector('th button'))
const rowName = (r: Element) => r.querySelector('th button')!.textContent!
const written = (r: Element): string[] => {
  const [qty, ...cells] = [...r.querySelectorAll('td')]
  return [rowName(r), qty.textContent!, ...cells.map((c) => c.getAttribute('aria-label')!)]
}
const notes = () => [...cut().querySelectorAll('.gnotes li')].map((li) => li.textContent)
const hwTable = () => must(cut().querySelector('.hwt table'))
const hwHeads = () => [...hwTable().querySelectorAll('thead th')].map((th) => th.textContent)
// The drawing: exactly these parts lit, each drawn and every face of it in the lit outline (doorScene's LIT).
const LIT = '#6A50DA'
const stage = () => screen.getByRole('region', { name: 'The cabinet' })
const strokes = (id: string) =>
  [...stage().querySelectorAll<SVGPathElement>(`path[data-part="${id}"]`)]
    .filter((f) => f.getAttribute('fill') !== 'none' && f.getAttribute('stroke') !== 'none')
    .map((f) => f.getAttribute('stroke'))
function lit(m: Model, ids: string[]) {
  for (const b of evaluateRules(m).model.boards) {
    const s = strokes(b.id)
    if (ids.includes(b.id)) {
      expect(s.length, b.id).toBeGreaterThan(0)
      expect(s.every((c) => c === LIT), b.id).toBe(true)
    } else expect(s.includes(LIT), b.id).toBe(false)
  }
}
const hwRows = () => [...hwTable().querySelectorAll('tbody tr')].map((r) => [r.querySelector('th .rowpick, th .rowname')!.textContent, ...[...r.querySelectorAll('td')].map((c) => c.textContent)])

async function open(m: Model) {
  const harness = renderScreen(m)
  // The first test of the file waits for the designer chunk to load cold.
  await screen.findByRole('heading', { level: 1, name: m.name }, { timeout: 5000 })
  await waitFor(() => expect(store().loading).toBe(false))
  await within(cut()).findByRole('heading', { level: 2, name: "What you'll cut" })
  return harness
}

// The block of a cabinet with these words (the engine's: core's blockWords).
const named = (cab: Cabinet, words: string): string => must(cab.blocks.find((b) => b.words === words)).id
const blockOf = <T extends Block['type']>(m: Model, id: string, type: T): Extract<Block, { type: T }> => {
  const b = must(blockById(m, id))
  if (b.type !== type) throw new Error(`expected a ${type}`)
  return b as Extract<Block, { type: T }>
}

function b18() {
  const m = cabinet('base_drawer_door')
  const cab = must(readCabinet(evaluateRules(m).model))
  return {
    m,
    cab,
    caseBlock: blockOf(m, cab.caseId, 'case'),
    door: blockOf(m, named(cab, 'Door, lower'), 'frame'),
    front: named(cab, 'Drawer front, upper'),
    box: blockOf(m, named(cab, 'Drawer box, upper'), 'drawer_box'),
  }
}

// ── The why, as tokens ──
const nums = (w: Why): Extract<Tok, { t: 'num' }>[] => w.tokens.filter((t): t is Extract<Tok, { t: 'num' }> => t.t === 'num')
const read = (w: Why) => nums(w).map((t) => [t.label, t.v])
const ops = (w: Why) => w.tokens.flatMap((t) => (t.t === 'op' ? [t.s] : []))
// What a sum of tokens comes to: each number, added or taken away as the sign before it says.
function sum(w: Why): number {
  let total = 0
  let sign = 1
  for (const t of w.tokens) {
    if (t.t === 'op') {
      if (t.s !== '+' && t.s !== '−') throw new Error(`not a sum: ${t.s}`)
      sign = t.s === '+' ? 1 : -1
    } else total += sign * t.v
  }
  return total
}
const drill = (w: Why, label: string): Why => must(nums(w).find((t) => t.label === label)?.why)

const BOX_DEPTH = '22: the longest slide that fits 22 3/4″ (23 3/4″ less 1″ kept clear at the back), in 2″ steps'
const HINGE = 'Concealed hinge, face frame, 1/2″ overlay'
const SLIDE = 'Side-mount slide, full extension'

describe('the cut panel, by block', () => {
  it("B18's cut panel: Case, Base, Face frame, Door, lower, Drawer, upper, then Hardware $30.00", async () => {
    const { m } = b18()
    await open(m)

    // One heading and one table body for each block, in the engine's order and words. Its two
    // sections are "upper" and "lower" to the engine: the drawer is the upper one.
    expect(titles()).toEqual(['Case', 'Base', 'Face frame', 'Door, lower', 'Drawer, upper'])
    expect(groupHeads().every((th) => th.getAttribute('scope') === 'rowgroup' && th.getAttribute('colspan') === '5')).toBe(true)
    expect(cutTable().querySelectorAll('tbody')).toHaveLength(5)
    expect(cutTable().querySelector('.glassrows')).toBeNull()

    // Rows inside a group are the engine's, each named by every part it holds.
    expect(rowsOf('Case').map(written)).toEqual([
      ['Left side / Right side', '2', '30 1/2', '23 1/4', '3/4'],
      ['Bottom', '1', '16 1/2', '23', '3/4'],
      ['Front stretcher / Back stretcher', '2', '16 1/2', '3 1/2', '3/4'],
      ['Nailer', '1', '16', '3 1/2', '3/4'],
      ['Back', '1', '30 1/2', '16 3/4', '1/4'],
    ])
    expect(rowsOf('Base').map(written)).toEqual([
      ['Left base rail / Right base rail', '2', '19 1/2', '4', '3/4'],
      ['Base front / Base back', '2', '17 1/2', '4', '3/4'],
    ])
    expect(rowsOf('Face frame').map(written)).toEqual([
      ['Left stile / Right stile', '2', '30 1/2', '1 1/2', '3/4'],
      ['Top rail / Bottom rail / Middle rail', '3', '15', '1 1/2', '3/4'],
    ])
    // The door reads as a door does on its own: its stiles, its rails and its panel.
    expect(rowsOf('Door, lower').map(rowName)).toEqual(['Hinge stile / Lock stile', 'Top rail', 'Bottom rail', 'Panel'])
    // The drawer: its front and its box.
    expect(rowsOf('Drawer, upper').map(rowName)).toEqual(['Drawer front', 'Slide spacer', 'Left side / Right side', 'Box front', 'Back', 'Bottom'])
    expect(written(rowsOf('Drawer, upper')[2])).toEqual(['Left side / Right side', '2', '21 7/8', '4', '1/2'])

    // Then what each block needs said, after the glass (none here).
    expect(notes()).toEqual([
      'Case: Back: nail it to the bottom, the stretchers and the nailer.',
      'Face frame: Fix to the case with glue and pocket screws from inside the case.',
      'Door, lower: Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2',
    ])

    // Then the hardware: the hinges the door's fill placed and the drawer's slide, each with its
    // count, what one costs and what they cost, and the hardware's total.
    expect(hwHeads()).toEqual(['Item', 'No.', 'Each', 'Cost', 'On'])
    expect(hwRows()).toEqual([
      [HINGE, '2', '$6.00', '$12.00', 'Hinge stile, back'],
      [SLIDE, '1', '$18.00', '$18.00', ''],
    ])
    const total = must(cut().querySelector('.hwcost'))
    expect(total.textContent).toBe('Hardware $30.00')
    // In that order: the table, the notes, the hardware and its total.
    const order = [cutTable(), must(cut().querySelector('.gnotes')), hwTable(), total]
    for (let k = 1; k < order.length; k++) expect(order[k - 1].compareDocumentPosition(order[k]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // No story stick: that is a door's, and the piece is a cabinet.
    expect(within(cut()).queryByRole('heading', { level: 3, name: /layout \(story stick\)$/ })).toBeNull()
    noNaN()
  })

  it('W3030: Door ×2, and the shelf-pin note', async () => {
    const m = cabinet('wall_pair')
    await open(m)
    // The pair's two doors come out the same, so they are one group, counted.
    expect(titles()).toEqual(['Case', 'Face frame', 'Door ×2'])
    // Its rows are one door's.
    expect(rowsOf('Door ×2').map((r) => written(r).slice(0, 2))).toEqual([
      ['Hinge stile / Lock stile', '2'],
      ['Top rail', '1'],
      ['Bottom rail', '1'],
      ['Panel', '1'],
    ])
    expect(rowsOf('Case').map(written)).toContainEqual(['Adjustable shelf', '2', '27 7/8', '10', '3/4'])
    expect(notes()).toEqual([
      'Case: Shelf-pin holes: 1/4″, two rows on each side, 1 1/2″ from the front and the back, for 2 adjustable shelves.',
      'Case: Back: nail it to the bottom, the top and the nailer.',
      'Face frame: Fix to the case with glue and pocket screws from inside the case.',
      'Door ×2: Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2',
    ])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([[HINGE, '4', '$6.00', '$24.00']])
    expect(cut().querySelector('.hwcost')!.textContent).toBe('Hardware $24.00')
    noNaN()
  })

  it('B36: Door ×2, Drawer ×2, and the slide support at the mullion as the engine sizes it', async () => {
    await open(cabinet('base_drawers_pair'))
    expect(titles()).toEqual(['Case', 'Base', 'Face frame', 'Door ×2', 'Drawer ×2'])
    // Both drawers' slides screw to one support behind the mullion. It starts at the nailer's front
    // face, which its height overlaps: 22 1/4″ long (plan D4's 23″ is out of date).
    expect(rowsOf('Case').map(written)).toContainEqual(['Slide support', '1', '22 1/4', '3', '1 1/2'])
    expect(hwRows().map((r) => r.slice(0, 4))).toEqual([
      [HINGE, '4', '$6.00', '$24.00'],
      [SLIDE, '2', '$18.00', '$36.00'],
    ])
    expect(cut().querySelector('.hwcost')!.textContent).toBe('Hardware $60.00')
    noNaN()
  })

  it("a door's cut panel is as before: one group, no heading, no notes, no hardware cost", async () => {
    // The rest of what it shows is cutPanel.test.tsx's, which runs unchanged.
    const m = starter('Three-panel door', { name: 'Pocket door', fromLibraryId: 'lib_three_panel_door' })
    await open(m)
    expect(groupHeads()).toHaveLength(0)
    expect(cutTable().querySelectorAll('tbody')).toHaveLength(1)
    expect([...cutTable().querySelectorAll('tbody tr')].map(rowName)).toEqual([
      'Left stile / Right stile',
      'Top rail',
      'Bottom rail',
      'Lock rail / Intermediate rail',
      'Panel',
    ])
    expect(cut().querySelector('.gnotes')).toBeNull()
    expect(cut().querySelector('.hwcost')).toBeNull()
    expect(within(cut()).getByText('Nothing on the door yet. Drag hardware from the bottom of the screen onto a face.')).toBeTruthy()
  })

  it('a cut row in a group still picks its part', async () => {
    const { m, caseBlock, box } = b18()
    const { user } = await open(m)
    // Two groups have a Bottom: the case's and the drawer box's.
    const caseBottom = must(rowsOf('Case').find((r) => rowName(r) === 'Bottom'))
    const boxBottom = must(rowsOf('Drawer, upper').find((r) => rowName(r) === 'Bottom'))

    await user.click(within(caseBottom).getByRole('button', { name: 'Bottom' }))
    expect(pick()).toEqual({ part: caseBlock.parts.bottom })
    expect(caseBottom.className).toContain('picked')
    expect(boxBottom.className).not.toContain('picked')

    await user.click(within(boxBottom).getByRole('button', { name: 'Bottom' }))
    expect(pick()).toEqual({ part: box.parts.bottom })
    expect(boxBottom.className).toContain('picked')
    expect(caseBottom.className).not.toContain('picked')

    // Hovering a row lights it alone: each row's key is its own, whichever group it is in.
    await user.hover(caseBottom)
    expect(caseBottom.className).toContain('hot')
    expect([...cutTable().querySelectorAll('tr.hot')]).toHaveLength(1)

    // Picking a part on the drawing marks its row.
    await picked({ part: caseBlock.parts.side_r })
    expect(must(rowsOf('Case').find((r) => rowName(r) === 'Left side / Right side')).className).toContain('picked')
  })

  // A group of blocks alike ("Door ×2", "Drawer ×2") is one block's rows, each holding that row's parts
  // of every block in it (core's cutlistGroups): a part of any of them finds its row, and a row lights
  // them all. A click on a row picks the first block's part.
  it("Door ×2 is both doors: the second door's stile marks its row, and hovering the row lights both doors' stiles", async () => {
    const m = cabinet('wall_pair')
    const { user } = await open(m)
    const [first, second] = must(cutOf(evaluateRules(m).model).groups.find((g) => g.name === 'Door')).blocks.map((id) => blockOf(m, id, 'frame'))
    const row = (name: string) => must(rowsOf('Door ×2').find((r) => rowName(r) === name))
    for (const door of [first, second]) {
      for (const [part, name] of [
        [door.parts.stile_l, 'Hinge stile / Lock stile'],
        [door.parts.stile_r, 'Hinge stile / Lock stile'],
        [door.parts.rail_top, 'Top rail'],
        [door.parts.rail_bottom, 'Bottom rail'],
      ] as const) {
        await picked({ part })
        expect(row(name).className, `${door.id} ${name}`).toContain('picked')
        expect(cutTable().querySelectorAll('tr.picked')).toHaveLength(1)
      }
    }
    await picked(null)
    await user.hover(row('Hinge stile / Lock stile'))
    lit(m, [first.parts.stile_l, first.parts.stile_r, second.parts.stile_l, second.parts.stile_r])
    // Its rows read as one door's still (the W3030 test above), and a click picks the first door's stile.
    await user.click(within(row('Hinge stile / Lock stile')).getByRole('button', { name: 'Hinge stile / Lock stile' }))
    expect([first.parts.stile_l, first.parts.stile_r]).toContain(must(pick() as { part: string }).part)
    noNaN()
  })

  it("Drawer ×2 is both drawers: the second drawer's front and box parts find their rows, and a row lights both", async () => {
    const m = cabinet('base_drawers_pair')
    const { user } = await open(m)
    const blocks = must(cutOf(evaluateRules(m).model).groups.find((g) => g.name === 'Drawer')).blocks // each drawer's front and box
    const drawers = [0, 2].map((k) => ({ front: blockOf(m, blocks[k], 'slab'), box: blockOf(m, blocks[k + 1], 'drawer_box') }))
    const row = (name: string) => must(rowsOf('Drawer ×2').find((r) => rowName(r) === name))
    expect(rowsOf('Drawer ×2').map(rowName)).toEqual(['Drawer front', 'Slide spacer', 'Left side / Right side', 'Box front', 'Back', 'Bottom'])
    for (const { front, box } of drawers) {
      for (const [part, name] of [
        [front.parts.slab, 'Drawer front'],
        [must(box.parts.spacers[0]), 'Slide spacer'],
        [box.parts.side_l, 'Left side / Right side'],
        [box.parts.side_r, 'Left side / Right side'],
        [must(box.parts.front), 'Box front'],
        [box.parts.back, 'Back'],
        [box.parts.bottom, 'Bottom'],
      ] as const) {
        await picked({ part })
        expect(row(name).className, `${box.id} ${name}`).toContain('picked')
        expect(cutTable().querySelectorAll('tr.picked')).toHaveLength(1)
      }
    }
    await picked(null)
    await user.hover(row('Drawer front'))
    lit(m, drawers.map((d) => d.front.parts.slab))
    await user.click(within(row('Drawer front')).getByRole('button', { name: 'Drawer front' }))
    expect(pick()).toEqual({ part: drawers[0].front.parts.slab })
    noNaN()
  })

  it('a door with a free board just like one of its parts: one row holding both, as before', async () => {
    // The engine's own rows (CutlistResult.rows) for a door on its own: a board in no block merges into
    // the row of a part it matches, as it always did; its groups would keep it apart, under Other parts.
    const slab = starter('Slab door')
    const door = must(evaluateRules(slab).model.boards[0])
    const m = change(slab, [
      {
        op: 'add_board',
        board: {
          id: 'brd_spare',
          name: 'Spare',
          kind: door.kind,
          species: door.species,
          dims: { ...door.dims },
          glue_up: door.glue_up, // glued up as the slab is, so the engine's row for the slab holds it too
          transform: { pos: [40, 0, 0], rot: [0, 0, 0] },
        },
      },
    ])
    const engine = cutOf(evaluateRules(m).model)
    expect(engine.rows.map((r) => r.boardIds)).toEqual([[door.id, 'brd_spare']])
    expect(engine.groups.map((g) => g.name)).toEqual(['Slab door', 'Other parts'])
    await open(m)
    expect(groupHeads()).toHaveLength(0)
    const rows = [...cutTable().querySelectorAll('tbody tr')]
    expect(rows).toHaveLength(1)
    expect(written(rows[0]).slice(1)).toEqual(['2', '30', '15', '3/4'])
    for (const part of [door.id, 'brd_spare']) {
      await picked({ part })
      expect(rows[0].className, part).toContain('picked')
    }
    noNaN()
  })
})

describe('why a block is the size it is', () => {
  it("the why of the box's depth", async () => {
    const { m, box } = b18()
    const { model, explain } = evaluateRules(m)

    // Its depth: the longest slide that fits, in the engine's words.
    const depth = must(whyForAxis(model, explain, null, box.id, 'z', 'Drawer box depth'))
    expect(depth.result).toBe(22)
    expect(depth.says).toBe(BOX_DEPTH)
    // The room it was chosen for, worked out: from the drawer front's back face to the back's front face, less what is kept clear.
    const room = drill(depth, 'the longest slide that fits')
    expect([room.result, sum(room)]).toEqual([22.75, 22.75])
    expect(read(room)).toEqual([
      ["the drawer front's back face", 24],
      ['Back front face', 0.25],
      ['slide back clearance', 1],
    ])

    // Its width: the opening it is measured from, less the slide's clearance each side, in the
    // words of its number expressions.
    const width = must(whyForAxis(model, explain, null, box.id, 'x', 'Drawer box width'))
    expect(width.result).toBe(14)
    expect(read(width)).toEqual([
      ["the opening's right edge", 16.5],
      ["the opening's left edge", 1.5],
      ['0″ − slide side clearance', 0.5],
      ['0″ − slide side clearance', 0.5],
    ])
    expect(ops(width)).toEqual(['−', '−', '−'])
    expect(width.says).toBeUndefined()

    // On screen: the drawer's left side, its length, down to the box's back face and its depth.
    const { user } = await open(m)
    await picked({ part: box.parts.side_l })
    await user.click(within(stage()).getByRole('button', { name: 'Left side length, 21 7/8″. Click to see where it comes from.' }))
    const pop = () => screen.getByRole('dialog')
    expect(pop().getAttribute('aria-label')).toBe('Left side length')
    await user.click(within(pop()).getByRole('button', { name: "the drawer box's back face, 2″. Click to see where it comes from." }))
    expect(pop().getAttribute('aria-label')).toBe("The drawer box's back face")
    await user.click(within(pop()).getByRole('button', { name: 'drawer box depth, 22″. Click to see where it comes from.' }))
    expect(pop().getAttribute('aria-label')).toBe('Drawer box depth')
    expect(pop().querySelector('.whysays')!.textContent).toBe(BOX_DEPTH)
    noNaN()
  })

  it("a part mirrored about its block reads that block's box, not the piece's", () => {
    const { m, caseBlock, door } = b18()
    const { model, explain } = evaluateRules(m)

    // The case's right side, mirrored about the case (x 1/4 to 17 3/4), not about the 18″ piece.
    const across = must(whyForAxis(model, explain, null, caseBlock.parts.side_r, 'x', 'Right side across'))
    expect(across.result).toBe(17.375)
    expect(read(across)).toEqual([
      ["the case's right edge", 17.75],
      ["the case's left edge", 0.25],
      ['Left side middle', 0.625],
    ])
    expect(sum(across)).toBe(17.375)

    // The door's lock stile is mirrored about the door (x 1 to 17): its top rail runs between the
    // stiles' faces as the door's box puts them, and the arithmetic comes to the engine's length.
    const doorView = must(readDoor(model, door.id))
    const rail = railLengthWhy(model, explain, doorView, door.parts.rail_top)
    const between = drill(rail, 'between the stiles')
    expect(between.result).toBe(11.5)
    expect(sum(between)).toBeCloseTo(11.5, 9)
    expect(sum(rail)).toBeCloseTo(rail.result, 9)
  })

  it("the wall cabinet's pair: each door's stiles from its own box", () => {
    const m = cabinet('wall_pair')
    const { model, explain } = evaluateRules(m)
    const cab = must(readCabinet(model))
    for (const b of cab.blocks.filter((x) => x.use === 'door')) {
      const block = blockOf(model, b.id, 'frame')
      const doorView = must(readDoor(model, b.id))
      const rail = railLengthWhy(model, explain, doorView, block.parts.rail_top)
      const between = drill(rail, 'between the stiles')
      // 13 15/16″ wide doors, 2 1/4″ stiles: 9 7/16″ between them, on each door of the pair.
      expect(between.result).toBeCloseTo(9.4375, 9)
      expect(sum(between)).toBeCloseTo(between.result, 9)
    }
  })
})
