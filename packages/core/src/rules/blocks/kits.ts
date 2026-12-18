// What a block's sections are made of (build 2a, Task 10; cabinets design §5.2–5.4): each block whose
// sections split (a door's frame, a face frame, a case) has a kit, which the section edits (split.ts,
// arrange.ts) ask for what is the block's own: the bounds of its root section, the number a new
// split's dividers follow, a divider and its joints, and what a new section holds when there is
// nothing to copy. What a section holds (its fill) is made, taken out and moved through its kind's
// hooks, registered here for a panel, glass, an open opening and adjustable shelves, and by the edits
// that put blocks in a face frame's openings (Tasks 11 and 12) for theirs.
//   - A door (a frame, use `door`; build 1, door design §5.3–5.5): middle rails and mullions in the
//     door's wood, through its thickness, grooved for the panels either side, joined as the door's own
//     joinery (its middle rails', else its top rail's, with no haunch); an end into a stile takes the
//     door's tenon numbers, one into another divider (or a mullion's into the top or bottom rail) the
//     split's short divider tenon, blind. A new section gets a panel.
//   - A face frame (a frame, use `face_frame`; §5.3): middle rails and mullions in the frame's wood,
//     through the face frame block, ungrooved, joined as its rails are to its stiles; a tenoned
//     divider's short ends take its split's divider tenon. A new section copies the fill it splits.
//   - A case (§5.2): fixed shelves (rails) and partitions (mullions) in the case stock, as thick as
//     the case's sides, from the back's front face to the case's front, housed as the case's joint
//     says. A new section copies the fill it splits: open, or adjustable shelves.
// setShelves fills a case's section with adjustable shelves, and setOpeningSize sets an opening's
// size along its row by setting the divider beside it.

import type { Board } from '../../board.js'
import { worldAABB } from '../../geometry/aabb.js'
import { MortiseTenonParamsSchema, type Joint } from '../../joint.js'
import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { mullionWidthRule, type ShopDefaults } from '../../shop.js'
import { boxesOf } from '../blockBoxes.js'
import { divideLayout, isDivideProblem } from '../divide.js'
import type { NumberRule } from '../numberRules.js'
import type { AxisRule, Spacing } from '../schema.js'
import { sizeFromNumbers } from '../scope.js'
import { positionDivider, setApart, setSplitSpacing, standing } from './arrange.js'
import { LAID, STANDING, caseJoint, faceFrameJoint, faceFrameJointOf, isTenoned } from './case.js'
import { registerFill, registeredFill } from './fillRegistry.js'
import {
  FLAT,
  UPRIGHT,
  boardInput,
  face,
  glueUp,
  groove,
  partRoles,
  randomIds,
  rectOpening,
  replaceSection,
  rowOf,
  span,
  startSize,
  through,
  type BoardInput,
  type IdMaker,
  type JointInput,
  type SectionBounds,
  type SectionPlace,
} from './frame.js'
import { withNames } from './names.js'
import type { Block, CaseBlock, Fill, FrameBlock, Section, Split } from './schema.js'
import {
  acrossBounds,
  alongBounds,
  endsOf,
  hasNumber,
  keptNames,
  makeNumber,
  numberValue,
  ownsNumber,
  sectionsIn,
  shortTenon,
  withWords,
  type Door,
  type End,
  type Num,
} from './split.js'
import { blockById, fillBoards, isFaceFrame, rootBounds, sectionPlaces } from './tree.js'

type Dir = Split['dir']
const EVEN: Spacing = { kind: 'even' }

// ── Kits and fill hooks ──────────────────────────────────────────────────────

// A block laid out for an edit (split.ts Door: its boards and sections at hand), with its kit.
export type Laid = Door & { block: FrameBlock | CaseBlock; kit: SectionKit }
export type FrameLaid = Laid & { block: FrameBlock }
export type CaseLaid = Laid & { block: CaseBlock }
export const onFrame = (laid: Laid): laid is FrameLaid => laid.block.type === 'frame'
const onCase = (laid: Laid): laid is CaseLaid => laid.block.type === 'case'

// The room a new fill is made for: its opening's size [across, up] as the rules will make it, and
// whether its template is a kept section's fill of that size (split.ts keptLike), to be copied as it
// is (a panel's turn and strips) rather than made for its size.
export type Room = { size: [number, number]; same: boolean }

// What a fill kind does when a section is made, cleared, or moved to a new neighbour:
//   - fillNew: a new section's fill in `opening` (its id; fillNew makes it), between `bounds`, like
//     `template` (a fill of this kind, or null: nothing to copy);
//   - clear: the ops that take out what the fill holds (its boards, its blocks), before its opening;
//   - move: when the fill's opening is replaced by `toOpening` (split.ts moveSection), what else
//     anchors to its old one, set against the new (the boards a fill names are set there already).
export type FillHooks = {
  fillNew(laid: Laid, template: Fill | null, bounds: SectionBounds, opening: string, room: Room): { ops: Op[]; fill: Fill }
  clear(laid: Laid, fill: Fill): Op[]
  move(laid: Laid, fill: Fill, toOpening: string): Op[]
}

// A block's kit:
//   - rootBounds: the four parts its root section lies between;
//   - widthNumber: the number a new split's dividers follow across their thickness, made where the
//     block lacks it, taking `k` (split.ts freeK);
//   - tenonNumber: the split's short divider tenon, where its joints need one; null where not;
//   - divider: a divider (`rule` places it across its split; `width` its thickness) with its id, and
//     its joints: a growing split's (place.section split already) copy its first divider's, a new
//     split's are the block's (`tenon`: the split's tenon number, for its short ends);
//   - copies: the fills a new section copies (split.ts fillSection); emptyFill: what it holds with
//     nothing to copy.
export type SectionKit = {
  rootBounds(block: FrameBlock | CaseBlock): SectionBounds
  widthNumber(laid: Laid, place: SectionPlace, dir: Dir, k: number): Num
  tenonNumber(laid: Laid, place: SectionPlace, dir: Dir, k: number): Num | null
  divider(laid: Laid, place: SectionPlace, dir: Dir, width: Num, rule: AxisRule, tenon: string | null): Made
  copies: readonly Fill['kind'][]
  emptyFill: Fill['kind']
}
type Made = { board: BoardInput & { id: string }; joints: JointInput[] }

// Fill kind `kind` is made, cleared and moved by `hooks` (Tasks 11 and 12 register theirs). The
// registry is a module of its own (fillRegistry.ts), ready before any module that registers a kind
// runs, however they load.
export { registerFill }

// A fill kind's hooks; one not registered yet holds only its boards, and a new section of its kind
// holds what its block's holds with nothing to copy. A kind that holds blocks (a door, a pair, a
// drawer, a fixed front) has hooks of its own: with none registered it throws, a programming error,
// rather than leave its blocks behind.
const HOLDS_BLOCKS: readonly Fill['kind'][] = ['door', 'pair', 'drawer', 'fixed']
export function hooksOf(kind: Fill['kind']): FillHooks {
  const hooks = registeredFill(kind)
  if (hooks) return hooks
  if (HOLDS_BLOCKS.includes(kind)) throw new Error(`no fill hook for ${kind}`)
  return PLAIN
}

const clearBoards = (_laid: Laid, fill: Fill): Op[] => fillBoards(fill).map((id): Op => ({ op: 'remove_board', id }))
const PLAIN: FillHooks = {
  fillNew: (laid, _template, bounds, opening, room) => {
    const empty = registeredFill(laid.kit.emptyFill) ?? OPEN
    return empty.fillNew(laid, null, bounds, opening, room)
  },
  clear: clearBoards,
  move: () => [],
}

// The block's kit: a case's, a face frame's, else a door's (a stored frame has no `use`: tree.ts).
export function kitOf(block: Block): SectionKit {
  if (block.type === 'case') return CASE_KIT
  return isFaceFrame(block) ? FACE_FRAME_KIT : DOOR_KIT
}

// The frame or case block `blockId` of the model, laid out with its boards, its sections and its kit;
// null when there is no such block, or it lacks a part its root section lies between (a block the
// edits can't find their way around).
export function openBlock(model: Model, blockId: string, shop: ShopDefaults, ids: IdMaker): Laid | null {
  const block = blockById(model, blockId)
  if (!block || (block.type !== 'frame' && block.type !== 'case')) return null
  const kit = kitOf(block)
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  if (!Object.values(kit.rootBounds(block)).every((id) => boards.has(id))) return null
  return { model, block, shop, ids, boards, places: sectionPlaces(block), kit }
}

// A growing split's new divider `id` (place.section is split already) is joined as the split's first
// divider is, each joint into one of its ends copied with a fresh id: its joint choice, as it stands.
function jointedAsFirst(laid: Laid, place: SectionPlace, id: string): JointInput[] {
  const split = place.section.split!
  const ends = alongBounds(place.bounds, split.dir)
  return laid.model.joints
    .filter((j) => !j.generated && j.b === split.dividers[0] && ends.includes(j.a))
    .map((j) => ({ ...j, id: laid.ids('jnt_'), b: id }))
}

const follow = (n: string): NumberRule => ({ expr: { n }, round: 'none' })

// ── The door's kit ───────────────────────────────────────────────────────────

// The width a new split's dividers share (door design §5.3). The root's rails use the door's
// middle rail width, made following the stile's when it has none; other rails get their own,
// following the middle rail width (or the stile's); mullions their own, from How I build.
function splitWidth(door: Laid, place: SectionPlace, dir: Dir, k: number): Num {
  const { model } = door
  const words = place.words.join(', ')
  if (dir === 'mullions') {
    return makeNumber(door, `div_w_${k}`, mullionWidthRule(door.shop), withWords('Mullion width', words), 'Frame', 'how_i_build')
  }
  const mid = ownsNumber(model, door.block.id, 'mid_rail_w')
  if (!place.parent) {
    if (mid) return { name: 'mid_rail_w', value: numberValue(model, door.block.id, 'mid_rail_w'), make: null }
    return makeNumber(door, 'mid_rail_w', follow('stile_w'), 'Middle rail width', 'Frame', 'block')
  }
  return makeNumber(door, `div_w_${k}`, follow(mid ? 'mid_rail_w' : 'stile_w'), withWords('Middle rail width', words), 'Frame', 'piece')
}

// The joint the door's new dividers copy: one of its middle rails', else its top rail's (door
// design §5.4); null when it has neither.
function doorJoint(door: FrameLaid): Joint | null {
  const rails = new Set([...partRoles(door.block)].flatMap(([id, r]) => (r.role === 'divider' && r.dir === 'rails' ? [id] : [])))
  const own = door.model.joints.filter((j) => !j.generated)
  return own.find((j) => rails.has(j.b)) ?? own.find((j) => j.b === door.block.parts.rail_top) ?? null
}

// A tenon with a length of its own: a mortise and tenon that isn't a stub (a loose tenon has one).
const hasTenonLength = (j: Joint): boolean => j.type === 'mortise_tenon' && !j.params.stub

// Whether the door's tenons go through the stiles: as its top rail's do.
function doorThrough(door: FrameLaid): boolean | undefined {
  const top = door.model.joints.find((j) => !j.generated && j.b === door.block.parts.rail_top && j.type === 'mortise_tenon')
  return top?.type === 'mortise_tenon' ? top.params.through : undefined
}

// The joint at one end of a divider, copied from `template` with no haunch and single, its
// shoulders square (a step is for a glass corner: shoulderOps): into a stile it takes the door's
// tenon numbers and goes through as the door's do, doubled on a wide rail; into a divider it takes
// the split's divider tenon length and is blind. A stub or a butt stays as it is at both ends.
function endJoint(door: FrameLaid, template: Joint, id: string, end: End, divider: string, opts: { tenon: string | null; twin: boolean }): JointInput {
  if (template.type !== 'mortise_tenon') {
    return { ...template, id, a: end.into, b: divider, enabled: true, links: { ...template.links }, generated: null }
  }
  const { haunch: _haunch, twin: _twin, through: _through, step: _step, step_face: _face, ...params } = template.params
  const links: Record<string, string> = {}
  // The door's own tenon numbers where it has them (the split's tenon is made in the same batch).
  const link = (path: string, name: string) => {
    if (hasNumber(door.model, door.block.id, name)) links[path] = name
  }
  const out: Record<string, unknown> = { ...params, haunch: 'none' }
  if (hasTenonLength(template)) {
    if (end.short) {
      out.through = false
      if (opts.tenon) links['params.depth'] = opts.tenon
      else link('params.depth', 'tenon_len')
    } else {
      const through = doorThrough(door)
      if (through !== undefined) out.through = through
      if (opts.twin) out.twin = true
      link('params.depth', 'tenon_len')
    }
    link('params.thickness', 'tenon_t')
  }
  return { id, type: 'mortise_tenon', a: end.into, b: divider, enabled: true, links, generated: null, params: MortiseTenonParamsSchema.parse(out) }
}

// The split's divider tenon length, div_tenon_<k>, when one of its ends is short and the door's joint
// has a tenon length (R5): the tenon length, or less where the parts it enters are narrow.
function splitTenon(door: FrameLaid, place: SectionPlace, dir: Dir, k: number): Num | null {
  const template = doorJoint(door)
  if (!template || !hasTenonLength(template)) return null
  return shortTenon(door, endsOf(door, place.bounds, dir), k, place.words.join(', '))
}

// The door's panel groove, as a new part is grooved: its depth and its width each the door's number,
// followed (linked), where the door has it; else as the left stile's groove is cut, followed by no
// number. A door saved before the layouts may have lost groove_d and groove_w (the old connector could
// remove them) and still converts: a part put in it is grooved as the door is, rather than linked to
// numbers it doesn't have (R66). Null when the door has neither: a door with no groove.
type DoorGroove = { depth: number; width: number; links: { depth: string | null; width: string | null } }
function doorGroove(door: FrameLaid): DoorGroove | null {
  const cut = door.boards.get(door.block.parts.stile_l)?.edge_grooves[0]
  const size = (name: string, own: number | undefined): [number, string | null] =>
    hasNumber(door.model, door.block.id, name) ? [numberValue(door.model, door.block.id, name), name] : [own ?? NaN, null]
  const [depth, d] = size('groove_d', cut?.depth)
  const [width, w] = size('groove_w', cut?.width)
  return Number.isFinite(depth) && Number.isFinite(width) ? { depth, width, links: { depth: d, width: w } } : null
}

// The links a groove's (or a panel fit's) depth and width take from the door's groove: `paths` names
// the two fields; a size the door has no number for follows none.
function grooveLinks(g: DoorGroove | null, paths: { depth: string; width: string }): Record<string, string> {
  const links: Record<string, string> = {}
  if (g?.links.depth) links[paths.depth] = g.links.depth
  if (g?.links.width) links[paths.width] = g.links.width
  return links
}

// A frame's thickness, as a part through it starts: its block's box from the numbers (the piece's
// for a door that is the piece), else its left stile's. The rules size the part to the box.
function frameThickness(door: FrameLaid): number {
  const t = sizeFromNumbers(door.model, door.block.id, 2)
  return Number.isFinite(t) ? t : (door.boards.get(door.block.parts.stile_l)?.dims.t ?? NaN)
}

// A frame's divider: the frame's species, its grain along its length; as wide as the split's width
// number, spanning the section along its length and placed across it by `across`; through the
// frame's thickness (its block's box); grooved on both long edges for the panels either side when
// the frame has a groove `g` (a door's; a face frame's dividers are ungrooved).
function dividerBoard(door: FrameLaid, id: string, dir: Dir, bounds: SectionBounds, across: AxisRule, width: Num, g: DoorGroove | null): BoardInput {
  const rails = dir === 'rails'
  const [lo, hi] = alongBounds(bounds, dir)
  const along = span(face(lo, 'max'), face(hi, 'min'))
  const stile = door.boards.get(door.block.parts.stile_l)!
  const edge = (i: number) => grooveLinks(g, { depth: `edge_grooves.${i}.depth`, width: `edge_grooves.${i}.width` })
  return boardInput({
    id,
    name: rails ? 'Middle rail' : 'Mullion',
    species: stile.species,
    grain: stile.grain,
    dims: { l: 1, w: startSize(width.value), t: startSize(frameThickness(door)) },
    transform: { pos: [0, 0, 0], rot: rails ? FLAT : UPRIGHT },
    edge_grooves: g ? [groove(door.ids('egv_'), 'top', g.depth, g.width), groove(door.ids('egv_'), 'bottom', g.depth, g.width)] : [],
    place: { kind: 'axes', x: rails ? along : across, y: rails ? across : along, z: through(door.block.id) },
    links: { 'dims.w': width.name, ...(g ? { ...edge(0), ...edge(1) } : {}) },
  })
}

// A door's divider, joined as the door's own joinery (endJoint), doubled on a wide rail.
function doorDivider(laid: Laid, place: SectionPlace, dir: Dir, width: Num, rule: AxisRule, tenon: string | null): Made {
  const door = laid as FrameLaid
  const id = laid.ids('brd_')
  const board = { ...dividerBoard(door, id, dir, place.bounds, rule, width, doorGroove(door)), id }
  if (place.section.split) return { board, joints: jointedAsFirst(laid, place, id) }
  const template = doorJoint(door)
  if (!template) return { board, joints: [] }
  const twin = dir === 'rails' && width.value > laid.shop.joints.double_tenon_over
  const joints = endsOf(door, place.bounds, dir).map((end) => endJoint(door, template, laid.ids('jnt_'), end, id, { tenon, twin }))
  return { board, joints }
}

// The panel a new section's panels copy: the first in `within`, else the first in the door; null
// when the door has none (all glass).
export function panelTemplate(door: FrameLaid, within: Section): Board | null {
  for (const s of [...sectionsIn(within), ...sectionsIn(door.block.root)]) {
    const b = s.fill?.kind === 'panel' ? door.boards.get(s.fill.board) : undefined
    if (b) return b
  }
  return null
}

// A panel filling `opening`, `across` × `up`: the template's kind, species, stock, fit and links,
// else the door's panel numbers; its grain along its longer side, glued up for its own width (R13).
// Made `like` a kept panel of its size (R41b), it is that panel's copy instead: its turn, so its
// grain runs as that one's, and its strips.
function panelBoard(
  door: FrameLaid,
  template: Board | null,
  id: string,
  opening: string,
  [across, up]: [number, number],
  like: Board | null = null,
): BoardInput {
  if (like) template = like
  const upright = like ? Math.abs(like.transform.rot[2]) % 180 === 90 : up >= across
  const n = (name: string) => startSize(numberValue(door.model, door.block.id, name))
  const stile = door.boards.get(door.block.parts.stile_l)!
  const g = doorGroove(door) // for a panel that copies none
  const own = template && {
    kind: template.kind,
    species: template.species,
    sawn: template.sawn,
    t: template.dims.t,
    panel_fit: template.panel_fit && { ...template.panel_fit },
    links: Object.fromEntries(Object.entries(template.links).filter(([path]) => !path.startsWith('place.'))),
  }
  return boardInput({
    id,
    name: 'Panel',
    kind: own?.kind ?? 'panel',
    species: own?.species ?? stile.species,
    sawn: own?.sawn ?? 'flat',
    ...(like ? { grain: like.grain } : {}),
    dims: { l: startSize(upright ? up : across), w: startSize(upright ? across : up), t: own?.t ?? n('panel_t') },
    transform: { pos: [0, 0, 0], rot: like ? [...like.transform.rot] : upright ? UPRIGHT : FLAT },
    panel_fit: own ? own.panel_fit : g && { groove_depth: startSize(g.depth), cut_at: door.shop.doors.panel_cut_at, groove_width: startSize(g.width) },
    glue_up: like ? like.glue_up && { ...like.glue_up } : glueUp(Math.min(across, up)),
    place: { kind: 'fills', opening, fit: 'groove' },
    links: own?.links ?? { 'dims.t': 'panel_t', ...grooveLinks(g, { depth: 'panel_fit.groove_depth', width: 'panel_fit.groove_width' }) },
  })
}

// A panel: its opening, and a panel filling it like the template's panel (else the door's first, as
// panelTemplate finds it), a copy of it when it is a kept panel of its size.
const PANEL: FillHooks = {
  fillNew: (laid, template, bounds, opening, room) => {
    const door = laid as FrameLaid
    const own = template?.kind === 'panel' ? (laid.boards.get(template.board) ?? null) : null
    const panel = laid.ids('brd_')
    return {
      ops: [
        { op: 'add_opening', opening: rectOpening(opening, bounds) },
        { op: 'add_board', board: panelBoard(door, own ?? panelTemplate(door, door.block.root), panel, opening, room.size, room.same ? own : null) },
      ],
      fill: { kind: 'panel', board: panel, opening },
    }
  },
  clear: clearBoards,
  move: () => [],
}

// Glass and its stops (fill.ts sets them): a new section never copies glass (it gets a panel; Task
// 9's edit sets glass again), so it is made as a section with nothing to copy.
const GLASS: FillHooks = { ...PLAIN }

const DOOR_KIT: SectionKit = {
  rootBounds,
  widthNumber: splitWidth,
  tenonNumber: (laid, place, dir, k) => splitTenon(laid as FrameLaid, place, dir, k),
  divider: doorDivider,
  copies: ['panel'],
  emptyFill: 'panel',
}

// ── The face frame's kit ─────────────────────────────────────────────────────

// The width a new split's dividers share (§5.3): the root's rails the face frame's middle rail width,
// made following its stile width when it has none; other rails their own, following the middle rail
// width (or the stile's); mullions their own, following the stile width.
function faceFrameWidth(laid: Laid, place: SectionPlace, dir: Dir, k: number): Num {
  const { model } = laid
  const words = place.words.join(', ')
  if (dir === 'mullions') return makeNumber(laid, `div_w_${k}`, follow('stile_w'), withWords('Mullion width', words), 'Frame', 'block')
  const mid = ownsNumber(model, laid.block.id, 'mid_rail_w')
  if (!place.parent) {
    if (mid) return { name: 'mid_rail_w', value: numberValue(model, laid.block.id, 'mid_rail_w'), make: null }
    return makeNumber(laid, 'mid_rail_w', follow('stile_w'), 'Middle rail width', 'Frame', 'block')
  }
  return makeNumber(laid, `div_w_${k}`, follow(mid ? 'mid_rail_w' : 'stile_w'), withWords('Middle rail width', words), 'Frame', 'block')
}

// A face frame's divider: ungrooved, joined at each end as its rails are to its stiles
// (faceFrameJoint), a tenon's length its split's divider tenon at a short end.
function faceFrameDivider(laid: Laid, place: SectionPlace, dir: Dir, width: Num, rule: AxisRule, tenon: string | null): Made {
  const ff = laid as FrameLaid
  const id = laid.ids('brd_')
  const board = { ...dividerBoard(ff, id, dir, place.bounds, rule, width, null), id }
  if (place.section.split) return { board, joints: jointedAsFirst(laid, place, id) }
  const choice = faceFrameJointOf(laid.model, ff.block)
  const joints = endsOf(ff, place.bounds, dir).map((end) =>
    faceFrameJoint(choice, end.into, id, end.short && tenon ? tenon : 'tenon_len', laid.ids('jnt_')),
  )
  return { board, joints }
}

const FACE_FRAME_KIT: SectionKit = {
  rootBounds,
  widthNumber: faceFrameWidth,
  tenonNumber: (laid, place, dir, k) => {
    const ff = laid as FrameLaid
    if (!isTenoned(faceFrameJointOf(laid.model, ff.block))) return null
    return shortTenon(ff, endsOf(ff, place.bounds, dir), k, place.words.join(', '))
  },
  divider: faceFrameDivider,
  copies: ['open', 'door', 'pair', 'drawer', 'fixed'],
  emptyFill: 'open',
}

// An open opening: a rect opening between the section's bounds, holding nothing; named "Interior" in
// a case, "Opening" in a face frame (case.ts makeCabinetOps).
const OPEN: FillHooks = {
  fillNew: (laid, _template, bounds, opening) => ({
    ops: [{ op: 'add_opening', opening: { ...rectOpening(opening, bounds), name: onCase(laid) ? 'Interior' : 'Opening' } }],
    fill: { kind: 'open', opening },
  }),
  clear: clearBoards,
  move: () => [],
}

// ── The case's kit ───────────────────────────────────────────────────────────

// The thickness a new split's dividers share (§5.2): their own, following the case's stock.
function caseWidth(laid: Laid, place: SectionPlace, dir: Dir, k: number): Num {
  const text = dir === 'rails' ? 'Shelf thickness' : 'Partition thickness'
  return makeNumber(laid, `div_w_${k}`, follow('case_t'), withWords(text, place.words.join(', ')), 'Case', 'block')
}

// Where a case's part runs front to back, and how deep it starts: from the back's front face (the
// case's back with none) to the case's front, less `setback` there.
function caseDepth(laid: CaseLaid, setback = 0): { z: AxisRule; size: number } {
  const c = laid.block
  const back = c.parts.back ? laid.boards.get(c.parts.back) : undefined
  const z: AxisRule = { rule: 'span', from: back ? face(back.id, 'max') : face(c.id, 'min'), to: face(c.id, 'max'), extend: [0, -setback] }
  return { z, size: sizeFromNumbers(laid.model, c.id, 2) - (back?.dims.t ?? 0) - setback }
}

// A case's divider: a fixed "Shelf" laid flat between its section's left and right bounds, or a
// "Partition" standing between its bottom and top, as thick as the split's width number and as deep
// as the case inside its back; in the case stock (its left side's); each end housed in what it meets
// as the case's joint says (caseJoint: a housing for a dado, rabbet or dovetails away from a side's
// end).
function caseDivider(laid: Laid, place: SectionPlace, dir: Dir, width: Num, rule: AxisRule): Made {
  const k = laid as CaseLaid
  const c = k.block
  const id = laid.ids('brd_')
  const rails = dir === 'rails'
  const [lo, hi] = alongBounds(place.bounds, dir)
  const along = span(face(lo, 'max'), face(hi, 'min'))
  const ends = sideways(laid, place.bounds)
  const deep = caseDepth(k)
  const board = {
    ...boardInput({
      id,
      name: rails ? 'Shelf' : 'Partition',
      kind: 'sheet',
      species: laid.boards.get(c.parts.side_l)!.species,
      dims: { l: startSize(rails ? ends.across : ends.up), w: startSize(deep.size), t: startSize(width.value) },
      transform: { pos: [0, 0, 0], rot: rails ? [...LAID] : [...STANDING] },
      place: { kind: 'axes', x: rails ? along : rule, y: rails ? rule : along, z: deep.z },
      links: { 'dims.t': width.name },
    }),
    id,
  }
  if (place.section.split) return { board, joints: jointedAsFirst(laid, place, id) }
  const dadoD = numberValue(laid.model, c.id, 'dado_d')
  return { board, joints: [lo, hi].map((into) => caseJoint(c.choices.joint, into, id, false, dadoD, laid.ids('jnt_'))) }
}

// A section's opening size, across and up, from the boards as they stand.
function sideways(laid: Laid, b: SectionBounds): { across: number; up: number } {
  const box = (id: string) => {
    const board = laid.boards.get(id)
    return board ? worldAABB(board) : null
  }
  return {
    across: (box(b.right)?.min[0] ?? NaN) - (box(b.left)?.max[0] ?? NaN),
    up: (box(b.top)?.min[1] ?? NaN) - (box(b.bottom)?.max[1] ?? NaN),
  }
}

const CASE_KIT: SectionKit = {
  rootBounds,
  widthNumber: caseWidth,
  tenonNumber: () => null,
  divider: caseDivider,
  copies: ['open', 'shelves'],
  emptyFill: 'open',
}

// ── Adjustable shelves ───────────────────────────────────────────────────────

// Adjustable shelf `index` of `count` in a case's opening (§5.2): an "Adjustable shelf" laid flat, in
// the case stock, as thick as the case's sides; across the opening less shelf_clear at each end, and
// from the back's front face to the case front less shelf_setback; spaced evenly up the opening.
function shelfBoard(laid: CaseLaid, id: string, opening: string, bounds: SectionBounds, index: number, count: number): BoardInput {
  const c = laid.block
  const value = (name: string) => numberValue(laid.model, c.id, name)
  const [clear, setback] = [value('shelf_clear'), value('shelf_setback')]
  const room = sideways(laid, bounds)
  const deep = caseDepth(laid, setback)
  return boardInput({
    id,
    name: 'Adjustable shelf',
    kind: 'sheet',
    species: laid.boards.get(c.parts.side_l)!.species,
    dims: { l: startSize(room.across - 2 * clear), w: startSize(deep.size), t: startSize(value('case_t')) },
    transform: { pos: [0, 0, 0], rot: [...LAID] },
    place: {
      kind: 'axes',
      x: { rule: 'span', from: face(opening, 'min'), to: face(opening, 'max'), extend: [-clear, -clear] },
      y: { rule: 'divide', index, count, from: face(opening, 'min'), to: face(opening, 'max'), spacing: EVEN },
      z: deep.z,
    },
    links: { 'dims.t': 'case_t', 'place.x.extend.0': '-shelf_clear', 'place.x.extend.1': '-shelf_clear', 'place.z.extend.1': '-shelf_setback' },
  })
}

// Adjustable shelves: the open opening, and as many shelves as the template has, spaced in it.
const SHELVES: FillHooks = {
  fillNew: (laid, template, bounds, opening, room) => {
    const made = OPEN.fillNew(laid, null, bounds, opening, room)
    const count = template?.kind === 'shelves' ? template.boards.length : 0
    if (!onCase(laid) || count === 0) return made
    const boards = Array.from({ length: count }, (_, k) => shelfBoard(laid, laid.ids('brd_'), opening, bounds, k, count))
    return {
      ops: [...made.ops, ...boards.map((board): Op => ({ op: 'add_board', board }))],
      fill: { kind: 'shelves', opening, boards: boards.map((b) => b.id!) },
    }
  },
  clear: clearBoards,
  move: () => [],
}

registerFill('panel', PANEL)
registerFill('glass', GLASS)
registerFill('open', OPEN)
registerFill('shelves', SHELVES)

// A case's section → `count` adjustable shelves, one batch: 0 leaves it open; more keeps the shelves
// it has, up to `count` (each told its new place among them), adds the rest and takes out any
// over, the section keeping its opening. Then the case's record and the names (withNames). [] for the
// count it has, a section that is split or holds anything but shelves or nothing, or a block that
// isn't a case.
export function setShelves(model: Model, caseId: string, sectionId: string, count: number, shop: ShopDefaults, ids: IdMaker = randomIds): Op[] {
  const laid = openBlock(model, caseId, shop, ids)
  if (!laid || !onCase(laid) || !Number.isInteger(count) || count < 0) return []
  const place = laid.places.find((p) => p.section.id === sectionId)
  const fill = place?.section.fill
  if (!place || place.section.split || (fill?.kind !== 'open' && fill?.kind !== 'shelves')) return []
  const had = fill.kind === 'shelves' ? fill.boards : []
  if (had.length === count) return []

  const kept = had.slice(0, count)
  const ops: Op[] = []
  kept.forEach((id, index) => {
    const p = laid.boards.get(id)?.place
    if (p?.kind !== 'axes' || p.y.rule !== 'divide' || (p.y.index === index && p.y.count === count)) return
    ops.push({ op: 'set_placement', id, place: { ...p, y: { ...p.y, index, count } } })
  })
  const fresh = Array.from({ length: count - kept.length }, (_, j) => shelfBoard(laid, laid.ids('brd_'), fill.opening, place.bounds, kept.length + j, count))
  ops.push(...fresh.map((board): Op => ({ op: 'add_board', board })))
  ops.push(...had.slice(count).map((id): Op => ({ op: 'remove_board', id })))
  const next: Fill = count === 0 ? { kind: 'open', opening: fill.opening } : { kind: 'shelves', opening: fill.opening, boards: [...kept, ...fresh.map((b) => b.id!)] }
  ops.push({ op: 'set_block', block: replaceSection(keptNames(laid.block, ops), sectionId, { ...place.section, fill: next }) })
  return withNames(model, ops, ids)
}

// ── An opening's size ────────────────────────────────────────────────────────

// Where each section of `section` and the splits across the row's direction (`dir`) in it lies along
// the row, [low face, high face] by section id, as the rules lay it out: `section` from `a` to `b`, a
// spaced split's sections between its dividers as divideLayout spaces them, a set position's two
// either side of its divider, centred `origin` (the block box's low face) + its number. `num` reads a
// number in the block's scope. NaN where a split can't be laid out.
function layOut(
  section: Section,
  a: number,
  b: number,
  dir: Dir,
  num: (name: string) => number,
  origin: number,
  out = new Map<string, [number, number]>(),
): Map<string, [number, number]> {
  out.set(section.id, [a, b])
  const split = section.split
  if (!split || split.dir !== dir) return out
  const w = num(split.width)
  if (split.spacing.kind === 'set') {
    const p = origin + num(split.spacing.at)
    layOut(split.sections[0], a, p - w / 2, dir, num, origin, out)
    layOut(split.sections[1], p + w / 2, b, dir, num, origin, out)
    return out
  }
  const k = split.dividers.length
  const lay = divideLayout(a, b, k, w, split.spacing)
  split.sections.forEach((s, j) => {
    if (isDivideProblem(lay)) layOut(s, NaN, NaN, dir, num, origin, out)
    else layOut(s, j === 0 ? a : lay.lo[j - 1] + w, j === k ? b : lay.lo[j], dir, num, origin, out)
  })
  return out
}

// Section `sectionId` → `size` along its row (its height in a row of rails, its width in a row of
// mullions), the rest of the row keeping its spacing (build 1's nesting), one batch:
//   - where a split of set opening sizes holds the section in a size of its own (the deepest such
//     split it is in, along the row), that size, so the section comes to `size` (setSplitSpacing);
//   - otherwise one divider beside it set at a position (arrange.ts positionDivider, each side of it
//     keeping the split's spacing): for the row's last section (the top or right one) the divider
//     below or left of it, for any other the divider above or right of it. The position is the one
//     that leaves the section `size` once the sections on its side are spaced again: the row is laid
//     out as it will be (layOut), and the section's size follows the position in a straight line.
// A size the row has no room for is refused by validateOps (an opening with no room, openings that
// can't be spaced as set), and the block stays as it was. [] for a size that isn't one, the size the
// section has, a section that isn't in a row (the root, a side nested in a row), or one the block
// lacks.
export function setOpeningSize(model: Model, blockId: string, sectionId: string, size: number, shop: ShopDefaults, ids: IdMaker = randomIds): Op[] {
  const laid = openBlock(model, blockId, shop, ids)
  const place = laid?.places.find((p) => p.section.id === sectionId)
  if (!laid || !place?.parent?.split || !Number.isFinite(size) || size <= 0) return []
  const top = standing(laid, place.parent.id)
  const row = top ? rowOf(top.section) : []
  const at = row.indexOf(place.section)
  if (!top || at < 0) return []

  const dir = place.parent.split.dir
  const axis = dir === 'rails' ? 1 : 0
  const box = (id: string) => {
    const b = laid.boards.get(id)
    return b ? worldAABB(b) : null
  }
  const [rowLo, rowHi] = acrossBounds(top.bounds, dir).map(box)
  const origin = laid.block.box.kind === 'piece' ? 0 : (boxesOf(model)(blockId)?.min[axis] ?? NaN)
  if (!rowLo || !rowHi || !Number.isFinite(origin)) return []
  const value = (name: string) => numberValue(model, blockId, name)

  // The section's size with the block's sections `root` and the numbers `num`.
  const sizeIn = (root: Section, num: (name: string) => number): number => {
    const rowTop = sectionsIn(root).find((s) => s.id === top.section.id)
    const r = rowTop && layOut(rowTop, rowLo.max[axis], rowHi.min[axis], dir, num, origin).get(sectionId)
    return r ? r[1] - r[0] : NaN
  }
  if (Math.abs(sizeIn(laid.block.root, value) - size) < 1e-9) return []
  // The x that makes the section `size`, from its size at x0 and a little either side of it as
  // `trial` lays the row out (it follows x in a straight line, wherever the row can be laid out);
  // null when x doesn't change it. To a billionth of an inch.
  const solve = (x0: number, trial: (x: number) => Parameters<typeof sizeIn>): number | null => {
    const f0 = sizeIn(...trial(x0))
    for (const dx of [1 / 64, -1 / 64]) {
      const slope = (sizeIn(...trial(x0 + dx)) - f0) / dx
      if (!Number.isFinite(slope)) continue
      return Math.abs(slope) > 1e-9 ? Math.round((x0 + (size - f0) / slope) * 1e9) / 1e9 : null
    }
    return null
  }

  // A size of its own in a split of set opening sizes: the splits holding the section, up its row
  // from the nearest. A size given from the max end is every section's but the lowest; from the min
  // end, every one's but the highest (divide.ts).
  let p: SectionPlace = place
  for (;;) {
    const child = p
    const up = laid.places.find((q) => q.section === child.parent)
    const split = up?.section.split
    if (!up || !split) break
    if (split.spacing.kind === 'openings') {
      const spacing = split.spacing
      const k = split.dividers.length
      const slot = spacing.from === 'max' ? (child.index >= 1 ? k - child.index : -1) : child.index < k ? child.index : -1
      const sized = (v: number): Spacing => ({ ...spacing, sizes: spacing.sizes.map((o, j) => (j === slot ? v : o)) })
      const trial = (v: number): Parameters<typeof sizeIn> => [
        replaceSection(laid.block, up.section.id, { ...up.section, split: { ...split, spacing: sized(v) } }).root,
        value,
      ]
      const v = slot >= 0 ? solve(spacing.sizes[slot], trial) : null
      if (v !== null) return setSplitSpacing(model, blockId, up.section.id, sized(v))
    }
    if (up.section === top.section) break
    p = up
  }

  // The divider beside it, set where the row as it will be leaves the section `size`.
  const [lo, hi] = acrossBounds(place.bounds, dir)
  const divider = at === row.length - 1 ? lo : hi
  const holder = laid.places.find((q) => q.section.split?.dividers.includes(divider))
  const split = holder?.section.split
  const d = box(divider)
  if (!holder || !split || !d) return []
  const trialPos = split.spacing.kind === 'set' ? split.spacing.at : ' position'
  let n = 0
  const apart = split.spacing.kind === 'set' ? split : setApart({ ...split, spacing: split.spacing }, divider, trialPos, true, () => `sec_trial${n++}`).next
  const root = replaceSection(laid.block, holder.section.id, { ...holder.section, split: apart }).root
  const trial = (x: number): Parameters<typeof sizeIn> => [root, (name) => (name === trialPos ? x - origin : value(name))]
  const x = solve((d.min[axis] + d.max[axis]) / 2, trial)
  if (x === null) return []
  return positionDivider(model, blockId, divider, x - origin, shop, ids, true)
}
