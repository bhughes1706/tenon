// The designer's orthographic painter (digest §2.6, §7.3), ported from the approved mockup
// (Main.dc.html: cam, dot, boxFaces, prismFaces, shade, mix, corners, orderPair, sortShapes and
// the fit rule). It turns boxes into faces, shades them by their normal, orders shapes back to
// front and fits them to the stage. Pure: no React, no engine; the scenes (doorScene,
// genericScene, jointScene) build the shapes from the engine's numbers.
//
// The camera: yaw t and pitch p in degrees; right r, up u, and v toward the viewer. A point P
// lands on the screen at [ox + s·(P·r), oy − s·(P·u)]. A face shows when n·v > 1e-4.

import type { Vec3 } from '@tenon/core'

export type RGB = [number, number, number]

export interface Cam {
  r: Vec3
  u: Vec3
  v: Vec3
}

export function cam(yaw: number, pitch: number): Cam {
  const t = (yaw * Math.PI) / 180
  const p = (pitch * Math.PI) / 180
  return {
    r: [Math.cos(t), 0, -Math.sin(t)],
    u: [-Math.sin(t) * Math.sin(p), Math.cos(p), -Math.cos(t) * Math.sin(p)],
    v: [Math.sin(t) * Math.cos(p), Math.sin(p), Math.cos(t) * Math.cos(p)],
  }
}

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// One flat face: its corners in order, its outward normal, the part it belongs to, and the world
// axis it looks along with which way (for a face that isn't square to the axes, the axis its
// normal is nearest). `fill` overrides the shaded fill (the face hardware would drop on).
//
// A face of two points is a line drawn on a face (a glue line): it is stroked, never filled.
//
// The joint close-up builds its solids from many small faces (jointScene), so they carry two more:
//   - edges: the lines where the surface really turns. The stage strokes such a face in its own
//     fill, so the seams between cells don't show, and draws these in the shape's stroke.
//   - cut: a section face, where the close-up cuts a part off or in half. The stage fills it
//     with the shape's colour × 1.05 and hatches it as the shape's `hatch` says.
//
// A cabinet's opening drawn as a faint outline (cabinetScene) names no part (`part` is ''): its face
// carries `opening`, "<block>:<section>", which a click picks.
export interface Face {
  pts: Vec3[]
  n: Vec3
  part: string
  axis: 0 | 1 | 2
  sign: 1 | -1
  fill?: string
  edges?: [Vec3, Vec3][]
  cut?: boolean
  opening?: string
}

// A solid drawn in one colour and outline: a part, a tenon, a loose tenon, hardware, or (in the
// joint close-up) a cut piece or a gap. `rgb` is the base colour, shaded per face by `lum`;
// `hatch` is how its section faces (Face.cut) are hatched: angle in radians, gap in px.
// `fill` (a CSS colour, or a custom property) is for a part that is not lit like wood, a pane of
// glass: every face is filled in it, unshaded, at `fillOpacity`; the outline is still the shape's.
export interface Shape {
  id: string
  kind: 'part' | 'hw' | 'tenon' | 'loose' | 'cut' | 'gap' | 'opening'
  faces: Face[]
  rgb: RGB
  stroke: string
  strokeW: number
  hatch?: { ang: number; gap: number }
  fill?: string
  fillOpacity?: number
}

// Where the drawing sits on the stage: scale (px per inch) and the screen origin.
export interface Projected {
  s: number
  ox: number
  oy: number
}

export const showsTo = (f: Face, c: Cam): boolean => dot(f.n, c.v) > 1e-4

export function project(p: Vec3, c: Cam, pr: Projected): [number, number] {
  return [pr.ox + pr.s * dot(p, c.r), pr.oy - pr.s * dot(p, c.u)]
}

// ── Light ───────────────────────────────────────────────────────────────────

// The light comes from up, left and in front.
export const LIGHT: Vec3 = (() => {
  const l: Vec3 = [-0.45, 0.8, 0.55]
  const m = Math.hypot(...l)
  return [l[0] / m, l[1] / m, l[2] / m]
})()

// How brightly a face with normal n is lit.
export const lum = (n: Vec3): number => 0.73 + 0.29 * Math.max(0, dot(n, LIGHT))

export function shade(rgb: RGB, light: number): string {
  return `rgb(${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * light)))).join(',')})`
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

// ── Faces ───────────────────────────────────────────────────────────────────

// The six faces of a box square to the axes.
export function boxFaces(min: Vec3, max: Vec3, part: string): Face[] {
  const faces: Face[] = []
  for (const a of [0, 1, 2] as const) {
    for (const sign of [-1, 1] as const) {
      const j = (a + 1) % 3
      const k = (a + 2) % 3
      const c = sign > 0 ? max[a] : min[a]
      const pts = [
        [min[j], min[k]],
        [max[j], min[k]],
        [max[j], max[k]],
        [min[j], max[k]],
      ].map(([pj, pk]) => {
        const p: Vec3 = [0, 0, 0]
        p[a] = c
        p[j] = pj
        p[k] = pk
        return p
      })
      const n: Vec3 = [0, 0, 0]
      n[a] = sign
      faces.push({ pts, n, part, axis: a, sign })
    }
  }
  return faces
}

export function corners(min: Vec3, max: Vec3): Vec3[] {
  const out: Vec3[] = []
  for (let i = 0; i < 8; i++) out.push([i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]])
  return out
}

// The twelve edges of a box square to the axes, each once (hidden outlines).
export function boxEdges(min: Vec3, max: Vec3): [Vec3, Vec3][] {
  const c = corners(min, max)
  const out: [Vec3, Vec3][] = []
  for (let i = 0; i < 8; i++) {
    for (const bit of [1, 2, 4]) if (!(i & bit)) out.push([c[i], c[i | bit]])
  }
  return out
}

// The world axis a normal is nearest, and which way along it.
export function nearestAxis(n: Vec3): { axis: 0 | 1 | 2; sign: 1 | -1 } {
  const m = n.map(Math.abs)
  const axis = m[0] >= m[1] && m[0] >= m[2] ? 0 : m[1] >= m[2] ? 1 : 2
  return { axis, sign: n[axis] < 0 ? -1 : 1 }
}

// An n-sided prism standing on `axis`, centred at c, radius r, height h (round hardware).
export function prismFaces(c: Vec3, axis: 0 | 1 | 2, r: number, h: number, n: number, part: string): Face[] {
  const A = (axis + 1) % 3
  const B = (axis + 2) % 3
  const ring: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const an = (2 * Math.PI * i) / n
    ring.push([Math.cos(an) * r, Math.sin(an) * r])
  }
  const pt = (q: [number, number], t: number): Vec3 => {
    const p: Vec3 = [c[0], c[1], c[2]]
    p[A] += q[0]
    p[B] += q[1]
    p[axis] += t
    return p
  }
  const up: Vec3 = [0, 0, 0]
  const down: Vec3 = [0, 0, 0]
  up[axis] = 1
  down[axis] = -1
  const faces: Face[] = [
    { pts: ring.map((q) => pt(q, h / 2)), n: up, part, axis, sign: 1 },
    { pts: ring.map((q) => pt(q, -h / 2)), n: down, part, axis, sign: -1 },
  ]
  for (let i = 0; i < n; i++) {
    const q0 = ring[i]
    const q1 = ring[(i + 1) % n]
    const m = (2 * Math.PI * (i + 0.5)) / n
    const nn: Vec3 = [0, 0, 0]
    nn[A] = Math.cos(m)
    nn[B] = Math.sin(m)
    faces.push({ pts: [pt(q0, -h / 2), pt(q1, -h / 2), pt(q1, h / 2), pt(q0, h / 2)], n: nn, part, ...nearestAxis(nn) })
  }
  return faces
}

// The box around every corner of a shape's faces.
export function boundsOf(shape: Shape): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const f of shape.faces) {
    for (const p of f.pts) {
      for (let i = 0; i < 3; i++) {
        if (p[i] < min[i]) min[i] = p[i]
        if (p[i] > max[i]) max[i] = p[i]
      }
    }
  }
  return { min, max }
}

// ── Painter's order ─────────────────────────────────────────────────────────

type P2 = [number, number]
type Placed = { min: Vec3; max: Vec3; sb: [number, number, number, number]; hull: P2[]; depth: number }

// 1 when A lies wholly behind B along every axis the viewer looks along that separates them, −1 when
// in front, 0 when no axis separates them or two axes disagree (then the boxes can't both be on one
// line of sight, and neither covers the other).
function orderPair(A: Placed, B: Placed, v: Vec3): number {
  let verdict = 0
  for (let i = 0; i < 3; i++) {
    if (Math.abs(v[i]) < 1e-6) continue
    let r = 0
    if (A.max[i] <= B.min[i] + 1e-6) r = v[i] > 0 ? 1 : -1
    else if (A.min[i] >= B.max[i] - 1e-6) r = v[i] > 0 ? -1 : 1
    if (r === 0) continue
    if (verdict !== 0 && verdict !== r) return 0
    verdict = r
  }
  return verdict
}

// The convex hull of points on the screen (Andrew's monotone chain), anticlockwise; collinear points
// are dropped, so a box seen edge on is a segment.
function hullOf(pts: P2[]): P2[] {
  const ps = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: P2[]): P2[] => {
    const out: P2[] = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 1e-12) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(ps), ...half([...ps].reverse())]
}

// Whether two convex outlines on the screen overlap (more than 1e-3 on every axis of their edges): the
// separating-axis test.
function hullsOverlap(a: P2[], b: P2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]
      const q = poly[(i + 1) % poly.length]
      const len = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (len < 1e-9) continue
      const nx = -(q[1] - p[1]) / len
      const ny = (q[0] - p[0]) / len
      let a0 = Infinity
      let a1 = -Infinity
      let b0 = Infinity
      let b1 = -Infinity
      for (const r of a) {
        const d = r[0] * nx + r[1] * ny
        a0 = Math.min(a0, d)
        a1 = Math.max(a1, d)
      }
      for (const r of b) {
        const d = r[0] * nx + r[1] * ny
        b0 = Math.min(b0, d)
        b1 = Math.max(b1, d)
      }
      if (a1 <= b0 + 1e-3 || b1 <= a0 + 1e-3) return false
    }
  }
  return true
}

// Back to front: shapes whose outlines on the screen (the hull of their box's corners) overlap are
// ordered by the axes that separate them, the rest by depth along v. A cycle is broken at the shape
// waiting on the fewest others, the furthest back of those. A new array; the shapes are left as they
// were.
export function sortShapes(shapes: Shape[], c: Cam): Shape[] {
  const N = shapes.length
  const placed: Placed[] = shapes.map((sh) => {
    const { min, max } = boundsOf(sh)
    const sb: Placed['sb'] = [Infinity, Infinity, -Infinity, -Infinity]
    const pts: P2[] = []
    for (const p of corners(min, max)) {
      const x = dot(p, c.r)
      const y = -dot(p, c.u)
      pts.push([x, y])
      sb[0] = Math.min(sb[0], x)
      sb[1] = Math.min(sb[1], y)
      sb[2] = Math.max(sb[2], x)
      sb[3] = Math.max(sb[3], y)
    }
    const mid: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
    return { min, max, sb, hull: hullOf(pts), depth: dot(mid, c.v) }
  })

  const adj: number[][] = placed.map(() => [])
  const indeg = placed.map(() => 0)
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const a = placed[i].sb
      const b = placed[j].sb
      if (a[2] <= b[0] + 1e-3 || b[2] <= a[0] + 1e-3 || a[3] <= b[1] + 1e-3 || b[3] <= a[1] + 1e-3) continue
      const r = orderPair(placed[i], placed[j], c.v)
      if (r === 0 || !hullsOverlap(placed[i].hull, placed[j].hull)) continue
      if (r === 1) {
        adj[i].push(j)
        indeg[j]++
      } else {
        adj[j].push(i)
        indeg[i]++
      }
    }
  }

  const out: Shape[] = []
  const done: boolean[] = placed.map(() => false)
  const ready: number[] = []
  for (let i = 0; i < N; i++) if (!indeg[i]) ready.push(i)
  while (out.length < N) {
    if (!ready.length) {
      // A cycle: break it at the shape waiting on the fewest others, the furthest back of those.
      let best = -1
      for (let i = 0; i < N; i++) {
        if (done[i]) continue
        if (best < 0 || indeg[i] < indeg[best] || (indeg[i] === indeg[best] && placed[i].depth < placed[best].depth)) best = i
      }
      indeg[best] = 0
      ready.push(best)
    }
    ready.sort((x, y) => placed[x].depth - placed[y].depth)
    const k = ready.shift()!
    if (done[k]) continue
    done[k] = true
    out.push(shapes[k])
    for (const m of adj[k]) if (!done[m] && --indeg[m] === 0) ready.push(m)
  }
  return out
}

// ── Fit ─────────────────────────────────────────────────────────────────────

export interface Pad {
  top: number
  side: number
  bottom: number
}

// Room kept clear round the drawing: the whole door, and the joint close-up.
export const DOOR_PAD: Pad = { top: 64, side: 104, bottom: 56 }
export const JOINT_PAD: Pad = { top: 120, side: 150, bottom: 90 }

// A further 60px is kept clear up and down for the labels.
const LABEL_ROOM = 60

// The scale and origin that fit every corner of the shapes in the padded stage, centred. `prev`
// is the scale in use: it is kept unless the scene no longer fits or could grow more than 1.8×,
// so typing a number doesn't make the drawing jump.
export function fitView(shapes: Shape[], c: Cam, stage: { w: number; h: number }, pad: Pad, prev?: number): Projected {
  const bx = [Infinity, Infinity, -Infinity, -Infinity]
  for (const sh of shapes) {
    for (const f of sh.faces) {
      for (const p of f.pts) {
        const x = dot(p, c.r)
        const y = -dot(p, c.u)
        bx[0] = Math.min(bx[0], x)
        bx[1] = Math.min(bx[1], y)
        bx[2] = Math.max(bx[2], x)
        bx[3] = Math.max(bx[3], y)
      }
    }
  }
  if (!(bx[0] <= bx[2])) bx.splice(0, 4, 0, 0, 0, 0) // nothing to draw
  const bw = Math.max(1, bx[2] - bx[0])
  const bh = Math.max(1, bx[3] - bx[1])
  const room = stage.h - pad.top - pad.bottom - LABEL_ROOM
  const fit = Math.max(0.5, Math.min((stage.w - 2 * pad.side) / bw, room / bh))
  const s = prev === undefined || !(prev > 0) || fit < prev * 0.995 || fit > prev * 1.8 ? fit : prev
  return {
    s,
    ox: stage.w / 2 - (s * (bx[0] + bx[2])) / 2,
    oy: pad.top + LABEL_ROOM / 2 + room / 2 - (s * (bx[1] + bx[3])) / 2,
  }
}
