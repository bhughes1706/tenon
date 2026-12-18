import { describe, it, expect } from 'vitest'
import {
  BlockSchema,
  FillSchema,
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  blockBoxes,
  blockOfBoard,
  boxesOf,
  frameBlock,
  makeCabinetOps,
  makeEmptyModel,
  makeFrameDoorOps,
  nameOps,
  resolveOpenings,
  seqIds,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { Block, Board, CabinetSpec, CaseBlock, FrameBlock, Joint, Model } from '../../../index.js'
import { build, change, roundTrip } from './helpers.js'

// The cabinet (build 2a, Task 8; cabinets design §5.1–5.3, plan D4 and D5): makeCabinetOps turns an
// empty piece into a plywood case on a toe-kick base and a face frame on its front, in one batch.
// Every size here is the plan's D4 table for the 18″ base cabinet (B18, before Task 10 splits its
// face frame: rails ×2, one opening) and the 30″ wall cabinet (W3030).

const shop = SHOP_DEFAULTS
const B18: CabinetSpec = { name: 'Case', size: [18, 34.5, 24], wood: 'spc_black_cherry', top: 'stretchers', base: true, nailer: true }
const W3030: CabinetSpec = { name: 'Case', size: [30, 30, 12], wood: 'spc_black_cherry', top: 'solid', base: false, nailer: true }

const cabinet = (spec: CabinetSpec, tag: string, how = shop): Model => build(makeCabinetOps(spec, how, seqIds(tag)))

const caseOf = (m: Model): CaseBlock => {
  const b = (m.blocks ?? []).find((x): x is CaseBlock => x.type === 'case')
  if (!b) throw new Error('no case block')
  return b
}
const faceFrameOf = (m: Model): FrameBlock => {
  const b = (m.blocks ?? []).find((x): x is FrameBlock => x.type === 'frame' && x.use === 'face_frame')
  if (!b) throw new Error('no face frame block')
  return b
}
// The one board with that name.
const part = (m: Model, name: string): Board => {
  const found = m.boards.filter((b) => b.name === name)
  if (found.length !== 1) throw new Error(`${found.length} boards named ${name}`)
  return found[0]
}
// A board's world box, to within rounding: [x min, x max], [y min, y max], [z min, z max].
function expectBox(b: Board, x: [number, number], y: [number, number], z: [number, number]): void {
  const { min, max } = worldAABB(b)
  ;[x, y, z].forEach(([lo, hi], i) => {
    expect(min[i], `${b.name} min ${'xyz'[i]}`).toBeCloseTo(lo, 9)
    expect(max[i], `${b.name} max ${'xyz'[i]}`).toBeCloseTo(hi, 9)
  })
}
const cut = (b: Board): [string, number, number, number] => [b.name, b.dims.l, b.dims.w, b.dims.t]
const byName = (p: [string, ...unknown[]], q: [string, ...unknown[]]): number => p[0].localeCompare(q[0])
const joints = (m: Model, a: string, b: string): Joint[] =>
  m.joints.filter((j) => (j.a === a && j.b === b) || (j.a === b && j.b === a))

describe('makeCabinetOps: B18', () => {
  it("B18 case and face frame: every part's cut size", () => {
    const m = cabinet(B18, 'b18')
    expect(m.piece?.size).toEqual([18, 34.5, 24])

    // Every part, l × w × t: the D4 table's B18 rows, less the drawer, the door and the middle rail.
    expect(m.boards.map(cut).sort(byName)).toEqual(
      (
        [
          ['Left side', 30.5, 23.25, 0.75],
          ['Right side', 30.5, 23.25, 0.75],
          ['Bottom', 16.5, 23, 0.75],
          ['Back', 30.5, 16.75, 0.25],
          ['Front stretcher', 16.5, 3.5, 0.75],
          ['Back stretcher', 16.5, 3.5, 0.75],
          ['Nailer', 16, 3.5, 0.75],
          ['Base front', 17.5, 4, 0.75],
          ['Base back', 17.5, 4, 0.75],
          ['Left base rail', 19.5, 4, 0.75],
          ['Right base rail', 19.5, 4, 0.75],
          ['Left stile', 30.5, 1.5, 0.75],
          ['Right stile', 30.5, 1.5, 0.75],
          ['Top rail', 15, 1.5, 0.75],
          ['Bottom rail', 15, 1.5, 0.75],
        ] as [string, number, number, number][]
      ).sort(byName),
    )

    // Where each part is (x across, y up, z from the back, the front at max).
    expectBox(part(m, 'Left side'), [0.25, 1], [4, 34.5], [0, 23.25])
    expectBox(part(m, 'Right side'), [17, 17.75], [4, 34.5], [0, 23.25]) // mirrored about the case
    expectBox(part(m, 'Bottom'), [0.75, 17.25], [4.75, 5.5], [0.25, 23.25]) // its top face level with the bottom rail's
    expectBox(part(m, 'Back'), [0.625, 17.375], [4, 34.5], [0, 0.25]) // in 3/8″ rabbets, the sides' full height
    expectBox(part(m, 'Front stretcher'), [0.75, 17.25], [33.75, 34.5], [19.75, 23.25])
    expectBox(part(m, 'Back stretcher'), [0.75, 17.25], [33.75, 34.5], [0.25, 3.75])
    expectBox(part(m, 'Nailer'), [1, 17], [30.25, 33.75], [0.25, 1])
    expectBox(part(m, 'Base front'), [0.25, 17.75], [0, 4], [20.25, 21]) // 3″ behind the piece's front
    expectBox(part(m, 'Base back'), [0.25, 17.75], [0, 4], [0, 0.75])
    expectBox(part(m, 'Left base rail'), [0.25, 1], [0, 4], [0.75, 20.25])
    expectBox(part(m, 'Right base rail'), [17, 17.75], [0, 4], [0.75, 20.25])
    expectBox(part(m, 'Left stile'), [0, 1.5], [4, 34.5], [23.25, 24])
    expectBox(part(m, 'Right stile'), [16.5, 18], [4, 34.5], [23.25, 24])
    expectBox(part(m, 'Top rail'), [1.5, 16.5], [33, 34.5], [23.25, 24])
    expectBox(part(m, 'Bottom rail'), [1.5, 16.5], [4, 5.5], [23.25, 24])

    // The case's box and the face frame's (D4).
    const boxes = blockBoxes(m)
    expect(boxes.get(caseOf(m).id)).toEqual({ min: [0.25, 0, 0], max: [17.75, 34.5, 23.25] })
    expect(boxes.get(faceFrameOf(m).id)).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })

    // The case parts in How I build's case stock (the back in its back stock), as sheet goods; the
    // face frame in the cabinet's wood.
    const ff = new Set(['Left stile', 'Right stile', 'Top rail', 'Bottom rail'])
    for (const b of m.boards) {
      const stock = ff.has(b.name) ? 'spc_black_cherry' : b.name === 'Back' ? 'spc_ply_14' : 'spc_bb_ply_34'
      expect([b.name, b.species, b.kind]).toEqual([b.name, stock, ff.has(b.name) ? 'board' : 'sheet'])
      expect(b.edge_grooves).toEqual([]) // a face frame has no grooves (§5.3)
    }

    // One opening in the face frame and one in the case: the rectangles between their parts.
    const rects = resolveOpenings(m, boxesOf(m)).openings.map((o) => [o.id, o.min, o.max])
    const [ffOpening, caseOpening] = [faceFrameOf(m).root.fill!.opening, caseOf(m).root.fill!.opening]
    expect(rects).toEqual([
      [ffOpening, [1.5, 5.5], [16.5, 33]],
      [caseOpening, [1, 5.5], [17, 33.75]],
    ])
    expect(validateOps([], m).rule_errors).toEqual([])
  })

  it('B18 joints', () => {
    const m = cabinet(B18, 'b18')
    const id = (name: string) => part(m, name).id
    const housing = (side: string, other: string) => {
      const [j] = joints(m, id(side), id(other))
      expect(j).toMatchObject({ type: 'housing', a: id(side), b: id(other), links: { 'params.depth': 'dado_d' } })
      expect(j.type === 'housing' && j.params.depth).toBe(0.25)
    }
    for (const side of ['Left side', 'Right side']) {
      // The bottom and both stretchers in dadoes in each side: housings ×2 and ×4, each 1/4″ deep.
      for (const other of ['Bottom', 'Front stretcher', 'Back stretcher']) housing(side, other)
      // The back in a rabbet in each side, 3/8″ deep and as wide as the back is thick.
      expect(joints(m, id(side), id('Back'))).toMatchObject([
        { type: 'rabbet', a: id(side), b: id('Back'), params: { depth: 0.375, width: 0.25 }, links: { 'params.depth': 'back_rabbet', 'params.width': 'back_t' } },
      ])
      // The nailer screwed between the sides.
      expect(joints(m, id(side), id('Nailer'))).toMatchObject([{ type: 'butt', a: id(side), b: id('Nailer'), params: { fastener: 'screw' } }])
    }
    // The base: each rail screwed to the front and the back.
    for (const rail of ['Left base rail', 'Right base rail']) {
      for (const end of ['Base front', 'Base back']) {
        expect(joints(m, id(end), id(rail))).toMatchObject([{ type: 'butt', a: id(end), b: id(rail), params: { fastener: 'screw' } }])
      }
    }
    // The face frame: each rail pocket-screwed to each stile.
    for (const stile of ['Left stile', 'Right stile']) {
      for (const rail of ['Top rail', 'Bottom rail']) {
        expect(joints(m, id(stile), id(rail))).toMatchObject([{ type: 'butt', a: id(stile), b: id(rail), params: { fastener: 'pocket_screw' } }])
      }
    }
    const count = (type: string, fastener?: string) =>
      m.joints.filter((j) => j.type === type && (fastener === undefined || (j.type === 'butt' && j.params.fastener === fastener))).length
    expect([count('housing'), count('rabbet'), count('butt', 'screw'), count('butt', 'pocket_screw')]).toEqual([6, 2, 6, 4])
    expect(m.joints).toHaveLength(18)
  })

  it("the case's and the face frame's records", () => {
    const m = cabinet(B18, 'b18')
    const id = (name: string) => part(m, name).id
    const c = caseOf(m)
    const ff = faceFrameOf(m)
    expect(m.blocks.map((b) => [b.id, b.type, b.name, b.parent])).toEqual([
      ['blk_b18_1', 'case', 'Case', null],
      ['blk_b18_2', 'frame', 'Face frame', 'blk_b18_1'],
    ])
    expect(c.parts).toEqual({
      side_l: id('Left side'),
      side_r: id('Right side'),
      bottom: id('Bottom'),
      back: id('Back'),
      top: null,
      stretchers: [id('Front stretcher'), id('Back stretcher')],
      nailer: id('Nailer'),
      base: [id('Base front'), id('Base back'), id('Left base rail'), id('Right base rail')],
      supports: [],
    })
    expect(c.choices).toEqual({ top: 'stretchers', back: 'inset', base: 'separate', joint: 'dado' })
    expect(c.root).toMatchObject({ split: null, fill: { kind: 'open' } })
    expect(ff).toMatchObject({
      use: 'face_frame',
      parts: { stile_l: id('Left stile'), stile_r: id('Right stile'), rail_top: id('Top rail'), rail_bottom: id('Bottom rail') },
      root: { split: null, fill: { kind: 'open' } },
    })
    // Every board belongs to one of the two blocks.
    const owner = blockOfBoard(m)
    expect(m.boards.every((b) => owner.get(b.id) === (b.species === 'spc_black_cherry' ? ff.id : c.id))).toBe(true)
    // The face frame isn't a door: the first door of the piece is none.
    expect(frameBlock(m)).toBeNull()
  })

  it('one batch, as validateOps hands it over; one undo step; names as the layout gives them', () => {
    const ops = makeCabinetOps(B18, shop, seqIds('b18'))
    const checked = validateOps(ops, makeEmptyModel('mdl_test', 'Test'))
    expect(checked.errors).toEqual([])
    expect(checked.ops).toEqual(ops)
    expect(checked.rule_errors).toEqual([])
    // The piece's size, then both blocks, before any number, board or anchor names them.
    expect(ops.slice(0, 3).map((o) => o.op)).toEqual(['set_piece_size', 'set_block', 'set_block'])
    expect(ops.slice(3).some((o) => o.op === 'set_block' || o.op === 'set_piece_size')).toBe(false)
    // No id has '__' in it (how the rules name their copies).
    expect(JSON.stringify(ops)).not.toContain('__')
    // Undo takes a sized empty piece back to empty (a piece's first size can't be taken away).
    const empty = build([{ op: 'set_piece_size', size: [10, 10, 1] }])
    roundTrip(empty, ops)
    // Every part already has the name the layout gives it.
    expect(nameOps(empty, ops)).toEqual([])
  })
})

describe('makeCabinetOps: the choices a starter makes', () => {
  it('a wall cabinet: solid top, no base', () => {
    const m = cabinet(W3030, 'w3030')
    const c = caseOf(m)
    expect(c.choices).toEqual({ top: 'solid', back: 'inset', base: 'none', joint: 'dado' })
    expect(c.parts).toMatchObject({ top: part(m, 'Top').id, stretchers: null, base: [] })
    expect(m.boards.some((b) => /stretcher|Base|base rail|Toe kick/.test(b.name))).toBe(false)

    // Sides the case's full height and depth; the top between them in dadoes, from the back to the front.
    expect(cut(part(m, 'Left side'))).toEqual(['Left side', 30, 11.25, 0.75])
    expect(cut(part(m, 'Top'))).toEqual(['Top', 28.5, 11, 0.75])
    expectBox(part(m, 'Top'), [0.75, 29.25], [29.25, 30], [0.25, 11.25])
    expect(joints(m, part(m, 'Left side').id, part(m, 'Top').id)).toMatchObject([{ type: 'housing', links: { 'params.depth': 'dado_d' } }])
    // The nailer under the top.
    expectBox(part(m, 'Nailer'), [1, 29], [25.75, 29.25], [0.25, 1])
    // The face frame runs to the floor with no base under the case, and the bottom's top face is level
    // with its bottom rail's.
    expect(blockBoxes(m).get(faceFrameOf(m).id)).toEqual({ min: [0, 0, 11.25], max: [30, 30, 12] })
    expect(worldAABB(part(m, 'Bottom')).max[1]).toBeCloseTo(1.5, 9)
    expect(cut(part(m, 'Bottom'))).toEqual(['Bottom', 28.5, 11, 0.75])
    // The face frame's opening is 27 × 27.
    const opening = resolveOpenings(m, boxesOf(m)).openings.find((o) => o.id === faceFrameOf(m).root.fill!.opening)!
    expect([opening.max[0] - opening.min[0], opening.max[1] - opening.min[1]]).toEqual([27, 27])
    expect(validateOps([], m).rule_errors).toEqual([])
  })

  it('notched sides run to the floor with a toe kick', () => {
    // A starter says only whether a cabinet has a base: How I build says which (Task 9). So a spec
    // can't name one: it would have been taken for How I build's.
    // @ts-expect-error base is whether the cabinet has one, not which
    const named: CabinetSpec = { ...B18, base: 'notched' }
    expect(named.nailer).toBe(true)
    const m = cabinet(B18, 'b18n', { ...shop, cases: { ...shop.cases, base: 'notched' } })
    expect(caseOf(m).choices.base).toBe('notched')
    expect(caseOf(m).parts.base).toEqual([part(m, 'Toe kick').id])
    expect(cut(part(m, 'Left side'))).toEqual(['Left side', 34.5, 23.25, 0.75])
    expectBox(part(m, 'Right side'), [17, 17.75], [0, 34.5], [0, 23.25])
    expect(cut(part(m, 'Toe kick'))).toEqual(['Toe kick', 16, 4, 0.75])
    expectBox(part(m, 'Toe kick'), [1, 17], [0, 4], [20.25, 21]) // its front face 3″ behind the piece's
    // Screwed between the sides; the face frame still starts on top of the toe kick.
    for (const side of ['Left side', 'Right side']) {
      expect(joints(m, part(m, side).id, part(m, 'Toe kick').id)).toMatchObject([{ type: 'butt', params: { fastener: 'screw' } }])
    }
    expect(blockBoxes(m).get(faceFrameOf(m).id)).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })
    expect(m.boards.some((b) => /^Base/.test(b.name) || /base rail/.test(b.name))).toBe(false)
    expect(validateOps([], m).rule_errors).toEqual([])
  })

  it('a cabinet with no nailer has none', () => {
    const m = cabinet({ ...B18, nailer: false }, 'b18x')
    expect(caseOf(m).parts.nailer).toBeNull()
    expect(m.boards.some((b) => b.name === 'Nailer')).toBe(false)
    expect(m.joints).toHaveLength(16)
  })

  it('widen to 21″ and the case and face frame follow', () => {
    const m = change(cabinet(B18, 'b18'), [{ op: 'set_piece_size', size: [21, 34.5, 24] }])
    expect(cut(part(m, 'Top rail'))).toEqual(['Top rail', 18, 1.5, 0.75])
    expect(cut(part(m, 'Bottom rail'))).toEqual(['Bottom rail', 18, 1.5, 0.75])
    expect(cut(part(m, 'Bottom'))).toEqual(['Bottom', 19.5, 23, 0.75])
    expect(part(m, 'Back').dims.w).toBe(19.75)
    expectBox(part(m, 'Right side'), [20, 20.75], [4, 34.5], [0, 23.25])
    expect(blockBoxes(m).get(faceFrameOf(m).id)).toEqual({ min: [0, 4, 23.25], max: [21, 34.5, 24] })
    expect(validateOps([], m).rule_errors).toEqual([])
  })
})

describe("the cabinet's numbers", () => {
  it("every number is the case's or the face frame's, from How I build", () => {
    const m = cabinet(B18, 'b18')
    const [c, ff] = ['blk_b18_1', 'blk_b18_2']
    expect(m.piece?.numbers.map((n) => [n.name, n.value, n.label, n.block, n.source, n.rule])).toEqual([
      ['case_t', 0.75, 'Case stock', c, 'how_i_build', null],
      ['back_t', 0.25, 'Back thickness', c, 'how_i_build', null],
      ['back_rabbet', 0.375, 'Back rabbet depth', c, 'how_i_build', null],
      ['dado_d', 0.25, 'Dado depth', c, 'how_i_build', null],
      ['stretcher_w', 3.5, 'Stretcher width', c, 'how_i_build', null],
      ['base_h', 4, 'Base height', c, 'how_i_build', null],
      ['base_setback', 3, 'Toe-kick depth', c, 'how_i_build', null],
      ['nailer_w', 3.5, 'Nailer width', c, 'how_i_build', null],
      ['ff_t', 0.75, 'Face frame thickness', c, 'how_i_build', null],
      ['ff_overhang', 0.25, 'Face frame overhang', c, 'how_i_build', null],
      ['shelf_clear', 0.0625, 'Shelf end clearance', c, 'how_i_build', null],
      ['shelf_setback', 1, 'Shelf setback', c, 'how_i_build', null],
      ['stile_w', 1.5, 'Stile width', ff, 'how_i_build', null],
      ['top_rail_w', 1.5, 'Top rail width', ff, 'how_i_build', null],
      ['bottom_rail_w', 1.5, 'Bottom rail width', ff, 'how_i_build', null],
    ])
  })

  it("the numbers are How I build's as it stands", () => {
    const mine = { ...shop, cases: { ...shop.cases, stock_t: 0.5, ff_stile_w: 2, ff_rail_w: 1.75, ff_overhang: 0.5, base_h: 3.5 } }
    const m = build(makeCabinetOps(B18, mine, seqIds('b18')))
    // The case is 1/2″ in from each side of the piece, the sides 1/2″ thick, on a 3 1/2″ base.
    expect(blockBoxes(m).get('blk_b18_1')).toEqual({ min: [0.5, 0, 0], max: [17.5, 34.5, 23.25] })
    expectBox(part(m, 'Left side'), [0.5, 1], [3.5, 34.5], [0, 23.25])
    expect(cut(part(m, 'Left stile'))).toEqual(['Left stile', 31, 2, 0.75])
    expect(cut(part(m, 'Top rail'))).toEqual(['Top rail', 14, 1.75, 0.75])
    expect(worldAABB(part(m, 'Bottom')).max[1]).toBeCloseTo(5.25, 9)
  })

  it("changing a case number moves its parts, and the face frame's stile width only the face frame", () => {
    const m0 = cabinet(B18, 'b18')
    const m = change(m0, [
      { op: 'set_number', name: 'base_setback', block: 'blk_b18_1', value: 2.5 },
      { op: 'set_number', name: 'stile_w', block: 'blk_b18_2', value: 2 },
    ])
    expectBox(part(m, 'Base front'), [0.25, 17.75], [0, 4], [20.75, 21.5])
    expect(part(m, 'Left base rail').dims.l).toBe(20)
    expect(cut(part(m, 'Top rail'))).toEqual(['Top rail', 14, 1.5, 0.75])
    expect(cut(part(m, 'Bottom'))).toEqual(cut(part(m0, 'Bottom')))
  })
})

describe("a cabinet's records refuse what doesn't belong", () => {
  const refusals = (m: Model, ops: unknown[]): string[] => {
    const checked = validateOps(ops, m)
    expect(checked.ok).toBe(false)
    return checked.errors
  }
  const AT_ORIGIN = { pos: [0, 0, 0], rot: [0, 0, 0] }
  const PANEL = {
    op: 'add_board',
    board: { id: 'brd_ffpanel', name: 'Panel', kind: 'panel', species: 'spc_black_cherry', dims: { l: 27, w: 15, t: 0.25 }, transform: AT_ORIGIN },
  }

  it("a face frame opening can't hold a panel", () => {
    const m = cabinet(B18, 'b18')
    const ff = faceFrameOf(m)
    const opening = ff.root.fill!.opening
    const errors = refusals(m, [PANEL, { op: 'set_block', block: { ...ff, root: { ...ff.root, fill: { kind: 'panel', board: 'brd_ffpanel', opening } } } }])
    expect(errors).toContain("A face frame opening can't hold a panel: give it a door, a drawer or nothing.")
  })

  it("a door's section holds a panel or glass, and a case's interior shelves or nothing", () => {
    const m = cabinet(B18, 'b18')
    const c = caseOf(m)
    const opening = c.root.fill!.opening
    expect(refusals(m, [PANEL, { op: 'set_block', block: { ...c, root: { ...c.root, fill: { kind: 'panel', board: 'brd_ffpanel', opening } } } }])).toContain(
      "The case's interior can't hold a panel: give it adjustable shelves or nothing.",
    )
    const door = build(makeFrameDoorOps(
      { name: 'Door', size: [15, 30, 0.75], species: 'spc_black_cherry', numbers: { stile_w: 2, top_rail_w: 2, bottom_rail_w: 2, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 }, joint: 'stub' },
      shop,
      seqIds('door'),
    ))
    const d = frameBlock(door)!
    expect(refusals(door, [{ op: 'set_block', block: { ...d, root: { ...d.root, fill: { kind: 'open', opening: d.root.fill!.opening } } } }])).toContain(
      "A door's section can't be left open: give it a panel or glass.",
    )
  })

  it('a block an opening holds is in the piece and sits in that block', () => {
    const m = cabinet(B18, 'b18')
    const ff = faceFrameOf(m)
    const opening = ff.root.fill!.opening
    const hinge = STARTER_HARDWARE.find((h) => h.what === 'hinge' && h.hinge)!
    const holding = (block: string): Block => ({ ...ff, root: { ...ff.root, fill: { kind: 'fixed', opening, block, fit: 'overlay' } } })
    expect(refusals(m, [{ op: 'set_block', block: holding('blk_gone') }])).toContain(
      "Face frame's opening holds a block (blk_gone) that isn't in the piece.",
    )
    // A slab sitting in the case, not in the face frame whose opening holds it.
    const front = { op: 'add_board', board: { id: 'brd_front', name: 'Door', species: 'spc_black_cherry', dims: { l: 16, w: 6, t: 0.75 }, transform: AT_ORIGIN } }
    const slab = { id: 'blk_front', type: 'slab', name: 'Fixed front', box: { kind: 'piece' }, parent: 'blk_b18_1', shares: null, parts: { slab: 'brd_front' }, renamed: [] }
    expect(refusals(m, [front, { op: 'set_block', block: slab }, { op: 'set_block', block: holding('blk_front') }])).toContain(
      "Fixed front fills an opening in Face frame, but sits in Case: a block in an opening sits in that opening's block.",
    )
    // In the face frame, it is accepted.
    change(m, [front, { op: 'set_block', block: { ...slab, parent: ff.id } }, { op: 'set_block', block: holding('blk_front') }])
    // A door fill parses with its hinge, and names its door.
    const fill = FillSchema.parse({ kind: 'door', opening, block: 'blk_door', fit: 'overlay', hinged: 'left', hinge })
    expect(fill).toMatchObject({ kind: 'door', block: 'blk_door', hinge: { what: 'hinge' } })
  })

  it("a block can't sit inside itself", () => {
    const m = cabinet(B18, 'b18')
    const c = caseOf(m)
    expect(refusals(m, [{ op: 'set_block', block: { ...c, parent: faceFrameOf(m).id } }])).toContain(
      "Case and Face frame sit inside each other: a block can't sit inside itself. Set one of them in the piece.",
    )
    expect(refusals(m, [{ op: 'set_block', block: { ...c, parent: c.id } }])).toContain(
      'Case sits inside itself: a block can\'t sit inside itself. Set it in the piece.',
    )
  })

  it('every part the case names is in the piece', () => {
    const m = cabinet(B18, 'b18')
    expect(refusals(m, [{ op: 'remove_board', id: part(m, 'Nailer').id }])).toContain(
      'Nailer is part of the case: pick the case and change it there.',
    )
  })
})

describe("the new records' shapes", () => {
  it('a frame is a door unless it says so; a case lists its base and supports', () => {
    const m = cabinet(B18, 'b18')
    const ff = faceFrameOf(m)
    const { use: _use, ...stored } = ff
    expect(BlockSchema.parse({ ...stored, parent: null })).toMatchObject({ use: 'door' })
    const { parts, ...c } = caseOf(m)
    const { base: _b, supports: _s, ...fixed } = parts
    expect(BlockSchema.parse({ ...c, parts: fixed })).toMatchObject({ parts: { base: [], supports: [] } })
  })

  it("each fill parses: open, door, pair, drawer, fixed and shelves", () => {
    const hinge = STARTER_HARDWARE.find((h) => h.hinge)!
    const slide = STARTER_HARDWARE.find((h) => h.slide)!
    const opening = 'opn_x'
    const fills = [
      { kind: 'open', opening },
      { kind: 'door', opening, block: 'blk_a', fit: 'inset', hinged: 'right', hinge },
      { kind: 'pair', opening, blocks: ['blk_a', 'blk_b'], fit: 'overlay', hinge },
      { kind: 'drawer', opening, front: 'blk_f', box: 'blk_b', fit: 'overlay', attached: 'applied', slide },
      { kind: 'fixed', opening, block: 'blk_a', fit: 'overlay' },
      { kind: 'shelves', opening, boards: ['brd_a', 'brd_b'] },
    ]
    for (const f of fills) expect(FillSchema.parse(f)).toEqual(f)
    expect(FillSchema.safeParse({ kind: 'pair', opening, blocks: ['blk_a'], fit: 'overlay', hinge }).success).toBe(false)
    expect(FillSchema.safeParse({ kind: 'door', opening, block: 'brd_a', fit: 'overlay', hinged: 'left', hinge }).success).toBe(false)
  })
})
