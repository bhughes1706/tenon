import { describe, it, expect } from 'vitest'
import type { Board } from '../../index.js'
import { fitPanel } from '../panel.js'
import type { CutlistSpecies } from '../cutlist.js'

// White oak, USDA Wood Handbook: 10.5% tangential, 5.6% radial.
const WHITE_OAK: CutlistSpecies = {
  kind: 'solid',
  cost_bf: 9,
  common_name: 'White Oak',
  shrink_tan_pct: 10.5,
  shrink_rad_pct: 5.6,
}

const panel = (over: Partial<Board> = {}): Board =>
  ({
    id: 'brd_panel',
    name: 'panel',
    kind: 'panel',
    dims: { l: 20, w: 32, t: 0.5 },
    species: 'spc_white_oak',
    grain: 'x',
    sawn: 'flat',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    qty: 1,
    tags: [],
    locked: false,
    glue_up: null,
    edge_grooves: [],
    edge_profiles: [],
    panel_fit: { groove_depth: 0.375, cut_at: 'dry' },
    ...over,
  }) as Board

describe('fitPanel — seasonal movement (§3.4)', () => {
  it('flat-sawn white oak, 32 in across the grain', () => {
    // raw movement = 32 × 10.5 ÷ 100 ÷ 30 × 4 = 0.448 → 8/16
    const f = fitPanel(panel(), WHITE_OAK)
    expect(f.crossGrainAxis).toBe('w')
    expect(f.movement).toBe(0.5)
    expect(f.movementGap).toBe(0.5)
    expect(f.w).toBeCloseTo(32 + 0.75 - 0.5, 10) // 32.25
    expect(f.l).toBeCloseTo(20 + 0.75 - 0.125, 10) // 20.625
    expect(f.bearing).toBeCloseTo(0.375 - 0.25, 10) // 0.125
    expect(f.bearingUnpinned).toBeCloseTo(0.375 - 0.5, 10) // −0.125
    expect(f.rabbet).toBeNull()
  })

  it('quartersawn uses radial shrinkage', () => {
    // raw = 32 × 5.6 ÷ 3000 × 4 = 0.2389 → 4/16; bearing = 3/8 − 1/8
    const f = fitPanel(panel({ sawn: 'quarter' }), WHITE_OAK)
    expect(f.movement).toBe(0.25)
    expect(f.bearing).toBe(0.25) // exact, so the 1/4 in minimum is met without a tolerance
    expect(f.bearingUnpinned).toBe(0.125)
  })

  it('swing scales the movement', () => {
    // mcSwing 2: raw 0.224 → 4/16
    expect(fitPanel(panel(), WHITE_OAK, 2).movement).toBe(0.25)
  })

  it('defaults the swing to 4', () => {
    expect(fitPanel(panel(), WHITE_OAK).movement).toBe(fitPanel(panel(), WHITE_OAK, 4).movement)
  })

  it('moisture when cut: dry leaves out all of the movement, mid half, humid none', () => {
    const at = (cut_at: 'dry' | 'mid' | 'humid') =>
      fitPanel(panel({ panel_fit: { groove_depth: 0.375, cut_at } }), WHITE_OAK)
    const dry = at('dry')
    const mid = at('mid')
    const humid = at('humid')
    expect(dry.w).toBeCloseTo(32.25, 10)
    expect(mid.w).toBeCloseTo(32.5, 10)
    expect(humid.w).toBeCloseTo(32.75, 10)
    expect([dry.movementGap, mid.movementGap, humid.movementGap]).toEqual([0.5, 0.25, 0])
    // the bearing is the panel at its driest, whatever it was cut at
    for (const f of [dry, mid, humid]) {
      expect(f.movement).toBe(0.5)
      expect(f.bearing).toBeCloseTo(0.125, 10)
    }
  })

  it('opening rounds to 1/32 before summing', () => {
    // 55/3 = 18.3333 → 18 11/32 = 18.34375; raw 18.34375 × 0.014 = 0.2568 → 5/16
    const f = fitPanel(
      panel({
        dims: { l: 32, w: 55 / 3, t: 0.5 },
        panel_fit: { groove_depth: 0.5, cut_at: 'dry' },
      }),
      WHITE_OAK,
    )
    expect(f.movement).toBe(0.3125)
    expect(f.w).toBeCloseTo(18.34375 + 1 - 0.3125, 10) // 19 1/32
    expect(f.l).toBeCloseTo(32 + 1 - 0.125, 10) // 32.875
    expect(f.bearing).toBeCloseTo(0.34375, 10) // 11/32
    expect(f.bearingUnpinned).toBeCloseTo(0.1875, 10) // 3/16
  })

  it('a panel thicker than its groove gets a rabbet', () => {
    const thick = fitPanel(
      panel({
        dims: { l: 20, w: 12, t: 0.75 },
        panel_fit: { groove_depth: 0.5, groove_width: 0.5, cut_at: 'dry' },
      }),
      WHITE_OAK,
    )
    expect(thick.rabbet).toEqual({ tongue: 0.5, width: 0.625 })
    const thin = fitPanel(
      panel({
        dims: { l: 20, w: 12, t: 0.5 },
        panel_fit: { groove_depth: 0.5, groove_width: 0.5, cut_at: 'dry' },
      }),
      WHITE_OAK,
    )
    expect(thin.rabbet).toBeNull()
  })

  it('species without shrinkage gets no movement', () => {
    const f = fitPanel(panel(), { kind: 'solid', cost_bf: 1, common_name: 'Mystery' })
    expect(f.movement).toBe(0)
    expect(f.movementGap).toBe(0)
    expect(f.w).toBeCloseTo(32.75, 10) // no movement across the grain
    expect(f.l).toBeCloseTo(20.625, 10) // the 1/8 end clearance, along the grain only
    expect(f.bearing).toBeCloseTo(0.375, 10)
  })

  it('quartersawn without radial data falls back to tangential', () => {
    // only shrink_tan_pct 10.5: the larger (conservative) figure applies, 32 x 10.5 / 100 / 30 x 4 = 0.448 -> 1/2
    const tanOnly: CutlistSpecies = { kind: 'solid', cost_bf: 9, common_name: 'White Oak', shrink_tan_pct: 10.5 }
    const f = fitPanel(panel({ sawn: 'quarter' }), tanOnly)
    expect(f.movement).toBe(0.5)
    expect(f.movementGap).toBe(0.5)
    // radial data present still wins for quartersawn
    expect(fitPanel(panel({ sawn: 'quarter' }), WHITE_OAK).movement).toBe(0.25)
    // no shrinkage data at all is still movement 0, quartersawn or not
    const none: CutlistSpecies = { kind: 'solid', cost_bf: 9, common_name: 'Mystery' }
    expect(fitPanel(panel({ sawn: 'quarter' }), none).movement).toBe(0)
    expect(fitPanel(panel({ sawn: 'quarter' }), undefined).movement).toBe(0)
  })

  it('an exact 1/16 multiple is not pushed up a step by float noise', () => {
    // 45 × 2.5 ÷ 100 ÷ 30 × 5 = 0.1875 = 3/16 exactly, but in floats it comes out
    // 0.1875000000000000x; rounding up without a tolerance would give 4/16.
    const f = fitPanel(
      panel({ dims: { l: 20, w: 45, t: 0.5 } }),
      { kind: 'solid', cost_bf: 1, common_name: 'Test', shrink_tan_pct: 2.5 },
      5,
    )
    expect(f.movement).toBe(0.1875)
  })

  it('grain y makes the length the cross-grain axis', () => {
    const f = fitPanel(panel({ grain: 'y', dims: { l: 32, w: 20, t: 0.5 } }), WHITE_OAK)
    expect(f.crossGrainAxis).toBe('l')
    expect(f.movement).toBe(0.5)
    expect(f.l).toBeCloseTo(32.25, 10)
    expect(f.w).toBeCloseTo(20.625, 10)
  })

  it('crossGrainVertical follows the board rotation', () => {
    // grain x → cross-grain is the local Y axis; unrotated that is world Y
    expect(fitPanel(panel(), WHITE_OAK).crossGrainVertical).toBe(true)
    // a quarter turn about Z lays local Y along world X
    expect(fitPanel(panel({ transform: { pos: [0, 0, 0], rot: [0, 0, 90] } }), WHITE_OAK).crossGrainVertical).toBe(false)
    // grain y → cross-grain is local X; unrotated that is world X, a quarter turn about Z lifts it to Y
    expect(fitPanel(panel({ grain: 'y' }), WHITE_OAK).crossGrainVertical).toBe(false)
    expect(
      fitPanel(panel({ grain: 'y', transform: { pos: [0, 0, 0], rot: [0, 0, 90] } }), WHITE_OAK).crossGrainVertical,
    ).toBe(true)
  })

  it('a board without panel_fit passes through with nothing applicable', () => {
    const f = fitPanel(panel({ panel_fit: null }), WHITE_OAK)
    expect(f).toMatchObject({
      l: 20,
      w: 32,
      movement: 0,
      movementGap: 0,
      bearing: 0,
      bearingUnpinned: 0,
      crossGrainAxis: null,
      crossGrainVertical: false,
      grooveDepth: 0,
      rabbet: null,
    })
  })
})
