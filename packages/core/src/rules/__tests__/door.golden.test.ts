import { describe, it, expect } from 'vitest'
import {
  HardwareTypeSchema,
  SHAKER_CABINET_DOOR_OPS,
  SLAB_DOOR_OPS,
  STARTER_HARDWARE,
  THREE_PANEL_DOOR_OPS,
  applyOps,
  buildStarterPieces,
  fitPanel,
  generateCutlist,
  jointLayout,
  recomputeWarnings,
  validateOps,
  worldAABB,
} from '../../index.js'
import type { Board, CutlistOpts, CutlistSpecies, Model } from '../../index.js'

// The golden test for Brian's pocket door (Task 10): the starter doors are built from their
// op lists through the app's own validateOps + applyOps (rules/starters), and every number
// the screen will show for the 42 × 80 three-panel door is pinned here end to end.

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
const withCopies = (m: Model, id: string): Board[] => m.boards.filter((b) => b.id === id || b.generated?.from === id)
const panels = (m: Model) => withCopies(m, 'brd_panel')
const rails = (m: Model) => [get(m, 'brd_rail_top'), get(m, 'brd_rail_bottom'), ...withCopies(m, 'brd_rail_mid')]

const layout = (m: Model, jointId: string) => {
  const j = m.joints.find((x) => x.id === jointId)
  if (!j || j.type !== 'mortise_tenon') throw new Error(`no mortise and tenon ${jointId}`)
  const lay = jointLayout(get(m, j.a), get(m, j.b), j.params)
  if (!lay) throw new Error(`no layout for ${jointId}`)
  return lay
}
const width = (band: [number, number] | null) => (band ? band[1] - band[0] : 0)

const warningCodes = (m: Model) => recomputeWarnings(m).map((w) => w.code)

// The batch the screen's fix button sends for "Remove the middle rail" (Task 7 refuses the
// rail's removal on its own): one rect opening between the bottom and top rails, the panel
// moved to it, the gaps opening and then the rail removed.
const REMOVE_MIDDLE_RAIL: unknown[] = [
  {
    op: 'add_opening',
    opening: {
      id: 'opn_panel',
      name: 'Panel',
      kind: 'rect',
      plane: 'xy',
      lo: [{ of: 'brd_stile_l', at: 'max' }, { of: 'brd_rail_bottom', at: 'max' }],
      hi: [{ of: 'brd_stile_r', at: 'min' }, { of: 'brd_rail_top', at: 'min' }],
    },
  },
  { op: 'set_placement', id: 'brd_panel', place: { kind: 'fills', opening: 'opn_panel', fit: 'groove' } },
  { op: 'remove_opening', id: 'opn_gaps' },
  { op: 'remove_board', id: 'brd_rail_mid' },
]

describe('the pocket door, golden', () => {
  it('three-panel door, 42 x 80', () => {
    const m = starter('Three-panel door')
    expect(m.piece?.size).toEqual([42, 80, 1.75])

    // Stiles 80 × 5 × 1.75.
    for (const id of ['brd_stile_l', 'brd_stile_r']) expect(get(m, id).dims).toEqual({ l: 80, w: 5, t: 1.75 })

    // Rails 38 long: top 5, bottom 10, two middle 5.
    expect(get(m, 'brd_rail_top').dims).toEqual({ l: 38, w: 5, t: 1.75 })
    expect(get(m, 'brd_rail_bottom').dims).toEqual({ l: 38, w: 10, t: 1.75 })
    const mids = withCopies(m, 'brd_rail_mid')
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
    const topRow = cut.rows.find((r) => r.boardIds.includes('brd_rail_top'))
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
    for (const id of ['jnt_top_l', 'jnt_top_r']) {
      const lay = layout(m, id)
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
    for (const id of ['jnt_bottom_l', 'jnt_bottom_r']) {
      const lay = layout(m, id)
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
    // Middle rails, the copy too: 1/2″ shoulders, a 4″ tenon, no haunch.
    const midJoints = m.joints.filter((j) => j.id.startsWith('jnt_mid_'))
    expect(midJoints).toHaveLength(4)
    for (const j of midJoints) {
      const lay = layout(m, j.id)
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
    const m = change(starter('Three-panel door'), [{ op: 'set_number', name: 'mid_rails', value: 3 }])
    expect(withCopies(m, 'brd_rail_mid')).toHaveLength(3)
    const ps = panels(m)
    expect(ps).toHaveLength(4)
    for (const p of ps) expect(p.dims.w).toBeCloseTo((65 - 15) / 4, 9) // 12.5
  })

  it('resized to a 15 x 30 cabinet door', () => {
    const door = starter('Three-panel door')
    // One batch: number by number, it would pass through refused states (a 2 1/4″ stile with
    // the tenon still 3″ long).
    const m = change(door, [
      { op: 'set_piece_size', size: [15, 30, 0.75] },
      { op: 'set_number', name: 'stile_w', value: 2.25 },
      { op: 'set_number', name: 'top_rail_w', value: 2.25 },
      { op: 'set_number', name: 'bottom_rail_w', value: 2.75 },
      { op: 'set_number', name: 'mid_rail_w', value: 2.25 },
      { op: 'set_number', name: 'mid_rails', value: 1 },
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

    // The piece's size and the stile width alone leave the 3″ tenon in a 2 1/4″ stile.
    const refused = validateOps(
      [
        { op: 'set_piece_size', size: [15, 30, 0.75] },
        { op: 'set_number', name: 'stile_w', value: 2.25 },
      ],
      door,
    )
    expect(refused.ok).toBe(false)
    expect(refused.rule_errors.map((e) => e.code)).toContain('RULE_TENON_TOO_LONG')
  })

  it('Shaker cabinet door with stub tenons', () => {
    const m = starter('Shaker cabinet door')
    expect(m.piece?.size).toEqual([15, 30, 0.75])
    // Each rail: 10.5 between the stiles + a 3/8″ stub into each stile's groove.
    for (const id of ['brd_rail_top', 'brd_rail_bottom']) expect(get(m, id).dims.l).toBeCloseTo(11.25, 9)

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
    const row = generateCutlist(m, OPTS).rows.find((r) => r.boardIds.includes('brd_panel'))
    expect(row?.notes.some((n) => n.startsWith('pin each panel'))).toBe(false)
    expect(warningCodes(m)).not.toContain('JOINT_PRECONDITION_FAILED')
  })

  it('removing the middle rail', () => {
    const m = change(starter('Three-panel door'), REMOVE_MIDDLE_RAIL)
    expect(withCopies(m, 'brd_rail_mid')).toEqual([])
    expect(m.openings.map((o) => o.id)).toEqual(['opn_panel'])
    const ps = panels(m)
    expect(ps).toHaveLength(1)
    expect(ps[0].dims.l).toBe(32)
    expect(ps[0].dims.w).toBe(65)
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
    expect(get(resized, 'brd_slab').dims).toEqual({ l: 32, w: 18, t: 0.75 })
    fills(resized, [18, 32, 0.75])
  })

  it('starters build without refusals', () => {
    // The op lists are plain data, as a client would send them.
    for (const ops of [THREE_PANEL_DOOR_OPS, SHAKER_CABINET_DOOR_OPS, SLAB_DOOR_OPS]) {
      expect(JSON.parse(JSON.stringify(ops))).toEqual(ops)
    }
    const starters = buildStarterPieces()
    expect(starters.map((s) => s.name)).toEqual(['Three-panel door', 'Shaker cabinet door', 'Slab door'])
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
    expect(STARTER_HARDWARE.map((h) => [h.name, h.kind, h.size])).toEqual([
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
