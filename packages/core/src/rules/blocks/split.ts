// Splitting a section (build 1, door layouts, Task 7; door design §5.3-5.5; build 2a, Task 10): any
// section of a door, a face frame or a case can take N dividers, the count can change, and the split
// can come out again. Each edit is a pure function giving one batch of ordinary ops plus a
// `set_block`, so it is one undo step; it gives [] when nothing would change, never throws, and leaves
// refusing to validateOps (too many parts, no room for the dividers, tenons that would meet).
//
// A divider is its own board, placed as part k of n of a `divide` between its section's two bounds
// across the split, and spanning the other two along its length. What a divider is, the number its
// width follows, how it is joined and what a new section holds are its block's kit's (kits.ts): a
// door's middle rails and mullions are joined as its own joinery and grooved for the panels either
// side, and each new section gets a panel; a face frame's are joined as its rails are; a case's fixed
// shelves and partitions are housed as its joint choice says. Each new section gets its own opening,
// and a fill is made, taken out and moved through its kind's hooks (kits.ts).

import { applyOpInPlace } from '../../apply.js'
import type { Board } from '../../board.js'
import { worldAABB } from '../../geometry/aabb.js'
import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { SHOP_DEFAULTS, dividerTenonRule, type ShopDefaults } from '../../shop.js'
import { divideLayout, isDivideProblem } from '../divide.js'
import { evalNumberRule, namesIn, type NumberRule } from '../numberRules.js'
import type { Anchor, AxisRule, NamedNumber, Placement, Spacing } from '../schema.js'
import { linkTarget } from '../links.js'
import { boxExprs } from '../boxRules.js'
import { boardScopes, findNumber, numberKey, scopeOfOpening, type Scope } from '../scope.js'
import { childBounds, face, randomIds, replaceSection, type IdMaker, type SectionBounds, type SectionPlace } from './frame.js'
import { hooksOf, onFrame, openBlock, type FrameLaid, type Laid } from './kits.js'
import { SPLIT_OWNED, withNames } from './names.js'
import type { CaseBlock, Fill, FrameBlock, Section, Split } from './schema.js'
import { blockById, fillBoards } from './tree.js'

type Dir = Split['dir']
const EVEN: Spacing = { kind: 'even' }

// ── The block an edit works on ───────────────────────────────────────────────
// A door's frame, a face frame or a case, with its boards and sections at hand: kits.ts openBlock lays
// one out, with its kit (Laid). Shared with the edits that arrange a split's dividers (arrange.ts),
// what fills a door's section (fill.ts) and the kits.

export type Door = {
  model: Model
  block: FrameBlock | CaseBlock
  shop: ShopDefaults
  ids: IdMaker
  boards: Map<string, Board>
  places: SectionPlace[]
}

// A number's value, and whether there is one, as a reader in `scope` finds it (rules/scope.ts): a
// block's edits read the block's scope.
export const numberValue = (model: Model, scope: Scope, name: string): number => findNumber(model, scope, name)?.value ?? NaN
export const hasNumber = (model: Model, scope: Scope, name: string): boolean => findNumber(model, scope, name) !== undefined
// A block's own numbers are the ones it owns, the ones of the block it shares numbers with (a pair's
// second door reads the first's, and owns none), and, for a block in no other block, the piece's (a
// door on its own: a stored door's numbers may be the piece's); never those of a block it sits in (a
// face frame's, for a door in its opening). A number an edit makes when the block lacks it (a middle
// rail width, a divider's width or tenon, a set position, the glass numbers) is used when the block's
// own numbers have it, and is otherwise made in the block that owns its numbers: numberOwner, the
// block it shares numbers with, else the block itself. So a door's middle rail never follows the face
// frame's, a pair's second door never comes to own a number, and a stored door's own middle rail
// width is never shadowed by a new one.
export const numberOwner = (model: Model, blockId: string): string => blockById(model, blockId)?.shares ?? blockId
export function ownsNumber(model: Model, blockId: string, name: string): boolean {
  const owners = new Set<string | null>([blockId, numberOwner(model, blockId)])
  if (!blockById(model, blockId)?.parent) owners.add(null)
  return (model.piece?.numbers ?? []).some((n) => n.name === name && owners.has(n.block ?? null))
}
export const withWords = (text: string, words: string): string => (words ? `${text}, ${words}` : text)

// The two parts a split's dividers run between (their ends), low first, and the two they are spaced
// between, low first.
export const alongBounds = (b: SectionBounds, dir: Dir): [string, string] => (dir === 'rails' ? [b.left, b.right] : [b.bottom, b.top])
export const acrossBounds = (b: SectionBounds, dir: Dir): [string, string] => (dir === 'rails' ? [b.bottom, b.top] : [b.left, b.right])

// Every section of a subtree, parents before the sections they hold.
export const sectionsIn = (s: Section): Section[] => [s, ...(s.split?.sections ?? []).flatMap(sectionsIn)]

// ── Numbers ──────────────────────────────────────────────────────────────────

// A number a split reads, as it will be: its name, its value now, and the op that makes it when
// the block doesn't have it yet.
export type Num = { name: string; value: number; make: Op | null }

// The split's k: the first one no div_w_<k>, div_tenon_<k> or pos_<k> (Task 8's set position) of
// the block (`scope`, reading its scope) has, nor `taken` (numbers the batch makes before it),
// so a split's numbers share it and none is reused while it is still there.
export function freeK(model: Model, scope: Scope, taken: ReadonlySet<string> = new Set()): number {
  const used = (name: string) => hasNumber(model, scope, name) || taken.has(name)
  let k = 1
  while (used(`div_w_${k}`) || used(`div_tenon_${k}`) || used(`pos_${k}`)) k++
  return k
}

// A number the block makes, owned by the block that owns its numbers (numberOwner), its value as its
// rule gives it in the block's scope.
export function makeNumber(door: Door, name: string, rule: NumberRule, label: string, group: string, source: 'piece' | 'how_i_build' | 'block'): Num {
  const value = evalNumberRule(rule, door.model, door.block.id)
  return {
    name,
    value: typeof value === 'number' ? value : NaN,
    make: { op: 'set_number', name, rule, label, group, block: numberOwner(door.model, door.block.id), source },
  }
}

// ── Short tenons ─────────────────────────────────────────────────────────────

// An end of a frame's divider goes into a stile, or short into another divider (a mullion into the
// top or bottom rail counts as one: door design §5.4).
export type End = { into: string; short: boolean }

export const endsOf = (door: FrameLaid, bounds: SectionBounds, dir: Dir): End[] =>
  alongBounds(bounds, dir).map((into) => ({ into, short: into !== door.block.parts.stile_l && into !== door.block.parts.stile_r }))

// The divider tenon length a split's short ends take, div_tenon_<k>; null when no end is short (or
// the parts its short ends enter have no width number to read).
export function shortTenon(door: FrameLaid, ends: End[], k: number, words: string): Num | null {
  const widths = [...new Set(ends.filter((e) => e.short).flatMap((e) => door.boards.get(e.into)?.links['dims.w'] ?? []))]
  if (widths.length === 0) return null
  const rule = dividerTenonRule(door.shop, widths)
  return makeNumber(door, `div_tenon_${k}`, rule, withWords('Divider tenon length', words), 'Joints', 'how_i_build')
}

// R68: a split made with stub tenons or butt joints has no divider tenon length (there was no tenon
// length to shorten). When a tenon with a length is chosen on its dividers, the split gets one, as a
// split made with tenons has it: div_tenon_<k> (its width number's k where that is free) and the
// block naming it, for the front of the batch that changes the joints, so they can follow it.
// `model` is the frame (a door's or a face frame's) as the batch leaves it before these ops (its
// tenon length made first when it had none). A split that has one gives no ops and its own name; one
// with no short end, or in a block that isn't a frame, gives no ops and null. `value` is what the
// number comes to.
export function splitTenonOps(
  model: Model,
  blockId: string,
  sectionId: string,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): { ops: Op[]; tenon: string | null; value: number | null } {
  const laid = openBlock(model, blockId, shop, ids)
  const door = laid && onFrame(laid) ? laid : null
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

// ── Sections ─────────────────────────────────────────────────────────────────

// The opening inside four bounds, [across, up], from the boards as they stand (NaN when one is gone).
export function openingSize(door: Pick<Door, 'boards'>, b: SectionBounds): { x: [number, number]; y: [number, number] } {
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

// Divider `index` of `count` across a split, spaced as `spacing` between the faces of the section's
// two bounds across it that face each other: the rule a kit's divider is placed across by.
export function dividedAcross(bounds: SectionBounds, dir: Dir, index: number, count: number, spacing: Spacing): AxisRule {
  const [from, to] = acrossBounds(bounds, dir)
  return { rule: 'divide', index, count, from: face(from, 'max'), to: face(to, 'min'), spacing }
}

// A section a split keeps, with its place among the split's sections after the edit.
type Kept = { section: Section; at: number }

// The fill a new section at `at` in a split is made like (R41b): that of the nearest section the split
// keeps whose opening will be the new one's size (`sizes`, by place in the split after the edit) and
// whose fill the kit copies, the lower on a tie; null when none is. A split made fresh (splitOps:
// splitSection, sameInSiblings) keeps no section, so its new fills are all made for their own size (R13).
function keptLike(laid: Laid, kept: Kept[], sizes: [number, number][], at: number): Fill | null {
  const same = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6
  const near = kept
    .filter((k) => k.section.fill && laid.kit.copies.includes(k.section.fill.kind) && sizes[k.at] && same(sizes[k.at], sizes[at]))
    .sort((p, q) => Math.abs(p.at - at) - Math.abs(q.at - at) || p.at - q.at)
  return near[0]?.section.fill ?? null
}

// A new section at `at` of a split of section `within` (filled, for a split made fresh; split, for
// one that grows or comes out), bounded by `bounds`: its own opening, and the fill its kind's hooks
// make there (FillHooks.fillNew), like a kept one of its size (keptLike), else like the first fill in
// `within` the kit copies, else the kit's empty fill with nothing to copy. Its record: a new section
// unless `id` is given.
export function fillSection(
  laid: Laid,
  within: Section,
  kept: Kept[],
  sizes: [number, number][],
  at: number,
  bounds: SectionBounds,
  id?: string,
): { ops: Op[]; section: Section } {
  const like = keptLike(laid, kept, sizes, at)
  const first = sectionsIn(within).find((s) => s.fill && laid.kit.copies.includes(s.fill.kind))?.fill ?? null
  const template = like ?? first
  const opening = laid.ids('opn_')
  const made = hooksOf(template?.kind ?? laid.kit.emptyFill).fillNew(laid, template, bounds, opening, { size: sizes[at], same: like !== null })
  return { ops: made.ops, section: { id: id ?? laid.ids('sec_'), split: null, fill: made.fill } }
}

// ── Taking parts out ─────────────────────────────────────────────────────────

// Everything in a section's subtree comes out, the section's own fill or dividers included, in an
// order each op can take: the fills (each as its kind's hooks clear it: panels, glass and its stops,
// shelves), then their openings, then the dividers, a nested split's before those it stands against.
// A board's joints go with it.
export function clearOps(laid: Laid, section: Section): Op[] {
  const leaves = sectionsIn(section).flatMap((s) => (s.fill ? [s.fill] : []))
  const dividers = (s: Section): string[] => [...(s.split?.sections ?? []).flatMap(dividers), ...(s.split?.dividers ?? [])]
  return [
    ...leaves.flatMap((f) => hooksOf(f.kind).clear(laid, f)),
    ...leaves.map((f): Op => ({ op: 'remove_opening', id: f.opening })),
    ...dividers(section).map((id): Op => ({ op: 'remove_board', id })),
  ]
}

// The block as `ops` leave it: its `renamed` names no board they take away (Brian's name goes with
// the part).
export function keptNames<B extends FrameBlock | CaseBlock>(block: B, ops: Op[]): B {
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

// Of `candidates`, the numbers of block `blockId` (as its scope finds them) that `after` (the model as
// the batch leaves it, numbers still in) no longer uses: none of its boards' or joints' links (a
// `-name` link reads `name`), openings, block records (a frame's or a case's splits), blocks' boxes or
// other numbers' rules reads it, each reading in its own scope (rules/scope.ts), so another block's
// number of the same name is no use of this one. Listed in an order they can be removed in: a number
// before those its rule reads.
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
      [...(b.type === 'frame' || b.type === 'case' ? splitNumbers(b.root) : []), ...boxExprs(b.box).flatMap((e) => namesIn(e))].flatMap((name) => keyIn(b.id, name)),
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

// `ops`, with the split-owned numbers (SPLIT_OWNED) and the glass numbers (GLASS_NUMBERS) of block
// `blockId` among `candidates` they leave unused removed after `at` of them, each by its block. The
// door's middle rail width is the door's, not its root split's (R17): it stays, as a face frame's does.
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
// widths its parts enter and the kind of each joint stay as they are): every opening bounded by
// `from` is replaced by one bounded by `to` (its fill moved across); every part in it placed against
// `from` is placed against `to`, and against an opening replaced (a panel filling it, a case's
// shelves spaced in it), against the new one; what else a fill holds there that anchors to its old
// opening follows it through its kind's hooks (FillHooks.move); and every joint into `from` goes into
// `to`, keeping its id.
function moveSection(laid: Laid, section: Section, from: string, to: string): { ops: Op[]; section: Section } {
  const openings = new Map<string, string>() // old opening id → new
  const swap = (a: Anchor): Anchor => {
    if (a.of === from) return { ...a, of: to }
    const opening = openings.get(a.of)
    return opening ? { ...a, of: opening } : a
  }
  const swapRule = (r: AxisRule): AxisRule => (r.rule === 'at' ? { ...r, to: swap(r.to) } : { ...r, from: swap(r.from), to: swap(r.to) })
  const all = sectionsIn(section)
  const parts = new Set(all.flatMap((s) => [...(s.split?.dividers ?? []), ...(s.fill ? fillBoards(s.fill) : [])]))

  const ops: Op[] = []
  for (const s of all) {
    const o = s.fill && laid.model.openings.find((x) => x.id === s.fill!.opening)
    if (o?.kind !== 'rect' || ![...o.lo, ...o.hi].some((a) => a.of === from)) continue
    const id = laid.ids('opn_')
    ops.push({ op: 'add_opening', opening: { ...o, id, lo: [swap(o.lo[0]), swap(o.lo[1])], hi: [swap(o.hi[0]), swap(o.hi[1])] } })
    openings.set(o.id, id)
  }
  for (const id of parts) {
    const p = laid.boards.get(id)?.place
    if (!p || p.kind === 'mirror') continue
    const next: Placement =
      p.kind === 'axes'
        ? { ...p, x: swapRule(p.x), y: swapRule(p.y), z: swapRule(p.z) }
        : { ...p, opening: openings.get(p.opening) ?? p.opening, ...(p.across ? { across: swapRule(p.across) } : {}) }
    if (JSON.stringify(next) !== JSON.stringify(p)) ops.push({ op: 'set_placement', id, place: next })
  }
  for (const s of all) {
    const moved = s.fill && openings.get(s.fill.opening)
    if (s.fill && moved) ops.push(...hooksOf(s.fill.kind).move(laid, s.fill, moved))
  }
  for (const id of openings.keys()) ops.push({ op: 'remove_opening', id })
  for (const j of laid.model.joints) {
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

// A filled section → split by `count` rails (running across the block) or mullions (up it), evenly
// spaced, one batch:
//   1-5. splitOps: the fill out, the split's numbers, the dividers, their joints, a fill in each new
//        section;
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
  const laid = openBlock(model, blockId, shop, ids)
  const place = laid?.places.find((p) => p.section.id === sectionId)
  if (!laid || !place?.section.fill || place.section.split || !Number.isInteger(count) || count < 1) return []
  const made = splitOps(laid, place, dir, count, freeK(model, blockId))
  const ops: Op[] = [...made.ops, { op: 'set_block', block: replaceSection(keptNames(laid.block, made.ops), sectionId, made.section) }]
  return withNames(model, dropUnused(model, blockId, ops, ownedNumbers(place.section), clearOps(laid, place.section).length), ids)
}

// The ops that split a filled section, and the section as they leave it (split, its id kept):
//   1. the section's fill out (as its kind's hooks clear it), then its opening;
//   2. the split's numbers, where the block lacks them: its width (the kit's widthNumber; `shared`
//      instead when given, a width number the split shares with others), and its divider tenon
//      length (the kit's tenonNumber: a door's or a tenoned face frame's, when an end is short); the
//      numbers it makes take `k`;
//   3. the dividers, each with its joints (the kit's divider);
//   4. an opening and a fill for each new section (fillSection), like the fill it replaces where the
//      kit copies it (a door's section that held glass gets panels: Task 9's edit sets glass again).
export function splitOps(laid: Laid, place: SectionPlace, dir: Dir, count: number, k: number, shared?: Num): { ops: Op[]; section: Section } {
  const { bounds } = place
  const { kit } = laid
  const ops: Op[] = clearOps(laid, place.section)

  const width = shared ?? kit.widthNumber(laid, place, dir, k)
  const tenon = kit.tenonNumber(laid, place, dir, k)
  for (const n of [width, tenon]) if (n?.make) ops.push(n.make)

  const made = Array.from({ length: count }, (_, i) => kit.divider(laid, place, dir, width, dividedAcross(bounds, dir, i, count, EVEN), tenon?.name ?? null))
  const dividers = made.map((d) => d.board.id)
  ops.push(...made.map((d): Op => ({ op: 'add_board', board: d.board })))
  ops.push(...made.flatMap((d) => d.joints.map((joint): Op => ({ op: 'add_joint', joint }))))

  const sizes = sectionSizes(laid, bounds, dir, count, width.value, EVEN)
  const sections = sizes.map((_, i) => {
    const filled = fillSection(laid, place.section, [], sizes, i, childBounds(bounds, { dir, dividers }, i))
    ops.push(...filled.ops)
    return filled.section
  })

  const split: Split = { dir, dividers, spacing: EVEN, width: width.name, tenon: tenon?.name ?? null, sections }
  return { ops, section: { id: place.section.id, split, fill: null } }
}

// A split section → `count` dividers; 0 removes the split (removeSplit). Dividers come and go at
// the end of the split opposite its spacing's `from` (the top or right end for an even split),
// and so do sections: the section at that end keeps everything in it and moves to its new
// neighbour (moveSection), and the sections between come or go, a section that goes taking
// everything inside it and the split numbers only it used. A new divider is the kit's, joined as the
// split's first divider is. Every divider's place in the split is rewritten into its rule. A split
// at a set position has no count: [] (Task 8 spaces it evenly again first).
export function setSplitCount(
  model: Model,
  blockId: string,
  sectionId: string,
  count: number,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  const laid = openBlock(model, blockId, shop, ids)
  const place = laid?.places.find((p) => p.section.id === sectionId)
  const split = place?.section.split
  if (!laid || !place || !split) return []
  if (count === 0) return removeSplit(model, blockId, sectionId, shop, ids)
  const n = split.dividers.length
  if (split.spacing.kind === 'set' || !Number.isInteger(count) || count < 1 || count === n) return []
  const spacing: Spacing = split.spacing
  const { bounds } = place
  const low = spacing.kind !== 'even' && spacing.from === 'max' // the split changes at its low end
  const d = split.dividers
  const s = split.sections

  // New dividers (at the changing end, each at its place among the dividers after), each with the
  // joints the split's first divider has (its joint choice: the kit's divider).
  const width: Num = { name: split.width, value: numberValue(model, blockId, split.width), make: null }
  const ops: Op[] = []
  const fresh: string[] = []
  for (let j = 0; j < count - n; j++) {
    const rule = dividedAcross(bounds, split.dir, low ? j : n + j, count, spacing)
    const made = laid.kit.divider(laid, place, split.dir, width, rule, split.tenon)
    fresh.push(made.board.id)
    ops.push({ op: 'add_board', board: made.board }, ...made.joints.map((joint): Op => ({ op: 'add_joint', joint })))
  }

  // The dividers and sections after, the section at the changing end, and what goes.
  const cut = n - count // dividers going, when positive
  const dividers = low ? (cut > 0 ? d.slice(cut) : [...fresh, ...d]) : cut > 0 ? d.slice(0, count) : [...d, ...fresh]
  const goneDividers = cut > 0 ? (low ? d.slice(0, cut) : d.slice(count)) : []
  const goneSections = cut > 0 ? (low ? s.slice(1, cut + 1) : s.slice(count, n)) : []
  const edge = low ? s[0] : s[n]
  const [oldNeighbour, newNeighbour] = low ? [d[0], dividers[0]] : [d[n - 1], dividers[count - 1]]

  // The dividers kept, each told its new place in the split.
  for (const id of dividers) {
    const p = laid.boards.get(id)?.place
    if (fresh.includes(id) || p?.kind !== 'axes') continue
    const rule = split.dir === 'rails' ? p.y : p.x
    if (rule.rule !== 'divide') continue
    const next = { ...rule, index: dividers.indexOf(id), count }
    if (next.index === rule.index && next.count === rule.count) continue
    ops.push({ op: 'set_placement', id, place: split.dir === 'rails' ? { ...p, y: next } : { ...p, x: next } })
  }
  const moved = moveSection(laid, edge, oldNeighbour, newNeighbour)
  ops.push(...moved.ops)
  ops.push(...goneSections.flatMap((x) => clearOps(laid, x)), ...goneDividers.map((id): Op => ({ op: 'remove_board', id })))
  const removedAt = ops.length

  // New sections between the edge section and the dividers that stay, each filled like a kept
  // section its size (fillSection).
  const sizes = sectionSizes(laid, bounds, split.dir, count, width.value, spacing)
  const kept = low
    ? s.map((section, k) => ({ section, at: k === 0 ? 0 : k + count - n }))
    : s.map((section, k) => ({ section, at: k === n ? count : k }))
  const added = Array.from({ length: Math.max(0, count - n) }, (_, i) => {
    const at = low ? 1 + i : n + i
    const made = fillSection(laid, place.section, kept, sizes, at, childBounds(bounds, { dir: split.dir, dividers }, at))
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
  ops.push({ op: 'set_block', block: replaceSection(keptNames(laid.block, ops), sectionId, { ...place.section, split: next }) })
  const batch = dropUnused(model, blockId, ops, goneSections.flatMap(ownedNumbers), removedAt)
  return withNames(model, batch, ids)
}

// A split section → filled again: everything inside it comes out (its dividers and their joints,
// every section in it, split or filled, with their openings and fills), the numbers its splits own
// (div_w_<k>, div_tenon_<k>, pos_<k>) and the glass numbers its glass read that nothing else uses
// go, and one opening and one fill go back as a new split would make them (fillSection: a door's
// panel, a face frame's or a case's first fill copied). The door's middle rail width stays, even when
// the root split made it (R17): the next root rails split uses it. `shop` and `ids` serve that fill,
// as for the other edits.
export function removeSplit(
  model: Model,
  blockId: string,
  sectionId: string,
  shop: ShopDefaults = SHOP_DEFAULTS,
  ids: IdMaker = randomIds,
): Op[] {
  const laid = openBlock(model, blockId, shop, ids)
  const place = laid?.places.find((p) => p.section.id === sectionId)
  if (!laid || !place?.section.split) return []

  const ops = clearOps(laid, place.section)
  const removedAt = ops.length
  const { x, y } = openingSize(laid, place.bounds)
  const made = fillSection(laid, place.section, [], [[x[1] - x[0], y[1] - y[0]]], 0, place.bounds, sectionId)
  ops.push(...made.ops)
  ops.push({ op: 'set_block', block: replaceSection(keptNames(laid.block, ops), sectionId, made.section) })
  const batch = dropUnused(model, blockId, ops, ownedNumbers(place.section), removedAt)
  return withNames(model, batch, ids)
}
