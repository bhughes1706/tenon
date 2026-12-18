// Arranging a split's dividers (build 1, door layouts, Task 8; door design §5.3): a divider set to
// a typed position, spaced evenly again, a split's spacing changed, and a split made again in the
// other panels of its row ("Do the same in the other 2 panels"). Like the edits in split.ts, each
// is a pure function giving one batch of ordinary ops plus a `set_block`, so it is one undo step;
// it gives [] when nothing would change, never throws, and leaves refusing to validateOps (a
// position inside a rail, openings that can't be spaced as set).
//
// A divider at a set position is its own split of one, placed `at` its centre from the door's
// bottom (rails) or left (mullions) edge, its offset following a number of its own (pos_<k>). The
// dividers that shared its split stay evenly spaced either side of it, each side an even split
// nested in its section with the split's width and tenon numbers (option b): the door keeps every
// part and its id, joints, openings, panels, names and hardware, and reads as one row (nestsIn).
// Every divider's `divide` index and count are its place in its split's dividers, low first.

import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { SHOP_DEFAULTS, type ShopDefaults } from '../../shop.js'
import type { AxisRule, Spacing } from '../schema.js'
import { face, nestsIn, randomIds, replaceSection, rowOf, type IdMaker, type SectionPlace } from './frame.js'
import { positionLabel, withNames } from './names.js'
import type { Section, Split } from './schema.js'
import { openBlock, type Laid } from './kits.js'
import { acrossBounds, dropUnused, freeK, keptNames, numberOwner, numberValue, ownedNumbers, splitOps, type Num } from './split.js'
import { findNumber } from '../scope.js'

type Dir = Split['dir']
const EVEN: Spacing = { kind: 'even' }
const axisOf = (dir: Dir): 'x' | 'y' => (dir === 'rails' ? 'y' : 'x')

// The same value, whatever order its keys were written in.
const canon = (v: unknown): string =>
  JSON.stringify(v, (_key, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => p.localeCompare(q))) : x,
  )
const same = (a: unknown, b: unknown): boolean => canon(a) === canon(b)

// The split section holding divider `id`.
const holding = (door: Laid, id: string): SectionPlace | undefined => door.places.find((p) => p.section.split?.dividers.includes(id))

// Divider `id` placed across its split by `rule` (its length along the split stays as it is); no op
// when it is there already.
function placeAcross(door: Laid, id: string, dir: Dir, rule: AxisRule): Op[] {
  const p = door.boards.get(id)?.place
  if (p?.kind !== 'axes') return []
  const next = dir === 'rails' ? { ...p, y: rule } : { ...p, x: rule }
  return same(next, p) ? [] : [{ op: 'set_placement', id, place: next }]
}

// Part `index` of `count`, spaced `spacing` (evenly, unless given) between the faces of `lo` and `hi`
// that face each other.
const evenly = (index: number, count: number, lo: string, hi: string, spacing: Spacing = EVEN): AxisRule => ({
  rule: 'divide',
  index,
  count,
  from: face(lo, 'max'),
  to: face(hi, 'min'),
  spacing,
})

// How a divider is joined, as its split's joint choice reads (tenon, double, stub, loose, butt…):
// the kind of each of its own joints.
function jointKind(model: Model, id: string): string {
  const kinds = model.joints
    .filter((j) => !j.generated && j.b === id)
    .map((j) => (j.type === 'mortise_tenon' ? ['mortise_tenon', ...(['stub', 'loose', 'twin'] as const).filter((k) => j.params[k])].join(' ') : j.type))
  return [...new Set(kinds)].sort().join(', ')
}

// ── Set positions ────────────────────────────────────────────────────────────

// Divider `dividerId` → centred `centre` from the block's bottom edge (rails) or left edge
// (mullions), one batch:
//   - at a set position already: its number changes, nothing else;
//   - otherwise a new number, pos_<k> (freeK), labelled "<its name>, centre from the bottom" (or
//     "… from the left") in the Frame group (a case's in the Case group), holds the centre; the
//     divider is placed `at` it from the block's box, its offset linked to it; its split becomes a
//     split of one at that set position, keeping its section id, width and tenon numbers. The
//     dividers below or left of it become an even split nested in its first section, those above or
//     right an even split in its second, each told its new place and the faces it is spaced between;
//     a side with none holds its one section as it was. Every section keeps its bounds, so its
//     opening, its fill and any split inside it stay as they are, and so does every joint;
//   - then the names and number labels that follow (withNames).
export function setDividerPosition(
  model: Model,
  blockId: string,
  dividerId: string,
  centre: number,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  return positionDivider(model, blockId, dividerId, centre, shop, ids, false)
}

// setDividerPosition, the sides either side of the divider spaced evenly, or with `keep` as the split
// had them (keptSpacing: setOpeningSize, so the rest of a drawer bank stays graduated).
export function positionDivider(
  model: Model,
  blockId: string,
  dividerId: string,
  centre: number,
  shop: ShopDefaults,
  ids: IdMaker,
  keep: boolean,
): Op[] {
  const door = openBlock(model, blockId, shop, ids)
  const place = door && holding(door, dividerId)
  const split = place?.section.split
  const board = door?.boards.get(dividerId)
  if (!door || !place || !split || board?.place?.kind !== 'axes' || !Number.isFinite(centre)) return []

  if (split.spacing.kind === 'set') {
    const at = split.spacing.at
    const n = findNumber(model, blockId, at)
    if (n?.value === centre) return []
    return withNames(model, [{ op: 'set_number', name: at, ...(n ? { block: n.block ?? null } : {}), value: centre }], ids)
  }

  const { dir } = split
  const pos = `pos_${freeK(model, blockId)}`
  const i = split.dividers.indexOf(dividerId)
  const [low, high] = [split.dividers.slice(0, i), split.dividers.slice(i + 1)]
  const [lo, hi] = acrossBounds(place.bounds, dir)
  const { next, spacings } = setApart({ ...split, spacing: split.spacing }, dividerId, pos, keep, () => ids('sec_'))
  const [lowSpacing, highSpacing] = spacings
  const group = door.block.type === 'case' ? 'Case' : 'Frame'
  const ops: Op[] = [
    { op: 'set_number', name: pos, value: centre, label: positionLabel(board.name, dir), group, block: numberOwner(model, blockId), source: 'piece' },
    ...placeAcross(door, dividerId, dir, { rule: 'at', mine: 'mid', to: face(blockId, 'min'), offset: centre }),
    { op: 'set_links', target: dividerId, links: { [`place.${axisOf(dir)}.offset`]: pos } },
    ...low.flatMap((id, j) => placeAcross(door, id, dir, evenly(j, low.length, lo, dividerId, lowSpacing))),
    ...high.flatMap((id, j) => placeAcross(door, id, dir, evenly(j, high.length, dividerId, hi, highSpacing))),
  ]
  ops.push({ op: 'set_block', block: replaceSection(door.block, place.section.id, { ...place.section, split: next }) })
  return withNames(model, ops, ids)
}

// The split that divider `dividerId` set at position `pos` makes of `split` (one spaced, not set):
// a split of one at that set position, keeping its width and tenon numbers. The dividers below or
// left of it become a split nested in its first section, those above or right one in its second,
// each spaced evenly, or with `keep` as the split had them (keptSpacing); a side with none holds its
// one section as it was. `newId` gives each nested side its section id, the low side's first.
// Shared with setOpeningSize (kits.ts), which lays the row out this way before it sets the position.
export function setApart(
  split: Split & { spacing: Exclude<Spacing, { kind: 'set' }> },
  dividerId: string,
  pos: string,
  keep: boolean,
  newId: () => string,
): { next: Split; spacings: [Spacing, Spacing] } {
  const i = split.dividers.indexOf(dividerId)
  const n = split.dividers.length
  const spacings: [Spacing, Spacing] = keep ? [keptSpacing(split.spacing, n, 0, i), keptSpacing(split.spacing, n, i + 1, n)] : [EVEN, EVEN]
  const side = (dividers: string[], sections: Section[], spacing: Spacing): Section =>
    dividers.length === 0 ? sections[0] : { id: newId(), split: { ...split, dividers, spacing, sections }, fill: null }
  const next: Split = {
    ...split,
    dividers: [dividerId],
    spacing: { kind: 'set', at: pos },
    sections: [
      side(split.dividers.slice(0, i), split.sections.slice(0, i + 1), spacings[0]),
      side(split.dividers.slice(i + 1), split.sections.slice(i + 1), spacings[1]),
    ],
  }
  return { next, spacings }
}

// The spacing a side of a divider set at a position keeps, the side holding the split's sections
// `first` to `last` (of its `n` dividers' n + 1, low first): even or graduated as the split was; set
// openings, the sizes its own sections had, from the same end, the one farthest from it taking what
// is left.
function keptSpacing(spacing: Exclude<Spacing, { kind: 'set' }>, n: number, first: number, last: number): Spacing {
  if (spacing.kind !== 'openings') return spacing
  const { sizes, from } = spacing
  const own =
    from === 'max'
      ? Array.from({ length: last - first }, (_, j) => sizes[n - (last - j)])
      : Array.from({ length: last - first }, (_, j) => sizes[first + j])
  return { ...spacing, sizes: own }
}

// A divider at a set position → evenly spaced again, one batch. A side of it that is an even split
// nested in its row (nestsIn: the same direction and width number), with its tenon number and its
// dividers joined as this one is, flattens back into its split: one even split of all their
// dividers, ids kept, as it was before the position was set. A side that isn't (a set position of
// its own, a spacing or joint changed there) stays one section, so with neither it becomes an even
// split of one. Then the other way: when the split it makes is itself nested in an even split of
// its row (the side of a set position that was set apart, then spaced evenly in turn), it flattens
// into that one, and that into the one above it, for as long as the one above is even and joined
// the same way; a split above that is at a set position stays as it is. So spacing every set
// divider of a row evenly again gives back one even row, whatever order they were spaced in. Its
// offset is unlinked, every divider told its place and the faces it is spaced between, and the
// position number goes when nothing else reads it; then the names and labels.
export function spaceEvenly(model: Model, blockId: string, dividerId: string): Op[] {
  const door = openBlock(model, blockId, SHOP_DEFAULTS, randomIds)
  const place = door && holding(door, dividerId)
  const split = place?.section.split
  if (!door || !place || split?.spacing.kind !== 'set') return []

  const { dir } = split
  const kind = jointKind(model, dividerId)
  // Whether section `s`, in a split `into`, is an even split nested in its row, joined as this one.
  const joinsInto =
    (into: Split) =>
    (s: Section): boolean =>
      !!s.split &&
      nestsIn(s, into) &&
      s.split.spacing.kind === 'even' &&
      s.split.tenon === into.tenon &&
      s.split.dividers.every((id) => jointKind(model, id) === kind)
  const joins = joinsInto(split)
  const sideOf = (s: Section): Pick<Split, 'dividers' | 'sections'> => (joins(s) ? s.split! : { dividers: [], sections: [s] })
  const [low, high] = split.sections.map(sideOf)
  const dividers = [...low.dividers, dividerId, ...high.dividers]

  // The section it makes, flattened upward into its parent's row while the parent is an even split
  // it joins: the parent's dividers, each split nested in it that joins taking the place of its section.
  let top = place
  let made: Section = { ...place.section, split: { ...split, dividers, spacing: EVEN, sections: [...low.sections, ...high.sections] } }
  while (top.parent) {
    const up = door.places.find((p) => p.section === top.parent)
    const above = up?.section.split
    if (!up || !above || above.spacing.kind !== 'even' || !above.dividers.every((id) => jointKind(model, id) === kind)) break
    const sections = above.sections.map((s) => (s.id === made.id ? made : s))
    if (!joinsInto(above)(made)) break
    const joined = joinsInto(above)
    const row: Pick<Split, 'dividers' | 'sections'> = { dividers: [], sections: [] }
    sections.forEach((s, k) => {
      const part = joined(s) ? s.split! : { dividers: [], sections: [s] }
      row.dividers.push(...part.dividers, ...(k < above.dividers.length ? [above.dividers[k]] : []))
      row.sections.push(...part.sections)
    })
    made = { ...up.section, split: { ...above, ...row } }
    top = up
  }

  const all = made.split!.dividers
  const [lo, hi] = acrossBounds(top.bounds, dir)
  const offset = `place.${axisOf(dir)}.offset`

  const ops: Op[] = [
    ...(door.boards.get(dividerId)?.links[offset] ? [{ op: 'set_links', target: dividerId, links: { [offset]: null } } satisfies Op] : []),
    ...all.flatMap((id, j) => placeAcross(door, id, dir, evenly(j, all.length, lo, hi))),
  ]
  const removedAt = ops.length
  ops.push({ op: 'set_block', block: replaceSection(door.block, top.section.id, made) })
  return withNames(model, dropUnused(model, blockId, ops, [split.spacing.at], removedAt))
}

// ── Spacing ──────────────────────────────────────────────────────────────────

// A split's dividers → spaced `spacing` (even, graduated or set openings: rules/divide.ts), one
// batch: each divider's `divide` takes it (and its place in the split, low first), then the block
// and the names and labels. A split at a set position has no spacing of its own to change: []
// (spaceEvenly). Build 1's screen offers only even; graduated and set openings are for drawer
// banks in build 2.
export function setSplitSpacing(model: Model, blockId: string, sectionId: string, spacing: Spacing): Op[] {
  const door = openBlock(model, blockId, SHOP_DEFAULTS, randomIds)
  const place = door?.places.find((p) => p.section.id === sectionId)
  const split = place?.section.split
  if (!door || !place || !split || split.spacing.kind === 'set' || same(split.spacing, spacing)) return []

  const axis = axisOf(split.dir)
  const count = split.dividers.length
  const ops: Op[] = split.dividers.flatMap((id, index) => {
    const p = door.boards.get(id)?.place
    const rule = p?.kind === 'axes' ? p[axis] : null
    return rule?.rule === 'divide' ? placeAcross(door, id, split.dir, { ...rule, index, count, spacing }) : []
  })
  ops.push({ op: 'set_block', block: replaceSection(door.block, sectionId, { ...place.section, split: { ...split, spacing } }) })
  return withNames(model, ops)
}

// ── The same in the other panels ─────────────────────────────────────────────

// The section that section `sectionId` stands for in its row: itself, or, for a split nested in
// its parent's row (nestsIn), the section that row's split divides, up through every such nesting.
export function standing(door: Laid, sectionId: string): SectionPlace | undefined {
  const placeOf = (s: Section): SectionPlace => door.places.find((p) => p.section === s)!
  let place = door.places.find((p) => p.section.id === sectionId)
  while (place?.parent && nestsIn(place.section, place.parent.split!)) place = placeOf(place.parent)
  return place
}

// The others of a section's row (that section as `standing` gives it): the sections its parent
// split's dividers make, through the splits nested in that row (rowOf), so the rows either side of
// a set rail are one row. Low first; none for the root, a split nested in the root's row, or a
// section the block lacks.
function rowmates(door: Laid, place: SectionPlace): SectionPlace[] {
  if (!place.parent) return []
  const row = new Set(rowOf(standing(door, place.parent.id)!.section))
  return door.places.filter((p) => row.has(p.section) && p !== place)
}

// The sections "Do the same in the other N panels" would split: the others of the section's row
// that are still filled (a panel or glass), low first.
export function siblingsToMatch(model: Model, blockId: string, sectionId: string): string[] {
  const door = openBlock(model, blockId, SHOP_DEFAULTS, randomIds)
  const place = door && standing(door, sectionId)
  return door && place ? rowmates(door, place).flatMap((p) => (p.section.fill ? [p.section.id] : [])) : []
}

// Split section `sectionId`'s split, made again in every other section of its row still filled
// (siblingsToMatch), one batch (sameInSections, for those sections).
export function sameInSiblings(
  model: Model,
  blockId: string,
  sectionId: string,
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  const door = openBlock(model, blockId, shop, ids)
  const place = door && standing(door, sectionId)
  return door && place ? sameIn(model, door, place, rowmates(door, place)) : []
}

// Split section `sectionId`'s split, made again in each of the sections `targets` (ids) still filled,
// one batch: the door's mullions across every panel (the screen's "Mullions") are its lowest panel's
// made again in the others, whatever split each panel is part of. As sameInSiblings, below.
export function sameInSections(
  model: Model,
  blockId: string,
  sectionId: string,
  targets: readonly string[],
  shop: ShopDefaults,
  ids: IdMaker = randomIds,
): Op[] {
  const door = openBlock(model, blockId, shop, ids)
  const place = door && standing(door, sectionId)
  const wanted = new Set(targets)
  return door && place ? sameIn(model, door, place, door.places.filter((p) => p !== place && wanted.has(p.section.id))) : []
}

// Split `place`'s split made again in each of `others` still filled: each takes as many dividers the
// same way as it holds through the splits nested in it (rowOf; a nested side stands for the section it
// is part of), spaced evenly as splitSection makes them, all sharing its width number; each split
// makes its own divider tenon length where its ends need one, as splitSection does. Then the block,
// the glass numbers when the glass it replaced was the door's last, and the names and labels (a width
// every row shares says no section). [] when it isn't split or none is filled.
function sameIn(model: Model, door: Laid, place: SectionPlace, others: SectionPlace[]): Op[] {
  const split = place.section.split
  if (!split) return []
  const blockId = door.block.id
  const count = rowOf(place.section).length - 1
  const width: Num = { name: split.width, value: numberValue(model, blockId, split.width), make: null }
  const ops: Op[] = []
  let block = door.block
  const siblings = others.filter((p) => p.section.fill)
  for (const sibling of siblings) {
    const taken = new Set(ops.flatMap((o) => (o.op === 'set_number' ? [o.name] : [])))
    const made = splitOps(door, sibling, split.dir, count, freeK(model, blockId, taken), width)
    ops.push(...made.ops)
    block = replaceSection(block, sibling.section.id, made.section)
  }
  if (ops.length === 0) return []
  ops.push({ op: 'set_block', block: keptNames(block, ops) })
  return withNames(model, dropUnused(model, blockId, ops, siblings.flatMap((p) => ownedNumbers(p.section)), ops.length), door.ids)
}
