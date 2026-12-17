import { describe, it, expect } from 'vitest'
import {
  AnchorSchema,
  BlockSchema,
  BoardSchema,
  CURRENT_DOC_VERSION,
  ModelSchema,
  OpSchema,
  applyOps,
  blockRefusals,
  evaluateRules,
  invertOps,
  makeBlockId,
  makeEmptyModel,
  makeSectionId,
  validateOps,
} from '../../../index.js'
import type { Block, FrameBlock, Model, Op, Section, Split } from '../../../index.js'
import { B, P, board, frame } from '../../__tests__/fixtures.js'

// The block record (the furniture foundation, Task 3): what a door IS, stored beside its
// ordinary boards. The block names real boards, openings and numbers; these tests build one over
// a small frame and check the record, its two ops, undo, the end-state refusals and the anchor.

const panelFill = (board: string, opening: string) => ({ kind: 'panel' as const, board, opening })
const leaf = (id: string, fill: Section['fill']): Section => ({ id, split: null, fill })

// A frame door of two stacked panels: stiles, top and bottom rail, one middle rail between the
// panels. Every board is a plain one the model holds (the panels and the bottom rail are free:
// this task adds the record, not the edits that build it). The middle rail is fixed to its
// section, as the layout edits place a divider (Task 6 refuses one that isn't).
function frameBlock(): FrameBlock {
  return {
    id: 'blk_door',
    type: 'frame',
    use: 'door',
    name: 'Door',
    box: { kind: 'piece' },
    parent: null,
    shares: null,
    parts: { stile_l: 'brd_stile_l', stile_r: 'brd_stile_r', rail_top: 'brd_rail_top', rail_bottom: 'brd_rail_bot' },
    root: {
      id: 'sec_root',
      fill: null,
      split: {
        dir: 'rails',
        dividers: ['brd_div'],
        spacing: { kind: 'even' },
        width: 'mid_rail_w',
        tenon: 'tenon_t',
        sections: [leaf('sec_low', panelFill('brd_panel_a', 'opn_a')), leaf('sec_up', panelFill('brd_panel_b', 'opn_b'))],
      },
    },
    renamed: [],
  }
}

// A rail divider fixed to the section bounded by these four parts, as the layout edits place one:
// spanning from `left` to `right`, part `index` of `count` between `bottom` and `top`.
type Bounds = { left: string; right: string; bottom: string; top: string }
const ROOT: Bounds = { left: 'brd_stile_l', right: 'brd_stile_r', bottom: 'brd_rail_bot', top: 'brd_rail_top' }
const railIn = (s: Bounds, index = 0, count = 1) => ({
  kind: 'axes' as const,
  x: { rule: 'span', from: B(s.left, 'max'), to: B(s.right, 'min') },
  y: { rule: 'divide', index, count, from: B(s.bottom, 'max'), to: B(s.top, 'min'), spacing: { kind: 'even' } },
  z: { rule: 'at', mine: 'min', to: P('min') },
})
// A divider set at a position from the block's edge, as a split with a set position places it (Task 8).
const setAt = (m: Model, id: string, centre: number) => {
  const b = m.boards.find((x) => x.id === id)!
  if (b.place?.kind !== 'axes') throw new Error(`${id} is not placed on its axes`)
  b.place.y = { rule: 'at', mine: 'mid', to: { of: 'blk_door', at: 'min' }, offset: centre }
}

const rect = (id: string, name: string) => ({
  id,
  name,
  kind: 'rect' as const,
  plane: 'xy' as const,
  lo: [P('min'), P('min')] as [ReturnType<typeof P>, ReturnType<typeof P>],
  hi: [P('max'), P('max')] as [ReturnType<typeof P>, ReturnType<typeof P>],
  rabbet: null,
})

function layoutDoor(withBlock = true): Model {
  const m = frame(5, [
    { name: 'mid_rail_w', label: 'Middle rail width', value: 5 },
    { name: 'tenon_t', label: 'Tenon thickness', value: 0.5 },
  ])
  m.boards.push(
    board({ id: 'brd_rail_bot', name: 'Bottom rail', dims: { l: 10, w: 10, t: 1.75 } }),
    board({ id: 'brd_div', name: 'Middle rail', dims: { l: 10, w: 5, t: 1.75 }, place: railIn(ROOT) }),
    board({ id: 'brd_panel_a', name: 'Lower panel', kind: 'panel', dims: { l: 10, w: 10, t: 0.5 } }),
    board({ id: 'brd_panel_b', name: 'Upper panel', kind: 'panel', dims: { l: 10, w: 10, t: 0.5 } }),
  )
  m.openings.push(rect('opn_a', 'Lower opening'), rect('opn_b', 'Upper opening'))
  m.blocks = withBlock ? [frameBlock()] : []
  // As the server stores it: evaluated, and with nothing for the rules to refuse.
  const stored = evaluateRules(m)
  expect(stored.errors).toEqual([])
  return stored.model
}

// What a stored model comes to, less what every applied batch changes (the revision and the time),
// and less where a board an undo adds back is in the list (add_board puts it last).
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
const settled = (m: Model): Model => ({
  ...m,
  rev: 0,
  boards: byId(m.boards),
  joints: byId(m.joints),
  meta: { ...m.meta, updated_at: '' },
})

// Ops reach applyOps parsed, as validateOps hands them over.
const parse = (ops: unknown[]): Op[] => ops.map((o) => OpSchema.parse(o))

// Applies `ops`, then the inverse invertOps gives, and checks the model is exactly what it was.
function undoes(before: Model, ops: unknown[]): { after: Model; inverse: Op[] } {
  const forward = parse(ops)
  const v = validateOps(forward, before)
  expect(v.errors).toEqual([])
  const after = applyOps(before, v.ops).model
  const inverse = invertOps(v.ops, before)
  expect(inverse.length).toBeGreaterThan(0)
  const back = validateOps(inverse, after)
  expect(back.errors).toEqual([])
  expect(settled(applyOps(after, back.ops).model)).toEqual(settled(before))
  return { after, inverse }
}

describe('the block record', () => {
  it('a frame block parses, round-trips, and an old doc without blocks loads with blocks []', () => {
    const block = BlockSchema.parse(frameBlock())
    expect(block).toEqual(frameBlock())
    // `renamed` is optional on the way in.
    const { renamed: _renamed, ...bare } = frameBlock()
    expect(BlockSchema.parse(bare)).toEqual(frameBlock())

    const slab = BlockSchema.parse({
      id: 'blk_slab',
      type: 'slab',
      name: 'Slab door',
      box: { kind: 'piece' },
      parts: { slab: 'brd_slab' },
    })
    expect(slab).toEqual({
      id: 'blk_slab',
      type: 'slab',
      name: 'Slab door',
      box: { kind: 'piece' },
      parent: null,
      shares: null,
      parts: { slab: 'brd_slab' },
      renamed: [],
    })

    // The model keeps it through JSON, as the server stores it.
    const m = layoutDoor()
    const stored = ModelSchema.parse(JSON.parse(JSON.stringify(m)))
    expect(stored.blocks).toEqual([frameBlock()])
    expect(stored).toEqual(m)

    // A document from before blocks: the key is absent, and its version stays what it was.
    for (const version of [1, 2]) {
      const old: Record<string, unknown> = { ...JSON.parse(JSON.stringify(makeEmptyModel('mdl_old', 'Old'))), doc_version: version }
      delete old.blocks
      const loaded = ModelSchema.parse(old)
      expect(loaded.blocks).toEqual([])
      expect(loaded.doc_version).toBe(version)
    }
  })

  it('a new model is the current document version, with no blocks', () => {
    expect(CURRENT_DOC_VERSION).toBe(3)
    const m = makeEmptyModel('mdl_new', 'New')
    expect(m.doc_version).toBe(CURRENT_DOC_VERSION)
    expect(m.blocks).toEqual([])
  })

  it('block and section ids have their own prefixes', () => {
    expect(makeBlockId()).toMatch(/^blk_[A-Za-z0-9_-]{10}$/)
    expect(makeSectionId()).toMatch(/^sec_[A-Za-z0-9_-]{10}$/)
    for (let i = 0; i < 200; i++) {
      expect(makeBlockId()).not.toContain('__')
      expect(makeSectionId()).not.toContain('__')
    }
    expect(BlockSchema.safeParse({ ...frameBlock(), id: 'brd_door' }).success).toBe(false)
    const root = frameBlock().root
    expect(BlockSchema.safeParse({ ...frameBlock(), root: { ...root, id: 'blk_root' } }).success).toBe(false)
  })

  it('refuses a block that is not well formed', () => {
    const split = frameBlock().root.split!
    const withSplit = (over: Record<string, unknown>) => ({ ...frameBlock(), root: { ...frameBlock().root, split: { ...split, ...over } } })
    expect(BlockSchema.safeParse(withSplit({ dividers: [] })).success).toBe(false) // at least one divider
    expect(BlockSchema.safeParse(withSplit({ dir: 'diagonal' })).success).toBe(false)
    expect(BlockSchema.safeParse({ ...frameBlock(), box: { kind: 'region' } }).success).toBe(false) // piece only, for now
    expect(BlockSchema.safeParse({ ...frameBlock(), type: 'cabinet' }).success).toBe(false)
    expect(BlockSchema.safeParse({ ...frameBlock(), stray: 1 }).success).toBe(false) // strict, like the rest of core
  })

  it('a split holds the same spacing a divide rule does, or a set position', () => {
    const split = frameBlock().root.split!
    const spaced = (spacing: unknown) => BlockSchema.safeParse({ ...frameBlock(), root: { ...frameBlock().root, split: { ...split, spacing } } })
    expect(spaced({ kind: 'graduated', step: 0.5, from: 'min' }).success).toBe(true)
    expect(spaced({ kind: 'openings', sizes: [8], from: 'max' }).success).toBe(true)
    expect(spaced({ kind: 'set', at: 'mid_rail_at' }).success).toBe(true)
    expect(spaced({ kind: 'set', at: 'Mid Rail' }).success).toBe(false) // a number name
    expect(spaced({ kind: 'set' }).success).toBe(false)
    expect(spaced({ kind: 'graduated', from: 'min' }).success).toBe(false) // a step or a ratio, one of the two
  })

  it('a glass fill holds its stops all four or none', () => {
    const glass = (stops: string[]) => ({
      kind: 'glass',
      board: 'brd_glass',
      opening: 'opn_a',
      held: 'rabbet_first',
      stops,
    })
    const wrap = (fill: unknown) => ({ ...frameBlock(), root: { id: 'sec_root', split: null, fill } })
    expect(BlockSchema.safeParse(wrap(glass([]))).success).toBe(true)
    expect(BlockSchema.safeParse(wrap(glass(['brd_s1', 'brd_s2', 'brd_s3', 'brd_s4']))).success).toBe(true)
    expect(BlockSchema.safeParse(wrap(glass(['brd_s1', 'brd_s2']))).success).toBe(false)
    expect(BlockSchema.safeParse(wrap({ ...glass([]), held: 'taped' })).success).toBe(false)
    for (const held of ['rout_after', 'rabbet_first', 'in_groove']) {
      expect(BlockSchema.safeParse(wrap({ ...glass([]), held })).success).toBe(true)
    }
  })

  it('glass is a board kind', () => {
    const glass = BoardSchema.parse({
      id: 'brd_glass',
      name: 'Glass',
      kind: 'glass',
      dims: { l: 20, w: 10, t: 0.125 },
      species: 'spc_red_oak',
      transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    })
    expect(glass.kind).toBe('glass')
    expect(BoardSchema.safeParse({ ...glass, kind: 'mirror' }).success).toBe(false)
    for (const kind of ['board', 'sheet', 'panel']) expect(BoardSchema.safeParse({ ...glass, kind }).success).toBe(true)
  })
})

describe('the block ops', () => {
  it('set_block adds, then replaces by id in place', () => {
    const plain = layoutDoor(false)
    const added = applyOps(plain, parse([{ op: 'set_block', block: frameBlock() }])).model
    expect(added.blocks).toEqual([frameBlock()])

    const other: Block = { ...frameBlock(), id: 'blk_other', name: 'Other' }
    const two = applyOps(added, parse([{ op: 'set_block', block: other }])).model
    expect(two.blocks.map((b) => b.id)).toEqual(['blk_door', 'blk_other'])

    const renamed = { ...frameBlock(), name: 'Pantry door' }
    const replaced = applyOps(two, parse([{ op: 'set_block', block: renamed }])).model
    expect(replaced.blocks.map((b) => [b.id, b.name])).toEqual([['blk_door', 'Pantry door'], ['blk_other', 'Other']])
  })

  it('remove_block takes it away, and the input model is untouched', () => {
    const m = layoutDoor()
    const r = applyOps(m, parse([{ op: 'remove_block', id: 'blk_door' }])).model
    expect(r.blocks).toEqual([])
    expect(m.blocks).toHaveLength(1)
  })

  it('a block survives the evaluation of its model', () => {
    const m = layoutDoor()
    const result = evaluateRules(m)
    expect(result.errors).toEqual([])
    expect(result.model.blocks).toEqual([frameBlock()])
  })

  it('set_block then remove_block, both invert', () => {
    // A new block: its inverse is remove_block.
    const plain = layoutDoor(false)
    const added = undoes(plain, [{ op: 'set_block', block: frameBlock() }])
    expect(added.inverse).toEqual([{ op: 'remove_block', id: 'blk_door' }])

    // A block that was there: its inverse is set_block of the old record.
    const had = layoutDoor()
    const renamed = { ...frameBlock(), name: 'Pantry door', renamed: ['brd_panel_a'] }
    const replaced = undoes(had, [{ op: 'set_block', block: renamed }])
    expect(replaced.after.blocks[0].name).toBe('Pantry door')
    expect(replaced.inverse).toEqual([{ op: 'set_block', block: frameBlock() }])

    // remove_block: the inverse puts the old record back.
    const removed = undoes(had, [{ op: 'remove_block', id: 'blk_door' }])
    expect(removed.after.blocks).toEqual([])
    expect(removed.inverse).toEqual([{ op: 'set_block', block: frameBlock() }])

    // A batch of both, and a block added then replaced in one batch, go back in reverse.
    undoes(plain, [
      { op: 'set_block', block: frameBlock() },
      { op: 'set_block', block: renamed },
      { op: 'remove_block', id: 'blk_door' },
      { op: 'set_block', block: frameBlock() },
    ])
  })

  it('undoing a batch that took a divider away and rewrote the block puts both back, in any order', () => {
    const before = layoutDoor()
    const rewritten: FrameBlock = { ...frameBlock(), root: leaf('sec_root', panelFill('brd_panel_a', 'opn_a')) }
    const { after, inverse } = undoes(before, [
      { op: 'remove_board', id: 'brd_div' },
      { op: 'set_block', block: rewritten },
    ])
    expect(after.boards.some((b) => b.id === 'brd_div')).toBe(false)
    // The inverse writes the old block first and adds the divider after it: only the end of the batch has to agree.
    expect(inverse.map((o) => o.op)).toEqual(['set_block', 'add_board'])
  })

  it('an inverse record is a copy: later edits to the model do not reach it', () => {
    const had = layoutDoor()
    const inverse = invertOps(parse([{ op: 'remove_block', id: 'blk_door' }]), had)
    had.blocks[0].name = 'Changed after'
    expect(inverse).toEqual([{ op: 'set_block', block: { ...frameBlock() } }])
  })

  it('remove_block of a block that is not there is refused, naming the blocks that are', () => {
    const v = validateOps([{ op: 'remove_block', id: 'blk_none' }], layoutDoor())
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain("block 'blk_none' does not exist")
    expect(v.errors[0]).toContain('blk_door')
    expect(validateOps([{ op: 'remove_block', id: 'blk_none' }], layoutDoor(false)).errors[0]).toContain('no blocks exist')
  })
})

describe('end-state refusals', () => {
  const refusals = (mutate: (m: Model) => void): string[] => {
    const before = layoutDoor()
    const after = layoutDoor()
    mutate(after)
    return blockRefusals(before, after)
  }
  const root = (m: Model) => (m.blocks[0] as FrameBlock).root
  const split = (m: Model) => root(m).split!

  it('a good block has none', () => {
    expect(blockRefusals(layoutDoor(), layoutDoor())).toEqual([])
    expect(blockRefusals(layoutDoor(false), layoutDoor(false))).toEqual([])
  })

  it('removing a board the block names is refused in shop words', () => {
    const v = validateOps([{ op: 'remove_board', id: 'brd_div' }], layoutDoor())
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual(["Middle rail is part of the door's layout: pick it on the door and use Remove there."])
    // The same for every kind of part the block names.
    for (const [id, name] of [
      ['brd_stile_r', 'Right stile'],
      ['brd_rail_bot', 'Bottom rail'],
      ['brd_panel_a', 'Lower panel'],
    ]) {
      const refused = refusals((m) => {
        m.boards = m.boards.filter((b) => b.id !== id)
      })
      expect(refused).toEqual([`${name} is part of the door's layout: pick it on the door and use Remove there.`])
    }
  })

  it('removing the board and rewriting the block in one batch passes', () => {
    const rewritten: FrameBlock = { ...frameBlock(), root: leaf('sec_root', panelFill('brd_panel_a', 'opn_a')) }
    const v = validateOps(
      [
        { op: 'remove_board', id: 'brd_div' },
        { op: 'set_block', block: rewritten },
      ],
      layoutDoor(),
    )
    expect(v.errors).toEqual([])
    expect(v.ok).toBe(true)
    // Only the end of the batch has to agree, so the other order is the same batch.
    const reversed = validateOps(
      [
        { op: 'set_block', block: rewritten },
        { op: 'remove_board', id: 'brd_div' },
      ],
      layoutDoor(),
    )
    expect(reversed.ok).toBe(true)
  })

  it('removing the block and then its board in one batch passes', () => {
    const v = validateOps(
      [
        { op: 'remove_block', id: 'blk_door' },
        { op: 'remove_board', id: 'brd_div' },
      ],
      layoutDoor(),
    )
    expect(v.errors).toEqual([])
  })

  it('a block naming something the piece lacks is refused with its id', () => {
    const lacks = (id: string) => `The door's layout names ${id}, which isn't in the piece.`
    expect(refusals((m) => { split(m).dividers = ['brd_gone'] })).toEqual([lacks('brd_gone')])
    expect(refusals((m) => { (m.blocks[0] as FrameBlock).parts.rail_top = 'brd_gone' })).toEqual([lacks('brd_gone')])
    expect(refusals((m) => { split(m).sections[0].fill = panelFill('brd_panel_a', 'opn_gone') })).toEqual([lacks('opn_gone')])
    expect(refusals((m) => { split(m).width = 'no_such_width' })).toEqual([lacks('no_such_width')])
    expect(refusals((m) => { split(m).tenon = 'no_such_tenon' })).toEqual([lacks('no_such_tenon')])
    expect(refusals((m) => { (m.blocks[0] as FrameBlock).renamed = ['brd_gone'] })).toEqual([lacks('brd_gone')])
    // A null tenon names nothing.
    expect(refusals((m) => { split(m).tenon = null })).toEqual([])
    // A set position names a number too.
    expect(
      refusals((m) => {
        split(m).spacing = { kind: 'set', at: 'no_such_at' }
        setAt(m, 'brd_div', 20)
      }),
    ).toEqual([lacks('no_such_at')])
  })

  it('a block can not name a copy the rules made', () => {
    const withCopy = (m: Model) => {
      m.boards.push(
        board({ id: 'brd_div__1', name: 'Middle rail', generated: { from: 'brd_div', index: 1 } }),
        board({ id: 'brd_panel_a__2', name: 'Lower panel', kind: 'panel', generated: { from: 'brd_panel_a', index: 2 } }),
      )
    }
    const copyOf = (name: string, index: number, source: string) =>
      `${name} is copy ${index} of ${source}, made by the rules, and the door's layout can't name a copy (the rules make it again on every change). Name ${source} instead.`
    // A divider, a fill and a renamed part: the copy exists in the model the batch leaves (it is not
    // evaluated yet), and the next evaluation can strip it, so the layout may not name it.
    expect(refusals((m) => { withCopy(m); split(m).dividers = ['brd_div__1'] })).toEqual([copyOf('Middle rail', 1, 'Middle rail')])
    expect(refusals((m) => { withCopy(m); split(m).sections[0].fill = panelFill('brd_panel_a__2', 'opn_a') })).toEqual([
      copyOf('Lower panel', 2, 'Lower panel'),
    ])
    expect(refusals((m) => { withCopy(m); (m.blocks[0] as FrameBlock).renamed = ['brd_div__1'] })).toEqual([copyOf('Middle rail', 1, 'Middle rail')])
    // The same through validateOps, as a client sends it: the copy id comes from the stored model.
    const stored = layoutDoor()
    withCopy(stored)
    const v = validateOps([{ op: 'set_block', block: { ...frameBlock(), parts: { ...frameBlock().parts, rail_bottom: 'brd_div__1' } } }], stored)
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual([copyOf('Middle rail', 1, 'Middle rail')])
    // The copy is told by the `generated` field, never by '__' in an id: a board with '__' that is
    // an ordinary one (a converted door's former copy) is a fine part.
    expect(
      refusals((m) => {
        m.boards.push(board({ id: 'brd_div__3', name: 'Former copy', generated: null, place: railIn(ROOT) }))
        split(m).dividers = ['brd_div__3']
      }),
    ).toEqual([])
  })

  it('a slab block names its slab', () => {
    const slab = (id: string): Block => ({
      id: 'blk_slab',
      type: 'slab',
      name: 'Slab door',
      box: { kind: 'piece' },
      parent: null,
      shares: null,
      parts: { slab: id },
      renamed: [],
    })
    const m = layoutDoor(false)
    m.blocks = [slab('brd_panel_a')]
    expect(blockRefusals(layoutDoor(false), m)).toEqual([])
    m.blocks = [slab('brd_gone')]
    expect(blockRefusals(layoutDoor(false), m)).toEqual(["The door's layout names brd_gone, which isn't in the piece."])
  })

  it('two sections both filled and split are refused', () => {
    const msgs = refusals((m) => {
      // The first section keeps its panel and is split as well, into sections of its own.
      for (const id of ['brd_div2', 'brd_panel_c', 'brd_panel_d']) {
        m.boards.push(board({ id, name: id, kind: id.startsWith('brd_panel') ? 'panel' : 'board' }))
      }
      split(m).sections[0].split = {
        ...split(m),
        dividers: ['brd_div2'],
        sections: [leaf('sec_c', panelFill('brd_panel_c', 'opn_a')), leaf('sec_d', panelFill('brd_panel_d', 'opn_b'))],
      }
    })
    expect(msgs).toEqual(["The door's layout has a section (sec_low) that is both split and filled: a section is one or the other."])
  })

  it('a section that is neither split nor filled is refused', () => {
    const msgs = refusals((m) => {
      split(m).sections[1] = { id: 'sec_up', split: null, fill: null }
    })
    expect(msgs).toEqual(["The door's layout has a section (sec_up) that is neither split nor filled: a section is one or the other."])
  })

  it('a split needs one more section than it has dividers', () => {
    const msgs = refusals((m) => {
      m.boards.push(board({ id: 'brd_panel_c', name: 'Extra panel', kind: 'panel' }))
      split(m).sections.push(leaf('sec_extra', panelFill('brd_panel_c', 'opn_a')))
    })
    expect(msgs).toEqual(["The door's layout has a split of 1 divider with 3 sections: a split has one more section than it has dividers."])
    expect(refusals((m) => { split(m).sections = [split(m).sections[0]] })).toEqual([
      "The door's layout has a split of 1 divider with 1 section: a split has one more section than it has dividers.",
    ])
  })

  it('set spacing with two dividers is refused', () => {
    const withNumber = (m: Model) => {
      m.piece!.numbers.push({ name: 'rail_at', label: 'Rail at', value: 20, rule: null, follows: true, block: null, source: null })
    }
    const twoDividers = (m: Model, spacing: Split['spacing']) => {
      withNumber(m)
      m.boards.push(board({ id: 'brd_div2', name: 'Second rail', dims: { l: 10, w: 5, t: 1.75 }, place: railIn(ROOT, 1, 2) }))
      m.boards.push(board({ id: 'brd_panel_c', name: 'Middle panel', kind: 'panel' }))
      const s = split(m)
      s.dividers = ['brd_div', 'brd_div2']
      s.sections.push(leaf('sec_mid', panelFill('brd_panel_c', 'opn_a')))
      s.spacing = spacing
      // Each fixed as its spacing places it.
      if (spacing.kind === 'set') for (const id of s.dividers) setAt(m, id, 20)
    }
    // Two dividers, spaced evenly: fine.
    expect(refusals((m) => twoDividers(m, { kind: 'even' }))).toEqual([])
    // Two dividers, one set position: refused.
    expect(refusals((m) => twoDividers(m, { kind: 'set', at: 'rail_at' }))).toEqual([
      "The door's layout puts a set position on 2 dividers: a set position is for a split of one divider.",
    ])
    // One divider with a set position is fine.
    expect(
      refusals((m) => {
        withNumber(m)
        split(m).spacing = { kind: 'set', at: 'rail_at' }
        setAt(m, 'brd_div', 20)
      }),
    ).toEqual([])
  })

  it('a panel fill on a non-panel board is refused', () => {
    const msgs = refusals((m) => {
      m.boards.push(board({ id: 'brd_plank', name: 'Plank' }))
      split(m).sections[0].fill = panelFill('brd_plank', 'opn_a')
    })
    expect(msgs).toEqual(["Plank fills a section as a panel, but it isn't a panel board. Use a panel board there."])
  })

  it('a glass fill needs a glass board, and a panel fill refuses glass', () => {
    const withGlass = (m: Model) => {
      m.boards.push(board({ id: 'brd_glass', name: 'Glass', kind: 'glass', dims: { l: 10, w: 10, t: 0.125 } }))
    }
    const glassFill = (id: string): Section['fill'] => ({ kind: 'glass', board: id, opening: 'opn_a', held: 'in_groove', stops: [] })
    // A panel board under a glass fill.
    const asPanel = refusals((m) => {
      split(m).sections[0].fill = glassFill('brd_panel_a')
    })
    expect(asPanel).toHaveLength(1)
    expect(asPanel[0]).toContain('Lower panel')
    expect(asPanel[0]).toContain('glass')
    // A glass board under a glass fill is fine; under a panel fill it is not.
    expect(refusals((m) => { withGlass(m); split(m).sections[0].fill = glassFill('brd_glass') })).toEqual([])
    const asGlass = refusals((m) => {
      withGlass(m)
      split(m).sections[0].fill = panelFill('brd_glass', 'opn_a')
    })
    expect(asGlass).toHaveLength(1)
    expect(asGlass[0]).toContain('Glass')
  })

  it('a glass fill names its stops', () => {
    const glassFill = (stops: string[]): Section['fill'] => ({ kind: 'glass', board: 'brd_glass', opening: 'opn_a', held: 'rabbet_first', stops })
    const m = (stops: string[]) => {
      const after = layoutDoor()
      after.boards.push(board({ id: 'brd_glass', name: 'Glass', kind: 'glass', dims: { l: 10, w: 10, t: 0.125 } }))
      split(after).sections[0].fill = glassFill(stops)
      return after
    }
    expect(blockRefusals(layoutDoor(), m([]))).toEqual([])
    // Stops that are the frame's own boards are used twice; stops that don't exist are not there.
    expect(blockRefusals(layoutDoor(), m(['brd_stile_l', 'brd_stile_r', 'brd_rail_top', 'brd_rail_bot']))).toEqual([
      "The door's layout uses Left stile in two places.",
      "The door's layout uses Right stile in two places.",
      "The door's layout uses Top rail in two places.",
      "The door's layout uses Bottom rail in two places.",
    ])
    expect(blockRefusals(layoutDoor(), m(['brd_s1', 'brd_s2', 'brd_s3', 'brd_s4']))).toEqual([
      "The door's layout names brd_s1, which isn't in the piece.",
      "The door's layout names brd_s2, which isn't in the piece.",
      "The door's layout names brd_s3, which isn't in the piece.",
      "The door's layout names brd_s4, which isn't in the piece.",
    ])
  })

  it('a board used twice across the blocks is refused, once', () => {
    // Twice in one block.
    expect(refusals((m) => { (m.blocks[0] as FrameBlock).parts.rail_top = 'brd_stile_l' })).toEqual([
      "The door's layout uses Left stile in two places.",
    ])
    expect(refusals((m) => { split(m).dividers = ['brd_rail_bot'] })).toEqual([
      "The door's layout uses Bottom rail in two places.",
    ])
    // In two blocks.
    const msgs = refusals((m) => {
      m.blocks.push({ ...frameBlock(), id: 'blk_second', name: 'Second' })
    })
    // Each of the seven boards the second names again is told once.
    expect(msgs).toHaveLength(7)
    expect(msgs).toContain("The door's layout uses Middle rail in two places.")
  })

  describe('sections below the first split', () => {
    // The lower section split again, into two sections of its own: root > sec_low > sec_c, sec_d.
    const nest = (m: Model) => {
      for (const [id, name, kind] of [['brd_panel_c', 'Panel C', 'panel'], ['brd_panel_d', 'Panel D', 'panel']] as const) {
        m.boards.push(board({ id, name, kind }))
      }
      // Fixed to the lower section: between the bottom rail and the first middle rail.
      m.boards.push(board({ id: 'brd_div2', name: 'Second rail', place: railIn({ ...ROOT, top: 'brd_div' }) }))
      split(m).sections[0] = {
        id: 'sec_low',
        fill: null,
        split: {
          ...split(m),
          dividers: ['brd_div2'],
          sections: [leaf('sec_c', panelFill('brd_panel_c', 'opn_a')), leaf('sec_d', panelFill('brd_panel_d', 'opn_b'))],
        },
      }
    }
    const deep = (m: Model): Section => split(m).sections[0].split!.sections[1] // sec_d
    const lacks = (id: string) => `The door's layout names ${id}, which isn't in the piece.`

    it('a nested layout that holds together has no refusals', () => {
      expect(refusals(nest)).toEqual([])
    })

    it('a nested section is checked like any other', () => {
      expect(refusals((m) => { nest(m); deep(m).fill = panelFill('brd_gone', 'opn_b') })).toEqual([lacks('brd_gone')])
      expect(refusals((m) => { nest(m); deep(m).fill = panelFill('brd_panel_d', 'opn_gone') })).toEqual([lacks('opn_gone')])
      expect(refusals((m) => { nest(m); split(m).sections[0].split!.dividers = ['brd_gone'] })).toEqual([lacks('brd_gone')])
      expect(refusals((m) => { nest(m); deep(m).fill = null })).toEqual([
        "The door's layout has a section (sec_d) that is neither split nor filled: a section is one or the other.",
      ])
      expect(
        refusals((m) => {
          nest(m)
          m.boards.push(board({ id: 'brd_plank', name: 'Plank' }))
          deep(m).fill = panelFill('brd_plank', 'opn_b')
        }),
      ).toEqual(["Plank fills a section as a panel, but it isn't a panel board. Use a panel board there."])
      // A board used again below, and a section id used again below.
      expect(refusals((m) => { nest(m); deep(m).fill = panelFill('brd_panel_b', 'opn_b') })).toEqual([
        "The door's layout uses Upper panel in two places.",
      ])
      expect(refusals((m) => { nest(m); deep(m).id = 'sec_up' })).toEqual(["The door's layout has two sections called sec_up."])
    })

    it('a nested split is held to the same count and spacing rules', () => {
      expect(refusals((m) => { nest(m); split(m).sections[0].split!.sections.pop() })).toEqual([
        "The door's layout has a split of 1 divider with 1 section: a split has one more section than it has dividers.",
      ])
    })

    it('removing a board only a nested section names is refused by name', () => {
      const refused = refusals((m) => {
        nest(m)
        m.boards = m.boards.filter((b) => b.id !== 'brd_panel_d')
      })
      expect(refused).toEqual([lacks('brd_panel_d')]) // it did not exist before: the batch only found it missing
      const before = layoutDoor()
      nest(before)
      const after = layoutDoor()
      nest(after)
      after.boards = after.boards.filter((b) => b.id !== 'brd_panel_d')
      expect(blockRefusals(before, after)).toEqual(["Panel D is part of the door's layout: pick it on the door and use Remove there."])
    })
  })

  it('a section id is unique within its block, a block id within the model', () => {
    const dupSection = refusals((m) => {
      split(m).sections[1].id = 'sec_low'
    })
    expect(dupSection).toEqual(["The door's layout has two sections called sec_low."])
    const dupBlock = refusals((m) => {
      m.blocks.push({ ...frameBlock(), name: 'Same id' })
    })
    expect(dupBlock).toContain("The door's layout has two blocks called blk_door.")
    // The same section id in two different blocks is fine (they are ids within a block).
    const twoBlocks = layoutDoor()
    const second = frameBlock()
    second.id = 'blk_second'
    // Its boards are its own.
    for (const [id, name] of [['brd_l2', 'L2'], ['brd_r2', 'R2'], ['brd_t2', 'T2'], ['brd_b2', 'B2'], ['brd_d2', 'D2'], ['brd_pa2', 'PA2'], ['brd_pb2', 'PB2']]) {
      twoBlocks.boards.push(board({ id, name, kind: id.startsWith('brd_p') ? 'panel' : 'board' }))
    }
    second.parts = { stile_l: 'brd_l2', stile_r: 'brd_r2', rail_top: 'brd_t2', rail_bottom: 'brd_b2' }
    twoBlocks.boards.find((b) => b.id === 'brd_d2')!.place = BoardSchema.shape.place.parse(
      railIn({ left: 'brd_l2', right: 'brd_r2', bottom: 'brd_b2', top: 'brd_t2' }),
    )
    second.root.split!.dividers = ['brd_d2']
    second.root.split!.sections[0].fill = panelFill('brd_pa2', 'opn_a')
    second.root.split!.sections[1].fill = panelFill('brd_pb2', 'opn_b')
    twoBlocks.blocks.push(second)
    expect(blockRefusals(layoutDoor(), twoBlocks)).toEqual([])
  })

  it('a layout problem the piece already had does not refuse a batch that did not bring it', () => {
    const before = layoutDoor()
    ;(before.blocks[0] as FrameBlock).parts.rail_top = 'brd_gone'
    // An unrelated batch on a piece whose block is already broken goes through...
    expect(validateOps([{ op: 'update_board', id: 'brd_panel_a', patch: { name: 'Panel A' } }], before).ok).toBe(true)
    // ...and so does the batch that fixes it.
    expect(
      validateOps([{ op: 'set_block', block: { ...frameBlock(), name: 'Fixed' } }], before).ok,
    ).toBe(true)
    // But a batch that makes it worse is refused.
    const worse = validateOps([{ op: 'remove_board', id: 'brd_div' }], before)
    expect(worse.ok).toBe(false)
    expect(worse.errors[0]).toContain("is part of the door's layout")
  })

  it('a set_block that names a board the piece lacks is refused in shop words', () => {
    const bad = { ...frameBlock(), parts: { ...frameBlock().parts, stile_l: 'brd_missing' } }
    const v = validateOps([{ op: 'set_block', block: bad }], layoutDoor(false))
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual(["The door's layout names brd_missing, which isn't in the piece."])
  })
})

describe('a block as an anchor', () => {
  const slat = (to: { of: string; at: 'min' | 'max' | 'mid' }, mine: 'min' | 'max' | 'mid') => ({
    op: 'add_board',
    board: {
      id: 'brd_slat',
      name: 'Slat',
      dims: { l: 10, w: 2, t: 0.75 },
      species: 'spc_red_oak',
      transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      place: {
        kind: 'axes',
        x: { rule: 'at', mine, to },
        y: { rule: 'at', mine: 'min', to: P('min') },
        z: { rule: 'at', mine: 'min', to: P('min') },
      },
    },
  })

  it('AnchorSchema accepts a block id', () => {
    expect(AnchorSchema.parse({ of: 'blk_door', at: 'min' })).toEqual({ of: 'blk_door', at: 'min' })
    expect(AnchorSchema.parse({ of: 'brd_a', at: 'max' }).of).toBe('brd_a')
    expect(AnchorSchema.safeParse({ of: 'sec_root', at: 'min' }).success).toBe(false)
    expect(AnchorSchema.safeParse({ of: 'blk_', at: 'min' }).success).toBe(false)
  })

  it('a block anchor resolves to the piece box', () => {
    const m = layoutDoor()
    // Its min edge at the block's min: 0. Its max edge at the block's max: the piece width, 42.
    const atMin = applyOps(m, parse([slat({ of: 'blk_door', at: 'min' }, 'min')]))
    expect(atMin.rule_errors).toEqual([])
    const a = atMin.model.boards.find((b) => b.id === 'brd_slat')!
    expect(a.transform.pos[0] - a.dims.l / 2).toBe(0)

    const atMax = applyOps(m, parse([slat({ of: 'blk_door', at: 'max' }, 'max')]))
    const z = atMax.model.boards.find((b) => b.id === 'brd_slat')!
    expect(z.transform.pos[0] + z.dims.l / 2).toBe(42)

    const atMid = applyOps(m, parse([slat({ of: 'blk_door', at: 'mid' }, 'mid')]))
    expect(atMid.model.boards.find((b) => b.id === 'brd_slat')!.transform.pos[0]).toBe(21)

    // The same through validateOps, as a client sends it.
    expect(validateOps([slat({ of: 'blk_door', at: 'min' }, 'min')], m).ok).toBe(true)
    // The explain reads like the piece's own edge.
    const explained = evaluateRules(atMin.model).explain.brd_slat.x!
    expect(explained.value).toBe(0)
    expect(explained.terms[0]).toMatchObject({ kind: 'piece', axis: 'x', at: 'min', value: 0 })
  })

  it('a block with no piece to measure gives the missing-piece refusal, like the piece anchor', () => {
    const m = makeEmptyModel('mdl_nopiece', 'No piece')
    m.boards.push(BoardSchema.parse((slat({ of: 'blk_slab', at: 'min' }, 'min') as { board: unknown }).board))
    m.blocks = [
      { id: 'blk_slab', type: 'slab', name: 'Slab door', box: { kind: 'piece' }, parent: null, shares: null, parts: { slab: 'brd_slat' }, renamed: [] },
    ]
    expect(evaluateRules(m).errors.map((e) => e.code)).toEqual(['RULE_NO_PIECE'])
  })

  it('an unknown block gives RULE_UNKNOWN_ANCHOR, and validateOps refuses it first', () => {
    const m = layoutDoor()
    const r = applyOps(m, parse([slat({ of: 'blk_nope', at: 'min' }, 'min')]))
    expect(r.rule_errors.map((e) => e.code)).toEqual(['RULE_UNKNOWN_ANCHOR'])
    expect(r.rule_errors[0].msg).toContain('blk_nope')

    const v = validateOps([slat({ of: 'blk_nope', at: 'min' }, 'min')], m)
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toContain("block 'blk_nope' does not exist")
    expect(v.errors[0]).toContain('blk_door')
  })

  it('a block anchor undoes with its board', () => {
    undoes(layoutDoor(), [slat({ of: 'blk_door', at: 'min' }, 'min')])
  })
})
