// The batches the designer screen sends for each door edit: "make the top rail a stub tenon",
// "remove the middle rail", "cut the panels humid". One edit = one batch = one undo step, and the
// engine judges every batch (validateOps) and works out every size; these builders only say what
// changes. Pure: no React.
//
// - Create ops carry explicit ids (make*Id), so undo (invertOps) can name what they made.
// - A rules copy is never sent by id: an edit of a copy goes to its source, of a mirror to what
//   it mirrors (door.ts `source`).
// - A choice the door already has sends nothing ([]), so it makes no undo step.

import {
  ButtParamsSchema,
  DEFAULT_MAX_STRIP_WIDTH,
  MortiseTenonParamsSchema,
  jointLayout,
  localAxisAlong,
  makeBoardId,
  makeEdgeGrooveId,
  makeJointId,
  makeOpeningId,
} from '@tenon/core'
import type { Board, BoardPatch, Joint, JointInput, Model, MortiseTenonParams, Op, Placement } from '@tenon/core'
import { railOf } from './door.js'
import type { Door, DoorRail, JointKind, RailWhich } from './door.js'
import { inT } from './inches.js'

export type SizeKey = 'size.0' | 'size.1' | 'size.2' // piece width, height, thickness

const SIZE_KEYS: readonly string[] = ['size.0', 'size.1', 'size.2']

const boardById = (model: Model, id: string | null): Board | undefined =>
  id === null ? undefined : model.boards.find((b) => b.id === id)

// A rail's own two joints, left then right (the rules copy them for a repeated rail).
function railJoints(model: Model, rail: DoorRail): Joint[] {
  const joints = [rail.joints.left, rail.joints.right].map((id) => model.joints.find((j) => j.id === id))
  return joints.every((j): j is Joint => j !== undefined) ? joints : []
}

// ── Numbers ─────────────────────────────────────────────────────────────────

// A number in the column: one of the piece's three sizes (set_piece_size keeps the other two),
// or a named number.
export function numberOps(model: Model, key: string | SizeKey, value: number): Op[] {
  const i = SIZE_KEYS.indexOf(key)
  if (i === -1) return [{ op: 'set_number', name: key, value }]
  if (!model.piece) return []
  const size = [...model.piece.size] as [number, number, number]
  size[i] = value
  return [{ op: 'set_piece_size', size }]
}

// ── Joints ──────────────────────────────────────────────────────────────────

// The kinds whose tenon goes a tenon length into the stile; they follow tenon_len and tenon_t.
const DEEP: readonly JointKind[] = ['mt', 'twin', 'loose']
const TENON_LINKS = { 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' } as const

// A haunch fills the stile's groove where the rail meets the end of the stile: the top and bottom
// rails' tenons and double tenons have one; a middle rail and a stub don't. A loose tenon on the
// top or bottom rail keeps 'square' too: the engine cuts it no haunch, but sets its tenon where a
// haunched tenon's would be (jointLayout), 3 3/8″ wide on the pocket door's top rail, not 4 1/8″.
const haunchFor = (which: RailWhich, kind: JointKind): 'square' | 'none' =>
  which !== 'mid' && (kind === 'mt' || kind === 'twin' || kind === 'loose') ? 'square' : 'none'

// The tenon length choosing a tenon gives a door that has no tenon length of its own: 0.6 of the
// stile's width, down to 1/16″.
const defaultTenonLen = (stileWidth: number): number => Math.floor(0.6 * stileWidth * 16 + 1e-9) / 16

// The tenon length a tenon on this door has: the number, or the default choosing one would make
// (the Shaker door has none). 0 for a door with no stile to measure.
export function tenonLen(model: Model, door: Door): number {
  const stile = boardById(model, door.stileL)
  return door.nums.tenon_len ?? (stile ? defaultTenonLen(stile.dims.w) : 0)
}

// The tenon numbers a joint follows. With `make`, a missing one is made, with the screen's
// default: tenon length as above; thickness a third of the rail's stock, to the nearest 1/16″
// (the Shaker door has neither).
function tenonNumbers(model: Model, door: Door, rail: DoorRail, make: boolean): { ops: Op[]; len?: number; t?: number } {
  let len = door.nums.tenon_len
  let t = door.nums.tenon_t
  const ops: Op[] = []
  if (!make) return { ops, len, t }
  const stile = boardById(model, door.stileL)
  const stock = boardById(model, rail.ids[0])
  if (len === undefined && stile) {
    len = defaultTenonLen(stile.dims.w)
    ops.push({ op: 'set_number', name: 'tenon_len', value: len, label: 'Tenon length', group: 'Joints' })
  }
  if (t === undefined && stock) {
    t = Math.round((stock.dims.t / 3) * 16) / 16
    ops.push({ op: 'set_number', name: 'tenon_t', value: t, label: 'Tenon thickness', group: 'Joints' })
  }
  return { ops, len, t }
}

// A rail's two joints made another kind; the rules copy them to a repeated rail's copies.
//   - Between mortise and tenon kinds: one update_joint per joint, setting twin, stub, loose and
//     the haunch. A kind that goes a tenon length deep links its joints to tenon_len and tenon_t
//     (made first if the door has none). The depth is left alone.
//   - A stub is as thick as the stile's groove is wide, which the engine takes only when the
//     joint has no thickness of its own (jointLayout): its thickness link is removed first (a
//     linked param can't be cleared), then its thickness cleared.
//   - To or from a butt joint: new joints with fresh ids in place of the old (the type can't be
//     changed in place), a mortise and tenon linked to the tenon numbers there are (a stub to
//     tenon_len only).
//   - A tenon or double tenon goes through or stays blind as the rest of the door does.
// New numbers come first, so undo takes them away after whatever follows them.
export function jointKindOps(model: Model, door: Door, which: RailWhich, kind: JointKind): Op[] {
  const rail = railOf(door, which)
  if (!rail || rail.kind === kind) return []
  const joints = railJoints(model, rail)
  if (joints.length === 0) return []
  const deep = DEEP.includes(kind)
  const flags = {
    twin: kind === 'twin',
    stub: kind === 'stub',
    loose: kind === 'loose',
    haunch: haunchFor(which, kind),
    ...(kind === 'mt' || kind === 'twin' ? { through: doorThrough(door) } : {}),
  }
  const numbers = tenonNumbers(model, door, rail, deep)

  if (kind === 'stub' && rail.kind !== 'butt') {
    const unlink: Op[] = joints
      .filter((j) => j.links?.['params.thickness'])
      .map((j) => ({ op: 'set_links', target: j.id, links: { 'params.thickness': null } }))
    const update: Op[] = joints.map((j) => {
      const own = j.type === 'mortise_tenon' && typeof j.params.thickness === 'number'
      return { op: 'update_joint', id: j.id, patch: { params: own ? { ...flags, thickness: null } : flags } }
    })
    return [...unlink, ...update]
  }

  if (kind !== 'butt' && rail.kind !== 'butt') {
    const update: Op[] = joints.map((j) => ({ op: 'update_joint', id: j.id, patch: { params: flags } }))
    const links: Op[] = []
    if (deep) {
      for (const j of joints) {
        const missing = Object.entries(TENON_LINKS).filter(([path]) => !j.links?.[path])
        if (missing.length > 0) links.push({ op: 'set_links', target: j.id, links: Object.fromEntries(missing) })
      }
    }
    return [...numbers.ops, ...update, ...links]
  }

  const fresh = (j: Joint): JointInput => {
    const base = { id: makeJointId(), a: j.a, b: j.b, enabled: j.enabled, generated: null }
    if (kind === 'butt') return { ...base, type: 'butt', params: ButtParamsSchema.parse({}), links: {} }
    const params: Record<string, unknown> = { ...flags }
    const links: Record<string, string> = {}
    if (numbers.len !== undefined) {
      params.depth = numbers.len
      links['params.depth'] = TENON_LINKS['params.depth']
    }
    if (numbers.t !== undefined && kind !== 'stub') {
      params.thickness = numbers.t
      links['params.thickness'] = TENON_LINKS['params.thickness']
    }
    // Defaults filled as the engine fills them; a value it won't take is sent as it is, for
    // validateOps to refuse in its own words (this never throws).
    const parsed = MortiseTenonParamsSchema.safeParse(params)
    return { ...base, type: 'mortise_tenon', params: parsed.success ? parsed.data : (params as MortiseTenonParams), links }
  }
  return [
    ...numbers.ops,
    ...joints.map((j): Op => ({ op: 'remove_joint', id: j.id })),
    ...joints.map((j): Op => ({ op: 'add_joint', joint: fresh(j) })),
  ]
}

// Through or blind is the whole door's: through when any tenon or double-tenon rail goes
// through (throughOps sets them together). A door with no such rail is blind.
export function doorThrough(door: Door): boolean {
  return door.rails.some((r) => (r.kind === 'mt' || r.kind === 'twin') && r.through)
}

// Through or blind, for every tenon and double tenon on the door: a stub, a loose tenon and a
// butt joint have no through form. Blind also clears the flag a stub or loose tenon kept from
// when it was a through tenon (the engine ignores it there), so it can't come back with the
// tenon. Joints already that way are left out.
export function throughOps(model: Model, door: Door, on: boolean): Op[] {
  return door.rails
    .filter((r) => !on || r.kind === 'mt' || r.kind === 'twin')
    .flatMap((r) => railJoints(model, r))
    .filter((j) => j.type === 'mortise_tenon' && (j.params.through === true) !== on)
    .map((j) => ({ op: 'update_joint', id: j.id, patch: { params: { through: on } } }))
}

// Your own haunch width on both ends of the top or bottom rail; null goes back to the default.
export function haunchOps(door: Door, which: 'top' | 'bottom', len: number | null): Op[] {
  const rail = railOf(door, which)
  if (!rail) return []
  return [rail.joints.left, rail.joints.right].map((id) => ({ op: 'update_joint', id, patch: { params: { haunch_len: len } } }))
}

// U, the width a haunch and its tenon share: the rail's width less the shoulder at its far edge,
// read from the engine's layout of the rail's left joint (the haunch band plus the tenon bands
// beside it, whatever the haunch's width). Null when the rail has no haunch.
function haunchU(model: Model, door: Door, which: 'top' | 'bottom'): number | null {
  const rail = railOf(door, which)
  const j = rail && model.joints.find((x) => x.id === rail.joints.left)
  if (!j || j.type !== 'mortise_tenon') return null
  const a = boardById(model, j.a)
  const b = boardById(model, j.b)
  const lay = a && b ? jointLayout(a, b, j.params) : null
  if (!lay?.haunchBand || lay.tenonBands.length === 0) return null
  const tenons = lay.tenonBands[lay.tenonBands.length - 1][1] - lay.tenonBands[0][0]
  return lay.haunchBand[1] - lay.haunchBand[0] + tenons
}

// The haunch width the rail has unless you set one: a quarter of U. 0 when it has no haunch.
export function haunchDefault(model: Model, door: Door, which: 'top' | 'bottom'): number {
  const u = haunchU(model, door, which)
  return u === null ? 0 : u / 4
}

const HAUNCH_MIN = 1 / 8 // in — narrower, it won't fill the groove
const TENON_ROOM = 1 / 2 // in — what a haunch must leave for one tenon
const TWIN_ROOM = 3 * (3 / 8) // in — for two tenons and the stub between them

// The screen's own check of a haunch width before it is sent (digest §3.5), in the digest's
// words; null when the width will do.
export function haunchRefusal(model: Model, door: Door, which: 'top' | 'bottom', v: number): string | null {
  if (!(Number.isFinite(v) && v >= HAUNCH_MIN - 1e-9)) {
    return 'A haunch under 1/8″ won’t fill the groove. For no haunch, pick a stub tenon or a loose tenon.'
  }
  const u = haunchU(model, door, which)
  if (u === null) return null
  const twin = railOf(door, which)?.kind === 'twin'
  const room = twin ? TWIN_ROOM : TENON_ROOM
  if (u - v >= room - 1e-9) return null
  const left = twin ? 'two tenons and the stub between them' : 'tenon'
  return `A ${inT(v)} haunch leaves only ${inT(Math.max(0, u - v))} for the ${left}. Keep the haunch ${inT(u - room)} or less.`
}

// ── Wood, panels and notes ──────────────────────────────────────────────────

// The door's wood: every board the model holds, but the rules copies and mirrors, which follow
// their sources.
export function speciesOps(model: Model, species: string): Op[] {
  return model.boards
    .filter((b) => !b.generated && b.place?.kind !== 'mirror' && b.species !== species)
    .map((b) => ({ op: 'update_board', id: b.id, patch: { species } }))
}

// Which way a panel's grain runs on the door: across it (along world x) or up and down (along
// y). Null for a panel turned some other way.
export function panelGrain(panel: Board): 'across' | 'updown' | null {
  const own = panel.grain === 'x' ? 0 : 1 // the panel's own axis its grain runs along
  if (localAxisAlong(panel, 0) === own) return 'across'
  return localAxisAlong(panel, 1) === own ? 'updown' : null
}

// The turn about the door's face (z) that sets a panel's grain across (world x) or up and down
// (world y). Null when it already runs that way.
function grainTurn(panel: Board, grain: 'across' | 'updown'): [number, number, number] | null {
  if (panelGrain(panel) === grain) return null
  const own = panel.grain === 'x' ? 0 : 1
  const want = grain === 'across' ? 0 : 1
  return own === want ? [0, 0, 0] : [0, 0, 90]
}

// The panel card's choices, on the source panel (its copies follow); on a slab door, the slab,
// which has strips and a grain but no grooves to cut for. Stock, cut-at and strips go in one
// update_board; cut-at sends panel_fit whole, its linked groove values unchanged. One strip is
// one board (no glue-up). The grain is a quarter turn, sent alone, never with sizes: the engine
// refuses a turn together with swapped sizes.
export function panelOps(
  model: Model,
  door: Door,
  patch: { sawn?: 'flat' | 'quarter'; cut_at?: 'dry' | 'mid' | 'humid'; grain?: 'across' | 'updown'; strips?: number },
): Op[] {
  const panel = boardById(model, door.panelSource ?? door.slab)
  if (!panel) return []
  const fields: BoardPatch = {}
  if (patch.sawn !== undefined && patch.sawn !== panel.sawn) fields.sawn = patch.sawn
  if (patch.cut_at !== undefined && panel.panel_fit && patch.cut_at !== panel.panel_fit.cut_at) {
    fields.panel_fit = { ...panel.panel_fit, cut_at: patch.cut_at }
  }
  if (patch.strips !== undefined && patch.strips !== (panel.glue_up?.strips ?? 1)) {
    fields.glue_up =
      patch.strips > 1 ? { max_strip_width: panel.glue_up?.max_strip_width ?? DEFAULT_MAX_STRIP_WIDTH, strips: patch.strips } : null
  }
  const ops: Op[] = []
  if (Object.keys(fields).length > 0) ops.push({ op: 'update_board', id: panel.id, patch: fields })
  const rot = patch.grain === undefined ? null : grainTurn(panel, patch.grain)
  if (rot) ops.push({ op: 'update_board', id: panel.id, patch: { transform: { pos: [...panel.transform.pos], rot } } })
  return ops
}

// The most strips a panel or slab can be glued from.
export const MAX_STRIPS = 12

// One strip fewer or more, within 1…MAX_STRIPS: nothing at either end.
export function stepStripsOps(model: Model, door: Door, dir: -1 | 1): Op[] {
  const next = (boardById(model, door.panelSource ?? door.slab)?.glue_up?.strips ?? 1) + dir
  return next < 1 || next > MAX_STRIPS ? [] : panelOps(model, door, { strips: next })
}

// A "shaped later" note on a part, written on the part an edit of it goes to: a copy's on its
// source, a mirror's on what it mirrors (the engine keeps a mirror's note its source's). Blank
// or null clears it.
export function shapeNoteOps(door: Door, partId: string, note: string | null): Op[] {
  const part = door.partById[partId]
  const source = part && door.partById[part.source]
  if (!source) return []
  const text = note?.trim() || null
  if ((source.board.shape_note ?? null) === text) return []
  return [{ op: 'update_board', id: source.id, patch: { shape_note: text } }]
}

// ── Middle rails ────────────────────────────────────────────────────────────

const edge = (of: string, at: 'min' | 'max') => ({ of, at })

// The boards (not copies) that fill an opening.
function fillersOf(model: Model, opening: string): { id: string; place: Extract<Placement, { kind: 'fills' }> }[] {
  const out: { id: string; place: Extract<Placement, { kind: 'fills' }> }[] = []
  for (const b of model.boards) {
    if (!b.generated && b.place?.kind === 'fills' && b.place.opening === opening) out.push({ id: b.id, place: b.place })
  }
  return out
}

// No middle rail, one panel (the engine refuses removing the rail on its own): a rect opening
// between the stiles and the top and bottom rails, the panel moved to it, then the rail's gaps
// opening and the rail removed. Its copies and joints go with it.
export function removeMiddleRailOps(model: Model, door: Door): Op[] {
  const mid = railOf(door, 'mid')
  const top = railOf(door, 'top')
  const bottom = railOf(door, 'bottom')
  if (!mid || !top || !bottom || !door.stileL || !door.stileR) return []
  const midId = mid.ids[0]
  const gaps = model.openings.find((o) => o.kind === 'repeat_gaps' && o.of === midId)
  if (!gaps) return [{ op: 'remove_board', id: midId }]
  const id = makeOpeningId()
  return [
    {
      op: 'add_opening',
      opening: {
        id,
        name: 'Panel',
        kind: 'rect',
        plane: 'xy',
        lo: [edge(door.stileL, 'max'), edge(bottom.ids[0], 'max')],
        hi: [edge(door.stileR, 'min'), edge(top.ids[0], 'min')],
        rabbet: null,
      },
    },
    ...fillersOf(model, gaps.id).map((f): Op => ({ op: 'set_placement', id: f.id, place: { ...f.place, opening: id } })),
    { op: 'remove_opening', id: gaps.id },
    { op: 'remove_board', id: midId },
  ]
}

// One middle rail on a door that has none, the removal reversed in one batch: the rail (the top
// rail's wood and stock, repeated between the bottom and top rails, spanning the stiles and the
// door's thickness, grooved top and bottom like the top rail), its joints (the top rail's kind,
// no haunch), the gaps opening the panel then fills, and the old opening removed. A door without
// the middle-rail numbers (the Shaker) gets them, first, so undo takes them away last.
export function addMiddleRailOps(model: Model, door: Door): Op[] {
  const top = railOf(door, 'top')
  const bottom = railOf(door, 'bottom')
  const topBoard = top && boardById(model, top.ids[0])
  const panel = boardById(model, door.panelSource)
  if (railOf(door, 'mid') || !top || !bottom || !topBoard || !door.stileL || !door.stileR) return []
  if (panel?.place?.kind !== 'fills') return []
  const topJoints = railJoints(model, top)
  if (topJoints.length === 0) return []
  const rect = panel.place.opening
  const nums = door.nums

  const numbers: Op[] = []
  const width = nums.mid_rail_w ?? topBoard.dims.w
  if (nums.mid_rail_w === undefined) {
    numbers.push({ op: 'set_number', name: 'mid_rail_w', value: width, label: 'Middle rail width', group: 'Frame' })
  }
  if (nums.mid_rails === undefined) {
    numbers.push({ op: 'set_number', name: 'mid_rails', value: 1, label: 'Middle rails', group: 'Frame' })
  }

  // The top rail's panel groove, on both edges; they follow the groove numbers when there are some.
  const groove = topBoard.edge_grooves[0]
  const grooves = groove ? (['top', 'bottom'] as const).map((e) => ({ ...groove, id: makeEdgeGrooveId(), edge: e })) : []
  const links: Record<string, string> = { 'dims.w': 'mid_rail_w', 'place.y.count': 'mid_rails' }
  grooves.forEach((_, i) => {
    if (nums.groove_d !== undefined) links[`edge_grooves.${i}.depth`] = 'groove_d'
    if (nums.groove_w !== undefined) links[`edge_grooves.${i}.width`] = 'groove_w'
  })

  const railId = makeBoardId()
  const rail: Board = {
    id: railId,
    name: 'Middle rail',
    kind: 'board',
    dims: { l: topBoard.dims.l, w: width, t: topBoard.dims.t },
    species: topBoard.species,
    grain: topBoard.grain,
    sawn: topBoard.sawn,
    transform: { pos: [0, 0, 0], rot: [...topBoard.transform.rot] },
    qty: 1,
    tags: [],
    locked: false,
    glue_up: null,
    edge_grooves: grooves,
    edge_profiles: [],
    panel_fit: null,
    place: {
      kind: 'axes',
      x: { rule: 'span', from: edge(door.stileL, 'max'), to: edge(door.stileR, 'min'), extend: [0, 0] },
      y: { rule: 'repeat', count: 1, from: edge(bottom.ids[0], 'max'), to: edge(top.ids[0], 'min') },
      z: { rule: 'span', from: edge('piece', 'min'), to: edge('piece', 'max'), extend: [0, 0] },
    },
    links,
    generated: null,
    shape_note: null,
  }

  // The top rail's joint at the same stile, joining the new rail; a middle rail has no haunch.
  const joinedLike = (j: Joint): JointInput => {
    const own = { id: makeJointId(), b: railId, links: { ...j.links }, generated: null }
    if (j.type !== 'mortise_tenon') return { ...j, ...own }
    const params = { ...j.params, haunch: 'none' as const }
    delete params.haunch_len
    return { ...j, ...own, params }
  }

  const gapsId = makeOpeningId()
  return [
    ...numbers,
    { op: 'add_board', board: rail },
    ...topJoints.map((j): Op => ({ op: 'add_joint', joint: joinedLike(j) })),
    { op: 'add_opening', opening: { id: gapsId, name: 'Panels', kind: 'repeat_gaps', of: railId } },
    ...fillersOf(model, rect).map((f): Op => ({ op: 'set_placement', id: f.id, place: { ...f.place, opening: gapsId } })),
    { op: 'remove_opening', id: rect },
    ...(nums.mid_rails === undefined ? [] : [{ op: 'set_number', name: 'mid_rails', value: 1 } as Op]),
  ]
}

// The middle rails' − and +: one fewer or one more. One fewer than one removes the middle rail;
// one more on a door with none adds one.
export function stepMiddleRailsOps(model: Model, door: Door, dir: -1 | 1): Op[] {
  const mid = railOf(door, 'mid')
  if (!mid) return dir > 0 ? addMiddleRailOps(model, door) : []
  const count = door.nums.mid_rails ?? mid.ids.length
  if (dir < 0 && count <= 1) return removeMiddleRailOps(model, door)
  return [{ op: 'set_number', name: 'mid_rails', value: count + dir }]
}
