// §7 — `generateCutlist(model, opts) → CutlistResult`. WASM-free (base entry) so the same
// function backs the web panel (live, client-side) and the server REST route / MCP.
//
// Pipeline (§7): finished dims → panel auto-sizing (§3.4, panel.ts) → glue-up strip
// expansion (§3.1) → rough allowances → group identical rows (qty) → board feet (solid) or
// ft² (sheet) rounded up per row → waste factor + species cost in a per-species materials
// summary. Machining notes come from notes.ts, plus panel-fit/glue-up notes added here
// (they need species data from opts, which notes.ts deliberately doesn't take). Loose
// tenons are stock of their own: one row per size, after the boards. Glass is bought, not
// milled: its rows come last, at their finished size, and count no wood (door design §5.5).
// Beside the rows, the same boards by block, the hardware and the notes of each block (groups.ts).

import type { Model } from '../model.js'
import type { Warning } from '../common.js'
import { DEFAULT_MAX_STRIP_WIDTH, type Board } from '../board.js'
import { SETTINGS_DEFAULTS } from '../settings.js'
import { machiningNotes } from './notes.js'
import { roughThickness, quarterLabel, LENGTH_ALLOWANCE, WIDTH_ALLOWANCE } from './rough.js'
import { fitPanel } from './panel.js'
import { fmtFraction } from './format.js'
import { jointLayout, type MTLayoutSummary } from '../geometry/jointLayout.js'
import { cutlistGroups, cutlistHardware, type CutlistGroup, type CutlistHardwareRow } from './groups.js'

const GLUE_LINE_ALLOWANCE = 1 / 8 // in, per strip (§3.1)
const MIN_PANEL_BEARING = 1 / 4 // in; a floating panel should hold at least this in each groove
// A loose tenon is this much shorter than its two mortises together, so it can't bottom out
// before the shoulders close.
const LOOSE_TENON_SHORT = 1 / 16

export type CutlistKind = 'solid' | 'sheet'

export interface CutlistDims {
  l: number
  w: number
  t: number
}

export interface CutlistRow {
  qty: number
  finished: CutlistDims
  rough: CutlistDims // a pane of glass: its finished size
  thicknessLabel: string // "4/4", "8/4"; "" for sheets; "1/8 glass" for glass
  species: string // spc_ id (glass: its board's, which the cut list ignores)
  speciesName: string // "Glass" for glass
  kind: CutlistKind | 'glass' // glass: a bought pane, its own group, no wood or cost
  boardFeet: number // per ROW (qty incl.), rough dims, rounded up; 0 for sheets and glass
  areaFt2: number // per ROW; 0 for solids
  notes: string[]
  boardIds: string[] // boards merged into this row (selection hook for ch.11)
}

// Per-species purchasing summary (§7.5 waste + species cost).
export interface CutlistMaterial {
  species: string
  speciesName: string
  kind: CutlistKind
  netBoardFeet: number
  netAreaFt2: number
  wasteFactor: number
  grossBoardFeet: number // net × (1 + waste), rounded up; solids
  grossAreaFt2: number // net × (1 + waste); sheets
  sheets: number // gross ft² ÷ sheetAreaFt2, rounded up; sheets
  costPerUnit: number // $/bf (solid) or $/sheet (sheet) — species.cost_bf
  cost: number // material cost incl. waste; 0 if species unknown
}

export interface CutlistResult {
  rows: CutlistRow[]
  materials: CutlistMaterial[]
  totalCost: number // materials only: the hardware is its own total
  warnings: Warning[]
  groups: CutlistGroup[] // the rows by block (groups.ts)
  hardware: CutlistHardwareRow[]
  hardwareCost: number // the known costs of the hardware, summed
}

export interface CutlistSpecies {
  kind: CutlistKind
  cost_bf: number // $/bf for solid, $/sheet for sheet goods (§8)
  common_name: string
  shrink_tan_pct?: number // green→OD tangential, % (§8) — panel movement gap (§3.4); optional, no cost impact
  shrink_rad_pct?: number // green→OD radial, % — used for quartersawn panels (board.sawn === 'quarter')
}

export interface CutlistOpts {
  species: Record<string, CutlistSpecies>
  wasteFactorSolid: number // §20.5 waste_factor_solid (default 0.20)
  wasteFactorSheet: number // §20.5 waste_factor_sheet (default 0.10)
  fractionPrecision?: number // note formatting; default 16
  // Sheet goods are priced per sheet, but board dims don't record the parent sheet size.
  // Until species carry a structured sheet size, assume one sheet = this many ft²
  // (32 = a 4×8). Documented approximation; cost is an estimate for sheet rows.
  sheetAreaFt2?: number
  // Moisture-content points a floating panel swings through a year (settings
  // `seasonal_mc_swing`); default SETTINGS_DEFAULTS.seasonal_mc_swing (4).
  mcSwing?: number
}

const round2 = (n: number) => Math.round(n * 100) / 100
const round4 = (n: number) => Math.round(n * 10000) / 10000

// The loose tenon one joint takes, finished: as long as its two mortises together, less
// LOOSE_TENON_SHORT; as wide as the tenon band; as thick as the tenon.
export function looseTenonSize(lay: Pick<MTLayoutSummary, 'depth' | 'tenonBands' | 'tenonThk'>): CutlistDims {
  const band = lay.tenonBands[0]
  return { l: 2 * lay.depth - LOOSE_TENON_SHORT, w: band[1] - band[0], t: lay.tenonThk }
}

// The loose tenons of one cut-list row share this: the rail's wood and the tenon's finished size (to
// 1/10000″). A screen that writes a loose-tenon row by the joints it is for finds them by it.
export const looseTenonKey = (species: string, size: CutlistDims): string =>
  [species, round4(size.l), round4(size.w), round4(size.t)].join('~')

// A glass board into its row of identical panes (the same size and notes): its finished size is
// its own (the rules size the pane with its clearance), and so is its rough size.
function addPane(panes: Map<string, CutlistRow>, board: Board, notes: string[], fr: (n: number) => string): void {
  const finished: CutlistDims = { ...board.dims }
  const key = [round4(finished.l), round4(finished.w), round4(finished.t), notes.join('|')].join('~')
  let row = panes.get(key)
  if (!row) {
    row = {
      qty: 0,
      finished,
      rough: { ...finished },
      thicknessLabel: `${fr(finished.t)} glass`,
      species: board.species,
      speciesName: 'Glass',
      kind: 'glass',
      boardFeet: 0,
      areaFt2: 0,
      notes: [...notes],
      boardIds: [],
    }
    panes.set(key, row)
  }
  row.qty += board.qty
  row.boardIds.push(board.id)
}

// What turning boards into rows reads: the model and the options, every board's machining notes
// (worked out once, for the whole model), and where the warnings and the unknown species go. The
// cut list turns the whole model's boards into rows with the result's own; each group's rows
// (groups.ts) are made with a sink of their own, so they add no warning twice.
interface RowContext {
  model: Model
  opts: CutlistOpts
  precision: number
  mcSwing: number
  notesByBoard: Map<string, string[]>
  warnings: Warning[]
  unknownSpecies: Set<string>
}

// The rows of `boards`: wood and sheet rows grouped, then the loose tenons their rails make (a
// joint counts when its rail is among `boards`), and apart from them the rows of panes of glass.
function rowsOf(boards: Board[], cx: RowContext): { rows: CutlistRow[]; panes: CutlistRow[] } {
  const { model, opts, precision, mcSwing, notesByBoard, warnings, unknownSpecies } = cx
  const fr = (n: number) => fmtFraction(n, precision)
  // Panel numbers are rounded to 1/32″ (opening) and 1/16″ (movement) before they are
  // summed, so the notes must show 1/32″ even when the display precision is coarser, or a
  // shown sum would not match the cut list.
  const fr32 = (n: number) => fmtFraction(n, Math.max(precision, 32))

  // ── 1) group identical boards (finished dims, species, kind, machining-note set) ──
  const groups = new Map<string, CutlistRow>()
  const panes = new Map<string, CutlistRow>()
  for (const board of boards) {
    // A pane of glass is bought cut to size: no species, no allowance, no board feet.
    if (board.kind === 'glass') {
      addPane(panes, board, notesByBoard.get(board.id) ?? [], fr)
      continue
    }
    const spc = opts.species[board.species]
    if (!spc) unknownSpecies.add(board.species)
    const isSheet = board.kind === 'sheet'
    const isPanel = board.kind === 'panel'

    // §3.4 — a floating panel's own dims read as the opening; fit() is a no-op (passes
    // dims through) for every other board, including a non-floating panel.
    const fitted = isPanel ? fitPanel(board, spc, mcSwing) : null
    const notes = [...(notesByBoard.get(board.id) ?? [])]
    if (fitted && board.panel_fit) {
      const cutAt = board.panel_fit.cut_at ?? 'dry'
      notes.push(
        `float panel: opening ${fr32(board.dims.l)} × ${fr32(board.dims.w)}, ` +
          `+2×${fr32(fitted.grooveDepth)} groove, −${fr32(fitted.movementGap)} movement ` +
          `(⊥ ${fitted.crossGrainAxis === 'w' ? 'width' : 'length'}; ${fr32(fitted.movement)} a year, cut ${cutAt}), ` +
          `−1/8 end clearance (∥ ${fitted.crossGrainAxis === 'w' ? 'length' : 'width'})`,
      )
      if (fitted.crossGrainVertical) {
        notes.push(
          `pin each panel at mid-height through each stile so it stays centred; unpinned it can settle and ` +
            (fitted.bearingUnpinned >= 0
              ? `leave ${fr32(fitted.bearingUnpinned)} in the top groove`
              : `leave the top groove, short by ${fr32(-fitted.bearingUnpinned)}`),
        )
      }
      if (fitted.rabbet) {
        notes.push(
          `rabbet the front edges to a ${fr32(fitted.rabbet.tongue)} tongue, ${fr32(fitted.rabbet.width)} wide`,
        )
      }
      if (fitted.bearing < MIN_PANEL_BEARING - 1e-9) {
        warnings.push({
          code: 'PANEL_SHALLOW_IN_GROOVE',
          boards: [board.id],
          msg:
            (fitted.bearing >= 0
              ? `${board.name} holds only ${fr32(fitted.bearing)} in each groove at its driest `
              : `${board.name} would leave its grooves by ${fr32(-fitted.bearing)} at its driest `) +
            `(${fr32(fitted.movement)} of seasonal movement across ${fr32(board.dims[fitted.crossGrainAxis!])}), ` +
            `under the ${fr(MIN_PANEL_BEARING)} minimum — it can pull out of the groove. ` +
            `Use quartersawn stock (sawn: "quarter"), a deeper groove, or narrower panels.`,
        })
      }
    }

    // §3.1 — glue_up splits the (fitted) width into N strips, each milled to width/strips
    // plus a per-strip glue-line allowance; without glue_up a wide panel is flagged instead.
    const panelW = fitted?.w ?? board.dims.w
    const panelL = fitted?.l ?? board.dims.l
    let stripQty = 1
    let widthAllowance = WIDTH_ALLOWANCE
    let finishedW = panelW
    if (isPanel && board.glue_up) {
      stripQty = board.glue_up.strips
      finishedW = panelW / stripQty
      widthAllowance = GLUE_LINE_ALLOWANCE + WIDTH_ALLOWANCE
      notes.push(`glue-up: ${stripQty} strips × ${fr(finishedW)} wide, alternate grain orientation`)
    } else if (isPanel && panelW > DEFAULT_MAX_STRIP_WIDTH) {
      warnings.push({
        code: 'WIDE_PANEL_NO_GLUEUP',
        boards: [board.id],
        msg: `${board.name} is ${fr(panelW)} wide with no glue_up set — solid stock this wide is rarely available; add glue_up or confirm the species stocks it.`,
      })
    }

    const finished: CutlistDims = { l: panelL, w: finishedW, t: board.dims.t }
    const rough: CutlistDims = isSheet
      ? { ...finished }
      : {
          l: finished.l + LENGTH_ALLOWANCE,
          w: finished.w + widthAllowance,
          t: roughThickness(finished.t),
        }
    const key = [
      board.species,
      board.kind,
      round4(finished.l),
      round4(finished.w),
      round4(finished.t),
      notes.join('|'),
    ].join('~')

    let row = groups.get(key)
    if (!row) {
      row = {
        qty: 0,
        finished,
        rough,
        thicknessLabel: isSheet ? '' : quarterLabel(rough.t),
        species: board.species,
        speciesName: spc?.common_name ?? board.species,
        kind: isSheet ? 'sheet' : 'solid',
        boardFeet: 0,
        areaFt2: 0,
        notes,
        boardIds: [],
      }
      groups.set(key, row)
    }
    row.qty += board.qty * stripQty // §3.1: qty multiplies, glue-up strips multiply again
    row.boardIds.push(board.id)
  }

  // ── 1b) loose tenons: one row of stock per distinct size, in the rail's species ──
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  const mine = new Set(boards.map((b) => b.id))
  const looseGroups = new Map<string, CutlistRow>()
  for (const joint of model.joints) {
    if (joint.enabled === false || joint.type !== 'mortise_tenon' || joint.params.loose !== true) continue
    const a = byId.get(joint.a)
    const rail = byId.get(joint.b)
    if (!a || !rail || !mine.has(rail.id)) continue
    const lay = jointLayout(a, rail, joint.params)
    if (!lay || !lay.loose) continue
    const finished = looseTenonSize(lay)
    const key = looseTenonKey(rail.species, finished)
    let row = looseGroups.get(key)
    if (!row) {
      const rough: CutlistDims = {
        l: finished.l + LENGTH_ALLOWANCE,
        w: finished.w + WIDTH_ALLOWANCE,
        t: roughThickness(finished.t),
      }
      row = {
        qty: 0,
        finished,
        rough,
        thicknessLabel: quarterLabel(rough.t),
        species: rail.species,
        speciesName: opts.species[rail.species]?.common_name ?? rail.species,
        kind: 'solid',
        boardFeet: 0,
        areaFt2: 0,
        notes: [`loose tenon: glued into two ${fr(lay.depth)}-deep mortises, 1/16″ short so it can't bottom out`],
        boardIds: [],
      }
      looseGroups.set(key, row)
    }
    row.qty += rail.qty // one per joint, for each of the rail (§3.1: qty multiplies)
    if (!row.boardIds.includes(rail.id)) row.boardIds.push(rail.id)
  }
  const looseRows = [...looseGroups.values()]

  // ── 2) board feet (solid) / ft² (sheet), rounded up per row (§7.4) ──
  const rows = [...groups.values()]
  for (const row of [...rows, ...looseRows]) {
    if (row.kind === 'sheet') {
      row.areaFt2 = round2(((row.rough.l * row.rough.w) / 144) * row.qty)
    } else {
      row.boardFeet = Math.ceil(((row.rough.t * row.rough.w * row.rough.l) / 144) * row.qty)
    }
  }
  rows.sort(
    (x, y) =>
      x.speciesName.localeCompare(y.speciesName) ||
      y.boardFeet - x.boardFeet ||
      y.areaFt2 - x.areaFt2,
  )
  rows.push(...looseRows) // after the boards
  return { rows, panes: [...panes.values()] }
}

export function generateCutlist(model: Model, opts: CutlistOpts): CutlistResult {
  const precision = opts.fractionPrecision ?? 16
  const sheetAreaFt2 = opts.sheetAreaFt2 ?? 32
  const mcSwing = opts.mcSwing ?? SETTINGS_DEFAULTS.seasonal_mc_swing
  const notesByBoard = machiningNotes(model, precision)
  const warnings: Warning[] = []
  const unknownSpecies = new Set<string>()
  const cx: RowContext = { model, opts, precision, mcSwing, notesByBoard, warnings, unknownSpecies }
  const { rows, panes } = rowsOf(model.boards, cx)

  // ── 3) per-species materials summary: waste factor + cost (§7.5) ──
  const matMap = new Map<string, CutlistMaterial>()
  for (const row of rows) {
    if (row.kind === 'glass') continue // glass isn't wood: its rows join after the materials
    let m = matMap.get(row.species)
    if (!m) {
      m = {
        species: row.species,
        speciesName: row.speciesName,
        kind: row.kind,
        netBoardFeet: 0,
        netAreaFt2: 0,
        wasteFactor: 0,
        grossBoardFeet: 0,
        grossAreaFt2: 0,
        sheets: 0,
        costPerUnit: 0,
        cost: 0,
      }
      matMap.set(row.species, m)
    }
    m.netBoardFeet += row.boardFeet
    m.netAreaFt2 += row.areaFt2
  }
  for (const m of matMap.values()) {
    const spc = opts.species[m.species]
    m.costPerUnit = spc?.cost_bf ?? 0
    if (m.kind === 'sheet') {
      m.wasteFactor = opts.wasteFactorSheet
      m.grossAreaFt2 = round2(m.netAreaFt2 * (1 + m.wasteFactor))
      m.sheets = Math.ceil(m.grossAreaFt2 / sheetAreaFt2)
      m.cost = round2(m.sheets * m.costPerUnit)
    } else {
      m.wasteFactor = opts.wasteFactorSolid
      m.grossBoardFeet = Math.ceil(m.netBoardFeet * (1 + m.wasteFactor))
      m.cost = round2(m.grossBoardFeet * m.costPerUnit)
    }
  }
  const materials = [...matMap.values()].sort((x, y) => x.speciesName.localeCompare(y.speciesName))
  const totalCost = round2(materials.reduce((s, m) => s + m.cost, 0))

  rows.push(...panes) // the Glass group, last; not wood, so not in the materials

  for (const id of unknownSpecies) {
    warnings.push({
      code: 'UNKNOWN_SPECIES',
      boards: model.boards.filter((b) => b.species === id).map((b) => b.id),
      msg: `Species ${id} not found — its rows have no cost.`,
    })
  }

  const hardware = cutlistHardware(model)
  const groups = cutlistGroups(model, (boards) => rowsOf(boards, { ...cx, warnings: [], unknownSpecies: new Set() }))
  return { rows, materials, totalCost, warnings, groups, hardware: hardware.rows, hardwareCost: hardware.cost }
}
