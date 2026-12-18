// Part names (build 1, door layouts, Task 6; door design §5.2). What a part of a door is called
// follows from where it is in the layout: "Left stile", "Lock rail", "Mullion, top section",
// "Panel, upper section". The layout edits make parts with these names and append nameOps to each
// batch, so the names follow the layout as it changes. A part Brian renamed is in its block's
// `renamed` and keeps his name. The numbers a split owns are labelled with the same words
// ("Mullion width, top section"), and labelOps keeps them in step the same way. withNames, which
// every layout edit ends with, also brings the stepped shoulders at rabbet-first glass corners into
// line with the layout (frame.ts shoulderOps), a cabinet's hinges into line with its doors
// (openingFill.ts hingeWork), a cabinet's slide spacers and supports into line with its drawers
// (drawer.ts drawerWork), and the name of each block an opening holds into line with where it is (tree.ts
// blockWords: "Door, lower").

import type { Model } from '../../model.js'
import type { Op, SetNumberOp } from '../../ops.js'
import { validateOps } from '../../validators.js'
import { applyOps } from '../../apply.js'
import type { Block, CaseBlock, DrawerBoxBlock, FrameBlock, SlabBlock } from './schema.js'
import { nestsIn, partRoles, randomIds, sectionPlaces, shoulderOps, type BlockPartRole, type IdMaker } from './frame.js'
import { blockWords, holderOf, isFaceFrame } from './tree.js'
import { glueWork, hingeWork } from './openingFill.js'
import { drawerWork } from './drawer.js'
import { findNumber, numberKey } from '../scope.js'
import type { BoxOf } from '../anchors.js'
import { boxesOf } from '../blockBoxes.js'
import { isHinge } from '../hardware.js'
import type { Box3 } from '../boxRules.js'

// A door taller than this (its block's box) is a passage door, whose middle rails are a lock rail
// and intermediate rails; a lock rail's centre is this far from the door's bottom.
const PASSAGE_HEIGHT = 60
const LOCK_RAIL: [number, number] = [30, 42]
const EPS = 1e-9

// Each board the block names, by id, with its name. A board in `renamed` keeps its own; the rest:
//   - stiles: "Left stile" and "Right stile"; with hinges (of any kind: butt or concealed) on one of
//     them, it is the "Hinge stile" and the other the "Lock stile";
//   - rails: "Top rail" and "Bottom rail";
//   - rail dividers: on a door taller than 60″ (its block's box, which is the piece's for a door on
//     its own), "Lock rail" when centred 30″–42″ from the door's bottom,
//     else "Intermediate rail"; on a shorter door, "Middle rail", with the section words of its
//     split when it is nested: "Middle rail, left section". A lock or intermediate rail takes its
//     section words only when another shares its name. Rails that still share a name are numbered
//     from the top: "Middle rail 1";
//   - mullions: "Mullion" (all of a split alike, so the cut list can say "Mullion ×3"), with the
//     section words of their split when the door has more than one mullion split: "Mullion, top section";
//   - fills: "Panel", "Glass" and "Glass stop", with their section's words when the door has more
//     than one of that kind: "Panel, upper section".
// A face frame's parts are named as a door's (build 1's frame names), but its stiles are always the
// left and the right, and its middle rails never a lock rail. A slab block's board is the "Door", or
// in an opening the "Fixed front" or the "Drawer front".
// A case's parts are named by their role (roleNames), and so are a drawer box's: "Box front", "Left
// side", "Right side", "Bottom", "Back", "Slide spacer", "Runner". `boxOf` gives the boxes of the model's blocks
// (the evaluated model's, rules/blockBoxes.ts), worked out only for a block with a box of its own.
export function partNames(model: Model, block: Block, boxOf: BoxOf = boxesOf(model)): Record<string, string> {
  const renamed = new Set(block.renamed)
  const names =
    block.type === 'slab'
      ? { [block.parts.slab]: slabName(model, block) }
      : block.type === 'case' || block.type === 'drawer_box'
        ? roleNames(block)
        : frameNames(model, block, renamed, boxOf)
  for (const id of Object.keys(names)) {
    const own = renamed.has(id) ? model.boards.find((b) => b.id === id)?.name : undefined
    if (own !== undefined) names[id] = own
  }
  return names
}

function slabName(model: Model, block: SlabBlock): string {
  const fill = holderOf(model, block.id)?.section.fill
  if (fill?.kind === 'fixed') return 'Fixed front'
  if (fill?.kind === 'drawer' && fill.front === block.id) return 'Drawer front'
  return 'Door'
}

// A block's box: the piece's for a block whose box is the piece's; else as `boxOf` has it (none for
// a box the rules couldn't work out).
function boxOfBlock(model: Model, block: Block, boxOf: BoxOf): Box3 | undefined {
  if (block.box.kind !== 'piece') return boxOf(block.id)
  const size = model.piece?.size
  return size ? { min: [0, 0, 0], max: [...size] } : undefined
}

// The names a frame's parts take from where they are. A renamed rail is left out of the sharing
// and the numbering: the others are named as if it weren't there.
function frameNames(model: Model, block: FrameBlock, renamed: Set<string>, boxOf: BoxOf): Record<string, string> {
  const names: Record<string, string> = {}
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const { stile_l, stile_r, rail_top, rail_bottom } = block.parts

  const door = !isFaceFrame(block) // a stored door has no `use` (tree.ts)
  const hinged = door ? [stile_l, stile_r].filter((id) => (model.hardware ?? []).some((h) => h.on === id && isHinge(h.type))) : []
  const stileName = (id: string, side: string): string =>
    hinged.length === 1 ? (hinged[0] === id ? 'Hinge stile' : 'Lock stile') : `${side} stile`
  names[stile_l] = stileName(stile_l, 'Left')
  names[stile_r] = stileName(stile_r, 'Right')
  names[rail_top] = 'Top rail'
  names[rail_bottom] = 'Bottom rail'

  const places = sectionPlaces(block)
  // A mullion split nested in its parent's row is part of that group, not one of its own.
  const mullionGroups = places.filter((p) => p.section.split?.dir === 'mullions' && !(p.parent && nestsIn(p.section, p.parent.split!))).length
  const count = (kind: 'panel' | 'glass' | 'stops') =>
    places.filter(({ section: { fill } }) => (kind === 'stops' ? fill?.kind === 'glass' && fill.stops.length > 0 : fill?.kind === kind)).length
  const fills = { panel: count('panel'), glass: count('glass'), stops: count('stops') }
  const withWords = (text: string, words: string[], several: boolean): string =>
    several && words.length > 0 ? `${text}, ${words.join(', ')}` : text

  // Where a board stands: its centre, from the evaluated model; and the door's box it stands in.
  const centre = (id: string, axis: 0 | 1): number => boards.get(id)?.transform.pos[axis] ?? 0
  const box = boxOfBlock(model, block, boxOf)
  const bottom = box?.min[1] ?? 0
  const passage = door && (box ? box.max[1] - box.min[1] : 0) > PASSAGE_HEIGHT
  // Each rail divider not renamed: its name before any words, and the words of its split's section.
  const rails: { id: string; base: string; words: string[] }[] = []

  for (const { section, words } of places) {
    const split = section.split
    if (split?.dir === 'rails') {
      for (const id of split.dividers) {
        const y = centre(id, 1) - bottom
        const lock = y >= LOCK_RAIL[0] - EPS && y <= LOCK_RAIL[1] + EPS
        const base = passage ? (lock ? 'Lock rail' : 'Intermediate rail') : 'Middle rail'
        names[id] = base
        if (!renamed.has(id)) rails.push({ id, base, words })
      }
    }
    if (split?.dir === 'mullions') {
      for (const id of split.dividers) names[id] = withWords('Mullion', words, mullionGroups > 1)
    }
    const fill = section.fill
    if (fill?.kind === 'panel') names[fill.board] = withWords('Panel', words, fills.panel > 1)
    if (fill?.kind === 'glass') {
      names[fill.board] = withWords('Glass', words, fills.glass > 1)
      for (const stop of fill.stops) names[stop] = withWords('Glass stop', words, fills.stops > 1)
    }
  }

  // A nested middle rail says its section; a lock or intermediate rail only when another shares its
  // name. Rails whose names are still shared are then numbered from the top (left to right at one
  // height), the number after the rail: "Middle rail 1, left section".
  const tally = (texts: string[]): Map<string, number> => {
    const n = new Map<string, number>()
    for (const t of texts) n.set(t, (n.get(t) ?? 0) + 1)
    return n
  }
  const bases = tally(rails.map((r) => r.base))
  const said = rails.map((r) => ({ ...r, words: r.base === 'Middle rail' || bases.get(r.base)! > 1 ? r.words : [] }))
  const full = (r: { base: string; words: string[] }, n?: number): string =>
    withWords(n === undefined ? r.base : `${r.base} ${n}`, r.words, true)
  const shared = tally(said.map((r) => full(r)))
  const counted = new Map<string, number>()
  const fromTop = [...said].sort((p, q) => centre(q.id, 1) - centre(p.id, 1) || centre(p.id, 0) - centre(q.id, 0))
  for (const r of fromTop) {
    const text = full(r)
    if (shared.get(text)! < 2) {
      names[r.id] = text
      continue
    }
    counted.set(text, (counted.get(text) ?? 0) + 1)
    names[r.id] = full(r, counted.get(text))
  }
  return names
}

// A case's parts, by their role (cabinets design §5.2): "Left side", "Right side", "Bottom", "Back",
// "Top", "Front stretcher", "Back stretcher", "Nailer"; the base's "Base front", "Base back", "Left
// base rail", "Right base rail" or "Toe kick"; a "Slide support"; a fixed "Shelf" or a "Partition"
// dividing the interior; an "Adjustable shelf". A drawer box's (§5.4): its "Box front", "Left side",
// "Right side", "Bottom" and "Back", a "Slide spacer", a "Runner".
function roleNames(block: CaseBlock | DrawerBoxBlock): Record<string, string> {
  const names: Record<string, string> = {}
  for (const [id, role] of partRoles(block)) {
    const name = roleName(role)
    if (name !== null) names[id] = name
  }
  return names
}

const BASE_NAMES = { front: 'Base front', back: 'Base back', left_rail: 'Left base rail', right_rail: 'Right base rail', toe_kick: 'Toe kick' }

function roleName(r: BlockPartRole): string | null {
  switch (r.role) {
    case 'side':
      return r.side === 'left' ? 'Left side' : 'Right side'
    case 'bottom':
      return 'Bottom'
    case 'back':
      return 'Back'
    case 'top':
      return 'Top'
    case 'stretcher':
      return r.which === 'front' ? 'Front stretcher' : 'Back stretcher'
    case 'nailer':
      return 'Nailer'
    case 'base':
      return BASE_NAMES[r.which]
    case 'support':
      return 'Slide support'
    case 'divider':
      return r.dir === 'rails' ? 'Shelf' : 'Partition'
    case 'shelf':
      return 'Adjustable shelf'
    case 'front':
      return 'Box front'
    case 'spacer':
      return 'Slide spacer'
    case 'runner':
      return 'Runner'
    default:
      return null // a frame's roles: never a case's or a drawer box's
  }
}

// The renames `pending` brings: once it applies, each board of a block whose name partNames gives
// differs from the one it has, and that isn't renamed (Brian's name stays) or locked (a locked part
// refuses an edit, so renaming it would refuse the whole batch). Appended to a layout edit's batch.
// [] when `pending` would be refused: the batch is turned down whole, and its names with it.
export function nameOps(model: Model, pending: Op[]): Op[] {
  const after = settle(model, pending)
  return after ? renames(after) : []
}

// Then each block an opening holds whose name isn't the one blockWords gives it, the record with its
// new name.
function renames(after: Model, boxOf: BoxOf = boxesOf(after)): Op[] {
  const boards = new Map(after.boards.map((b) => [b.id, b]))
  const out: Op[] = []
  for (const block of after.blocks ?? []) {
    const renamed = new Set(block.renamed)
    for (const [id, name] of Object.entries(partNames(after, block, boxOf))) {
      const b = boards.get(id)
      if (!b || renamed.has(id) || b.locked || b.name === name) continue
      out.push({ op: 'update_board', id, patch: { name } })
    }
  }
  for (const block of after.blocks ?? []) {
    const name = blockWords(after, block.id)
    if (name !== block.name) out.push({ op: 'set_block', block: { ...block, name } })
  }
  return out
}

// A layout edit's batch, then the hinges it moves, adds or takes away (openingFill.ts hingeWork: new
// ones take their ids from `ids`), the strips its placed fronts' new or resized panels are glued from
// (glueWork, against `model`: a count chosen by hand stays until the panel's size changes), the
// slide spacers and supports its drawers call for (drawer.ts drawerWork: new ones take their ids from
// `ids`), the
// renames and relabels it brings (nameOps, labelOps) and the stepped shoulders its glass calls for
// (shoulderOps), worked out on the one model it leaves (the hinges change nothing but its hardware,
// the strips nothing but its panels' glue-up, the spacers and supports nothing but themselves and
// the drawer boxes' and the case's records). A number the batch makes takes its label in the op that makes it. Numbers are told apart by
// their keys, their block and their name (rules/scope.ts).
export function withNames(model: Model, batch: Op[], ids: IdMaker = randomIds): Op[] {
  const settled = settle(model, batch)
  if (!settled) return batch
  const boxOf = boxesOf(settled) // the boxes of the blocks as the batch leaves them, worked out once
  const hinges = hingeWork(settled, boxOf, ids)
  const glue = glueWork(settled, boxOf, { model, boxOf: boxesOf(model) }) // a count he chose stays until the panel's size changes
  const supports = drawerWork(settled, boxOf, ids)
  const glued = { ...settled, hardware: hinges.hardware, boards: glue.boards }
  const after = supports.length > 0 ? applyOps(glued, supports).model : glued
  const had = numberKeys(model)
  const labels = relabels(model, after, boxOf)
  const key = (o: SetNumberOp): string => numberKey({ block: o.block ?? null, name: o.name })
  const made = new Map(labels.filter((o) => !had.has(key(o))).map((o) => [key(o), o.label]))
  const labelled = batch.map((op): Op => (op.op === 'set_number' && op.label !== undefined && made.has(key(op)) ? { ...op, label: made.get(key(op)) } : op))
  return [
    ...labelled,
    ...hinges.ops,
    ...glue.ops,
    ...supports,
    ...renames(after, boxOf),
    ...shoulderOps(after),
    ...labels.filter((o) => had.has(key(o))),
  ]
}

const numberKeys = (model: Model): Set<string> => new Set((model.piece?.numbers ?? []).map(numberKey))

// The model `pending` leaves, evaluated; null when it would be refused.
function settle(model: Model, pending: Op[]): Model | null {
  const checked = validateOps(pending, model)
  return checked.ok ? applyOps(model, checked.ops).model : null
}

// ── Number labels ────────────────────────────────────────────────────────────

// The numbers a split owns, made for it alone: a divider width, a divider tenon length, a set
// position. The door's middle rail width is the door's, not its root split's (R17).
export const SPLIT_OWNED = /^(div_w|div_tenon|pos)_\d+$/

// The words the sections in `lists` share, from the outside in.
function sharedWords(lists: string[][]): string[] {
  const [first = [], ...rest] = lists
  let n = 0
  while (n < first.length && rest.every((words) => words[n] === first[n])) n++
  return first.slice(0, n)
}

// A set position's label: its divider's name and the edge it is measured from.
export const positionLabel = (name: string, dir: 'rails' | 'mullions'): string =>
  `${name}, centre from the ${dir === 'rails' ? 'bottom' : 'left'}`

// The label each number a split owns takes from where it is, by its key (the number its block's
// scope finds):
//   - a divider width, "Mullion width" or "Middle rail width" (a case's "Partition thickness" or
//     "Shelf thickness"), and a divider tenon length, "Divider tenon length", with the words the
//     sections of the splits that use it share: "Mullion width, top section"; a width every row's
//     mullions share has none;
//   - a set position, the name its divider has once the names follow (partNames; a locked part
//     keeps its own), and the edge it is measured from: "Lock rail, centre from the bottom",
//     "Mullion, centre from the left".
function splitLabels(model: Model, boxOf: BoxOf = boxesOf(model)): Map<string, string> {
  const labels = new Map<string, string>()
  const users = new Map<string, { text: string; words: string[][] }>()
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const keyIn = (block: string, name: string): string | null => {
    const n = findNumber(model, block, name)
    return n ? numberKey(n) : null
  }
  const use = (block: string, name: string, text: string, words: string[]) => {
    const key = keyIn(block, name)
    if (!SPLIT_OWNED.test(name) || key === null) return
    const u = users.get(key) ?? { text, words: [] }
    u.words.push(words)
    users.set(key, u)
  }
  for (const block of model.blocks ?? []) {
    if (block.type === 'slab' || block.type === 'drawer_box') continue
    const names = partNames(model, block, boxOf)
    const widths = block.type === 'case' ? ['Shelf thickness', 'Partition thickness'] : ['Middle rail width', 'Mullion width']
    for (const { section, words } of sectionPlaces(block)) {
      const split = section.split
      if (!split) continue
      use(block.id, split.width, widths[split.dir === 'mullions' ? 1 : 0], words)
      if (split.tenon) use(block.id, split.tenon, 'Divider tenon length', words)
      const at = split.spacing.kind === 'set' && SPLIT_OWNED.test(split.spacing.at) ? keyIn(block.id, split.spacing.at) : null
      if (at !== null) {
        const b = boards.get(split.dividers[0])
        const name = b?.locked ? b.name : (names[split.dividers[0]] ?? b?.name ?? split.dividers[0])
        labels.set(at, positionLabel(name, split.dir))
      }
    }
  }
  for (const [name, { text, words }] of users) {
    const shared = sharedWords(words)
    labels.set(name, shared.length > 0 ? `${text}, ${shared.join(', ')}` : text)
  }
  return labels
}

// The relabels `pending` brings: once it applies, each number a split owns whose words changed
// (its sections moved, or its divider's name did) takes the label splitLabels gives it. A number
// whose words stay keeps the label it has, whatever it says. Sent with its value as it stands (a
// label alone is nothing to set), and whether it follows its rule. Appended to a layout edit's
// batch with nameOps; [] when `pending` would be refused.
export function labelOps(model: Model, pending: Op[]): Op[] {
  const after = settle(model, pending)
  return after ? relabels(model, after) : []
}

function relabels(model: Model, after: Model, boxOf: BoxOf = boxesOf(after)): SetNumberOp[] {
  const was = splitLabels(model)
  const had = numberKeys(model)
  const out: SetNumberOp[] = []
  for (const [key, label] of splitLabels(after, boxOf)) {
    const n = after.piece?.numbers.find((x) => numberKey(x) === key)
    if (!n || n.label === label || (had.has(key) && was.get(key) === label)) continue
    out.push({ op: 'set_number', name: n.name, block: n.block ?? null, label, value: n.value, ...(n.rule ? { follows: n.follows } : {}) })
  }
  return out
}
