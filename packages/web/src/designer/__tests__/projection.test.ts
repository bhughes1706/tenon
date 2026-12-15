import { describe, it, expect } from 'vitest'
import type { Vec3 } from '@tenon/core'
import { readDoor } from '../model/door.js'
import { drawDoor } from '../drawing/doorScene.js'
import type { DoorDrawOpts } from '../drawing/doorScene.js'
import { DOOR_PAD, boxFaces, cam, dot, fitView, mix, prismFaces, project, shade, sortShapes } from '../drawing/projection.js'
import type { Cam, Shape } from '../drawing/projection.js'
import { starter } from './fixtures.js'

// The orthographic painter (digest §2.6, §7.3): the camera, faces, shading, the back-to-front
// sort and the fit to the stage.

const close = (a: number[], b: number[]): void => {
  expect(a).toHaveLength(b.length)
  a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 12))
}

const box = (id: string, min: Vec3, max: Vec3): Shape => ({
  id,
  kind: 'part',
  faces: boxFaces(min, max, id),
  rgb: [200, 200, 200],
  stroke: '#000',
  strokeW: 1,
})

const opts: DoorDrawOpts = { apart: false, pick: null, hoverPart: null, lit: new Set(), dropFace: null }
const CORNER = cam(30, 14)
const STAGE = { w: 772, h: 756 }

describe('cam', () => {
  it('looks straight at the front at yaw 0, pitch 0', () => {
    const c = cam(0, 0)
    close(c.r, [1, 0, 0])
    close(c.u, [0, 1, 0])
    close(c.v, [0, 0, 1])
  })

  it('gives unit axes at right angles for any view (the Corner view)', () => {
    const { r, u, v } = CORNER
    for (const a of [r, u, v]) expect(dot(a, a)).toBeCloseTo(1, 12)
    expect(dot(r, u)).toBeCloseTo(0, 12)
    expect(dot(r, v)).toBeCloseTo(0, 12)
    expect(dot(u, v)).toBeCloseTo(0, 12)
  })

  it('projects a point to the screen: x right, y down', () => {
    const pr = { s: 2, ox: 100, oy: 50 }
    expect(project([3, 4, 9], cam(0, 0), pr)).toEqual([106, 42])
  })
})

describe('boxFaces', () => {
  const min: Vec3 = [1, 2, 3]
  const max: Vec3 = [4, 7, 5]
  const faces = boxFaces(min, max, 'brd_x')

  it('gives the six faces of the box, each tagged with its part, axis and sign', () => {
    expect(faces).toHaveLength(6)
    expect(faces.map((f) => `${f.axis}:${f.sign}`).sort()).toEqual(['0:-1', '0:1', '1:-1', '1:1', '2:-1', '2:1'])
    for (const f of faces) {
      expect(f.part).toBe('brd_x')
      expect(f.pts).toHaveLength(4)
    }
  })

  it('points every normal outward, each face on its own plane', () => {
    const mid = [0, 1, 2].map((i) => (min[i] + max[i]) / 2)
    for (const f of faces) {
      expect(f.n[f.axis]).toBe(f.sign)
      expect(dot(f.n, f.n)).toBe(1)
      const centre = [0, 1, 2].map((i) => f.pts.reduce((s, p) => s + p[i], 0) / 4) as Vec3
      expect(dot(f.n, [centre[0] - mid[0], centre[1] - mid[1], centre[2] - mid[2]])).toBeGreaterThan(0)
      for (const p of f.pts) expect(p[f.axis]).toBe(f.sign > 0 ? max[f.axis] : min[f.axis])
    }
  })
})

describe('prismFaces', () => {
  it('gives an n-sided prism: two caps and n sides, every normal outward', () => {
    const c: Vec3 = [1, 36, 1.8125]
    const faces = prismFaces(c, 2, 1, 0.125, 20, 'hw:hwp_pull')
    expect(faces).toHaveLength(22)
    for (const f of faces) {
      expect(f.part).toBe('hw:hwp_pull')
      expect(Math.sign(f.n[f.axis])).toBe(f.sign)
      const centre = [0, 1, 2].map((i) => f.pts.reduce((s, p) => s + p[i], 0) / f.pts.length) as Vec3
      expect(dot(f.n, [centre[0] - c[0], centre[1] - c[1], centre[2] - c[2]])).toBeGreaterThan(0)
    }
    const zs = faces.flatMap((f) => f.pts.map((p) => p[2]))
    expect(Math.min(...zs)).toBeCloseTo(1.75, 12)
    expect(Math.max(...zs)).toBeCloseTo(1.875, 12)
  })
})

describe('shade and mix', () => {
  it('scales a colour by a light level, rounded and clamped', () => {
    expect(shade([204, 192, 247], 1)).toBe('rgb(204,192,247)')
    expect(shade([100, 200, 250], 1.2)).toBe('rgb(120,240,255)')
    expect(shade([100, 100, 100], 0.484)).toBe('rgb(48,48,48)')
  })

  it('mixes two colours', () => {
    expect(mix([0, 100, 200], [100, 200, 0], 0.25)).toEqual([25, 125, 150])
  })
})

describe('sortShapes', () => {
  // Two boxes that overlap on the screen in the Corner view: one behind the other along z,
  // and one beside the other along x (the viewer is to the right, yaw 30).
  const behind = box('behind', [0, 0, 0], [4, 4, 1])
  const front = box('front', [0, 0, 2], [4, 4, 3])
  const left = box('left', [0, 0, 0], [2, 4, 4])
  const right = box('right', [2.5, 0, 0], [4.5, 4, 4])

  it('draws the box in front after the box behind it, whatever order they come in', () => {
    expect(sortShapes([front, behind], CORNER).map((s) => s.id)).toEqual(['behind', 'front'])
    expect(sortShapes([behind, front], CORNER).map((s) => s.id)).toEqual(['behind', 'front'])
  })

  it('draws the box nearer the viewer’s side last', () => {
    expect(sortShapes([right, left], CORNER).map((s) => s.id)).toEqual(['left', 'right'])
    // Seen from the other side, the order turns round.
    expect(sortShapes([left, right], cam(-30, 14)).map((s) => s.id)).toEqual(['right', 'left'])
  })

  it('leaves the shapes it was given as they were', () => {
    const given = [front, behind]
    sortShapes(given, CORNER)
    expect(given.map((s) => s.id)).toEqual(['front', 'behind'])
  })
})

describe('fitView', () => {
  const model = starter('Three-panel door')
  const door = readDoor(model)!
  const shapes = drawDoor(model, door, opts).shapes

  const screenPts = (c: Cam, pr: { s: number; ox: number; oy: number }) =>
    shapes.flatMap((sh) => sh.faces.flatMap((f) => f.pts.map((p) => project(p, c, pr))))

  it('fits the three-panel door inside the padded stage at 772 × 756 in the Corner view', () => {
    const pr = fitView(shapes, CORNER, STAGE, DOOR_PAD)
    expect(pr.s).toBeGreaterThan(0.5)
    const pts = screenPts(CORNER, pr)
    const xs = pts.map((q) => q[0])
    const ys = pts.map((q) => q[1])
    // Padding: top 64, sides 104, bottom 56, and 60px more kept free up and down (30 each).
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(104 - 1e-6)
    expect(Math.max(...xs)).toBeLessThanOrEqual(772 - 104 + 1e-6)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(64 + 30 - 1e-6)
    expect(Math.max(...ys)).toBeLessThanOrEqual(756 - 56 - 30 + 1e-6)
    // Centred across the stage, and as big as fits: it touches the padding on one axis.
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(386, 6)
    const room = Math.min(772 - 2 * 104 - (Math.max(...xs) - Math.min(...xs)), 756 - 64 - 56 - 60 - (Math.max(...ys) - Math.min(...ys)))
    expect(room).toBeCloseTo(0, 6)
  })

  it('keeps the scale it had while the scene still fits and could not grow more than 1.8×', () => {
    const fit = fitView(shapes, CORNER, STAGE, DOOR_PAD).s
    expect(fitView(shapes, CORNER, STAGE, DOOR_PAD, fit * 0.9).s).toBe(fit * 0.9)
    expect(fitView(shapes, CORNER, STAGE, DOOR_PAD, fit / 1.7).s).toBe(fit / 1.7)
    // Kept, it still centres the door.
    const kept = fitView(shapes, CORNER, STAGE, DOOR_PAD, fit * 0.9)
    const xs = screenPts(CORNER, kept).map((q) => q[0])
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(386, 6)
  })

  it('fits again when the scene no longer fits, or could grow more than 1.8×', () => {
    const fit = fitView(shapes, CORNER, STAGE, DOOR_PAD).s
    expect(fitView(shapes, CORNER, STAGE, DOOR_PAD, fit * 1.1).s).toBe(fit)
    expect(fitView(shapes, CORNER, STAGE, DOOR_PAD, fit / 2).s).toBe(fit)
  })
})
