// §5.6 mortise_tenon (flagship) — chunk 10 carved the core (mortise pocket, shouldered/
// cheeked tenon, through/blind derivation, width_shoulders, snap_to_tool, the THIN_* /
// NEAR_THROUGH warnings). Chunk 12 (docs/chunk12-design.md) adds the rest of the param
// set: haunch (square/sloped — depth derived live from the governing edge_groove, §3.4),
// wedged (mortise exit flare + tenon kerfs), twin (two tenons across b's width), and
// drawbore (no carve — machining notes + ghost pins via eval/markers.ts; the pin fills
// its hole, so subtracting it would only churn the mesh).
//
// Designer part A moved the width layout (shoulders, haunch band, double-tenon thirds) and
// the stub/loose variants into geometry/jointLayout.ts, so the carve, the precondition, the
// cut-list notes and the screen share one layout. layout() adds the carve-only parts
// (wedges, drawbore pins, the thin-stock warnings), so drawborePins() (the markers seam) and
// the carve still share one source of truth. Boxes and frustums are the TRUE cut geometry;
// overcut opens flush faces centrally at carve time (gotcha #4).
import type { JointFn, Cutter, BoardSolid } from '../types.js'
import { WarningCode } from '../../common.js'
import { pairJointLayout, type PairMTLayout, type Band } from '../../geometry/jointLayout.js'
import { frustumRectAxes } from '../types.js'
import {
  toLocal,
  toLocalFrustum,
  fromR,
  spanBox,
  extent,
  center,
  type Axis,
  type Vec3,
} from './util.js'

const THIN = 1 / 4 // in — thin tenon / thin mortise wall threshold (§5.6)
const NEAR_THROUGH_GAP = 1 / 8 // in — blind within this of breaking through (§5.6)
const FLARE = 1 / 8 // in — wedged: mortise widened per side at the exit face (§5.6)
const KERF = 1 / 16 // in — wedge kerf saw width
const KERF_STOP = 1 / 2 // in — kerf stops this short of the shoulder (§5.6)

interface MTLayout extends PairMTLayout {
  wedged: boolean // effective: param && through
  wedgeKerfs: number
  pins: { w: number; e: number }[] // drawbore pin centres along (wAxis, eAxis)
  pinDia: number
}

function layout(a: BoardSolid, b: BoardSolid, params: Record<string, unknown>): MTLayout | null {
  const base = pairJointLayout(a.board, b.board, { aBox: a.aabb, bBox: b.aabb, bAxes: b.obb.axes }, params)
  if (!base) return null
  const { tAxis, tenonThk, through, depth, aThrough, bBodyHigh, entryFace, tenonBands, loose } = base
  const warnings = [...base.warnings]

  // Wedged: through joints only — a blind wedge has nothing to spread against. A loose
  // tenon ignores it.
  const wedgedParam = params.wedged === true && !loose
  const wedged = wedgedParam && through
  if (wedgedParam && !through) {
    warnings.push({
      code: WarningCode.WEDGE_NEEDS_THROUGH,
      msg: `Wedged tenons need a through mortise to flare against — this one is blind. Deepen the engagement or drop wedged; skipping the flare and kerfs.`,
    })
  }
  const wedgeKerfs = typeof params.wedge_kerfs === 'number' ? params.wedge_kerfs : 2

  // Drawbore: pin per tenon, set back 1.5 × dia from the entry face. A loose tenon ignores it.
  const pins: MTLayout['pins'] = []
  const pinDia = typeof params.pin_dia === 'number' ? params.pin_dia : 3 / 8
  if (params.drawbore === true && !loose) {
    const setback = 1.5 * pinDia
    if (setback + pinDia / 2 > depth) {
      warnings.push({
        code: WarningCode.DRAWBORE_NO_ROOM,
        msg: `Drawbore pin sits ${fmt(setback)} in from the shoulder, past the ${fmt(depth)} mortise — the pin would miss the tenon. Deepen the mortise, shrink pin_dia, or drop drawbore.`,
      })
    } else {
      const e = entryFace + (bBodyHigh ? -setback : setback)
      for (const band of tenonBands) pins.push({ w: (band[0] + band[1]) / 2, e })
    }
  }

  // ── Chunk-10 warnings (unchanged) ────────────────────────────────────────────
  if (tenonThk < THIN) {
    warnings.push({
      code: WarningCode.THIN_TENON,
      msg: `Tenon is ${fmt(tenonThk)} thick — under ${fmt(THIN)} it is fragile. Increase thickness or stock.`,
    })
  }
  const wall = (extent(a.aabb)[tAxis] - tenonThk) / 2
  if (wall < THIN) {
    warnings.push({
      code: WarningCode.THIN_MORTISE_WALL,
      msg: `Mortise walls are ${fmt(wall)} — under ${fmt(THIN)} they may blow out. Thin the tenon or thicken ${a.board.name}.`,
    })
  }
  if (!through && aThrough - depth < NEAR_THROUGH_GAP) {
    warnings.push({
      code: WarningCode.NEAR_THROUGH,
      msg: `Blind mortise leaves only ${fmt(aThrough - depth)} of wall — within ${fmt(NEAR_THROUGH_GAP)} of breaking through. Reduce depth or make it a through joint.`,
    })
  }

  return { ...base, warnings, wedged, wedgeKerfs, pins, pinDia }
}

export const mortiseTenon: JointFn = (a, b, params) => {
  const lay = layout(a, b, params)
  if (!lay) return { a: [], b: [], warnings: [] }
  const {
    R, eAxis, tAxis, wAxis, tBand, through, depth, bBodyHigh, entryFace, bE,
    tenonBands, gapBand, haunch, haunchBand, haunchInnerHigh, haunchDepth, shoulders, wedged,
    wedgeKerfs, loose, step, stepLow, warnings,
  } = lay

  const aCut: Cutter[] = []
  const bCut: Cutter[] = []
  // Zero-extent cutters (degenerate bands from extreme params) are skipped, not carved.
  const pushBox = (out: Cutter[], s: ReturnType<typeof fromR>, tgt: BoardSolid, feature: Parameters<typeof toLocal>[2]) => {
    const box = spanBox(s)
    for (let i = 0; i < 3; i++) if (box.max[i] - box.min[i] <= 1e-9) return
    out.push(toLocal(tgt, box, feature))
  }
  // Frustum rects: coords are the two non-sweep axes in ASCENDING order — place the
  // (wRange, tRange) or (tRange, eRange) pair accordingly.
  const rectFor = (sweep: Axis, ranges: Partial<Record<Axis, Band>>) => {
    const [u, v] = frustumRectAxes(sweep)
    const ru = ranges[u as Axis]!
    const rv = ranges[v as Axis]!
    return { min: [ru[0], rv[0]] as [number, number], max: [ru[1], rv[1]] as [number, number] }
  }

  // ── a: mortise pocket(s) — flared frustums when wedged, boxes otherwise ─────
  const eSpan: Band = through
    ? [a.aabb.min[eAxis], a.aabb.max[eAxis]]
    : bBodyHigh
      ? [a.aabb.max[eAxis] - depth, a.aabb.max[eAxis]]
      : [a.aabb.min[eAxis], a.aabb.min[eAxis] + depth]

  // Loose tenon: b stops at a, so nothing comes off b's cheeks or shoulders. Two mortises,
  // each the band × the tenon thickness: `depth` into a from the contact face, and `depth`
  // into b's end. The tenon itself is a cut-list row of its own (cutlist.ts).
  if (loose) {
    const bEnd = bBodyHigh ? b.aabb.min[eAxis] : b.aabb.max[eAxis]
    const bSpan: Band = bBodyHigh ? [bEnd, bEnd + depth] : [bEnd - depth, bEnd]
    for (const band of tenonBands) {
      const m = fromR(R)
      m[wAxis] = band
      m[tAxis] = tBand
      m[eAxis] = eSpan
      pushBox(aCut, m, a, 'mortise')
      const n = fromR(R)
      n[wAxis] = band
      n[tAxis] = tBand
      n[eAxis] = bSpan
      pushBox(bCut, n, b, 'mortise')
    }
    return { a: aCut, b: bCut, warnings }
  }
  for (const band of tenonBands) {
    if (band[1] - band[0] <= 1e-9) continue
    if (wedged) {
      // §5.6: exit face widened by 1/8 per side; linear taper from the nominal entry.
      const flared: Band = [
        Math.max(a.aabb.min[wAxis], band[0] - FLARE),
        Math.min(a.aabb.max[wAxis], band[1] + FLARE),
      ]
      const entryRect = rectFor(eAxis, { [wAxis]: band, [tAxis]: tBand } as Partial<Record<Axis, Band>>)
      const exitRect = rectFor(eAxis, { [wAxis]: flared, [tAxis]: tBand } as Partial<Record<Axis, Band>>)
      aCut.push(
        toLocalFrustum(
          a,
          {
            axis: eAxis,
            span: eSpan,
            rectLo: bBodyHigh ? exitRect : entryRect, // exit is opposite the entry face
            rectHi: bBodyHigh ? entryRect : exitRect,
          },
          'mortise',
        ),
      )
    } else {
      const m = fromR(R)
      m[wAxis] = band
      m[tAxis] = tBand
      m[eAxis] = eSpan
      pushBox(aCut, m, a, 'mortise')
    }
  }

  // a: haunch socket — always emitted; coplanar with a matching groove it unions to a
  // no-op, otherwise it carves the socket a shop would chop (docs/chunk12-design.md §2).
  if (haunch !== 'none' && haunchBand && haunchDepth > 1e-9) {
    const socketE: Band = bBodyHigh
      ? [entryFace - haunchDepth, entryFace]
      : [entryFace, entryFace + haunchDepth]
    if (haunch === 'square') {
      const s = fromR(R)
      s[wAxis] = haunchBand
      s[tAxis] = tBand
      s[eAxis] = socketE
      pushBox(aCut, s, a, 'haunch')
    } else {
      const fullRect = rectFor(wAxis, { [tAxis]: tBand, [eAxis]: socketE } as Partial<Record<Axis, Band>>)
      const zeroRect = rectFor(wAxis, {
        [tAxis]: tBand,
        [eAxis]: [entryFace, entryFace] as Band,
      } as Partial<Record<Axis, Band>>)
      aCut.push(
        toLocalFrustum(
          a,
          {
            axis: wAxis,
            span: haunchBand,
            rectLo: haunchInnerHigh ? zeroRect : fullRect, // depth at the inner (tenon) edge, 0 at the board edge
            rectHi: haunchInnerHigh ? fullRect : zeroRect,
          },
          'haunch',
        ),
      )
    }
  }

  // a: the double tenons' middle stub (with a haunch) gets a socket like the haunch's —
  // inside a matching groove it is a no-op.
  const gapStub = haunch !== 'none' && haunchBand !== null && gapBand !== null
  if (gapStub && gapBand && haunchDepth > 1e-9) {
    const s = fromR(R)
    s[wAxis] = gapBand
    s[tAxis] = tBand
    s[eAxis] = bBodyHigh ? [entryFace - haunchDepth, entryFace] : [entryFace, entryFace + haunchDepth]
    pushBox(aCut, s, a, 'haunch')
  }

  // ── b: cheeks (thickness) — unchanged; the haunch stub is tenon-thickness too ──
  // Long-and-short shoulders: the cheek on the stepped face stops `step` short of the shoulder
  // line, so b keeps a lip that long on that face, its whole width, to fill a's rabbet. Every
  // other cut on b that runs through its thickness then leaves that face's side of the tenon to
  // the cheek (`rest`), or it would take the lip off again.
  const stepped: Band = bBodyHigh ? [bE[0], bE[1] - step] : [bE[0] + step, bE[1]]
  const cheekLo = fromR(R)
  cheekLo[tAxis] = [R.min[tAxis], tBand[0]]
  cheekLo[eAxis] = step > 0 && stepLow ? stepped : bE
  pushBox(bCut, cheekLo, b, 'tenon_cheek')
  const cheekHi = fromR(R)
  cheekHi[tAxis] = [tBand[1], R.max[tAxis]]
  cheekHi[eAxis] = step > 0 && !stepLow ? stepped : bE
  pushBox(bCut, cheekHi, b, 'tenon_cheek')
  const rest: Band | null = step > 0 ? (stepLow ? [tBand[0], R.max[tAxis]] : [R.min[tAxis], tBand[1]]) : null
  const throughB = (s: ReturnType<typeof fromR>): ReturnType<typeof fromR> => {
    if (rest) s[tAxis] = rest
    return s
  }

  // b: width shoulders — the haunch side's shoulder is replaced by the haunch band.
  if (shoulders.lo > 0 && shoulders.haunchSide !== 'lo') {
    const s = throughB(fromR(R))
    s[wAxis] = [R.min[wAxis], R.min[wAxis] + shoulders.lo]
    s[eAxis] = bE
    pushBox(bCut, s, b, 'shoulder')
  }
  if (shoulders.hi > 0 && shoulders.haunchSide !== 'hi') {
    const s = throughB(fromR(R))
    s[wAxis] = [R.max[wAxis] - shoulders.hi, R.max[wAxis]]
    s[eAxis] = bE
    pushBox(bCut, s, b, 'shoulder')
  }

  // b: haunch — remove the band beyond the stub (square) or the sloped complement.
  if (haunch !== 'none' && haunchBand) {
    const stubE: Band = bBodyHigh ? [bE[0], bE[1] - haunchDepth] : [bE[0] + haunchDepth, bE[1]]
    if (haunch === 'square') {
      const s = throughB(fromR(R))
      s[wAxis] = haunchBand
      s[eAxis] = stubE
      pushBox(bCut, s, b, 'haunch')
    } else if (bE[1] - bE[0] > 1e-9) {
      // Sloped: removal starts at the stub tip on the inner edge and at the shoulder
      // line on the board edge (stub depth tapers to zero — hidden from the end grain).
      const tFull: Band = rest ?? [R.min[tAxis], R.max[tAxis]]
      const innerRect = rectFor(wAxis, { [tAxis]: tFull, [eAxis]: stubE } as Partial<Record<Axis, Band>>)
      const outerRect = rectFor(wAxis, { [tAxis]: tFull, [eAxis]: bE } as Partial<Record<Axis, Band>>)
      bCut.push(
        toLocalFrustum(
          b,
          {
            axis: wAxis,
            span: haunchBand,
            rectLo: haunchInnerHigh ? outerRect : innerRect,
            rectHi: haunchInnerHigh ? innerRect : outerRect,
          },
          'haunch',
        ),
      )
    }
  }

  // b: twin — remove the middle third between the two tenons; with a haunch it stays as a
  // stub as long as the haunch (the groove depth) and tenon-thick (the cheeks are off).
  if (gapBand && gapBand[1] - gapBand[0] > 1e-9) {
    const s = throughB(fromR(R))
    s[wAxis] = gapBand
    s[eAxis] = gapStub ? (bBodyHigh ? [bE[0], bE[1] - haunchDepth] : [bE[0] + haunchDepth, bE[1]]) : bE
    pushBox(bCut, s, b, gapStub ? 'haunch' : 'shoulder')
  }

  // b: wedge kerfs — evenly spaced across each tenon, stopping short of the shoulder.
  if (wedged) {
    const kerfE: Band = bBodyHigh ? [bE[0], bE[1] - KERF_STOP] : [bE[0] + KERF_STOP, bE[1]]
    if (kerfE[1] - kerfE[0] > 1e-9) {
      for (const band of tenonBands) {
        for (let i = 0; i < wedgeKerfs; i++) {
          const wc = band[0] + ((i + 1) / (wedgeKerfs + 1)) * (band[1] - band[0])
          const s = fromR(R)
          s[wAxis] = [wc - KERF / 2, wc + KERF / 2]
          s[tAxis] = tBand
          s[eAxis] = kerfE
          pushBox(bCut, s, b, 'kerf')
        }
      }
    }
  }

  return { a: aCut, b: bCut, warnings }
}

// Drawbore ghost-pin placements for eval/markers.ts, in the PAIR frame (a's local frame):
// one pin per tenon, axis along the tenon-thickness axis, running through a plus a hair
// of proud so it reads as a pin. Same layout() as the carve — one source of truth.
export function drawborePins(
  a: BoardSolid,
  b: BoardSolid,
  params: Record<string, unknown>,
): { center: Vec3; axis: Axis; dia: number; len: number }[] {
  const lay = layout(a, b, params)
  if (!lay) return []
  return lay.pins.map((p) => {
    const c: Vec3 = [0, 0, 0]
    c[lay.wAxis] = p.w
    c[lay.eAxis] = p.e
    c[lay.tAxis] = center(a.aabb)[lay.tAxis]
    return { center: c, axis: lay.tAxis, dia: lay.pinDia, len: extent(a.aabb)[lay.tAxis] + 1 / 4 }
  })
}

const fmt = (n: number): string => `${Math.round(n * 1000) / 1000}"`
