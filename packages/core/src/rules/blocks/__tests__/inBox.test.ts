import { describe, it, expect } from 'vitest'
import {
  PIECE_AT,
  SHOP_DEFAULTS,
  blockWords,
  childBlocks,
  frameBlock,
  generateCutlist,
  holderOf,
  makeFrameDoorOps,
  makeSlabDoorOps,
  seqIds,
  setSectionFill,
  splitSection,
  through,
  topBlocks,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { BlockAt, BlockBox, Board, FrameBlock, FrameDoorSpec, Model, SlabBlock } from '../../../index.js'
import { OPTS, build, change, roundTrip } from './helpers.js'

// A door placed against its own block (build 2a, Task 3; cabinets design §7.1): a door made in a box
// has every part set against that box, not the piece, so the same door can sit in a bigger piece.
// A door made with the piece as its box is the door build 1 made, and evaluates exactly as before.

const shop = SHOP_DEFAULTS

const SHAKER: FrameDoorSpec = {
  name: 'Shaker cabinet door',
  size: [15, 30, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}

// A box `size` wide, tall and thick, its low corner `offset` from the piece's.
const inPiece = (offset: [number, number, number], size: [number, number, number]): BlockBox => {
  const axis = (i: 0 | 1 | 2) => ({ rule: 'at' as const, mine: 'min' as const, to: { of: 'piece', at: 'min' as const }, offset: offset[i], size: size[i] })
  return { kind: 'axes', x: axis(0), y: axis(1), z: axis(2) }
}
const boxAt = (box: BlockBox): BlockAt => ({ box, parent: null })

// The Shaker door, 15 × 30 × 3/4, at x 5 and y 3 in a 40 × 40 × 2 piece.
const BOX = inPiece([5, 3, 0], [15, 30, 0.75])
function boxed(tag: string, spec: FrameDoorSpec = SHAKER, box: BlockBox = BOX, piece: [number, number, number] = [40, 40, 2]): Model {
  return build([{ op: 'set_piece_size', size: piece }, ...makeFrameDoorOps(spec, shop, seqIds(tag), boxAt(box))])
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
// The cut list as rows to compare between two doors: everything but the ids of the boards in each.
const rows = (m: Model) => generateCutlist(m, OPTS).rows.map(({ boardIds: _ids, ...row }) => row)
const zOf = (m: Model, id: string): [number, number] => {
  const { min, max } = worldAABB(board(m, id))
  return [min[2], max[2]]
}
// A board's box is `want`'s, moved by `shift`, to within rounding.
function expectBox(got: Board, want: { min: number[]; max: number[] }, shift: [number, number, number] = [0, 0, 0]): void {
  const { min, max } = worldAABB(got)
  for (const i of [0, 1, 2]) {
    expect(min[i]).toBeCloseTo(want.min[i] + shift[i], 9)
    expect(max[i]).toBeCloseTo(want.max[i] + shift[i], 9)
  }
}

describe('a door made in a box', () => {
  it('a door made in a box has the same parts as the same door on its own', () => {
    const alone = build(makeFrameDoorOps(SHAKER, shop, seqIds('d')))
    const m = boxed('d')
    expect(m.piece?.size).toEqual([40, 40, 2])
    expect(rows(m)).toEqual(rows(alone))
    // Every board 5 right and 3 up of the stand-alone door's, the same in thickness.
    expect(m.boards.map((b) => b.id)).toEqual(alone.boards.map((b) => b.id))
    for (const b of alone.boards) expectBox(board(m, b.id), worldAABB(b), [5, 3, 0])
    // The parts are set against the block, the right stile mirrored about it; its box is the one given.
    const block = blockOf(m)
    expect(block).toMatchObject({ box: BOX, parent: null, shares: null })
    expect(board(m, block.parts.stile_l).place).toMatchObject({ kind: 'axes', z: through(block.id) })
    expect(board(m, block.parts.stile_r).place).toEqual({ kind: 'mirror', of: block.parts.stile_l, axis: 'x', about: block.id })
    expect(validateOps([], m).rule_errors).toEqual([])
  })

  it('a door made in a box sets no piece size', () => {
    const ops = makeFrameDoorOps(SHAKER, shop, seqIds('d'), boxAt(BOX))
    expect(ops.some((o) => o.op === 'set_piece_size')).toBe(false)
    expect(makeSlabDoorOps({ name: 'Slab', size: [15, 30, 0.75], species: 'spc_black_cherry' }, seqIds('s'), boxAt(BOX)).some((o) => o.op === 'set_piece_size')).toBe(false)
    // On its own (the piece its box), it sets the piece's size as build 1's did.
    expect(makeFrameDoorOps(SHAKER, shop, seqIds('d'), PIECE_AT)[0]).toEqual({ op: 'set_piece_size', size: [15, 30, 0.75] })
    // As validateOps hands them over, so undo inverts what was sent; and undo gives back the piece as it was.
    const piece = build([{ op: 'set_piece_size', size: [40, 40, 2] }])
    expect(validateOps(ops, piece).ops).toEqual(ops)
    const m = roundTrip(piece, ops)
    expect(m.piece?.size).toEqual([40, 40, 2])
  })

  it('a boxed slab door fills its box', () => {
    const m = build([
      { op: 'set_piece_size', size: [40, 40, 2] },
      ...makeSlabDoorOps({ name: 'Slab', size: [15, 30, 0.75], species: 'spc_black_cherry' }, seqIds('s'), boxAt(BOX)),
    ])
    expectBox(m.boards[0], { min: [5, 3, 0], max: [20, 33, 0.75] })
    expect(m.blocks[0]).toMatchObject({ type: 'slab', box: BOX, parent: null, shares: null })
  })

  it('a mullion in a boxed door runs through the door, not the piece', () => {
    const mullioned = (m: Model, ids: ReturnType<typeof seqIds>): { m: Model; mullion: string } => {
      const block = blockOf(m)
      const after = change(m, splitSection(m, block.id, block.root.id, 'mullions', 1, shop, ids))
      return { m: after, mullion: blockOf(after).root.split!.dividers[0] }
    }
    const ids = seqIds('d')
    const { m, mullion } = mullioned(build([{ op: 'set_piece_size', size: [40, 40, 2] }, ...makeFrameDoorOps(SHAKER, shop, ids, boxAt(BOX))]), ids)
    const block = blockOf(m)
    expect(board(m, mullion).place).toMatchObject({ z: through(block.id) })
    expect(zOf(m, mullion)).toEqual([0, 0.75])
    expect(board(m, mullion).dims.t).toBe(0.75)
    // Where the same door's mullion is on its own, 5 right and 3 up; its cut list row the same.
    const aloneIds = seqIds('d')
    const alone = mullioned(build(makeFrameDoorOps(SHAKER, shop, aloneIds)), aloneIds)
    expect(mullion).toBe(alone.mullion)
    expectBox(board(m, mullion), worldAABB(board(alone.m, alone.mullion)), [5, 3, 0])
    expect(rows(m)).toEqual(rows(alone.m))
    expect(validateOps([], m).rule_errors).toEqual([])
  })

  it('glass in a boxed door', () => {
    const ids = seqIds('d')
    let m = build([{ op: 'set_piece_size', size: [40, 40, 2] }, ...makeFrameDoorOps(SHAKER, shop, ids, boxAt(BOX))])
    const block = blockOf(m)
    m = change(m, setSectionFill(m, block.id, block.root.id, { kind: 'glass', held: 'rabbet_first' }, shop, ids))
    const fill = blockOf(m).root.fill
    if (fill?.kind !== 'glass') throw new Error('no glass')
    expect(fill.stops).toHaveLength(4)
    for (const id of [fill.board, ...fill.stops]) {
      const [lo, hi] = zOf(m, id)
      expect(lo).toBeGreaterThanOrEqual(0 - 1e-9)
      expect(hi).toBeLessThanOrEqual(0.75 + 1e-9)
    }
    // The stops lie on the door's back face, the pane in front of them.
    for (const id of fill.stops) expect(zOf(m, id)[0]).toBeCloseTo(0, 9)
    expect(validateOps([], m).rule_errors).toEqual([])
  })
})

describe('finding a door', () => {
  it('frameBlock finds the frame named, else the first top-level door', () => {
    const one = boxed('one')
    const two = boxed('two', SHAKER, inPiece([20, 3, 0], [15, 30, 0.75]))
    const [a, b] = [blockOf(one), blockOf(two)]
    const slab: SlabBlock = { id: 'blk_slab', type: 'slab', name: 'Slab', box: { kind: 'piece' }, parent: null, shares: null, parts: { slab: 'brd_s' }, renamed: [] }
    const held: FrameBlock = { ...b, id: 'blk_held', parent: a.id }
    // A reader that only reads the record: a slab and a frame held in another block come first.
    const m: Model = { ...one, blocks: [slab, held, a, b] }
    expect(frameBlock(m)?.id).toBe(a.id)
    expect(frameBlock(m, b.id)?.id).toBe(b.id)
    expect(frameBlock(m, held.id)?.id).toBe(held.id)
    // A block that isn't a frame, or isn't there, is none.
    expect(frameBlock(m, slab.id)).toBeNull()
    expect(frameBlock(m, 'blk_none')).toBeNull()
    expect(frameBlock({ ...one, blocks: [slab, held] })).toBeNull()
  })

  it('the blocks a block holds, the top-level blocks, and a block in words', () => {
    const m = boxed('one')
    const a = blockOf(m)
    const held: FrameBlock = { ...a, id: 'blk_held', name: 'Inner door', parent: a.id }
    const deeper: FrameBlock = { ...a, id: 'blk_deeper', name: 'Innermost', parent: held.id }
    const model: Model = { ...m, blocks: [a, held, deeper] }
    expect(topBlocks(model).map((b) => b.id)).toEqual([a.id])
    expect(childBlocks(model, a.id).map((b) => b.id)).toEqual([held.id])
    expect(childBlocks(model, held.id).map((b) => b.id)).toEqual([deeper.id])
    expect(childBlocks(model, deeper.id)).toEqual([])
    // No fill holds a block yet (door, pair, drawer and fixed fills come with the cabinet).
    expect(holderOf(model, held.id)).toBeNull()
    expect(holderOf(model, a.id)).toBeNull()
    // A top-level block, or one no section holds, is called by its name.
    expect(blockWords(model, a.id)).toBe('Shaker cabinet door')
    expect(blockWords(model, held.id)).toBe('Inner door')
    expect(blockWords(model, 'blk_none')).toBe('blk_none')
  })
})

describe('names by the door’s own box', () => {
  // A cherry door `height` tall at y 10 in a 40 × 100 × 2 piece, split by one rail, evenly.
  function railed(height: number, tag: string): { m: Model; rail: string } {
    const ids = seqIds(tag)
    let m = build([
      { op: 'set_piece_size', size: [40, 100, 2] },
      ...makeFrameDoorOps({ ...SHAKER, size: [30, height, 0.75] }, shop, ids, boxAt(inPiece([5, 10, 0], [30, height, 0.75]))),
    ])
    const block = blockOf(m)
    m = change(m, splitSection(m, block.id, block.root.id, 'rails', 1, shop, ids))
    return { m, rail: blockOf(m).root.split!.dividers[0] }
  }

  it('a passage door is one taller than 6′8″ by its own box', () => {
    // 82″ tall: a passage door. Its one rail is centred 41 1/4″ up the door (51 1/4″ up the piece):
    // the lock rail, measured from the door's bottom.
    const tall = railed(82, 'tall')
    expect(board(tall.m, tall.rail).transform.pos[1]).toBeCloseTo(10 + 41.25, 9)
    expect(board(tall.m, tall.rail).name).toBe('Lock rail')
    // 40″ tall in the same 100″ piece: not a passage door, so its rail is a middle rail.
    const short = railed(40, 'short')
    expect(board(short.m, short.rail).name).toBe('Middle rail')
  })
})
