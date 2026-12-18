import { useEffect, useSyncExternalStore } from 'react'
import { HardwareTypeSchema, ModelSchema, builtInSources, doorEntryRefusal, whatOf } from '@tenon/core'
import type { HardwareType, Model, ShopDefaults, Sources } from '@tenon/core'
import { getLibraryItem, listLibrary } from './libraryApi.js'
import { useHowIBuild } from './useHowIBuild.js'

// Where a cabinet's new door, hinge and slide come from (build 2a, Task 18), as the server resolves
// them (packages/server/src/lib/sources.ts): How I build names a library entry for each
// (doors.cabinet_door on the Doors shelf, doors.hinge and drawers.slide on the Hardware shelf); a
// setting that names none, or one that can't be used (not on its shelf, not one door, not a hinge or a
// slide), gives the built-in one (core's builtInSources). A door is taken only when core's
// doorEntryRefusal has nothing to say about it; a hinge's or a slide's `what` is read through whatOf
// (a type stored by build 1 has none).
//
// One copy for the app, per set of ids: the first reader of a set reads the shelves, every reader after
// that has it at once. While it is read, `loading` is true and `sources` the built-in ones; a set that
// names nothing reads nothing. The built-in ones are made only when an edit asks for one of them.

type Ids = { door: string | null; hinge: string | null; slide: string | null }
type Found = { door?: Model; hinge?: HardwareType; slide?: HardwareType }

const idsOf = (shop: ShopDefaults): Ids => ({ door: shop.doors.cabinet_door, hinge: shop.doors.hinge, slide: shop.drawers.slide })
const keyOf = (ids: Ids): string => `${ids.door ?? ''}|${ids.hinge ?? ''}|${ids.slide ?? ''}`
const named = (ids: Ids): boolean => ids.door !== null || ids.hinge !== null || ids.slide !== null

let found = new Map<string, Found>() // each set of ids read, by keyOf
let reading = new Set<string>()
let version = 0
const listeners = new Set<() => void>()

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
const changed = (): void => {
  version++
  for (const l of listeners) l()
}

// The door the Doors shelf entry `id` is, when it can be placed as one door.
async function doorEntry(id: string): Promise<Model | undefined> {
  const item = await getLibraryItem(id)
  const parsed = item.shelf === 'doors' ? ModelSchema.safeParse(item.doc) : null
  return parsed?.success && doorEntryRefusal(parsed.data) === null ? parsed.data : undefined
}

// The Hardware shelf entry `id`, when its `what` is one of `whats`.
function hardwareEntry(listed: { id: string; hardware_type?: unknown }[], id: string, whats: readonly string[]): HardwareType | undefined {
  const parsed = HardwareTypeSchema.safeParse(listed.find((i) => i.id === id)?.hardware_type)
  if (!parsed.success) return undefined
  const what = whatOf(parsed.data)
  return what !== null && whats.includes(what) ? parsed.data : undefined
}

// Reads the entries a set of ids names; each that can't be read or used is left to the built-in one.
function read(ids: Ids): void {
  const key = keyOf(ids)
  if (found.has(key) || reading.has(key)) return
  reading.add(key)
  const mine = found
  const door = ids.door ? doorEntry(ids.door).catch(() => undefined) : Promise.resolve(undefined)
  const hardware = ids.hinge || ids.slide ? listLibrary('hardware').catch(() => []) : Promise.resolve([])
  void Promise.all([door, hardware]).then(([d, listed]) => {
    if (mine !== found) return // reset since
    reading.delete(key)
    found.set(key, {
      door: d,
      hinge: ids.hinge ? hardwareEntry(listed, ids.hinge, ['hinge']) : undefined,
      slide: ids.slide ? hardwareEntry(listed, ids.slide, ['slide', 'runners']) : undefined,
    })
    changed()
  })
}

// The built-in sources for `shop`, made the first time one is asked for (the door is a starter run
// fresh from How I build), and kept for that shop.
const builtIn = new WeakMap<ShopDefaults, () => Sources>()
function builtInFor(shop: ShopDefaults): () => Sources {
  let get = builtIn.get(shop)
  if (!get) {
    let made: Sources | undefined
    get = () => (made ??= builtInSources(shop))
    builtIn.set(shop, get)
  }
  return get
}

// The sources for `shop` and what was found for its ids: each read lazily, so a screen that makes no
// cabinet edit never builds the built-in door.
const NOTHING: Found = {}
const sourcesSeen = new WeakMap<ShopDefaults, WeakMap<Found, Sources>>()
function sourcesOf(shop: ShopDefaults, got: Found = NOTHING): Sources {
  const byFound = sourcesSeen.get(shop) ?? new WeakMap<Found, Sources>()
  sourcesSeen.set(shop, byFound)
  let s = byFound.get(got)
  if (!s) {
    const fallback = builtInFor(shop)
    s = {
      get door() {
        return got.door ?? fallback().door
      },
      get hinge() {
        return got.hinge ?? fallback().hinge
      },
      get slide() {
        return got.slide ?? fallback().slide
      },
    }
    byFound.set(got, s)
  }
  return s
}

export function useCabinetSources(): { sources: Sources; loading: boolean } {
  const { shop, loading: shopLoading } = useHowIBuild()
  useSyncExternalStore(subscribe, () => version)
  const ids = idsOf(shop)
  const key = keyOf(ids)
  useEffect(() => {
    if (!shopLoading && named(ids)) read(ids)
  }, [shopLoading, key]) // eslint-disable-line react-hooks/exhaustive-deps -- the ids are the key
  const got = found.get(key)
  return { sources: sourcesOf(shop, got), loading: shopLoading || (named(ids) && !got) }
}

// Forgets what was read, for a test that starts from a fresh server.
export function resetCabinetSources(): void {
  found = new Map()
  reading = new Set()
  changed()
}
