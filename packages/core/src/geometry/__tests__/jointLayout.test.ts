import { describe, it, expect } from 'vitest'
import { BoardSchema, type Board } from '../../board.js'
import { MortiseTenonParamsSchema, type Joint } from '../../joint.js'
import type { Model } from '../../model.js'
import { jointLayout } from '../jointLayout.js'
import { JOINT_FNS } from '../../eval/joints/index.js'
import { pairSolids } from '../../eval/joints/util.js'
import { machiningNotes } from '../../cutlist/notes.js'

const board = (spec: {
  id: string
  name?: string
  dims: { l: number; w: number; t: number }
  pos: [number, number, number]
  rot?: [number, number, number]
  grooves?: { edge: 'top' | 'bottom' | 'left' | 'right'; depth: number; width: number }[]
}): Board =>
  BoardSchema.parse({
    id: spec.id,
    name: spec.name ?? spec.id,
    dims: spec.dims,
    species: 'spc_white_oak',
    transform: { pos: spec.pos, rot: spec.rot ?? [0, 0, 0] },
    edge_grooves: (spec.grooves ?? []).map((g, i) => ({ id: `egv_${spec.id}${i}`, offset: 0, ...g })),
  })

const mt = (p: Record<string, unknown>) => MortiseTenonParamsSchema.parse(p)

// The pocket door's left stile: 5″ wide, 1¾″ thick, standing on world Y from 0 to 30
// (turned a quarter about Z, so its local −y edge — 'bottom' — faces the door's inside,
// world +x). Its panel groove is ½ × ½ on that edge.
const stile = board({
  id: 'brd_stile',
  name: 'left stile',
  dims: { l: 30, w: 5, t: 1.75 },
  pos: [2.5, 15, 0.875],
  rot: [0, 0, 90],
  grooves: [{ edge: 'bottom', depth: 0.5, width: 0.5 }],
})

// A rail along world X whose end enters the stile's inside edge (x = 5) by 3″.
// `y0` is the rail's bottom edge; its local 'bottom'/'top' edges are world −y/+y.
const rail = (
  id: string,
  width: number,
  y0: number,
  grooves: ('top' | 'bottom')[],
  engage = 3,
  name = id,
): Board =>
  board({
    id,
    name,
    dims: { l: 32, w: width, t: 1.75 },
    pos: [5 - engage + 16, y0 + width / 2, 0.875],
    grooves: grooves.map((edge) => ({ edge, depth: 0.5, width: 0.5 })),
  })

const TENON = { depth: 3, thickness: 0.5 }

// Bands measured up from the rail's bottom edge (world y).
const rel = (band: [number, number] | null, y0: number) => (band ? [band[0] - y0, band[1] - y0] : null)
const expectBand = (band: [number, number] | null, y0: number, lo: number, hi: number) => {
  const r = rel(band, y0)!
  expect(r[0]).toBeCloseTo(lo, 9)
  expect(r[1]).toBeCloseTo(hi, 9)
}

describe('jointLayout — the pocket door corners', () => {
  it('top rail: shoulder at the groove, haunch at the top', () => {
    // 5″ rail at the top of the stile (y 25–30), grooved ½″ on its bottom edge.
    // Shoulder ½ (the rail's groove), U = 5 − ½ = 4½, haunch L = U/4 = 1⅛, tenon 3⅜.
    const top = rail('brd_top', 5, 25, ['bottom'])
    const lay = jointLayout(stile, top, mt({ ...TENON, haunch: 'square' }))!
    expect(lay).not.toBeNull()
    expect(lay.tenonBands).toHaveLength(1)
    expectBand(lay.tenonBands[0], 25, 0.5, 3.875)
    expectBand(lay.haunchBand, 25, 3.875, 5)
    expect(lay.gapBand).toBeNull()
    expect(lay.shoulders.lo).toBeCloseTo(0.5, 9)
    expect(lay.shoulders.hi).toBeCloseTo(0, 9)
    expect(lay.tenonThk).toBe(0.5)
    expect(lay.depth).toBeCloseTo(3, 9)
    expect(lay.through).toBe(false)
    expect(lay.stub).toBe(false)
    expect(lay.loose).toBe(false)
  })

  it('bottom rail: double tenons with a stub between', () => {
    // 10″ rail at the bottom of the stile (y 0–10), grooved on its top edge.
    // Shoulder ½ at the top, U = 9½, haunch 2⅜ at the bottom, the rest (7⅛) in thirds.
    const bottom = rail('brd_bottom', 10, 0, ['top'])
    const lay = jointLayout(stile, bottom, mt({ ...TENON, haunch: 'square', twin: true }))!
    expectBand(lay.haunchBand, 0, 0, 2.375)
    expect(lay.tenonBands).toHaveLength(2)
    expectBand(lay.tenonBands[0], 0, 2.375, 4.75)
    expectBand(lay.gapBand, 0, 4.75, 7.125) // the groove-deep stub, tenon-thick
    expectBand(lay.tenonBands[1], 0, 7.125, 9.5)
    expect(lay.shoulders.lo).toBeCloseTo(0, 9)
    expect(lay.shoulders.hi).toBeCloseTo(0.5, 9)
  })

  it('middle rail: shoulders both sides, no haunch', () => {
    const mid = rail('brd_mid', 5, 12, ['top', 'bottom'])
    const lay = jointLayout(stile, mid, mt({ ...TENON, haunch: 'none' }))!
    expect(lay.tenonBands).toHaveLength(1)
    expectBand(lay.tenonBands[0], 12, 0.5, 4.5)
    expect(lay.haunchBand).toBeNull()
    expect(lay.gapBand).toBeNull()
    expect(lay.shoulders.lo).toBeCloseTo(0.5, 9)
    expect(lay.shoulders.hi).toBeCloseTo(0.5, 9)
  })

  it('thin tenon for the stock warns', () => {
    // ¼″ tenon in 1¾″ stock: under a quarter (7/16).
    const top = rail('brd_top', 5, 25, ['bottom'], 3, 'top rail')
    const pair = pairSolids(stile, top)
    const set = JOINT_FNS.mortise_tenon!(pair.a, pair.b, mt({ ...TENON, thickness: 0.25, haunch: 'square' }), {
      model: { boards: [stile, top], joints: [] } as unknown as Model,
      tol: 1 / 64,
    })
    const w = set.warnings.find((x) => x.code === 'TENON_THIN_FOR_STOCK')
    expect(w).toBeDefined()
    expect(w!.msg).toContain('top rail')
    expect(w!.msg).toContain('left stile')
    expect(w!.msg).toContain('0.563') // suggests a third of the stock, to 1/16: 9/16
    // the pocket door's ½″ tenon is fine
    const ok = JOINT_FNS.mortise_tenon!(pair.a, pair.b, mt({ ...TENON, haunch: 'square' }), {
      model: { boards: [stile, top], joints: [] } as unknown as Model,
      tol: 1 / 64,
    })
    expect(ok.warnings.map((x) => x.code)).not.toContain('TENON_THIN_FOR_STOCK')
  })

  it('loose tenon: the haunched band, no haunch', () => {
    // The top rail cut to meet the stile (its end touches x = 5).
    const top = rail('brd_top', 5, 25, ['bottom'], 0)
    const lay = jointLayout(stile, top, mt({ ...TENON, haunch: 'square', loose: true }))!
    expect(lay.loose).toBe(true)
    expect(lay.tenonBands).toHaveLength(1)
    expectBand(lay.tenonBands[0], 25, 0.5, 3.875)
    expect(lay.haunchBand).toBeNull()
    expect(lay.gapBand).toBeNull()
    expect(lay.depth).toBe(3)
    expect(lay.tenonThk).toBe(0.5)
    expect(lay.through).toBe(false)
  })
})

describe('jointLayout — a rotated assembly', () => {
  it('band widths do not depend on how the whole assembly is turned', () => {
    // The top-rail corner turned 30° about world Z as one piece: still square to each other.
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
    const top = rail('brd_top', 5, 25, ['bottom'])
    const lay = jointLayout(turn(stile), turn(top), mt({ ...TENON, haunch: 'square' }))!
    const t = lay.tenonBands[0]
    expect(t[1] - t[0]).toBeCloseTo(3.375, 9)
    expect(lay.haunchBand![1] - lay.haunchBand![0]).toBeCloseTo(1.125, 9)
    expect(lay.shoulders.lo).toBeCloseTo(0.5, 9)
    expect(lay.shoulders.hi).toBeCloseTo(0, 9)
  })
})

describe('jointLayout — stub tenons', () => {
  // A ¾″ stile along x with a 3/8-deep, 1/4-wide panel groove on its top edge (+y); the
  // rail stands on it (length along y) and its end sits 3/8 into the stile.
  const stubStile = board({
    id: 'brd_a',
    dims: { l: 24, w: 2.5, t: 0.75 },
    pos: [0, 0, 0],
    grooves: [{ edge: 'top', depth: 0.375, width: 0.25 }],
  })
  const stubRail = board({ id: 'brd_b', dims: { l: 6, w: 3, t: 0.75 }, pos: [0, 1.25 - 0.375 + 3, 0], rot: [0, 0, 90] })

  it('stub ignores depth and through', () => {
    const params = mt({ stub: true, depth: 3, through: true })
    const lay = jointLayout(stubStile, stubRail, params)!
    expect(lay.stub).toBe(true)
    expect(lay.through).toBe(false)
    expect(lay.depth).toBeCloseTo(0.375, 9)
    expect(lay.tenonThk).toBeCloseTo(0.25, 9) // the groove's width
    expect(lay.tenonBands).toHaveLength(1)
    expect(lay.tenonBands[0][1] - lay.tenonBands[0][0]).toBeCloseTo(3, 9) // full width
    const joint = { id: 'jnt_stub', type: 'mortise_tenon', a: 'brd_a', b: 'brd_b', enabled: true, params } as Joint
    const notes = machiningNotes({ boards: [stubStile, stubRail], joints: [joint] } as unknown as Model)
    expect(notes.get('brd_a')).toContain('mortise 1/4 × 3, 3/8 deep')
    expect(notes.get('brd_a')!.some((n) => n.includes('through'))).toBe(false)
    expect(notes.get('brd_b')).toContain('stub tenon 1/4 × 3 × 3/8')
  })
})

describe('jointLayout — the mortise pockets', () => {
  const near = (v: number[], want: number[]) => want.forEach((w, i) => expect(v[i]).toBeCloseTo(w, 9))

  it('a blind tenon: one pocket, in world coordinates', () => {
    // The top rail's end goes 3″ into the stile's inside edge (x 2–5); its tenon runs 25½–28 7/8
    // up the stile, and is ½″ thick, centred in the stile's 1¾″ (z 5/8–1 1/8).
    const top = rail('brd_top', 5, 25, ['bottom'])
    const lay = jointLayout(stile, top, mt({ ...TENON, haunch: 'square' }))!
    expect(lay.mortises).toHaveLength(1)
    near(lay.mortises[0].min, [2, 25.5, 0.625])
    near(lay.mortises[0].max, [5, 28.875, 1.125])
  })

  it('a double tenon: a pocket for each tenon, none for the web between', () => {
    const bottom = rail('brd_bottom', 10, 0, ['top'])
    const lay = jointLayout(stile, bottom, mt({ ...TENON, haunch: 'square', twin: true }))!
    expect(lay.mortises).toHaveLength(2)
    lay.mortises.forEach((p, i) => {
      near([p.min[1], p.max[1]], lay.tenonBands[i])
      near([p.min[0], p.max[0]], [2, 5])
    })
  })

  it('a through tenon: the pocket goes the whole way through the stile', () => {
    const top = rail('brd_top', 5, 25, ['bottom'], 5)
    const lay = jointLayout(stile, top, mt({ ...TENON, through: true }))!
    expect(lay.through).toBe(true)
    near([lay.mortises[0].min[0], lay.mortises[0].max[0]], [0, 5])
  })

  it('a loose tenon: its pocket in the stile is as deep as the tenon is long', () => {
    const top = rail('brd_top', 5, 25, ['bottom'], 0)
    const lay = jointLayout(stile, top, mt({ ...TENON, loose: true }))!
    expect(lay.mortises).toHaveLength(1)
    near([lay.mortises[0].min[0], lay.mortises[0].max[0]], [2, 5])
  })
})
