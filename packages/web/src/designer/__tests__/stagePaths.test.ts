import { describe, it, expect } from 'vitest'
import type { Vec3 } from '@tenon/core'
import { cam } from '../drawing/projection.js'
import type { Face, Shape } from '../drawing/projection.js'
import { stagePaths } from '../drawing/stagePaths.js'

// The stage's paint path (digest §7.3) on hand-made shapes, from the front (yaw 0, pitch 0: x to
// the right, y up, faces looking +z show), 10px an inch from the stage's corner. The whole door
// uses decals and glue lines; the joint close-up uses `edges`, `cut` and `hatch`, so Cut in half
// draws only if these hold.

const FRONT = cam(0, 0)
const PR = { s: 10, ox: 0, oy: 0 }
const N: Vec3 = [0, 0, 1]
const RGB: [number, number, number] = [200, 100, 40]

// A front-facing square, `size` inches across, its lower left corner at (x, y).
const square = (part: string, x: number, y: number, size = 2, extra: Partial<Face> = {}): Face => ({
  pts: [
    [x, y, 1],
    [x + size, y, 1],
    [x + size, y + size, 1],
    [x, y + size, 1],
  ],
  n: N,
  part,
  axis: 2,
  sign: 1,
  ...extra,
})
const shape = (id: string, faces: Face[], extra: Partial<Shape> = {}): Shape => ({
  id,
  kind: 'part',
  faces,
  rgb: RGB,
  stroke: '#123456',
  strokeW: 0.8,
  ...extra,
})

describe('stagePaths', () => {
  it('draws a decal right after the face it lies on, before the next shape', () => {
    const a = shape('a', [square('a', 0, 0)])
    const b = shape('b', [square('b', 4, 0)])
    const groove = shape('a:groove', [square('a', 0.5, 0.5, 1)], { rgb: [10, 20, 30], stroke: 'none', strokeW: 0 })
    const out = stagePaths([a, b], [groove], FRONT, PR)
    expect(out.map((p) => p.part)).toEqual(['a', 'a', 'b'])
    expect(out[1].d).toBe('M5.0 -5.0L15.0 -5.0L15.0 -15.0L5.0 -15.0Z')
    expect(out[1].stroke).toBe('none')
    // a face square to the viewer is lit 0.73 + 0.29 × (n · light)
    expect(out[1].fill).toMatch(/^rgb\(\d+,\d+,\d+\)$/)
  })

  it('a face of two points is a line: stroked in its shape’s stroke, never filled', () => {
    const a = shape('a', [square('a', 0, 0)])
    const glue: Face = { pts: [[0, 1, 1], [2, 1, 1]], n: N, part: 'a', axis: 2, sign: 1 }
    const lines = shape('a:glue', [glue], { stroke: '#654321', strokeW: 0.9 })
    const out = stagePaths([a], [lines], FRONT, PR)
    expect(out).toHaveLength(2)
    expect(out[1]).toEqual({ d: 'M0.0 -10.0L20.0 -10.0', fill: 'none', stroke: '#654321', sw: 0.9, part: 'a', axis: 2, sign: 1 })
  })

  it('a face with edges is stroked in its own fill at 0.7, then its edges in the shape’s stroke', () => {
    const edges: [Vec3, Vec3][] = [[[0, 0, 1], [2, 0, 1]]]
    const out = stagePaths([shape('a', [square('a', 0, 0, 2, { edges })], { strokeW: 1.1 })], [], FRONT, PR)
    expect(out).toHaveLength(2)
    expect(out[0].stroke).toBe(out[0].fill)
    expect(out[0].sw).toBe(0.7)
    expect(out[1]).toEqual({ d: 'M0.0 0.0L20.0 0.0', fill: 'none', stroke: '#123456', sw: 1.1, part: 'a', axis: 2, sign: 1 })

    // no edges at all: still its own fill, and no edge path
    const bare = stagePaths([shape('a', [square('a', 0, 0, 2, { edges: [] })])], [], FRONT, PR)
    expect(bare).toHaveLength(1)
    expect([bare[0].stroke === bare[0].fill, bare[0].sw]).toEqual([true, 0.7])
  })

  it('a section face is filled with its colour × 1.05, unlit', () => {
    const out = stagePaths([shape('a', [square('a', 0, 0, 2, { cut: true, edges: [] })])], [], FRONT, PR)
    expect(out).toHaveLength(1) // no hatch without the shape's hatch
    expect(out[0].fill).toBe('rgb(210,105,42)')
  })

  it('and hatched as its shape says, in its colour × 0.66 at 0.8px', () => {
    const cutShape = shape('a', [square('a', 0, 0, 4, { cut: true, edges: [] })], { hatch: { ang: Math.PI / 4, gap: 6 } })
    const out = stagePaths([cutShape], [], FRONT, PR)
    expect(out).toHaveLength(2)
    const [face, hatch] = out
    expect(face.fill).toBe('rgb(210,105,42)')
    expect(hatch.fill).toBe('none')
    expect(hatch.stroke).toBe('rgb(132,66,26)')
    expect(hatch.sw).toBe(0.8)
    expect(hatch.d.match(/M/g)!.length).toBeGreaterThanOrEqual(8) // 40 × 40px at 6px apart
    expect([hatch.part, hatch.axis, hatch.sign]).toEqual(['a', 2, 1])
  })

  it('a shape with a fill of its own draws every face in it, with its opacity, and keeps its outline', () => {
    const glass = shape('a', [square('a', 0, 0), square('a', 4, 0, 2, { n: [0, 1, 0], axis: 1 })], {
      fill: 'var(--dz-glass)',
      fillOpacity: 0.6,
    })
    const out = stagePaths([glass], [], cam(0, 30), PR)
    expect(out.length).toBeGreaterThan(0)
    for (const p of out) expect([p.fill, p.fillOpacity, p.stroke, p.sw]).toEqual(['var(--dz-glass)', 0.6, '#123456', 0.8])
    // a shape without them has neither
    const plain = stagePaths([shape('a', [square('a', 0, 0)])], [], FRONT, PR)
    expect('fillOpacity' in plain[0]).toBe(false)
    expect(plain[0].fill).toMatch(/^rgb\(/)
  })

  it('leaves out a face turned away', () => {
    const back = square('a', 0, 0, 2, { n: [0, 0, -1], sign: -1 })
    expect(stagePaths([shape('a', [back])], [], FRONT, PR)).toEqual([])
  })
})
