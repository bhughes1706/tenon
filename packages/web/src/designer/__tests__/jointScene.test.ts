import { describe, it, expect } from 'vitest'
import type { Model, Vec3 } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { haunchOps, jointKindOps, numberOps, throughOps } from '../model/doorOps.js'
import { hatchPath, jointScene } from '../drawing/jointScene.js'
import type { Block, JointMode, JointScene } from '../drawing/jointScene.js'
import { LOOSE_RGB, panelRgb, woodRgb } from '../drawing/paint.js'
import { cam, shade } from '../drawing/projection.js'
import { SPECIES, SWING, change, starter } from './fixtures.js'

const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

// The joint close-up (digest §3.3): the left stile, a short piece of the rail and the corner of
// the panel as solids with real holes, from the engine's layout, panel fit and boards; ported
// from run.cjs #89–188 (digest §9.5).

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const scene = (m: Model, which: string, mode: JointMode, c?: Parameters<typeof jointScene>[6]): JointScene =>
  jointScene(m, doorOf(m), which, mode, SPECIES, SWING, c)

const withKind = (m: Model, which: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), which, kind))
const withNumber = (m: Model, key: string, value: number): Model => change(m, numberOps(m, key, value))
const allKinds = (m: Model, kind: JointKind): Model => ['top', 'bottom', MID].reduce((x, w) => withKind(x, w, kind), m)

const three = starter('Three-panel door')
const shaker = starter('Shaker cabinet door')

const VARIANTS: [string, Model][] = [
  ['three-panel', three],
  ['three-panel, 3/8 groove', withNumber(three, 'groove_d', 0.375)],
  ['three-panel, all stub', allKinds(three, 'stub')],
  [
    'three-panel, butt top and bottom, double middle, 1/4 panel',
    withNumber(withKind(withKind(withKind(three, 'top', 'butt'), 'bottom', 'butt'), MID, 'twin'), 'panel_t', 0.25),
  ],
  ['three-panel, all loose', allKinds(three, 'loose')],
  ['three-panel, through', change(three, throughOps(three, doorOf(three), true))],
  ['three-panel, 3/4 rabbeted panel', withNumber(three, 'panel_t', 0.75)],
  [
    'three-panel, 5/8 tenon in a 1/2 groove, haunch top 1 1/2',
    (() => {
      const m = withNumber(three, 'tenon_t', 0.625)
      return change(m, haunchOps(doorOf(m), 'top', 1.5))
    })(),
  ],
  ['Shaker', shaker],
  ['Shaker, 1/4 groove', withNumber(shaker, 'groove_d', 0.25)],
]

const MODES: JointMode[] = ['apart', 'together', 'cut']
const EPS = 1e-7
const overlaps = (a: Block, b: Block): boolean =>
  [0, 1, 2].every((i) => a.min[i] < b.max[i] - EPS && b.min[i] < a.max[i] - EPS)
const thickness = (m: Model): number => must(m.piece).size[2]
const segLength = ([p, q]: [Vec3, Vec3]): number => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])

describe('jointScene: every variant, rail and mode (run.cjs #89–182)', () => {
  for (const [name, model] of VARIANTS) {
    const door = doorOf(model)
    for (const rail of door.groups) {
      for (const mode of MODES) {
        it(`${name}, ${rail.which} rail, ${mode}`, () => {
          const s = jointScene(model, door, rail.key, mode, SPECIES, SWING)
          expect(s.shapes).toHaveLength(s.blocks.length)
          const bad: string[] = []
          for (let i = 0; i < s.blocks.length; i++) {
            for (let j = i + 1; j < s.blocks.length; j++) {
              if (overlaps(s.blocks[i], s.blocks[j])) bad.push(`${s.blocks[i].piece} ${i} × ${s.blocks[j].piece} ${j}`)
            }
          }
          expect(bad).toEqual([])
          const pieces = new Set(s.blocks.map((b) => b.piece))
          for (const p of ['stile', 'rail', 'panel'] as const) expect(pieces.has(p)).toBe(true)
          expect(s.shapes.reduce((n, sh) => n + sh.faces.length, 0)).toBeGreaterThan(20)
          if (mode === 'cut') for (const b of s.blocks) expect(b.max[2]).toBeLessThanOrEqual(thickness(model) / 2 + 1e-9)
        })
      }
    }
  }
})

describe('jointScene: the pocket door’s top rail (run.cjs #183–185)', () => {
  it('pulls the stile 1″ clear of the 3″ tenon when apart', () => {
    const s = scene(three, 'top', 'apart')
    expect(s.meta.sx).toBeCloseTo(-4, 9)
    expect(s.meta.sIn).toBeCloseTo(1, 9)
    expect(s.meta.rx0).toBeCloseTo(5, 9)
    expect(scene(three, 'top', 'together').meta.sx).toBe(0)
  })

  it('shows the stile from 2 1/2″ below the rail to the top of the door', () => {
    const s = scene(three, 'top', 'apart')
    expect(s.meta.sy0).toBeCloseTo(72.5, 9)
    expect(s.meta.sy1).toBeCloseTo(80, 9)
  })

  it('draws the stile’s outer edge as one flat face: its edges trace only the outline', () => {
    for (const mode of ['apart', 'together'] as const) {
      const s = scene(three, 'top', mode)
      const outer = s.shapes
        .filter((_, i) => s.blocks[i].piece === 'stile')
        .flatMap((sh) => sh.faces.filter((f) => f.axis === 0 && f.sign === -1))
      expect(outer.length).toBeGreaterThan(1) // many cells, one face
      const len = outer.flatMap((f) => f.edges ?? []).reduce((n, g) => n + segLength(g), 0)
      expect(len).toBeCloseTo(2 * (s.meta.sy1 - s.meta.sy0) + 2 * 1.75, 9) // 18.5
    }
  })

  it('cut in half: the rail and its own tenon share one section, no line between them', () => {
    const s = scene(three, 'top', 'cut')
    const cutEdges = s.shapes
      .filter((_, i) => s.blocks[i].piece === 'rail')
      .flatMap((sh) => sh.faces.filter((f) => f.cut && f.axis === 2))
      .flatMap((f) => f.edges ?? [])
    expect(cutEdges.length).toBeGreaterThan(0)
    const atShoulder = cutEdges.filter(([p, q]) => Math.abs(p[0] - 5) < 1e-6 && Math.abs(q[0] - 5) < 1e-6)
    for (const [p, q] of atShoulder) {
      const within = Math.min(p[1], q[1]) >= 75.5 - 1e-6 && Math.max(p[1], q[1]) <= 78.875 + 1e-6
      expect(within).toBe(false)
    }
  })

  it('cut in half: the section faces lie on the middle of the thickness, hatched per piece', () => {
    const s = scene(three, 'top', 'cut')
    for (const [i, sh] of s.shapes.entries()) {
      for (const f of sh.faces.filter((x) => x.cut && x.axis === 2)) {
        expect(f.sign).toBe(1)
        for (const p of f.pts) expect(p[2]).toBeCloseTo(0.875, 9)
      }
      const ang = { stile: Math.PI / 4, rail: -Math.PI / 4, panel: Math.PI / 4, loose: 0, gap: Math.PI / 4 }[s.blocks[i].piece]
      expect(sh.hatch).toEqual({ ang, gap: s.blocks[i].piece === 'panel' ? 8 : 5.5 })
    }
    for (const piece of ['stile', 'rail', 'panel'] as const) {
      const sections = s.shapes.filter((_, i) => s.blocks[i].piece === piece).flatMap((sh) => sh.faces.filter((f) => f.cut && f.axis === 2))
      expect(sections.length).toBeGreaterThan(0)
    }
  })

  it('hatches where the close-up cuts the parts off, in every mode: the stile’s open end, the rail’s and panel’s far ends', () => {
    const s = scene(three, 'top', 'together')
    const cutFaces = (piece: Block['piece']) =>
      s.shapes.filter((_, i) => s.blocks[i].piece === piece).flatMap((sh) => sh.faces.filter((f) => f.cut))
    expect(cutFaces('stile').every((f) => f.axis === 1 && f.sign === -1 && f.pts.every((p) => Math.abs(p[1] - 72.5) < 1e-9))).toBe(true)
    expect(cutFaces('stile').length).toBeGreaterThan(0)
    expect(cutFaces('rail').every((f) => f.axis === 0 && f.sign === 1 && f.pts.every((p) => Math.abs(p[0] - s.meta.rx1) < 1e-9))).toBe(true)
    expect(cutFaces('rail').length).toBeGreaterThan(0)
    expect(cutFaces('panel').length).toBeGreaterThan(0)
  })

  it('carries the joint’s numbers from the engine: the tenon band, the haunch, the mortise', () => {
    const s = scene(three, 'top', 'together')
    const tenons = s.blocks.filter((b) => b.piece === 'rail' && b.tag === 'tenon')
    // The tenon 3″ into the stile over 75 1/2–78 7/8, the haunch 1/2″ into it over 78 7/8–80.
    expect(Math.min(...tenons.map((b) => b.min[0]))).toBeCloseTo(2, 9)
    expect(Math.min(...tenons.map((b) => b.min[1]))).toBeCloseTo(75.5, 9)
    expect(Math.max(...tenons.map((b) => b.max[1]))).toBeCloseTo(80, 9)
    // Only the cells beside the shoulder reach into the haunch's band.
    const inHaunch = tenons.filter((b) => b.max[1] > 78.875 + 1e-9)
    expect(inHaunch.length).toBeGreaterThan(0)
    for (const b of inHaunch) expect(b.min[0]).toBeCloseTo(4.5, 9)
    for (const b of tenons) {
      expect(b.min[2]).toBeGreaterThanOrEqual(0.625 - 1e-9)
      expect(b.max[2]).toBeLessThanOrEqual(1.125 + 1e-9)
    }
    expect(scene(three, 'top', 'apart').meta.mortises).toHaveLength(1)
  })
})

describe('jointScene: through, loose and the panel', () => {
  it('a through tenon reaches the stile’s outer edge (run.cjs #186)', () => {
    const thr = change(three, throughOps(three, doorOf(three), true))
    const s = scene(thr, 'top', 'together')
    expect(s.blocks.some((b) => b.piece === 'rail' && b.tag === 'tenon' && Math.abs(b.min[0]) < 1e-9)).toBe(true)
    const outer = s.shapes.filter((_, i) => s.blocks[i].piece === 'stile').flatMap((sh) => sh.faces.filter((f) => f.axis === 0 && f.sign === -1))
    expect(outer.length).toBeGreaterThan(0)
  })

  it('a loose tenon is its own piece; apart, it floats with 1″ either side (run.cjs #187)', () => {
    const lz = withKind(three, 'top', 'loose')
    const s = scene(lz, 'top', 'apart')
    const loose = s.blocks.filter((b) => b.piece === 'loose')
    expect(loose).toHaveLength(1)
    expect(loose[0].min[0]).toBeCloseTo(2, 9)
    expect(loose[0].max[0]).toBeCloseTo(8, 9)
    expect(loose[0].tag).toBe('tenon')
    expect(s.meta.sIn).toBeCloseTo(1, 9)
    expect(s.meta.rx0).toBeCloseTo(9, 9)
    expect(s.meta.mortises).toHaveLength(2)
    expect(s.blocks.some((b) => b.piece === 'rail' && b.tag === 'tenon')).toBe(false)
  })

  it('draws the panel at its driest: 11/32″ into the rail groove, the full 1/2″ into the stile’s', () => {
    const s = scene(three, 'top', 'together')
    expect(s.meta.bearing).toBeCloseTo(11 / 32, 9)
    expect(s.meta.short).toBe(false)
    expect(s.meta.horiz).toBe(true)
    const panel = s.blocks.filter((b) => b.piece === 'panel')
    expect(Math.max(...panel.map((b) => b.max[1]))).toBeCloseTo(75 + 11 / 32, 9)
    expect(Math.min(...panel.map((b) => b.min[0]))).toBeCloseTo(4.5, 9)
    expect(s.blocks.some((b) => b.piece === 'gap')).toBe(false)
  })

  it('grain up and down (the Shaker): the bearing is in the stile groove, the rail groove is full', () => {
    const s = scene(shaker, 'top', 'together')
    expect(s.meta.horiz).toBe(false)
    const panel = s.blocks.filter((b) => b.piece === 'panel')
    expect(Math.min(...panel.map((b) => b.min[0]))).toBeCloseTo(2.25 - s.meta.bearing, 9)
    expect(Math.max(...panel.map((b) => b.max[1]))).toBeCloseTo(30 - 2.25 + 0.375, 9)
  })

  it('a thick panel is rabbeted on the front down to a tongue the groove’s width', () => {
    const s = scene(withNumber(three, 'panel_t', 0.75), 'top', 'together')
    const panel = s.blocks.filter((b) => b.piece === 'panel')
    expect(Math.min(...panel.map((b) => b.min[2]))).toBeCloseTo(0.625, 9)
    expect(Math.max(...panel.map((b) => b.max[2]))).toBeCloseTo(1.375, 9)
    // In the grooves only the tongue: nothing in front of the groove (z > 1 1/8) reaches them.
    for (const b of panel.filter((x) => x.max[2] > 1.125 + 1e-9)) {
      expect(b.min[0]).toBeGreaterThanOrEqual(5 - 1e-9)
      expect(b.max[1]).toBeLessThanOrEqual(75 + 1e-9)
    }
  })
})

describe('jointScene: short bearing (digest §3.9)', () => {
  it('a 3/8″ groove leaves 7/32″ of panel in the rail groove: short, and a gap fills the empty groove', () => {
    const m = withNumber(three, 'groove_d', 0.375)
    for (const mode of MODES) {
      const s = scene(m, 'top', mode)
      expect(s.meta.short).toBe(true)
      expect(s.meta.bearing).toBeCloseTo(7 / 32, 9)
      const gaps = s.blocks.filter((b) => b.piece === 'gap')
      expect(gaps.length).toBeGreaterThan(0)
      expect(Math.min(...gaps.map((b) => b.min[1]))).toBeCloseTo(75 + 7 / 32, 9)
      expect(Math.max(...gaps.map((b) => b.max[1]))).toBeCloseTo(75.375, 9)
      expect(Math.min(...gaps.map((b) => b.min[0]))).toBeCloseTo(s.meta.rx0, 9)
      expect(Math.max(...gaps.map((b) => b.max[0]))).toBeCloseTo(s.meta.rx1, 9)
    }
    const gapShape = scene(m, 'top', 'apart').shapes.find((sh) => sh.kind === 'gap')
    expect(gapShape?.rgb).toEqual([238, 128, 74])
    expect(gapShape?.stroke).toBe('#B23A0B')
  })

  it('a middle rail gets a gap in both grooves', () => {
    const s = scene(withNumber(three, 'groove_d', 0.375), MID, 'together')
    const gaps = s.blocks.filter((b) => b.piece === 'gap')
    const rail = doorOf(three).partById[must(doorOf(three).groups.find((r) => r.which === 'divider')).ids[0]].box
    expect(gaps.some((b) => b.max[1] <= rail.min[1] + 0.375 + 1e-9)).toBe(true)
    expect(gaps.some((b) => b.min[1] >= rail.max[1] - 0.375 - 1e-9)).toBe(true)
  })
})

describe('jointScene: the hidden lines', () => {
  const corner = cam(-32, 22)

  it('together: the tenons inside the stile, dashed; the camera keeps the faces turned toward it', () => {
    const all = scene(three, 'top', 'together')
    const seen = scene(three, 'top', 'together', corner)
    expect(seen.dashed.length).toBeGreaterThan(0)
    expect(seen.dashed.length).toBeLessThan(all.dashed.length)
    // Every dashed segment is an edge of a tenon face.
    const tenonEdges = all.shapes
      .filter((_, i) => all.blocks[i].tag === 'tenon')
      .flatMap((sh) => sh.faces.flatMap((f) => f.edges ?? []))
    const key = ([p, q]: [Vec3, Vec3]) => [p.join(','), q.join(',')].sort().join(' ')
    const known = new Set(tenonEdges.map(key))
    for (const g of all.dashed) expect(known.has(key(g))).toBe(true)
  })

  it('apart: the mortises, dashed', () => {
    const s = scene(withKind(three, 'top', 'loose'), 'top', 'apart')
    expect(s.dashed).toHaveLength(24) // two boxes, twelve edges each
    const seen = scene(withKind(three, 'top', 'loose'), 'top', 'apart', corner)
    expect(seen.dashed.length).toBeGreaterThan(0)
    expect(seen.dashed.length).toBeLessThan(24)
  })

  it('cut in half: none', () => {
    expect(scene(three, 'top', 'cut', corner).dashed).toEqual([])
  })
})

describe('jointScene: colours', () => {
  it('paints each piece in its wood (the panel 0.96 of it), a loose tenon its own colour, edges at 0.42', () => {
    const s = scene(withKind(three, 'top', 'loose'), 'top', 'together')
    const oak = woodRgb('spc_white_oak')
    const want = { stile: oak, rail: oak, panel: panelRgb('spc_white_oak'), loose: LOOSE_RGB, gap: [238, 128, 74] }
    for (const [i, sh] of s.shapes.entries()) {
      expect(sh.rgb).toEqual(want[s.blocks[i].piece])
      expect(sh.stroke).toBe(shade(sh.rgb, 0.42))
      expect(sh.strokeW).toBe(1.1)
    }
    expect(new Set(s.shapes.map((sh) => sh.kind))).toEqual(new Set(['part', 'loose']))
    expect(s.shapes.find((sh) => sh.kind === 'loose')?.rgb).not.toBe(LOOSE_RGB) // a copy, not the shared colour
  })
})

describe('jointScene: a door it can’t show', () => {
  it('a slab door has no joint: nothing to draw, and it doesn’t throw', () => {
    const slab = starter('Slab door')
    const s = jointScene(slab, doorOf(slab), 'top', 'apart', SPECIES, SWING)
    expect(s.blocks).toEqual([])
    expect(s.shapes).toEqual([])
  })
})

describe('hatchPath', () => {
  it('fills a 40 × 40 square at 45° with lines 6px apart (run.cjs #188)', () => {
    const d = hatchPath([[0, 0], [40, 0], [40, 40], [0, 40]], Math.PI / 4, 6)
    expect((d.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(8)
  })

  it('keeps every line inside the polygon', () => {
    const d = hatchPath([[0, 0], [40, 0], [40, 40], [0, 40]], Math.PI / 4, 6)
    const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
    for (const v of nums) {
      expect(v).toBeGreaterThanOrEqual(-0.05)
      expect(v).toBeLessThanOrEqual(40.05)
    }
  })

  it('draws nothing in a sliver', () => {
    expect(hatchPath([[0, 0], [40, 0], [40, 0.5], [0, 0.5]], 0, 6)).toBe('')
  })
})

