// validateOps step 2 for the rules layer (designer part A): the checks that read placements,
// links, openings and the copies the rules make, run against the batch's simulated model
// (validators.ts) before each op is applied to it. Every refusal teaches (spec §11.4): it names
// the part, and says what to change instead.
//
// Copies (boards and joints with `generated` set) are made by the rules and made again on every
// change, so they are never a dependent or a number's user: a copy carries its source's place
// and links, and listing it would name a phantom.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import type { Joint } from '../joint.js'
import type { BoardPatch } from '../ops.js'
import { eulerXYZToMat3, isAxisAligned, localAxisAlong } from '../geometry/aabb.js'
import { fmtInches } from '../cutlist/format.js'
import type { Anchor, AxisRule, NamedNumber, Opening, Placement } from './schema.js'
import { MIRROR_FIELDS } from './evaluate.js'
import { isLinkPath, linkableParams, linkTarget } from './links.js'
import type { OpeningInput, SetNumberOp } from './ops.js'
import { AXES, DIM_KEYS, EDGE_WORDS, listNames, type Axis, type AxisKey } from './anchors.js'
import {
  boardScopes,
  findNumber,
  numberKey,
  numberRef,
  numbersNamed,
  opNumber,
  outOfReach,
  scopeOfBoard,
  scopeOfJoint,
  scopeOfOpening,
  whichBlockWords,
  type Scope,
} from './scope.js'

const EPS = 1e-9 // in — a value sent back this close to what it is counts as unchanged

// How validators.ts words an id that isn't in the model (with the ids that are).
export type Missing = (kind: 'board' | 'opening' | 'block', id: string) => string

// ── Words ────────────────────────────────────────────────────────────────────

const boardName = (m: Model, id: string): string => m.boards.find((b) => b.id === id)?.name ?? id
const openingName = (m: Model, id: string): string => m.openings.find((o) => o.id === id)?.name ?? id
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

// "the joint between Top rail and Left stile": b (the inserting part) first, as in links.ts.
export const jointWords = (m: Model, j: Joint): string => `the joint between ${boardName(m, j.b)} and ${boardName(m, j.a)}`

// The number a link in `scope` follows, as a refusal names it: "Stile width (stile_w)", "the negative
// of Toe-kick depth (base_setback)" for a `-name` link; its name alone when the reader can't find it.
const followedRef = (m: Model, scope: Scope, link: string): string => {
  const { name, negated } = linkTarget(link)
  const n = findNumber(m, scope, name)
  return `${negated ? 'the negative of ' : ''}${n ? numberRef(m, n) : name}`
}

const setFree = (b: Board): string => `set_placement {"id": "${b.id}", "place": null}`

// A rule that names a block says its name ("Door's left edge"), and one that names an opening the
// opening's ("the opening “Drawer”'s left edge").
const anchorOwner = (m: Model, id: string): string =>
  id === 'piece'
    ? "the piece's"
    : id.startsWith('opn_')
      ? `the opening “${openingName(m, id)}”'s`
      : `${(m.blocks ?? []).find((b) => b.id === id)?.name ?? boardName(m, id)}'s`

const anchorWords = (m: Model, a: Anchor, key: AxisKey): string => `${anchorOwner(m, a.of)} ${EDGE_WORDS[key][a.at]}`

const anchorsOf = (r: AxisRule | undefined): Anchor[] => (!r ? [] : r.rule === 'at' ? [r.to] : [r.from, r.to])

function ruleWords(m: Model, r: AxisRule, key: AxisKey): string {
  switch (r.rule) {
    case 'at': {
      const off = r.offset ?? 0
      const shift = off === 0 ? '' : ` ${off > 0 ? '+' : '−'} ${fmtInches(Math.abs(off))}`
      return `${key}: its ${EDGE_WORDS[key][r.mine]} at ${anchorWords(m, r.to, key)}${shift}`
    }
    case 'span':
      return `${key}: spans from ${anchorWords(m, r.from, key)} to ${anchorWords(m, r.to, key)}${extendWords(m, r, key)}`
    case 'repeat':
      return `${key}: repeats ${r.count} times from ${anchorWords(m, r.from, key)} to ${anchorWords(m, r.to, key)}`
    case 'divide':
      return (
        `${key}: part ${r.index + 1} of ${r.count}, spaced between ` +
        `${anchorWords(m, r.from, key)} and ${anchorWords(m, r.to, key)}`
      )
  }
}

// ", running 1/2″ past Left stile's right edge and 1/4″ short of Right stile's left edge": what a
// span's extend adds to its words, nothing for an extend of 0.
function extendWords(m: Model, r: Extract<AxisRule, { rule: 'span' }>, key: AxisKey): string {
  const [lo, hi] = r.extend ?? [0, 0]
  const ends = [
    [lo, r.from],
    [hi, r.to],
  ] as const
  const runs = ends
    .filter(([e]) => e !== 0)
    .map(([e, a]) => `${fmtInches(Math.abs(e))} ${e > 0 ? 'past' : 'short of'} ${anchorWords(m, a, key)}`)
  return runs.length === 0 ? '' : `, running ${runs.join(' and ')}`
}

// "x: spans from Left stile's right edge to Right stile's left edge; y: …", "it mirrors Left
// stile across x", "it fills the opening “Panels”".
export function placeWords(m: Model, p: Placement): string {
  switch (p.kind) {
    case 'axes':
      return AXES.map((k) => ruleWords(m, p[k], k)).join('; ')
    case 'mirror':
      return `it mirrors ${boardName(m, p.of)} across ${p.axis}${p.about ? ` about ${anchorOwner(m, p.about)} middle` : ''}`
    case 'fills':
      return `it fills the opening “${openingName(m, p.opening)}”`
  }
}

// ── Ids and copies ───────────────────────────────────────────────────────────

// The rules name the copies they make `<source>__<k>` (rules/evaluate.ts): a repeated board's
// copies, the panels filling the further gaps of a repeat, and the copies of each joint on a
// repeated board. A copy is told by its `generated` field, never by its id, so an id with '__' in
// it is an ordinary one (a converted door keeps its former copies' ids, rules/blocks/convert.ts,
// and undo sends them back), unless the part before a '__' is something that makes copies: then a
// copy could come to have that id too. Openings and hardware are never copied.

// What makes copies in a model, by id: its words ("Middle rail (brd_rail_mid) repeats") and the
// name of the repeated board behind it.
type CopyMaker = { words: string; repeats: string }

function copyMakers(m: Model): Map<string, CopyMaker> {
  const makers = new Map<string, CopyMaker>()
  const repeats = ({ place: p }: Board): boolean => p?.kind === 'axes' && AXES.some((k) => p[k].rule === 'repeat')
  const repeated = new Map(m.boards.filter((b) => !b.generated && repeats(b)).map((b) => [b.id, b]))
  for (const b of repeated.values()) makers.set(b.id, { words: `${b.name} (${b.id}) repeats`, repeats: b.name })
  for (const b of m.boards) {
    if (b.generated || b.place?.kind !== 'fills') continue
    const id = b.place.opening
    const o = m.openings.find((x) => x.id === id)
    const r = o?.kind === 'repeat_gaps' ? repeated.get(o.of) : undefined
    if (r) makers.set(b.id, { words: `${b.name} (${b.id}) fills the gaps of ${r.name}, which repeats`, repeats: r.name })
  }
  for (const j of m.joints) {
    const r = j.generated ? undefined : (repeated.get(j.a) ?? repeated.get(j.b))
    if (r) makers.set(j.id, { words: `${jointWords(m, j)} (${j.id}) is on ${r.name}, which repeats`, repeats: r.name })
  }
  return makers
}

// Each board and joint (not a copy) whose id is the id of something that makes copies, then '__',
// with what makes them.
type CopyClash = CopyMaker & { kind: 'board' | 'joint'; id: string; name: string; maker: string }

function copyClashes(m: Model): CopyClash[] {
  const marked = [
    ...m.boards.filter((b) => !b.generated && b.id.includes('__')).map((b) => ({ kind: 'board' as const, id: b.id, name: b.name })),
    ...m.joints.filter((j) => !j.generated && j.id.includes('__')).map((j) => ({ kind: 'joint' as const, id: j.id, name: jointWords(m, j) })),
  ]
  if (marked.length === 0) return []
  const makers = copyMakers(m)
  return marked.flatMap((x) => {
    for (let i = x.id.indexOf('__'); i > 0; i = x.id.indexOf('__', i + 1)) {
      const maker = makers.get(x.id.slice(0, i))
      if (maker) return [{ ...x, ...maker, maker: x.id.slice(0, i) }]
    }
    return []
  })
}

// The refusals of a batch that takes `before` to `after` (unevaluated): each board or joint id a
// copy could come to have that `after` brings. An id the batch gave on creation (`given`: id → the
// index of its op) is told at its op; a board that starts repeating is told against the part that
// already has one of its copies' ids. A clash `before` had is not the batch's.
export function copyIdRefusals(before: Model, after: Model, given: Map<string, number>): string[] {
  const key = (c: CopyClash): string => `${c.id}|${c.maker}`
  const had = new Set(copyClashes(before).map(key))
  return copyClashes(after)
    .filter((c) => !had.has(key(c)))
    .map((c) => {
      const copies = `${c.maker}__1, ${c.maker}__2 and so on`
      const at = given.get(c.id)
      if (at !== undefined) {
        return (
          `ops[${at}] (add_${c.kind}): ${c.kind} id '${c.id}' has '__' (two underscores together) in it, after ${c.maker}: ` +
          `${c.words}, and the rules name its copies ${copies}, so the ids could clash. ` +
          `Give an id without '__', or leave the id out to have one made for you.`
        )
      }
      return (
        `${cap(c.words)}, and the rules would name its copies ${copies}, but ${c.name} already has the id ${c.id}, ` +
        `so the ids would clash. Give ${c.repeats} a placement without a repeat, or remove ${c.name} first.`
      )
    })
}

export function boardCopyRefusal(m: Model, b: Board): string | null {
  if (!b.generated) return null
  const src = boardName(m, b.generated.from)
  return (
    `${b.name} is copy ${b.generated.index} of ${src}; change ${src} instead. The rules make its copies ` +
    `(${b.id} is one) and make them again on every change, so an edit to a copy would be lost.`
  )
}

export function jointCopyRefusal(m: Model, j: Joint): string | null {
  if (!j.generated) return null
  const from = j.generated.from
  const src = m.joints.find((x) => x.id === from)
  const srcWords = `${src ? jointWords(m, src) : 'joint'} (${from})`
  return (
    `${cap(jointWords(m, j))} (${j.id}) is copy ${j.generated.index} of ${srcWords}; change ${srcWords} instead. ` +
    `The rules make the copies and make them again on every change, so an edit to a copy would be lost.`
  )
}

// A placement or opening that names a copy: copies are never anchors.
function anchorCopyRefusal(m: Model, copy: Board): string {
  const src = boardName(m, copy.generated!.from)
  return (
    `${copy.name} is copy ${copy.generated!.index} of ${src}, made by the rules, and nothing can be placed ` +
    `against a copy. Use ${src} or another part instead.`
  )
}

function boardRefs(m: Model, ids: string[], missing: Missing, self?: string): string[] {
  const out: string[] = []
  for (const id of new Set(ids)) {
    if (id === 'piece' || id === self) continue // a board placed against itself is the evaluator's RULE_CYCLE
    if (id.startsWith('blk_')) {
      // A block's box: the block must be in the model.
      if (!(m.blocks ?? []).some((x) => x.id === id)) out.push(missing('block', id))
      continue
    }
    if (id.startsWith('opn_')) {
      // An opening's rectangle: the opening must be in the model.
      if (!m.openings.some((o) => o.id === id)) out.push(missing('opening', id))
      continue
    }
    const b = m.boards.find((x) => x.id === id)
    if (!b) out.push(missing('board', id))
    else if (b.generated) out.push(anchorCopyRefusal(m, b))
  }
  return out
}

// The boards, blocks and openings a placement names must exist, and the boards not be copies; a
// mirror's `about` must be a block in the model.
export function placementRefusals(m: Model, p: Placement, self: string | undefined, missing: Missing): string[] {
  switch (p.kind) {
    case 'axes':
      return boardRefs(m, AXES.flatMap((k) => anchorsOf(p[k])).map((a) => a.of), missing, self)
    case 'mirror':
      return boardRefs(m, p.about ? [p.of, p.about] : [p.of], missing, self)
    case 'fills': {
      const out = boardRefs(m, anchorsOf(p.across).map((a) => a.of), missing, self)
      if (!m.openings.some((o) => o.id === p.opening)) out.push(missing('opening', p.opening))
      return out
    }
  }
}

// A rect opening's rabbet (round glass) reads two numbers the piece must have. Which block's: the
// block whose fill names the opening, which a batch may write after the opening, so here only that
// some block (or the piece) has one; the rules find it in the block's scope when the batch ends.
export const openingRefusals = (m: Model, o: OpeningInput, missing: Missing): string[] => [
  ...boardRefs(m, o.kind === 'rect' ? [...o.lo, ...o.hi].map((a) => a.of) : [o.of], missing),
  ...(o.kind === 'rect' && o.rabbet ? [...new Set([o.rabbet.depth, o.rabbet.width])] : [])
    .filter((name) => numbersNamed(m, name).length === 0)
    .map(
      (name) =>
        `the opening “${o.name}” has a rabbet that reads ${name}, but the piece has no number named ${name} — ` +
        `${knownNumbers(m)}. Add it first with set_number (a new number needs a label), earlier in this same batch if you like.`,
    ),
]

// ── Hardware ─────────────────────────────────────────────────────────────────

// The board an item goes on: it must exist, not be a copy the rules made (change its source),
// and not be a floating panel, which moves in its grooves. Null when the board will do.
export function hardwareBoardRefusal(m: Model, on: string, missing: Missing): string | null {
  const b = m.boards.find((x) => x.id === on)
  if (!b) return missing('board', on)
  const copy = boardCopyRefusal(m, b)
  if (copy) return copy
  if (b.kind === 'panel' && b.panel_fit) {
    return (
      `${b.name} is a floating panel. Hardware goes on a stile, a rail or a slab door, not on a panel: the panel ` +
      `moves in its grooves. Put it on the stile or rail beside it instead.`
    )
  }
  return null
}

// ── Moving and editing a placed board ────────────────────────────────────────

export function transformRefusal(m: Model, b: Board, fills = false): string {
  const turn = fills
    ? ` A panel that fills an opening may only turn a quarter about its opening's face (so its grain runs ` +
      `across or up and down), staying where it is.`
    : ''
  return (
    `${b.name} is placed by its rules (${placeWords(m, b.place!)}), so it can't be moved or turned by hand.${turn} ` +
    `To move or turn it, set it free first with ${setFree(b)}, then place it again if you like.`
  )
}

// Equal, with numbers this close counting as equal and key order not mattering.
function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= EPS
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const x = a as Record<string, unknown>
    const y = b as Record<string, unknown>
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]))
  }
  return a === b
}

// A panel's turn about its opening's normal, by a multiple of 90°, in place: the screen's
// "grain runs across / up and down". The panel then re-fills its opening.
function quarterTurnInPlace(b: Board, t: Board['transform']): boolean {
  if (!same(t.pos, b.transform.pos)) return false
  if (!isAxisAligned(b) || !isAxisAligned({ ...b, transform: t })) return false
  const n = ([0, 1, 2] as const).find((i) => localAxisAlong(b, i) === 2)! // the opening's normal
  const r0 = eulerXYZToMat3(...b.transform.rot)
  const r1 = eulerXYZToMat3(...t.rot)
  // Column n of r1 · r0ᵀ is where the turn takes the normal: it must stay where it is.
  for (let r = 0; r < 3; r++) {
    let v = 0
    for (let k = 0; k < 3; k++) v += r1[r][k] * r0[n][k]
    if (Math.abs(v - (r === n ? 1 : 0)) > 1e-6) return false
  }
  return true
}

type DimKey = (typeof DIM_KEYS)[number]
const DIM_WORDS: Record<DimKey, string> = { l: 'length', w: 'width', t: 'thickness' }

// The dims a placement sets, and why. A mirror's are its source's (the mirror check names it).
function drivenDims(m: Model, b: Board, p: Placement): { keys: DimKey[]; why: string }[] {
  switch (p.kind) {
    case 'axes':
      return ([0, 1, 2] as const).flatMap((i) => {
        const r = p[AXES[i]]
        if (r.rule !== 'span') return []
        const key = AXES[i]
        return [
          {
            keys: [DIM_KEYS[localAxisAlong(b, i)]],
            why: `its ${key} span from ${anchorWords(m, r.from, key)} to ${anchorWords(m, r.to, key)}${extendWords(m, r, key)}`,
          },
        ]
      })
    case 'fills': {
      const out: { keys: DimKey[]; why: string }[] = [{ keys: ['l', 'w'], why: `the opening “${openingName(m, p.opening)}” it fills` }]
      if (p.across?.rule === 'span') {
        const n = ([0, 1, 2] as Axis[]).find((i) => localAxisAlong(b, i) === 2) ?? 2
        const key = AXES[n]
        out.push({
          keys: ['t'],
          why: `its span across the opening from ${anchorWords(m, p.across.from, key)} to ${anchorWords(m, p.across.to, key)}`,
        })
      }
      return out
    }
    case 'mirror':
      return []
  }
}

function valueAt(obj: unknown, path: string): unknown {
  let v = obj
  for (const k of path.split('.')) {
    if (v === null || typeof v !== 'object') return undefined
    v = (v as Record<string, unknown>)[k]
  }
  return v
}

// The set_number that changes what a reader in `scope` follows: with the number's block when another
// block has a number of that name too.
const changeNumber = (m: Model, scope: Scope, name: string): string => {
  const n = findNumber(m, scope, name)
  const block = n && numbersNamed(m, name).length > 1 ? `, "block": ${JSON.stringify(n.block ?? null)}` : ''
  return `change it with set_number {"name": "${name}"${block}, "value": …} instead (everything that follows ${name} changes with it)`
}

// update_board on a board: refused when the patch changes what its placement sets (its
// position and turn, a span's or an opening's size), a linked field, or on a mirror, a field it
// takes from its source. A value sent back unchanged (a whole dims object, say) is no change.
// The placement and links read are the ones the patch leaves; moving is judged on the placement
// the board has now, so a patch that sets it free may also move it.
export function updateBoardRefusals(m: Model, b: Board, patch: BoardPatch): string[] {
  const out: string[] = []
  const place = patch.place !== undefined ? patch.place : b.place
  const links = patch.links ?? b.links ?? {}
  const after = { ...b, ...patch } as Board

  if (patch.transform && b.place && place && !same(patch.transform, b.transform)) {
    const fills = b.place.kind === 'fills' && place.kind === 'fills'
    if (!(fills && quarterTurnInPlace(b, patch.transform))) out.push(transformRefusal(m, b, fills))
  }

  const linked = new Set<string>()
  const scope = scopeOfBoard(m, b.id)
  for (const [path, link] of Object.entries(links)) {
    if (!(path.split('.')[0] in patch) || same(valueAt(after, path), valueAt(b, path))) continue
    linked.add(path)
    const { name } = linkTarget(link)
    out.push(
      `${b.name}'s ${path} follows ${followedRef(m, scope, link)}; ${changeNumber(m, scope, name)}, or unlink it first with ` +
        `set_links {"target": "${b.id}", "links": {"${path}": null}}.`,
    )
  }
  if (!place) return out

  if (place.kind === 'mirror') {
    const p = patch as Record<string, unknown>
    const own = b as unknown as Record<string, unknown>
    const changed = MIRROR_FIELDS.filter((f) => f in p && !same(p[f], own[f]))
    if (changed.length > 0) {
      const src = boardName(m, place.of)
      out.push(
        `${b.name} mirrors ${src}, so its ${listNames([...changed])} follow ${src}. Change ${src} instead, or set ` +
          `${b.name} free first with ${setFree(b)}.`,
      )
    }
    return out
  }

  if (patch.dims) {
    for (const d of drivenDims(m, b, place)) {
      const keys = d.keys.filter((k) => !linked.has(`dims.${k}`) && !same(patch.dims![k], b.dims[k]))
      if (keys.length === 0) continue
      const one = keys.length === 1
      out.push(
        `${b.name}'s ${listNames(keys.map((k) => DIM_WORDS[k]))} follow${one ? 's' : ''} ${d.why}, so ${one ? 'it' : 'they'} ` +
          `can't be set by hand. Change what ${one ? 'it follows' : 'they follow'} instead (those parts, or the piece's ` +
          `size), or set ${b.name} free first with ${setFree(b)}.`,
      )
    }
  }
  return out
}

// update_joint: a param linked to a number follows it; clearing it (null) is refused too.
export function jointParamRefusals(m: Model, j: Joint, params: Record<string, unknown>): string[] {
  const out: string[] = []
  const own = j.params as Record<string, unknown>
  const scope = scopeOfJoint(m, j)
  for (const [key, value] of Object.entries(params)) {
    const link = j.links?.[`params.${key}`]
    if (value === undefined || !link || (value !== null && same(value, own[key]))) continue
    const { name } = linkTarget(link)
    out.push(
      `${cap(jointWords(m, j))} follows ${followedRef(m, scope, link)} for its ${key.replace(/_/g, ' ')}; ` +
        `${changeNumber(m, scope, name)}, or unlink it first with set_links {"target": "${j.id}", "links": {"params.${key}": null}}.`,
    )
  }
  return out
}

// ── Removing what is in use ──────────────────────────────────────────────────

// The boards an opening's bounds come from: a rect's anchors; a repeat's gaps, its board and
// that board's own anchors (the gaps run between them).
function openingBoards(m: Model, o: Opening): string[] {
  if (o.kind === 'rect') return [...o.lo, ...o.hi].map((a) => a.of)
  const p = m.boards.find((b) => b.id === o.of)?.place
  return [o.of, ...(p?.kind === 'axes' ? AXES.flatMap((k) => anchorsOf(p[k])).map((a) => a.of) : [])]
}

const names = (list: string[], one: string, many: string): string =>
  `${listNames(list)} ${list.length === 1 ? one : many}`

// remove_board of a board others read: placed against it, mirroring it, filling an opening it
// bounds; openings bounded by it; hardware on it. Every dependent once, by name.
export function removeBoardRefusal(m: Model, b: Board): string | null {
  const placed: string[] = []
  const mirrors: string[] = []
  const fills: string[] = []
  for (const x of m.boards) {
    const p = x.place
    if (x.generated || x.id === b.id || !p) continue
    if (p.kind === 'axes') {
      if (AXES.some((k) => anchorsOf(p[k]).some((a) => a.of === b.id))) placed.push(x.name)
    } else if (p.kind === 'mirror') {
      if (p.of === b.id) mirrors.push(x.name)
    } else if (anchorsOf(p.across).some((a) => a.of === b.id)) {
      placed.push(x.name)
    } else {
      const o = m.openings.find((y) => y.id === p.opening)
      if (o && openingBoards(m, o).includes(b.id)) fills.push(x.name)
    }
  }
  const openings = m.openings
    .filter((o) => (o.kind === 'rect' ? [...o.lo, ...o.hi].some((a) => a.of === b.id) : o.of === b.id))
    .map((o) => `the opening “${o.name}”`)
  const hardware = (m.hardware ?? []).filter((h) => h.on === b.id).map((h) => h.type.name)

  const uses = [
    placed.length > 0 && names(placed, 'is placed against it', 'are placed against it'),
    mirrors.length > 0 && names(mirrors, 'mirrors it', 'mirror it'),
    fills.length > 0 && names(fills, 'fills an opening it bounds', 'fill an opening it bounds'),
    openings.length > 0 && names(openings, 'is bounded by it', 'are bounded by it'),
    hardware.length > 0 && names(hardware, 'is on it', 'are on it'),
  ].filter((u): u is string => typeof u === 'string')
  if (uses.length === 0) return null
  const fixes = [
    placed.length + mirrors.length + fills.length > 0 &&
      'give each of those parts another placement with set_placement (or null to set it free)',
    openings.length > 0 && 'bound the openings by other parts (add_opening, then remove_opening)',
    hardware.length > 0 && 'move the hardware to another part (update_hardware) or take it off (remove_hardware)',
  ].filter((f): f is string => typeof f === 'string')
  return (
    `${b.name} is still in use, so it can't be removed: ${uses.join('; ')}. First ${fixes.join('; ')} — ` +
    `earlier in this same batch if you like; then remove ${b.name}.`
  )
}

// remove_number of a number still linked, listing each user once with the fields it links: a part,
// a joint, or an opening's rabbet, each reading it in its own scope (rules/scope.ts), so a link to
// another block's number of the same name is no use of this one.
export function removeNumberRefusal(m: Model, number: NamedNumber): string | null {
  const key = numberKey(number)
  const scopeOf = boardScopes(m)
  const users: string[] = []
  const add = (who: string, links: Record<string, string> | undefined, scope: Scope) => {
    const paths = Object.entries(links ?? {})
      .filter(([, link]) => {
        const n = findNumber(m, scope, linkTarget(link).name)
        return n !== undefined && numberKey(n) === key
      })
      .map(([p]) => p)
    if (paths.length > 0) users.push(`${who} (${paths.join(', ')})`)
  }
  for (const b of m.boards) if (!b.generated) add(b.name, b.links, scopeOf(b.id))
  for (const j of m.joints) if (!j.generated) add(jointWords(m, j), j.links, scopeOf(j.a) ?? scopeOf(j.b))
  for (const o of m.openings) {
    if (o.kind === 'rect' && o.rabbet) {
      add(`the opening “${o.name}”`, { 'rabbet.depth': o.rabbet.depth, 'rabbet.width': o.rabbet.width }, scopeOfOpening(m, o.id))
    }
  }
  if (users.length === 0) return null
  return (
    `${numberRef(m, number)} is still used by ${listNames(users)}. Remove those links first with set_links ` +
    `(a null removes one), earlier in this same batch if you like; then remove ${number.name}.`
  )
}

export function removeOpeningRefusal(m: Model, o: Opening): string | null {
  const fillers = m.boards.filter((b) => !b.generated && b.place?.kind === 'fills' && b.place.opening === o.id).map((b) => b.name)
  if (fillers.length === 0) return null
  const them = fillers.length === 1 ? fillers[0] : 'them'
  return (
    `the opening “${o.name}” is still filled by ${listNames(fillers)}. Set ${them} to fill another opening ` +
    `(set_placement), or set ${them} free, first — earlier in this same batch if you like.`
  )
}

// ── Numbers and links ────────────────────────────────────────────────────────

export const knownNumbers = (m: Model): string => {
  const list = [...new Set(m.piece?.numbers.map((n) => n.name) ?? [])]
  return list.length === 0 ? 'the piece has no numbers yet' : `its numbers are ${list.join(', ')}`
}

export function setNumberRefusal(m: Model, op: SetNumberOp): string | null {
  const { name } = op
  if (!m.piece) {
    return (
      `the piece has no size yet, and its numbers live on it. Set its size first with ` +
      `set_piece_size {"size": [w, h, d]}, earlier in this same batch if you like.`
    )
  }
  if (op.value === undefined && op.rule === undefined && op.follows === undefined) {
    return (
      `set_number has nothing to set for ${name}: give "value" (to type a value), "rule" (a rule for it to follow) ` +
      `or "follows" (true to follow its rule again, false to keep its value).`
    )
  }
  const target = opNumber(m, name, op.block)
  if ('several' in target) return whichBlockWords(m, target.several, 'change')
  const prev = target.number
  if (!prev) {
    if (op.label === undefined) {
      return (
        `${name} is a new number, so it needs a label: the words the screen shows for it, like "Stile width". ` +
        `Add "label" to the op.`
      )
    }
    if (op.value === undefined && !op.rule) {
      return `${name} is a new number, so it needs a value or a rule to follow. Add "value" or "rule" to the op.`
    }
  } else if (op.follows === true && op.rule === undefined && !prev.rule) {
    return `${numberRef(m, prev)} has no rule to follow. Give it one with "rule", or type a value with "value".`
  }
  return null
}

// Each number linked must be one the target can read: in its block's scope (rules/scope.ts).
export function setLinksRefusals(
  m: Model,
  target: { kind: 'board'; board: Board } | { kind: 'joint'; joint: Joint },
  links: Record<string, string | null>,
): string[] {
  const out: string[] = []
  const scope = target.kind === 'board' ? scopeOfBoard(m, target.board.id) : scopeOfJoint(m, target.joint)
  const who = target.kind === 'board' ? target.board.name : jointWords(m, target.joint)
  for (const [path, name] of Object.entries(links)) {
    if (target.kind === 'board' && !isLinkPath('board', path)) {
      out.push(
        `${target.board.name}'s ${path} can't follow a number. A part's dims.l, dims.w and dims.t; ` +
          `edge_grooves.<n>.depth, .width and .offset; panel_fit.groove_depth and panel_fit.groove_width; and ` +
          `place.<x|y|z>.offset (an at rule), place.<x|y|z>.count (a repeat), place.<x|y|z>.extend.0 and ` +
          `place.<x|y|z>.extend.1 (a span), place.<x|y|z>.spacing.step, place.<x|y|z>.spacing.ratio and ` +
          `place.<x|y|z>.spacing.sizes.<n> (a divide) and place.across.offset can.`,
      )
    } else if (target.kind === 'joint' && !isLinkPath('joint', path, target.joint.type)) {
      const j = target.joint
      out.push(
        `On ${jointWords(m, j)}, ${path} can't follow a number: a ${j.type.replace(/_/g, ' ')} joint's numbers are ` +
          `${linkableParams(j.type).map((k) => `params.${k}`).join(', ')}.`,
      )
    }
    const number = name === null ? null : linkTarget(name).name
    if (number === null || findNumber(m, scope, number)) continue
    const unreachable = outOfReach(m, scope, number, who)
    out.push(
      unreachable
        ? `${cap(unreachable)}. Link it to a number it can read, or make one it can (set_number with its "block"), ` +
            `earlier in this same batch if you like.`
        : `the piece has no number named ${number} — ${knownNumbers(m)}. Add it first with set_number (a new ` +
            `number needs a label), earlier in this same batch if you like.`,
    )
  }
  return out
}
