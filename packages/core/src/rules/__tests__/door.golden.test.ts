import { describe, it, expect } from 'vitest'
import {
  HardwareTypeSchema,
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  applyOps,
  buildStarterPieces,
  fitPanel,
  frameBlock,
  generateCutlist,
  jointLayout,
  recomputeWarnings,
  removeSplit,
  setSplitCount,
  validateOps,
  worldAABB,
} from '../../index.js'
import type { Board, CutlistOpts, CutlistSpecies, FrameBlock, Joint, Model } from '../../index.js'

// The golden test for Brian's pocket door (Task 10): the starter doors are built with the layout
// edits through the app's own validateOps + applyOps (rules/starters; Task 11 rebuilt them, each
// middle rail and panel its own board), and every number the screen will show for the 42 × 80
// three-panel door is pinned here end to end.

const OAK: CutlistSpecies = { kind: 'solid', cost_bf: 6.5, common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 }
const CHERRY: CutlistSpecies = { kind: 'solid', cost_bf: 8, common_name: 'Black Cherry', shrink_tan_pct: 7.1, shrink_rad_pct: 3.7 }
const OPTS: CutlistOpts = {
  species: { spc_white_oak: OAK, spc_black_cherry: CHERRY },
  wasteFactorSolid: 0.2,
  wasteFactorSheet: 0.1,
  mcSwing: 4,
}

const starter = (name: string): Model => {
  const s = buildStarterPieces().find((p) => p.name === name)
  if (!s) throw new Error(`no starter ${name}`)
  return s.doc
}

// A batch as the server takes it: validated against the model, then applied as validated.
const change = (m: Model, ops: unknown[]): Model => {
  const checked = validateOps(ops, m)
  expect(checked.errors).toEqual([])
  expect(checked.rule_errors).toEqual([])
  const r = applyOps(m, checked.ops)
  expect(r.rule_errors).toEqual([])
  return r.model
}

const get = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
// The door's parts, read from its block: the frame's four, the middle rails (the dividers of the
// root rails split) and the panels (every panel-kind board, one for each section).
const frameOf = (m: Model): FrameBlock => {
  const f = frameBlock(m)
  if (!f) throw new Error(`${m.name} has no frame block`)
  return f
}
const part = (m: Model, which: keyof FrameBlock['parts']): Board => get(m, frameOf(m).parts[which])
const middles = (m: Model): Board[] => (frameOf(m).root.split?.dividers ?? []).map((id) => get(m, id))
const panels = (m: Model) => m.boards.filter((b) => b.kind === 'panel')
const rails = (m: Model) => [part(m, 'rail_top'), part(m, 'rail_bottom'), ...middles(m)]

// The root rails split taken to `count` rails (at least one), as the screen's edit does.
const setMiddleRails = (m: Model, count: number): Model => {
  const f = frameOf(m)
  return change(m, setSplitCount(m, f.id, f.root.id, count, SHOP_DEFAULTS))
}

// The joint where a rail meets a stile, and its layout along the rail's width.
const jointAt = (m: Model, stile: 'stile_l' | 'stile_r', rail: Board): Joint => {
  const a = part(m, stile).id
  const j = m.joints.find((x) => x.a === a && x.b === rail.id)
  if (!j) throw new Error(`no joint between the ${stile} and ${rail.name}`)
  return j
}
const layout = (m: Model, j: Joint) => {
  if (j.type !== 'mortise_tenon') throw new Error(`no mortise and tenon ${j.id}`)
  const lay = jointLayout(get(m, j.a), get(m, j.b), j.params)
  if (!lay) throw new Error(`no layout for ${j.id}`)
  return lay
}
const width = (band: [number, number] | null) => (band ? band[1] - band[0] : 0)

const warningCodes = (m: Model) => recomputeWarnings(m).map((w) => w.code)

describe('the pocket door, golden', () => {
  it('three-panel door, 42 x 80', () => {
    const m = starter('Three-panel door')
    expect(m.piece?.size).toEqual([42, 80, 1.75])

    // Stiles 80 × 5 × 1.75.
    for (const which of ['stile_l', 'stile_r'] as const) expect(part(m, which).dims).toEqual({ l: 80, w: 5, t: 1.75 })

    // Rails 38 long: top 5, bottom 10, two middle 5.
    expect(part(m, 'rail_top').dims).toEqual({ l: 38, w: 5, t: 1.75 })
    expect(part(m, 'rail_bottom').dims).toEqual({ l: 38, w: 10, t: 1.75 })
    const mids = middles(m)
    expect(mids).toHaveLength(2)
    for (const b of mids) expect(b.dims).toEqual({ l: 38, w: 5, t: 1.75 })

    // Three panels, each an opening of 32 × 18.333.
    const ps = panels(m)
    expect(ps).toHaveLength(3)
    for (const p of ps) {
      expect(p.dims.l).toBe(32)
      expect(p.dims.w).toBeCloseTo(55 / 3, 9)
      expect(p.dims.t).toBe(0.5)
    }

    // Each panel's blank, cut dry: the opening across rounds to 18 11/32; the movement
    // 18.34375 × 10.5 ÷ 100 ÷ 30 × 4 = 0.2568 rounds up to 5/16.
    for (const p of ps) {
      const fit = fitPanel(p, OAK, 4)
      expect(fit.movement).toBe(5 / 16)
      expect(fit.w).toBe(19.03125) // 18 11/32 + 1 − 5/16 = 19 1/32
      expect(fit.l).toBe(32.875) // 32 + 1 − 1/8 = 32 7/8
      expect(fit.bearing).toBe(11 / 32) // 1/2 − 5/32
      expect(fit.bearingUnpinned).toBe(3 / 16) // 1/2 − 5/16
    }

    const cut = generateCutlist(m, OPTS)
    // The top rail's row says how long it is between its shoulders: 38 − 2 × 3.
    const topRow = cut.rows.find((r) => r.boardIds.includes(part(m, 'rail_top').id))
    expect(topRow?.notes).toContain('32 between shoulders')
    // The panel row is the strips: 3 panels × 4 strips, each 32 7/8 × 19 1/32 ÷ 4 × 1/2.
    const panelRows = cut.rows.filter((r) => r.boardIds.some((id) => ps.some((p) => p.id === id)))
    expect(panelRows).toHaveLength(1)
    const panelRow = panelRows[0]
    expect(panelRow.boardIds).toEqual(ps.map((p) => p.id))
    expect(panelRow.qty).toBe(12)
    expect(panelRow.finished).toEqual({ l: 32.875, w: 4.7578125, t: 0.5 })
    expect(panelRow.notes.some((n) => n.startsWith('pin each panel at mid-height'))).toBe(true)
    expect(cut.warnings.map((w) => w.code)).not.toContain('PANEL_SHALLOW_IN_GROOVE')

    // The joint layouts (Task 2), along each rail's width, from the bottom of the door.
    // Top rail (75 to 80): a 1/2″ shoulder at the panel edge, a 3 3/8″ tenon, a 1 1/8″ haunch at the top.
    for (const stile of ['stile_l', 'stile_r'] as const) {
      const lay = layout(m, jointAt(m, stile, part(m, 'rail_top')))
      expect(lay.shoulders.lo).toBeCloseTo(0.5, 9)
      expect(lay.tenonBands).toHaveLength(1)
      expect(lay.tenonBands[0][0]).toBeCloseTo(75.5, 9)
      expect(width(lay.tenonBands[0])).toBeCloseTo(3.375, 9)
      expect(width(lay.haunchBand)).toBeCloseTo(1.125, 9)
      expect(lay.haunchBand![1]).toBeCloseTo(80, 9)
      expect(lay.gapBand).toBeNull()
    }
    // Bottom rail (0 to 10): a 2 3/8″ haunch, a 2 3/8″ tenon, a 2 3/8″ groove-deep stub, a 2 3/8″
    // tenon and a 1/2″ shoulder.
    for (const stile of ['stile_l', 'stile_r'] as const) {
      const lay = layout(m, jointAt(m, stile, part(m, 'rail_bottom')))
      expect(lay.haunchBand![0]).toBeCloseTo(0, 9)
      expect(width(lay.haunchBand)).toBeCloseTo(2.375, 9)
      expect(lay.tenonBands).toHaveLength(2)
      expect(lay.tenonBands[0][0]).toBeCloseTo(2.375, 9)
      for (const band of lay.tenonBands) expect(width(band)).toBeCloseTo(2.375, 9)
      expect(lay.gapBand![0]).toBeCloseTo(4.75, 9)
      expect(width(lay.gapBand)).toBeCloseTo(2.375, 9)
      expect(lay.tenonBands[1][1]).toBeCloseTo(9.5, 9)
      expect(lay.shoulders.hi).toBeCloseTo(0.5, 9)
    }
    // Both middle rails: 1/2″ shoulders, a 4″ tenon, no haunch.
    const midJoints = mids.flatMap((rail) => (['stile_l', 'stile_r'] as const).map((stile) => jointAt(m, stile, rail)))
    expect(midJoints).toHaveLength(4)
    for (const j of midJoints) {
      const lay = layout(m, j)
      expect(lay.haunchBand).toBeNull()
      expect(lay.tenonBands).toHaveLength(1)
      expect(width(lay.tenonBands[0])).toBeCloseTo(4, 9)
      expect(lay.shoulders.lo).toBeCloseTo(0.5, 9)
      expect(lay.shoulders.hi).toBeCloseTo(0.5, 9)
    }

    const warnings = warningCodes(m)
    expect(warnings).not.toContain('UNRESOLVED_COLLISION')
    expect(warnings).not.toContain('JOINT_PRECONDITION_FAILED')
  })

  it('width 36 makes the rails and panels follow', () => {
    const m = change(starter('Three-panel door'), [{ op: 'set_piece_size', size: [36, 80, 1.75] }])
    for (const r of rails(m)) expect(r.dims.l).toBe(32)
    const ps = panels(m)
    expect(ps).toHaveLength(3)
    for (const p of ps) expect(p.dims.l).toBe(26)
  })

  it('three middle rails make four panels', () => {
    const m = setMiddleRails(starter('Three-panel door'), 3)
    expect(middles(m)).toHaveLength(3)
    const ps = panels(m)
    expect(ps).toHaveLength(4)
    for (const p of ps) expect(p.dims.w).toBeCloseTo((65 - 15) / 4, 9) // 12.5
  })

  it('resized to a 15 x 30 cabinet door', () => {
    // A cabinet door has one middle rail, not two (taken out first, on the full-size door).
    const door = setMiddleRails(starter('Three-panel door'), 1)
    // One batch: number by number, it would pass through refused states (a 2 1/4″ stile with
    // the tenon still 3″ long).
    const m = change(door, [
      { op: 'set_piece_size', size: [15, 30, 0.75] },
      { op: 'set_number', name: 'stile_w', value: 2.25 },
      { op: 'set_number', name: 'top_rail_w', value: 2.25 },
      { op: 'set_number', name: 'bottom_rail_w', value: 2.75 },
      { op: 'set_number', name: 'mid_rail_w', value: 2.25 },
      { op: 'set_number', name: 'panel_t', value: 0.25 },
      { op: 'set_number', name: 'groove_d', value: 0.375 },
      { op: 'set_number', name: 'groove_w', value: 0.25 },
      { op: 'set_number', name: 'tenon_len', value: 1.25 },
      { op: 'set_number', name: 'tenon_t', value: 0.25 },
    ])
    const rs = rails(m)
    expect(rs).toHaveLength(3)
    for (const r of rs) expect(r.dims.l).toBeCloseTo(10.5 + 2 * 1.25, 9) // 13
    const ps = panels(m)
    expect(ps).toHaveLength(2)
    for (const p of ps) {
      expect(p.dims.l).toBeCloseTo(10.5, 9)
      expect(p.dims.w).toBeCloseTo(11.375, 9) // (27.75 − 2.75 − 2.25) ÷ 2
    }
    expect(warningCodes(m)).not.toContain('JOINT_PRECONDITION_FAILED')

    // The piece's size and the stile width alone leave a 3″ tenon in a 2 1/4″ stile. (The starter's
    // tenon follows How I build's rule, 3/5 of the stile, so it shortens with the stile; typed as
    // 3″ it is the user's own and the engine refuses.)
    const resize = [
      { op: 'set_piece_size', size: [15, 30, 0.75] },
      { op: 'set_number', name: 'stile_w', value: 2.25 },
    ]
    expect(validateOps(resize, door).ok).toBe(true)
    const refused = validateOps(resize, change(door, [{ op: 'set_number', name: 'tenon_len', value: 3 }]))
    expect(refused.ok).toBe(false)
    expect(refused.rule_errors.map((e) => e.code)).toContain('RULE_TENON_TOO_LONG')
  })

  it('Shaker cabinet door with stub tenons', () => {
    const m = starter('Shaker cabinet door')
    expect(m.piece?.size).toEqual([15, 30, 0.75])
    // Each rail: 10.5 between the stiles + a 3/8″ stub into each stile's groove.
    for (const which of ['rail_top', 'rail_bottom'] as const) expect(part(m, which).dims.l).toBeCloseTo(11.25, 9)

    const ps = panels(m)
    expect(ps).toHaveLength(1)
    const panel = ps[0]
    // Turned a quarter, its length runs up the door: the opening is 25 up by 10 1/2 across.
    expect(panel.dims).toEqual({ l: 25, w: 10.5, t: 0.25 })
    // Cherry, cut dry: the movement 10.5 × 7.1 ÷ 100 ÷ 30 × 4 = 0.0994 rounds up to 1/8.
    const fit = fitPanel(panel, CHERRY, 4)
    expect(fit.movement).toBe(1 / 8)
    expect(fit.w).toBe(11.125) // 10.5 + 0.75 − 0.125 = 11 1/8, across
    expect(fit.l).toBe(25.625) // 25 + 0.75 − 0.125 = 25 5/8, along
    expect(fit.bearing).toBe(5 / 16) // 3/8 − 1/16

    // It moves sideways, so it needs no pin.
    const row = generateCutlist(m, OPTS).rows.find((r) => r.boardIds.includes(panel.id))
    expect(row?.notes.some((n) => n.startsWith('pin each panel'))).toBe(false)
    expect(warningCodes(m)).not.toContain('JOINT_PRECONDITION_FAILED')
  })

  it('removing the middle rails', () => {
    // The split comes out: one opening and one panel in the frame, the middle rails gone.
    const door = starter('Three-panel door')
    const f = frameOf(door)
    const m = change(door, removeSplit(door, f.id, f.root.id, SHOP_DEFAULTS))
    expect(frameOf(m).root.split).toBeNull()
    expect(middles(m)).toEqual([])
    expect(rails(m)).toHaveLength(2)
    expect(m.openings).toHaveLength(1)
    const ps = panels(m)
    expect(ps).toHaveLength(1)
    // The opening is 32 across by 65 up. The edit's new panel runs its grain along the longer side,
    // up the door, so it is 65 long by 32 wide (the old fix batch kept the old panel's grain across).
    const box = worldAABB(ps[0])
    expect([box.max[0] - box.min[0], box.max[1] - box.min[1]]).toEqual([32, 65])
    expect(ps[0].dims).toEqual({ l: 65, w: 32, t: 0.5 })
    const warnings = warningCodes(m)
    expect(warnings).not.toContain('UNRESOLVED_COLLISION')
    expect(warnings).not.toContain('JOINT_PRECONDITION_FAILED')
  })

  it('a slab door is one glued-up board the size of the door, and follows it', () => {
    const m = starter('Slab door')
    expect(m.boards).toHaveLength(1)
    const round = (v: number) => Math.round(v * 1e9) / 1e9 + 0 // + 0 makes −0 a plain 0
    const fills = (doc: Model, size: [number, number, number]) => {
      const box = worldAABB(doc.boards[0])
      expect(box.min.map(round)).toEqual([0, 0, 0])
      expect(box.max.map(round)).toEqual(size)
    }
    fills(m, [15, 30, 0.75])
    const row = generateCutlist(m, OPTS).rows[0]
    expect(row.qty).toBe(3)
    expect(row.finished).toEqual({ l: 30, w: 5, t: 0.75 })

    // Resized, it follows: stood on end, its length runs up the door and its width across.
    const resized = change(m, [{ op: 'set_piece_size', size: [18, 32, 0.75] }])
    expect(resized.boards).toHaveLength(1)
    expect(resized.boards[0].dims).toEqual({ l: 32, w: 18, t: 0.75 })
    fills(resized, [18, 32, 0.75])
  })

  it('starters build without refusals', () => {
    // The three the server and the screen find by name keep them (rules/__tests__/starters.test.ts
    // has all nine, in order).
    const starters = buildStarterPieces().filter((s) => s.shelf === 'doors') // the Cases shelf has its own tests
    expect(starters.map((s) => s.name)).toEqual(expect.arrayContaining(['Three-panel door', 'Shaker cabinet door', 'Slab door']))
    for (const s of starters) {
      expect(s.shelf).toBe('doors')
      expect(s.doc.doc_version).toBe(3) // a new model is written at the current version (Task 3)
      expect(s.doc.name).toBe(s.name)
      expect(s.doc.piece?.from).toBeNull()
      // Stored as the server would store it: evaluating again finds nothing to refuse.
      expect(applyOps(s.doc, []).rule_errors).toEqual([])
    }
  })

  it('the starter hardware', () => {
    // The six the tray started with, in order (build 2a adds slides and concealed hinges after them).
    expect(STARTER_HARDWARE.slice(0, 6).map((h) => [h.name, h.kind, h.size])).toEqual([
      ['Pocket door hanger', 'pocket_hanger', [3, 1.5, 1.5]],
      ['Flush cup pull, 2″ round', 'flush_pull', [2, 2, 0.125]],
      ['Edge pull', 'edge_pull', [3.5, 1, 0.125]], // on the edge: 3½″ up, 1″ through the door
      ['Butt hinge, 3″', 'butt_hinge', [3, 1, 0.125]],
      ['Knob, 1¼″', 'knob', [1.25, 1.25, 1.125]],
      ['Bar pull, 5″', 'bar_pull', [5.5, 0.5, 1.25]],
    ])
    for (const h of STARTER_HARDWARE) expect(HardwareTypeSchema.parse(h)).toEqual(h)
  })
})
