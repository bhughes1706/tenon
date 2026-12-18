import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  SPLIT_OWNED,
  evaluateRules,
  frameBlock,
  makeFrameDoorOps,
  nestsIn,
  rowOf,
  sameInSiblings,
  sameInSections,
  seqIds,
  setDividerPosition,
  setSplitSpacing,
  siblingsToMatch,
  spaceEvenly,
  splitSection,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { Board, FrameBlock, FrameDoorSpec, IdMaker, Model, Op, Section } from '../../../index.js'
import { build, fillBoard, roundTrip, settled } from './helpers.js'

// Positions, spacing and "the same in the other panels" (build 1, Task 8; door design §5.3): a
// divider set to a typed position from the door's edge, spaced evenly again, a split's spacing
// changed, and a split made again in every sibling panel. Each edit is one batch, validated as the
// screen sends it, and undone exactly.

// Brian's pocket door as one panel, with the golden door's middle rail width and tenon thickness.
const POCKET: FrameDoorSpec = {
  name: 'Three-panel door',
  size: [42, 80, 1.75],
  species: 'spc_white_oak',
  numbers: { stile_w: 5, top_rail_w: 5, bottom_rail_w: 10, mid_rail_w: 5, panel_t: 0.5, groove_d: 0.5, groove_w: 0.5, tenon_t: 0.5 },
  joint: 'mt',
}

const CABINET: FrameDoorSpec = {
  name: 'Cabinet door',
  size: [24, 30, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}

const shop = SHOP_DEFAULTS

function door(spec: FrameDoorSpec, tag: string): { m: Model; ids: IdMaker; blk: string; root: string } {
  const ids = seqIds(tag)
  const m = build(makeFrameDoorOps(spec, shop, ids))
  const block = blockOf(m)
  return { m, ids, blk: block.id, root: block.root.id }
}
const blockOf = (m: Model): FrameBlock => {
  const b = frameBlock(m)
  if (!b) throw new Error('no frame block')
  return b
}
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const panels = (m: Model): Board[] => m.boards.filter((b) => b.kind === 'panel')
const number = (m: Model, name: string) => m.piece?.numbers.find((n) => n.name === name)
const centre = (b: Board, axis: 0 | 1): number => {
  const box = worldAABB(b)
  return (box.min[axis] + box.max[axis]) / 2
}
const height = (b: Board): number => {
  const box = worldAABB(b)
  return box.max[1] - box.min[1]
}
const sectionAt = (m: Model, ...path: number[]): Section => path.reduce<Section>((s, k) => s.split!.sections[k], blockOf(m).root)
const namesById = (m: Model): Record<string, string> => Object.fromEntries(m.boards.map((b) => [b.id, b.name]))
// An edit, as the screen sends it: accepted with no refusal, written as validateOps hands it over
// (so undo inverts exactly what was sent), and undone exactly.
function edit(m: Model, ops: Op[]): Model {
  expect(ops.length).toBeGreaterThan(0)
  const v = validateOps(ops, m)
  expect(v.errors).toEqual([])
  expect(v.rule_errors).toEqual([])
  expect(v.ops).toEqual(ops)
  return roundTrip(m, ops)
}
// The pocket door with its two middle rails, evenly spaced.
function pocket(tag: string, count = 2) {
  const p = door(POCKET, tag)
  const d = edit(p.m, splitSection(p.m, p.blk, p.root, 'rails', count, shop, p.ids))
  return { ...p, d, rails: blockOf(d).root.split!.dividers }
}

describe('setDividerPosition', () => {
  it('set the lower of the pocket door’s two middle rails to 36″', () => {
    const { d, ids, blk, root, rails } = pocket('a')
    const [lower, upper] = rails
    const before = blockOf(d).root.split!
    const s = edit(d, setDividerPosition(d, blk, lower, 36, shop, ids))

    // Both rails keep their ids: the lower one is its own split at a set position, in the root
    // section as before; the upper one an even split of one in the section above it.
    const split = blockOf(s).root.split!
    expect(blockOf(s).root.id).toBe(root)
    expect(split).toMatchObject({ dir: 'rails', dividers: [lower], spacing: { kind: 'set', at: 'pos_1' }, width: 'mid_rail_w', tenon: null })
    expect(split.sections[0]).toEqual(before.sections[0])
    expect(split.sections[1].split).toEqual({
      dir: 'rails',
      dividers: [upper],
      spacing: { kind: 'even' },
      width: 'mid_rail_w',
      tenon: null,
      sections: before.sections.slice(1),
    })

    // The lower one's centre is 36″ from the door's bottom edge; the upper one sits evenly between
    // it and the top rail: (38 1/2 + 75) ÷ 2.
    expect(centre(board(s, lower), 1)).toBeCloseTo(36, 9)
    expect(centre(board(s, upper), 1)).toBeCloseTo(56.75, 9)
    expect(board(s, lower).place).toMatchObject({ y: { rule: 'at', mine: 'mid', to: { of: blk, at: 'min' }, offset: 36 } })
    expect(board(s, lower).links['place.y.offset']).toBe('pos_1')
    const { parts } = blockOf(s)
    expect(board(s, upper).place).toMatchObject({
      y: { rule: 'divide', index: 0, count: 1, from: { of: lower, at: 'max' }, to: { of: parts.rail_top, at: 'min' }, spacing: { kind: 'even' } },
    })
    expect(number(s, 'pos_1')).toEqual({
      name: 'pos_1',
      label: 'Lock rail, centre from the bottom',
      value: 36,
      group: 'Frame',
      rule: null,
      follows: true,
      block: blk,
      source: 'piece',
    })

    // Three panels kept, with their openings and every joint; 23 1/2″, 15 3/4″ and 15 3/4″ high.
    expect(panels(s).map((p) => p.id)).toEqual(panels(d).map((p) => p.id))
    expect(panels(s).map(height).map((h) => +h.toFixed(9))).toEqual([23.5, 15.75, 15.75])
    expect(s.openings).toEqual(d.openings)
    expect(s.joints).toEqual(d.joints)
    // And every name: the rails' and the panels' (the nesting doesn't show).
    expect(namesById(s)).toEqual(namesById(d))
    expect(evaluateRules(s).errors).toEqual([])

    // Set again: only its number changes, named by its block.
    const ops = setDividerPosition(s, blk, lower, 40, shop, ids)
    expect(ops).toEqual([{ op: 'set_number', name: 'pos_1', block: blk, value: 40 }])
    const t = edit(s, ops)
    expect(centre(board(t, lower), 1)).toBeCloseTo(40, 9)
    expect(centre(board(t, upper), 1)).toBeCloseTo((42.5 + 75) / 2, 9)
    expect(setDividerPosition(t, blk, lower, 40, shop, ids)).toEqual([])
  })

  it('a mullion is measured to its centre from the door’s left edge', () => {
    const { m, ids, blk, root } = door(CABINET, 'm')
    const d = edit(m, splitSection(m, blk, root, 'mullions', 2, shop, ids))
    const [left, right] = blockOf(d).root.split!.dividers
    const s = edit(d, setDividerPosition(d, blk, right, 16, shop, ids))
    expect(centre(board(s, right), 0)).toBeCloseTo(16, 9)
    // The left one evenly between the left stile and the set mullion: (2 1/4 + 14 7/8) ÷ 2.
    expect(centre(board(s, left), 0)).toBeCloseTo((2.25 + 14.875) / 2, 9)
    expect(board(s, right).links['place.x.offset']).toBe('pos_2')
    expect(number(s, 'pos_2')).toMatchObject({ value: 16, label: 'Mullion, centre from the left', group: 'Frame', source: 'piece' })
    // Its split's left section holds the left mullion's even split.
    expect(blockOf(s).root.split!.sections[0].split).toMatchObject({ dir: 'mullions', dividers: [left], width: 'div_w_1' })
    expect(namesById(s)).toEqual(namesById(d))
  })

  it('a position the door can’t take is refused in words, the door unchanged', () => {
    const { d, ids, blk, rails } = pocket('r')
    // 5″ up is inside the 10″ bottom rail: the panel below it has no room.
    const v = validateOps(setDividerPosition(d, blk, rails[0], 5, shop, ids), d)
    expect(v.ok).toBe(false)
    expect(v.rule_errors.map((e) => e.code)).toContain('RULE_OPENING_EMPTY')
    expect(v.errors).toContain(
      "RULE_OPENING_EMPTY: Panel, bottom section can't fill its opening. The opening “Panel” has no room between Bottom rail's " +
        "top edge (10″) and Lock rail's bottom edge (2 1/2″). Make Bottom rail and Lock rail narrower, or make the piece taller.",
    )
    for (const e of v.errors) expect(e).not.toContain('NaN')
  })

  it('nothing to set: [] and no throw', () => {
    const { d, ids, blk, rails } = pocket('n')
    const { parts } = blockOf(d)
    expect(setDividerPosition(d, 'blk_none', rails[0], 36, shop, ids)).toEqual([])
    expect(setDividerPosition(d, blk, parts.stile_l, 36, shop, ids)).toEqual([])
    expect(setDividerPosition(d, blk, 'brd_none', 36, shop, ids)).toEqual([])
    for (const at of [NaN, Infinity]) expect(setDividerPosition(d, blk, rails[0], at, shop, ids)).toEqual([])
  })
})

describe('spaceEvenly', () => {
  it('space evenly again flattens back to the original', () => {
    const { d, ids, blk, rails } = pocket('e')
    for (const rail of rails) {
      const ops = setDividerPosition(d, blk, rail, 36, shop, ids)
      // Whichever rail is set 36″ up is the lock rail (the upper one swaps names with the lower),
      // and its number is labelled so as it is made.
      expect(ops.filter((o) => o.op === 'set_number')).toEqual([expect.objectContaining({ name: 'pos_1', label: 'Lock rail, centre from the bottom' })])
      const s = edit(d, ops)
      expect([board(s, rail).name, board(s, rails.find((r) => r !== rail)!).name]).toEqual(['Lock rail', 'Intermediate rail'])
      const back = edit(s, spaceEvenly(s, blk, rail))
      // The set position's number goes with it, so the door is the one it was.
      expect(settled(back)).toEqual(settled(d))
    }

    // The middle of three rails: rails nested either side of it, and back.
    const three = pocket('e3', 3)
    const middle = three.rails[1]
    const s = edit(three.d, setDividerPosition(three.d, three.blk, middle, 40, shop, three.ids))
    expect(blockOf(s).root.split!.sections.map((c) => c.split?.dividers)).toEqual([[three.rails[0]], [three.rails[2]]])
    expect(blockOf(s).root.split!.sections.flatMap((c) => c.split!.dividers.map((id) => board(s, id).place))).toMatchObject([
      { y: { rule: 'divide', index: 0, count: 1, to: { of: middle, at: 'min' } } },
      { y: { rule: 'divide', index: 0, count: 1, from: { of: middle, at: 'max' } } },
    ])
    expect(settled(edit(s, spaceEvenly(s, three.blk, middle)))).toEqual(settled(three.d))

    // A rail already evenly spaced: nothing to do.
    expect(spaceEvenly(d, blk, rails[0])).toEqual([])
    expect(spaceEvenly(d, 'blk_none', rails[0])).toEqual([])
  })

  it('a side with a set rail of its own stays as it is: an even split of one', () => {
    const { d, ids, blk, rails } = pocket('o')
    const [lower, upper] = rails
    let s = edit(d, setDividerPosition(d, blk, lower, 36, shop, ids))
    s = edit(s, setDividerPosition(s, blk, upper, 60, shop, ids))
    expect(sectionAt(s, 1).split).toMatchObject({ dividers: [upper], spacing: { kind: 'set', at: 'pos_2' } })

    const e = edit(s, spaceEvenly(s, blk, lower))
    const split = blockOf(e).root.split!
    expect(split).toMatchObject({ dividers: [lower], spacing: { kind: 'even' } })
    expect(split.sections[1]).toEqual(sectionAt(s, 1))
    // Evenly between the bottom and top rails; the upper rail stays at 60″.
    expect(board(e, lower).place).toMatchObject({ y: { rule: 'divide', index: 0, count: 1, spacing: { kind: 'even' } } })
    expect(board(e, lower).links['place.y.offset']).toBeUndefined()
    expect(centre(board(e, lower), 1)).toBeCloseTo(42.5, 9)
    expect(centre(board(e, upper), 1)).toBeCloseTo(60, 9)
    expect(number(e, 'pos_1')).toBeUndefined()
    expect(number(e, 'pos_2')).toMatchObject({ value: 60 })
  })

  it('both rails of the pocket door set, then each spaced evenly again, in either order: the one even row it was', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const { d, ids, blk, rails } = pocket(`u${order[0]}`)
      let s = edit(d, setDividerPosition(d, blk, rails[0], 30, shop, ids))
      s = edit(s, setDividerPosition(s, blk, rails[1], 60, shop, ids))

      // The first one spaced evenly again: the other is still set, nested in the row.
      s = edit(s, spaceEvenly(s, blk, rails[order[0]]))
      const first = blockOf(s).root.split!
      expect(first.dividers).toEqual([rails[0]])
      expect(first.spacing.kind).toBe(order[0] === 0 ? 'even' : 'set')
      expect(first.sections[1].split).toMatchObject({ dividers: [rails[1]], spacing: { kind: order[0] === 0 ? 'set' : 'even' } })

      // The second: they are one even split of both rails again, as the door was.
      s = edit(s, spaceEvenly(s, blk, rails[order[1]]))
      expect(blockOf(s).root).toEqual(blockOf(d).root)
      expect(blockOf(s).root.split!.dividers).toEqual(rails)
      expect(settled(s)).toEqual(settled(d))
      expect(spaceEvenly(s, blk, rails[0])).toEqual([])
      expect(number(s, 'pos_1')).toBeUndefined()
      expect(number(s, 'pos_2')).toBeUndefined()
    }
  })

  it('a split under a set position stays nested until that one is spaced evenly too', () => {
    const { d, ids, blk, rails } = pocket('p')
    let s = edit(d, setDividerPosition(d, blk, rails[0], 30, shop, ids))
    s = edit(s, setDividerPosition(s, blk, rails[1], 60, shop, ids))
    const e = edit(s, spaceEvenly(s, blk, rails[1]))
    const root = blockOf(e).root.split!
    expect(root).toMatchObject({ dividers: [rails[0]], spacing: { kind: 'set' } })
    expect(root.sections[1].split).toMatchObject({ dividers: [rails[1]], spacing: { kind: 'even' } })
    expect(rowOf(blockOf(e).root)).toHaveLength(3)
  })

  it('three rails set one by one and spaced evenly again in any order: one even row of the three', () => {
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
    for (const [i, order] of orders.entries()) {
      const { d, ids, blk, rails } = pocket(`t${i}`, 3)
      let s = d
      for (const [k, y] of [24, 50, 62].entries()) s = edit(s, setDividerPosition(s, blk, rails[k], y, shop, ids))
      for (const k of order) s = edit(s, spaceEvenly(s, blk, rails[k]))
      expect(blockOf(s).root).toEqual(blockOf(d).root)
      expect(settled(s)).toEqual(settled(d))
    }
  })

  it('the same for mullions', () => {
    const p = door(CABINET, 'mu')
    const d = edit(p.m, splitSection(p.m, p.blk, p.root, 'mullions', 2, shop, p.ids))
    const mullions = blockOf(d).root.split!.dividers
    expect(blockOf(d).root.split!.dir).toBe('mullions')
    for (const order of [[0, 1], [1, 0]]) {
      let s = edit(d, setDividerPosition(d, p.blk, mullions[0], 6, shop, p.ids))
      s = edit(s, setDividerPosition(s, p.blk, mullions[1], 16, shop, p.ids))
      s = edit(s, spaceEvenly(s, p.blk, mullions[order[0]]))
      expect(rowOf(blockOf(s).root)).toHaveLength(3)
      s = edit(s, spaceEvenly(s, p.blk, mullions[order[1]]))
      expect(blockOf(s).root).toEqual(blockOf(d).root)
      expect(settled(s)).toEqual(settled(d))
    }
  })

  it('a parent split that is not even, or whose dividers are joined another way, is not flattened into', () => {
    const { d, ids, blk, rails } = pocket('j')
    let s = edit(d, setDividerPosition(d, blk, rails[0], 30, shop, ids))
    s = edit(s, setDividerPosition(s, blk, rails[1], 60, shop, ids))
    s = edit(s, spaceEvenly(s, blk, rails[0])) // the root is even now, holding the lower rail
    // The lower rail changes its joint (a stub), the upper one is spaced evenly in its turn: they
    // are joined differently, so the upper one stays an even split of one nested in its row.
    const stub = s.joints.filter((j) => j.b === rails[0] && j.type === 'mortise_tenon')
    expect(stub.length).toBeGreaterThan(0)
    const toStub = stub.map((j): Op => ({ op: 'update_joint', id: j.id, patch: { params: { ...(j.params as object), stub: true } } }))
    const t = edit(s, toStub)
    const e = edit(t, spaceEvenly(t, blk, rails[1]))
    expect(blockOf(e).root.split).toMatchObject({ dividers: [rails[0]], spacing: { kind: 'even' } })
    expect(blockOf(e).root.split!.sections[1].split).toMatchObject({ dividers: [rails[1]], spacing: { kind: 'even' } })
  })
})

describe('sameInSiblings', () => {
  it('six-panel: lock rail at 36, frieze rail at 60, a mullion in each row via sameInSiblings', () => {
    const { d, ids, blk, rails } = pocket('six')
    const [lock, frieze] = rails
    let s = edit(d, setDividerPosition(d, blk, lock, 36, shop, ids))
    s = edit(s, setDividerPosition(s, blk, frieze, 60, shop, ids))
    const bottom = sectionAt(s, 0).id
    s = edit(s, splitSection(s, blk, bottom, 'mullions', 1, shop, ids))
    expect(siblingsToMatch(s, blk, bottom)).toEqual([sectionAt(s, 1, 0).id, sectionAt(s, 1, 1).id])
    s = edit(s, sameInSiblings(s, blk, bottom, shop, ids))

    expect(panels(s)).toHaveLength(6)
    expect(evaluateRules(s).errors).toEqual([])
    // A mullion in each row, centred, all three the same width number; a tenon length for each row.
    const rows = [sectionAt(s, 0), sectionAt(s, 1, 0), sectionAt(s, 1, 1)]
    const splits = rows.map((r) => r.split!)
    expect(splits.map((x) => [x.dir, x.dividers.length, x.width])).toEqual(Array(3).fill(['mullions', 1, 'div_w_3']))
    expect(splits.map((x) => x.tenon)).toEqual(['div_tenon_3', 'div_tenon_4', 'div_tenon_5'])
    for (const x of splits) expect(centre(board(s, x.dividers[0]), 0)).toBeCloseTo(21, 9)
    // In shop words, as the rows read: bottom, middle and top.
    expect(number(s, 'div_w_3')?.label).toBe('Mullion width')
    expect(splits.map((x) => number(s, x.tenon!)?.label)).toEqual(
      ['bottom section', 'middle section', 'top section'].map((w) => `Divider tenon length, ${w}`),
    )
    expect(splits.map((x) => board(s, x.dividers[0]).name)).toEqual(['bottom', 'middle', 'top'].map((w) => `Mullion, ${w} section`))
    expect(rows.flatMap((r) => r.split!.sections.map((c) => board(s, fillBoard(c.fill)).name))).toEqual(
      ['bottom', 'middle', 'top'].flatMap((w) => [`Panel, ${w} section, left section`, `Panel, ${w} section, right section`]),
    )
    expect([board(s, lock).name, board(s, frieze).name]).toEqual(['Lock rail', 'Intermediate rail'])
    expect([number(s, 'pos_1')?.label, number(s, 'pos_2')?.label]).toEqual([
      'Lock rail, centre from the bottom',
      'Intermediate rail, centre from the bottom',
    ])
    // Nothing left to match.
    expect(siblingsToMatch(s, blk, bottom)).toEqual([])
    expect(sameInSiblings(s, blk, bottom, shop, ids)).toEqual([])
  })

  it('siblingsToMatch lists only filled siblings', () => {
    const { d, ids, blk, root } = pocket('s')
    const [bottom, middle, top] = [0, 1, 2].map((k) => sectionAt(d, k).id)
    let s = edit(d, splitSection(d, blk, middle, 'mullions', 1, shop, ids))
    expect(siblingsToMatch(s, blk, middle)).toEqual([bottom, top])
    s = edit(s, splitSection(s, blk, top, 'mullions', 2, shop, ids))
    expect(siblingsToMatch(s, blk, middle)).toEqual([bottom])
    expect(siblingsToMatch(s, blk, top)).toEqual([bottom])
    // The root has none; nor does a section the door lacks.
    expect(siblingsToMatch(s, blk, root)).toEqual([])
    expect(siblingsToMatch(s, blk, 'sec_none')).toEqual([])
    // The same in the bottom panel only: one mullion, sharing the middle row's width.
    s = edit(s, sameInSiblings(s, blk, middle, shop, ids))
    expect(sectionAt(s, 0).split).toMatchObject({ dir: 'mullions', dividers: [expect.any(String)], width: sectionAt(s, 1).split!.width })
    expect(sectionAt(s, 2).split!.dividers).toHaveLength(2)
    // A section that isn't split has nothing to copy.
    expect(sameInSiblings(d, blk, bottom, shop, ids)).toEqual([])
  })

  it('a split nested in its row answers for the section it is part of', () => {
    // The pocket door with its lock rail set: the upper rail's split is part of the root's rails,
    // which have no siblings, so there is nothing to match.
    const { d, ids, blk, rails } = pocket('ns')
    let s = edit(d, setDividerPosition(d, blk, rails[0], 36, shop, ids))
    const upper = sectionAt(s, 1).id
    expect(siblingsToMatch(s, blk, upper)).toEqual([])
    expect(sameInSiblings(s, blk, upper, shop, ids)).toEqual([])

    // Six panels' rows, two mullions in the middle row and the right one set: the left one's
    // nested split stands for the middle row, and matching it puts two mullions in the others.
    s = edit(s, setDividerPosition(s, blk, rails[1], 60, shop, ids))
    const [bottom, middle, top] = [sectionAt(s, 0), sectionAt(s, 1, 0), sectionAt(s, 1, 1)].map((x) => x.id)
    s = edit(s, splitSection(s, blk, middle, 'mullions', 2, shop, ids))
    const [, right] = sectionAt(s, 1, 0).split!.dividers
    s = edit(s, setDividerPosition(s, blk, right, 30, shop, ids))
    const nested = sectionAt(s, 1, 0, 0)
    expect(nested.split).toMatchObject({ dir: 'mullions', dividers: [expect.any(String)], spacing: { kind: 'even' } })
    expect(siblingsToMatch(s, blk, nested.id)).toEqual([bottom, top])
    expect(siblingsToMatch(s, blk, middle)).toEqual([bottom, top])
    s = edit(s, sameInSiblings(s, blk, nested.id, shop, ids))
    const width = sectionAt(s, 1, 0).split!.width
    for (const row of [sectionAt(s, 0), sectionAt(s, 1, 1)]) {
      expect(row.split).toMatchObject({ dir: 'mullions', width, spacing: { kind: 'even' } })
      expect(row.split!.dividers).toHaveLength(2)
    }
    expect(panels(s)).toHaveLength(9)
    expect(evaluateRules(s).errors).toEqual([])
  })
})

describe('sameInSections', () => {
  it('a mullion made again in panels of another split: the upper rail its own split, as the six-panel door’s frieze rail', () => {
    // One middle rail, then the upper section split by a rail of its own: its panels are no
    // siblings of the lower one, so "the same in the other panels" can't reach them; this can.
    const { d, ids, blk } = pocket('sec', 1)
    const [lower, upper] = [sectionAt(d, 0).id, sectionAt(d, 1).id]
    let s = edit(d, splitSection(d, blk, upper, 'rails', 1, shop, ids))
    const [middle, top] = [sectionAt(s, 1, 0).id, sectionAt(s, 1, 1).id]
    s = edit(s, splitSection(s, blk, lower, 'mullions', 1, shop, ids))
    expect(siblingsToMatch(s, blk, lower)).toEqual([])
    s = edit(s, sameInSections(s, blk, lower, [middle, top, upper, 'sec_none'], shop, ids))

    expect(panels(s)).toHaveLength(6)
    expect(evaluateRules(s).errors).toEqual([])
    const rows = [sectionAt(s, 0), sectionAt(s, 1, 0), sectionAt(s, 1, 1)]
    expect(rows.map((r) => [r.split!.dir, r.split!.dividers.length, r.split!.width])).toEqual(Array(3).fill(['mullions', 1, rows[0].split!.width]))
    for (const r of rows) expect(centre(board(s, r.split!.dividers[0]), 0)).toBeCloseTo(21, 9)
    // Nothing left filled to match: none of them, nor a section that isn't split.
    expect(sameInSections(s, blk, lower, [middle, top], shop, ids)).toEqual([])
    expect(sameInSections(d, blk, lower, [upper], shop, ids)).toEqual([])
  })
})

describe('setSplitSpacing', () => {
  it('graduated spacing on a 3-rail split puts the smallest opening at the top', () => {
    const { d, blk, root, rails } = pocket('g', 3)
    const graduated = { kind: 'graduated', step: 1, from: 'max' } as const
    const s = edit(d, setSplitSpacing(d, blk, root, graduated))
    // (65 − 3 × 5) ÷ 4 = 12 1/2 each when even; a 1″ step from the top: 11, 12, 13 and 14.
    const byHeight = [...panels(s)].sort((p, q) => centre(p, 1) - centre(q, 1))
    expect(byHeight.map(height).map((h) => +h.toFixed(9))).toEqual([14, 13, 12, 11])
    expect(blockOf(s).root.split!.spacing).toEqual(graduated)
    rails.forEach((id, k) => expect(board(s, id).place).toMatchObject({ y: { rule: 'divide', index: k, count: 3, spacing: graduated } }))

    // Back to even: the door it was.
    expect(settled(edit(s, setSplitSpacing(s, blk, root, { kind: 'even' })))).toEqual(settled(d))
    // Nothing to change: the same spacing, a section that isn't split, a split at a set position.
    expect(setSplitSpacing(s, blk, root, graduated)).toEqual([])
    expect(setSplitSpacing(s, blk, sectionAt(s, 0).id, graduated)).toEqual([])
    const set = pocket('g1', 1)
    const at = edit(set.d, setDividerPosition(set.d, set.blk, set.rails[0], 36, shop, set.ids))
    expect(setSplitSpacing(at, set.blk, set.root, graduated)).toEqual([])
  })
})

// What the screen reads of a layout: the row a split makes through the splits nested in it, and
// which numbers a split owns (exported for the numbers column and the divider card, Task 16).
describe('rowOf, nestsIn and SPLIT_OWNED', () => {
  it('a row is the sections its dividers make: the pocket door has three, its rail set or not', () => {
    const { d, blk, rails, ids } = pocket('r')
    const root = blockOf(d).root
    expect(rowOf(root)).toHaveLength(3)
    expect(rowOf(root)).toEqual(root.split!.sections)
    // The lower rail set at 36 inches is its own split; the upper one is nested in the section
    // above it, and the row is still the three panels.
    const s = edit(d, setDividerPosition(d, blk, rails[0], 36, shop, ids))
    const set = blockOf(s).root
    expect(set.split!.dividers).toHaveLength(1)
    expect(nestsIn(set.split!.sections[1], set.split!)).toBe(true)
    expect(nestsIn(set.split!.sections[0], set.split!)).toBe(false) // a panel: not split at all
    expect(rowOf(set)).toHaveLength(3)
    expect(rowOf(set).map((x) => x.id)).toEqual([set.split!.sections[0].id, ...set.split!.sections[1].split!.sections.map((x) => x.id)])
  })

  it('a section that is not split is a row of its own', () => {
    const { d } = pocket('r1')
    const panel = sectionAt(d, 0)
    expect(rowOf(panel)).toEqual([panel])
  })

  it('a split made inside a panel is not part of the door row: it has a width of its own', () => {
    const { d, blk, ids } = pocket('r2')
    const panel = sectionAt(d, 0)
    const s = edit(d, splitSection(d, blk, panel.id, 'rails', 1, shop, ids))
    expect(nestsIn(sectionAt(s, 0), blockOf(s).root.split!)).toBe(false)
    expect(rowOf(blockOf(s).root)).toHaveLength(3)
  })

  it('the numbers a split owns: a divider width, its tenon length, a set position, not the door ones', () => {
    for (const name of ['div_w_1', 'div_w_12', 'div_tenon_3', 'pos_2']) expect(SPLIT_OWNED.test(name)).toBe(true)
    for (const name of ['mid_rail_w', 'stile_w', 'tenon_len', 'tenon_t', 'div_w', 'pos_', 'glass_1', 'xdiv_w_1']) expect(SPLIT_OWNED.test(name)).toBe(false)
  })
})
