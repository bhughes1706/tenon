// §3.4 / §7 (chunk 15) — panel auto-sizing for a floating panel captured in a surrounding
// frame's edge grooves. See board.ts `PanelFitSchema` for why there's no cross-board
// geometry search here: nothing in the model links a `panel` board to the frame members
// around it, so a board with `panel_fit` set reads its OWN `dims.l`/`dims.w` as the OPENING
// (the reveal it must fill once installed) rather than its milled blank size — a convention
// on the panel board itself, not a derived value.
//
// Movement. The panel swells and shrinks with the seasons, not from green to oven-dry:
//   coefficient = shrink% ÷ 100 ÷ 30      (shrinkage per point of moisture; fibre saturation ≈ 30%)
//   raw         = opening × coefficient × seasonal swing   (settings `seasonal_mc_swing`, default 4 points)
// `shrink%` is the species' radial figure for quartersawn stock (`board.sawn: 'quarter'`, falling
// back to the tangential figure when the species has no radial one) and its tangential figure
// otherwise. The movement is rounded UP to 1/16″ (a ruler can show it),
// and the opening to the nearest 1/32″ first, so every term of the sum is a number a woodworker
// can read off a rule and the sum a screen shows is exactly the number in the cut list.
//
// Blank. Across the grain = opening + 2 × groove depth − movement gap; along the grain =
// opening + 2 × groove depth − 1/8″ (1/16″ of clearance at each end so the shoulders close).
// The movement gap is the part of the movement the blank leaves out, which depends on how
// dry the stock is when it is cut (`panel_fit.cut_at`): all of it when dry, half in between,
// none when humid. Wood movement along the grain is negligible, so that axis gets no gap.
//
// Bearing. The panel sits in a groove on each side of its cross-grain axis. At its driest,
// centred, each groove holds `groove depth − movement ÷ 2`; the bearing is that. An unpinned
// panel that moves up and down settles onto the bottom groove, which leaves only
// `groove depth − movement` at the top (negative: it would leave the top groove).
//
// Species unknown or missing every shrinkage figure → movement 0 (still sized to fill the groove;
// UNKNOWN_SPECIES already flags the missing data elsewhere in the cut list).
//
// A board without `panel_fit` (including non-floating panels, e.g. a glued-up tabletop with
// no frame) passes its dims through unchanged, same as any other board kind.

import type { Board } from '../board.js'
import type { CutlistSpecies } from './cutlist.js'
import { SETTINGS_DEFAULTS } from '../settings.js'
import { eulerXYZToMat3 } from '../geometry/aabb.js'

export interface FittedPanel {
  l: number
  w: number
  // Full seasonal movement across the grain, rounded UP to 1/16″, from the opening rounded
  // to the nearest 1/32″. 0 when not applicable.
  movement: number
  // What the blank leaves out: movement × (1, ½, 0) for cut_at dry, mid, humid.
  movementGap: number
  // groove depth − movement ÷ 2: each groove's hold on the centred (pinned) panel at its driest.
  bearing: number // 0 when not applicable
  // groove depth − movement: the hold at the top groove when an unpinned panel settles onto
  // the bottom one. Negative when the panel would leave the top groove.
  bearingUnpinned: number // 0 when not applicable
  crossGrainAxis: 'l' | 'w' | null // the axis the movement gap was applied to
  // The cross-grain axis maps to world Y, so the panel moves up and down in its frame.
  crossGrainVertical: boolean
  grooveDepth: number // 0 when not applicable
  // The panel is thicker than the groove is wide: its front edges are rabbeted to a tongue
  // as thick as the groove, groove depth + 1/8″ wide.
  rabbet: { tongue: number; width: number } | null
}

const CUT_AT_FRACTION = { dry: 1, mid: 0.5, humid: 0 } as const
const END_CLEARANCE = 1 / 8 // 1/16″ at each end along the grain
const TOL = 1e-9 // float noise: an exact 1/16 multiple must not round up to the next step

const round32 = (n: number) => Math.round(n * 32) / 32
const ceil16 = (n: number) => Math.ceil(n * 16 - TOL) / 16

export function fitPanel(
  board: Board,
  species: CutlistSpecies | undefined,
  mcSwing: number = SETTINGS_DEFAULTS.seasonal_mc_swing,
): FittedPanel {
  if (board.kind !== 'panel' || !board.panel_fit) {
    return {
      l: board.dims.l,
      w: board.dims.w,
      movement: 0,
      movementGap: 0,
      bearing: 0,
      bearingUnpinned: 0,
      crossGrainAxis: null,
      crossGrainVertical: false,
      grooveDepth: 0,
      rabbet: null,
    }
  }
  const { groove_depth, groove_width } = board.panel_fit
  const crossGrainAxis: 'l' | 'w' = board.grain === 'x' ? 'w' : 'l' // movement runs ⊥ to grain
  const alongGrainAxis: 'l' | 'w' = crossGrainAxis === 'w' ? 'l' : 'w'

  const opening = { l: round32(board.dims.l), w: round32(board.dims.w) }
  // Quartersawn stock moves by the radial figure; a species with no radial data falls back to
  // the tangential one (larger, so the safe side) rather than being treated as not moving.
  const shrinkPct =
    board.sawn === 'quarter'
      ? (species?.shrink_rad_pct ?? species?.shrink_tan_pct)
      : species?.shrink_tan_pct
  const movement =
    typeof shrinkPct === 'number' ? ceil16(opening[crossGrainAxis] * (shrinkPct / 100 / 30) * mcSwing) : 0
  const movementGap = movement * CUT_AT_FRACTION[board.panel_fit.cut_at ?? 'dry']

  const fitted = { l: opening.l + 2 * groove_depth, w: opening.w + 2 * groove_depth }
  fitted[crossGrainAxis] -= movementGap
  fitted[alongGrainAxis] -= END_CLEARANCE

  // Local axis → world: column of the rotation matrix. Vertical when world Y dominates.
  const [rx, ry, rz] = board.transform.rot
  const m = eulerXYZToMat3(rx, ry, rz)
  const col = crossGrainAxis === 'l' ? 0 : 1
  const [wx, wy, wz] = [Math.abs(m[0][col]), Math.abs(m[1][col]), Math.abs(m[2][col])]
  const crossGrainVertical = wy > wx + TOL && wy > wz + TOL

  const rabbet =
    typeof groove_width === 'number' && board.dims.t > groove_width + TOL
      ? { tongue: groove_width, width: groove_depth + 1 / 8 }
      : null

  return {
    ...fitted,
    movement,
    movementGap,
    bearing: groove_depth - movement / 2,
    bearingUnpinned: groove_depth - movement,
    crossGrainAxis,
    crossGrainVertical,
    grooveDepth: groove_depth,
    rabbet,
  }
}
