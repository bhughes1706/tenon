// The joint close-up (digest §3.3): one rail end meeting the left stile, drawn as solids with
// real holes, in three modes: apart, together and cut in half. Ported from the approved mockup
// (Main.dc.html: uniqSorted, grid, inR, gridPiece, jointScene, hatchPath, and the close-up part
// of the scene block). Pure: no React. The stage sorts the shapes for its camera and draws them.
//
// Every size is the engine's:
//   - the bands up the rail's end (tenons, the haunch, the stub between double tenons, a stub
//     tenon, a loose tenon), how deep they go and how thick they are: jointLayout, through
//     railEnd; a haunch's length: haunchDepth (the joint's own, else the stile's groove);
//   - the stile's and the rail's grooves: their edge_grooves;
//   - where the stile, the rail and the panel are: their boxes (readDoor);
//   - the panel's hold in its grooves at its driest, which way it moves, its rabbet: fitPanel.
// What the screen decides, and only that: how much of the stile and rail to show, how far the
// parts are pulled apart, the colours and the hatching.
//
// Each piece is a grid of cells, cut at every edge that matters; solid(x, y, z) says which cells
// are wood. Each run of solid cells up the y axis becomes one block (one shape to sort). A block
// carries only the faces open to the air, and each face only the edges where the surface really
// turns, so a piece of many cells still draws as one solid, holes and all.

import { fitPanel, worldOBB } from '@tenon/core'
import type { Board, CutlistSpecies, Model, Vec3 } from '@tenon/core'
import { closeUpRail, panelBeside } from '../model/door.js'
import type { Door, DoorRail } from '../model/door.js'
import { MIN_BEARING, haunchDepth, railEnd } from '../model/joinery.js'
import { LOOSE_RGB, panelRgb, woodRgb } from './paint.js'
import { boxEdges, boxFaces, nearestAxis, shade, showsTo } from './projection.js'
import type { Cam, Face, RGB, Shape } from './projection.js'

export type JointMode = 'apart' | 'together' | 'cut'
export type JointPiece = 'stile' | 'rail' | 'panel' | 'loose' | 'gap'

// One block of the close-up: a run of cells of one piece. `tag` marks a rail's tenons (the cells
// past its shoulder) and a loose tenon: dashed when hidden in the stile.
export interface Block {
  piece: JointPiece
  min: Vec3
  max: Vec3
  tag?: 'tenon'
}

type Box = { min: Vec3; max: Vec3 }

export interface JointMeta {
  sx: number // how far the stile is moved along x: apart, 1″ clear of the longest tenon
  sIn: number // the stile's inside face, as drawn
  rx0: number // the rail's shoulder, as drawn: apart, a loose tenon's rail moves 1″ clear of it
  rx1: number // where the close-up cuts the rail (and the panel) off
  sy0: number // the stile piece shown, bottom to top
  sy1: number
  // How far the panel reaches into the across-grain groove at its driest: fitPanel's bearing,
  // held to 0…the groove's depth, as drawn. `short`: fitPanel's bearing is under 1/4″.
  bearing: number
  short: boolean
  horiz: boolean // the panel's grain runs across the door, so it moves up and down
  mortises: Box[] // the mortises hidden in the stile (and a loose tenon's in the rail)
}

// - blocks[i] is shapes[i]'s box and piece.
// - shapes: unsorted. Their faces carry `edges` and `cut` (projection.ts Face) and each shape
//   its `hatch`.
// - dashed: segments the stage draws as hidden lines (HIDDEN_LINE): together, the tenons inside
//   the stile; apart, the mortises; cut in half, none.
export interface JointScene {
  blocks: Block[]
  shapes: Shape[]
  dashed: [Vec3, Vec3][]
  meta: JointMeta
}

type Range = [number, number]
type Axis = 0 | 1 | 2
type Sign = 1 | -1

const GAP_RGB: RGB = [238, 128, 74] // the empty part of a groove a short panel leaves
const GAP_EDGE = '#B23A0B'
const EDGE_TONE = 0.42 // a piece's edges, of its colour
const EDGE_W = 1.1
const HATCH: Record<JointPiece, number> = { stile: Math.PI / 4, rail: -Math.PI / 4, panel: Math.PI / 4, loose: 0, gap: Math.PI / 4 }
const HATCH_GAP = 5.5 // px between hatch lines
const PANEL_HATCH_GAP = 8
const APART = 1 // in — what parts pulled apart clear each other by

// How much of the stile shows beyond the rail: half the rail's width, held to 1″…2 1/2″, never
// more than the opening. How much of the rail: 0.6 of the stile's or the rail's width, whichever
// is wider, held to 1 1/2″…3″ (a loose tenon's rail piece at least 1″ longer than the tenon),
// never more than the rail.
const STILE_SHOWN = { share: 0.5, min: 1, max: 2.5 }
const RAIL_SHOWN = { share: 0.6, min: 1.5, max: 3 }

const EPS = 1e-7
const near = (a: number, b: number): boolean => Math.abs(a - b) < EPS
const inR = (v: number, r: Range): boolean => v > r[0] && v < r[1]

function uniqSorted(a: number[]): number[] {
  const out: number[] = []
  for (const v of [...a].sort((p, q) => p - q)) if (!out.length || v - out[out.length - 1] > EPS) out.push(v)
  return out
}

// The cuts along one axis of a piece: its two ends and every cut strictly between them.
const grid = (r: Range, cuts: number[]): number[] => uniqSorted([r[0], r[1], ...cuts.filter((v) => v > r[0] + EPS && v < r[1] - EPS)])

// ── Pieces as grids of cells ────────────────────────────────────────────────

interface PieceGrid {
  piece: JointPiece
  part: string // the board the faces belong to
  rgb: RGB
  xs: number[]
  ys: number[]
  zs: number[]
  solid: (x: number, y: number, z: number) => boolean
  cutAt: (axis: Axis, sign: Sign, at: number) => boolean // a face where the close-up cuts the piece
  tagAt?: (x: number) => 'tenon' | undefined
}

type Built = { blocks: Block[]; shapes: Shape[] }

function gridPiece(out: Built, g: PieceGrid): void {
  const C = [g.xs, g.ys, g.zs]
  const [nx, ny, nz] = C.map((c) => c.length - 1)
  if (nx < 1 || ny < 1 || nz < 1) return
  const id = (i: number, j: number, k: number): number => (i * ny + j) * nz + k
  const S: boolean[] = []
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      for (let k = 0; k < nz; k++) {
        S[id(i, j, k)] = g.solid((g.xs[i] + g.xs[i + 1]) / 2, (g.ys[j] + g.ys[j + 1]) / 2, (g.zs[k] + g.zs[k + 1]) / 2)
      }
    }
  }
  const at = (c: number[]): boolean =>
    c[0] >= 0 && c[1] >= 0 && c[2] >= 0 && c[0] < nx && c[1] < ny && c[2] < nz && S[id(c[0], c[1], c[2])]
  const step = (c: number[], a: number, s: number): number[] => {
    const d = [...c]
    d[a] += s
    return d
  }

  // The faces of one cell that are open to the air, each with the edges where the surface turns.
  const cellFaces = (c: number[], faces: Face[]): void => {
    for (const a of [0, 1, 2] as const) {
      for (const sign of [-1, 1] as const) {
        if (at(step(c, a, sign))) continue
        const u = (a + 1) % 3
        const w = (a + 2) % 3
        const pc = C[a][c[a] + (sign > 0 ? 1 : 0)]
        const [u0, u1, w0, w1] = [C[u][c[u]], C[u][c[u] + 1], C[w][c[w]], C[w][c[w] + 1]]
        const P = (uu: number, ww: number): Vec3 => {
          const p: Vec3 = [0, 0, 0]
          p[a] = pc
          p[u] = uu
          p[w] = ww
          return p
        }
        const edges: [Vec3, Vec3][] = []
        for (const [ax, dir, v] of [[u, -1, u0], [u, 1, u1], [w, -1, w0], [w, 1, w1]] as const) {
          const nb = step(c, ax, dir)
          if (at(nb) && !at(step(nb, a, sign))) continue // the surface carries on flat: no line
          edges.push(ax === u ? [P(v, w0), P(v, w1)] : [P(u0, v), P(u1, v)])
        }
        const n: Vec3 = [0, 0, 0]
        n[a] = sign
        faces.push({ pts: [P(u0, w0), P(u1, w0), P(u1, w1), P(u0, w1)], n, part: g.part, axis: a, sign, edges, cut: g.cutAt(a, sign, pc) })
      }
    }
  }

  const stroke = g.piece === 'gap' ? GAP_EDGE : shade(g.rgb, EDGE_TONE)
  const hatchGap = g.piece === 'panel' ? PANEL_HATCH_GAP : HATCH_GAP
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      let start = -1
      for (let j = 0; j <= ny; j++) {
        const sol = j < ny && S[id(i, j, k)]
        if (sol && start < 0) start = j
        if (sol || start < 0) continue
        const tag = g.tagAt?.((g.xs[i] + g.xs[i + 1]) / 2)
        const faces: Face[] = []
        for (let jj = start; jj < j; jj++) cellFaces([i, jj, k], faces)
        const kind: Shape['kind'] = g.piece === 'loose' ? 'loose' : g.piece === 'gap' ? 'gap' : tag === 'tenon' ? 'tenon' : 'part'
        out.shapes.push({
          id: `${g.piece}:${out.blocks.length}`,
          kind,
          faces,
          rgb: [...g.rgb],
          stroke,
          strokeW: EDGE_W,
          hatch: { ang: HATCH[g.piece], gap: hatchGap },
        })
        out.blocks.push({
          piece: g.piece,
          min: [g.xs[i], g.ys[start], g.zs[k]],
          max: [g.xs[i + 1], g.ys[j], g.zs[k + 1]],
          ...(tag ? { tag } : {}),
        })
        start = -1
      }
    }
  }
}

// ── What the engine says ────────────────────────────────────────────────────

type Groove = { axis: Axis; sign: Sign; depth: number; z: Range }

// A board's edge grooves in the door's frame: the face each is cut in (axis and which way), how
// deep, and where it sits across the door's thickness (z).
export function groovesOf(board: Board, box: Box): Groove[] {
  const { axes } = worldOBB(board)
  return board.edge_grooves.map((g) => {
    const local = g.edge === 'left' || g.edge === 'right' ? 0 : 1
    const outward = g.edge === 'right' || g.edge === 'top' ? 1 : -1
    const { axis, sign } = nearestAxis([axes[local][0] * outward, axes[local][1] * outward, axes[local][2] * outward])
    const mid = (box.min[2] + box.max[2]) / 2 + g.offset * axes[2][2]
    return { axis, sign, depth: g.depth, z: [mid - g.width / 2, mid + g.width / 2] }
  })
}

// One band up the rail's end: where it is, how far into the stile it goes, how thick; a loose
// tenon goes `len` into the rail too.
type Band = { y: Range; len: number; z: Range; loose: boolean }

// The bands of a rail's left end from the engine's layout, centred where rail and stile overlap
// across the thickness, all as thick as the tenon (a stub's is the groove's width). The haunch
// and the stub between double tenons (made only beside a haunch) go as long as the haunch; when
// the model doesn't say how long that is, they are left out. `loose`: a loose tenon's depth.
function bandsOf(model: Model, door: Door, rail: DoorRail, stile: Box, railBox: Box): { bands: Band[]; loose: number | null } {
  const end = railEnd(model, door, rail)
  if (!end) return { bands: [], loose: null }
  const { lay } = end
  const mid = (Math.max(railBox.min[2], stile.min[2]) + Math.min(railBox.max[2], stile.max[2])) / 2
  const z: Range = [mid - lay.tenonThk / 2, mid + lay.tenonThk / 2]
  const bands: Band[] = lay.tenonBands.map((y) => ({ y, len: lay.depth, z, loose: lay.loose }))
  const hd = haunchDepth(end)
  if (lay.haunchBand && hd !== null) {
    bands.push({ y: lay.haunchBand, len: hd, z, loose: false })
    if (lay.gapBand) bands.push({ y: lay.gapBand, len: hd, z, loose: false })
  }
  return { bands, loose: lay.loose ? lay.depth : null }
}

// ── The close-up ────────────────────────────────────────────────────────────

const noMeta = (): JointMeta => ({ sx: 0, sIn: 0, rx0: 0, rx1: 0, sy0: 0, sy1: 0, bearing: 0, short: false, horiz: false, mortises: [] })

// The left end of the first rail of group `key` (door.ts closeUpRail) in what it goes into (the
// left stile, for a rail across the door). `species` and `swing` are what the cut list is built
// with (fitPanel's). With the stage's camera `c`, the dashed lines keep only the faces turned
// toward it, as the mockup drew them; without, every edge once. A door with no such rail, or a
// rail end with no joint, gives an empty scene.
export function jointScene(
  model: Model,
  door: Door,
  key: string,
  mode: JointMode,
  species: Record<string, CutlistSpecies>,
  swing: number,
  c?: Cam,
): JointScene {
  const out: Built = { blocks: [], shapes: [] }
  const rail = closeUpRail(door, key)
  const leftEnd = rail && model.joints.find((j) => j.id === rail.joints[0]?.left)
  const stile = leftEnd ? door.partById[leftEnd.a] : undefined
  const railPart = rail ? door.partById[rail.ids[0]] : undefined
  if (door.kind !== 'frame' || !rail || !stile || !railPart) return { ...out, dashed: [], meta: noMeta() }
  const { which } = rail

  const S = stile.box
  const R = railPart.box
  const cutM = mode === 'cut'
  const zc = (S.min[2] + S.max[2]) / 2
  const zsplit = cutM ? [zc] : []
  const keep = (z: number): boolean => !cutM || z < zc
  const cutZ = (a: Axis, s: Sign, at: number): boolean => cutM && a === 2 && s > 0 && near(at, zc)

  // The stile's groove up its inside edge; the rail's along its edges, run out through its end.
  const sw = S.max[0] // the stile's inside face, where the rail's shoulders meet it
  const [y0, y1] = [R.min[1], R.max[1]]
  const sg = groovesOf(stile.board, S).find((g) => g.axis === 0 && g.sign === 1)
  const gd = sg?.depth ?? 0
  const G = sg?.z ?? null
  const rg = groovesOf(railPart.board, R).filter((g) => g.axis === 1)
  const railCuts = rg.map((g) => ({ y: (g.sign < 0 ? [y0, y0 + g.depth] : [y1 - g.depth, y1]) as Range, z: g.z }))
  const below = Math.max(0, ...rg.filter((g) => g.sign < 0).map((g) => g.depth))
  const above = Math.max(0, ...rg.filter((g) => g.sign > 0).map((g) => g.depth))
  const lo = y0 + below // the floor of the rail's groove under it
  const hi = y1 - above // and over it

  const { bands, loose } = bandsOf(model, door, rail, S, R)
  const deep = Math.max(gd, ...bands.map((b) => b.len))

  const panel = panelBeside(door, railPart.id)
  const fit0 = panel ? fitPanel(panel.board, species[panel.board.species], swing) : null
  const fit = fit0 && fit0.crossGrainAxis !== null ? fit0 : null // null: not a fitted panel

  // How much shows, and where each piece sits.
  const stileR = door.stileR ? door.partById[door.stileR] : undefined
  const span = stileR ? stileR.box.min[0] - sw : Infinity
  const opening = panel ? panel.box.max[1] - panel.box.min[1] : Infinity
  const h = y1 - y0
  const ext = Math.min(opening, Math.max(STILE_SHOWN.min, Math.min(STILE_SHOWN.max, h * STILE_SHOWN.share)))
  let Lr = Math.min(span, Math.max(RAIL_SHOWN.min, Math.min(RAIL_SHOWN.max, RAIL_SHOWN.share * Math.max(S.max[0] - S.min[0], h))))
  if (loose !== null) Lr = Math.min(span, Math.max(Lr, loose + APART))
  const sy0 = which === 'bottom' ? S.min[1] : y0 - ext
  const sy1 = which === 'top' ? S.max[1] : y1 + ext
  const sx = mode === 'apart' ? -((loose ?? deep) + APART) : 0
  const rs = mode === 'apart' && loose !== null ? loose + APART : 0
  const sIn = sw + sx
  const rx0 = sw + rs
  const rx1 = rx0 + Lr

  // The panel at its driest: across the grain it reaches `bearing` into its grooves, along the
  // grain the full depth of theirs.
  const horiz = fit?.crossGrainVertical ?? false
  const bearing = fit ? Math.max(0, Math.min(fit.grooveDepth, fit.bearing)) : 0
  const short = fit !== null && fit.bearing < MIN_BEARING - 1e-9
  const dX = horiz ? gd : bearing // into the stile's groove
  const dBelow = horiz ? bearing : below // into the rail's groove, the panel under the rail
  const dAbove = horiz ? bearing : above // and over it

  // The stile: the groove up its inside edge, and a mortise or slot for every band.
  gridPiece(out, {
    piece: 'stile',
    part: stile.id,
    rgb: woodRgb(stile.board.species),
    xs: grid([S.min[0] + sx, sIn], [sIn - gd, ...bands.map((b) => sIn - b.len)]),
    ys: grid([sy0, sy1], bands.flatMap((b) => b.y)),
    zs: grid([S.min[2], S.max[2]], [...(G ?? []), ...bands.flatMap((b) => b.z), ...zsplit]),
    solid: (x, y, z) => {
      if (!keep(z)) return false
      if (G && x > sIn - gd && inR(z, G)) return false
      return !bands.some((b) => x > sIn - b.len && inR(y, b.y) && inR(z, b.z))
    },
    cutAt: (a, s, at) =>
      cutZ(a, s, at) || (a === 1 && ((s < 0 && which !== 'bottom' && near(at, sy0)) || (s > 0 && which !== 'top' && near(at, sy1)))),
  })

  // The rail and the tenons cut on its end, one piece; a loose tenon's mortise goes into it. Its
  // grooves run out through its end, through a stub tenon too: the engine lays a stub across the
  // rail's whole width, and the groove takes the part of it that lies in the groove.
  const tx = loose !== null ? 0 : deep
  gridPiece(out, {
    piece: 'rail',
    part: railPart.id,
    rgb: woodRgb(railPart.board.species),
    xs: grid([rx0 - tx, rx1], [rx0, ...bands.map((b) => (b.loose ? rx0 + b.len : rx0 - b.len))]),
    ys: grid([y0, y1], [...railCuts.flatMap((g) => g.y), ...bands.flatMap((b) => b.y)]),
    zs: grid([R.min[2], R.max[2]], [...railCuts.flatMap((g) => g.z), ...bands.flatMap((b) => b.z), ...zsplit]),
    solid: (x, y, z) => {
      if (!keep(z)) return false
      if (railCuts.some((g) => inR(y, g.y) && inR(z, g.z))) return false
      if (x < rx0) return bands.some((b) => !b.loose && x > rx0 - b.len && inR(y, b.y) && inR(z, b.z))
      return !bands.some((b) => b.loose && x < rx0 + b.len && inR(y, b.y) && inR(z, b.z))
    },
    cutAt: (a, s, at) => cutZ(a, s, at) || (a === 0 && s > 0 && near(at, rx1)),
    tagAt: (x) => (x < rx0 ? 'tenon' : undefined),
  })

  // A loose tenon, its own piece: half in the stile, half in the rail (apart, 1″ clear of both).
  for (const b of bands) {
    if (!b.loose) continue
    gridPiece(out, {
      piece: 'loose',
      part: railPart.id,
      rgb: LOOSE_RGB,
      xs: grid([sw - b.len, sw + b.len], []),
      ys: grid(b.y, []),
      zs: grid(b.z, zsplit),
      solid: (_x, _y, z) => keep(z),
      cutAt: cutZ,
      tagAt: () => 'tenon',
    })
  }

  if (panel) {
    // The panel's corner, moving with the rail; one thicker than its groove is rabbeted on the
    // front down to a tongue as thick as the groove, its back face where the engine put it.
    const PZ: Range = [panel.box.min[2], panel.box.max[2]]
    const rab = fit?.rabbet ?? null
    const r = rab?.width ?? 0
    const tongue: Range = rab ? [PZ[0], PZ[0] + rab.tongue] : PZ
    const px0 = sw - dX + rs
    const rgb = panelRgb(panel.board.species)
    const panelPiece = (yA: number, yB: number, railAbove: boolean): void => {
      const end = railAbove ? yA : yB // where the close-up cuts the panel off
      const yr = railAbove ? yB - r : yA + r
      gridPiece(out, {
        piece: 'panel',
        part: panel.id,
        rgb,
        xs: grid([px0, rx1], rab ? [px0 + r] : []),
        ys: grid([yA, yB], rab ? [yr] : []),
        zs: grid(PZ, [...(rab ? [tongue[1]] : []), ...zsplit]),
        solid: (x, y, z) => {
          if (!keep(z)) return false
          if (!rab || z < tongue[1]) return true
          return x > px0 + r && (railAbove ? y < yr : y > yr)
        },
        cutAt: (a, s, at) =>
          cutZ(a, s, at) || (a === 0 && s > 0 && near(at, rx1)) || (a === 1 && s === (railAbove ? -1 : 1) && near(at, end)),
      })
    }
    if (which !== 'bottom') panelPiece(sy0, y0 + dBelow, true)
    if (which !== 'top') panelPiece(y1 - dAbove, sy1, false)

    // Too little panel in the groove: the empty part of the across-grain groove shows orange.
    if (short) {
      const gapBox = (min: Vec3, max: Vec3, cutAt: PieceGrid['cutAt']): void => {
        if (max[0] - min[0] < 1e-6 || max[1] - min[1] < 1e-6) return
        gridPiece(out, {
          piece: 'gap',
          part: panel.id,
          rgb: GAP_RGB,
          xs: grid([min[0], max[0]], []),
          ys: grid([min[1], max[1]], []),
          zs: grid([min[2], max[2]], zsplit),
          solid: (_x, _y, z) => keep(z),
          cutAt,
        })
      }
      if (horiz) {
        const atEnd: PieceGrid['cutAt'] = (a, s, at) => cutZ(a, s, at) || (a === 0 && s > 0 && near(at, rx1))
        if (which !== 'bottom') gapBox([rx0, y0 + dBelow, tongue[0]], [rx1, lo, tongue[1]], atEnd)
        if (which !== 'top') gapBox([rx0, hi, tongue[0]], [rx1, y1 - dAbove, tongue[1]], atEnd)
      } else {
        if (which !== 'bottom') {
          gapBox([sIn - gd, sy0, tongue[0]], [sIn - dX, lo, tongue[1]], (a, s, at) => cutZ(a, s, at) || (a === 1 && s < 0 && near(at, sy0)))
        }
        if (which !== 'top') {
          gapBox([sIn - gd, hi, tongue[0]], [sIn - dX, sy1, tongue[1]], (a, s, at) => cutZ(a, s, at) || (a === 1 && s > 0 && near(at, sy1)))
        }
      }
    }
  }

  // The mortises hidden in the stile: every band deeper than the groove, and a loose tenon's
  // (with its mortise in the rail).
  const mortises: Box[] = []
  for (const b of bands) {
    if (b.len > gd + 1e-9 || b.loose) mortises.push({ min: [sIn - b.len, b.y[0], b.z[0]], max: [sIn, b.y[1], b.z[1]] })
    if (b.loose) mortises.push({ min: [rx0, b.y[0], b.z[0]], max: [rx0 + b.len, b.y[1], b.z[1]] })
  }

  const dashed =
    mode === 'together' ? tenonLines(out, c) : mode === 'apart' ? mortiseLines(mortises, c) : []

  return { ...out, dashed, meta: { sx, sIn, rx0, rx1, sy0, sy1, bearing, short, horiz, mortises } }
}

// ── Hidden lines ────────────────────────────────────────────────────────────

// Each segment once (two faces share an edge).
function once(segs: [Vec3, Vec3][]): [Vec3, Vec3][] {
  const seen = new Set<string>()
  return segs.filter(([p, q]) => {
    const key = [p.join(','), q.join(',')].sort().join(' ')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Together: the edges of the tenons' faces (inside the stile), those turned toward the camera.
function tenonLines(out: Built, c: Cam | undefined): [Vec3, Vec3][] {
  return once(
    out.shapes
      .filter((_, i) => out.blocks[i].tag === 'tenon')
      .flatMap((sh) => sh.faces.filter((f) => !c || showsTo(f, c)).flatMap((f) => f.edges ?? [])),
  )
}

// Apart: the mortises' outlines, the faces turned toward the camera.
function mortiseLines(mortises: Box[], c: Cam | undefined): [Vec3, Vec3][] {
  return once(
    mortises.flatMap((m) =>
      c
        ? boxFaces(m.min, m.max, '')
            .filter((f) => showsTo(f, c))
            .flatMap((f) => f.pts.map((p, i): [Vec3, Vec3] => [p, f.pts[(i + 1) % f.pts.length]]))
        : boxEdges(m.min, m.max),
    ),
  )
}

// ── Section hatching ────────────────────────────────────────────────────────

// Parallel lines at angle `ang` (radians), `gap` px apart, clipped to a convex screen polygon, as
// one SVG path. Lines shorter than 1px are left out.
export function hatchPath(poly: [number, number][], ang: number, gap: number): string {
  const N = poly.length
  if (N < 3 || !(gap > 0)) return ''
  const c = Math.cos(ang)
  const s = Math.sin(ang)
  const pr = poly.map((p) => -s * p[0] + c * p[1])
  const lo = Math.min(...pr)
  const hi = Math.max(...pr)
  let d = ''
  for (let k = Math.ceil(lo / gap) * gap; k < hi; k += gap) {
    let t0 = Infinity
    let t1 = -Infinity
    for (let i = 0; i < N; i++) {
      const fa = pr[i] - k
      const fb = pr[(i + 1) % N] - k
      if (fa < 0 === fb < 0) continue
      const u = fa / (fa - fb)
      const A = poly[i]
      const B = poly[(i + 1) % N]
      const t = c * (A[0] + (B[0] - A[0]) * u) + s * (A[1] + (B[1] - A[1]) * u)
      if (t < t0) t0 = t
      if (t > t1) t1 = t
    }
    if (t1 - t0 > 1) {
      d += `M${(-s * k + c * t0).toFixed(1)} ${(c * k + s * t0).toFixed(1)}L${(-s * k + c * t1).toFixed(1)} ${(c * k + s * t1).toFixed(1)}`
    }
  }
  return d
}
