import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  StarterRefused,
  applyOps,
  blockBoards,
  blockRefusals,
  boxesOf,
  buildStarter,
  buildStarterPieces,
  builtInSources,
  frameBlock,
  generateCutlist,
  makeEmptyModel,
  recomputeWarnings,
  resolveOpenings,
  validateOps,
  withNames,
  worldAABB,
} from '../../index.js'
import type { Block, Board, CaseBlock, Fill, FrameBlock, Model, Op, Section } from '../../index.js'
import { sectionPlaces } from '../blocks/frame.js'
import { inWords, runStarter, type StarterSpec } from '../starters/build.js'
import { OPTS } from '../blocks/__tests__/helpers.js'
import { isHinge } from '../hardware.js'
import { MAX_BOARDS, boardLimit } from '../repeat.js'

// The Doors shelf (build 1, Task 11): nine starter doors, each made by running the layout edits on
// an empty model, so each carries a block record and the edits that made it are the ones Brian
// uses. (The golden test for the pocket door is rules/__tests__/door.golden.test.ts.) The Cases
// shelf (build 2a, Task 14) follows it: five cabinets, made the same way from How I build.

const NAMES = [
  'Three-panel door',
  'Shaker cabinet door',
  'Two panels side by side',
  'Four-panel door',
  'Five-panel door',
  'Six-panel door',
  'Two over one',
  'Glass over panel',
  'Slab door',
]
const KEYS = ['three_panel', 'shaker', 'two_side', 'four_panel', 'five_panel', 'six_panel', 'two_over_one', 'glass_over_panel', 'slab']

// Everything on the shelves: the nine doors, then the five cabinets.
const everything = buildStarterPieces()
const starters = everything.filter((p) => p.shelf === 'doors')
const byKey = (key: string): Model => {
  const s = starters.find((p) => p.key === key)
  if (!s) throw new Error(`no starter ${key}`)
  return s.doc
}
const frameOf = (m: Model): FrameBlock => {
  const b = frameBlock(m)
  if (!b) throw new Error(`${m.name} has no frame block`)
  return b
}
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
// A board's middle, from the door's bottom left corner: [across, up].
const centre = (b: Board): [number, number] => {
  const box = worldAABB(b)
  return [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2]
}
// What fills the sections that aren't split, by kind.
const fills = (m: Model, kind: 'panel' | 'glass'): number =>
  sectionPlaces(frameOf(m)).filter((p) => p.section.fill?.kind === kind).length

describe('the starter doors', () => {
  it('nine starters, in this order, each without refusals or rule errors', () => {
    expect(starters.map((s) => s.name)).toEqual(NAMES)
    expect(starters.map((s) => s.key)).toEqual(KEYS)
    for (const s of starters) {
      expect(s.shelf).toBe('doors')
      expect(s.doc.name).toBe(s.name)
      expect(s.doc.doc_version).toBe(3)
      expect(s.doc.piece?.from).toBeNull()
      // Stored as the server would store it: evaluating again, and judging an empty batch, finds nothing.
      expect(applyOps(s.doc, []).rule_errors).toEqual([])
      const checked = validateOps([], s.doc)
      expect(checked.errors).toEqual([])
      expect(checked.rule_errors).toEqual([])
      // The block agrees with the boards (judged as if the whole door were one batch: an empty batch
      // would find nothing new in a model that already has it).
      expect(blockRefusals(makeEmptyModel('mdl_none', 'None'), s.doc)).toEqual([])
      const codes = recomputeWarnings(s.doc).map((w) => w.code)
      expect(codes, s.name).not.toContain('UNRESOLVED_COLLISION')
      expect(codes, s.name).not.toContain('JOINT_PRECONDITION_FAILED')
      // The cut list and the drawing's numbers are all numbers.
      for (const b of s.doc.boards) expect(Object.values(b.dims).every(Number.isFinite), `${s.name}: ${b.id}`).toBe(true)
      expect(generateCutlist(s.doc, OPTS).rows.length, s.name).toBeGreaterThan(0)
    }
  })

  it('each has a block (frame or slab)', () => {
    for (const s of starters) {
      expect(s.doc.blocks, s.name).toHaveLength(1)
      expect(s.doc.blocks[0].type, s.name).toBe(s.key === 'slab' ? 'slab' : 'frame')
      expect(s.doc.blocks[0].name, s.name).toBe(s.name)
      // Every part the block names is a board of the model.
      for (const id of Object.values(s.doc.blocks[0].parts)) expect(s.doc.boards.some((b) => b.id === id)).toBe(true)
    }
  })

  it('panel counts: 3,1,2,4,5,6,3,2 (glass over panel = 1 panel + 1 glass), slab 0', () => {
    const counts = starters.map((s) => (s.key === 'slab' ? 0 : fills(s.doc, 'panel') + fills(s.doc, 'glass')))
    expect(counts).toEqual([3, 1, 2, 4, 5, 6, 3, 2, 0])
    const glass = byKey('glass_over_panel')
    expect([fills(glass, 'panel'), fills(glass, 'glass')]).toEqual([1, 1])
    // A filled section holds a board: panels are the panel-kind boards, glass is its own.
    const six = byKey('six_panel')
    expect(six.boards.filter((b) => b.kind === 'panel')).toHaveLength(6)
  })

  it('six-panel lock rail centre at 36', () => {
    const m = byKey('six_panel')
    expect(m.piece?.size).toEqual([36, 80, 1.75])
    const root = frameOf(m).root
    expect(root.split).toMatchObject({ dir: 'rails', spacing: { kind: 'set' } })
    const lock = board(m, root.split!.dividers[0])
    expect(lock.name).toBe('Lock rail')
    expect(lock.dims.w).toBe(8)
    expect(centre(lock)[1]).toBeCloseTo(36, 9)

    // The frieze rail is its own split in the upper section, 4 1/2″ wide, centred 60″ up.
    const upper = root.split!.sections[1]
    expect(upper.split).toMatchObject({ dir: 'rails', spacing: { kind: 'set' } })
    const frieze = board(m, upper.split!.dividers[0])
    expect(frieze.dims.w).toBe(4.5)
    expect(centre(frieze)[1]).toBeCloseTo(60, 9)
    const width = m.piece!.numbers.find((n) => n.name === upper.split!.width)!
    expect(width).toMatchObject({ value: 4.5, follows: false })

    // A mullion in every row, in the middle of the door.
    const rows = [root.split!.sections[0], upper.split!.sections[0], upper.split!.sections[1]]
    for (const row of rows) {
      expect(row.split).toMatchObject({ dir: 'mullions' })
      expect(row.split!.dividers).toHaveLength(1)
      expect(centre(board(m, row.split!.dividers[0]))[0]).toBeCloseTo(18, 9)
    }
  })

  it('the pocket door keeps its golden numbers: rails 5, 10, 5 and 5, tenons 3 × 1/2', () => {
    const m = byKey('three_panel')
    const names = m.piece!.numbers.map((n) => n.name)
    expect(names).not.toContain('mid_rails')
    const num = (name: string) => m.piece!.numbers.find((n) => n.name === name)!
    expect(num('mid_rail_w')).toMatchObject({ value: 5, source: 'piece' })
    expect(num('tenon_len')).toMatchObject({ value: 3, follows: true, source: 'how_i_build' })
    expect(num('tenon_t')).toMatchObject({ value: 0.5, source: 'piece' })
    expect(frameOf(m).root.split).toMatchObject({ dir: 'rails', width: 'mid_rail_w' })
    expect(frameOf(m).root.split!.dividers).toHaveLength(2)
  })

  it('the passage doors take their tenons from How I build; only the pocket door pins its own', () => {
    const rule = (m: Model, name: string) => m.piece!.numbers.find((n) => n.name === name)!
    for (const key of ['four_panel', 'five_panel', 'six_panel']) {
      const m = byKey(key)
      expect(rule(m, 'tenon_len'), key).toMatchObject({ follows: true, source: 'how_i_build' })
      expect(rule(m, 'tenon_t'), key).toMatchObject({ value: 0.5625, follows: true, source: 'how_i_build' }) // 1/3 of 1 3/4″, to 1/16″
    }
    // A shop whose tenons are a quarter of the stock changes the new starters, not the golden door.
    const thin = buildStarterPieces({ ...SHOP_DEFAULTS, joints: { ...SHOP_DEFAULTS.joints, tenon_t_fraction: 0.25 } })
    const tenonT = (key: string) => rule(thin.find((s) => s.key === key)!.doc, 'tenon_t').value
    expect(tenonT('four_panel')).toBe(0.4375)
    expect(tenonT('six_panel')).toBe(0.4375)
    expect(tenonT('three_panel')).toBe(0.5)
    expect(rule(byKey('three_panel'), 'tenon_t')).toMatchObject({ value: 0.5, source: 'piece' })
  })

  it('four and five panels: the matched mullions share a width, the middle rails follow theirs', () => {
    const four = byKey('four_panel')
    const root = frameOf(four).root.split!
    expect(root).toMatchObject({ dir: 'rails', width: 'mid_rail_w' })
    expect(root.dividers).toHaveLength(1)
    const [lower, upper] = root.sections
    expect(lower.split).toMatchObject({ dir: 'mullions', width: 'div_w_1' })
    expect(upper.split).toMatchObject({ dir: 'mullions', width: 'div_w_1' }) // "the same in the other panel"

    const five = byKey('five_panel')
    expect(frameOf(five).root.split!.dividers).toHaveLength(4)
    expect(five.piece!.numbers.find((n) => n.name === 'mid_rail_w')?.value).toBe(4)
    expect(five.piece!.size).toEqual([32, 80, 1.75])

    const two = frameOf(byKey('two_side')).root.split!
    expect(two).toMatchObject({ dir: 'mullions' })
    expect(two.dividers).toHaveLength(1)
  })

  it('the layouts hold their openings: two over one and glass over panel', () => {
    const over = frameOf(byKey('two_over_one')).root.split!
    expect(over.dir).toBe('rails')
    expect(over.sections[0].fill?.kind).toBe('panel')
    expect(over.sections[1].split).toMatchObject({ dir: 'mullions' })
    expect(over.sections[1].split!.dividers).toHaveLength(1)

    const m = byKey('glass_over_panel')
    expect(m.piece?.size).toEqual([15, 36, 0.75])
    const split = frameOf(m).root.split!
    expect(split.spacing.kind).toBe('set')
    expect(centre(board(m, split.dividers[0]))[1]).toBeCloseTo(10, 9)
    expect(split.sections[0].fill?.kind).toBe('panel')
    expect(split.sections[1].fill).toMatchObject({ kind: 'glass', held: 'rout_after' })
  })

  it('ids are stable between builds', () => {
    const again = buildStarterPieces()
    // Whole documents, but for the times the engine stamps on a new model.
    const settled = (m: Model): Model => ({ ...m, meta: { ...m.meta, created_at: '', updated_at: '' } })
    expect(again.map((s) => settled(s.doc))).toEqual(everything.map((s) => settled(s.doc)))
  })

  it('takes the shop defaults it is given', () => {
    const wide = buildStarterPieces({ ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, mullion_w: 3 } })
    const num = (m: Model, name: string) => m.piece!.numbers.find((n) => n.name === name)!.value
    const two = (list: typeof wide) => list.find((s) => s.key === 'two_side')!.doc
    expect(num(two(wide), 'div_w_1')).toBe(3)
    expect(num(two(starters), 'div_w_1')).toBe(2.25) // the shop's mullion is the stile's
  })
})

// ── The Cases shelf (build 2a, Task 14) ──────────────────────────────────────

const shop = SHOP_DEFAULTS
const sources = builtInSources(shop)
const cabinets = everything.filter((p) => p.shelf === 'cases')
const CABINETS: [key: string, id: string, name: string, size: [number, number, number]][] = [
  ['base_drawer_door', 'mdl_base_drawer_door', 'Base cabinet, drawer over door', [18, 34.5, 24]],
  ['base_drawers_pair', 'mdl_base_drawers_pair', 'Base cabinet, two drawers over a pair', [36, 34.5, 24]],
  ['drawer_bank', 'mdl_drawer_bank', 'Drawer bank, four drawers', [18, 34.5, 24]],
  ['sink_base', 'mdl_sink_base', 'Sink base, fixed front over a pair', [36, 34.5, 24]],
  ['wall_pair', 'mdl_wall_pair', 'Wall cabinet, a pair and two shelves', [30, 30, 12]],
]
const cabinet = (key: string): Model => {
  const s = cabinets.find((p) => p.key === key)
  if (!s) throw new Error(`no cabinet ${key}`)
  return s.doc
}
const caseOf = (m: Model): CaseBlock => {
  const b = (m.blocks ?? []).find((x): x is CaseBlock => x.type === 'case')
  if (!b) throw new Error(`${m.name} has no case block`)
  return b
}
const faceFrameOf = (m: Model): FrameBlock => {
  const b = (m.blocks ?? []).find((x): x is FrameBlock => x.type === 'frame' && x.use === 'face_frame')
  if (!b) throw new Error(`${m.name} has no face frame block`)
  return b
}
const blockOf = (m: Model, id: string): Block => {
  const b = (m.blocks ?? []).find((x) => x.id === id)
  if (!b) throw new Error(`no block ${id}`)
  return b
}
// The sections that aren't split, in the order the layout lists them: bottom up, then left to right.
const leaves = (s: Section): Section[] => (s.split ? s.split.sections.flatMap(leaves) : [s])
// What fills each of the face frame's openings, in that order.
const fillsOf = (m: Model): Fill[] => leaves(faceFrameOf(m).root).map((s) => s.fill!)
// The opening a fill names, as the rules resolve it: its width and height, and where its bottom is.
function opening(m: Model, fill: Fill): { w: number; h: number; y: number } {
  const o = resolveOpenings(m, boxesOf(m)).openings.find((x) => x.id === fill.opening)
  if (!o) throw new Error(`no opening ${fill.opening}`)
  return { w: o.max[0] - o.min[0], h: o.max[1] - o.min[1], y: o.min[1] }
}
// A block's box: [x min, x max], [y min, y max], [z min, z max].
function boxOf(m: Model, id: string): [number, number][] {
  const box = boxesOf(m)(id)
  if (!box) throw new Error(`no box for ${id}`)
  return [0, 1, 2].map((i): [number, number] => [box.min[i], box.max[i]])
}
function expectBox(m: Model, id: string, x: [number, number], y: [number, number], z: [number, number]): void {
  boxOf(m, id).forEach(([lo, hi], i) => {
    expect(lo, `${blockOf(m, id).name} min ${'xyz'[i]}`).toBeCloseTo([x, y, z][i][0], 9)
    expect(hi, `${blockOf(m, id).name} max ${'xyz'[i]}`).toBeCloseTo([x, y, z][i][1], 9)
  })
}
const sizeOf = (m: Model, id: string): number[] => boxOf(m, id).map(([lo, hi]) => hi - lo)
const near = (got: number[], want: number[]): void => {
  expect(got).toHaveLength(want.length)
  got.forEach((v, i) => expect(v, `#${i} of ${want}`).toBeCloseTo(want[i], 9))
}
const named = (m: Model, name: string): Board[] => m.boards.filter((b) => b.name === name)
const boardById = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
// What the fill of an opening put on the drawing: the drawer's box and its front, a door's block.
const drawerOf = (fill: Fill): Extract<Fill, { kind: 'drawer' }> => {
  if (fill.kind !== 'drawer') throw new Error(`not a drawer: ${fill.kind}`)
  return fill
}
const pairOf = (fill: Fill): Extract<Fill, { kind: 'pair' }> => {
  if (fill.kind !== 'pair') throw new Error(`not a pair: ${fill.kind}`)
  return fill
}
// The times the engine stamps on a new model, taken out so two builds compare.
const unstamped = (m: Model): Model => ({ ...m, meta: { ...m.meta, created_at: '', updated_at: '' } })

describe('the starter cabinets', () => {
  it('the five cabinets build with nothing refused, at their sizes', () => {
    // Nine doors, then five cabinets, in the order of the shelves.
    expect(everything.map((s) => s.shelf)).toEqual([...Array(9).fill('doors'), ...Array(5).fill('cases')])
    expect(cabinets.map((s) => [s.key, s.doc.id, s.name, s.doc.piece?.size])).toEqual(CABINETS.map(([key, id, name, size]) => [key, id, name, size]))
    for (const s of cabinets) {
      expect(s.doc.name, s.name).toBe(s.name)
      expect(s.doc.doc_version).toBe(3)
      expect(s.doc.piece?.from).toBeNull()
      // Stored as the server would store it: evaluating again, and judging an empty batch, finds nothing.
      expect(applyOps(s.doc, []).rule_errors, s.name).toEqual([])
      const checked = validateOps([], s.doc)
      expect(checked.errors, s.name).toEqual([])
      expect(checked.rule_errors, s.name).toEqual([])
      expect(blockRefusals(makeEmptyModel('mdl_none', 'None'), s.doc), s.name).toEqual([])
      // No warning of any kind: no part overlaps another with no joint between them, and no joint is
      // out of its rules (B36's slide support starts at the nailer's front face and is screwed to it).
      expect(recomputeWarnings(s.doc), s.name).toEqual([])
      for (const b of s.doc.boards) expect(Object.values(b.dims).every(Number.isFinite), `${s.name}: ${b.id}`).toBe(true)
      expect(generateCutlist(s.doc, OPTS).rows.length, s.name).toBeGreaterThan(0)
      // Every block of the piece is named for what it is: the cut list takes its group's name from it.
      expect(caseOf(s.doc).name).toBe('Case')
      expect(faceFrameOf(s.doc).name).toBe('Face frame')
    }

    // B18: a drawer over a door, the drawer opening 15 × 5 (y 28–33), the door's 15 × 21 (y 5.5–26.5).
    const b18 = cabinet('base_drawer_door')
    const [door, drawer] = fillsOf(b18)
    if (door.kind !== 'door') throw new Error(`not a door: ${door.kind}`)
    expect(door.hinged).toBe('left')
    near(Object.values(opening(b18, drawer)), [15, 5, 28])
    near(Object.values(opening(b18, door)), [15, 21, 5.5])
    expectBox(b18, door.block, [1, 17], [5, 27], [24, 24.75])
    expectBox(b18, drawerOf(drawer).front, [1, 17], [27.5, 33.5], [24, 24.75])
    expectBox(b18, drawerOf(drawer).box, [2, 16], [28.5, 32.5], [2, 24]) // as deep as the 22″ slide
    expect(blockOf(b18, door.block).name).toBe('Door, lower')
    expect(blockOf(b18, drawerOf(drawer).front).name).toBe('Drawer front, upper')
    expect(blockOf(b18, drawerOf(drawer).box).name).toBe('Drawer box, upper')
    // The door's hinges are on it (placed by its block), two of them, and the case is B18's.
    const hinges = b18.hardware.filter((h) => h.placed_by === door.block)
    expect(hinges).toHaveLength(2)
    expect(hinges.every((h) => blockBoards(blockOf(b18, door.block)).includes(h.on))).toBe(true)
    const left = named(b18, 'Left side')[0]
    expect([left.dims.l, left.dims.w, left.dims.t]).toEqual([30.5, 23.25, 0.75])

    // W3030: a pair in the 27 × 27 opening, each door 13 15/16 × 28, and two shelves 27 7/8 × 10.
    const w = cabinet('wall_pair')
    const [wallPair] = fillsOf(w)
    const [wallLeft, wallRight] = pairOf(wallPair).blocks
    expect(boardById(w, faceFrameOf(w).parts.stile_l).dims.l).toBe(30)
    expectBox(w, faceFrameOf(w).id, [0, 30], [0, 30], [11.25, 12])
    near(Object.values(opening(w, wallPair)), [27, 27, 1.5])
    expectBox(w, wallLeft, [1, 14.9375], [1, 29], [12, 12.75])
    expectBox(w, wallRight, [15.0625, 29], [1, 29], [12, 12.75])
    near(sizeOf(w, wallLeft).slice(0, 2), [13.9375, 28])
    const shelves = named(w, 'Adjustable shelf')
    expect(shelves.map((b) => [b.dims.l, b.dims.w, b.dims.t])).toEqual([[27.875, 10, 0.75], [27.875, 10, 0.75]])
    const rise = shelves.map((b) => [worldAABB(b).min[1], worldAABB(b).max[1]]).sort(([p], [q]) => p - q)
    near(rise[0], [10.25, 11])
    near(rise[1], [19.75, 20.5])

    // B36: two drawers over a pair; the mullion between the drawers at x 17.25–18.75, one slide
    // support behind it, and each box 14 3/4 wide in its 15 3/4 opening. The support starts at the
    // nailer's front face, so it is 22 1/4 long, and screwed to the nailer.
    const b36 = cabinet('base_drawers_pair')
    const [pair, drawerL, drawerR] = fillsOf(b36)
    for (const d of [drawerL, drawerR]) {
      near([opening(b36, d).w, sizeOf(b36, drawerOf(d).box)[0]], [15.75, 14.75])
    }
    const mullion = faceFrameOf(b36).root.split!.sections[1].split!.dividers[0]
    near([worldAABB(boardById(b36, mullion)).min[0], worldAABB(boardById(b36, mullion)).max[0]], [17.25, 18.75])
    const [support, ...more] = caseOf(b36).parts.supports
    expect(more).toEqual([])
    const supportBoard = boardById(b36, support.board)
    expect([supportBoard.name, supportBoard.dims.l, supportBoard.dims.w, supportBoard.dims.t]).toEqual(['Slide support', 22.25, 3, 1.5])
    expect(support.mullion).toBe(mullion)
    const nailer = boardById(b36, caseOf(b36).parts.nailer!)
    expect(worldAABB(supportBoard).min[2]).toBeCloseTo(worldAABB(nailer).max[2], 9)
    expect(b36.joints.filter((j) => j.a === supportBoard.id || j.b === supportBoard.id)).toMatchObject([
      { type: 'butt', a: nailer.id, b: supportBoard.id, params: { fastener: 'screw' } },
    ])
    for (const door of pairOf(pair).blocks) near(sizeOf(b36, door).slice(0, 2), [16.9375, 22])

    // DB18: three rails with a step of 1″, from the top: 4 1/4, 5 1/4, 6 1/4 and 7 1/4, a drawer in each.
    const bank = cabinet('drawer_bank')
    const rows = fillsOf(bank)
    expect(rows.map((f) => f.kind)).toEqual(['drawer', 'drawer', 'drawer', 'drawer'])
    near(rows.map((f) => opening(bank, f).h).reverse(), [4.25, 5.25, 6.25, 7.25])

    // The sink base: a fixed front over a pair.
    expect(fillsOf(cabinet('sink_base')).map((f) => f.kind)).toEqual(['pair', 'fixed'])
  })

  it('each cabinet stays within the board limit', () => {
    expect(cabinets).toHaveLength(5)
    for (const s of cabinets) {
      expect(s.doc.boards.length, s.name).toBeLessThanOrEqual(MAX_BOARDS)
      expect(boardLimit(s.doc), s.name).toBeNull()
      expect(validateOps([], s.doc).rule_errors.map((e) => e.code), s.name).not.toContain('RULE_TOO_MANY_BOARDS')
    }
  })

  it('has its hinges, supports, spacers, glue-up and names in the stored document: withNames finds nothing to add', () => {
    for (const s of cabinets) expect(withNames(s.doc, []), s.name).toEqual([])
    // And they are there: the hinges of every door, the spacers of every drawer.
    const hinged = (key: string): number => cabinet(key).hardware.filter((h) => isHinge(h.type)).length
    expect([hinged('base_drawer_door'), hinged('base_drawers_pair'), hinged('sink_base'), hinged('wall_pair')]).toEqual([2, 4, 4, 4])
    expect(hinged('drawer_bank')).toBe(0)
    const bank = cabinet('drawer_bank')
    for (const f of fillsOf(bank)) {
      const box = blockOf(bank, drawerOf(f).box)
      if (box.type !== 'drawer_box') throw new Error('not a drawer box')
      expect(box.parts.spacers).toHaveLength(2)
    }
  })

  it("takes its wood from the source door's lead board, not from a fixed one", () => {
    const oak = (door: Model): Model => ({ ...door, boards: door.boards.map((b) => (b.kind === 'glass' ? b : { ...b, species: 'spc_white_oak' })) })
    const woodsOf = (m: Model): string[] => {
      const face = blockBoards(faceFrameOf(m))
      const fronts = fillsOf(m).flatMap((f) => (f.kind === 'drawer' ? [f.front] : f.kind === 'pair' ? f.blocks : f.kind === 'door' || f.kind === 'fixed' ? [f.block] : []))
      const own = [...face, ...fronts.flatMap((id) => blockBoards(blockOf(m, id)))]
      return [...new Set(own.map((id) => boardById(m, id).species))]
    }
    for (const s of cabinets) expect(woodsOf(s.doc), s.name).toEqual(['spc_black_cherry'])
    for (const key of ['base_drawer_door', 'sink_base']) {
      expect(woodsOf(buildStarter(key, shop, { ...sources, door: oak(sources.door) }).doc), key).toEqual(['spc_white_oak'])
    }
  })

  it('a cabinet started with an undermount slide in How I build uses it', () => {
    const under = STARTER_HARDWARE.find((h) => h.key === 'slide_under')!
    const widths = (m: Model): number[] => fillsOf(m).map((f) => sizeOf(m, drawerOf(f).box)[0])
    near(widths(buildStarter('drawer_bank', shop, { ...sources, slide: under }).doc), [14.375, 14.375, 14.375, 14.375])
    near(widths(cabinet('drawer_bank')), [14, 14, 14, 14]) // the side-mount slide, 1/2″ each side
  })

  it('a door starter follows How I build', () => {
    const half = { ...shop, joints: { ...shop.joints, tenon_len_fraction: 0.5 } }
    const tenon = (m: Model) => ({ len: m.piece!.numbers.find((n) => n.name === 'tenon_len')!.value, stile: m.piece!.numbers.find((n) => n.name === 'stile_w')!.value })
    const mine = tenon(buildStarter('three_panel', half, sources).doc)
    expect(mine.len).toBe(0.5 * mine.stile)
    expect(mine.len).toBe(2.5)
    const usual = tenon(buildStarter('three_panel', shop, sources).doc)
    expect(usual.len).toBe(3) // the pocket door's golden 3″: 0.6 of its 5″ stile
  })

  it('a starter How I build makes impossible to build is refused with the engine\'s reason, apart from the hint to the developer', () => {
    const refusal = (build: () => unknown): StarterRefused => {
      try {
        build()
      } catch (e) {
        expect(e).toBeInstanceOf(StarterRefused)
        return e as StarterRefused
      }
      throw new Error('the starter was built')
    }
    // Sides so thick the back has no room between them.
    const thick = { ...shop, cases: { ...shop.cases, stock_t: 9 } }
    const sides = refusal(() => buildStarter('drawer_bank', thick, sources))
    expect(sides.starter).toBe('Drawer bank, four drawers')
    expect(sides.reason).toContain('Back has no room between')
    // A slide none of whose lengths fits the cabinet.
    const long = { ...sources, slide: { ...sources.slide, slide: { ...sources.slide.slide!, lengths: [30] } } }
    const slide = refusal(() => buildStarter('base_drawer_door', shop, long))
    expect(slide.starter).toBe('Base cabinet, drawer over door')
    expect(slide.reason).toContain('has no length that fits')
    expect(slide.reason).toContain('the shortest is 30″')

    for (const r of [sides, slide]) {
      // The reason is the rules' own words: no code, no hint, no file.
      expect(r.reason).not.toMatch(/RULE_|Fix that step|core\/src|\.ts/)
      // The message keeps the hint for whoever is fixing the starter.
      expect(r.message).toContain(`The starter "${r.starter}" can't be built: ${r.reason}`)
      expect(r.message).toContain('Fix that step in core/src/rules/starters/cabinets.ts')
    }
  })

  it('a joint the rules turn down is refused in the rules\' words, with no op or code, and the same refusal said once', () => {
    // Tenons a third as long as a 1½″ stile is wide are 0.438″ in the stile: under the half inch a mortise and tenon needs.
    const short = { ...shop, cases: { ...shop.cases, ff_joint: 'mt' as const }, joints: { ...shop.joints, tenon_len_fraction: 0.3 } }
    const refusal = (key: string, from: typeof shop): StarterRefused => {
      try {
        buildStarter(key, from, builtInSources(from))
      } catch (e) {
        expect(e).toBeInstanceOf(StarterRefused)
        return e as StarterRefused
      }
      throw new Error(`${key} was built`)
    }
    const noDeveloperWords = /ops\[|\(add_joint\)|\(\w+_\w+\):|RULE_/
    // The sentences a reason is made of, one to a refusal: each names the parts it is about.
    const engagements = (reason: string): string[] => [...reason.matchAll(/(\S[\w ]*?) engages ([\w ]+?) by only/g)].map((m) => m[0])
    for (const s of cabinets) {
      const r = refusal(s.key, short)
      expect(r.starter, s.key).toBe(s.name)
      expect(r.reason, s.key).not.toMatch(noDeveloperWords)
      expect(r.reason, s.key).toContain('Top rail engages Left stile by only 0.438')
      const said = engagements(r.reason)
      expect(new Set(said).size, s.key).toBe(said.length)
    }
    // A door says its four the same way: the stile is 5″ wide, a twentieth of it is a quarter inch.
    const stub = refusal('three_panel', { ...shop, joints: { ...shop.joints, tenon_len_fraction: 0.05 } })
    expect(stub.starter).toBe('Three-panel door')
    expect(stub.reason).not.toMatch(noDeveloperWords)
    expect(stub.reason).toMatch(/engages .+ by only/)
    // A door or a cabinet has four of these: all four are told.
    expect(stub.reason).not.toMatch(/more like/)
    expect(engagements(stub.reason)).toHaveLength(4)
  })

  it('the engine\'s refusals as sentences: the place in the batch and the rule\'s code taken off, each said once, a long list cut short', () => {
    const told = (...errors: string[]) => inWords(errors)
    // What the engine's own prefixes look like: a rule, a joint's precondition, an op's references.
    expect(told('RULE_NO_LENGTH_FITS: Slide has no length that fits.')).toBe('Slide has no length that fits.')
    expect(told('ops[51] (add_joint): Top rail engages Left stile by only 0.438".')).toBe('Top rail engages Left stile by only 0.438".')
    expect(told('ops[3] (add_board): RULE_X: Back has no room between the sides')).toBe('Back has no room between the sides.')
    // The same refusal from two ops is one sentence; different ones (other parts) are each kept, in order.
    expect(told('ops[1] (add_joint): A.', 'ops[2] (add_joint): B.', 'ops[3] (add_joint): A.')).toBe('A. B.')
    // Four are told in full; more than four are cut at three, with how many more there were.
    expect(told('a.', 'b.', 'c.', 'd.')).toBe('a. b. c. d.')
    expect(told('a.', 'b.', 'c.', 'd.', 'e.')).toBe('a. b. c. And 2 more like them.')
    expect(told(...'abcdefghij'.split('').map((c, i) => `ops[${i}] (add_joint): Part ${c} is short.`))).toBe(
      'Part a is short. Part b is short. Part c is short. And 7 more like them.',
    )
  })

  it('an op the starter itself wrote wrong is a fault in the starter, not a refusal of How I build', () => {
    const wrong: StarterSpec = {
      key: 'wrong',
      id: 'wrong',
      name: 'A starter with a malformed step',
      file: 'wrong.ts',
      build: (b) => b.apply([{ op: 'add_board' }] as unknown as Op[]),
    }
    let thrown: unknown
    try {
      runStarter(wrong, shop)
    } catch (e) {
      thrown = e
    }
    expect(thrown).toBeInstanceOf(Error)
    expect(thrown).not.toBeInstanceOf(StarterRefused)
    // The hint stays: it is the developer who reads this.
    expect((thrown as Error).message).toContain('ops[0]')
    expect((thrown as Error).message).toContain('Fix that step in core/src/rules/starters/wrong.ts')
  })

  it('buildStarter gives what buildStarterPieces holds', () => {
    for (const piece of everything) {
      const one = buildStarter(piece.key, shop, sources)
      expect({ ...one, doc: unstamped(one.doc) }, piece.key).toEqual({ ...piece, doc: unstamped(piece.doc) })
    }
    expect(() => buildStarter('nothing_like_it', shop, sources)).toThrow(/nothing_like_it/)
    // Made from the shop it is given: a cabinet's back, base and joints are How I build's.
    const full = { ...shop, cases: { ...shop.cases, back: 'full' as const } }
    expect(caseOf(buildStarter('wall_pair', full, sources).doc).choices.back).toBe('full')
    expect(caseOf(cabinet('wall_pair')).choices.back).toBe('inset')
  })
})
