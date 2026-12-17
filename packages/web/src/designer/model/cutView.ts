// The cut list as the screen shows it (digest §5): the engine's rows, in the screen's order, with
// the screen's names and notes. Sizes, counts and every number in a note come from the engine:
// the row's finished size, jointLayout for the joints, fitPanel for the panels. This module only
// chooses the order and the words. Pure: no React.
//
// A door's rows are the engine's rows regrouped by the part they hold (the stiles, the top and bottom
// rails, each split's dividers, the panels, the loose tenons), named from the names the layout gives
// the parts (core's partNames, see rowNameOf), and written with the digest's notes. Any other model
// gets the engine's rows as they come, named after their first board, with the engine's notes as
// they stand.
//
// Glass is bought, not milled (door design §5.5): a pane's row is in the 'glass' group, after every
// wood row (its stops are wood and sit with the rest), never merged with one, and counts no board
// feet. Its thickness is said as the engine says it ("1/8 glass").

import { fitPanel, partNames } from '@tenon/core'
import type { Board, CutlistResult, CutlistRow, CutlistSpecies, FittedPanel, Model } from '@tenon/core'
import { groupOf } from './door.js'
import type { Door, DoorRail, RailWhich } from './door.js'
import { inT } from './inches.js'
import { bandWidth, grooveOf, haunchDepth, isLooseRow, mortiseSpec, railEnd } from './joinery.js'
import type { RailEnd } from './joinery.js'

export interface CutRowView {
  key: string // stiles, railTop, railBottom, split:{section}, loose-{group key}, panels, slab (a second row of a kind adds :{board}); row:{board} for the rest
  name: string
  partId: string // the part a click on the name picks
  qty: number
  l: number
  w: number
  t: number
  notes: string[]
  warn: string | null
  boardIds: string[] // the boards the row holds, for lighting them
  group: 'wood' | 'glass' // glass rows come last, under their own heading, with no board feet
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
  return ctx.species[id]?.common_name ?? ctx.cut.rows.find((r) => r.kind !== 'glass' && r.species === id)?.speciesName ?? id
}

function subLine(ctx: Ctx, door: Door | null, rows: CutRowView[]): string {
  if (door) {
    const wood = sentence(woodName(ctx, door.species))
    if (door.kind === 'slab') return `${wood}, ${inT(door.size[2])} thick.`
    const panels = rows.find((r) => r.key === 'panels')
    return `${wood}. Frame from ${inT(door.size[2])} stock${panels ? `, panels ${inT(panels.t)} thick` : ''}.`
  }
  const names = [...new Set(ctx.cut.rows.filter((r) => r.kind !== 'glass').map((r) => lower(woodName(ctx, r.species))))]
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
    notes: row.kind === 'glass' ? [row.thicknessLabel, ...row.notes] : [...row.notes],
    warn: shallowWarning(ctx, row.boardIds),
    boardIds: [...row.boardIds],
    group: row.kind === 'glass' ? 'glass' : 'wood',
  }
}

// ── A door: the engine's rows, regrouped and written out ────────────────────

// What glass makes of the parts round it, besides their size: the engine's rabbet notes ("Rabbet 3/8 × 1/2
// on the back before glue-up; long-and-short shoulders."), and how far a rail's shoulders sit further
// into the part it enters on one face (jointLayout's step, on the joint's step face). Rows whose
// parts differ in it stay apart.
interface Glazing {
  rabbets: string[]
  step: number
  face: 'front' | 'back'
}
const NO_GLAZING: Glazing = { rabbets: [], step: 0, face: 'back' }
const sameGlazing = (a: Glazing, b: Glazing): boolean =>
  a.step === b.step && (a.step === 0 || a.face === b.face) && a.rabbets.join('|') === b.rabbets.join('|')
const rabbetNotes = (row: CutlistRow): string[] => row.notes.filter((n) => n.startsWith('Rabbet '))

// One row of the screen before its notes are written: the engine's rows it gathers, and the part it is.
interface DraftBase {
  key: string
  qty: number
  first: CutlistRow // the engine row whose size the row shows
  boardIds: string[]
  glazing: Glazing
}
type Draft = DraftBase & ({ kind: 'stiles' | 'panels' | 'slab' } | { kind: 'rail' | 'loose'; rail: DoorRail })

// The row that holds a group's boards: the top rail's, the bottom rail's, or a split's.
const GROUP_KEY: Record<string, string> = { top: 'railTop', bottom: 'railBottom' }
const groupRowKey = (g: DoorRail): string => GROUP_KEY[g.key] ?? `split:${g.key}`
const EDGES: Record<RailWhich, string> = { top: 'the bottom edge', bottom: 'the top edge', divider: 'both edges' }

// A row's name from its parts' names: a name they share, once (the count says how many); names
// that differ only in their section words, the text before the first comma ("Panel, bottom
// section" and "Panel, top section" are "Panel"), as that; else each name, joined with " / " (a
// name can hold a comma).
export function rowNameOf(names: string[]): string {
  const distinct = [...new Set(names)]
  if (distinct.length <= 1) return distinct[0] ?? ''
  const bases = new Set(distinct.map((n) => n.split(',')[0]))
  return bases.size === 1 ? [...bases][0] : distinct.join(' / ')
}

const sameSize = (a: CutlistRow, b: CutlistRow): boolean =>
  a.finished.l === b.finished.l && a.finished.w === b.finished.w && a.finished.t === b.finished.t

function doorRows(ctx: Ctx, door: Door): CutRowView[] {
  const drafts: Draft[] = []
  const plain: CutRowView[] = []
  const names = partNames(ctx.model, door.block)
  const rowName = (ids: string[]): string => rowNameOf(ids.map((id) => names[id] ?? ctx.byId.get(id)?.name ?? id))
  // The engine's rows of one part of the door gather into one row as long as they are the same
  // size: it keeps apart boards it notes differently (a hinge mortise on one stile, say).
  const add = (draft: Draft): void => {
    const have = drafts.find((d) => d.key === draft.key && sameSize(d.first, draft.first) && sameGlazing(d.glazing, draft.glazing))
    if (have) {
      have.qty += draft.qty
      have.boardIds.push(...draft.boardIds.filter((id) => !have.boardIds.includes(id)))
    } else {
      drafts.push(drafts.some((d) => d.key === draft.key) ? { ...draft, key: `${draft.key}:${draft.boardIds[0]}` } : draft)
    }
  }

  for (const row of ctx.cut.rows) {
    const part = door.partById[row.boardIds[0]]
    const group = part ? groupOf(door, part.id) : null
    const end = group ? railEnd(ctx.model, door, group, part?.id) : null
    const glazing: Glazing = { rabbets: rabbetNotes(row), step: end?.lay.step ?? 0, face: end?.params.step_face === 'front' ? 'front' : 'back' }
    const draft = { first: row, boardIds: [...row.boardIds], qty: row.qty, glazing: NO_GLAZING }

    if (isLooseRow(row)) {
      const parts = splitLoose(door, row)
      for (const p of parts) add({ ...draft, key: `loose-${p.group.key}`, kind: 'loose', qty: p.qty, boardIds: p.boardIds, rail: p.group })
      if (parts.length > 0) continue
    }
    if (part?.role === 'stile') {
      add({ ...draft, key: 'stiles', kind: 'stiles', glazing: { ...NO_GLAZING, rabbets: rabbetNotes(row) } })
    } else if (group) {
      add({ ...draft, key: groupRowKey(group), kind: 'rail', rail: group, glazing })
    } else if (part?.role === 'panel') {
      add({ ...draft, key: 'panels', kind: 'panels', qty: row.qty / stripsOf(part.board) })
    } else if (part?.role === 'slab') {
      add({ ...draft, key: 'slab', kind: 'slab', qty: row.qty / stripsOf(part.board) })
    } else {
      // A board the screen has no notes of its own for (a pane of glass, a stop): as the engine has it, by its part's name.
      const view = plainRow(ctx, row)
      plain.push(part ? { ...view, name: rowName(row.boardIds) } : view)
    }
  }

  // The stiles, the top and bottom rails, each split's dividers in the door's order, their loose
  // tenons in the same order, the panels, the slab; each kind in the engine's order.
  const rank = (d: Draft): number => {
    if (d.kind === 'rail') return 1 + door.groups.indexOf(d.rail)
    if (d.kind === 'loose') return 1000 + door.groups.indexOf(d.rail)
    return { stiles: 0, panels: 2000, slab: 3000 }[d.kind]
  }
  const at = (id: string): number => door.parts.findIndex((p) => p.id === id)
  const ordered = drafts.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d) - rank(b.d) || a.i - b.i)
  const wood = [
    ...ordered.map(({ d }) => {
      const ids = [...d.boardIds].sort((a, b) => at(a) - at(b))
      const name = d.kind === 'loose' ? `Loose tenons for the ${lower(rowName(ids))}` : rowName(ids)
      return finish(ctx, door, d, name, ids)
    }),
    ...plain.filter((r) => r.group === 'wood'),
  ]
  return [...wood, ...plain.filter((r) => r.group === 'glass')] // the glass is its own group, last
}

// One loose-tenon row of the engine's, shared by rails whose tenons come out the same size, split
// back to the groups in proportion to the boards each has (each board has two loose joints).
function splitLoose(door: Door, row: CutlistRow): { group: DoorRail; qty: number; boardIds: string[] }[] {
  const by = new Map<DoorRail, string[]>()
  for (const id of row.boardIds) {
    const group = groupOf(door, id)
    if (group) by.set(group, [...(by.get(group) ?? []), id])
  }
  const boards = [...by.values()].reduce((n, ids) => n + ids.length, 0)
  return [...by].map(([group, boardIds]) => ({ group, qty: (row.qty * boardIds.length) / boards, boardIds }))
}

// `ids` are the row's boards in the door's order: a click on the row picks the first, and each
// board's shaped-later note is written once, last.
function finish(ctx: Ctx, door: Door, d: Draft, name: string, ids: string[]): CutRowView {
  const base = { key: d.key, group: 'wood' as const, name, partId: ids[0], boardIds: d.boardIds, qty: d.qty, l: d.first.finished.l, w: d.first.finished.w, t: d.first.finished.t }
  const board = door.partById[d.boardIds[0]]?.board
  const shaped = [...new Set(ids.flatMap((id) => shapeNote(ctx.byId.get(id))))]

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
          ...d.glazing.rabbets,
          ...shaped,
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
      const end = railEnd(ctx.model, door, rail, d.boardIds[0])
      const groove = grooveOf(board)
      // Shoulder to shoulder: the rail less the tenon (or stub) in each stile. A loose tenon and a butt joint add nothing.
      const span = d.first.finished.l - (end && !end.lay.loose ? 2 * end.lay.depth : 0)
      return {
        ...base,
        warn: null,
        notes: [
          shoulderNote(span, d.glazing),
          endNote(rail, end),
          ...(groove ? [`Groove ${inT(groove.width)} wide, ${inT(groove.depth)} deep along ${EDGES[rail.which]}`] : []),
          ...d.glazing.rabbets,
          ...shaped,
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
          ...shaped,
        ],
      }
    }
    case 'slab': {
      const strips = stripsOf(board)
      return {
        ...base,
        w: board ? fitPanel(board, ctx.species[board.species], ctx.swing).w : base.w,
        warn: null,
        notes: [...(strips > 1 ? [`Glued from ${strips} strips`] : []), ...shaped],
      }
    }
  }
}

// How long a rail is between its shoulders: on the stepped face (rabbet-first glass) each shoulder sits
// the step further into the part it enters, at both ends, so the rail is longer there by twice the
// step. Square shoulders give the one length; long-and-short ones the front's, then the back's.
function shoulderNote(span: number, { step, face }: Glazing): string {
  if (!(step > 0)) return `${inT(span)} between shoulders`
  const [front, back] = [span + (face === 'front' ? 2 * step : 0), span + (face === 'back' ? 2 * step : 0)]
  return `${inT(front)} between shoulders, ${inT(back)} on the back`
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
