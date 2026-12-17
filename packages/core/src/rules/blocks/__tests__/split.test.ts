import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  dividerTenonRule,
  evaluateRules,
  fitPanel,
  frameBlock,
  generateCutlist,
  oldStarters,
  makeFrameDoorOps,
  removeSplit,
  setSplitCount,
  seqIds,
  splitSection,
  splitTenonOps,
  upgradeDoc,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { Board, FrameBlock, FrameDoorSpec, IdMaker, Model, Op, Section } from '../../../index.js'
import { THREE_PANEL_DOOR_OPS } from '../legacy/threePanelDoor.js'
import { OPTS, build, change, fillBoard, roundTrip } from './helpers.js'

// Splitting a section (build 1, Task 7; door design §5.3-5.5): any panel of a door takes N middle
// rails or mullions, the count changes, the split comes out again. Each edit is one batch of
// ordinary ops and a set_block, validated as the screen sends it, and undone exactly.

const SHAKER: FrameDoorSpec = {
  name: 'Shaker cabinet door',
  size: [15, 30, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}

// Brian's pocket door as one panel, with the golden door's middle rail width and tenon thickness.
const POCKET: FrameDoorSpec = {
  name: 'Three-panel door',
  size: [42, 80, 1.75],
  species: 'spc_white_oak',
  numbers: { stile_w: 5, top_rail_w: 5, bottom_rail_w: 10, mid_rail_w: 5, panel_t: 0.5, groove_d: 0.5, groove_w: 0.5, tenon_t: 0.5 },
  joint: 'mt',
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
const numberNames = (m: Model): string[] => (m.piece?.numbers ?? []).map((n) => n.name)
const centre = (b: Board, axis: 0 | 1): number => {
  const box = worldAABB(b)
  return (box.min[axis] + box.max[axis]) / 2
}
// The section at a path of child indexes from the root.
const sectionAt = (m: Model, ...path: number[]): Section => path.reduce<Section>((s, k) => s.split!.sections[k], blockOf(m).root)
// The cut list as rows to compare between two doors: everything but the ids of the boards in each.
const rows = (m: Model) => generateCutlist(m, OPTS).rows.map(({ boardIds: _ids, ...row }) => row)
const jointsOf = (m: Model, id: string) => m.joints.filter((j) => j.b === id)
const mt = (j: Model['joints'][number]) => {
  if (j.type !== 'mortise_tenon') throw new Error(`${j.id} is a ${j.type}`)
  return j.params
}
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

describe('splitSection', () => {
  it('layout A: one mullion in a one-panel door', () => {
    const { m, ids, blk, root } = door(SHAKER, 'a')
    const { parts } = blockOf(m)
    const a = edit(m, splitSection(m, blk, root, 'mullions', 1, shop, ids))

    expect(panels(a)).toHaveLength(2)
    const split = blockOf(a).root.split!
    expect(split).toMatchObject({ dir: 'mullions', spacing: { kind: 'even' }, width: 'div_w_1', tenon: null })
    expect(split.sections.map((s) => s.fill?.kind)).toEqual(['panel', 'panel'])
    const mullion = board(a, split.dividers[0])
    expect(mullion.name).toBe('Mullion')
    // Up the door between the rails, centred across it, as wide as the stiles.
    expect(centre(mullion, 0)).toBeCloseTo(7.5, 9)
    expect(mullion.dims.w).toBe(2.25)
    expect(mullion.transform.rot).toEqual([0, 0, 90])
    // Its width follows How I build's mullion rule: the stile width.
    expect(number(a, 'div_w_1')).toMatchObject({
      value: 2.25,
      rule: { expr: { n: 'stile_w' }, round: 'none' },
      follows: true,
      label: 'Mullion width',
      group: 'Frame',
      block: blk,
      source: 'how_i_build',
    })
    // A stub door gets stub-tenoned mullions, and no divider tenon length.
    expect(jointsOf(a, mullion.id).map((j) => j.a)).toEqual([parts.rail_bottom, parts.rail_top])
    for (const j of jointsOf(a, mullion.id)) expect(mt(j)).toMatchObject({ stub: true, haunch: 'none', twin: false })
    expect(number(a, 'div_tenon_1')).toBeUndefined()
    // A panel either side, its grain up the door: (15 − 2 × 2 1/4 − 2 1/4) ÷ 2 = 4 1/8 across, too
    // narrow to glue up.
    for (const p of panels(a)) {
      expect(p.dims).toEqual({ l: 25, w: 4.125, t: 0.25 })
      expect(p.transform.rot).toEqual([0, 0, 90])
      expect(p.glue_up).toBeNull()
      expect(p.species).toBe('spc_black_cherry')
    }
    expect(panels(a).map((p) => p.name)).toEqual(['Panel, left section', 'Panel, right section'])

    // 18″ wide: the mullion stays in the middle and both panels follow.
    const wide = change(a, [{ op: 'set_piece_size', size: [18, 30, 0.75] }])
    expect(centre(board(wide, mullion.id), 0)).toBeCloseTo(9, 9)
    for (const p of panels(wide)) expect(p.dims.w).toBeCloseTo((18 - 4.5 - 2.25) / 2, 9)
  })

  it('the pocket door from one panel: two middle rails', () => {
    const { m, ids, blk, root } = door(POCKET, 'p')
    const ops = splitSection(m, blk, root, 'rails', 2, shop, ids)
    const p = edit(m, ops)
    const legacy = build(THREE_PANEL_DOOR_OPS)

    // The cut list, row for row, and each panel's blank: the golden three-panel door's.
    expect(rows(p)).toEqual(rows(legacy))
    const oak = OPTS.species.spc_white_oak
    const golden = panels(legacy).map((b) => fitPanel(b, oak, 4))
    expect(golden).toHaveLength(3)
    expect(panels(p).map((b) => fitPanel(b, oak, 4))).toEqual(golden)
    expect(golden[0]).toMatchObject({ movement: 5 / 16, w: 19.03125, l: 32.875 })
    // Each panel glued up from 4 strips, worked out for its own 18 1/3″ (R13).
    for (const b of panels(p)) expect(b.glue_up).toEqual({ max_strip_width: 5.5, strips: 4 })

    // The root rails split uses the door's middle rail width; every end goes into a stile, so it
    // makes no number of its own (R1, R5).
    expect(numberNames(p)).toEqual(numberNames(m))
    expect(blockOf(p).root.split).toMatchObject({ dir: 'rails', width: 'mid_rail_w', tenon: null })
    // On an 80″ door the lower rail is the lock rail.
    const [lower, upper] = blockOf(p).root.split!.dividers
    expect([board(p, lower).name, board(p, upper).name]).toEqual(['Lock rail', 'Intermediate rail'])
    // Into the stiles: the door's tenon numbers, no haunch, single tenons at 5″.
    for (const id of [lower, upper]) {
      for (const j of jointsOf(p, id)) {
        expect(j.links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
        expect(mt(j)).toMatchObject({ haunch: 'none', twin: false, depth: 3, thickness: 0.5 })
      }
    }
  })

  it('layout B: two rails, then a mullion in each section', () => {
    const { m, ids, blk, root } = door(POCKET, 'b')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    for (const k of [0, 1, 2]) d = edit(d, splitSection(d, blk, sectionAt(d, k).id, 'mullions', 1, shop, ids))

    expect(panels(d)).toHaveLength(6)
    const [r1, r2] = blockOf(d).root.split!.dividers
    const { parts } = blockOf(d)
    const words = ['bottom section', 'middle section', 'top section']
    const enters = [['bottom_rail_w', 'mid_rail_w'], ['mid_rail_w'], ['mid_rail_w', 'top_rail_w']]
    const mullions: string[] = []
    words.forEach((w, k) => {
      const split = sectionAt(d, k).split!
      expect(split).toMatchObject({ dir: 'mullions', width: `div_w_${k + 1}`, tenon: `div_tenon_${k + 1}` })
      mullions.push(split.dividers[0])
      expect(number(d, `div_w_${k + 1}`)).toMatchObject({ value: 5, label: `Mullion width, ${w}`, source: 'how_i_build' })
      // The short divider tenon: half of what the narrower rail it enters leaves, at most the tenon length.
      expect(number(d, `div_tenon_${k + 1}`)).toMatchObject({
        value: 2.375,
        rule: dividerTenonRule(shop, enters[k]),
        follows: true,
        label: `Divider tenon length, ${w}`,
        group: 'Joints',
        block: blk,
        source: 'how_i_build',
      })
    })
    // Every mullion end, into a middle rail or the top or bottom rail, is blind and follows its
    // section's divider tenon length: 2 3/8″.
    const ends = mullions.flatMap((id) => jointsOf(d, id))
    expect(ends.map((j) => j.a)).toEqual([parts.rail_bottom, r1, r1, r2, r2, parts.rail_top])
    ends.forEach((j, i) => {
      expect(j.links).toEqual({ 'params.depth': `div_tenon_${Math.floor(i / 2) + 1}`, 'params.thickness': 'tenon_t' })
      expect(mt(j)).toMatchObject({ depth: 2.375, thickness: 0.5, through: false, haunch: 'none', twin: false })
    })
    // Two of them meet in each middle rail from its two edges, and leave wood between.
    expect(evaluateRules(d).errors).toEqual([])
    expect(mullions.map((id) => board(d, id).name)).toEqual(words.map((w) => `Mullion, ${w}`))
  })

  it('layout C: a mullion in the top section only', () => {
    const { m, ids, blk, root } = door({ ...SHAKER, name: 'Two over one', size: [24, 30, 0.75] }, 'c')
    let d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'mullions', 1, shop, ids))

    expect(panels(d)).toHaveLength(3)
    const rail = blockOf(d).root.split!.dividers[0]
    const mullion = sectionAt(d, 1).split!.dividers[0]
    const { parts } = blockOf(d)
    // The mullion stands between the middle rail and the top rail, a stub in each, in the middle.
    expect(jointsOf(d, mullion).map((j) => j.a)).toEqual([rail, parts.rail_top])
    for (const j of jointsOf(d, mullion)) expect(mt(j).stub).toBe(true)
    expect(centre(board(d, mullion), 0)).toBeCloseTo(12, 9)
    const box = worldAABB(board(d, mullion))
    expect(box.min[1]).toBeCloseTo(worldAABB(board(d, rail)).max[1] - 0.375, 9)
    expect(box.max[1]).toBeCloseTo(worldAABB(board(d, parts.rail_top)).min[1] + 0.375, 9)
    // The rail's width is made, following the stile's (R1); the mullion's, How I build's.
    expect(number(d, 'mid_rail_w')).toMatchObject({
      value: 2.25,
      rule: { expr: { n: 'stile_w' }, round: 'none' },
      label: 'Middle rail width',
      group: 'Frame',
      block: blk,
      source: 'block',
    })
    expect(number(d, 'div_w_1')).toMatchObject({ label: 'Mullion width, upper section', source: 'how_i_build' })
    expect(board(d, rail).name).toBe('Middle rail')
    expect(board(d, mullion).name).toBe('Mullion')
    expect(panels(d).map((p) => p.name)).toEqual([
      'Panel, lower section',
      'Panel, upper section, left section',
      'Panel, upper section, right section',
    ])
  })

  it('writes the fill out, its numbers, the dividers, their joints, the panels, the block, then the names', () => {
    const { m, ids, blk, root } = door({ ...POCKET, numbers: { ...POCKET.numbers, mid_rail_w: undefined } }, 'o')
    const ops = splitSection(m, blk, root, 'rails', 2, shop, ids)
    expect(ops.map((o) => o.op)).toEqual([
      'remove_board', // the panel
      'remove_opening',
      'set_number', // mid_rail_w
      'add_board',
      'add_board', // the two rails
      ...Array(4).fill('add_joint'),
      ...Array(3).fill(['add_opening', 'add_board']).flat(),
      'set_block',
      ...Array(5).fill('update_board'), // the lock and intermediate rails, the panels' sections
    ])
    // Written as validateOps hands them over, so undo inverts exactly what was sent.
    expect(validateOps(ops, m).ops).toEqual(ops)
    const added = ops.flatMap((o) => (o.op === 'add_board' ? [o.board] : []))
    const rail = added[0]
    // A rail runs between the stiles, is one of two spaced evenly between the rails, and spans the
    // door's thickness (its block's box); grooved on both long edges, following the door's groove numbers.
    const { parts } = blockOf(m)
    expect(rail.place).toEqual({
      kind: 'axes',
      x: { rule: 'span', from: { of: parts.stile_l, at: 'max' }, to: { of: parts.stile_r, at: 'min' }, extend: [0, 0] },
      y: {
        rule: 'divide',
        index: 0,
        count: 2,
        from: { of: parts.rail_bottom, at: 'max' },
        to: { of: parts.rail_top, at: 'min' },
        spacing: { kind: 'even' },
      },
      z: { rule: 'span', from: { of: blk, at: 'min' }, to: { of: blk, at: 'max' }, extend: [0, 0] },
    })
    expect(added[1].place).toMatchObject({ y: { index: 1, count: 2 } })
    expect(rail.edge_grooves.map((g) => [g.edge, g.depth, g.width])).toEqual([['top', 0.5, 0.5], ['bottom', 0.5, 0.5]])
    expect(rail.links).toEqual({
      'dims.w': 'mid_rail_w',
      'edge_grooves.0.depth': 'groove_d',
      'edge_grooves.0.width': 'groove_w',
      'edge_grooves.1.depth': 'groove_d',
      'edge_grooves.1.width': 'groove_w',
    })
    expect([rail.species, rail.grain, rail.dims.l]).toEqual(['spc_white_oak', 'x', 1])
    // No mid_rail_w on this door: the root rails split makes it, following the stile's.
    expect(ops[2]).toEqual({
      op: 'set_number',
      name: 'mid_rail_w',
      rule: { expr: { n: 'stile_w' }, round: 'none' },
      label: 'Middle rail width',
      group: 'Frame',
      block: blk,
      source: 'block',
    })
  })

  it('a nested rail split makes its own width, following the middle rail width or the stile width', () => {
    // Rails in the right column of a mullion split: a rail that ends in a mullion is blind, short,
    // and its width follows the stile's when the door has no middle rail width.
    const { m, ids, blk, root } = door({ ...POCKET, numbers: { ...POCKET.numbers, mid_rail_w: undefined } }, 'n')
    let d = edit(m, splitSection(m, blk, root, 'mullions', 1, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'rails', 1, shop, ids))
    const mullion = blockOf(d).root.split!.dividers[0]
    const rail = sectionAt(d, 1).split!.dividers[0]
    expect(number(d, 'div_w_2')).toMatchObject({
      rule: { expr: { n: 'stile_w' }, round: 'none' },
      label: 'Middle rail width, right section',
      group: 'Frame',
      source: 'piece',
    })
    expect(number(d, 'div_tenon_2')).toMatchObject({ rule: dividerTenonRule(shop, ['div_w_1']), value: 2.375 })
    const [intoMullion, intoStile] = jointsOf(d, rail)
    expect([intoMullion.a, intoStile.a]).toEqual([mullion, blockOf(d).parts.stile_r])
    expect(intoMullion.links).toEqual({ 'params.depth': 'div_tenon_2', 'params.thickness': 'tenon_t' })
    expect(mt(intoMullion)).toMatchObject({ through: false, depth: 2.375 })
    expect(intoStile.links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
    // On an 80″ door a rail centred 42 1/2″ up is an intermediate rail.
    expect(board(d, rail).name).toBe('Intermediate rail')

    // With a middle rail width, a nested rail split follows it.
    const p = door(POCKET, 'nm')
    let q = edit(p.m, splitSection(p.m, p.blk, p.root, 'rails', 1, shop, p.ids))
    q = edit(q, splitSection(q, p.blk, sectionAt(q, 1).id, 'rails', 1, shop, p.ids))
    expect(number(q, 'div_w_1')).toMatchObject({ rule: { expr: { n: 'mid_rail_w' }, round: 'none' }, label: 'Middle rail width, upper section' })
    expect(number(q, 'div_tenon_1')).toBeUndefined() // both its ends go into stiles
  })

  it('a split’s numbers take a k no set position of the door has', () => {
    // Task 8 names a divider's set position pos_<k>, from the same count.
    const { m, ids, blk, root } = door(SHAKER, 'p')
    const d = change(m, [{ op: 'set_number', name: 'pos_1', value: 10, label: 'Rail position' }])
    const e = edit(d, splitSection(d, blk, root, 'mullions', 1, shop, ids))
    expect(blockOf(e).root.split!.width).toBe('div_w_2')
  })

  it('a rail wider than How I build’s threshold gets double tenons into the stiles', () => {
    const { m, ids, blk, root } = door({ ...POCKET, numbers: { ...POCKET.numbers, mid_rail_w: 8 } }, 'w')
    const d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    const rail = blockOf(d).root.split!.dividers[0]
    expect(jointsOf(d, rail).map((j) => mt(j).twin)).toEqual([true, true])
    // A mullion into an 8″ rail stays single.
    const e = edit(d, splitSection(d, blk, sectionAt(d, 0).id, 'mullions', 1, shop, ids))
    expect(jointsOf(e, sectionAt(e, 0).split!.dividers[0]).map((j) => mt(j).twin)).toEqual([false, false])
  })

  it('a new divider follows the door’s middle rails’ joint when it has them', () => {
    const { m, ids, blk, root } = door(POCKET, 'l')
    let d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    // The middle rail's joints changed to loose tenons: a mullion then gets loose tenons too.
    const rail = blockOf(d).root.split!.dividers[0]
    d = change(d, jointsOf(d, rail).map((j) => ({ op: 'update_joint', id: j.id, patch: { params: { loose: true } } })))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'mullions', 1, shop, ids))
    for (const j of jointsOf(d, sectionAt(d, 1).split!.dividers[0])) expect(mt(j)).toMatchObject({ loose: true, through: false })
  })

  it('a through-tenoned door: tenons into the stiles go through, tenons into a divider stay blind', () => {
    const { m, ids, blk, root } = door({ ...POCKET, through: true }, 't')
    let d = edit(m, splitSection(m, blk, root, 'mullions', 1, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 0).id, 'rails', 1, shop, ids))
    const [intoStile, intoMullion] = jointsOf(d, sectionAt(d, 0).split!.dividers[0])
    expect(mt(intoStile).through).toBe(true)
    expect(mt(intoMullion).through).toBe(false)
    // The mullion's ends, into the top and bottom rails, are blind.
    for (const j of jointsOf(d, blockOf(d).root.split!.dividers[0])) expect(mt(j).through).toBe(false)
  })

  it('nothing to split: [] and no throw', () => {
    const { m, ids, blk, root } = door(SHAKER, 'z')
    expect(splitSection(m, 'blk_none', root, 'rails', 1, shop, ids)).toEqual([])
    expect(splitSection(m, blk, 'sec_none', 'rails', 1, shop, ids)).toEqual([])
    for (const count of [0, -1, 1.5, NaN]) expect(splitSection(m, blk, root, 'rails', count, shop, ids)).toEqual([])
    // A section already split isn't split again.
    const d = change(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    expect(splitSection(d, blk, root, 'mullions', 1, shop, ids)).toEqual([])
  })

  it('too many: refused in words, door unchanged', () => {
    // A tall door: 47 rails make 4 + 47 + 48 = 99 parts and fit; 48 make 101.
    const { m, ids, blk, root } = door({ ...POCKET, size: [42, 400, 1.75] }, 'tm')
    expect(validateOps(splitSection(m, blk, root, 'rails', 47, shop, ids), m).errors).toEqual([])
    const v = validateOps(splitSection(m, blk, root, 'rails', 48, shop, ids), m)
    expect(v.ok).toBe(false)
    expect(v.rule_errors.map((e) => e.code)).toEqual(['RULE_TOO_MANY_BOARDS'])
    expect(v.errors).toEqual([
      'RULE_TOO_MANY_BOARDS: This piece has 101 parts, more than the 100 a piece can have. Use fewer parts, ' +
        'or build it as several pieces.',
    ])
  })

  it('five mullions in a 12″ cabinet door', () => {
    const { m, ids, blk, root } = door({ ...SHAKER, size: [12, 30, 0.75] }, 'f')
    const v = validateOps(splitSection(m, blk, root, 'mullions', 5, shop, ids), m)
    expect(v.ok).toBe(false)
    expect(v.rule_errors.map((e) => e.code)).toContain('RULE_DIVIDE_TOO_SHORT')
    expect(v.errors).toContain(
      "RULE_DIVIDE_TOO_SHORT: There isn't room for 5 × 2 1/4″ between Left stile's right edge and Right stile's left edge " +
        '(7 1/2″): use fewer or narrower parts.',
    )
    for (const e of v.errors) expect(e).not.toContain('NaN')
  })

  it('narrowing a middle rail keeps mullion tenons from meeting', () => {
    // A mullion above and below one middle rail: their tenons enter it from its two edges.
    const { m, ids, blk, root } = door(POCKET, 'r')
    let d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    for (const k of [0, 1]) d = edit(d, splitSection(d, blk, sectionAt(d, k).id, 'mullions', 1, shop, ids))
    const narrow = change(d, [{ op: 'set_number', name: 'mid_rail_w', value: 2 }])
    // (2 − 1/4) ÷ 2 = 7/8 each, 1/4″ of wood between them.
    expect(number(narrow, 'div_tenon_1')?.value).toBe(0.875)
    expect(number(narrow, 'div_tenon_2')?.value).toBe(0.875)
    expect(evaluateRules(narrow).errors.map((e) => e.code)).not.toContain('RULE_TENONS_MEET')
    // Typed longer, the two would meet: the check is live.
    const long = validateOps([{ op: 'set_number', name: 'div_tenon_1', value: 1.125 }], narrow)
    expect(long.rule_errors.map((e) => e.code)).toContain('RULE_TENONS_MEET')
  })

  // R66 minor 3: a door saved before the layouts can have lost its groove numbers (the old connector
  // could unlink the grooves and remove groove_d and groove_w), and it still converts. A divider put
  // in it is grooved as the door is, its stiles' groove, and follows no number the door doesn't have:
  // the edit is taken, not refused in words about links.
  describe('a converted door without its groove numbers', () => {
    const must = <T,>(v: T | null | undefined): T => {
      if (v == null) throw new Error('expected a value')
      return v
    }
    const grooveless = (name: 'Three-panel door' | 'Shaker cabinet door'): Model => {
      const old = must(oldStarters().find((s) => s.name === name)).doc
      const unlink = (target: string, links: Record<string, string>) => {
        const gone = Object.entries(links).filter(([, n]) => n === 'groove_d' || n === 'groove_w')
        return gone.length > 0 ? [{ op: 'set_links', target, links: Object.fromEntries(gone.map(([path]) => [path, null])) }] : []
      }
      const ops = [
        ...old.boards.flatMap((b) => unlink(b.id, b.links)),
        ...old.joints.flatMap((j) => unlink(j.id, j.links ?? {})),
        { op: 'remove_number', name: 'groove_d' },
        { op: 'remove_number', name: 'groove_w' },
      ]
      const up = upgradeDoc({ ...change(old, ops), doc_version: 2 })
      expect(up.converted).toBe('frame')
      expect(numberNames(up.doc)).not.toContain('groove_d')
      return up.doc
    }

    for (const name of ['Three-panel door', 'Shaker cabinet door'] as const) {
      it(`${name}: a mullion and a rail are taken, grooved as the stiles are, linked to no groove number`, () => {
        let d = grooveless(name)
        const blk = blockOf(d).id
        const stile = board(d, blockOf(d).parts.stile_l).edge_grooves[0]
        const ids = seqIds('g')
        for (const dir of ['mullions', 'rails'] as const) {
          // the first section not split yet (a panel)
          const leaf = (x: Section): Section => (x.split ? leaf(x.split.sections[0].split ? x.split.sections[1] : x.split.sections[0]) : x)
          const section = leaf(blockOf(d).root)
          const before = d
          d = edit(d, splitSection(d, blk, section.id, dir, 1, shop, ids))
          const [divider] = d.boards.filter((b) => b.kind !== 'panel' && !before.boards.some((x) => x.id === b.id))
          expect(divider.edge_grooves.map((g) => [g.edge, g.depth, g.width])).toEqual([
            ['top', stile.depth, stile.width],
            ['bottom', stile.depth, stile.width],
          ])
          expect(Object.values(divider.links)).not.toContain('groove_d')
          expect(Object.values(divider.links)).not.toContain('groove_w')
        }
        expect(evaluateRules(d).errors).toEqual([])
      })
    }
  })
})

describe('setSplitCount', () => {
  it('setSplitCount 2 → 3 → 1 and back', () => {
    const { m, ids, blk, root } = door(POCKET, 's')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    const first = blockOf(d).root.split!.dividers[0]
    const top = sectionAt(d, 2)
    for (const [count, n] of [[3, 4], [1, 2], [2, 3]]) {
      d = edit(d, setSplitCount(d, blk, root, count, shop, ids))
      expect(panels(d)).toHaveLength(n)
      const split = blockOf(d).root.split!
      expect(split.dividers).toHaveLength(count)
      expect(split.sections).toHaveLength(count + 1)
      // Each divider's place in the split is its place in the rule, from the bottom.
      split.dividers.forEach((id, k) => expect(board(d, id).place).toMatchObject({ y: { rule: 'divide', index: k, count } }))
      const ys = split.dividers.map((id) => centre(board(d, id), 1))
      expect(ys).toEqual([...ys].sort((p, q) => p - q))
      // Evenly spaced: every panel the same height; two tenons for each rail.
      for (const p of panels(d)) expect(p.dims.w).toBeCloseTo((65 - 5 * count) / (count + 1), 9)
      for (const id of split.dividers) expect(jointsOf(d, id)).toHaveLength(2)
      // The first rail and the top section's panel stay put; the end of the split changes.
      expect(split.dividers[0]).toBe(first)
      expect(fillBoard(split.sections[count].fill)).toBe(fillBoard(top.fill))
    }
    // Nothing to change.
    expect(setSplitCount(d, blk, root, 2, shop, ids)).toEqual([])
    expect(setSplitCount(d, blk, sectionAt(d, 0).id, 2, shop, ids)).toEqual([])
    expect(setSplitCount(d, blk, root, -1, shop, ids)).toEqual([])
    // None: the split comes out.
    expect(setSplitCount(d, blk, root, 0, shop, seqIds('x'))).toEqual(removeSplit(d, blk, root, shop, seqIds('x')))
  })

  it('a section beyond the change keeps what is in it, fixed to its new neighbour', () => {
    // A mullion in the top section of one middle rail; a second rail comes in below it, then goes.
    const { m, ids, blk, root } = door(POCKET, 'k')
    let d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'mullions', 1, shop, ids))
    const mullion = sectionAt(d, 1).split!.dividers[0]
    const tenon = number(d, 'div_tenon_1')

    d = edit(d, setSplitCount(d, blk, root, 2, shop, ids))
    const [, upper] = blockOf(d).root.split!.dividers
    expect(sectionAt(d, 2).split!.dividers).toEqual([mullion])
    // (A joint that changes the part it goes into is taken out and put back: it comes last.)
    const into = (x: Model) => jointsOf(x, mullion).map((j) => j.a).sort()
    expect(into(d)).toEqual([upper, blockOf(d).parts.rail_top].sort())
    expect(board(d, mullion).place).toMatchObject({ y: { from: { of: upper, at: 'max' } } })
    // The same number; its words follow the section, now the top one of three.
    expect(number(d, 'div_tenon_1')).toEqual({ ...tenon, label: 'Divider tenon length, top section' })
    expect(panels(d)).toHaveLength(4)

    // Back to one rail: the middle section goes, the top one stays with its mullion.
    d = edit(d, setSplitCount(d, blk, root, 1, shop, ids))
    const [rail] = blockOf(d).root.split!.dividers
    expect(into(d)).toEqual([rail, blockOf(d).parts.rail_top].sort())
    expect(panels(d)).toHaveLength(3)
  })

  it('mullions: one more at the right, the right column keeping its rail', () => {
    const { m, ids, blk, root } = door({ ...SHAKER, size: [24, 30, 0.75] }, 'q')
    let d = edit(m, splitSection(m, blk, root, 'mullions', 1, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'rails', 1, shop, ids))
    const rail = sectionAt(d, 1).split!.dividers[0]
    d = edit(d, setSplitCount(d, blk, root, 2, shop, ids))
    const [first, second] = blockOf(d).root.split!.dividers
    expect(sectionAt(d, 2).split!.dividers).toEqual([rail])
    expect(jointsOf(d, rail).map((j) => j.a).sort()).toEqual([second, blockOf(d).parts.stile_r].sort())
    expect(blockOf(d).root.split!.dividers.map((id) => board(d, id).place)).toMatchObject([
      { x: { rule: 'divide', index: 0, count: 2 } },
      { x: { rule: 'divide', index: 1, count: 2 } },
    ])
    // Three columns of (24 − 4 1/2 − 2 × 2 1/4) ÷ 3 = 5″.
    expect(centre(board(d, first), 0)).toBeCloseTo(2.25 + 5 + 1.125, 9)
    expect(panels(d)).toHaveLength(4)
    d = edit(d, setSplitCount(d, blk, root, 1, shop, ids))
    expect(jointsOf(d, rail).map((j) => j.a).sort()).toEqual([first, blockOf(d).parts.stile_r].sort())
    expect(panels(d)).toHaveLength(3)
  })

  it('a section that goes takes what is in it, and the numbers only it used', () => {
    const { m, ids, blk, root } = door(POCKET, 'g')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'mullions', 2, shop, ids))
    expect(numberNames(d)).toContain('div_w_1')
    d = edit(d, setSplitCount(d, blk, root, 1, shop, ids))
    expect(panels(d)).toHaveLength(2)
    expect(d.boards).toHaveLength(4 + 1 + 2)
    expect(d.joints).toHaveLength(4 + 2)
    expect(d.openings).toHaveLength(2)
    expect(numberNames(d)).toEqual(numberNames(m))
  })

  it('a split spaced from the top changes at the bottom', () => {
    const { m, ids, blk, root } = door(POCKET, 'h')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    // Its spacing graduated from the top, as Task 8 will write it.
    const spacing = { kind: 'graduated', step: 1, from: 'max' } as const
    const split = blockOf(d).root.split!
    d = change(d, [
      ...split.dividers.map((id): Op => {
        const p = board(d, id).place
        if (p?.kind !== 'axes' || p.y.rule !== 'divide') throw new Error('a divided rail')
        return { op: 'set_placement', id, place: { ...p, y: { ...p.y, spacing } } }
      }),
      { op: 'set_block', block: { ...blockOf(d), root: { ...blockOf(d).root, split: { ...split, spacing } } } },
    ])
    const bottom = sectionAt(d, 0)
    d = edit(d, setSplitCount(d, blk, root, 3, shop, ids))
    const next = blockOf(d).root.split!
    expect(next.dividers.slice(1)).toEqual(split.dividers)
    expect(fillBoard(next.sections[0].fill)).toBe(fillBoard(bottom.fill))
    next.dividers.forEach((id, k) => expect(board(d, id).place).toMatchObject({ y: { index: k, count: 3, spacing } }))
    d = edit(d, setSplitCount(d, blk, root, 1, shop, ids))
    expect(blockOf(d).root.split!.dividers).toEqual([split.dividers[1]])
    expect(fillBoard(sectionAt(d, 0).fill)).toBe(fillBoard(bottom.fill))
  })

  // R41b: a panel a split edit makes with the same opening as a panel the split keeps is made like
  // it, its turn and its strips; any other new panel takes its grain along its longer side and the
  // shop's glue-up for its width (R13). The kept panels keep theirs.
  const stepStrips = (m: Model): Op[] =>
    panels(m).map((p): Op => ({ op: 'update_board', id: p.id, patch: { glue_up: { ...p.glue_up!, strips: p.glue_up!.strips + 1 } } }))
  const turnUp = (m: Model): Op[] =>
    panels(m).map((p): Op => ({ op: 'update_board', id: p.id, patch: { transform: { pos: [...p.transform.pos], rot: [0, 0, 90] } } }))
  const panelRows = (m: Model) => {
    const ids = new Set(panels(m).map((p) => p.id))
    return generateCutlist(m, OPTS).rows.filter((r) => r.boardIds.some((id) => ids.has(id)))
  }

  it('the pocket door, its strips stepped, then one more middle rail: four panels alike, one cut row', () => {
    const { m, ids, blk, root } = door(POCKET, 'r')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    const strips = panels(d)[0].glue_up!.strips + 1
    d = edit(d, stepStrips(d))
    d = edit(d, setSplitCount(d, blk, root, 3, shop, ids))
    const four = panels(d)
    expect(four).toHaveLength(4)
    for (const p of four) {
      expect(p.glue_up).toEqual({ ...four[0].glue_up, strips })
      expect(p.transform.rot).toEqual(four[0].transform.rot)
    }
    // One row: the four panels' strips, each glued up from `strips`.
    expect(panelRows(d)).toHaveLength(1)
    expect(panelRows(d)[0].boardIds).toHaveLength(4)
    expect(panelRows(d)[0].qty).toBe(4 * strips)
  })

  it('turned up the door too: the new panel takes the turn', () => {
    const { m, ids, blk, root } = door(POCKET, 'u')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    d = edit(d, [...stepStrips(d), ...turnUp(d)])
    d = edit(d, setSplitCount(d, blk, root, 3, shop, ids))
    for (const p of panels(d)) {
      expect(p.transform.rot).toEqual([0, 0, 90])
      expect(p.glue_up).toEqual(panels(d)[0].glue_up)
    }
    expect(panelRows(d)).toHaveLength(1)
  })

  it('a new panel no kept panel matches in size takes its own grain and strips', () => {
    const { m, ids, blk, root } = door(POCKET, 'v')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    const spacing = { kind: 'graduated', step: 1, from: 'max' } as const
    const split = blockOf(d).root.split!
    d = change(d, [
      ...split.dividers.map((id): Op => {
        const p = board(d, id).place
        if (p?.kind !== 'axes' || p.y.rule !== 'divide') throw new Error('a divided rail')
        return { op: 'set_placement', id, place: { ...p, y: { ...p.y, spacing } } }
      }),
      { op: 'set_block', block: { ...blockOf(d), root: { ...blockOf(d).root, split: { ...split, spacing } } } },
    ])
    const kept = new Set(panels(d).map((p) => p.id))
    const before = new Map(panels(d).map((p) => [p.id, p.glue_up]))
    d = edit(d, stepStrips(d))
    d = edit(d, setSplitCount(d, blk, root, 3, shop, ids))
    const made = panels(d).filter((p) => !kept.has(p.id))
    expect(made).toHaveLength(1)
    const [across, up] = [made[0].dims.l, made[0].dims.w]
    expect(across).toBeGreaterThan(up)
    expect(made[0].transform.rot).toEqual([0, 0, 0])
    expect(made[0].glue_up).toEqual({ max_strip_width: 5.5, strips: Math.ceil(up / 5.5) })
    // The kept panels keep the strips stepped.
    for (const p of panels(d).filter((q) => kept.has(q.id))) expect(p.glue_up!.strips).toBe(before.get(p.id)!.strips + 1)
  })
})

describe('removeSplit', () => {
  it('removing a split with a nested split inside', () => {
    const { m, ids, blk, root } = door(POCKET, 'x')
    let d = edit(m, splitSection(m, blk, root, 'rails', 2, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 2).id, 'mullions', 1, shop, ids))
    expect(d.boards).toHaveLength(4 + 3 + 4)

    const one = edit(d, removeSplit(d, blk, root, shop, ids))
    // Back to one panel in the frame: every rail, mullion, panel, opening and joint inside is gone.
    expect(panels(one)).toHaveLength(1)
    expect(one.boards).toHaveLength(5)
    expect(one.joints.map((j) => j.id)).toEqual(m.joints.map((j) => j.id))
    expect(one.openings).toHaveLength(1)
    expect(blockOf(one).root).toEqual({ id: root, split: null, fill: { kind: 'panel', board: panels(one)[0].id, opening: one.openings[0].id } })
    const panel = panels(one)[0]
    expect(panel.dims).toEqual(board(m, fillBoard(blockOf(m).root.fill)).dims)
    expect(panel.name).toBe('Panel')
    expect(panel.glue_up).toEqual({ max_strip_width: 5.5, strips: 6 })
    // And the numbers the splits made that nothing else reads: the mullion's. The door's middle rail
    // width is the door's, not the split's (R17): it stays, as Brian typed it.
    expect(numberNames(one)).toEqual(numberNames(m))
    expect(number(one, 'mid_rail_w')).toMatchObject({ value: 5, source: 'piece' })
    // Nothing more to remove.
    expect(removeSplit(one, blk, root, shop, ids)).toEqual([])
    expect(removeSplit(one, 'blk_none', root, shop, ids)).toEqual([])
  })

  it('a part Brian renamed goes with the split, and the layout forgets its name', () => {
    const { m, ids, blk, root } = door(POCKET, 'v')
    const rename = (x: Model, id: string, name: string): Model =>
      change(x, [
        { op: 'update_board', id, patch: { name } },
        { op: 'set_block', block: { ...blockOf(x), renamed: [...blockOf(x).renamed, id] } },
      ])
    // A renamed panel, split.
    const named = rename(m, fillBoard(blockOf(m).root.fill), 'Raised panel')
    let d = edit(named, splitSection(named, blk, root, 'rails', 1, shop, ids))
    expect(blockOf(d).renamed).toEqual([])
    // A renamed mullion and rail, in a split that comes out; a renamed part that stays keeps its name.
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'mullions', 1, shop, ids))
    const mullion = sectionAt(d, 1).split!.dividers[0]
    d = rename(rename(d, mullion, 'Centre bar'), blockOf(d).parts.stile_l, 'Hinge side')
    const out = edit(d, removeSplit(d, blk, root, shop, ids))
    expect(blockOf(out).renamed).toEqual([blockOf(d).parts.stile_l])
    expect(board(out, blockOf(d).parts.stile_l).name).toBe('Hinge side')
    // And when a count change takes it.
    let c = edit(m, splitSection(m, blk, root, 'rails', 2, shop, seqIds('v2')))
    c = rename(c, blockOf(c).root.split!.dividers[1], 'Frieze rail')
    c = edit(c, setSplitCount(c, blk, root, 1, shop, seqIds('v3')))
    expect(blockOf(c).renamed).toEqual([])
  })

  it('a number something else still reads stays', () => {
    const { m, ids, blk, root } = door(POCKET, 'u')
    let d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    d = edit(d, splitSection(d, blk, sectionAt(d, 1).id, 'mullions', 1, shop, ids))
    const top = sectionAt(d, 1).id
    const removed = (x: Model): string[] =>
      removeSplit(x, blk, top, shop, seqIds('u0')).flatMap((o) => (o.op === 'remove_number' ? [o.name] : []))
    // Read by nothing else, the mullion's width and its tenon length would both go with it.
    expect(removed(d)).toEqual(['div_w_1', 'div_tenon_1'])
    // A number of Brian's reads the mullion width: that one stays, the tenon length still goes.
    d = change(d, [{ op: 'set_number', name: 'shelf_w', rule: { expr: { n: 'div_w_1' }, round: 'none' }, label: 'Shelf width' }])
    expect(removed(d)).toEqual(['div_tenon_1'])
    const out = edit(d, removeSplit(d, blk, top, shop, ids))
    expect(numberNames(out)).toContain('div_w_1')
    expect(number(out, 'shelf_w')?.value).toBe(number(d, 'div_w_1')?.value)
    expect(numberNames(out)).not.toContain('div_tenon_1')
    expect(panels(out)).toHaveLength(2)
  })

  it('the middle rail width a root split made stays when the split comes out, and the next split uses it', () => {
    // A door with no middle rail width: its first root rails split makes one (R1), and it is the
    // door's from then on (R17).
    const { m, ids, blk, root } = door(SHAKER, 'r')
    let d = edit(m, splitSection(m, blk, root, 'rails', 1, shop, ids))
    const made = number(d, 'mid_rail_w')
    expect(made).toMatchObject({
      value: 2.25,
      rule: { expr: { n: 'stile_w' }, round: 'none' },
      follows: true,
      label: 'Middle rail width',
      block: blk,
      source: 'block',
    })
    // Removed, or set to none: the door keeps it, following the stile's as before.
    const out = edit(d, removeSplit(d, blk, root, shop, ids))
    expect(numberNames(out)).toEqual([...numberNames(m), 'mid_rail_w'])
    expect(number(out, 'mid_rail_w')).toEqual(made)
    const none = edit(d, setSplitCount(d, blk, root, 0, shop, ids))
    expect(numberNames(none)).toEqual([...numberNames(m), 'mid_rail_w'])
    expect(number(none, 'mid_rail_w')).toEqual(made)
    // Split again: no number written; the rails take the one the door has.
    const ops = splitSection(out, blk, root, 'rails', 2, shop, ids)
    expect(ops.filter((o) => o.op === 'set_number')).toEqual([])
    d = edit(out, ops)
    const split = blockOf(d).root.split!
    expect(split.width).toBe('mid_rail_w')
    for (const id of split.dividers) expect(board(d, id).links['dims.w']).toBe('mid_rail_w')
    expect(number(d, 'mid_rail_w')).toEqual(made)
  })
})

// R68: a door made with stub tenons (or butt joints) makes its splits with no divider tenon: there is
// no tenon length to shorten. Choosing a tenon with a length on a split's dividers later gives the
// split one, as a split made with tenons has it (splitTenon): div_tenon_<k>, from How I build, and the
// block naming it, in the batch before the joints change. The screen makes the door's tenon length
// first when it has none, as here.
describe('splitTenonOps (R68)', () => {
  const LEN: Op = { op: 'set_number', name: 'tenon_len', value: 1.3125, label: 'Tenon length', group: 'Joints' }

  it('a mullion in a stub-tenon door gets its divider tenon: the shorter of the tenon length and half its rails less the clearance', () => {
    const { m: one, ids, blk, root } = door(SHAKER, 'r68a')
    const m = change(change(one, splitSection(one, blk, root, 'mullions', 1, shop, ids)), [LEN])
    expect(blockOf(m).root.split!.tenon).toBeNull()
    const made = splitTenonOps(m, blk, root, shop, ids)
    expect(made.tenon).toMatch(/^div_tenon_\d+$/)
    expect(made.ops.map((op) => op.op)).toEqual(['set_number', 'set_block'])
    const after = edit(m, made.ops)
    const n = number(after, made.tenon!)!
    expect(n.rule).toEqual(dividerTenonRule(shop, ['bottom_rail_w', 'top_rail_w'])) // a mullion's ends, low first
    expect(n.source).toBe('how_i_build')
    expect(n.block).toBe(blk)
    expect(n.value).toBe(1) // (2 1/4″ − 1/4″) ÷ 2, under the 1 5/16″ tenon length
    expect(blockOf(after).root.split!.tenon).toBe(made.tenon)
    expect(made.value).toBe(1)
  })

  it('a rail in each column of a stub-tenon door: each split its own divider tenon', () => {
    const { m: one, ids, blk, root } = door(SHAKER, 'r68b')
    const mulled = change(change(one, splitSection(one, blk, root, 'mullions', 1, shop, ids)), [LEN])
    const [left, right] = blockOf(mulled).root.split!.sections.map((s) => s.id)
    const leftRail = change(mulled, splitSection(mulled, blk, left, 'rails', 1, shop, ids))
    const both = change(leftRail, splitSection(leftRail, blk, right, 'rails', 1, shop, ids))
    expect([sectionAt(both, 0).split!.tenon, sectionAt(both, 1).split!.tenon]).toEqual([null, null])
    const a = splitTenonOps(both, blk, left, shop, ids)
    const once = edit(both, a.ops)
    const b = splitTenonOps(once, blk, right, shop, ids)
    expect(b.tenon).not.toBe(a.tenon)
    const after = edit(once, b.ops)
    expect(sectionAt(after, 0).split!.tenon).toBe(a.tenon)
    expect(sectionAt(after, 1).split!.tenon).toBe(b.tenon)
  })

  it('a split that has one gives nothing and its own name; one with no short end gives nothing', () => {
    const p = door(POCKET, 'r68c')
    const rails = change(p.m, splitSection(p.m, p.blk, p.root, 'rails', 1, shop, p.ids))
    // middle rails go into the stiles at both ends: no short end
    expect(splitTenonOps(rails, p.blk, p.root, shop, p.ids)).toEqual({ ops: [], tenon: null, value: null })
    const [lower] = blockOf(rails).root.split!.sections.map((s) => s.id)
    const mulled = change(rails, splitSection(rails, p.blk, lower, 'mullions', 1, shop, p.ids))
    const own = sectionAt(mulled, 0).split!.tenon
    expect(own).not.toBeNull()
    expect(splitTenonOps(mulled, p.blk, lower, shop, p.ids)).toEqual({ ops: [], tenon: own, value: number(mulled, own!)!.value })
  })
})
