// The drawing between two states of the piece (digest §2.13): after a commit the stage eases from
// what it drew to the new drawing over 320 ms, ease-out cubic. Ported from the mockup's commit
// animation (Main.dc.html lines 1435-1436, 1604-1612), which re-evaluated its own door at
// interpolated numbers; here the engine's two drawings are interpolated point by point instead, so
// no size is worked out on screen. Pure: no React.
//
// A shape, decal, badge or dimension is matched by its id (a badge by its part). One that has no
// match, or whose faces don't match face for face and point for point, is drawn as it now is: a
// middle rail added or taken away jumps, as the mockup's did. Colours, labels' values and every
// other field are the new drawing's.

import type { Vec3 } from '@tenon/core'
import type { Dim } from './dims.js'
import type { DoorDrawing } from './doorScene.js'
import type { Face, Shape } from './projection.js'

export const TWEEN_MS = 320

// What the stage draws, in the door's own inches: the scene and the dimensions on it.
export interface Frame extends DoorDrawing {
  dims: Dim[]
}

export const easeOut = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3

const lerp = (a: Vec3, b: Vec3, e: number): Vec3 => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]
const lerpSegs = (a: [Vec3, Vec3][], b: [Vec3, Vec3][], e: number): [Vec3, Vec3][] =>
  b.map((s, i) => [lerp(a[i][0], s[0], e), lerp(a[i][1], s[1], e)])

function tweenFace(a: Face, b: Face, e: number): Face {
  const edges = b.edges && a.edges?.length === b.edges.length ? lerpSegs(a.edges, b.edges, e) : b.edges
  return { ...b, pts: b.pts.map((p, i) => lerp(a.pts[i], p, e)), ...(edges ? { edges } : {}) }
}

const sameFaces = (a: Shape, b: Shape): boolean =>
  a.faces.length === b.faces.length && a.faces.every((f, i) => f.pts.length === b.faces[i].pts.length)

function tweenShapes(from: Shape[], to: Shape[], e: number): Shape[] {
  const was = new Map(from.map((s) => [s.id, s]))
  return to.map((s) => {
    const a = was.get(s.id)
    return a && sameFaces(a, s) ? { ...s, faces: s.faces.map((f, i) => tweenFace(a.faces[i], f, e)) } : s
  })
}

// The drawing `e` of the way (0…1, already eased) from `from` to `to`.
export function tweenFrame(from: Frame, to: Frame, e: number): Frame {
  const dims = new Map(from.dims.map((d) => [d.id, d]))
  const badges = new Map(from.badges.map((b) => [b.part, b]))
  return {
    shapes: tweenShapes(from.shapes, to.shapes, e),
    decals: tweenShapes(from.decals, to.decals, e),
    hidden: from.hidden.length === to.hidden.length ? lerpSegs(from.hidden, to.hidden, e) : to.hidden,
    badges: to.badges.map((b) => {
      const a = badges.get(b.part)
      return a ? { ...b, at: lerp(a.at, b.at, e) } : b
    }),
    dims: to.dims.map((d) => {
      const a = dims.get(d.id)
      return a ? { ...d, a: lerp(a.a, d.a, e), b: lerp(a.b, d.b, e) } : d
    }),
  }
}
