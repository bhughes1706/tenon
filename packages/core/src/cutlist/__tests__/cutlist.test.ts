import { describe, it, expect } from 'vitest'
import type { Board, Joint, Model } from '../../index.js'
import { generateCutlist, roughThickness, type CutlistOpts } from '../index.js'

const board = (over: Partial<Board> & { id: string }): Board =>
  ({
    name: over.id,
    kind: 'board',
    dims: { l: 24, w: 3, t: 0.75 },
    species: 'spc_red_oak',
    grain: 'x',
    sawn: 'flat',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    qty: 1,
    tags: [],
    locked: false,
    glue_up: null,
    edge_grooves: [],
    panel_fit: null,
    ...over,
  }) as Board

const joint = (type: string, a: string, b: string, params: Record<string, unknown> = {}): Joint =>
  ({ id: `jnt_${type}`, type, a, b, enabled: true, params }) as unknown as Joint

const model = (boards: Board[], joints: Joint[] = []): Model => ({ boards, joints } as unknown as Model)

const OPTS: CutlistOpts = {
  species: {
    spc_red_oak: { kind: 'solid', cost_bf: 5.5, common_name: 'Red Oak' },
    spc_walnut: { kind: 'solid', cost_bf: 12, common_name: 'Walnut' },
    spc_bb_ply_34: { kind: 'sheet', cost_bf: 70, common_name: 'Baltic Birch Ply 3/4"' },
  },
  wasteFactorSolid: 0.2,
  wasteFactorSheet: 0.1,
}

describe('roughThickness (§7.2 thresholds)', () => {
  it('rounds up to the next standard quarter', () => {
    expect(roughThickness(0.75)).toBe(1.0) // 4/4
    expect(roughThickness(13 / 16)).toBe(1.0) // boundary inclusive
    expect(roughThickness(0.82)).toBe(1.25) // 5/4
    expect(roughThickness(1.0)).toBe(1.25)
    expect(roughThickness(1 + 1 / 16)).toBe(1.25)
    expect(roughThickness(1.1)).toBe(1.5) // 6/4
    expect(roughThickness(1.32)).toBe(2.0) // 8/4
    expect(roughThickness(1.82)).toBe(3.0) // 12/4
    expect(roughThickness(2.5)).toBe(3.0)
  })
})

describe('generateCutlist', () => {
  it('computes rough dims and board feet for a single solid board (rounded up per row)', () => {
    const r = generateCutlist(model([board({ id: 'brd_1' })]), OPTS)
    expect(r.rows).toHaveLength(1)
    const row = r.rows[0]
    expect(row.rough).toEqual({ l: 25, w: 3.25, t: 1.0 }) // +1", +1/4", 4/4
    expect(row.thicknessLabel).toBe('4/4')
    // (1.0 × 3.25 × 25)/144 = 0.564 → ceil = 1 bf
    expect(row.boardFeet).toBe(1)
    expect(row.areaFt2).toBe(0)
  })

  it('merges identical boards and multiplies qty', () => {
    const r = generateCutlist(
      model([board({ id: 'brd_1' }), board({ id: 'brd_2' }), board({ id: 'brd_3', qty: 2 })]),
      OPTS,
    )
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].qty).toBe(4)
    expect(r.rows[0].boardIds).toEqual(['brd_1', 'brd_2', 'brd_3'])
    // 0.564 × 4 = 2.257 → ceil = 3 bf
    expect(r.rows[0].boardFeet).toBe(3)
  })

  it('does not merge rows with different species or machining notes', () => {
    const a = board({ id: 'brd_a' })
    const b = board({ id: 'brd_b', species: 'spc_walnut' })
    const c = board({ id: 'brd_c' }) // identical to a, but will get a dado note
    const d = board({ id: 'brd_d', dims: { l: 24, w: 3, t: 0.5 } })
    const m = model([a, b, c, d], [joint('housing', 'brd_c', 'brd_d')])
    const r = generateCutlist(m, OPTS)
    // a alone; b (walnut); c (has dado note); d (different thickness + receives the shelf)
    expect(r.rows).toHaveLength(4)
    const withNote = r.rows.find((row) => row.notes.length > 0)
    expect(withNote?.boardIds).toEqual(['brd_c'])
  })

  it('per-species materials summary applies waste factor and species cost', () => {
    const m = model([board({ id: 'brd_1' }), board({ id: 'brd_2', species: 'spc_walnut' })])
    const r = generateCutlist(m, OPTS)
    const oak = r.materials.find((x) => x.species === 'spc_red_oak')!
    expect(oak.netBoardFeet).toBe(1)
    expect(oak.wasteFactor).toBe(0.2)
    expect(oak.grossBoardFeet).toBe(2) // ceil(1 × 1.2)
    expect(oak.cost).toBe(11) // 2 × 5.50
    const walnut = r.materials.find((x) => x.species === 'spc_walnut')!
    expect(walnut.cost).toBe(24) // 2 × 12
    expect(r.totalCost).toBe(35)
  })

  it('sheet goods use ft² and per-sheet cost', () => {
    const sheet = board({
      id: 'brd_s',
      kind: 'sheet',
      species: 'spc_bb_ply_34',
      dims: { l: 48, w: 24, t: 0.75 },
      qty: 2,
    })
    const r = generateCutlist(model([sheet]), OPTS)
    const row = r.rows[0]
    expect(row.kind).toBe('sheet')
    expect(row.areaFt2).toBe(16) // (48×24)/144 = 8 ft² × 2
    expect(row.boardFeet).toBe(0)
    const mat = r.materials[0]
    expect(mat.grossAreaFt2).toBe(17.6) // 16 × 1.1
    expect(mat.sheets).toBe(1) // ceil(17.6 / 32)
    expect(mat.cost).toBe(70)
  })

  it('flags unknown species with a warning and zero cost', () => {
    const m = model([board({ id: 'brd_x', species: 'spc_unobtanium' })])
    const r = generateCutlist(m, OPTS)
    expect(r.warnings.some((w) => w.code === 'UNKNOWN_SPECIES')).toBe(true)
    expect(r.materials[0].cost).toBe(0)
    expect(r.rows[0].speciesName).toBe('spc_unobtanium') // falls back to the id
  })

  it('surfaces machining notes on the row (M&T)', () => {
    const stile = board({ id: 'brd_a', dims: { l: 30, w: 2, t: 1.5 } })
    // M&T notes read the real joint layout: the rail runs along z through the stile's
    // 1-1/2 thickness (z from −3/4 to 19-1/4), its width along the stile's length.
    const rail = board({ id: 'brd_b', dims: { l: 20, w: 3, t: 0.75 }, transform: { pos: [0, 0, 9.25], rot: [90, 0, 90] } })
    const r = generateCutlist(model([stile, rail], [joint('mortise_tenon', 'brd_a', 'brd_b')]), OPTS)
    const railRow = r.rows.find((row) => row.boardIds.includes('brd_b'))!
    expect(railRow.notes).toEqual(['tenon 1/4 × 2-1/4 × 1-1/2', '18-1/2 between shoulders'])
  })
})

describe('loose tenons (designer part A, Task 2)', () => {
  const groove = (id: string, edge: 'top' | 'bottom') =>
    ({ id, edge, depth: 0.5, width: 0.5, offset: 0, stopped: false, stop_near: null, stop_far: null }) as Board['edge_grooves'][number]
  // The pocket door's stiles (5″ × 1¾″, standing on world Y, ½ × ½ groove on the inside
  // edge) and a 32″ walnut top rail (5″, grooved on its bottom edge) cut to meet both.
  const left = board({
    id: 'brd_left', dims: { l: 30, w: 5, t: 1.75 },
    transform: { pos: [2.5, 15, 0.875], rot: [0, 0, 90] }, edge_grooves: [groove('egv_l', 'bottom')],
  })
  const right = board({
    id: 'brd_right', dims: { l: 30, w: 5, t: 1.75 },
    transform: { pos: [39.5, 15, 0.875], rot: [0, 0, 90] }, edge_grooves: [groove('egv_r', 'top')],
  })
  const top = board({
    id: 'brd_top', species: 'spc_walnut', dims: { l: 32, w: 5, t: 1.75 },
    transform: { pos: [21, 27.5, 0.875], rot: [0, 0, 0] }, edge_grooves: [groove('egv_t', 'bottom')],
  })
  const LOOSE = { haunch: 'square', thickness: 0.5, loose: true, depth: 3 }
  const both = () =>
    model(
      [left, right, top],
      [
        { ...joint('mortise_tenon', 'brd_left', 'brd_top', LOOSE), id: 'jnt_left' } as Joint,
        { ...joint('mortise_tenon', 'brd_right', 'brd_top', LOOSE), id: 'jnt_right' } as Joint,
      ],
    )

  it('loose tenons get their own row', () => {
    const r = generateCutlist(both(), OPTS)
    const looseRows = r.rows.filter((row) => row.notes.some((n) => n.startsWith('loose tenon')))
    expect(looseRows).toHaveLength(1)
    const row = looseRows[0]
    expect(row.qty).toBe(2)
    // 2 × 3 − 1/16 long, the band's 3-3/8 wide, the tenon's 1/2 thick
    expect(row.finished.l).toBeCloseTo(5 + 15 / 16, 10)
    expect(row.finished.w).toBeCloseTo(3.375, 10)
    expect(row.finished.t).toBeCloseTo(0.5, 10)
    expect(row.species).toBe('spc_walnut')
    expect(row.speciesName).toBe('Walnut')
    expect(row.kind).toBe('solid')
    expect(row.notes[0]).toContain("can't bottom out")
    expect(row.notes[0]).toContain('two 3-deep mortises')
    expect(row.boardIds).toEqual(['brd_top'])
    // same rough allowances and board feet as any solid row
    expect(row.rough.l).toBeCloseTo(5 + 15 / 16 + 1, 10)
    expect(row.rough.w).toBeCloseTo(3.375 + 0.25, 10)
    expect(row.rough.t).toBe(roughThickness(0.5))
    expect(row.boardFeet).toBe(Math.ceil(((row.rough.t * row.rough.w * row.rough.l) / 144) * 2))
    // it is listed after the boards
    expect(r.rows[r.rows.length - 1]).toBe(row)
  })

  it("counts the rail's qty: two of the rail need two of each loose tenon", () => {
    const m = both()
    m.boards = m.boards.map((b) => (b.id === 'brd_top' ? { ...b, qty: 2 } : b))
    const r = generateCutlist(m, OPTS)
    const row = r.rows.find((x) => x.notes.some((n) => n.startsWith('loose tenon')))!
    expect(row.qty).toBe(4) // two joints × two rails
    expect(row.boardFeet).toBe(Math.ceil(((row.rough.t * row.rough.w * row.rough.l) / 144) * 4))
    expect(r.rows.find((x) => x.boardIds.includes('brd_top'))!.qty).toBe(2)
  })

  it('a rotated assembly gets the same loose-tenon row', () => {
    // The same door corner turned 30° about world Z as one piece.
    const th = (30 * Math.PI) / 180
    const turn = (bd: Board): Board => {
      const [x, y, z] = bd.transform.pos
      const [rx, ry, rz] = bd.transform.rot
      return {
        ...bd,
        transform: {
          pos: [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th), z],
          rot: [rx, ry, rz + 30],
        },
      }
    }
    const turned = model(
      [turn(left), turn(right), turn(top)],
      [
        { ...joint('mortise_tenon', 'brd_left', 'brd_top', LOOSE), id: 'jnt_left' } as Joint,
        { ...joint('mortise_tenon', 'brd_right', 'brd_top', LOOSE), id: 'jnt_right' } as Joint,
      ],
    )
    const r = generateCutlist(turned, OPTS)
    const row = r.rows.find((x) => x.notes.some((n) => n.startsWith('loose tenon')))!
    expect(row.qty).toBe(2)
    expect(row.finished.l).toBeCloseTo(5 + 15 / 16, 10)
    expect(row.finished.w).toBeCloseTo(3.375, 10)
    expect(row.finished.t).toBeCloseTo(0.5, 10)
    const rail = r.rows.find((x) => x.boardIds.includes('brd_top'))!
    expect(rail.notes).toContain('mortise each end 3 deep for a loose tenon 3-3/8 wide, 1/2 thick')
  })

  it('the rail and stiles get their loose-tenon mortise notes', () => {
    const r = generateCutlist(both(), OPTS)
    const rail = r.rows.find((row) => row.boardIds.includes('brd_top'))!
    expect(rail.notes).toContain('mortise each end 3 deep for a loose tenon 3-3/8 wide, 1/2 thick')
    expect(rail.notes).toContain('32 between shoulders') // the rail is cut to the span
    const stile = r.rows.find((row) => row.boardIds.includes('brd_left'))!
    expect(stile.notes).toContain('mortise 1/2 × 3-3/8, 3 deep')
    expect(stile.notes.some((n) => n.includes('through'))).toBe(false)
  })
})

describe('glue_up strip math (§3.1)', () => {
  it('splits a glued-up panel into N strips with a per-strip glue-line allowance', () => {
    const panel = board({
      id: 'brd_top',
      kind: 'panel',
      dims: { l: 30, w: 15, t: 0.75 },
      glue_up: { max_strip_width: 5.5, strips: 3 },
    })
    const r = generateCutlist(model([panel]), OPTS)
    expect(r.rows).toHaveLength(1)
    const row = r.rows[0]
    // 3 strips of 15/3 = 5" wide each
    expect(row.qty).toBe(3)
    expect(row.finished).toEqual({ l: 30, w: 5, t: 0.75 })
    // rough width: 5 + 1/8 (glue line) + 1/4 (standard) = 5.375
    expect(row.rough).toEqual({ l: 31, w: 5.375, t: 1.0 })
    expect(row.notes).toContain('glue-up: 3 strips × 5 wide, alternate grain orientation')
  })

  it('flags a wide panel with no glue_up as WIDE_PANEL_NO_GLUEUP', () => {
    const panel = board({ id: 'brd_wide', kind: 'panel', dims: { l: 20, w: 6, t: 0.75 } })
    const r = generateCutlist(model([panel]), OPTS)
    const w = r.warnings.find((x) => x.code === 'WIDE_PANEL_NO_GLUEUP')
    expect(w).toBeDefined()
    expect(w?.boards).toEqual(['brd_wide'])
  })

  it('does not flag a panel at or under the default 5.5" max_strip_width', () => {
    const panel = board({ id: 'brd_ok', kind: 'panel', dims: { l: 20, w: 5.5, t: 0.75 } })
    const r = generateCutlist(model([panel]), OPTS)
    expect(r.warnings.some((x) => x.code === 'WIDE_PANEL_NO_GLUEUP')).toBe(false)
  })
})

describe('panel auto-sizing (§3.4)', () => {
  const PANEL_OPTS: CutlistOpts = {
    ...OPTS,
    species: { ...OPTS.species, spc_test_panel: { kind: 'solid', cost_bf: 5, common_name: 'Test Panel Species', shrink_tan_pct: 10 } },
  }

  it('sizes the blank from opening + 2×groove_depth − movement gap across the grain, − 1/8 along it', () => {
    const panel = board({
      id: 'brd_panel',
      kind: 'panel',
      species: 'spc_test_panel',
      dims: { l: 24, w: 10, t: 0.75 }, // opening: 24 long (∥ grain), 10 wide (⊥ grain)
      grain: 'x',
      panel_fit: { groove_depth: 0.375, cut_at: 'dry' },
    })
    const r = generateCutlist(model([panel]), PANEL_OPTS)
    const row = r.rows[0]
    // movement (⊥ grain): 10 × 10 ÷ 100 ÷ 30 × 4 = 0.1333 → rounded up to 3/16 = 0.1875
    // l (along grain): 24 + 2×0.375 − 1/8 end clearance = 24.625
    // w (cross grain): 10 + 2×0.375 − 0.1875 = 10.5625
    expect(row.finished.l).toBeCloseTo(24.625, 10)
    expect(row.finished.w).toBeCloseTo(10.5625, 10)
    expect(row.finished.t).toBe(0.75)
    expect(row.notes.some((n) => n.startsWith('float panel: opening 24 × 10'))).toBe(true)
  })

  it('mcSwing in the options scales the movement the blank leaves out', () => {
    const panel = board({
      id: 'brd_panel',
      kind: 'panel',
      species: 'spc_test_panel',
      dims: { l: 24, w: 10, t: 0.75 },
      panel_fit: { groove_depth: 0.375, cut_at: 'dry' },
    })
    // swing 8: 10 × 10 ÷ 100 ÷ 30 × 8 = 0.2667 → 5/16 = 0.3125; w = 10.75 − 0.3125 = 10.4375
    const r = generateCutlist(model([panel]), { ...PANEL_OPTS, mcSwing: 8 })
    expect(r.rows[0].finished.w).toBeCloseTo(10.4375, 10)
  })

  it('a panel without panel_fit is treated as a single solid board (dims pass through)', () => {
    const panel = board({ id: 'brd_flat', kind: 'panel', dims: { l: 20, w: 5, t: 0.75 } })
    const r = generateCutlist(model([panel]), OPTS)
    expect(r.rows[0].finished).toEqual({ l: 20, w: 5, t: 0.75 })
    expect(r.rows[0].notes).toEqual([])
  })

  it('falls back to zero movement gap when the species has no shrink_tan_pct', () => {
    const panel = board({
      id: 'brd_unknown_shrink',
      kind: 'panel',
      dims: { l: 24, w: 10, t: 0.75 },
      panel_fit: { groove_depth: 0.375, cut_at: 'dry' },
    })
    // OPTS' spc_red_oak has no shrink_tan_pct set
    const r = generateCutlist(model([panel]), OPTS)
    expect(r.rows[0].finished.w).toBeCloseTo(10.75, 10) // 10 + 2×0.375, no subtraction
    expect(r.rows[0].finished.l).toBeCloseTo(24.625, 10) // 24 + 0.75 − 1/8 end clearance
  })
})

describe('panel movement notes and warnings (designer part A)', () => {
  const OAK_OPTS: CutlistOpts = {
    ...OPTS,
    species: {
      ...OPTS.species,
      spc_white_oak: { kind: 'solid', cost_bf: 9, common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 },
    },
  }
  // 32 in across the grain; grain x → cross-grain is the width, local Y (world Y unrotated)
  const wide = (over: Partial<Board> = {}) =>
    board({
      id: 'brd_wide',
      name: 'center panel',
      kind: 'panel',
      species: 'spc_white_oak',
      dims: { l: 20, w: 32, t: 0.5 },
      panel_fit: { groove_depth: 0.375, cut_at: 'dry' },
      ...over,
    })

  it('warns when a panel sits under 1/4 in each groove', () => {
    // flat: movement 0.5 → bearing 3/8 − 1/4 = 1/8
    const r = generateCutlist(model([wide()]), OAK_OPTS)
    const w = r.warnings.find((x) => x.code === 'PANEL_SHALLOW_IN_GROOVE')
    expect(w).toBeDefined()
    expect(w?.boards).toEqual(['brd_wide'])
    expect(w?.msg).toContain('center panel')
    expect(w?.msg).toContain('1/8')
    expect(w?.msg).toContain('quartersawn')
  })

  it('does not warn at exactly 1/4 in (quartersawn: movement 1/4 → bearing 3/8 − 1/8)', () => {
    const r = generateCutlist(model([wide({ sawn: 'quarter' })]), OAK_OPTS)
    expect(r.warnings.some((x) => x.code === 'PANEL_SHALLOW_IN_GROOVE')).toBe(false)
  })

  it('does not warn for a panel with no panel_fit, or a board that is not a panel', () => {
    const plain = board({ id: 'brd_p', kind: 'panel', dims: { l: 20, w: 32, t: 0.5 } })
    expect(generateCutlist(model([plain]), OAK_OPTS).warnings.some((x) => x.code === 'PANEL_SHALLOW_IN_GROOVE')).toBe(false)
  })

  it('a panel that moves up and down says to pin it', () => {
    // flat: bearingUnpinned = 3/8 − 1/2 = −1/8 → would leave the top groove
    const up = generateCutlist(model([wide()]), OAK_OPTS).rows[0].notes
    const pin = up.find((n) => n.startsWith('pin each panel at mid-height through each stile'))
    expect(pin).toBeDefined()
    expect(pin).toContain('stays centred')
    expect(pin).toContain('1/8')
    // quartersawn: bearingUnpinned = 3/8 − 1/4 = 1/8, still left in the top groove
    const qs = generateCutlist(model([wide({ sawn: 'quarter' })]), OAK_OPTS).rows[0].notes
    expect(qs.find((n) => n.startsWith('pin each panel'))).toContain('leave 1/8 in the top groove')
  })

  it('a panel turned a quarter about Z (cross-grain horizontal) does not say to pin it', () => {
    const turned = wide({ transform: { pos: [0, 0, 0], rot: [0, 0, 90] } })
    const notes = generateCutlist(model([turned]), OAK_OPTS).rows[0].notes
    expect(notes.some((n) => n.startsWith('pin each panel'))).toBe(false)
  })

  it('a thick panel says to rabbet its edge', () => {
    const thick = wide({
      dims: { l: 20, w: 12, t: 0.75 },
      panel_fit: { groove_depth: 0.5, groove_width: 0.5, cut_at: 'dry' },
    })
    const notes = generateCutlist(model([thick]), OAK_OPTS).rows[0].notes
    expect(notes).toContain('rabbet the front edges to a 1/2 tongue, 5/8 wide')
    // not rabbeted when the panel is no thicker than the groove
    const thin = wide({ panel_fit: { groove_depth: 0.5, groove_width: 0.5, cut_at: 'dry' } })
    expect(generateCutlist(model([thin]), OAK_OPTS).rows[0].notes.some((n) => n.startsWith('rabbet'))).toBe(false)
  })

  it('cut_at moves the blank: dry 32.25, mid 32.5, humid 32.75 wide', () => {
    const at = (cut_at: 'dry' | 'mid' | 'humid') =>
      generateCutlist(model([wide({ panel_fit: { groove_depth: 0.375, cut_at } })]), OAK_OPTS).rows[0].finished.w
    expect([at('dry'), at('mid'), at('humid')]).toEqual([32.25, 32.5, 32.75])
  })

  it('shows the arithmetic to 1/32 even at 1/16 display precision', () => {
    // opening 55/3 → 18 11/32; movement 5/16
    const p = wide({
      dims: { l: 32, w: 55 / 3, t: 0.5 },
      panel_fit: { groove_depth: 0.5, cut_at: 'dry' },
    })
    const r = generateCutlist(model([p]), { ...OAK_OPTS, fractionPrecision: 16 })
    expect(r.rows[0].notes[0]).toContain('opening 32 × 18-11/32')
    expect(r.rows[0].finished.w).toBeCloseTo(19 + 1 / 32, 10)
  })
})
