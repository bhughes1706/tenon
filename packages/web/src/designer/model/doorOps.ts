// The batches the designer screen sends for each door edit: "make the top rail a stub tenon",
// "cut the panels humid". (Dividing the door, and undividing it, are core's layout edits:
// rules/blocks, through useBlockEdit.) One edit = one batch = one undo step, and the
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
  SHOP_DEFAULTS,
  applyOps,
  faceFrameJointOf,
  findNumber,
  frameBlock,
  isFaceFrame,
  jointLayout,
  localAxisAlong,
  makeJointId,
  partNames,
  removeSplit,
  rowOf,
  sameInSections,
  setFaceFrameJoint,
  setSplitCount,
  spaceEvenly,
  splitSection,
  splitTenonOps,
} from '@tenon/core'
import type { Board, BoardPatch, IdMaker, Joint, JointInput, Model, MortiseTenonParams, Op, Section, ShopDefaults } from '@tenon/core'
import { rowHeld, setDividerIn } from './dividers.js'
import { railOf, splitOf } from './door.js'
import type { Door, DoorRail, JointKind, RailWhich } from './door.js'
import { inT } from './inches.js'

export type SizeKey = 'size.0' | 'size.1' | 'size.2' // piece width, height, thickness

const SIZE_KEYS: readonly string[] = ['size.0', 'size.1', 'size.2']

const boardById = (model: Model, id: string | null): Board | undefined =>
  id === null ? undefined : model.boards.find((b) => b.id === id)

// Every joint of a group: each board's two, low end then high end, in the group's order.
function groupJoints(model: Model, rail: DoorRail): Joint[] {
  const joints = rail.joints.flatMap((j) => [j.left, j.right]).map((id) => model.joints.find((j) => j.id === id))
  return joints.every((j): j is Joint => j !== undefined) ? joints : []
}

// Whether a joint cuts into one of the door's stiles: only those can go through.
const intoStile = (door: Door, j: Joint): boolean => j.a === door.stileL || j.a === door.stileR

// ── Numbers ─────────────────────────────────────────────────────────────────

// A number in the column: one of the piece's three sizes (set_piece_size keeps the other two),
// or a named number. `scope`: in a cabinet, the block the pick is in (useDesignerData's scope): the
// number is the one that block reads (core's findNumber), and the op names its owner, so a name
// several blocks have (a stile width) changes in that block only. A door on its own sends no block,
// as in build 1.
export function numberOps(model: Model, key: string | SizeKey, value: number, scope?: string): Op[] {
  const i = SIZE_KEYS.indexOf(key)
  if (i === -1) {
    const owner = scope === undefined ? undefined : findNumber(model, scope, key)?.block
    return [{ op: 'set_number', name: key, value, ...(owner ? { block: owner } : {}) }]
  }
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
// rails' tenons and double tenons have one; a divider (a middle rail, a mullion) and a stub don't. A loose tenon on the
// top or bottom rail keeps 'square' too: the engine cuts it no haunch, but sets its tenon where a
// haunched tenon's would be (jointLayout), 3 3/8″ wide on the pocket door's top rail, not 4 1/8″.
const haunchFor = (which: RailWhich, kind: JointKind): 'square' | 'none' =>
  which !== 'divider' && (kind === 'mt' || kind === 'twin' || kind === 'loose') ? 'square' : 'none'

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
  // A cabinet's door owns the numbers made for it (a pair's second door, its partner); a door on its
  // own makes them as build 1 did.
  const owner = (door.block.parent ?? null) === null ? {} : { block: door.block.shares ?? door.block.id }
  if (len === undefined && stile) {
    len = defaultTenonLen(stile.dims.w)
    ops.push({ op: 'set_number', name: 'tenon_len', value: len, label: 'Tenon length', group: 'Joints', ...owner })
  }
  if (t === undefined && stock) {
    t = Math.round((stock.dims.t / 3) * 16) / 16
    ops.push({ op: 'set_number', name: 'tenon_t', value: t, label: 'Tenon thickness', group: 'Joints', ...owner })
  }
  return { ops, len, t }
}

// The number a joint's tenon length follows once a tenon kind is chosen: the door's tenon length,
// except at a divider's end in anything but a stile (another divider, or a mullion's end in the top
// or bottom rail), which takes its split's shorter, blind divider tenon (div_tenon_<k>), as core made
// the split (split.ts): the ends of one board need not be alike. A split made with stub tenons or
// butt joints has none until a tenon is chosen, which makes it (`made`, from dividerTenon); the
// door's tenon length while there is still none (no end of it is short).
function depthNumber(door: Door, rail: DoorRail, j: Joint, made: string | null = null): string {
  if (rail.which !== 'divider' || door.partById[j.a]?.role === 'stile') return TENON_LINKS['params.depth']
  const tenon = splitOf(door, rail.key)?.tenon ?? made
  return tenon && (door.nums[tenon] !== undefined || tenon === made) ? tenon : TENON_LINKS['params.depth']
}

// R68: the divider tenon a divider group's split takes once a tenon with a length is chosen on it,
// when the split was made with stub tenons or butt joints and so has none: core's splitTenonOps, on
// the door as the batch's new tenon numbers leave it. No ops for any other group.
function dividerTenon(model: Model, door: Door, rail: DoorRail, numbers: Op[], shop: ShopDefaults): { ops: Op[]; name: string | null; value: number | null } {
  if (rail.which !== 'divider' || splitOf(door, rail.key)?.tenon) return { ops: [], name: null, value: null }
  const base = numbers.length > 0 ? applyOps(model, numbers).model : model
  const made = splitTenonOps(base, door.block.id, rail.key, shop)
  return { ops: made.ops, name: made.tenon, value: made.value }
}

// A group's joints made another kind: both ends of every board in it.
//   - Between mortise and tenon kinds: one update_joint per joint, setting twin, stub, loose and
//     the haunch. A kind that goes a tenon length deep links its joints to tenon_len and tenon_t
//     (made first if the door has none; a divider's end in anything but a stile, to its split's
//     divider tenon: depthNumber). The depth is left alone.
//   - A stub is as thick as the stile's groove is wide, which the engine takes only when the
//     joint has no thickness of its own (jointLayout): its thickness link is removed first (a
//     linked param can't be cleared), then its thickness cleared.
//   - To or from a butt joint: new joints with fresh ids in place of the old (the type can't be
//     changed in place), a mortise and tenon linked to the tenon numbers there are (a stub to
//     tenon_len only), each end's length the number depthNumber gives it.
//   - A tenon with a length on the dividers of a split made with stubs or butts first gives the
//     split its divider tenon (dividerTenon, R68), so the dividers' short ends take it: rails
//     either side of a mullion can't meet inside it.
//   - A tenon or double tenon into a stile goes through or stays blind as the rest of the door
//     does; into anything else (a mullion into a rail) it is blind.
// New numbers come first, so undo takes them away after whatever follows them.
export function jointKindOps(model: Model, door: Door, key: string, kind: JointKind, shop: ShopDefaults = SHOP_DEFAULTS): Op[] {
  const rail = railOf(door, key)
  // A face frame's joints are chosen for the whole face frame (faceFrameJointOps), not a rail's five.
  if (!rail || rail.kind === kind || isFaceFrame(door.block)) return []
  const joints = groupJoints(model, rail)
  if (joints.length === 0) return []
  const deep = DEEP.includes(kind)
  const through = doorThrough(door)
  const flagsOf = (j: Joint) => ({
    twin: kind === 'twin',
    stub: kind === 'stub',
    loose: kind === 'loose',
    haunch: haunchFor(rail.which, kind),
    ...(kind === 'mt' || kind === 'twin' ? { through: through && intoStile(door, j) } : {}),
  })
  const numbers = tenonNumbers(model, door, rail, deep)
  const divider = deep ? dividerTenon(model, door, rail, numbers.ops, shop) : { ops: [], name: null, value: null }
  const made = [...numbers.ops, ...divider.ops] // new numbers, and the block naming a new divider tenon, first

  if (kind === 'stub' && rail.kind !== 'butt') {
    const unlink: Op[] = joints
      .filter((j) => j.links?.['params.thickness'])
      .map((j) => ({ op: 'set_links', target: j.id, links: { 'params.thickness': null } }))
    const update: Op[] = joints.map((j) => {
      const own = j.type === 'mortise_tenon' && typeof j.params.thickness === 'number'
      return { op: 'update_joint', id: j.id, patch: { params: own ? { ...flagsOf(j), thickness: null } : flagsOf(j) } }
    })
    return [...unlink, ...update]
  }

  if (kind !== 'butt' && rail.kind !== 'butt') {
    const update: Op[] = joints.map((j) => ({ op: 'update_joint', id: j.id, patch: { params: flagsOf(j) } }))
    const links: Op[] = []
    if (deep) {
      for (const j of joints) {
        const wanted = { ...TENON_LINKS, 'params.depth': depthNumber(door, rail, j, divider.name) }
        const missing = Object.entries(wanted).filter(([path]) => !j.links?.[path])
        if (missing.length > 0) links.push({ op: 'set_links', target: j.id, links: Object.fromEntries(missing) })
      }
    }
    return [...made, ...update, ...links]
  }

  const fresh = (j: Joint): JointInput => {
    const base = { id: makeJointId(), a: j.a, b: j.b, enabled: j.enabled, generated: null }
    if (kind === 'butt') return { ...base, type: 'butt', params: ButtParamsSchema.parse({}), links: {} }
    const params: Record<string, unknown> = { ...flagsOf(j) }
    const links: Record<string, string> = {}
    if (numbers.len !== undefined) {
      const depth = depthNumber(door, rail, j, divider.name) // the door's tenon length, or the split's divider tenon
      params.depth = depth === TENON_LINKS['params.depth'] ? numbers.len : depth === divider.name ? divider.value : door.nums[depth]
      links['params.depth'] = depth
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
    ...made,
    ...joints.map((j): Op => ({ op: 'remove_joint', id: j.id })),
    ...joints.map((j): Op => ({ op: 'add_joint', joint: fresh(j) })),
  ]
}

// A face frame's joint (build 2a, Task 18; cabinets design §5.3): one choice for every joint of the
// face frame, its stiles, rails and dividers alike. Its card's words, and the choice its joints show
// (core's faceFrameJointOf).
export type FaceFrameJointKind = 'pocket_screws' | 'mt' | 'loose' | 'dowels'
export const FACE_FRAME_JOINTS: readonly { key: FaceFrameJointKind; label: string }[] = [
  { key: 'pocket_screws', label: 'Pocket screws' },
  { key: 'mt', label: 'Mortise and tenon' },
  { key: 'loose', label: 'Loose tenons' },
  { key: 'dowels', label: 'Dowels' },
]
export const faceFrameJoint = (model: Model, door: Door): FaceFrameJointKind | null =>
  door.block.type === 'frame' && isFaceFrame(door.block) ? faceFrameJointOf(model, door.block) : null

// Every joint of the face frame `door` reads made `joint` (core's setFaceFrameJoint, with its tenon
// numbers from How I build); [] for the joint it has, or a door that isn't a face frame.
export function faceFrameJointOps(model: Model, door: Door, joint: FaceFrameJointKind, shop: ShopDefaults, ids: IdMaker): Op[] {
  return faceFrameJoint(model, door) === null ? [] : setFaceFrameJoint(model, door.block.id, joint, shop, ids)
}

// Through or blind is the whole door's: through when any tenon or double-tenon rail goes
// through (throughOps sets them together). A door with no such rail is blind.
export function doorThrough(door: Door): boolean {
  return door.groups.some((r) => (r.kind === 'mt' || r.kind === 'twin') && r.through)
}

// Through or blind, for every tenon and double tenon into the stiles: a stub, a loose tenon and a
// butt joint have no through form, and a tenon into a rail stays blind. Blind also clears the flag
// a stub or loose tenon kept from when it was a through tenon (the engine ignores it there), so it
// can't come back with the tenon. Joints already that way are left out.
export function throughOps(model: Model, door: Door, on: boolean): Op[] {
  return door.groups
    .filter((r) => !on || r.kind === 'mt' || r.kind === 'twin')
    .flatMap((r) => groupJoints(model, r))
    .filter((j) => j.type === 'mortise_tenon' && (!on || intoStile(door, j)) && (j.params.through === true) !== on)
    .map((j) => ({ op: 'update_joint', id: j.id, patch: { params: { through: on } } }))
}

// Your own haunch width on both ends of the top or bottom rail; null goes back to the default.
export function haunchOps(door: Door, which: 'top' | 'bottom', len: number | null): Op[] {
  const rail = railOf(door, which)
  if (!rail) return []
  return rail.joints.flatMap((j) => [j.left, j.right]).map((id) => ({ op: 'update_joint', id, patch: { params: { haunch_len: len } } }))
}

// U, the width a haunch and its tenon share: the rail's width less the shoulder at its far edge,
// read from the engine's layout of the rail's left joint (the haunch band plus the tenon bands
// beside it, whatever the haunch's width). Null when the rail has no haunch.
function haunchU(model: Model, door: Door, which: 'top' | 'bottom'): number | null {
  const rail = railOf(door, which)
  const j = rail && model.joints.find((x) => x.id === rail.joints[0]?.left)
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

// The panel card's choices, on every panel of the door; on a slab door, the slab, which has strips
// and a grain but no grooves to cut for. Stock, cut-at and strips go in one update_board a panel;
// cut-at sends panel_fit whole, its linked groove values unchanged. One strip is one board (no
// glue-up). The grain is a quarter turn, sent alone, never with sizes: the engine refuses a turn
// together with swapped sizes. A panel that already has a choice is left out.
export type PanelPatch = { sawn?: 'flat' | 'quarter'; cut_at?: 'dry' | 'mid' | 'humid'; grain?: 'across' | 'updown'; strips?: number }

export function panelOps(model: Model, door: Door, patch: PanelPatch): Op[] {
  const ids = door.slab ? [door.slab] : door.panels
  const boards = ids.map((id) => boardById(model, id)).filter((b): b is Board => b !== undefined)
  const fields = boards.flatMap((b) => fieldOps(b, patch))
  const turns = boards.flatMap((b) => turnOps(b, patch))
  return [...fields, ...turns]
}

function fieldOps(panel: Board, patch: PanelPatch): Op[] {
  const fields: BoardPatch = {}
  if (patch.sawn !== undefined && patch.sawn !== panel.sawn) fields.sawn = patch.sawn
  if (patch.cut_at !== undefined && panel.panel_fit && patch.cut_at !== panel.panel_fit.cut_at) {
    fields.panel_fit = { ...panel.panel_fit, cut_at: patch.cut_at }
  }
  if (patch.strips !== undefined && patch.strips !== (panel.glue_up?.strips ?? 1)) {
    fields.glue_up =
      patch.strips > 1 ? { max_strip_width: panel.glue_up?.max_strip_width ?? DEFAULT_MAX_STRIP_WIDTH, strips: patch.strips } : null
  }
  return Object.keys(fields).length > 0 ? [{ op: 'update_board', id: panel.id, patch: fields }] : []
}

function turnOps(panel: Board, patch: PanelPatch): Op[] {
  const rot = patch.grain === undefined ? null : grainTurn(panel, patch.grain)
  return rot ? [{ op: 'update_board', id: panel.id, patch: { transform: { pos: [...panel.transform.pos], rot } } }] : []
}

// The most strips a panel or slab can be glued from.
export const MAX_STRIPS = 12

// One strip fewer or more than `from` has (a panel, or the slab; the slab or the first panel when
// left out), within 1…MAX_STRIPS: nothing at either end.
export function stepStripsOps(model: Model, door: Door, dir: -1 | 1, from: string | null = door.slab ?? door.panels[0] ?? null): Op[] {
  const next = (boardById(model, from)?.glue_up?.strips ?? 1) + dir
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

// A part named by hand (R28): its board's name, and its id in the block's `renamed`, so the layout
// edits that rename the door's parts (core's names) leave Brian's name alone. A copy's name is its
// source's to give; a mirror (the right stile) has a name of its own, like any part. Both in one
// batch, so it is one undo step. The name is trimmed; [] for none, or the one the part has, or a
// part no board of the door has; the block is only told of a part it names itself.
export function renameOps(model: Model, door: Door, partId: string, name: string): Op[] {
  const part = door.partById[partId]
  const id = part?.copyOf ?? part?.id
  const text = name.trim()
  const board = id ? model.boards.find((b) => b.id === id) : undefined
  if (!board || !text || board.name === text) return []
  const ops: Op[] = [{ op: 'update_board', id: board.id, patch: { name: text } }]
  const { block } = door
  if (board.id in partNames(model, block) && !block.renamed.includes(board.id)) {
    ops.push({ op: 'set_block', block: { ...block, renamed: [...block.renamed, board.id] } })
  }
  return ops
}

// ── Middle rails ────────────────────────────────────────────────────────────
// The door's middle rails are the rails its root section is split by: the numbers column's
// "Middle rails" counts them. Changing the count is core's layout edits (rules/blocks).

// The door's frame: the frame block `blockId` (the door's, door.ts `door.block.id`), else the model's
// first frame door in no other block (core's frameBlock: build 1's one door). Null for a slab door.
const frameOf = (model: Model, blockId: string | undefined) => frameBlock(model, blockId)

// How many middle rails the door has: the root row's, through the splits nested in it (core's rowOf:
// a divider set at a position is a split of its own, and the dividers either side of it are nested in
// its sections, so the door still reads as one row); null when it has none (a root filled, or split
// by mullions). A row of n + 1 sections has n dividers. `blockId`: the door's block (see frameOf).
export function midRailCount(model: Model, blockId?: string): number | null {
  const root = frameOf(model, blockId)?.root
  return root?.split?.dir === 'rails' ? rowOf(root).length - 1 : null
}

// The door with `count` middle rails: the root split's count changed (0 takes the split away), or
// a filled root split by `count` rails. [] when there is nothing to change, or nothing to count: a
// root split by mullions that can't take rails (below), or a row that isn't one plain even split
// (rowHeld: rails set at their own heights, spaced by their openings, or in more than one split: core
// counts only evenly spaced rails anew, and the column offers no count to change then). `blockId`: the
// door's block (see frameOf).
//
// A door keeps its mullions (doorMullionCount) as its middle rails change, all in the one batch: a
// panel the new rails make gets the mullions the others have (sameInSiblings), no middle rails leaves
// them running from the top rail to the bottom rail, and rails on a door whose mullions run full
// height run through, the mullions then in every panel between them. That last only while each of
// those panels is one panel: the panels come out and are made again. A face frame's openings are no
// door's panels: its rails change as they always have.
export function midRailsOps(model: Model, count: number, shop: ShopDefaults, ids: IdMaker, blockId?: string): Op[] {
  const block = frameOf(model, blockId)
  if (!block || !Number.isInteger(count) || count < 0) return []
  const { root } = block
  const mullions = isFaceFrame(block) ? 0 : (doorMullionCount(model, block.id) ?? 0)
  if (root.split?.dir === 'mullions') {
    if (count === 0 || mullions === 0 || !rowOf(root).every((s) => s.fill)) return []
    return chain(model, [
      (m) => removeSplit(m, block.id, root.id, shop, ids),
      (m) => splitSection(m, block.id, root.id, 'rails', count, shop, ids),
      (m) => doorMullionsOps(m, mullions, shop, ids, block.id),
    ])
  }
  if (!root.split) return count > 0 ? splitSection(model, block.id, root.id, 'rails', count, shop, ids) : []
  if (rowHeld(root) !== null) return []
  const rails = setSplitCount(model, block.id, root.id, count, shop, ids)
  if (mullions === 0 || rails.length === 0) return rails
  if (count === 0) return chain(model, [() => rails, (m) => splitSection(m, block.id, root.id, 'mullions', mullions, shop, ids)])
  // More rails: the panels they make get the mullions of the lowest, which an even split keeps.
  if (count < rowOf(root).length) return rails
  const first = doorRows(root)[0].id
  const panels = (m: Model): string[] => doorRows(frameOf(m, block.id)?.root ?? root).map((s) => s.id)
  return chain(model, [() => rails, (m) => sameInSections(m, block.id, first, panels(m), shop, ids)])
}

// Whether "Add one" on the Middle rails row can: a door of one panel, or a door whose mullions run
// full height with one panel either side of each (midRailsOps).
export function midRailsCanStart(model: Model, blockId?: string): boolean {
  const block = frameOf(model, blockId)
  if (!block) return false
  const { root } = block
  if (root.fill) return true
  return !isFaceFrame(block) && root.split?.dir === 'mullions' && rowMullions(root) !== null && rowOf(root).every((s) => s.fill !== null)
}

// Edits made one after another, each on the model the ones before it leave, sent as one batch (one
// undo step). [] when any of them gives nothing: the whole edit is refused, not half made.
function chain(model: Model, steps: ((m: Model) => Op[])[]): Op[] {
  const ops: Op[] = []
  let m = model
  for (const step of steps) {
    const made = step(m)
    if (made.length === 0) return []
    ops.push(...made)
    m = applyOps(m, made).model
  }
  return ops
}

// ── Mullions across the whole door ──────────────────────────────────────────
// The numbers column's "Mullions" (Brian, 2026-12-18: "you add mullions for the entire door"). On a
// door with middle rails the rails run through, and every panel between them holds the same
// mullions, evenly spaced, so they line up across the door; on a door without, the mullions run from
// the top rail to the bottom rail. Dividing one panel on its own stays on that panel's card.

// A row's mullions: none for one panel; the dividers of a plain even split by mullions; null for a
// row divided some other way (a rail of its own, a mullion set at a place, spaced by its openings).
function rowMullions(row: Section): number | null {
  if (row.fill) return 0
  const split = row.split
  const plain = split?.dir === 'mullions' && split.spacing.kind === 'even' && rowOf(row).length - 1 === split.dividers.length
  return plain ? split.dividers.length : null
}

// The door's rows, low first: the panels between rails that run across the whole door, the middle
// rails and any rail split of one of their panels (the six-panel door's frieze rail is its own split
// in the panel above the lock rail), else the root itself.
const doorRows = (section: Section): Section[] =>
  section.split?.dir === 'rails' ? section.split.sections.flatMap(doorRows) : [section]

// How many mullions every panel of the door has; null when they differ from panel to panel, when one
// is divided some other way (rowMullions), or for no frame door (a slab, a face frame). `blockId`: the
// door's block (see frameOf).
export function doorMullionCount(model: Model, blockId?: string): number | null {
  const block = frameOf(model, blockId)
  if (!block || isFaceFrame(block)) return null
  const counts = doorRows(block.root).map(rowMullions)
  return counts.every((c) => c !== null && c === counts[0]) ? counts[0] : null
}

// The door with `count` mullions in every panel, one batch: a door of one panel split by them (they
// run full height), one whose mullions run full height given `count` of them (0 takes them away),
// and a door with middle rails given them in every panel between its rails: from none, its lowest
// panel split and the others made the same (sameInSiblings: one mullion width for every row), else
// each row's count changed in turn (setSplitCount). [] when there is nothing to change: the count it
// has, not a whole number, or a door whose count is null (doorMullionCount). `blockId`: the door's
// block (see frameOf).
export function doorMullionsOps(model: Model, count: number, shop: ShopDefaults, ids: IdMaker, blockId?: string): Op[] {
  const block = frameOf(model, blockId)
  const now = doorMullionCount(model, blockId)
  if (!block || now === null || !Number.isInteger(count) || count < 0 || count === now) return []
  const { root } = block
  if (root.split?.dir !== 'rails') {
    return root.split ? setSplitCount(model, block.id, root.id, count, shop, ids) : splitSection(model, block.id, root.id, 'mullions', count, shop, ids)
  }
  const rows = doorRows(root).map((s) => s.id)
  if (now === 0) {
    return chain(model, [
      (m) => splitSection(m, block.id, rows[0], 'mullions', count, shop, ids),
      (m) => sameInSections(m, block.id, rows[0], rows.slice(1), shop, ids),
    ])
  }
  return chain(
    model,
    rows.map((row) => (m: Model) => setSplitCount(m, block.id, row, count, shop, ids)),
  )
}

// The door's middle rails spaced evenly again, one step: the first divider of the root row at a set
// position (a lock rail), core's spaceEvenly on it, which flattens what it can of the row (the rails
// either side of it, and upward) into one even split. Asked again, it takes the next one, until the row
// is one even split. [] when no divider of the root row is set. `blockId`: the door's block (see frameOf).
export function evenRailsOps(model: Model, blockId?: string): Op[] {
  const block = frameOf(model, blockId)
  const split = block?.root.split
  const set = split?.dir === 'rails' ? setDividerIn(split) : null
  return block && set ? spaceEvenly(model, block.id, set) : []
}
