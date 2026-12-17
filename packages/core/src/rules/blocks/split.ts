// Splitting a section (build 1, door layouts, Task 7; door design §5.3-5.5): any panel of a door
// can take N middle rails or mullions, the count can change, and the split can come out again.
// Each edit is a pure function giving one batch of ordinary ops plus a `set_block`, so it is one
// undo step; it gives [] when nothing would change, never throws, and leaves refusing to
// validateOps (too many parts, no room for the dividers, tenons that would meet).
//
// A divider is its own board, placed as part k of n of a `divide` between its section's two bounds
// across the split, and spanning the other two along its length. Its joints follow the door's own
// joinery: the joint its middle rails use, else its top rail's, with no haunch. An end into a stile
// takes the door's tenon numbers; an end into another divider (or a mullion's end into the top or
// bottom rail) takes the split's short divider tenon, blind, so tenons meeting in one part from its
// two edges leave wood between them. Every new section gets its own opening and panel.

import { applyOpInPlace } from '../../apply.js'
import type { Board } from '../../board.js'
import { worldAABB } from '../../geometry/aabb.js'
import { MortiseTenonParamsSchema, type Joint } from '../../joint.js'
import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { SHOP_DEFAULTS, dividerTenonRule, mullionWidthRule, type ShopDefaults } from '../../shop.js'
import { divideLayout, isDivideProblem } from '../divide.js'
import { evalNumberRule, namesIn, type NumberRule } from '../numberRules.js'
import type { Anchor, AxisRule, NamedNumber, Placement, Spacing } from '../schema.js'
import { linkTarget } from '../links.js'
import { boxExprs } from '../boxRules.js'
import { boardScopes, findNumber, numberKey, scopeOfOpening, sizeFromNumbers, type Scope } from '../scope.js'
import {
  FLAT,
  UPRIGHT,
  boardInput,
  childBounds,
  face,
  glueUp,
  groove,
  partRoles,
  randomIds,
  rectOpening,
  replaceSection,
  sectionPlaces,
  span,
  startSize,
  through,
  type BoardInput,
  type IdMaker,
  type JointInput,
  type SectionBounds,
  type SectionPlace,
} from './frame.js'
import { SPLIT_OWNED, withNames } from './names.js'
import type { FrameBlock, Section, Split } from './schema.js'

type Dir = Split['dir']
const EVEN: Spacing = { kind: 'even' }

// ── The door an edit works on ────────────────────────────────────────────────
// Shared with the edits that arrange a split's dividers (arrange.ts).

export type Door = {
  model: Model
  block: FrameBlock
  shop: ShopDefaults
  ids: IdMaker
  boards: Map<string, Board>
  places: SectionPlace[]
}

// The frame block `blockId` of the model, with its boards and sections at hand; null when there is
// no such frame, or it names a stile or rail the model lacks (a door the edits can't find their
// way around).
export function openDoor(model: Model, blockId: string, shop: ShopDefaults, ids: IdMaker): Door | null {
  const block = (model.blocks ?? []).find((b): b is FrameBlock => b.id === blockId && b.type === 'frame')
  if (!block) return null
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  if (!Object.values(block.parts).every((id) => boards.has(id))) return null
  return { model, block, shop, ids, boards, places: sectionPlaces(block) }
}

// A number's value, and whether there is one, as a reader in `scope` finds it (rules/scope.ts): a
// door's edits read the door block's scope.
export const numberValue = (model: Model, scope: Scope, name: string): number => findNumber(model, scope, name)?.value ?? NaN
const hasNumber = (model: Model, scope: Scope, name: string): boolean => findNumber(model, scope, name) !== undefined
const withWords = (text: string, words: string): string => (words ? `${text}, ${words}` : text)

// The two parts a split's dividers run between (their ends), low first, and the two they are spaced
// between, low first.
const alongBounds = (b: SectionBounds, dir: Dir): [string, string] => (dir === 'rails' ? [b.left, b.right] : [b.bottom, b.top])
export const acrossBounds = (b: SectionBounds, dir: Dir): [string, string] => (dir === 'rails' ? [b.bottom, b.top] : [b.left, b.right])

// Every section of a subtree, parents before the sections they hold.
const sectionsIn = (s: Section): Section[] => [s, ...(s.split?.sections ?? []).flatMap(sectionsIn)]

// ── Numbers ──────────────────────────────────────────────────────────────────

// A number a split reads, as it will be: its name, its value now, and the op that makes it when
// the door doesn't have it yet.
export type Num = { name: string; value: number; make: Op | null }

// The split's k: the first one no div_w_<k>, div_tenon_<k> or pos_<k> (Task 8's set position) of
// the door (block `scope`, reading its scope) has, nor `taken` (numbers the batch makes before it),
// so a split's numbers share it and none is reused while it is still there.
export function freeK(model: Model, scope: Scope, taken: ReadonlySet<string> = new Set()): number {
  const used = (name: string) => hasNumber(model, scope, name) || taken.has(name)
  let k = 1
  while (used(`div_w_${k}`) || used(`div_tenon_${k}`) || used(`pos_${k}`)) k++
  return k
}

function makeNumber(door: Door, name: string, rule: NumberRule, label: string, group: string, source: 'piece' | 'how_i_build' | 'block'): Num {
  const value = evalNumberRule(rule, door.model, door.block.id)
  return {
    name,
    value: typeof value === 'number' ? value : NaN,
    make: { op: 'set_number', name, rule, label, group, block: door.block.id, source },
  }
}

// The width a new split's dividers share (door design §5.3). The root's rails use the door's
// middle rail width, made following the stile's when it has none; other rails get their own,
// following the middle rail width (or the stile's); mullions their own, from How I build.
function splitWidth(door: Door, place: SectionPlace, dir: Dir, k: number): Num {
  const { model } = door
  const words = place.words.join(', ')
  const follow = (n: string): NumberRule => ({ expr: { n }, round: 'none' })
  if (dir === 'mullions') {
    return makeNumber(door, `div_w_${k}`, mullionWidthRule(door.shop), withWords('Mullion width', words), 'Frame', 'how_i_build')
  }
  const mid = hasNumber(model, door.block.id, 'mid_rail_w')
  if (!place.parent) {
    if (mid) return { name: 'mid_rail_w', value: numberValue(model, door.block.id, 'mid_rail_w'), make: null }
    return makeNumber(door, 'mid_rail_w', follow('stile_w'), 'Middle rail width', 'Frame', 'block')
  }
  return makeNumber(door, `div_w_${k}`, follow(mid ? 'mid_rail_w' : 'stile_w'), withWords('Middle rail width', words), 'Frame', 'piece')
}

// ── Joints ───────────────────────────────────────────────────────────────────

// The joint the door's new dividers copy: one of its middle rails', else its top rail's (door
// design §5.4); null when it has neither.
function doorJoint(door: Door): Joint | null {
  const rails = new Set([...partRoles(door.block)].flatMap(([id, r]) => (r.role === 'divider' && r.dir === 'rails' ? [id] : [])))
  const own = door.model.joints.filter((j) => !j.generated)
  return own.find((j) => rails.has(j.b)) ?? own.find((j) => j.b === door.block.parts.rail_top) ?? null
}

// A tenon with a length of its own: a mortise and tenon that isn't a stub (a loose tenon has one).
const hasTenonLength = (j: Joint): boolean => j.type === 'mortise_tenon' && !j.params.stub

// Whether the door's tenons go through the stiles: as its top rail's do.
function doorThrough(door: Door): boolean | undefined {
  const top = door.model.joints.find((j) => !j.generated && j.b === door.block.parts.rail_top && j.type === 'mortise_tenon')
  return top?.type === 'mortise_tenon' ? top.params.through : undefined
}

// An end of a divider goes into a stile, or short into another divider (a mullion into the top or
// bottom rail counts as one: door design §5.4).
type End = { into: string; short: boolean }

const endsOf = (door: Door, bounds: SectionBounds, dir: Dir): End[] =>
  alongBounds(bounds, dir).map((into) => ({ into, short: into !== door.block.parts.stile_l && into !== door.block.parts.stile_r }))

// The joint at one end of a divider, copied from `template` with no haunch and single, its
// shoulders square (a step is for a glass corner: shoulderOps): into a stile it takes the door's
// tenon numbers and goes through as the door's do, doubled on a wide rail; into a divider it takes
// the split's divider tenon length and is blind. A stub or a butt stays as it is at both ends.
function endJoint(door: Door, template: Joint, id: string, end: End, divider: string, opts: { tenon: string | null; twin: boolean }): JointInput {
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

// The split's divider tenon length, div_tenon_<k>, when one of its ends is short and the joint has
// a tenon length (R5): the tenon length, or less where the parts it enters are narrow.
function splitTenon(door: Door, ends: End[], template: Joint | null, k: number, words: string): Num | null {
  if (!template || !hasTenonLength(template)) return null
  return shortTenon(door, ends, k, words)
}

// The divider tenon length a split's short ends take, div_tenon_<k>; null when no end is short (or
// the parts its short ends enter have no width number to read).
function shortTenon(door: Door, ends: End[], k: number, words: string): Num | null {
  const widths = [...new Set(ends.filter((e) => e.short).flatMap((e) => door.boards.get(e.into)?.links['dims.w'] ?? []))]
  if (widths.length === 0) return null
  const rule = dividerTenonRule(door.shop, widths)
  return makeNumber(door, `div_tenon_${k}`, rule, withWords('Divider tenon length', words), 'Joints', 'how_i_build')
}

// R68: a split made with stub tenons or butt joints has no divider tenon length (splitTenon: there
// was no tenon length to shorten). When a tenon with a length is chosen on its dividers, the split
// gets one, as a split made with tenons has it: div_tenon_<k> (its width number's k where that is
// free) and the block naming it, for the front of the batch that changes the joints, so they can
// follow it. `model` is the door as the batch leaves it before these ops (its tenon length made
// first when it had none). A split that has one gives no ops and its own name; one with no short
// end gives no ops and null. `value` is what the number comes to.
export function splitTenonOps(
  model: Model,
  blockId: string,
  sectionId: string,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): { ops: Op[]; tenon: string | null; value: number | null } {
  const door = openDoor(model, blockId, shop, ids)
  const place = door?.places.find((p) => p.section.id === sectionId)
  const split = place?.section.split
  if (!door || !place || !split) return { ops: [], tenon: null, value: null }
  if (split.tenon) return { ops: [], tenon: split.tenon, value: numberValue(model, blockId, split.tenon) }
  const own = /^div_w_(\d+)$/.exec(split.width)
  const k = own && !hasNumber(model, blockId, `div_tenon_${own[1]}`) ? Number(own[1]) : freeK(model, blockId)
  const tenon = shortTenon(door, endsOf(door, place.bounds, split.dir), k, place.words.join(', '))
  if (!tenon?.make) return { ops: [], tenon: null, value: null }
  const block = replaceSection(door.block, sectionId, { ...place.section, split: { ...split, tenon: tenon.name } })
  return { ops: [tenon.make, { op: 'set_block', block }], tenon: tenon.name, value: tenon.value }
}

// ── Parts ────────────────────────────────────────────────────────────────────

// The door's panel groove, as a new part is grooved: its depth and its width each the door's number,
// followed (linked), where the door has it; else as the left stile's groove is cut, followed by no
// number. A door saved before the layouts may have lost groove_d and groove_w (the old connector could
// remove them) and still converts: a part put in it is grooved as the door is, rather than linked to
// numbers it doesn't have (R66). Null when the door has neither: a door with no groove.
type DoorGroove = { depth: number; width: number; links: { depth: string | null; width: string | null } }
function doorGroove(door: Door): DoorGroove | null {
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

// The door's thickness, as a part through it starts: its block's box from the numbers (the piece's
// for a door that is the piece), else its left stile's. The rules size the part to the box.
function doorThickness(door: Door): number {
  const t = sizeFromNumbers(door.model, door.block.id, 2)
  return Number.isFinite(t) ? t : (door.boards.get(door.block.parts.stile_l)?.dims.t ?? NaN)
}

// Divider k of `count`: the door's species, its grain along its length; as wide as the split's
// width number, spanning the section along its length and spaced between its other two bounds;
// through the door's thickness (its block's box), grooved on both long edges for the panels either
// side.
function dividerBoard(door: Door, id: string, dir: Dir, bounds: SectionBounds, k: number, count: number, spacing: Spacing, width: Num): BoardInput {
  const rails = dir === 'rails'
  const [lo, hi] = alongBounds(bounds, dir)
  const [from, to] = acrossBounds(bounds, dir)
  const along = span(face(lo, 'max'), face(hi, 'min'))
  const across: AxisRule = { rule: 'divide', index: k, count, from: face(from, 'max'), to: face(to, 'min'), spacing }
  const stile = door.boards.get(door.block.parts.stile_l)!
  const g = doorGroove(door)
  const edge = (i: number) => grooveLinks(g, { depth: `edge_grooves.${i}.depth`, width: `edge_grooves.${i}.width` })
  return boardInput({
    id,
    name: rails ? 'Middle rail' : 'Mullion',
    species: stile.species,
    grain: stile.grain,
    dims: { l: 1, w: startSize(width.value), t: startSize(doorThickness(door)) },
    transform: { pos: [0, 0, 0], rot: rails ? FLAT : UPRIGHT },
    edge_grooves: g ? [groove(door.ids('egv_'), 'top', g.depth, g.width), groove(door.ids('egv_'), 'bottom', g.depth, g.width)] : [],
    place: { kind: 'axes', x: rails ? along : across, y: rails ? across : along, z: through(door.block.id) },
    links: { 'dims.w': width.name, ...(g ? { ...edge(0), ...edge(1) } : {}) },
  })
}

// The panel a new section's panels copy: the first in `within`, else the first in the door; null
// when the door has none (all glass).
export function panelTemplate(door: Door, within: Section): Board | null {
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
  door: Door,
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

// The opening inside four bounds, [across, up], from the boards as they stand (NaN when one is gone).
export function openingSize(door: Door, b: SectionBounds): { x: [number, number]; y: [number, number] } {
  const box = (id: string) => {
    const board = door.boards.get(id)
    return board ? worldAABB(board) : null
  }
  return {
    x: [box(b.left)?.max[0] ?? NaN, box(b.right)?.min[0] ?? NaN],
    y: [box(b.bottom)?.max[1] ?? NaN, box(b.top)?.min[1] ?? NaN],
  }
}

// The size of each section a split of `count` dividers `width` wide leaves, [across, up], as the
// rules will make it (NaN where the dividers don't fit: the rules refuse that batch in words).
function sectionSizes(door: Door, bounds: SectionBounds, dir: Dir, count: number, width: number, spacing: Spacing): [number, number][] {
  const { x, y } = openingSize(door, bounds)
  const [room, along] = dir === 'rails' ? [y, x[1] - x[0]] : [x, y[1] - y[0]]
  const lay = divideLayout(room[0], room[1], count, width, spacing)
  const openings = isDivideProblem(lay) ? Array<number>(count + 1).fill(NaN) : lay.openings
  return openings.map((o): [number, number] => (dir === 'rails' ? [along, o] : [o, along]))
}

// A section filled with a panel: its opening and panel ops, and its record (a new section unless
// `id` is given). `like`: the kept panel it copies (keptLike).
export function newSection(
  door: Door,
  template: Board | null,
  bounds: SectionBounds,
  size: [number, number],
  id?: string,
  like: Board | null = null,
): { ops: Op[]; section: Section } {
  const opening = door.ids('opn_')
  const panel = door.ids('brd_')
  return {
    ops: [
      { op: 'add_opening', opening: rectOpening(opening, bounds) },
      { op: 'add_board', board: panelBoard(door, template, panel, opening, size, like) },
    ],
    section: { id: id ?? door.ids('sec_'), split: null, fill: { kind: 'panel', board: panel, opening } },
  }
}

// The panel a new section at `at` in a split is made like (R41b): the panel of the nearest section
// the split keeps whose opening will be the new one's size (`sizes`, by place in the split after
// the edit; `kept`, each kept section with its place), the lower on a tie; null when none is.
// A split made fresh (splitOps: splitSection, sameInSiblings) keeps no section, so its panels are
// all made for their own size (R13).
function keptLike(door: Door, kept: { section: Section; at: number }[], sizes: [number, number][], at: number): Board | null {
  const same = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6
  const near = kept
    .filter((k) => k.section.fill?.kind === 'panel' && sizes[k.at] && same(sizes[k.at], sizes[at]))
    .sort((p, q) => Math.abs(p.at - at) - Math.abs(q.at - at) || p.at - q.at)
  const fill = near[0]?.section.fill
  return (fill && door.boards.get(fill.board)) ?? null
}

// ── Taking parts out ─────────────────────────────────────────────────────────

// Everything in a section's subtree comes out, the section's own fill or dividers included, in an
// order each op can take: the fills (panels, glass and its stops), then their openings, then the
// dividers, a nested split's before those it stands against. A board's joints go with it.
export function clearOps(section: Section): Op[] {
  const leaves = sectionsIn(section).flatMap((s) => (s.fill ? [s.fill] : []))
  const dividers = (s: Section): string[] => [...(s.split?.sections ?? []).flatMap(dividers), ...(s.split?.dividers ?? [])]
  return [
    ...leaves.flatMap((f): Op[] => [f.board, ...(f.kind === 'glass' ? f.stops : [])].map((id) => ({ op: 'remove_board', id }))),
    ...leaves.map((f): Op => ({ op: 'remove_opening', id: f.opening })),
    ...dividers(section).map((id): Op => ({ op: 'remove_board', id })),
  ]
}

// The block as `ops` leave it: its `renamed` names no board they take away (Brian's name goes with
// the part).
export function keptNames(block: FrameBlock, ops: Op[]): FrameBlock {
  const gone = new Set(ops.flatMap((o) => (o.op === 'remove_board' ? [o.id] : [])))
  return { ...block, renamed: block.renamed.filter((id) => !gone.has(id)) }
}

// The numbers the splits of a subtree name: each one's width, divider tenon and set position, the
// door's middle rail width among them (a root rails split's width). All of them, as what block
// records read; dropUnused removes only the ones a split owns.
const splitNumbers = (section: Section): string[] =>
  sectionsIn(section).flatMap((s) => {
    const split = s.split
    if (!split) return []
    return [split.width, ...(split.tenon ? [split.tenon] : []), ...(split.spacing.kind === 'set' ? [split.spacing.at] : [])]
  })

// The door-wide numbers glass reads (Task 9): its thickness and clearance, and the rabbet width,
// seat and stop thickness that follow from them. Made when the first glass section needs them
// (fill.ts), and dropped as a split's own numbers are once no fill reads them (R19).
export const GLASS_NUMBERS = ['glass_t', 'glass_clear', 'glass_rabbet_w', 'glass_seat', 'stop_t'] as const
const isGlassNumber = (name: string): boolean => (GLASS_NUMBERS as readonly string[]).includes(name)

// The numbers that may go with a subtree when it comes out: its splits' (splitNumbers), and the
// glass numbers when it holds glass. dropUnused keeps any of them something still reads.
export const ownedNumbers = (section: Section): string[] => [
  ...splitNumbers(section),
  ...(sectionsIn(section).some((s) => s.fill?.kind === 'glass') ? GLASS_NUMBERS : []),
]

// The names an opening reads: any of its fields but its id and its name that holds one (Task 9's
// glass rabbet names two).
function openingReads(value: unknown, key = ''): string[] {
  if (key === 'id' || key === 'name') return []
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap((v) => openingReads(v))
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => openingReads(v, k))
  return []
}

// Of `candidates`, the numbers of door `blockId` (as its scope finds them) that `after` (the model as
// the batch leaves it, numbers still in) no longer uses: none of its boards' or joints' links (a
// `-name` link reads `name`), openings, block records, blocks' boxes or other numbers' rules reads
// it, each reading in its own scope (rules/scope.ts), so another block's number of the same name is
// no use of this one. Listed in an order they can be removed in: a number before those its rule reads.
function unusedNumbers(after: Model, blockId: string, candidates: string[]): NamedNumber[] {
  const numbers = after.piece?.numbers ?? []
  const scopeOf = boardScopes(after)
  const keyIn = (scope: Scope, name: string): string[] => {
    const n = findNumber(after, scope, name)
    return n ? [numberKey(n)] : []
  }
  const linked = (links: Record<string, string>, scope: Scope): string[] =>
    Object.values(links).flatMap((link) => keyIn(scope, linkTarget(link).name))
  const reads = new Set<string>([
    ...after.boards.filter((b) => !b.generated).flatMap((b) => linked(b.links, scopeOf(b.id))),
    ...after.joints.filter((j) => !j.generated).flatMap((j) => linked(j.links, scopeOf(j.a) ?? scopeOf(j.b))),
    ...after.openings.flatMap((o) => openingReads(o).flatMap((name) => keyIn(scopeOfOpening(after, o.id), name))),
    ...(after.blocks ?? []).flatMap((b) =>
      [...(b.type === 'frame' ? splitNumbers(b.root) : []), ...boxExprs(b.box).flatMap((e) => namesIn(e))].flatMap((name) => keyIn(b.id, name)),
    ),
  ])
  const unread = new Map<string, NamedNumber>()
  for (const name of candidates) {
    const n = findNumber(after, blockId, name)
    if (n && !reads.has(numberKey(n))) unread.set(numberKey(n), n)
  }
  let left = [...unread.values()]
  const gone: NamedNumber[] = []
  for (;;) {
    const kept = numbers.filter((n) => !gone.includes(n))
    const ruleReads = (x: NamedNumber) =>
      kept.some((n) => n !== x && n.rule && namesIn(n.rule.expr).some((name) => findNumber(after, n.block ?? null, name) === x))
    const now = left.filter((x) => !ruleReads(x))
    if (now.length === 0) return gone
    gone.push(...now)
    left = left.filter((x) => !now.includes(x))
  }
}

// `ops`, with the split-owned numbers (SPLIT_OWNED) and the glass numbers (GLASS_NUMBERS) of door
// `blockId` among `candidates` they leave unused removed after `at` of them, each by its block. The
// door's middle rail width is the door's, not its root split's (R17): it stays.
export function dropUnused(model: Model, blockId: string, ops: Op[], names: string[], at: number): Op[] {
  const candidates = names.filter((name) => SPLIT_OWNED.test(name) || isGlassNumber(name))
  if (candidates.length === 0) return ops
  const after: Model = JSON.parse(JSON.stringify(model))
  for (const op of ops) applyOpInPlace(after, op, [])
  const removes = unusedNumbers(after, blockId, candidates).map((n): Op => ({ op: 'remove_number', name: n.name, block: n.block ?? null }))
  return [...ops.slice(0, at), ...removes, ...ops.slice(at)]
}

// ── Moving a section to a new neighbour ──────────────────────────────────────

// A section whose bound `from` becomes `to`, both dividers of the split that holds it (so the
// widths its parts enter and the kind of each joint stay as they are): every part in it placed
// against `from` is placed against `to`, every opening bounded by `from` is replaced by one bounded
// by `to` (its fill moved across), and every joint into `from` goes into `to`, keeping its id.
function moveSection(door: Door, section: Section, from: string, to: string): { ops: Op[]; section: Section } {
  const swap = (a: Anchor): Anchor => (a.of === from ? { ...a, of: to } : a)
  const swapRule = (r: AxisRule): AxisRule => (r.rule === 'at' ? { ...r, to: swap(r.to) } : { ...r, from: swap(r.from), to: swap(r.to) })
  const all = sectionsIn(section)
  const parts = new Set(all.flatMap((s) => [...(s.split?.dividers ?? []), ...(s.fill ? [s.fill.board, ...(s.fill.kind === 'glass' ? s.fill.stops : [])] : [])]))

  const ops: Op[] = []
  const openings = new Map<string, string>() // old opening id → new
  for (const s of all) {
    const o = s.fill && door.model.openings.find((x) => x.id === s.fill!.opening)
    if (o?.kind !== 'rect' || ![...o.lo, ...o.hi].some((a) => a.of === from)) continue
    const id = door.ids('opn_')
    openings.set(o.id, id)
    ops.push({ op: 'add_opening', opening: { ...o, id, lo: [swap(o.lo[0]), swap(o.lo[1])], hi: [swap(o.hi[0]), swap(o.hi[1])] } })
  }
  for (const id of parts) {
    const p = door.boards.get(id)?.place
    if (!p || p.kind === 'mirror') continue
    const next: Placement =
      p.kind === 'axes'
        ? { ...p, x: swapRule(p.x), y: swapRule(p.y), z: swapRule(p.z) }
        : { ...p, opening: openings.get(p.opening) ?? p.opening, ...(p.across ? { across: swapRule(p.across) } : {}) }
    if (JSON.stringify(next) !== JSON.stringify(p)) ops.push({ op: 'set_placement', id, place: next })
  }
  for (const id of openings.keys()) ops.push({ op: 'remove_opening', id })
  for (const j of door.model.joints) {
    if (j.generated || !((j.a === from && parts.has(j.b)) || (j.b === from && parts.has(j.a)))) continue
    ops.push({ op: 'remove_joint', id: j.id }, { op: 'add_joint', joint: { ...j, a: j.a === from ? to : j.a, b: j.b === from ? to : j.b } })
  }

  const rewrite = (s: Section): Section => ({
    ...s,
    fill: s.fill && { ...s.fill, opening: openings.get(s.fill.opening) ?? s.fill.opening },
    split: s.split && { ...s.split, sections: s.split.sections.map(rewrite) },
  })
  return { ops, section: rewrite(section) }
}

// ── The edits ────────────────────────────────────────────────────────────────

// A filled section → split by `count` rails (running across the door) or mullions (up it), evenly
// spaced, one batch:
//   1-5. splitOps: the fill out, the split's numbers, the dividers, their joints, a panel in each
//        new section;
//   6. the block, the section now split; the glass numbers, when its glass was the door's last;
//   7. the names, number labels and stepped shoulders that follow (withNames).
export function splitSection(
  model: Model,
  blockId: string,
  sectionId: string,
  dir: Dir,
  count: number,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  const door = openDoor(model, blockId, shop, ids)
  const place = door?.places.find((p) => p.section.id === sectionId)
  if (!door || !place?.section.fill || place.section.split || !Number.isInteger(count) || count < 1) return []
  const made = splitOps(door, place, dir, count, freeK(model, blockId))
  const ops: Op[] = [...made.ops, { op: 'set_block', block: replaceSection(keptNames(door.block, made.ops), sectionId, made.section) }]
  return withNames(model, dropUnused(model, blockId, ops, ownedNumbers(place.section), clearOps(place.section).length))
}

// The ops that split a filled section, and the section as they leave it (split, its id kept):
//   1. the section's fill out (its panel, or its glass and stops), then its opening;
//   2. the split's numbers, where the door lacks them: its width (splitWidth; `shared` instead
//      when given, a width number the split shares with others), and its divider tenon length
//      when an end is short and the joint has a tenon length; the numbers it makes take `k`;
//   3. the dividers; 4. two joints for each (endJoint);
//   5. an opening and a panel for each new section, copying the panel it replaces (a section that
//      held glass gets panels; Task 9's edit sets glass again).
export function splitOps(door: Door, place: SectionPlace, dir: Dir, count: number, k: number, shared?: Num): { ops: Op[]; section: Section } {
  const { bounds } = place
  const { ids, shop } = door
  const ops: Op[] = clearOps(place.section)

  const width = shared ?? splitWidth(door, place, dir, k)
  const ends = endsOf(door, bounds, dir)
  const template = doorJoint(door)
  const tenon = splitTenon(door, ends, template, k, place.words.join(', '))
  for (const n of [width, tenon]) if (n?.make) ops.push(n.make)

  const dividers = Array.from({ length: count }, () => ids('brd_'))
  dividers.forEach((id, i) => ops.push({ op: 'add_board', board: dividerBoard(door, id, dir, bounds, i, count, EVEN, width) }))
  if (template) {
    const twin = dir === 'rails' && width.value > shop.joints.double_tenon_over
    for (const id of dividers) {
      for (const end of ends) {
        ops.push({ op: 'add_joint', joint: endJoint(door, template, ids('jnt_'), end, id, { tenon: tenon?.name ?? null, twin }) })
      }
    }
  }

  const panel = panelTemplate(door, place.section)
  const sections = sectionSizes(door, bounds, dir, count, width.value, EVEN).map((size, i) => {
    const made = newSection(door, panel, childBounds(bounds, { dir, dividers }, i), size)
    ops.push(...made.ops)
    return made.section
  })

  const split: Split = { dir, dividers, spacing: EVEN, width: width.name, tenon: tenon?.name ?? null, sections }
  return { ops, section: { id: place.section.id, split, fill: null } }
}

// A split section → `count` dividers; 0 removes the split (removeSplit). Dividers come and go at
// the end of the split opposite its spacing's `from` (the top or right end for an even split),
// and so do sections: the section at that end keeps everything in it and moves to its new
// neighbour (moveSection), and the sections between come or go, a section that goes taking
// everything inside it and the split numbers only it used. Every divider's place in the split is
// rewritten into its rule. A split at a set position has no count: [] (Task 8 spaces it evenly
// again first).
export function setSplitCount(
  model: Model,
  blockId: string,
  sectionId: string,
  count: number,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  const door = openDoor(model, blockId, shop, ids)
  const place = door?.places.find((p) => p.section.id === sectionId)
  const split = place?.section.split
  if (!door || !place || !split) return []
  if (count === 0) return removeSplit(model, blockId, sectionId, shop, ids)
  const n = split.dividers.length
  if (split.spacing.kind === 'set' || !Number.isInteger(count) || count < 1 || count === n) return []
  const spacing: Spacing = split.spacing
  const { bounds } = place
  const low = spacing.kind !== 'even' && spacing.from === 'max' // the split changes at its low end
  const d = split.dividers
  const s = split.sections

  // The dividers and sections after, the section at the changing end, and what comes and goes.
  const fresh = count > n ? Array.from({ length: count - n }, () => ids('brd_')) : []
  const cut = n - count // dividers going, when positive
  const dividers = low ? (cut > 0 ? d.slice(cut) : [...fresh, ...d]) : cut > 0 ? d.slice(0, count) : [...d, ...fresh]
  const goneDividers = cut > 0 ? (low ? d.slice(0, cut) : d.slice(count)) : []
  const goneSections = cut > 0 ? (low ? s.slice(1, cut + 1) : s.slice(count, n)) : []
  const edge = low ? s[0] : s[n]
  const [oldNeighbour, newNeighbour] = low ? [d[0], dividers[0]] : [d[n - 1], dividers[count - 1]]

  const width: Num = { name: split.width, value: numberValue(model, blockId, split.width), make: null }
  const ops: Op[] = []
  // New dividers, each with the joints the split's first divider has (its joint choice).
  const like = model.joints.filter((j) => !j.generated && j.b === d[0] && alongBounds(bounds, split.dir).includes(j.a))
  for (const id of fresh) {
    ops.push({ op: 'add_board', board: dividerBoard(door, id, split.dir, bounds, dividers.indexOf(id), count, spacing, width) })
    for (const j of like) ops.push({ op: 'add_joint', joint: { ...j, id: ids('jnt_'), b: id } })
  }
  // The dividers kept, each told its new place in the split.
  for (const id of dividers) {
    const p = door.boards.get(id)?.place
    if (fresh.includes(id) || p?.kind !== 'axes') continue
    const rule = split.dir === 'rails' ? p.y : p.x
    if (rule.rule !== 'divide') continue
    const next = { ...rule, index: dividers.indexOf(id), count }
    if (next.index === rule.index && next.count === rule.count) continue
    ops.push({ op: 'set_placement', id, place: split.dir === 'rails' ? { ...p, y: next } : { ...p, x: next } })
  }
  const moved = moveSection(door, edge, oldNeighbour, newNeighbour)
  ops.push(...moved.ops)
  ops.push(...goneSections.flatMap(clearOps), ...goneDividers.map((id): Op => ({ op: 'remove_board', id })))
  const removedAt = ops.length

  // New sections between the edge section and the dividers that stay, each made like a kept
  // panel its size (keptLike).
  const panel = panelTemplate(door, place.section)
  const sizes = sectionSizes(door, bounds, split.dir, count, width.value, spacing)
  const kept = low
    ? s.map((section, k) => ({ section, at: k === 0 ? 0 : k + count - n }))
    : s.map((section, k) => ({ section, at: k === n ? count : k }))
  const added = Array.from({ length: Math.max(0, count - n) }, (_, i) => {
    const at = low ? 1 + i : n + i
    const like = keptLike(door, kept, sizes, at)
    const made = newSection(door, panel, childBounds(bounds, { dir: split.dir, dividers }, at), sizes[at], undefined, like)
    ops.push(...made.ops)
    return made.section
  })
  const sections = low
    ? cut > 0
      ? [moved.section, ...s.slice(cut + 1)]
      : [moved.section, ...added, ...s.slice(1)]
    : cut > 0
      ? [...s.slice(0, count), moved.section]
      : [...s.slice(0, n), ...added, moved.section]

  const next: Split = { ...split, dividers, sections }
  ops.push({ op: 'set_block', block: replaceSection(keptNames(door.block, ops), sectionId, { ...place.section, split: next }) })
  const batch = dropUnused(model, blockId, ops, goneSections.flatMap(ownedNumbers), removedAt)
  return withNames(model, batch)
}

// A split section → filled with one panel again: everything inside it comes out (its dividers and
// their joints, every section in it, split or filled, with their openings and panels), the numbers
// its splits own (div_w_<k>, div_tenon_<k>, pos_<k>) and the glass numbers its glass read that
// nothing else uses go, and one opening and one panel go back as a new split would make them. The
// door's middle rail width stays, even when the root split made it (R17): the next root rails
// split uses it. `shop` and `ids` serve that panel, as for the other edits.
export function removeSplit(
  model: Model,
  blockId: string,
  sectionId: string,
  shop: ShopDefaults = SHOP_DEFAULTS,
  ids: IdMaker = randomIds,
): Op[] {
  const door = openDoor(model, blockId, shop, ids)
  const place = door?.places.find((p) => p.section.id === sectionId)
  if (!door || !place?.section.split) return []

  const ops = clearOps(place.section)
  const removedAt = ops.length
  const { x, y } = openingSize(door, place.bounds)
  const made = newSection(door, panelTemplate(door, place.section), place.bounds, [x[1] - x[0], y[1] - y[0]], sectionId)
  ops.push(...made.ops)
  ops.push({ op: 'set_block', block: replaceSection(keptNames(door.block, ops), sectionId, made.section) })
  const batch = dropUnused(model, blockId, ops, ownedNumbers(place.section), removedAt)
  return withNames(model, batch)
}
