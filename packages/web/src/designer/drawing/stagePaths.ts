// The stage's SVG paths for a scene (digest §1.3, §7.3), ported from the paint loops of the
// approved mockup (Main.dc.html lines 1705-1756): the whole door's and the joint close-up's, in
// one loop, since a scene's faces say which style they want. Pure: no React. The stage sorts the
// shapes for its camera (sortShapes) and fits them (fitView) first.
//
// For each shape, back to front, each face turned toward the camera:
//   - a face of two points is a line on a face (a glue line): stroked, never filled;
//   - a face is filled with its shape's colour shaded by its normal (or its own `fill`: the face
//     hardware would drop on; or its shape's `fill`, a pane of glass, at the shape's `fillOpacity`),
//     and outlined in the shape's stroke;
//   - a face with `edges` (the close-up's) is stroked in its own fill, so the seams between its
//     cells don't show, and then its real edges are drawn in the shape's stroke;
//   - a section face (`cut`) is filled with the shape's colour × 1.05 and hatched as the shape's
//     `hatch` says, in its colour × 0.66;
//   - then the decals on that face, so the shapes drawn after cover them too.
// Every path of a face carries the face's part, axis and sign, for picking and for hardware drops;
// an opening's outline carries its opening, for picking it.

import type { Vec3 } from '@tenon/core'
import { hatchPath } from './jointScene.js'
import { lum, project, shade, showsTo } from './projection.js'
import type { Cam, Face, Projected, Shape } from './projection.js'

export interface StagePath {
  d: string
  fill: string
  fillOpacity?: number // a shape drawn translucent (glass)
  stroke: string
  sw: number
  part: string
  axis: number
  sign: number
  opening?: string // a cabinet's opening drawn as an outline: "<block>:<section>"
}

const CUT_TONE = 1.05 // a section face, of its shape's colour
const HATCH_TONE = 0.66
const HATCH_W = 0.8
const OWN_W = 0.7 // a face stroked in its own fill

const fmt = (q: [number, number]): string => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`

// Segments as one path, in screen space.
export function segPath(segs: [Vec3, Vec3][], c: Cam, pr: Projected): string {
  return segs.map(([a, b]) => `M${fmt(project(a, c, pr))}L${fmt(project(b, c, pr))}`).join('')
}

const faceKey = (part: string, axis: number, sign: number): string => `${part}|${axis}|${sign}`

export function stagePaths(ordered: Shape[], decals: Shape[], c: Cam, pr: Projected): StagePath[] {
  const S = (p: Vec3): [number, number] => project(p, c, pr)
  const poly = (pts: Vec3[]): string => `M${pts.map((p) => fmt(S(p))).join('L')}Z`
  const onFace = new Map<string, { shape: Shape; face: Face }[]>()
  for (const shape of decals) {
    for (const face of shape.faces) {
      const k = faceKey(face.part, face.axis, face.sign)
      onFace.set(k, [...(onFace.get(k) ?? []), { shape, face }])
    }
  }

  const out: StagePath[] = []
  // One face of a shape (a part, or a decal on one), as the paths it draws.
  const draw = (sh: Shape, f: Face) => {
    const tag = { part: f.part, axis: f.axis, sign: f.sign, ...(f.opening !== undefined ? { opening: f.opening } : {}) }
    if (f.pts.length === 2) {
      out.push({ d: segPath([[f.pts[0], f.pts[1]]], c, pr), fill: 'none', stroke: sh.stroke, sw: sh.strokeW, ...tag })
      return
    }
    const own = f.edges !== undefined
    const fill = f.cut ? shade(sh.rgb, CUT_TONE) : (f.fill ?? sh.fill ?? shade(sh.rgb, lum(f.n)))
    out.push({
      d: poly(f.pts),
      fill,
      ...(sh.fillOpacity !== undefined ? { fillOpacity: sh.fillOpacity } : {}),
      stroke: own ? fill : sh.stroke,
      sw: own ? OWN_W : sh.strokeW,
      ...tag,
    })
    if (f.cut && sh.hatch) {
      const d = hatchPath(f.pts.map(S), sh.hatch.ang, sh.hatch.gap)
      if (d) out.push({ d, fill: 'none', stroke: shade(sh.rgb, HATCH_TONE), sw: HATCH_W, ...tag })
    }
    if (f.edges?.length) out.push({ d: segPath(f.edges, c, pr), fill: 'none', stroke: sh.stroke, sw: sh.strokeW, ...tag })
  }

  for (const sh of ordered) {
    for (const f of sh.faces) {
      if (!showsTo(f, c)) continue
      draw(sh, f)
      for (const dc of onFace.get(faceKey(sh.id, f.axis, f.sign)) ?? []) draw(dc.shape, dc.face)
    }
  }
  return out
}
