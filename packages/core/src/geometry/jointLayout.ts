// Mortise-and-tenon width layout from two plain boards (designer part A). Pure box geometry:
// no Manifold, no BoardSolid, so the carve (eval/joints/mortiseTenon.ts), the precondition
// (the stub's groove), the cut-list notes and the screen all read ONE layout instead of
// each re-deriving it.
//
// Computed in the PAIR frame (board a's local frame, aabb.ts pairFrame), like the carve;
// jointLayout() turns the bands into world coordinates along the rail's width.
//
// The layout (decided 2026-12-14):
//   - Each width shoulder is at least the depth of b's own edge groove on that edge, so the
//     rail's panel groove never cuts into its tenon.
//   - A haunch takes L = haunch_len ?? U/4 at the end of a, U being b's width less the far
//     shoulder. A quarter of U is a third of the tenon's width: L = (U − L) / 3.
//   - Double tenons (twin) split the rest in thirds. With a haunch the middle third stays as
//     a stub as long as the haunch (the groove depth) and as thick as the tenon.
//   - stub: full width, as thick as a's groove is wide, as long as it is deep; depth,
//     through, width_shoulders and haunch are ignored.
//   - loose: b's end touches a. One band where a haunched tenon's would be (no haunch cut);
//     twin, through, wedged and drawbore are ignored.
//   - step (long-and-short shoulders, rabbet-first glass): b's shoulder on its step face sits
//     `step` further into a than the other, at most the tenon's length; none on a loose tenon.
//
// geometry/preconditions.ts imports this module (grooveFacing), so this one must not import
// that one; the contact tolerance is repeated below for that reason.

import type { Board, EdgeGroove } from '../board.js'
import type { MortiseTenonParams } from '../joint.js'
import { WarningCode, type Warning } from '../common.js'
import { pairFrame, overlapRegion, reframeBox, extent, center, eulerXYZToMat3, type AABB, type Vec3 } from './aabb.js'

const CONTACT = 1 / 64 // in — = CONTACT_TOL in preconditions.ts
const THIN = 1 / 4 // in — a double-tenon web under this may split (§5.6)
const BAND_TOL = 1 / 64 // in — haunch stub vs groove alignment tolerance
const WORLD = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] // the world frame's axes, for reframeBox

type Axis = 0 | 1 | 2
export type Band = [number, number]

// What the screen, the notes and the cut list read. Bands are world coordinates along the
// rail's width, low to high; `shoulders` is the wood left beside the tenon band(s) at each
// end of the rail's width that is not haunch. `mortises` are the pockets cut into a, one box for
// each tenon band (the haunch's socket is not one), in world coordinates: exact when a is
// square to the world axes, as ruled boards are.
export interface MTLayoutSummary {
  tenonBands: Band[]
  gapBand: Band | null // double tenons: the middle third (a groove-deep stub when haunchBand is set)
  haunchBand: Band | null
  tenonThk: number
  depth: number // mortise depth: the stile's width when through, the groove depth for a stub
  through: boolean
  stub: boolean
  loose: boolean
  shoulders: { lo: number; hi: number }
  mortises: AABB[]
  // Where b's shoulder sits on its front face and on its back face (its own local z+ and z−),
  // along b's length in world coordinates: the same but for a stepped shoulder, whose stepped
  // face's line is `step` further into a.
  step: number
  shoulderLines: { front: number; back: number }
}

// The pair-frame boxes the layout needs; aabb.ts PairFrame satisfies it, and so does a pair
// of BoardSolids ({ aBox: a.aabb, bBox: b.aabb, bAxes: b.obb.axes }).
export interface PairBoxes {
  aBox: AABB
  bBox: AABB
  bAxes: [Vec3, Vec3, Vec3]
}

// The full layout in the pair frame, for the carve.
export interface PairMTLayout {
  R: AABB // where a and b meet (degenerate along eAxis for a loose tenon)
  eAxis: Axis // insertion (b's length)
  tAxis: Axis // tenon thickness (b's thickness)
  wAxis: Axis // tenon width (b's width)
  tenonThk: number
  tBand: Band
  through: boolean
  depth: number
  aThrough: number
  bBodyHigh: boolean // b's body (and the entry face) on the high side of eAxis
  entryFace: number // a's face where b enters
  bE: Band // the tenon's length on b (b's end → shoulder line)
  tenonBands: Band[]
  gapBand: Band | null
  haunch: 'none' | 'square' | 'sloped'
  haunchBand: Band | null
  haunchInnerHigh: boolean // the band's inner (tenon) edge is its high end
  haunchDepth: number
  shoulders: { lo: number; hi: number; haunchSide: 'lo' | 'hi' | null } // width shoulders cut on b
  stub: boolean
  loose: boolean
  step: number // how much further into a the stepped face's shoulder sits (0: square shoulders)
  stepLow: boolean // the stepped face is on the low side of tAxis
  warnings: Warning[]
}

export function pairJointLayout(
  a: Board,
  b: Board,
  frame: PairBoxes,
  params: Record<string, unknown>,
): PairMTLayout | null {
  const stub = params.stub === true
  const loose = params.loose === true
  if (stub && loose) return null // refused by the precondition
  const { aBox, bBox, bAxes } = frame
  // A loose tenon's boards only touch; grid snapping can leave a sub-1/64″ gap between them.
  const R = overlapRegion(aBox, bBox) ?? (loose ? contactRegion(aBox, bBox) : null)
  if (!R) return null
  const warnings: Warning[] = []

  const eAxis = dominantAxis(bAxes[0])
  const tAxis = dominantAxis(bAxes[2])
  const wAxis = (3 - eAxis - tAxis) as Axis

  const bBodyHigh = center(bBox)[eAxis] >= center(aBox)[eAxis]
  const entryFace = bBodyHigh ? aBox.max[eAxis] : aBox.min[eAxis]
  const bE: Band = bBodyHigh ? [bBox.min[eAxis], R.max[eAxis]] : [R.min[eAxis], bBox.max[eAxis]]
  const aThrough = extent(aBox)[eAxis]
  const engagement = extent(R)[eAxis]
  const groove = facingGroove(a, eAxis, tAxis, bBodyHigh, [R.min[tAxis], R.max[tAxis]])

  // Tenon thickness: absolute override wins over the fraction of t_b; snap to 1/16. A stub
  // fills a's groove, so it takes the groove's width as cut (not snapped).
  const tB = b.dims.t
  const frac = typeof params.thickness_fraction === 'number' ? params.thickness_fraction : 1 / 3
  let tenonThk: number
  if (stub && typeof params.thickness !== 'number' && groove) {
    tenonThk = groove.width
  } else {
    tenonThk = typeof params.thickness === 'number' ? params.thickness : frac * tB
    if (params.snap_to_tool !== false) tenonThk = snap(tenonThk, 1 / 16)
  }
  tenonThk = Math.min(tenonThk, extent(aBox)[tAxis])
  const cT = center(R)[tAxis]
  const tBand: Band = [cT - tenonThk / 2, cT + tenonThk / 2]

  // Through vs blind, and the mortise depth.
  let through: boolean
  let depth: number
  if (stub) {
    through = false
    depth = groove ? groove.depth : engagement
  } else if (loose) {
    if (typeof params.depth !== 'number') return null // refused by the precondition
    through = false
    depth = params.depth
  } else {
    through = typeof params.through === 'boolean' ? params.through : engagement >= aThrough - CONTACT
    depth = typeof params.depth === 'number' ? params.depth : engagement
    depth = through ? aThrough : Math.min(depth, aThrough - CONTACT)
  }

  // ── Width layout: shoulders → haunch band → double-tenon thirds ──────────────
  const sh = stub
    ? [0, 0]
    : Array.isArray(params.width_shoulders)
      ? (params.width_shoulders as number[])
      : [3 / 8, 3 / 8]
  let shLo = Math.max(0, sh[0] ?? 0)
  let shHi = Math.max(0, sh[1] ?? 0)
  if (!stub) {
    // b's own panel groove runs out through its end: the shoulder on that edge must reach
    // past it, or the groove cuts into the tenon (and the mortise ends up wider than it).
    const topHigh = bAxes[1][wAxis] > 0 // b's local +y ('top' edge) on the high side of wAxis
    for (const g of b.edge_grooves) {
      if (g.edge !== 'top' && g.edge !== 'bottom') continue
      if ((g.edge === 'top') === topHigh) shHi = Math.max(shHi, g.depth)
      else shLo = Math.max(shLo, g.depth)
    }
  }
  let loBound = R.min[wAxis] + shLo
  let hiBound = R.max[wAxis] - shHi

  const haunch = (stub ? 'none' : typeof params.haunch === 'string' ? params.haunch : 'none') as PairMTLayout['haunch']
  let haunchBand: Band | null = null
  let haunchInnerHigh = false
  let haunchDepth = 0
  let haunchSide: 'lo' | 'hi' | null = null
  if (haunch !== 'none') {
    // The stub belongs where the stile ends (a flush frame corner has margin 0); a mid-stile
    // haunch (both margins large) is legitimate anti-twist for wide rails.
    const marginLo = R.min[wAxis] - aBox.min[wAxis]
    const marginHi = aBox.max[wAxis] - R.max[wAxis]
    haunchSide = marginLo <= marginHi ? 'lo' : 'hi'
    // The haunch replaces its side's shoulder. L = U/4 is a third of the tenon's width.
    const U = extent(R)[wAxis] - (haunchSide === 'lo' ? shHi : shLo)
    const L = Math.min(typeof params.haunch_len === 'number' ? params.haunch_len : U / 4, U)
    if (haunchSide === 'lo') {
      loBound = R.min[wAxis] + L
      haunchBand = [R.min[wAxis], loBound]
      haunchInnerHigh = true
    } else {
      hiBound = R.max[wAxis] - L
      haunchBand = [hiBound, R.max[wAxis]]
      haunchInnerHigh = false
    }

    // §3.4 live derivation: haunch_depth defaults to the governing edge_groove's depth.
    haunchDepth = typeof params.haunch_depth === 'number' ? params.haunch_depth : groove?.depth ?? a.dims.t / 3
    if (loose) {
      // A loose tenon cuts no haunch: the band only moves to where a haunched tenon's is.
    } else if (!groove) {
      warnings.push({
        code: WarningCode.HAUNCH_NO_GROOVE,
        msg: `Haunched tenon, but ${a.name} has no panel groove on the mortised edge for the haunch to fill — using ${fmt(haunchDepth)} deep. Add an edge groove or set haunch_depth explicitly.`,
      })
    } else if (haunch === 'sloped') {
      warnings.push({
        code: WarningCode.HAUNCH_GROOVE_MISMATCH,
        msg: `Sloped haunch tapers to nothing at the end grain, so it cannot fill the groove run-out on ${a.name}. Use a square haunch to fill the groove.`,
      })
    } else if (Math.abs(groove.offset - cT) > BAND_TOL || Math.abs(groove.width - tenonThk) > BAND_TOL) {
      warnings.push({
        code: WarningCode.HAUNCH_GROOVE_MISMATCH,
        msg: `Haunch stub is ${fmt(tenonThk)} centred at ${fmt(cT)}, but ${a.name}'s groove is ${fmt(groove.width)} at offset ${fmt(groove.offset)} — the stub won't seat. Match the tenon thickness/offset to the groove.`,
      })
    }
  }

  // Double tenons: what is left in equal thirds — tenon, gap, tenon (shop rule of thumb).
  let tenonBands: Band[] = [[loBound, Math.max(loBound, hiBound)]]
  let gapBand: Band | null = null
  if (params.twin === true && !stub && !loose) {
    const third = Math.max(0, hiBound - loBound) / 3
    tenonBands = [
      [loBound, loBound + third],
      [hiBound - third, hiBound],
    ]
    gapBand = [loBound + third, hiBound - third]
    if (third < THIN) {
      warnings.push({
        code: WarningCode.THIN_MORTISE_WALL,
        msg: `Twin mortises leave a ${fmt(third)} web between them — under ${fmt(THIN)} it may split. Widen ${b.name} or drop twin.`,
      })
    }
  }

  // Long-and-short shoulders: never longer than the tenon, and none on a loose tenon (b only
  // touches a). b's back is its local −z, on the low side of tAxis when its +z points up tAxis.
  const stepParam = typeof params.step === 'number' && params.step > 0 && !loose ? params.step : 0
  const step = Math.min(stepParam, bE[1] - bE[0])
  const backLow = bAxes[2][tAxis] > 0
  const stepLow = params.step_face === 'front' ? !backLow : backLow

  if (tenonThk < tB / 4 - 1e-9) {
    warnings.push({
      code: WarningCode.TENON_THIN_FOR_STOCK,
      msg: `The tenon joining ${b.name} to ${a.name} is ${fmt(tenonThk)} thick — under a quarter of ${b.name}'s ${fmt(tB)} stock, so it is the weak point of the joint. Make it about a third of the stock: ${fmt(snap(tB / 3, 1 / 16))}.`,
    })
  }

  return {
    R, eAxis, tAxis, wAxis, tenonThk, tBand, through, depth, aThrough, bBodyHigh, entryFace, bE,
    tenonBands, gapBand,
    haunch: loose ? 'none' : haunch,
    haunchBand: loose ? null : haunchBand,
    haunchInnerHigh,
    haunchDepth,
    shoulders: { lo: shLo, hi: shHi, haunchSide: loose ? null : haunchSide },
    stub, loose, step, stepLow, warnings,
  }
}

// The layout along the rail's width (b = the rail), in inches: world coordinates when the
// stile is square to the world axes, as ruled boards are. Null when the boards don't meet,
// aren't square to each other, or the joint can't be laid out (a loose tenon without a
// depth, or stub and loose together — both refused by the precondition).
export function jointLayout(a: Board, b: Board, params: MortiseTenonParams): MTLayoutSummary | null {
  const pf = pairFrame(a, b)
  if (!pf.aligned) return null
  const lay = pairJointLayout(a, b, pf, params as unknown as Record<string, unknown>)
  if (!lay) return null

  // Pair frame → one coordinate along the rail's width: the distance along d, the world
  // direction of the pair frame's width axis, turned to point up its dominant world axis.
  // A rigid turn of the whole assembly keeps every width (d is a unit vector), and when the
  // stile is square to the world axes, d = ±that axis and this IS the world coordinate.
  const w = lay.wAxis
  const Ra = eulerXYZToMat3(...a.transform.rot)
  const d: Vec3 = [Ra[0][w], Ra[1][w], Ra[2][w]]
  const s = Math.sign(d[dominantAxis(d)]) || 1
  const base = s * (a.transform.pos[0] * d[0] + a.transform.pos[1] * d[1] + a.transform.pos[2] * d[2])
  const toWorld = (bd: Band): Band => {
    const p = base + s * bd[0]
    const q = base + s * bd[1]
    return p <= q ? [p, q] : [q, p]
  }

  const tenonBands = lay.tenonBands.map(toWorld).sort((x, y) => x[0] - y[0])
  const gapBand = lay.gapBand ? toWorld(lay.gapBand) : null
  const haunchBand = lay.haunchBand ? toWorld(lay.haunchBand) : null
  const span = toWorld([lay.R.min[w], lay.R.max[w]])
  const first = tenonBands[0][0]
  const last = tenonBands[tenonBands.length - 1][1]
  const EPS = 1e-6
  const lo = first - (haunchBand && haunchBand[1] <= first + EPS ? haunchBand[1] : span[0])
  const hi = (haunchBand && haunchBand[0] >= last - EPS ? haunchBand[0] : span[1]) - last

  // The shoulder lines along b's length, turned into the world's the same way: square at the face
  // b enters by, the stepped face's `step` further into a. Which face is b's back: its local −z
  // is on the low side of tAxis when its +z points up it.
  const along = (axis: Axis, v: number): number => {
    const e: Vec3 = [Ra[0][axis], Ra[1][axis], Ra[2][axis]]
    const t = Math.sign(e[dominantAxis(e)]) || 1
    return t * (a.transform.pos[0] * e[0] + a.transform.pos[1] * e[1] + a.transform.pos[2] * e[2]) + t * v
  }
  const square = along(lay.eAxis, lay.entryFace)
  const stepped = along(lay.eAxis, lay.bBodyHigh ? lay.entryFace - lay.step : lay.entryFace + lay.step)
  const backStepped = lay.stepLow === pf.bAxes[2][lay.tAxis] > 0
  const shoulderLines = { front: backStepped ? square : stepped, back: backStepped ? stepped : square }

  // Each pocket, in a's own frame (the pair frame): the tenon band across the width, the tenon's
  // thickness across a's, and `depth` in from the face the tenon enters by (all the way through
  // for a through tenon, whose depth is a's whole extent). Then turned into the world's.
  const e = lay.bBodyHigh ? [lay.entryFace - lay.depth, lay.entryFace] : [lay.entryFace, lay.entryFace + lay.depth]
  const mortises = lay.tenonBands.map((band) => {
    const min: Vec3 = [0, 0, 0]
    const max: Vec3 = [0, 0, 0]
    for (const [axis, [from, to]] of [[w, band], [lay.tAxis, lay.tBand], [lay.eAxis, e]] as [Axis, Band][]) {
      min[axis] = from
      max[axis] = to
    }
    return reframeBox({ min, max }, a.transform.pos, Ra, [0, 0, 0], WORLD)
  })

  return {
    tenonBands,
    gapBand,
    haunchBand,
    tenonThk: lay.tenonThk,
    depth: lay.depth,
    through: lay.through,
    stub: lay.stub,
    loose: lay.loose,
    shoulders: { lo, hi },
    mortises,
    step: lay.step,
    shoulderLines,
  }
}

// The groove on a that b's tenon (or stub) meets: on the edge b enters through, slotted
// across a's thickness (which must be the tenon-thickness axis). The pair frame IS a's
// local frame, so the insertion axis and side map straight to a groove edge name.
export function grooveFacing(a: Board, b: Board, frame: PairBoxes = pairFrame(a, b)): EdgeGroove | null {
  const { aBox, bBox, bAxes } = frame
  const eAxis = dominantAxis(bAxes[0])
  const tAxis = dominantAxis(bAxes[2])
  const entryHigh = center(bBox)[eAxis] >= center(aBox)[eAxis]
  const tRange: Band = [Math.max(aBox.min[tAxis], bBox.min[tAxis]), Math.min(aBox.max[tAxis], bBox.max[tAxis])]
  return facingGroove(a, eAxis, tAxis, entryHigh, tRange)
}

// Best overlap with b's thickness band wins; a groove on the right edge but clear of that
// band still governs (nearest centre), so a haunch fires the MISMATCH warning rather than
// pretending no groove exists.
function facingGroove(a: Board, eAxis: Axis, tAxis: Axis, entryHigh: boolean, tRange: Band): EdgeGroove | null {
  if (tAxis !== 2) return null // groove slots span a's thickness (local z)
  const edge = eAxis === 0 ? (entryHigh ? 'right' : 'left') : eAxis === 1 ? (entryHigh ? 'top' : 'bottom') : null
  if (!edge) return null
  const mid = (tRange[0] + tRange[1]) / 2
  let best: EdgeGroove | null = null
  let bestScore = -Infinity
  for (const g of a.edge_grooves) {
    if (g.edge !== edge) continue
    const overlap = Math.min(tRange[1], g.offset + g.width / 2) - Math.max(tRange[0], g.offset - g.width / 2)
    const score = overlap > 0 ? overlap : -Math.abs(g.offset - mid)
    if (score > bestScore) {
      bestScore = score
      best = g
    }
  }
  return best
}

// The touching region of two boxes, tolerating a gap of up to CONTACT on any axis (the gap
// collapses to a zero-extent slab), or null when they are further apart.
function contactRegion(a: AABB, b: AABB): AABB | null {
  const min: Vec3 = [0, 0, 0]
  const max: Vec3 = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    const lo = Math.max(a.min[i], b.min[i])
    const hi = Math.min(a.max[i], b.max[i])
    if (lo - hi > CONTACT) return null
    min[i] = lo
    max[i] = Math.max(lo, hi)
  }
  return { min, max }
}

const dominantAxis = (v: Vec3): Axis => {
  const m = v.map(Math.abs)
  return (m[0] >= m[1] && m[0] >= m[2] ? 0 : m[1] >= m[2] ? 1 : 2) as Axis
}

const snap = (v: number, step: number): number => Math.round(v / step) * step

const fmt = (n: number): string => `${Math.round(n * 1000) / 1000}"`
