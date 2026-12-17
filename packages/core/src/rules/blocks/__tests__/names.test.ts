import { describe, it, expect } from 'vitest'
import {
  HardwareTypeSchema,
  SHOP_DEFAULTS,
  findSection,
  frameBlock,
  labelOps,
  makeFrameDoorOps,
  makeSlabDoorOps,
  nameOps,
  partNames,
  sectionWords,
  seqIds,
  setSplitCount,
  splitSection,
} from '../../../index.js'
import type { FrameBlock, FrameDoorSpec, IdMaker, Model, Op, Section } from '../../../index.js'
import { build, change, fillBoard, handSplit, roundTrip } from './helpers.js'

// Part names (build 1, Task 6; door design §5.2): what a part of a door is called follows from
// where it is in the layout. nameOps gives the renames a layout edit brings; a part Brian renamed
// keeps his name.

const CABINET: FrameDoorSpec = {
  name: 'Cabinet door',
  size: [24, 30, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}

// A passage door: taller than 60″.
const PASSAGE: FrameDoorSpec = {
  name: 'Passage door',
  size: [32, 80, 1.75],
  species: 'spc_white_oak',
  numbers: { stile_w: 4.5, top_rail_w: 4.5, bottom_rail_w: 8, panel_t: 0.5, groove_d: 0.5, groove_w: 0.5 },
  joint: 'mt',
}

const HINGE = HardwareTypeSchema.parse({ name: 'Butt hinge, 3″', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null })
const KNOB = HardwareTypeSchema.parse({ name: 'Knob, 1¼″', kind: 'knob', size: [1.25, 1.25, 1.125], unit_cost: null, supplier: null })
const on = (id: string, board: string, type: typeof HINGE | typeof KNOB = HINGE): Op => ({
  op: 'add_hardware',
  placement: { id, type: { ...type, size: [...type.size] }, on: board, face: 'front', u: { from: 'min', dist: 1 }, v: { from: 'min', dist: 7 }, placed_by: null },
})

const blockOf = (m: Model): FrameBlock => {
  const b = frameBlock(m)
  if (!b) throw new Error('no frame block')
  return b
}

// A door, then splits by hand, each followed by the names they bring, as the layout edits will.
function door(spec: FrameDoorSpec, tag = 'd'): { m: Model; ids: IdMaker } {
  const ids = seqIds(tag)
  return { m: build(makeFrameDoorOps(spec, SHOP_DEFAULTS, ids)), ids }
}
function split(m: Model, section: string, dir: 'rails' | 'mullions', count: number, ids: IdMaker, set?: { at: string; value: number }): Model {
  const ops = handSplit(m, section, dir, count, ids, set ? { set } : {})
  return change(m, [...ops, ...nameOps(m, ops)])
}
// The section of a split, by where it is: [child, grandchild, …] indexes from the root.
const sectionAt = (m: Model, ...path: number[]): Section =>
  path.reduce<Section>((s, k) => s.split!.sections[k], blockOf(m).root)
// Every board's name, in board order.
const names = (m: Model): string[] => m.boards.map((b) => b.name)
const nameOf = (m: Model, id: string): string => m.boards.find((b) => b.id === id)!.name

describe('part names', () => {
  it('a one-panel door: stiles, rails and its panel', () => {
    const { m } = door(CABINET)
    const block = blockOf(m)
    expect(partNames(m, block)).toEqual({
      [block.parts.stile_l]: 'Left stile',
      [block.parts.stile_r]: 'Right stile',
      [block.parts.rail_top]: 'Top rail',
      [block.parts.rail_bottom]: 'Bottom rail',
      [fillBoard(block.root.fill)]: 'Panel',
    })
    // The door is made with its names, so there is nothing to rename.
    expect(nameOps(m, [])).toEqual([])
    // A slab door's board is the door.
    const slab = build(makeSlabDoorOps({ name: 'Slab door', size: [15, 30, 0.75], species: 'spc_black_cherry' }, seqIds('s')))
    expect(partNames(slab, slab.blocks[0])).toEqual({ brd_s_1: 'Door' })
  })

  it('a hinge on one stile makes it the hinge stile and the other the lock stile', () => {
    const { m } = door(CABINET)
    const { parts } = blockOf(m)
    const hinged = change(m, [on('hwp_h1', parts.stile_l), on('hwp_h2', parts.stile_l)])
    expect(partNames(hinged, blockOf(hinged))[parts.stile_l]).toBe('Hinge stile')
    expect(partNames(hinged, blockOf(hinged))[parts.stile_r]).toBe('Lock stile')
    // Hinges on the right: the other way about.
    const right = change(m, [on('hwp_h1', parts.stile_r)])
    expect([parts.stile_l, parts.stile_r].map((id) => partNames(right, blockOf(right))[id])).toEqual(['Lock stile', 'Hinge stile'])
    // Hinges on both stiles, or a knob, say nothing of which is which.
    const both = change(m, [on('hwp_h1', parts.stile_l), on('hwp_h2', parts.stile_r)])
    expect([parts.stile_l, parts.stile_r].map((id) => partNames(both, blockOf(both))[id])).toEqual(['Left stile', 'Right stile'])
    const knob = change(m, [on('hwp_k1', parts.stile_r, KNOB)])
    expect([parts.stile_l, parts.stile_r].map((id) => partNames(knob, blockOf(knob))[id])).toEqual(['Left stile', 'Right stile'])
  })

  it('middle rails on a cabinet door, numbered from the top when there are several', () => {
    const { m, ids } = door(CABINET)
    const one = split(m, blockOf(m).root.id, 'rails', 1, ids)
    expect(nameOf(one, blockOf(one).root.split!.dividers[0])).toBe('Middle rail')
    const two = split(m, blockOf(m).root.id, 'rails', 2, seqIds('two'))
    const [low, high] = blockOf(two).root.split!.dividers
    expect([nameOf(two, high), nameOf(two, low)]).toEqual(['Middle rail 1', 'Middle rail 2'])
  })

  it('a passage door gets a lock rail for a rail centred 30″ to 42″ from the bottom', () => {
    const { m, ids } = door(PASSAGE)
    const root = blockOf(m).root.id
    // One rail set at 36″: the lock rail.
    const locked = split(m, root, 'rails', 1, ids, { at: 'lock_at', value: 36 })
    const lockRail = blockOf(locked).root.split!.dividers[0]
    expect(locked.boards.find((b) => b.id === lockRail)!.transform.pos[1]).toBe(36)
    expect(nameOf(locked, lockRail)).toBe('Lock rail')
    // A rail above it, in its upper section, is an intermediate rail.
    const upper = sectionAt(locked, 1).id
    const frieze = split(locked, upper, 'rails', 1, ids)
    expect(nameOf(frieze, findSection(blockOf(frieze), upper)!.section.split!.dividers[0])).toBe('Intermediate rail')
    expect(nameOf(frieze, lockRail)).toBe('Lock rail')

    // Three even rails, centred 23 3/4″, 41 3/4″ and 59 3/4″ from the bottom: the middle one is the
    // lock rail, and the two intermediate rails are numbered from the top.
    const three = split(m, root, 'rails', 3, seqIds('three'))
    const rails = blockOf(three).root.split!.dividers
    expect(rails.map((id) => three.boards.find((b) => b.id === id)!.transform.pos[1])).toEqual([23.75, 41.75, 59.75])
    expect(rails.map((id) => nameOf(three, id))).toEqual(['Intermediate rail 2', 'Lock rail', 'Intermediate rail 1'])

    // A rail centred above 42″ on a passage door is an intermediate rail; on a door 60″ or less, a middle rail.
    const high = split(m, root, 'rails', 1, seqIds('high'), { at: 'rail_at', value: 50 })
    expect(nameOf(high, blockOf(high).root.split!.dividers[0])).toBe('Intermediate rail')
    const short = door({ ...PASSAGE, size: [32, 60, 1.75] }, 'short')
    const at36 = split(short.m, blockOf(short.m).root.id, 'rails', 1, short.ids, { at: 'rail_at', value: 36 })
    expect(nameOf(at36, blockOf(at36).root.split!.dividers[0])).toBe('Middle rail')
  })

  it('mullions: one group says no section, several share one name, two groups say their section', () => {
    const { m, ids } = door(CABINET)
    const root = blockOf(m).root.id
    const one = split(m, root, 'mullions', 1, ids)
    expect(nameOf(one, blockOf(one).root.split!.dividers[0])).toBe('Mullion')
    expect(nameOf(one, fillBoard(sectionAt(one, 0).fill))).toBe('Panel, left section')
    expect(nameOf(one, fillBoard(sectionAt(one, 1).fill))).toBe('Panel, right section')

    const two = split(m, root, 'mullions', 2, seqIds('two'))
    // All of one split alike, so the cut list can say "Mullion ×2".
    expect(blockOf(two).root.split!.dividers.map((id) => nameOf(two, id))).toEqual(['Mullion', 'Mullion'])
    expect([0, 1, 2].map((k) => nameOf(two, fillBoard(sectionAt(two, k).fill)))).toEqual([
      'Panel, left section',
      'Panel, middle section',
      'Panel, right section',
    ])

    // Two rails, then a mullion in the top and the bottom sections: two mullion groups.
    const railed = split(m, root, 'rails', 2, seqIds('r'))
    const top = sectionAt(railed, 2).id
    const bottom = sectionAt(railed, 0).id
    const both = split(split(railed, top, 'mullions', 1, seqIds('t')), bottom, 'mullions', 1, seqIds('b'))
    expect(nameOf(both, sectionAt(both, 2).split!.dividers[0])).toBe('Mullion, top section')
    expect(nameOf(both, sectionAt(both, 0).split!.dividers[0])).toBe('Mullion, bottom section')
    // The panels, each with its section, outside in.
    expect(nameOf(both, fillBoard(sectionAt(both, 2, 0).fill))).toBe('Panel, top section, left section')
    expect(nameOf(both, fillBoard(sectionAt(both, 1).fill))).toBe('Panel, middle section')
    expect(nameOf(both, fillBoard(sectionAt(both, 0, 1).fill))).toBe('Panel, bottom section, right section')
    // The rails keep theirs.
    expect(blockOf(both).root.split!.dividers.map((id) => nameOf(both, id))).toEqual(['Middle rail 2', 'Middle rail 1'])
    expect(names(both).filter((n) => n.startsWith('Panel'))).toHaveLength(5)
  })

  it('a nested middle rail says its section; a lock rail only when another shares its name', () => {
    // A rail in each column of a two-panel cabinet door, at one height.
    const { m, ids } = door(CABINET)
    const columns = split(m, blockOf(m).root.id, 'mullions', 1, ids)
    const left = sectionAt(columns, 0).id
    const right = sectionAt(columns, 1).id
    const one = split(columns, left, 'rails', 1, seqIds('c1'))
    const railOf = (x: Model, section: string, k = 0) => findSection(blockOf(x), section)!.section.split!.dividers[k]
    expect(nameOf(one, railOf(one, left))).toBe('Middle rail, left section')
    const both = split(one, right, 'rails', 1, seqIds('c2'))
    expect([nameOf(both, railOf(both, left)), nameOf(both, railOf(both, right))]).toEqual([
      'Middle rail, left section',
      'Middle rail, right section',
    ])
    // Two in one column still share a name with their section: numbered from the top.
    const two = split(columns, left, 'rails', 2, seqIds('c3'))
    expect([nameOf(two, railOf(two, left, 1)), nameOf(two, railOf(two, left, 0))]).toEqual([
      'Middle rail 1, left section',
      'Middle rail 2, left section',
    ])

    // On a passage door the rails in each column, centred 41 3/4″ up, are lock rails: alone, a lock
    // rail needs no section; two of them say theirs.
    const passage = door(PASSAGE, 'p')
    const cols = split(passage.m, blockOf(passage.m).root.id, 'mullions', 1, passage.ids)
    const [l, r] = [sectionAt(cols, 0).id, sectionAt(cols, 1).id]
    const lone = split(cols, l, 'rails', 1, seqIds('p1'))
    expect(lone.boards.find((b) => b.id === railOf(lone, l))!.transform.pos[1]).toBe(41.75)
    expect(nameOf(lone, railOf(lone, l))).toBe('Lock rail')
    const pair = split(lone, r, 'rails', 1, seqIds('p2'))
    expect([nameOf(pair, railOf(pair, l)), nameOf(pair, railOf(pair, r))]).toEqual(['Lock rail, left section', 'Lock rail, right section'])
  })

  it('glass and its stops, with their section when there is more than one', () => {
    const { m, ids } = door(CABINET)
    const two = split(m, blockOf(m).root.id, 'mullions', 1, ids)
    // Glass in the left section, held by four stops (Task 9 will write it; here by hand).
    const glazed = (m0: Model, k: number, tag: string): Model => {
      const m1: Model = JSON.parse(JSON.stringify(m0))
      const block = blockOf(m1)
      const section = block.root.split!.sections[k]
      const fill = section.fill!
      const pane = m1.boards.find((b) => b.id === fillBoard(fill))!
      pane.kind = 'glass'
      pane.panel_fit = null
      const stops = [1, 2, 3, 4].map((n) => `brd_${tag}_stop_${n}`)
      for (const id of stops) m1.boards.push({ ...pane, id, kind: 'board', name: 'Strip', place: null })
      section.fill = { kind: 'glass', board: fillBoard(fill), opening: fill.opening, held: 'rout_after', stops }
      return m1
    }
    const left = glazed(two, 0, 'l')
    const leftNames = partNames(left, blockOf(left))
    expect(leftNames[fillBoard(sectionAt(left, 0).fill)]).toBe('Glass')
    expect([1, 2, 3, 4].map((n) => leftNames[`brd_l_stop_${n}`])).toEqual(Array(4).fill('Glass stop'))
    // One panel is left: no section for it.
    expect(leftNames[fillBoard(sectionAt(left, 1).fill)]).toBe('Panel')

    const both = glazed(left, 1, 'r')
    const bothNames = partNames(both, blockOf(both))
    expect(bothNames[fillBoard(sectionAt(both, 0).fill)]).toBe('Glass, left section')
    expect(bothNames[fillBoard(sectionAt(both, 1).fill)]).toBe('Glass, right section')
    expect(bothNames.brd_l_stop_1).toBe('Glass stop, left section')
    expect(bothNames.brd_r_stop_4).toBe('Glass stop, right section')
  })

  it('a renamed part keeps its name', () => {
    const { m, ids } = door(CABINET)
    const block = blockOf(m)
    const { stile_l, stile_r } = block.parts
    // Brian names the left stile; the block remembers.
    const renamed = change(m, [
      { op: 'update_board', id: stile_l, patch: { name: 'Pull stile' } },
      { op: 'set_block', block: { ...block, renamed: [stile_l] } },
    ])
    expect(partNames(renamed, blockOf(renamed))[stile_l]).toBe('Pull stile')
    // Hinges on it: it keeps its name, and the other stile becomes the lock stile.
    const hinge = [on('hwp_h1', stile_l)]
    expect(nameOps(renamed, hinge)).toEqual([{ op: 'update_board', id: stile_r, patch: { name: 'Lock stile' } }])

    // A renamed rail keeps its name, and the rest are numbered without it.
    const railed = split(renamed, blockOf(renamed).root.id, 'rails', 2, ids)
    const [low, high] = blockOf(railed).root.split!.dividers
    const b = blockOf(railed)
    const own = change(railed, [
      { op: 'update_board', id: high, patch: { name: 'Frieze rail' } },
      { op: 'set_block', block: { ...b, renamed: [...b.renamed, high] } },
    ])
    expect(partNames(own, blockOf(own))[high]).toBe('Frieze rail')
    expect(partNames(own, blockOf(own))[low]).toBe('Middle rail')
  })

  it('section words, outside in', () => {
    const { m, ids } = door(CABINET)
    const root = blockOf(m).root.id
    expect(sectionWords(blockOf(m), root)).toBe('')
    const words = (x: Model) => blockOf(x).root.split!.sections.map((s) => sectionWords(blockOf(x), s.id))
    expect(words(split(m, root, 'rails', 1, seqIds('w1')))).toEqual(['lower section', 'upper section'])
    expect(words(split(m, root, 'rails', 2, seqIds('w2')))).toEqual(['bottom section', 'middle section', 'top section'])
    expect(words(split(m, root, 'rails', 3, seqIds('w3')))).toEqual([
      'row 4 from the top',
      'row 3 from the top',
      'row 2 from the top',
      'row 1 from the top',
    ])
    expect(words(split(m, root, 'mullions', 1, seqIds('w4')))).toEqual(['left section', 'right section'])
    expect(words(split(m, root, 'mullions', 2, seqIds('w5')))).toEqual(['left section', 'middle section', 'right section'])
    expect(words(split(m, root, 'mullions', 3, seqIds('w6')))).toEqual([
      'column 1 from the left',
      'column 2 from the left',
      'column 3 from the left',
      'column 4 from the left',
    ])
    // Nested: a mullion in the top of three rows.
    const rows = split(m, root, 'rails', 2, ids)
    const top = sectionAt(rows, 2).id
    const nested = split(rows, top, 'mullions', 1, ids)
    expect(sectionWords(blockOf(nested), sectionAt(nested, 2, 0).id)).toBe('top section, left section')
    expect(sectionWords(blockOf(nested), sectionAt(nested, 2, 1).id)).toBe('top section, right section')
    expect(() => sectionWords(blockOf(nested), 'sec_none')).toThrow(/sec_none/)
  })
})

describe('nameOps', () => {
  it('nameOps emits only the changed names', () => {
    const { m, ids } = door(CABINET)
    const ops = handSplit(m, blockOf(m).root.id, 'rails', 1, ids)
    // The split's rail is already "Middle rail"; its two panels, copies of "Panel", take their sections.
    const renames = nameOps(m, ops)
    const after = change(m, ops)
    const [lower, upper] = blockOf(after).root.split!.sections
    expect(renames).toEqual([
      { op: 'update_board', id: fillBoard(lower.fill), patch: { name: 'Panel, lower section' } },
      { op: 'update_board', id: fillBoard(upper.fill), patch: { name: 'Panel, upper section' } },
    ])
    // With them, the batch is one undo step back to the door it came from.
    const named = roundTrip(m, [...ops, ...renames])
    expect(nameOps(named, [])).toEqual([])
    // A hinge renames the two stiles and nothing else.
    const { parts } = blockOf(named)
    expect(nameOps(named, [on('hwp_h1', parts.stile_l)])).toEqual([
      { op: 'update_board', id: parts.stile_l, patch: { name: 'Hinge stile' } },
      { op: 'update_board', id: parts.stile_r, patch: { name: 'Lock stile' } },
    ])
  })

  it('a batch that would be refused, or a locked part, gives no renames', () => {
    const { m } = door(CABINET)
    const { parts } = blockOf(m)
    expect(nameOps(m, [on('hwp_h1', 'brd_none')])).toEqual([])
    // A locked part refuses an edit, so renaming it would refuse the whole batch: it is left alone.
    const locked = change(m, [{ op: 'update_board', id: parts.stile_r, patch: { locked: true } }])
    expect(nameOps(locked, [on('hwp_h1', parts.stile_l)])).toEqual([
      { op: 'update_board', id: parts.stile_l, patch: { name: 'Hinge stile' } },
    ])
  })
})

describe('labelOps', () => {
  it('a count change that renames a section relabels the numbers of the split in it', () => {
    const { m, ids } = door(PASSAGE, 'lb')
    const blk = blockOf(m).id
    const root = blockOf(m).root.id
    let d = change(m, splitSection(m, blk, root, 'rails', 2, SHOP_DEFAULTS, ids))
    d = change(d, splitSection(d, blk, sectionAt(d, 2).id, 'mullions', 1, SHOP_DEFAULTS, ids))
    const num = (x: Model, name: string) => x.piece!.numbers.find((n) => n.name === name)!
    expect([num(d, 'div_w_1').label, num(d, 'div_tenon_1').label]).toEqual(['Mullion width, top section', 'Divider tenon length, top section'])

    // One rail fewer: the top section is now the upper one, and the numbers of its split say so.
    const ops = setSplitCount(d, blk, root, 1, SHOP_DEFAULTS, ids)
    const pending = ops.slice(0, ops.findIndex((o) => o.op === 'set_block') + 1)
    const labels = labelOps(d, pending)
    expect(labels).toEqual([
      { op: 'set_number', name: 'div_w_1', block: blk, label: 'Mullion width, upper section', value: 4.5, follows: true },
      {
        op: 'set_number',
        name: 'div_tenon_1',
        block: blk,
        label: 'Divider tenon length, upper section',
        value: num(d, 'div_tenon_1').value,
        follows: true,
      },
    ])
    // The edit sends them last, after the names; one undo step takes them back.
    expect(ops.slice(-labels.length)).toEqual(labels)
    const after = roundTrip(d, ops)
    expect(num(after, 'div_w_1')).toEqual({ ...num(d, 'div_w_1'), label: 'Mullion width, upper section' })
    expect(num(after, 'div_tenon_1')).toEqual({ ...num(d, 'div_tenon_1'), label: 'Divider tenon length, upper section' })
    // Nothing moved, or a batch that would be refused: nothing to relabel.
    expect(labelOps(after, [])).toEqual([])
    expect(labelOps(after, [on('hwp_h1', 'brd_none')])).toEqual([])
  })
})
