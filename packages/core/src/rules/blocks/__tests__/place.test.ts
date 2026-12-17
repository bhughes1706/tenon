import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  blockBoards,
  blockById,
  buildStarterPieces,
  extractDoor,
  generateCutlist,
  makeFrameDoorOps,
  numbersOwnedBy,
  oldStarters,
  placeDoorOps,
  seqIds,
  upgradeDoc,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { Anchor, BlockBox, FrameBlock, FrameDoorSpec, IdMaker, Model, PlaceInto, Placement } from '../../../index.js'
import { OPTS, build, change, roundTrip } from './helpers.js'

// Placing a door into a piece, and taking one out (build 2a, Task 5; cabinets design §5.1, §5.10): a
// Doors shelf entry copied into a box in a cabinet with fresh ids, rebased onto a block of its own,
// and a block taken back out as a door on its own.

const shop = SHOP_DEFAULTS
const STARTERS = buildStarterPieces(shop)
const starter = (key: string): Model => {
  const s = STARTERS.find((x) => x.key === key)
  if (!s) throw new Error(`no starter ${key}`)
  return s.doc
}
const SHAKER = starter('shaker')

// The Shaker cabinet door's numbers, as the starter makes it, at any size.
const shakerSpec = (size: [number, number, number]): FrameDoorSpec => ({
  name: 'Shaker cabinet door',
  size,
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
})

// A box `size` wide, tall and thick, its low corner `offset` from the piece's.
const inPiece = (offset: [number, number, number], size: [number, number, number]): BlockBox => {
  const axis = (i: 0 | 1 | 2) => ({ rule: 'at' as const, mine: 'min' as const, to: { of: 'piece', at: 'min' as const }, offset: offset[i], size: size[i] })
  return { kind: 'axes', x: axis(0), y: axis(1), z: axis(2) }
}
const into = (box: BlockBox, more: Partial<PlaceInto> = {}): PlaceInto => ({ box, parent: null, name: 'Door', ...more })

const piece = (size: [number, number, number] = [40, 40, 2]): Model => build([{ op: 'set_piece_size', size }])

// The door placed into `m`, the batch as validateOps takes it.
function place(m: Model, door: Model, at: PlaceInto, ids: IdMaker): { m: Model; block: string } {
  const { ops, block } = placeDoorOps(m, door, at, ids)
  return { m: change(m, ops), block }
}

// The cut list as rows to compare between two doors: everything but the ids of the boards in each.
const rows = (m: Model) => generateCutlist(m, OPTS).rows.map(({ boardIds: _ids, ...row }) => row)

// One block's own rows: the cut list of its boards (and the copies the rules made of them), the
// joints between them and the hardware on them, as a door on its own would list them.
function blockRows(m: Model, blockId: string) {
  const block = blockById(m, blockId)
  if (!block) throw new Error(`no block ${blockId}`)
  const mine = new Set(blockBoards(block))
  return rows({
    ...m,
    boards: m.boards.filter((b) => mine.has(b.generated?.from ?? b.id)),
    joints: m.joints.filter((j) => mine.has(j.a) && mine.has(j.b)),
    hardware: m.hardware.filter((h) => mine.has(h.on)),
  })
}
const boardNames = (m: Model, ids: string[]): string[] => ids.map((id) => m.boards.find((b) => b.id === id)?.name ?? id).sort()

// Every id the model holds, of everything it has: boards, their grooves, joints, openings, hardware,
// blocks and their sections. A mirror's grooves are its source's, ids and all (the rules copy them).
function everyId(m: Model): string[] {
  const sections = (s: FrameBlock['root']): string[] => [s.id, ...(s.split?.sections ?? []).flatMap(sections)]
  return [
    ...m.boards.flatMap((b) => [b.id, ...(b.place?.kind === 'mirror' ? [] : b.edge_grooves.map((g) => g.id))]),
    ...m.joints.map((j) => j.id),
    ...m.openings.map((o) => o.id),
    ...m.hardware.map((h) => h.id),
    ...m.blocks.flatMap((b) => [b.id, ...(b.type === 'frame' ? sections(b.root) : [])]),
  ]
}

// Every anchor a placement reads.
function anchorsOf(p: Placement | null): Anchor[] {
  if (!p) return []
  const rule = (r: Extract<Placement, { kind: 'axes' }>['x']): Anchor[] => (r.rule === 'at' ? [r.to] : [r.from, r.to])
  if (p.kind === 'axes') return [...rule(p.x), ...rule(p.y), ...rule(p.z)]
  if (p.kind === 'fills') return p.across ? rule(p.across) : []
  return []
}

// A pull on the Shaker door's left stile, measured from the door's edges.
function withPull(door: Model): Model {
  const block = door.blocks[0] as FrameBlock
  return change(door, [
    {
      op: 'add_hardware',
      placement: {
        id: 'hwp_pull',
        type: { name: 'Knob', kind: 'knob', size: [1.25, 1.25, 1], unit_cost: null, supplier: null },
        on: block.parts.stile_l,
        face: 'front',
        u: { from: 'min', dist: 1.125 },
        v: { from: 'max', dist: 3 },
      },
    },
  ])
}

describe('placing a door into a piece', () => {
  it('the Shaker door placed twice: no id is shared', () => {
    const door = withPull(SHAKER)
    // Two placements side by side, 15 × 30 and 15 × 24, each with its own ids made from the same tag,
    // so the second's would be the first's but for the ids the piece already has.
    const first = place(piece(), door, into(inPiece([2, 2, 0], [15, 30, 0.75])), seqIds('p'))
    const second = place(first.m, door, into(inPiece([20, 2, 0], [15, 24, 0.75])), seqIds('p'))
    const m = second.m
    expect(first.block).not.toBe(second.block)
    expect(m.blocks.map((b) => b.id)).toEqual([first.block, second.block])

    const ids = everyId(m)
    expect(new Set(ids).size).toBe(ids.length)
    // Nothing of the door's own ids comes with it.
    for (const id of everyId(door)) expect(ids).not.toContain(id)
    for (const id of ids) expect(id).not.toContain('__')
    // The pull comes with each door, on its own left stile.
    expect(m.hardware).toHaveLength(2)
    for (const [i, blk] of [first.block, second.block].entries()) {
      const block = blockById(m, blk) as FrameBlock
      expect(m.hardware[i]).toMatchObject({ on: block.parts.stile_l, u: { from: 'min', dist: 1.125 }, v: { from: 'max', dist: 3 } })
    }

    // Each door's rows are the stand-alone door's at its box size, its parts named as that door's.
    for (const [blk, size] of [
      [first.block, [15, 30, 0.75]],
      [second.block, [15, 24, 0.75]],
    ] as const) {
      const alone = withPull(build(makeFrameDoorOps(shakerSpec([...size]), shop, seqIds('alone'))))
      expect(blockRows(m, blk)).toEqual(rows(alone))
      expect(boardNames(m, blockBoards(blockById(m, blk)!))).toEqual(boardNames(alone, alone.boards.map((b) => b.id)))
    }
    expect(validateOps([], m).rule_errors).toEqual([])
  })

  it('a placed door anchors to its new block, mirrors about it, and owns its numbers', () => {
    // A stored door, converted: its parts anchor to the piece and its right stile mirrors about the
    // piece's middle. A fresh one (the starter) anchors to its own block.
    const stored = upgradeDoc(oldStarters().find((s) => s.name === 'Shaker cabinet door')!.doc).doc
    for (const door of [stored, SHAKER]) {
      const src = door.blocks[0] as FrameBlock
      const box = inPiece([5, 3, 0.5], [15, 30, 0.75])
      const { m, block } = place(piece(), door, into(box, { name: 'Lower door' }), seqIds('p'))
      const placed = blockById(m, block) as FrameBlock
      expect(placed).toMatchObject({ type: 'frame', name: 'Lower door', box, parent: null, shares: null })

      // Every anchor is to the new block or to one of its own boards: none to the piece, none to the
      // door's old block or parts.
      const own = new Set(blockBoards(placed))
      const anchors = m.boards.flatMap((b) => anchorsOf(b.place))
      expect(anchors.length).toBeGreaterThan(0)
      for (const a of anchors) expect(a.of === block || own.has(a.of)).toBe(true)
      const stileL = m.boards.find((b) => b.id === placed.parts.stile_l)!
      expect(stileL.place).toMatchObject({ kind: 'axes', z: { rule: 'span', from: { of: block, at: 'min' }, to: { of: block, at: 'max' } } })
      expect(m.boards.find((b) => b.id === placed.parts.stile_r)!.place).toEqual({ kind: 'mirror', of: placed.parts.stile_l, axis: 'x', about: block })
      for (const o of m.openings) {
        if (o.kind === 'rect') for (const a of [...o.lo, ...o.hi]) expect(own.has(a.of)).toBe(true)
      }
      // The left stile sits on the box's left edge, through its thickness.
      const { min, max } = worldAABB(stileL)
      ;[min[0], min[1], min[2], max[1], max[2]].forEach((v, i) => expect(v).toBeCloseTo([5, 3, 0.5, 33, 1.25][i], 9))

      // Its numbers are the door's, each owned by the new block, with door_t besides.
      const numbers = numbersOwnedBy(m, block)
      const want = door.piece!.numbers.map(({ name, label, value, group, rule, follows, source }) => ({ name, label, value, group, rule, follows, source }))
      expect(numbers.filter((n) => n.name !== 'door_t').map(({ name, label, value, group, rule, follows, source }) => ({ name, label, value, group, rule, follows, source }))).toEqual(want)
      expect(m.piece!.numbers.every((n) => n.block === block)).toBe(true)
      expect(src.id).not.toBe(block)
      expect(validateOps([], m).rule_errors).toEqual([])
    }
  })

  it('the door’s thickness becomes its own number', () => {
    // The box's thickness reads it, in the block's own scope.
    const box: BlockBox = {
      ...(inPiece([0, 0, 0], [15, 30, 1]) as Extract<BlockBox, { kind: 'axes' }>),
      z: { rule: 'at', mine: 'max', to: { of: 'piece', at: 'max' }, offset: 0, size: { n: 'door_t' } },
    }
    const { m, block } = place(piece([20, 40, 2]), SHAKER, into(box), seqIds('p'))
    expect(numbersOwnedBy(m, block).find((n) => n.name === 'door_t')).toMatchObject({
      name: 'door_t',
      label: 'Door thickness',
      value: 0.75,
      block,
      source: 'piece',
    })
    const stile = m.boards.find((b) => b.id === (blockById(m, block) as FrameBlock).parts.stile_l)!
    expect(worldAABB(stile).min[2]).toBeCloseTo(1.25, 9)
    expect(stile.dims.t).toBeCloseTo(0.75, 9)

    // A thickness the fill gives is the one it takes, with the fill's other numbers, all the block's.
    const given = placeDoorOps(piece([20, 40, 2]), SHAKER, into(box, {
      numbers: [
        { op: 'set_number', name: 'door_t', value: 0.875, label: 'Door thickness', group: 'Size', source: 'how_i_build' },
        { op: 'set_number', name: 'overlay', value: 0.5, label: 'Overlay', group: 'Size', source: 'how_i_build' },
      ],
    }), seqIds('p'))
    const after = change(piece([20, 40, 2]), given.ops)
    const owned = numbersOwnedBy(after, given.block)
    expect(owned.filter((n) => n.name === 'door_t')).toEqual([expect.objectContaining({ value: 0.875, source: 'how_i_build' })])
    expect(owned.find((n) => n.name === 'overlay')).toMatchObject({ value: 0.5, label: 'Overlay', block: given.block })
    const thick = after.boards.find((b) => b.id === (blockById(after, given.block) as FrameBlock).parts.stile_l)!
    expect(thick.dims.t).toBeCloseTo(0.875, 9)
  })

  it('a placed door takes the cabinet’s wood, but glass keeps its own', () => {
    const door = starter('glass_over_panel')
    const glassBefore = door.boards.filter((b) => b.kind === 'glass')
    expect(glassBefore).toHaveLength(1)
    const { m, block } = place(piece(), door, into(inPiece([0, 0, 0], [15, 36, 0.75]), { wood: 'spc_hard_maple' }), seqIds('p'))
    const mine = new Set(blockBoards(blockById(m, block)!))
    const boards = m.boards.filter((b) => mine.has(b.id))
    expect(boards).toHaveLength(door.boards.filter((b) => !b.generated).length)
    for (const b of boards) expect(b.species).toBe(b.kind === 'glass' ? glassBefore[0].species : 'spc_hard_maple')
    expect(boards.filter((b) => b.kind === 'glass')).toHaveLength(1)
    expect(validateOps([], m).rule_errors).toEqual([])
    // Left out, the door keeps its own wood.
    const own = place(piece(), door, into(inPiece([0, 0, 0], [15, 36, 0.75])), seqIds('p'))
    expect(own.m.boards.every((b) => b.species === 'spc_black_cherry')).toBe(true)
  })

  it('undo of a placement takes away everything it made', () => {
    // Into a piece that holds a door already, which stays as it is.
    const first = place(piece(), SHAKER, into(inPiece([2, 2, 0], [15, 30, 0.75])), seqIds('p'))
    const { ops } = placeDoorOps(first.m, withPull(starter('glass_over_panel')), into(inPiece([20, 2, 0], [15, 36, 0.75]), {
      wood: 'spc_hard_maple',
      numbers: [{ op: 'set_number', name: 'overlay', value: 0.5, label: 'Overlay', group: 'Size', source: 'how_i_build' }],
    }), seqIds('q'))
    // As validateOps hands them over, so undo inverts what was sent.
    expect(validateOps(ops, first.m).ops).toEqual(ops)
    const after = roundTrip(first.m, ops)
    expect(after.blocks).toHaveLength(2)
  })

  it('a door that shares its partner’s numbers has none of its own', () => {
    const left = place(piece(), SHAKER, into(inPiece([2, 2, 0], [15, 30, 0.75]), {
      name: 'Left door',
      numbers: [{ op: 'set_number', name: 'pair_gap', value: 0.125, label: 'Gap between the doors', group: 'Size', source: 'how_i_build' }],
    }), seqIds('p'))
    const right = place(left.m, SHAKER, into(inPiece([18, 2, 0], [15, 30, 0.75]), { name: 'Right door', shares: left.block }), seqIds('q'))
    const m = right.m
    expect(blockById(m, right.block)).toMatchObject({ shares: left.block })
    expect(numbersOwnedBy(m, right.block)).toEqual([])
    expect(blockRows(m, right.block)).toEqual(blockRows(m, left.block))
    // The left door's stile width is both doors'.
    const wider = change(m, [{ op: 'set_number', name: 'stile_w', block: left.block, value: 3 }])
    for (const blk of [left.block, right.block]) {
      const stile = wider.boards.find((b) => b.id === (blockById(wider, blk) as FrameBlock).parts.stile_l)!
      expect(stile.dims.w).toBe(3)
    }
  })

  it('a library entry that isn’t one door is refused', () => {
    const two = place(piece(), SHAKER, into(inPiece([2, 2, 0], [15, 30, 0.75])), seqIds('p'))
    const both = place(two.m, SHAKER, into(inPiece([18, 2, 0], [15, 30, 0.75])), seqIds('q')).m
    expect(() => placeDoorOps(piece(), both, into(inPiece([0, 0, 0], [15, 30, 0.75])), seqIds('r'))).toThrow(
      "That library entry isn't a door: it holds 2 blocks.",
    )
    expect(() => placeDoorOps(piece(), piece(), into(inPiece([0, 0, 0], [15, 30, 0.75])), seqIds('r'))).toThrow(
      "That library entry isn't a door: it holds 0 blocks.",
    )
  })

  it('a door placed against something not its own is refused', () => {
    // A free board beside the door, and the left stile set against it.
    const block = SHAKER.blocks[0] as FrameBlock
    const stile = SHAKER.boards.find((b) => b.id === block.parts.stile_l)!
    const tied = change(SHAKER, [
      { op: 'add_board', board: { id: 'brd_cleat', name: 'Cleat', species: 'spc_black_cherry', dims: { l: 30, w: 1, t: 0.75 }, transform: { pos: [-1, 0, 0], rot: [0, 0, 90] } } },
      { op: 'set_placement', id: stile.id, place: { ...stile.place!, x: { rule: 'at', mine: 'min', to: { of: 'brd_cleat', at: 'max' }, offset: 0 } } as Placement },
    ])
    expect(() => placeDoorOps(piece(), tied, into(inPiece([0, 0, 0], [15, 30, 0.75])), seqIds('p'))).toThrow(
      "The door's Left stile is placed against Cleat, which isn't part of the door.",
    )
  })
})

describe('taking a door out', () => {
  // The Shaker door with a pull, placed 15 × 24 at x 5, y 3 in a 40 × 40 × 2 piece, with an overlay.
  const placed = (): { m: Model; block: string } =>
    place(piece(), withPull(SHAKER), into(inPiece([5, 3, 0.5], [15, 24, 0.75]), {
      numbers: [{ op: 'set_number', name: 'overlay', value: 0.5, label: 'Overlay', group: 'Size', source: 'how_i_build' }],
    }), seqIds('p'))

  it('a door taken out is a door on its own with the same cut list', () => {
    const { m, block } = placed()
    const door = extractDoor(m, block, 'mdl_my_door', 'My cherry door')
    expect(door.id).toBe('mdl_my_door')
    expect(door.name).toBe('My cherry door')
    expect(door.piece).toMatchObject({ size: [15, 24, 0.75], from: null })
    expect(door.blocks).toHaveLength(1)
    expect(door.blocks[0]).toMatchObject({ id: block, box: { kind: 'piece' }, parent: null, shares: null })
    const names = door.piece!.numbers.map((n) => n.name)
    expect(names).not.toContain('door_t')
    expect(names).not.toContain('overlay')
    expect(names).toEqual(expect.arrayContaining(['stile_w', 'top_rail_w', 'bottom_rail_w', 'panel_t', 'groove_d', 'groove_w']))
    expect(door.piece!.numbers.every((n) => n.block === block)).toBe(true)
    // Its parts and its pull, and nothing else of the piece's.
    expect(door.boards.map((b) => b.id).sort()).toEqual([...blockBoards(blockById(m, block)!)].sort())
    expect(door.hardware).toHaveLength(1)
    expect(rows(door)).toEqual(blockRows(m, block))
    // On its own, it sits at the piece's corner, and nothing in it is refused.
    const stile = door.boards.find((b) => b.id === (door.blocks[0] as FrameBlock).parts.stile_l)!
    for (const v of worldAABB(stile).min) expect(v).toBeCloseTo(0, 9)
    expect(validateOps([], door).rule_errors).toEqual([])
  })

  it('a door taken out of a pair takes its partner’s numbers with it', () => {
    const left = place(piece(), SHAKER, into(inPiece([2, 2, 0], [15, 30, 0.75]), {
      numbers: [{ op: 'set_number', name: 'pair_gap', value: 0.125, label: 'Gap between the doors', group: 'Size', source: 'how_i_build' }],
    }), seqIds('p'))
    const right = place(left.m, SHAKER, into(inPiece([18, 2, 0], [15, 30, 0.75]), { shares: left.block }), seqIds('q'))
    const door = extractDoor(right.m, right.block, 'mdl_right', 'Right door')
    const names = door.piece!.numbers.map((n) => n.name)
    expect(names.sort()).toEqual(['bottom_rail_w', 'groove_d', 'groove_w', 'panel_t', 'stile_w', 'top_rail_w'])
    expect(door.piece!.numbers.every((n) => n.block === right.block)).toBe(true)
    expect(door.blocks[0]).toMatchObject({ shares: null })
    expect(rows(door)).toEqual(blockRows(right.m, right.block))
    expect(validateOps([], door).rule_errors).toEqual([])
  })

  it('hardware a fill placed (placed_by) belongs to the fill, not the door', () => {
    // A concealed hinge a fill of the cabinet placed on the door's left stile, beside its own pull.
    const hinge = (m: Model, block: string): Model =>
      change(m, [
        {
          op: 'add_hardware',
          placement: {
            id: 'hwp_hinge',
            type: { name: 'Concealed hinge', kind: 'concealed_hinge', what: 'hinge', mount: 'face', size: [1.375, 1.375, 0.5] },
            on: (blockById(m, block) as FrameBlock).parts.stile_l,
            face: 'front',
            u: { from: 'min', dist: 0.875 },
            v: { from: 'min', dist: 3 },
            placed_by: 'blk_fill',
          },
        },
      ])
    const { m, block } = placed()
    const hinged = hinge(m, block)
    expect(hinged.hardware.map((h) => h.placed_by)).toEqual([null, 'blk_fill'])

    // Taking the door out leaves the hinge with the cabinet: only its own pull goes with it.
    const door = extractDoor(hinged, block, 'mdl_my_door', 'My cherry door')
    expect(door.hardware).toHaveLength(1)
    expect(door.hardware[0]).toMatchObject({ placed_by: null, type: { kind: 'knob' } })

    // Placing a door whose stile carries one copies the pull alone.
    const onStile = hinge(withPull(SHAKER), SHAKER.blocks[0].id)
    expect(onStile.hardware).toHaveLength(2)
    const into2 = place(piece(), onStile, into(inPiece([2, 2, 0], [15, 30, 0.75])), seqIds('r'))
    expect(into2.m.hardware).toHaveLength(1)
    expect(into2.m.hardware[0]).toMatchObject({ placed_by: null, type: { kind: 'knob' } })
  })

  it('out and in again keeps the parts', () => {
    const { m, block } = placed()
    const door = extractDoor(m, block, 'mdl_my_door', 'My cherry door')
    const again = place(piece([30, 30, 1]), door, into(inPiece([1, 1, 0], [15, 24, 0.75])), seqIds('again'))
    expect(blockRows(again.m, again.block)).toEqual(blockRows(m, block))
    expect(again.m.hardware).toHaveLength(1)
    expect(validateOps([], again.m).rule_errors).toEqual([])
  })
})
