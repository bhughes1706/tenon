import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  applyOps,
  blockRefusals,
  buildStarterPieces,
  frameBlock,
  generateCutlist,
  makeEmptyModel,
  recomputeWarnings,
  validateOps,
  worldAABB,
} from '../../index.js'
import type { Board, FrameBlock, Model } from '../../index.js'
import { sectionPlaces } from '../blocks/frame.js'
import { OPTS } from '../blocks/__tests__/helpers.js'

// The Doors shelf (build 1, Task 11): nine starter doors, each made by running the layout edits on
// an empty model, so each carries a block record and the edits that made it are the ones Brian
// uses. (The golden test for the pocket door is rules/__tests__/door.golden.test.ts.)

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

const starters = buildStarterPieces()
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
    expect(again.map((s) => settled(s.doc))).toEqual(starters.map((s) => settled(s.doc)))
  })

  it('takes the shop defaults it is given', () => {
    const wide = buildStarterPieces({ ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, mullion_w: 3 } })
    const num = (m: Model, name: string) => m.piece!.numbers.find((n) => n.name === name)!.value
    const two = (list: typeof wide) => list.find((s) => s.key === 'two_side')!.doc
    expect(num(two(wide), 'div_w_1')).toBe(3)
    expect(num(two(starters), 'div_w_1')).toBe(2.25) // the shop's mullion is the stile's
  })
})
