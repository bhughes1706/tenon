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
// feet. Its thickness is said in the screen's inches ("1/8″ glass"), first among its notes.

import { fitPanel, glassRabbetNote, glassRabbets, looseTenonKey, looseTenonSize, partNames, shoulderNote, shoulderSpans } from '@tenon/core'
import type { Board, CutlistResult, CutlistRow, CutlistSpecies, FittedPanel, GlassRabbet, Model, ShoulderSpan } from '@tenon/core'
import { groupOf, partNoun } from './door.js'
import type { Door, DoorRail, RailWhich } from './door.js'
import { inT } from './inches.js'
import { bandWidth, boardEnds, entriesInto, grooveOf, haunchDepth, isLooseRow, isMortised, mortiseSpec } from './joinery.js'
import type { BoardEnd, RailEnd } from './joinery.js'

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
  spans: Map<string, ShoulderSpan> // core's: how long each tenoned board is between its shoulders, on each face
  rabbets: Map<string, GlassRabbet[]> // core's: the glass rabbets cut in each board
}

export function cutView(
  model: Model,
  door: Door | null,
  cut: CutlistResult,
  species: Record<string, CutlistSpecies>,
  swing: number,
): CutView {
  const ctx: Ctx = {
    model,
    cut,
    species,
    swing,
    byId: new Map(model.boards.map((b) => [b.id, b])),
    spans: door ? shoulderSpans(model) : new Map(),
    rabbets: door ? glassRabbets(model) : new Map(),
  }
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
    notes: row.kind === 'glass' ? [`${inT(row.finished.t)} glass`, ...row.notes] : [...row.notes],
    warn: shallowWarning(ctx, row.boardIds),
    boardIds: [...row.boardIds],
    group: row.kind === 'glass' ? 'glass' : 'wood',
  }
}

// ── A door: the engine's rows, regrouped and written out ────────────────────

// What glass makes of the parts round it, besides their size, as the engine has it (R53: the screen reads
// these numbers from core and says them in its own units, it works none of them out): the rabbets cut
// in the part, and, for a rail, how long it is between its shoulders on each face (long and short with
// rabbet-first glass; null where core lays out no mortise and tenon). Rows whose parts differ in either
// stay apart.
interface Glazing {
  rabbets: GlassRabbet[]
  span: ShoulderSpan | null
}
const NO_GLAZING: Glazing = { rabbets: [], span: null }
const NEAR = 1e-9
const sameGlazing = (a: Glazing, b: Glazing): boolean =>
  a.rabbets.length === b.rabbets.length &&
  a.rabbets.every((r, i) => r.way === b.rabbets[i].way && r.depth === b.rabbets[i].depth && r.width === b.rabbets[i].width) &&
  (a.span === null || b.span === null
    ? a.span === b.span
    : Math.abs(a.span.front - b.span.front) < NEAR && Math.abs(a.span.back - b.span.back) < NEAR)

// A part's glass rabbets, each in the engine's words with its numbers in inches as the screen says them;
// a part round two panes of glass has the same rabbet twice ("... ×2", as the cut list writes a repeat).
function rabbetNotes(rabbets: GlassRabbet[]): string[] {
  const counts = new Map<string, number>()
  for (const r of rabbets) {
    const note = glassRabbetNote(r, inT)
    counts.set(note, (counts.get(note) ?? 0) + 1)
  }
  return [...counts].map(([note, n]) => (n > 1 ? `${note} ×${n}` : note))
}

// One row of the screen before its notes are written: the engine's rows it gathers, and the part it is.
// `joints` is what the row says of its boards' joints, laid out by the engine joint by joint: a rail's
// (or a mullion's) two ends and the mortises cut in it for the parts that go into it, or what a row of
// loose tenons is glued into. Rows that say different things stay apart.
interface DraftBase {
  key: string
  qty: number
  first: CutlistRow // the engine row whose size the row shows
  boardIds: string[]
  glazing: Glazing
  joints: { ends: string | null; mortises: string[]; loose: string | null }
}
type Draft = DraftBase & ({ kind: 'stiles' | 'panels' | 'slab' } | { kind: 'rail' | 'loose'; rail: DoorRail })
const NO_JOINTS: DraftBase['joints'] = { ends: null, mortises: [], loose: null }
const sameJoints = (a: DraftBase['joints'], b: DraftBase['joints']): boolean =>
  a.ends === b.ends && a.loose === b.loose && a.mortises.length === b.mortises.length && a.mortises.every((m, i) => m === b.mortises[i])

// The row that holds a group's boards: the top rail's, the bottom rail's, or a split's.
const GROUP_KEY: Record<string, string> = { top: 'railTop', bottom: 'railBottom' }
const groupRowKey = (g: DoorRail): string => GROUP_KEY[g.key] ?? `split:${g.key}`
const EDGES: Record<RailWhich, string> = { top: 'the bottom edge', bottom: 'the top edge', divider: 'both edges' }

// Names that differ only in a number ("Intermediate rail 3", "Intermediate rail 1") read in that
// number's order, wherever the boards stand; the rest keep their place. The number is the first one
// in the name, so "Middle rail 2, left section" sorts with the others of its section.
function inNumberOrder(names: string[]): string[] {
  const shape = (n: string): string => n.replace(/\d+/, '#')
  const number = (n: string): number => Number(/\d+/.exec(n)?.[0] ?? NaN)
  const same = new Map<string, string[]>()
  for (const n of names) if (Number.isFinite(number(n))) same.set(shape(n), [...(same.get(shape(n)) ?? []), n])
  const sorted = new Map([...same].map(([k, list]) => [k, [...list].sort((a, b) => number(a) - number(b))]))
  const taken = new Map<string, number>()
  return names.map((n) => {
    const list = sorted.get(shape(n))
    if (!list || !Number.isFinite(number(n))) return n
    const at = taken.get(shape(n)) ?? 0
    taken.set(shape(n), at + 1)
    return list[at]
  })
}

// A row's name from its parts' names: a name they share, once (the count says how many); names
// that differ only in their section words, the text before the first comma ("Panel, bottom
// section" and "Panel, top section" are "Panel"), as that; else each name, joined with " / " (a
// name can hold a comma).
export function rowNameOf(names: string[]): string {
  const distinct = inNumberOrder([...new Set(names)])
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
    const have = drafts.find(
      (d) => d.key === draft.key && sameSize(d.first, draft.first) && sameGlazing(d.glazing, draft.glazing) && sameJoints(d.joints, draft.joints),
    )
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
    const board = row.boardIds[0] // the engine's row holds boards noted alike, so the first speaks for them
    const glazing: Glazing = { rabbets: ctx.rabbets.get(board) ?? [], span: ctx.spans.get(board) ?? null }
    const draft = { first: row, boardIds: [...row.boardIds], qty: row.qty, glazing: NO_GLAZING, joints: NO_JOINTS }

    if (isLooseRow(row)) {
      const parts = splitLoose(ctx, door, row)
      if (!parts) {
        plain.push(plainRow(ctx, row)) // tenons the screen can't put to the joints they are for: as the engine has them
        continue
      }
      for (const p of parts) {
        const joints = { ...NO_JOINTS, loose: looseNote(door, p.ends, p.boardIds[0]) }
        add({ ...draft, key: `loose-${p.group.key}`, kind: 'loose', qty: p.qty, boardIds: p.boardIds, rail: p.group, joints })
      }
      continue
    }
    if (part?.role === 'stile') {
      add({ ...draft, key: 'stiles', kind: 'stiles', glazing: { ...NO_GLAZING, rabbets: glazing.rabbets } })
    } else if (group) {
      const ends = boardEnds(ctx.model, door, group, board)
      const joints = { ...NO_JOINTS, ends: ends && endsNote(group, ends), mortises: mortiseNotes(ctx, door, board) }
      add({ ...draft, key: groupRowKey(group), kind: 'rail', rail: group, glazing, joints })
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

// One loose-tenon row of the engine's, shared by every joint whose loose tenon comes out that size,
// split back to the groups whose boards' ends those joints are. Each end is laid out from its own
// joint and put in the row the engine puts it in (core's looseTenonSize and looseTenonKey), counted
// as the engine counts it: one tenon for each of the board. The two ends of one board can be in
// different rows (a rail from a stile into a mullion: a longer tenon at the stile). Null when the ends
// found don't add up to the row's count: then the screen shows the row as the engine has it.
function splitLoose(ctx: Ctx, door: Door, row: CutlistRow): { group: DoorRail; qty: number; boardIds: string[]; ends: BoardEnd[] }[] | null {
  const key = looseTenonKey(row.species, row.finished)
  const by = new Map<DoorRail, { qty: number; boardIds: string[]; ends: BoardEnd[] }>()
  for (const id of row.boardIds) {
    const group = groupOf(door, id)
    const board = ctx.byId.get(id)
    if (!group || !board) continue
    for (const e of boardEnds(ctx.model, door, group, id) ?? []) {
      if (!e.end?.lay.loose || looseTenonKey(board.species, looseTenonSize(e.end.lay)) !== key) continue
      const into = by.get(group) ?? { qty: 0, boardIds: [], ends: [] }
      into.qty += board.qty
      if (!into.boardIds.includes(id)) into.boardIds.push(id)
      into.ends.push(e)
      by.set(group, into)
    }
  }
  const counted = [...by.values()].reduce((n, g) => n + g.qty, 0)
  return by.size > 0 && counted === row.qty ? [...by].map(([group, g]) => ({ group, ...g })) : null
}

// What a row of loose tenons is glued into: the mortise depth the engine lays out for the ends it is
// for, in the parts those ends go into and in the end of the board itself, each said by what it is in
// the door ("in the stile and the rail end", "in the rail and the mullion end").
function looseNote(door: Door, ends: BoardEnd[], boardId: string): string {
  const depth = ends.find((e) => e.end)?.end?.lay.depth ?? 0
  const into = [...new Set(ends.map((e) => partNoun(e.into)))]
  return `Glued into mortises ${inT(depth)} deep in the ${into.join(' or the ')} and the ${partNoun(door.partById[boardId])} end`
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
          ...rabbetNotes(d.glazing.rabbets),
          ...shaped,
        ],
      }
    }
    case 'loose': {
      return {
        ...base,
        warn: null,
        notes: [...(d.joints.loose ? [d.joints.loose] : []), '1/16″ shorter than the two mortises, so it can’t bottom out'],
      }
    }
    case 'rail': {
      const { rail } = d
      const groove = grooveOf(board)
      // Shoulder to shoulder, as core has it (the tenon, or stub, at each end; long and short with rabbet-first
      // glass). A butt joint has no tenon: the rail's whole length.
      const span = d.glazing.span ?? { front: d.first.finished.l, back: d.first.finished.l }
      return {
        ...base,
        warn: null,
        notes: [
          shoulderNote(span, inT),
          d.joints.ends ?? BUTT_ENDS,
          ...(groove ? [`Groove ${inT(groove.width)} wide, ${inT(groove.depth)} deep along ${EDGES[rail.which]}`] : []),
          ...d.joints.mortises,
          ...rabbetNotes(d.glazing.rabbets),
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

// ── The joints of a rail or a mullion, in words ─────────────────────────────

const BUTT_ENDS = 'Square ends; a butt joint needs screws or dowels to hold'
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

// What is cut on one end, from the engine's layout of that end's own joint, in words that begin
// lower-case ("tenon 4″ wide, 3″ long, 1/2″ thick"). An end with no layout (a butt joint, or one the
// engine can't lay out) is square.
function endWords(end: RailEnd | null): string {
  if (!end) return 'square, for a butt joint'
  const { lay } = end
  const thick = inT(lay.tenonThk)
  const width = inT(bandWidth(lay.tenonBands[0]))
  if (lay.stub) return `stub tenon ${inT(lay.depth)} long and ${thick} thick`
  if (lay.loose) return `mortise ${inT(lay.depth)} deep for a loose tenon ${width} wide, ${thick} thick`
  let s = `${lay.tenonBands.length > 1 ? 'two tenons each' : 'tenon'} ${width} wide, ${inT(lay.depth)} long${lay.through ? ' (through)' : ''}, ${thick} thick`
  if (lay.haunchBand) s += `; haunch ${inT(bandWidth(lay.haunchBand))} wide`
  // The middle third of double tenons is a groove-deep stub only where there is a haunch (the engine's rule).
  if (lay.haunchBand && lay.gapBand) s += `; ${inT(bandWidth(lay.gapBand))} stub between`
  const hd = haunchDepth(end)
  if (lay.haunchBand && hd !== null) s += `, ${inT(hd)} long`
  return s
}

// Both ends alike, said once.
function eachEnd(end: RailEnd | null): string {
  if (!end) return BUTT_ENDS
  const { lay } = end
  const thick = inT(lay.tenonThk)
  if (lay.stub) return `Stub tenon ${inT(lay.depth)} long and ${thick} thick at each end`
  if (lay.loose) return `Mortise each end ${inT(lay.depth)} deep for a loose tenon ${inT(bandWidth(lay.tenonBands[0]))} wide, ${thick} thick`
  return `${capital(endWords(end))}, at each end`
}

// A rail's two ends in words (a mullion's: its bottom and its top), each from its own joint. Said once,
// "at each end", only when the two say the same; else each end in turn, named by the part it goes into
// ("At the stile end, …; at the mullion end, …"), or by its side when both go into the same kind of
// part ("At the left end, …; at the right end, …").
function endsNote(group: DoorRail, [low, high]: [BoardEnd, BoardEnd]): string {
  const [lo, hi] = [endWords(low.end), endWords(high.end)]
  if (lo === hi) return eachEnd(low.end)
  const into = [partNoun(low.into), partNoun(high.into)]
  const [loName, hiName] = into[0] !== into[1] ? into : group.dir === 'rails' ? ['left', 'right'] : ['bottom', 'top']
  return `At the ${loName} end, ${lo}; at the ${hiName} end, ${hi}`
}

// The mortises cut in a rail or a mullion for the parts that go into it (a mullion into a rail, a rail
// into a mullion), each from the engine's layout of the joint; the story stick below says where.
// None for a stub tenon, which only fills the groove, or a butt joint.
function mortiseNotes(ctx: Ctx, door: Door, boardId: string): string[] {
  const cut = entriesInto(ctx.model, door, boardId)
    .map((e) => e.end)
    .filter(isMortised)
  if (cut.length === 0) return []
  const sizes = [...new Set(cut.map(({ lay }) => `${inT(lay.tenonThk)} wide, ${lay.through ? 'through' : `${inT(lay.depth)} deep`}`))]
  const count = cut.reduce((n, { lay }) => n + lay.tenonBands.length, 0)
  return [`${count > 1 ? 'Mortises' : 'Mortise'} ${sizes.join(' and ')}; see the ${partNoun(door.partById[boardId])} layout below`]
}
