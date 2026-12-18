// The parts a number moves, for hover lighting (digest §2.3): hover the stile width and the
// stiles, rails and panels light. Pure: no React.
//
// The engine decides: the number (or one of the piece's sizes) is nudged through validateOps +
// applyOps, and every board whose box moved is lit, the rules' copies included. To those are
// added the boards that follow the number by a link (a groove depth moves no box), a mirror
// following its source's links (its dims and grooves are its source's), and both boards of every
// joint that follows it (a tenon thickness). The middle rails' count ('mid_rails', the numbers
// column's row) and the mullions in every panel ('mullions') are no numbers: each is nudged as the
// column's + changes it, by a layout edit, with the shop's How I build defaults that edit would use. Worked out once per model object, shop and scope.
//
// `scope`: in a cabinet, the block the pick is in (useDesignerData's scope). The number is the one
// that block reads (core's findNumber), nudged in its own block, and a board or joint follows it only
// when its own link reads that number: a door's stile width lights the door, never the face frame's
// stiles, whose stile width has the same name. Without a scope (a door on its own), by name, as in
// build 1.

import { applyOps, findNumber, randomIds, scopeOfBoard, scopeOfJoint, SHOP_DEFAULTS, validateOps, worldAABB } from '@tenon/core'
import type { Board, Joint, Model, Op, ShopDefaults } from '@tenon/core'
import { doorMullionCount, doorMullionsOps, midRailCount, midRailsOps, numberOps } from './doorOps.js'

const NUDGE = 1 / 16 // in
const MOVED = 1e-9 // in

const memo = new WeakMap<Model, WeakMap<ShopDefaults, Map<string, string[]>>>()

// `shop`: the How I build defaults the layout edit behind the middle rails' count would start new
// parts from (the standard ones when none is given).
export function partsUsing(model: Model, key: string, shop: ShopDefaults = SHOP_DEFAULTS, scope?: string): string[] {
  let byShop = memo.get(model)
  if (!byShop) {
    byShop = new WeakMap()
    memo.set(model, byShop)
  }
  let byKey = byShop.get(shop)
  if (!byKey) {
    byKey = new Map()
    byShop.set(shop, byKey)
  }
  const at = `${scope ?? ''}:${key}`
  let parts = byKey.get(at)
  if (!parts) {
    parts = findParts(model, key, shop, scope)
    byKey.set(at, parts)
  }
  return parts
}

function findParts(model: Model, key: string, shop: ShopDefaults, scope: string | undefined): string[] {
  const used = nudged(model, key, shop, scope)
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  // Whether a link to `key` from `from` (a board's or a joint's scope) reads the number nudged.
  const target = scope === undefined ? undefined : findNumber(model, scope, key)
  const reads = (from: () => string | null): boolean => scope === undefined || (target !== undefined && findNumber(model, from(), key) === target)
  const names = (links: Record<string, string> | undefined): string[] => Object.values(links ?? {})
  const boardReads = (b: Board) => reads(() => scopeOfBoard(model, b.id))
  for (const b of model.boards) {
    const source = b.place?.kind === 'mirror' ? byId.get(b.place.of) : undefined
    if ((names(b.links).includes(key) && boardReads(b)) || (source && names(source.links).includes(key) && boardReads(source))) used.add(b.id)
  }
  for (const j of model.joints) {
    if (!names(j.links).includes(key) || !reads(() => scopeOfJoint(model, j as Joint))) continue
    used.add(j.a)
    used.add(j.b)
  }
  return model.boards.filter((b) => used.has(b.id)).map((b) => b.id)
}

// The number's value now: one of the piece's sizes (size.0–2), the middle rails' count (of the scope's
// frame, else the door's), or a named number (the one the scope reads, else the one of that name).
function valueOf(model: Model, key: string, scope: string | undefined): number | undefined {
  if (key === MID_RAILS) return midRailCount(model, scope) ?? undefined
  if (key === MULLIONS) return doorMullionCount(model, scope) ?? undefined
  const size = /^size\.([012])$/.exec(key)
  if (size) return model.piece?.size[Number(size[1])]
  if (scope !== undefined) return findNumber(model, scope, key)?.value
  return model.piece?.numbers.find((n) => n.name === key)?.value
}

// A count (a repeat's) steps by one; a length by 1/16″. The numbers column writes a count plain.
export const isCount = (model: Model, key: string): boolean =>
  model.boards.some((b) => Object.entries(b.links ?? {}).some(([path, name]) => name === key && /^place\.[xyz]\.count$/.test(path)))

// The boards whose box moves when the number steps up, or down when the engine refuses up.
function nudged(model: Model, key: string, shop: ShopDefaults, scope: string | undefined): Set<string> {
  const now = valueOf(model, key, scope)
  if (now === undefined) return new Set()
  const step = key === MID_RAILS || key === MULLIONS || isCount(model, key) ? 1 : NUDGE
  for (const value of [now + step, now - step]) {
    const checked = validateOps(opsFor(model, key, value, shop, scope), model)
    if (!checked.ok) continue
    return movedBoards(model, applyOps(model, checked.ops).model)
  }
  return new Set()
}

const MID_RAILS = 'mid_rails'
const MULLIONS = 'mullions'

function opsFor(model: Model, key: string, value: number, shop: ShopDefaults, scope: string | undefined): Op[] {
  if (key === MID_RAILS) return midRailsOps(model, value, shop, randomIds, scope)
  if (key === MULLIONS) return doorMullionsOps(model, value, shop, randomIds, scope)
  return numberOps(model, key, value, scope)
}

function movedBoards(before: Model, after: Model): Set<string> {
  const now = new Map(after.boards.map((b) => [b.id, b]))
  const moved = new Set<string>()
  for (const b of before.boards) {
    const a = now.get(b.id)
    if (!a || boxMoved(b, a)) moved.add(b.id)
  }
  return moved
}

function boxMoved(p: Board, q: Board): boolean {
  const a = worldAABB(p)
  const b = worldAABB(q)
  return [0, 1, 2].some((i) => Math.abs(a.min[i] - b.min[i]) > MOVED || Math.abs(a.max[i] - b.max[i]) > MOVED)
}
