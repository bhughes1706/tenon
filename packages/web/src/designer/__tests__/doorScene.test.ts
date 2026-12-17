import { describe, it, expect } from 'vitest'
import {
  frameBlock, hardwareBox, HardwareTypeSchema, jointLayout, makeEmptyModel, removeSplit, seqIds, setSectionFill, SHOP_DEFAULTS, splitSection, worldOBB,
} from '@tenon/core'
import type { HardwarePlacement, Model, Vec3 } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { jointKindOps, shapeNoteOps, throughOps } from '../model/doorOps.js'
import { railEnd } from '../model/joinery.js'
import { LOOSE_RGB, METAL_RGB, PICK_RGB, drawDoor, woodRgb } from '../drawing/doorScene.js'
import type { DoorDrawing, DoorDrawOpts } from '../drawing/doorScene.js'
import { drawGeneric } from '../drawing/genericScene.js'
import { cam, dot, mix, shade } from '../drawing/projection.js'
import type { Cam, Face, Shape } from '../drawing/projection.js'
import { change, starter } from './fixtures.js'

const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

// The whole door as shapes (digest §2.6, §2.7, §7.3): every part's box from the engine, pulled
// apart, the hidden tenons of a picked rail, groove decals, glue lines, badges and hardware.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const withKind = (m: Model, which: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), which, kind))
const opts = (o: Partial<DoorDrawOpts> = {}): DoorDrawOpts => ({
  apart: false,
  pick: null,
  hoverPart: null,
  lit: new Set(),
  dropFace: null,
  ...o,
})
const draw = (m: Model, o: Partial<DoorDrawOpts> = {}): DoorDrawing => drawDoor(m, doorOf(m), opts(o))

const CORNER = cam(30, 14)
const FRONT = cam(0, 0)
const SIDE = cam(90, 0)
const TOP = cam(0, 88)

const shows = (f: Face, c: Cam): boolean => dot(f.n, c.v) > 1e-4
const visibleFaces = (d: DoorDrawing, c: Cam): number => d.shapes.flatMap((s) => s.faces).filter((f) => shows(f, c)).length
// What the stage draws as paths: each visible face, and each decal on a visible face (a groove,
// or one face's glue lines, drawn as one path the way the mockup counts them).
const drawnPaths = (d: DoorDrawing, c: Cam): number => visibleFaces(d, c) + d.decals.filter((s) => s.faces.some((f) => shows(f, c))).length

type Box = { min: Vec3; max: Vec3 }
const boundsOf = (pts: Vec3[]): Box => ({
  min: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))) as Vec3,
  max: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))) as Vec3,
})
const shapeBox = (s: Shape): Box => boundsOf(s.faces.flatMap((f) => f.pts))
const shapeOf = (d: DoorDrawing, id: string): Shape => must(d.shapes.find((s) => s.id === id))
const closeBox = (a: Box, b: Box): void => {
  for (const k of ['min', 'max'] as const) a[k].forEach((v, i) => expect(v).toBeCloseTo(b[k][i], 9))
}
const shift = (b: Box, d: Vec3): Box => ({
  min: [b.min[0] + d[0], b.min[1] + d[1], b.min[2] + d[2]],
  max: [b.max[0] + d[0], b.max[1] + d[1], b.max[2] + d[2]],
})

const pull = (on: string, kind: 'flush_pull' | 'bar_pull' = 'flush_pull', at: [number, number] = [2.5, 36]): HardwarePlacement => ({
  id: kind === 'flush_pull' ? 'hwp_pull' : 'hwp_bar',
  type: HardwareTypeSchema.parse(
    kind === 'flush_pull'
      ? { name: 'Flush cup pull, 2″ round', kind, size: [2, 2, 0.125], unit_cost: null, supplier: null }
      : { name: 'Bar pull, 5″', kind, size: [5.5, 0.5, 1.25], unit_cost: null, supplier: null },
  ),
  on,
  face: 'front',
  u: { from: 'min', dist: at[0] },
  v: { from: 'min', dist: at[1] },
  placed_by: null,
})

const three = starter('Three-panel door')

describe('drawDoor: how many faces show', () => {
  it('shows more than 20 faces of the three-panel door in the Corner view', () => {
    expect(visibleFaces(draw(three), CORNER)).toBeGreaterThan(20)
  })

  it('shows more than 40 pulled apart (run.cjs #76)', () => {
    expect(visibleFaces(draw(three, { apart: true }), CORNER)).toBeGreaterThan(40)
  })

  it('draws the slab door as 2, 1 and 3 paths from the Front, Side and Top (run.cjs #83–86)', () => {
    const slab = draw(starter('Slab door'))
    // The faces themselves: the front; the right edge; the top edge and the front.
    expect([FRONT, SIDE, TOP].map((c) => visibleFaces(slab, c))).toEqual([1, 1, 2])
    // With the front's glue lines (3 strips) drawn on it.
    expect([FRONT, SIDE, TOP].map((c) => drawnPaths(slab, c))).toEqual([2, 1, 3])
  })
})

describe('drawDoor: every face is tagged', () => {
  it('with its part id, axis and sign, together and apart, hardware included', () => {
    const model = change(three, [{ op: 'add_hardware', placement: pull('brd_three_panel_1') }])
    const door = doorOf(model)
    for (const apart of [false, true]) {
      const d = drawDoor(model, door, opts({ apart }))
      for (const s of [...d.shapes, ...d.decals]) {
        for (const f of s.faces) {
          expect(f.part in door.partById || f.part === 'hw:hwp_pull').toBe(true)
          expect([0, 1, 2]).toContain(f.axis)
          expect([1, -1]).toContain(f.sign)
          expect(Math.sign(f.n[f.axis])).toBe(f.sign)
        }
      }
      const parts = d.shapes.filter((s) => s.kind === 'part')
      expect(parts.map((s) => s.id)).toEqual(door.parts.map((p) => p.id))
      for (const s of parts) for (const f of s.faces) expect(f.part).toBe(s.id)
    }
  })
})

describe('drawDoor: the boxes', () => {
  it('draws each part at its box from the engine, a rail only between the stiles', () => {
    const door = doorOf(three)
    const d = draw(three)
    for (const p of door.parts) {
      const drawn = shapeBox(shapeOf(d, p.id))
      if (p.role !== 'rail') closeBox(drawn, p.box)
      else closeBox(drawn, { min: [5, p.box.min[1], p.box.min[2]], max: [37, p.box.max[1], p.box.max[2]] })
    }
  })

  it('colours the frame in its wood and the panels a little darker', () => {
    const d = draw(three)
    const oak = woodRgb('spc_white_oak')
    expect(shapeOf(d, 'brd_three_panel_1').rgb).toEqual(oak)
    expect(shapeOf(d, 'brd_three_panel_8').rgb).toEqual(oak.map((c) => c * 0.96))
    expect(shapeOf(d, 'brd_three_panel_1').stroke).toBe(shade(oak, 0.48))
    expect(shapeOf(d, 'brd_three_panel_1').strokeW).toBe(0.8)
  })
})

describe('drawDoor: picked, lit and hovered (digest §7.3)', () => {
  const oak = woodRgb('spc_white_oak')

  it('draws the picked part lilac with a violet outline, its tenons too', () => {
    const d = draw(three, { pick: { part: 'brd_three_panel_3' }, apart: true })
    for (const s of d.shapes.filter((x) => x.id === 'brd_three_panel_3' || x.id.startsWith('brd_three_panel_3:'))) {
      expect(s.rgb).toEqual(PICK_RGB)
      expect(s.stroke).toBe('#5B3FD1')
      expect(s.strokeW).toBe(1.7)
    }
    expect(shapeOf(d, 'brd_three_panel_4').rgb).toEqual(oak)
  })

  it('mixes a lit part 55% toward lilac with a #6A50DA outline', () => {
    const s = shapeOf(draw(three, { lit: new Set(['brd_three_panel_2']) }), 'brd_three_panel_2')
    expect(s.rgb).toEqual(mix(oak, PICK_RGB, 0.55))
    expect([s.stroke, s.strokeW]).toEqual(['#6A50DA', 1.4])
  })

  it('outlines the hovered part dark', () => {
    const s = shapeOf(draw(three, { hoverPart: 'brd_three_panel_8' }), 'brd_three_panel_8')
    expect([s.stroke, s.strokeW]).toEqual(['#20252B', 1.5])
  })

  it('fills the face hardware would drop on', () => {
    const s = shapeOf(draw(three, { dropFace: { part: 'brd_three_panel_1', axis: 2, sign: 1 } }), 'brd_three_panel_1')
    expect(s.faces.filter((f) => f.fill).map((f) => [f.axis, f.sign, f.fill])).toEqual([[2, 1, 'rgb(176,160,240)']])
  })
})

describe('drawDoor: grooves and glue lines', () => {
  const d = draw(three)
  const decalsOf = (part: string) => d.decals.filter((s) => s.faces[0].part === part)

  it('darkens each groove on the edge it is cut in, as wide as the groove, centred in the thickness', () => {
    const where = (part: string) => decalsOf(part).filter((s) => s.faces[0].pts.length === 4).map((s) => `${s.faces[0].axis}:${s.faces[0].sign}`)
    expect(where('brd_three_panel_1')).toEqual(['0:1'])
    expect(where('brd_three_panel_2')).toEqual(['0:-1'])
    expect(where('brd_three_panel_3')).toEqual(['1:-1'])
    expect(where('brd_three_panel_4')).toEqual(['1:1'])
    expect(where('brd_three_panel_6').sort()).toEqual(['1:-1', '1:1'])
    const groove = boundsOf(decalsOf('brd_three_panel_1')[0].faces[0].pts)
    closeBox(groove, { min: [5, 0, 0.625], max: [5, 80, 1.125] })
    const rail = boundsOf(decalsOf('brd_three_panel_3')[0].faces[0].pts)
    closeBox(rail, { min: [5, 75, 0.625], max: [37, 75, 1.125] })
    const s = decalsOf('brd_three_panel_1')[0]
    expect(s.rgb).toEqual(woodRgb('spc_white_oak').map((c) => c * 0.62))
    expect(s.strokeW).toBe(0)
  })

  it('draws a panel’s glue lines along its grain on the front and back, 4 strips → 3 lines', () => {
    const glue = decalsOf('brd_three_panel_8').filter((s) => s.faces[0].pts.length === 2)
    expect(glue.map((s) => `${s.faces[0].axis}:${s.faces[0].sign}`).sort()).toEqual(['2:-1', '2:1'])
    for (const s of glue) {
      expect(s.faces).toHaveLength(3)
      for (const f of s.faces) expect(f.pts[0][1]).toBeCloseTo(f.pts[1][1], 12) // across the door: the grain runs across
      expect(s.stroke).toBe(shade(woodRgb('spc_white_oak').map((c) => c * 0.96) as [number, number, number], 0.62))
      expect(s.strokeW).toBe(0.9)
    }
  })

  it('stands the slab door’s glue lines up the door', () => {
    const slab = draw(starter('Slab door'))
    const glue = slab.decals.filter((s) => s.faces[0].pts.length === 2)
    expect(glue).toHaveLength(2)
    for (const f of glue[0].faces) expect(f.pts[0][0]).toBeCloseTo(f.pts[1][0], 12)
  })
})

describe('drawDoor: the hidden tenons of a picked rail', () => {
  const pts = (d: DoorDrawing): Vec3[] => d.hidden.flat()

  it('draws the top rail’s tenons inside the stiles as hidden segments (run.cjs #49)', () => {
    const d = draw(three, { pick: { part: 'brd_three_panel_3' } })
    expect(d.hidden.length).toBeGreaterThan(0)
    const lay = must(railEnd(three, doorOf(three), doorOf(three).groups[0])).lay
    const xs = new Set(pts(d).map((p) => +p[0].toFixed(9)))
    // A 3″ tenon and a haunch as deep as the stile's 1/2″ groove, at each end.
    expect([...xs].sort((a, b) => a - b)).toEqual([5 - lay.depth, 4.5, 5, 37, 37.5, 37 + lay.depth])
    const b = boundsOf(pts(d))
    closeBox(b, { min: [2, lay.tenonBands[0][0], 0.625], max: [40, must(lay.haunchBand)[1], 1.125] })
  })

  it('with the stage’s camera, outlines only the faces turned toward the viewer, each edge once', () => {
    const all = draw(three, { pick: { part: 'brd_three_panel_3' } }).hidden
    const seen = draw(three, { pick: { part: 'brd_three_panel_3' }, cam: CORNER }).hidden
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.length).toBeLessThan(all.length)
    // The mockup's 12 dashed faces (run.cjs #49): 4 boxes (a tenon and a haunch at each end) × 3
    // faces toward the viewer. Their outlines are 9 edges a box, and the left end's tenon and
    // haunch share one: 4 × 9 − 1 segments.
    expect(seen.length).toBe(35)
    const key = (s: [Vec3, Vec3]) => s.map((p) => p.join(',')).sort().join(' ')
    expect(new Set(seen.map(key)).size).toBe(seen.length)
    expect(new Set(all.map(key)).size).toBe(all.length)
    // Every one is an edge of the boxes drawn without a camera.
    const edges = new Set(all.map(key))
    for (const s of seen) expect(edges.has(key(s))).toBe(true)
    // From the front, only each box's front face: 4 edges a box.
    expect(draw(three, { pick: { part: 'brd_three_panel_3' }, cam: FRONT }).hidden).toHaveLength(16)
  })

  it('draws none with nothing picked, a stile picked, or the parts apart', () => {
    expect(draw(three).hidden).toEqual([])
    expect(draw(three, { pick: { part: 'brd_three_panel_1' } }).hidden).toEqual([])
    expect(draw(three, { pick: { part: 'brd_three_panel_3' }, apart: true }).hidden).toEqual([])
  })

  it('draws the second middle rail’s own tenons', () => {
    const d = draw(three, { pick: { part: 'brd_three_panel_7' } })
    const b = boundsOf(pts(d))
    expect(b.min[1]).toBeGreaterThan(51.6)
    expect(b.max[1]).toBeLessThan(56.7)
  })

  it('draws loose tenons running back into the rail as far as they go into the stile', () => {
    const model = withKind(three, 'top', 'loose')
    const door = doorOf(model)
    const depth = must(railEnd(model, door, door.groups[0])).lay.depth
    const d = drawDoor(model, door, opts({ pick: { part: 'brd_three_panel_3' } }))
    const left = pts(d).filter((p) => p[0] < 21)
    expect(Math.min(...left.map((p) => p[0]))).toBeCloseTo(5 - depth, 12)
    expect(Math.max(...left.map((p) => p[0]))).toBeCloseTo(5 + depth, 12)
  })

  it('has nothing to hide on a butt joint', () => {
    const model = withKind(three, 'top', 'butt')
    expect(draw(model, { pick: { part: 'brd_three_panel_3' } }).hidden).toEqual([])
  })
})

describe('drawDoor: pulled apart (digest §2.7)', () => {
  const door = doorOf(three)
  const together = draw(three)
  const apart = draw(three, { apart: true })

  it('moves the stiles out 5 1/2″ each way and the panels forward 4 1/4″; the rails stay', () => {
    closeBox(shapeBox(shapeOf(apart, 'brd_three_panel_1')), shift(door.partById.brd_three_panel_1.box, [-5.5, 0, 0]))
    closeBox(shapeBox(shapeOf(apart, 'brd_three_panel_2')), shift(door.partById.brd_three_panel_2.box, [5.5, 0, 0]))
    for (const id of door.panels) closeBox(shapeBox(shapeOf(apart, id)), shift(door.partById[id].box, [0, 0, 4.25]))
    for (const id of door.groups.flatMap((r) => r.ids)) closeBox(shapeBox(shapeOf(apart, id)), shapeBox(shapeOf(together, id)))
  })

  it('moves the stiles 2 1/2″ past the tips of through tenons', () => {
    const model = change(three, throughOps(three, doorOf(three), true))
    const d = draw(model, { apart: true })
    closeBox(shapeBox(shapeOf(d, 'brd_three_panel_1')), shift(doorOf(model).partById.brd_three_panel_1.box, [-7.5, 0, 0]))
  })

  it('sticks the top rail’s tenon and haunch out of both ends, at the engine’s bands', () => {
    const lay = must(railEnd(three, door, door.groups[0])).lay
    const tenons = apart.shapes.filter((s) => s.id.startsWith('brd_three_panel_3:'))
    expect(tenons.map((s) => s.kind)).toEqual(['tenon', 'tenon', 'tenon', 'tenon'])
    const boxes = tenons.map(shapeBox).sort((a, b) => a.min[0] - b.min[0] || a.min[1] - b.min[1])
    const z = { lo: 0.875 - lay.tenonThk / 2, hi: 0.875 + lay.tenonThk / 2 }
    const band = lay.tenonBands[0]
    const haunch = must(lay.haunchBand)
    closeBox(boxes[0], { min: [5 - lay.depth, band[0], z.lo], max: [5, band[1], z.hi] })
    closeBox(boxes[1], { min: [4.5, haunch[0], z.lo], max: [5, haunch[1], z.hi] })
    closeBox(boxes[2], { min: [37, band[0], z.lo], max: [37 + lay.depth, band[1], z.hi] })
    closeBox(boxes[3], { min: [37, haunch[0], z.lo], max: [37.5, haunch[1], z.hi] })
    for (const s of tenons) for (const f of s.faces) expect(f.part).toBe('brd_three_panel_3')
  })

  it('gives double tenons both tenons, the haunch and the stub between, at each end', () => {
    const lay = must(railEnd(three, door, door.groups[1])).lay
    const tenons = apart.shapes.filter((s) => s.id.startsWith('brd_three_panel_4:'))
    expect(tenons).toHaveLength(8)
    const ys = tenons.filter((s) => shapeBox(s).max[0] < 21).map((s) => [shapeBox(s).min[1], shapeBox(s).max[1]])
    const bands = [...lay.tenonBands, must(lay.haunchBand), must(lay.gapBand)]
    expect(ys.sort((a, b) => a[0] - b[0])).toEqual(bands.sort((a, b) => a[0] - b[0]))
  })

  it('pulls loose tenons out with the rail, in their own colour', () => {
    const model = withKind(three, 'top', 'loose')
    const door2 = doorOf(model)
    const depth = must(railEnd(model, door2, door2.groups[0])).lay.depth
    const loose = draw(model, { apart: true }).shapes.filter((s) => s.id.startsWith('brd_three_panel_3:'))
    expect(loose.map((s) => s.kind)).toEqual(['loose', 'loose'])
    for (const s of loose) expect(s.rgb).toEqual(LOOSE_RGB)
    const xs = loose.map(shapeBox).map((b) => [b.min[0], b.max[0]]).sort((a, b) => a[0] - b[0])
    xs.flat().forEach((v, i) => expect(v).toBeCloseTo([5 - depth, 5, 37, 37 + depth][i], 12))
  })

  it('sticks a stub tenon out as deep as the groove and as thick as it is wide (Shaker)', () => {
    const shaker = starter('Shaker cabinet door')
    const sd = doorOf(shaker)
    const lay = must(railEnd(shaker, sd, sd.groups[0])).lay
    expect(lay.stub).toBe(true)
    const stubs = draw(shaker, { apart: true }).shapes.filter((s) => s.id.startsWith(`${sd.groups[0].ids[0]}:`))
    expect(stubs.map((s) => s.kind)).toEqual(['tenon', 'tenon'])
    for (const b of stubs.map(shapeBox)) {
      expect(b.max[0] - b.min[0]).toBeCloseTo(lay.depth, 9)
      expect(b.max[2] - b.min[2]).toBeCloseTo(lay.tenonThk, 9)
      expect([b.min[1], b.max[1]]).toEqual(lay.tenonBands[0])
    }
    // The stiles stand 2 1/2″ past the stubs' tips.
    const stile = sd.partById[must(sd.stileL)]
    closeBox(shapeBox(shapeOf(draw(shaker, { apart: true }), stile.id)), shift(stile.box, [-(lay.depth + 2.5), 0, 0]))
  })

  it('moves nothing on the slab door', () => {
    const slab = starter('Slab door')
    closeBox(shapeBox(draw(slab, { apart: true }).shapes[0]), doorOf(slab).parts[0].box)
  })
})

// Final review R64 and R67: each end of a rail is drawn from its own joint. Layout A on the pocket door
// (its middle rails taken out, one mullion), then a rail in one column: the rail goes from a stile (the
// door's 3″ tenon) into the mullion (the split's 2 3/8″ divider tenon). The lengths are core's.
describe('drawDoor: each end of a rail from its own joint (R64, R67)', () => {
  const BLOCK = 'blk_three_panel_1'
  const ids = seqIds('r67')
  const leftColumn = (m: Model): string => must(must(frameBlock(m)).root.split).sections[0].id
  const layoutA = (shop = SHOP_DEFAULTS): Model => {
    const one = change(three, removeSplit(three, BLOCK, MID))
    const mulled = change(one, splitSection(one, BLOCK, MID, 'mullions', 1, shop, ids))
    return change(mulled, splitSection(mulled, BLOCK, leftColumn(mulled), 'rails', 1, shop, ids))
  }
  const groupIds = (m: Model, key: string): string[] => must(doorOf(m).groups.find((g) => g.key === key)).ids
  // Core's layout of the joint where `b`'s end goes into `a`.
  const layOf = (m: Model, a: string, b: string) => {
    const board = (id: string) => must(m.boards.find((x) => x.id === id))
    const joint = must(m.joints.find((j) => j.a === a && j.b === b))
    if (joint.type !== 'mortise_tenon') throw new Error('not a mortise and tenon')
    return must(jointLayout(board(a), board(b), joint.params))
  }
  const ends = (m: Model) => {
    const [rail] = groupIds(m, leftColumn(m))
    const [mullion] = groupIds(m, MID)
    return { rail, atStile: layOf(m, must(doorOf(m).stileL), rail), atMullion: layOf(m, mullion, rail) }
  }
  const tenonsOf = (d: DoorDrawing, rail: string): Box[] =>
    d.shapes.filter((s) => s.id.startsWith(`${rail}:`)).map(shapeBox).sort((a, b) => a.min[0] - b.min[0] || a.min[1] - b.min[1])

  it('pulled apart, the rail shows the 3″ tenon at the stile end and the 2 3/8″ one at the mullion end', () => {
    const m = layoutA()
    const { rail, atStile, atMullion } = ends(m)
    expect([atStile.depth, atMullion.depth]).toEqual([3, 2.375])
    const d = draw(m, { apart: true })
    const drawn = shapeBox(shapeOf(d, rail))
    const tenons = tenonsOf(d, rail)
    expect(tenons).toHaveLength(2) // a divider rail has no haunch
    expect([tenons[0].min[0], tenons[0].max[0]]).toEqual([drawn.min[0] - atStile.depth, drawn.min[0]])
    expect([tenons[1].min[0], tenons[1].max[0]]).toEqual([drawn.max[0], drawn.max[0] + atMullion.depth])
    expect([tenons[0].min[1], tenons[0].max[1]]).toEqual(atStile.tenonBands[0])
    expect([tenons[1].min[1], tenons[1].max[1]]).toEqual(atMullion.tenonBands[0])
  })

  it('a wide rail is doubled only at the stile end: two tenons there, one at the mullion end', () => {
    const m = layoutA({ ...SHOP_DEFAULTS, joints: { ...SHOP_DEFAULTS.joints, double_tenon_over: 4 } })
    const { rail, atStile, atMullion } = ends(m)
    expect([atStile.tenonBands.length, atMullion.tenonBands.length]).toEqual([2, 1])
    const d = draw(m, { apart: true })
    const drawn = shapeBox(shapeOf(d, rail))
    const tenons = tenonsOf(d, rail)
    const left = tenons.filter((b) => b.max[0] <= drawn.min[0])
    const right = tenons.filter((b) => b.min[0] >= drawn.max[0])
    expect([left.length, right.length]).toEqual([2, 1])
    expect(left.map((b) => [b.min[1], b.max[1]])).toEqual(atStile.tenonBands)
    expect(right.map((b) => [b.min[1], b.max[1]])).toEqual(atMullion.tenonBands)
    expect(left.map((b) => b.max[0] - b.min[0])).toEqual([atStile.depth, atStile.depth])
    expect(right[0].max[0] - right[0].min[0]).toBeCloseTo(atMullion.depth, 9)
  })

  it('picked, its hidden tenons reach 3″ into the stile and 2 3/8″ into the mullion', () => {
    const m = layoutA()
    const { rail, atStile, atMullion } = ends(m)
    const d = draw(m, { pick: { part: rail } })
    const drawn = shapeBox(shapeOf(d, rail))
    const span = boundsOf(d.hidden.flat())
    expect(span.min[0]).toBeCloseTo(drawn.min[0] - atStile.depth, 9)
    expect(span.max[0]).toBeCloseTo(drawn.max[0] + atMullion.depth, 9)
  })
})

// Glass (build 1, door layouts, Task 17; door design §5.5): a pale blue-grey translucent pane, in the
// custom property --dz-glass (designer.css: #cfe0e6) at 0.6; its stops are wood like any other part.
describe('drawDoor: glass', () => {
  const shaker = starter('Shaker cabinet door')
  const glassed = change(shaker, setSectionFill(shaker, 'blk_shaker_1', 'sec_shaker_1', { kind: 'glass', held: 'rout_after' }, SHOP_DEFAULTS, seqIds('g')))
  const gd = doorOf(glassed)
  const pane = must(gd.parts.find((p) => p.role === 'glass'))
  const stops = gd.parts.filter((p) => p.role === 'stop')

  it('fills the pane in the glass colour at 0.6, whatever its light', () => {
    const s = shapeOf(draw(glassed), pane.id)
    expect(s.fill).toBe('var(--dz-glass)')
    expect(s.fillOpacity).toBe(0.6)
    expect(s.faces).toHaveLength(6)
    closeBox(shapeBox(s), pane.box)
  })

  it('draws the wood as wood: no fill of its own, the wood’s colour', () => {
    const d = draw(glassed)
    expect(stops).toHaveLength(4)
    const stile = shapeOf(d, must(gd.stileL))
    for (const stop of stops) {
      const s = shapeOf(d, stop.id)
      expect(s.fill).toBeUndefined()
      expect(s.fillOpacity).toBeUndefined()
      expect(s.rgb).toEqual(stile.rgb)
    }
    expect(stile.fill).toBeUndefined()
  })

  it('keeps the glass fill when picked, lit or hovered; the outline says which', () => {
    const picked = shapeOf(draw(glassed, { pick: { part: pane.id } }), pane.id)
    expect([picked.fill, picked.fillOpacity, picked.stroke]).toEqual(['var(--dz-glass)', 0.6, '#5B3FD1'])
    const lit = shapeOf(draw(glassed, { lit: new Set([pane.id]) }), pane.id)
    expect([lit.fill, lit.stroke]).toEqual(['var(--dz-glass)', '#6A50DA'])
    const hovered = shapeOf(draw(glassed, { hoverPart: pane.id }), pane.id)
    expect([hovered.fill, hovered.stroke]).toEqual(['var(--dz-glass)', '#20252B'])
  })

  it('pulled apart, the pane moves forward with the panels, 3 1/4″ on a 3/4″ door; its stops stay', () => {
    const apart = draw(glassed, { apart: true })
    closeBox(shapeBox(shapeOf(apart, pane.id)), shift(pane.box, [0, 0, gd.size[2] + 2.5]))
    for (const stop of stops) closeBox(shapeBox(shapeOf(apart, stop.id)), stop.box)
  })

  it('the panel door has no glass colour anywhere', () => {
    expect(draw(shaker).shapes.filter((s) => s.fill !== undefined)).toEqual([])
  })
})

describe('drawDoor: shaped-later badges', () => {
  it('puts a badge at the centre of the front face of a part with a note, and of that part alone', () => {
    const model = change(three, shapeNoteOps(doorOf(three), 'brd_three_panel_7', 'Arched top'))
    const d = draw(model)
    expect(d.badges.map((b) => [b.part, b.text])).toEqual([['brd_three_panel_7', 'Shaped later: Arched top']])
    const body = shapeBox(shapeOf(d, 'brd_three_panel_7'))
    const at = d.badges[0].at
    ;[(body.min[0] + body.max[0]) / 2, (body.min[1] + body.max[1]) / 2, body.max[2]].forEach((v, i) => expect(at[i]).toBeCloseTo(v, 12))
  })

  it('has none when no part has a note', () => {
    expect(draw(three).badges).toEqual([])
  })
})

describe('drawDoor: hardware', () => {
  it('draws a flush pull as a 20-sided prism at the engine’s hardware box', () => {
    const placement = pull('brd_three_panel_1')
    const model = change(three, [{ op: 'add_hardware', placement }])
    const hw = must(draw(model).shapes.find((s) => s.kind === 'hw'))
    expect(hw.id).toBe('hwp_pull')
    expect(hw.faces).toHaveLength(22)
    expect(hw.rgb).toEqual(METAL_RGB)
    for (const f of hw.faces) expect(f.part).toBe('hw:hwp_pull')
    const hb = hardwareBox(model, placement)
    const half = hb.size.map((v) => v / 2)
    const want = { min: hb.center.map((c, i) => c - half[i]) as Vec3, max: hb.center.map((c, i) => c + half[i]) as Vec3 }
    closeBox(shapeBox(hw), want)
    // It moves with its stile when the parts are pulled apart.
    closeBox(shapeBox(must(draw(model, { apart: true }).shapes.find((s) => s.kind === 'hw'))), shift(want, [-5.5, 0, 0]))
  })

  it('draws a bar pull as a box, picked lilac', () => {
    const placement = pull('brd_three_panel_3', 'bar_pull', [21, 77.5])
    const model = change(three, [{ op: 'add_hardware', placement }])
    const hw = must(draw(model, { pick: { hw: 'hwp_bar' } }).shapes.find((s) => s.kind === 'hw'))
    expect(hw.faces).toHaveLength(6)
    expect(hw.rgb).toEqual(PICK_RGB)
    const hb = hardwareBox(model, placement)
    closeBox(shapeBox(hw), { min: hb.center.map((c, i) => c - hb.size[i] / 2) as Vec3, max: hb.center.map((c, i) => c + hb.size[i] / 2) as Vec3 })
  })
})

describe('drawGeneric: any model as boards (Review Focus 1)', () => {
  it('draws a v1 model’s one turned free board as one shape of six faces at its worldOBB corners', () => {
    const made = change(makeEmptyModel('mdl_v1', 'A plank'), [
      {
        op: 'add_board',
        board: { name: 'Plank', dims: { l: 24, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [3, 4, 5], rot: [30, 45, 10] } },
      },
    ])
    const model: Model = { ...made, doc_version: 1 }
    const [board] = model.boards
    const d = drawGeneric(model, opts())
    expect(d.shapes).toHaveLength(1)
    const [s] = d.shapes
    expect(s.id).toBe(board.id)
    expect(s.faces).toHaveLength(6)
    for (const f of s.faces) {
      expect(f.part).toBe(board.id)
      expect(f.pts).toHaveLength(4)
      expect(Math.sign(f.n[f.axis])).toBe(f.sign)
    }

    const { center, axes, halfExtents } = worldOBB(board)
    const corners: Vec3[] = []
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) {
      corners.push([0, 1, 2].map((i) => center[i] + a * axes[0][i] * halfExtents[0] + b * axes[1][i] * halfExtents[1] + c * axes[2][i] * halfExtents[2]) as Vec3)
    }
    const key = (p: Vec3) => p.map((v) => v.toFixed(9)).join(',')
    expect(new Set(s.faces.flatMap((f) => f.pts.map(key)))).toEqual(new Set(corners.map(key)))
    expect(d.hidden).toEqual([])
    expect(d.badges).toEqual([])
  })

  it('draws an empty model as nothing', () => {
    expect(drawGeneric(makeEmptyModel('mdl_empty', 'Nothing yet'), opts()).shapes).toEqual([])
  })
})
