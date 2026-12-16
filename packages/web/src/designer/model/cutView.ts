// The cut list as the screen shows it (digest §5): the engine's rows, in the screen's order, with
// the screen's names and notes. Sizes, counts and every number in a note come from the engine:
// the row's finished size, jointLayout for the joints, fitPanel for the panels. This module only
// chooses the order and the words. Pure: no React.
//
// A door's rows are the engine's rows regrouped by the part they hold (the stiles, each rail, the
// panels, the loose tenons) and written with the digest's notes. Any other model gets the engine's
// rows as they come, named after their first board, with the engine's notes as they stand.

import { fitPanel } from '@tenon/core'
import type { Board, CutlistResult, CutlistRow, CutlistSpecies, FittedPanel, Model } from '@tenon/core'
import type { Door, DoorPart, DoorRail, RailWhich } from './door.js'
import { inT } from './inches.js'
import { bandWidth, grooveOf, haunchDepth, isLooseRow, mortiseSpec, railEnd } from './joinery.js'
import type { RailEnd } from './joinery.js'

export interface CutRowView {
  key: string // stiles, railTop, railBottom, mids, loose-top|bottom|mid, panels, slab; row:{board} for the rest
  name: string
  partId: string // the part a click on the name picks
  qty: number
  l: number
  w: number
  t: number
  notes: string[]
  warn: string | null
  boardIds: string[] // the boards the row holds, for lighting them
}

export interface CutView {
  sub: string // the line under the heading: the wood and the stock
  rows: CutRowView[]
  bfLine: string // "About 42 board feet of white oak, before waste." (at most one decimal: "About 27.8 …")
  swingLine: string
}

const SHALLOW = 'PANEL_SHALLOW_IN_GROOVE' // the engine's warning for a panel that holds too little in its groove

export const CUT_SAYS = {
  dry: 'cut dry, as in a heated shop in winter',
  mid: 'cut in between dry and humid',
  humid: 'cut humid, as in a summer shop',
} as const

const ORDER = ['stiles', 'railTop', 'railBottom', 'mids', 'loose-top', 'loose-bottom', 'loose-mid', 'panels', 'slab']
const RAIL_KEY: Record<RailWhich, string> = { top: 'railTop', bottom: 'railBottom', mid: 'mids' }
const EDGES: Record<RailWhich, string> = { top: 'the bottom edge', bottom: 'the top edge', mid: 'both edges' }

export const lower = (s: string): string => s.toLowerCase()
export const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
const stripsOf = (b: Board | undefined): number => b?.glue_up?.strips ?? 1
const shapeNote = (b: Board | undefined): string[] => (b?.shape_note?.trim() ? [`Shaped later: ${b.shape_note.trim()}`] : [])

interface Ctx {
  model: Model
  cut: CutlistResult
  species: Record<string, CutlistSpecies>
  swing: number
  byId: Map<string, Board>
}

export function cutView(
  model: Model,
  door: Door | null,
  cut: CutlistResult,
  species: Record<string, CutlistSpecies>,
  swing: number,
): CutView {
  const ctx: Ctx = { model, cut, species, swing, byId: new Map(model.boards.map((b) => [b.id, b])) }
  const rows = door ? doorRows(ctx, door) : cut.rows.map((r) => plainRow(ctx, r))
  return {
    sub: subLine(ctx, door, rows),
    rows,
    bfLine: boardFeetLine(ctx),
    swingLine: `Panels allow for a ${swing}% seasonal swing in the wood's moisture. Change it in Settings.`,
  }
}

// ── The wood, and the lines about it ────────────────────────────────────────

// A species' name from the table, else the cut list's own (the id, when it is unknown).
function woodName(ctx: Ctx, id: string): string {
  return ctx.species[id]?.common_name ?? ctx.cut.rows.find((r) => r.species === id)?.speciesName ?? id
}

function subLine(ctx: Ctx, door: Door | null, rows: CutRowView[]): string {
  if (door) {
    const wood = sentence(woodName(ctx, door.species))
    if (door.kind === 'slab') return `${wood}, ${inT(door.size[2])} thick.`
    const panels = rows.find((r) => r.key === 'panels')
    return `${wood}. Frame from ${inT(door.size[2])} stock${panels ? `, panels ${inT(panels.t)} thick` : ''}.`
  }
  const names = [...new Set(ctx.cut.rows.map((r) => lower(woodName(ctx, r.species))))]
  if (names.length === 0) return ''
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${sentence(list)}.`
}

// The board feet the engine counts, before waste; named after the wood when there is only one.
function boardFeetLine(ctx: Ctx): string {
  const solid = ctx.cut.materials.filter((m) => m.kind === 'solid')
  if (solid.length === 0) return ''
  // One decimal at most, and none when it would be ".0": 42 reads "42", 27.84 reads "27.8".
  const feet = String(Number(solid.reduce((sum, m) => sum + m.netBoardFeet, 0).toFixed(1)))
  const of = solid.length === 1 ? ` of ${lower(solid[0].speciesName)}` : ''
  return `About ${feet} board feet${of}, before waste.`
}

// ── Panels that hold too little in their grooves ────────────────────────────

// What the screen says of a panel that holds too little in its groove, from the bearing fitPanel
// gives: the cut list's warning and the panel card's line. The engine's own text names op fields
// (sawn: "quarter"), so the screen says it its own way. A bearing below 0 is a panel that comes
// out of its grooves: said as the engine says it ("would leave its grooves by"), never as a
// negative depth.
export const shallowText = (bearing: number): string =>
  `At its driest it ${bearing >= 0 ? `sits ${inT(bearing)} into each groove` : `would leave its grooves by ${inT(-bearing)}`}; ` +
  'it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels.'

// The digest's sentence for a row with boards the engine warns about. Null when the engine has no
// such warning for these boards.
function shallowWarning(ctx: Ctx, boardIds: string[]): string | null {
  for (const w of ctx.cut.warnings) {
    if (w.code !== SHALLOW) continue
    const board = ctx.byId.get(w.boards?.find((id) => boardIds.includes(id)) ?? '')
    if (!board) continue
    const { bearing } = fitPanel(board, ctx.species[board.species], ctx.swing)
    return shallowText(bearing)
  }
  return null
}

// ── Any model: the engine's rows, as they come ──────────────────────────────

function plainRow(ctx: Ctx, row: CutlistRow): CutRowView {
  const first = row.boardIds[0]
  const name = ctx.byId.get(first)?.name ?? first
  const loose = isLooseRow(row)
  return {
    key: `${loose ? 'loose' : 'row'}:${first}`,
    name: loose ? `Loose tenons for the ${lower(name)}` : name,
    partId: first,
    qty: row.qty,
    l: row.finished.l,
    w: row.finished.w,
    t: row.finished.t,
    notes: [...row.notes],
    warn: shallowWarning(ctx, row.boardIds),
    boardIds: [...row.boardIds],
  }
}

// ── A door: the engine's rows, regrouped and written out ────────────────────

// One row of the screen before its notes are written: the engine's rows it gathers, and the part it is.
interface DraftBase {
  key: string
  name: string
  partId: string
  qty: number
  first: CutlistRow // the engine row whose size the row shows
  boardIds: string[]
}
type Draft = DraftBase & ({ kind: 'stiles' | 'panels' | 'slab' } | { kind: 'rail' | 'loose'; rail: DoorRail })

type RailPart = DoorPart & { which: RailWhich }
const asRail = (p: DoorPart | undefined): RailPart | null =>
  p?.role === 'rail' && p.which !== null && p.which !== 'left' && p.which !== 'right' ? (p as RailPart) : null

function doorRows(ctx: Ctx, door: Door): CutRowView[] {
  const drafts = new Map<string, Draft>()
  const plain: CutRowView[] = []
  const add = (draft: Draft): void => {
    const have = drafts.get(draft.key)
    if (!have) {
      drafts.set(draft.key, draft)
      return
    }
    have.qty += draft.qty
    have.boardIds.push(...draft.boardIds.filter((id) => !have.boardIds.includes(id)))
  }
  const railFor = (which: RailWhich): DoorRail | undefined => door.rails.find((r) => r.which === which)

  for (const row of ctx.cut.rows) {
    const part = door.partById[row.boardIds[0]]
    const railPart = asRail(part)
    const rail = railPart && railFor(railPart.which)
    const draft = { first: row, boardIds: [...row.boardIds], qty: row.qty }

    if (isLooseRow(row)) {
      const parts = splitLoose(door, row)
      for (const p of parts) {
        const r = railFor(p.which)
        if (!r) continue
        const name = p.which === 'mid' ? 'middle rail' : lower(railName(door, r))
        add({ ...draft, key: `loose-${p.which}`, kind: 'loose', name: `Loose tenons for the ${name}`, partId: r.ids[0], qty: p.qty, boardIds: p.boardIds, rail: r })
      }
      if (parts.length > 0) continue
    }
    if (part?.role === 'stile' && door.stileL) {
      add({ ...draft, key: 'stiles', kind: 'stiles', name: 'Stiles', partId: door.stileL })
    } else if (railPart && rail) {
      add({ ...draft, key: RAIL_KEY[railPart.which], kind: 'rail', name: railName(door, rail), partId: rail.ids[0], rail })
    } else if (part?.role === 'panel') {
      add({ ...draft, key: 'panels', kind: 'panels', name: 'Panel', partId: door.panelSource ?? part.id, qty: row.qty / stripsOf(part.board) })
    } else if (part?.role === 'slab') {
      add({ ...draft, key: 'slab', kind: 'slab', name: 'Door', partId: part.id, qty: row.qty / stripsOf(part.board) })
    } else {
      plain.push(plainRow(ctx, row)) // a board the door reader doesn't place: as the engine has it
    }
  }

  const ordered = ORDER.flatMap((key) => drafts.get(key) ?? [])
  return [...ordered.map((d) => finish(ctx, door, d)), ...plain]
}

// The name of a top or bottom rail is its board's; the middle rails' is the digest's, and the
// panels', and both go singular for one.
const railName = (door: Door, rail: DoorRail): string =>
  rail.which === 'mid' ? 'Middle rail' : (door.partById[rail.ids[0]]?.name ?? (rail.which === 'top' ? 'Top rail' : 'Bottom rail'))
const plural = (name: string, qty: number): string => (qty > 1 ? `${name}s` : name)

// One loose-tenon row of the engine's, shared by rails whose tenons come out the same size, split
// back to the rails in proportion to the boards each has (each board has two loose joints).
function splitLoose(door: Door, row: CutlistRow): { which: RailWhich; qty: number; boardIds: string[] }[] {
  const by = new Map<RailWhich, string[]>()
  for (const id of row.boardIds) {
    const part = asRail(door.partById[id])
    if (part) by.set(part.which, [...(by.get(part.which) ?? []), id])
  }
  const boards = [...by.values()].reduce((n, ids) => n + ids.length, 0)
  return [...by].map(([which, boardIds]) => ({ which, qty: (row.qty * boardIds.length) / boards, boardIds }))
}

function finish(ctx: Ctx, door: Door, d: Draft): CutRowView {
  const name = d.key === 'mids' || d.key === 'panels' ? plural(d.name, d.qty) : d.name
  const base = { key: d.key, name, partId: d.partId, boardIds: d.boardIds, qty: d.qty, l: d.first.finished.l, w: d.first.finished.w, t: d.first.finished.t }
  const board = door.partById[d.boardIds[0]]?.board

  switch (d.kind) {
    case 'stiles': {
      const stile = door.stileL ? door.partById[door.stileL]?.board : undefined
      const groove = grooveOf(stile)
      const mortise = mortiseSpec(ctx.model, door)
      const deep = mortise?.through ? 'through' : `${inT(mortise?.depth ?? 0)} deep`
      return {
        ...base,
        warn: null,
        notes: [
          ...(groove ? [`Groove ${inT(groove.width)} wide, ${inT(groove.depth)} deep on the inside edge`] : []),
          ...(mortise ? [`Mortises ${inT(mortise.width)} wide, ${deep}; see the stile layout below`] : []),
          ...shapeNote(stile),
        ],
      }
    }
    case 'loose': {
      const end = railEnd(ctx.model, door, d.rail)
      return {
        ...base,
        warn: null,
        notes: [
          ...(end ? [`Glued into mortises ${inT(end.lay.depth)} deep in the stile and the rail end`] : []),
          '1/16″ shorter than the two mortises, so it can’t bottom out',
        ],
      }
    }
    case 'rail': {
      const { rail } = d
      const end = railEnd(ctx.model, door, rail)
      const groove = grooveOf(board)
      // Shoulder to shoulder: the rail less the tenon (or stub) in each stile. A loose tenon and a butt joint add nothing.
      const span = d.first.finished.l - (end && !end.lay.loose ? 2 * end.lay.depth : 0)
      return {
        ...base,
        warn: null,
        notes: [
          `${inT(span)} between shoulders`,
          endNote(rail, end),
          ...(groove ? [`Groove ${inT(groove.width)} wide, ${inT(groove.depth)} deep along ${EDGES[rail.which]}`] : []),
          ...shapeNote(board),
        ],
      }
    }
    case 'panels': {
      const fit = board && fitPanel(board, ctx.species[board.species], ctx.swing)
      const strips = stripsOf(board)
      return {
        ...base,
        w: fit?.w ?? base.w, // the whole blank to glue up, not a strip of it
        warn: shallowWarning(ctx, d.boardIds),
        notes: [
          ...(strips > 1 ? [`Glued from ${strips} strips, grain along the length`] : []),
          ...(board && fit ? panelFitNotes(board, fit) : []),
          ...shapeNote(board),
        ],
      }
    }
    case 'slab': {
      const strips = stripsOf(board)
      return {
        ...base,
        w: board ? fitPanel(board, ctx.species[board.species], ctx.swing).w : base.w,
        warn: null,
        notes: [...(strips > 1 ? [`Glued from ${strips} strips`] : []), ...shapeNote(board)],
      }
    }
  }
}

// Sized, rabbeted and pinned: what the panel's fit means in the shop.
function panelFitNotes(board: Board, fit: FittedPanel): string[] {
  if (!board.panel_fit) return []
  return [
    `Sized for stock ${CUT_SAYS[board.panel_fit.cut_at]}; allows ${inT(fit.movement)} for movement, ${board.sawn === 'quarter' ? 'quartersawn' : 'flat-sawn'}`,
    ...(fit.rabbet ? [`Rabbet the front edges to a ${inT(fit.rabbet.tongue)} tongue, ${inT(fit.rabbet.width)} wide`] : []),
    ...(fit.crossGrainVertical
      ? [`Pin each panel at mid-height through each stile, so it stays centred and keeps ${inT(fit.bearing)} in every groove`]
      : []),
  ]
}

// One rail end in words: what is cut on it, at each end.
function endNote(rail: DoorRail, end: RailEnd | null): string {
  if (!end || rail.kind === 'butt') return 'Square ends; a butt joint needs screws or dowels to hold'
  const { lay } = end
  const thick = inT(lay.tenonThk)
  const width = inT(bandWidth(lay.tenonBands[0]))
  if (rail.kind === 'stub') return `Stub tenon ${inT(lay.depth)} long and ${thick} thick at each end`
  if (rail.kind === 'loose') return `Mortise each end ${inT(lay.depth)} deep for a loose tenon ${width} wide, ${thick} thick`
  let s = `${rail.kind === 'twin' ? 'Two tenons each' : 'Tenon'} ${width} wide, ${inT(lay.depth)} long${lay.through ? ' (through)' : ''}, ${thick} thick`
  if (lay.haunchBand) s += `; haunch ${inT(bandWidth(lay.haunchBand))} wide`
  // The middle third of double tenons is a groove-deep stub only where there is a haunch (the engine's rule).
  if (lay.haunchBand && lay.gapBand) s += `; ${inT(bandWidth(lay.gapBand))} stub between`
  const hd = haunchDepth(end)
  if (lay.haunchBand && hd !== null) s += `, ${inT(hd)} long`
  return `${s}, at each end`
}
