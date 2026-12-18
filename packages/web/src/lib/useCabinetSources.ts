import { useEffect, useRef, useSyncExternalStore } from 'react'
import { HardwareTypeSchema, ModelSchema, builtInSources, doorEntryRefusal, whatOf } from '@tenon/core'
import type { HardwareType, Model, ShopDefaults, Sources } from '@tenon/core'
import { LibraryError, getLibraryItem, listLibrary } from './libraryApi.js'
import type { LibraryItem } from './libraryApi.js'
import { useHowIBuild } from './useHowIBuild.js'

// Where a cabinet's new door, hinge and slide come from (build 2a, Task 18), as the server resolves
// them (packages/server/src/lib/sources.ts): How I build names a library entry for each
// (doors.cabinet_door on the Doors shelf, doors.hinge and drawers.slide on the Hardware shelf); a
// setting that names none, or one that can't be used (not on its shelf, not one door, not a hinge or a
// slide), gives the built-in one (core's builtInSources); so does a slide of 'runners', the wooden
// runners core makes from How I build's clearances. A door is taken only when core's
// doorEntryRefusal has nothing to say about it; a hinge's or a slide's `what` is read through whatOf
// (a type stored by build 1 has none).
//
// One copy for the app, per set of ids: the first reader of a set reads the shelves, every reader after
// that has it at once. While it is read, `loading` is true (the edits that need the entries wait:
// useBlockEdit) and `sources` the built-in ones; a set that names nothing reads nothing. The built-in
// ones are made only when an edit asks for one of them.
//
// The server reads its library on every edit, so the screen reads again too (fix round 1):
//   - a read that fails (the library didn't answer) keeps nothing: a copy read before stays, and with
//     none `loading` stays true, so an edit never quietly uses the built-in one for an entry How I build
//     names; the next reader to mount reads again. An entry the library says isn't there (404, or an
//     id it refuses, 400) is one that can't be used, which the server too answers with the built-in one;
//   - a reader that asks (`revalidate`: the designer, as it does How I build) has the copy the app has
//     at once and reads again each time it mounts, taking what comes (stale while revalidating), so an
//     entry changed on the Hardware page or by the connector is the one its next edit uses.

type Ids = { door: string | null; hinge: string | null; slide: string | null }
type Found = { door?: Model; hinge?: HardwareType; slide?: HardwareType }

const idsOf = (shop: ShopDefaults): Ids => ({
  door: shop.doors.cabinet_door,
  hinge: shop.doors.hinge,
  slide: shop.drawers.slide === 'runners' ? null : shop.drawers.slide, // wooden runners: no entry to read
})
const keyOf = (ids: Ids): string => `${ids.door ?? ''}|${ids.hinge ?? ''}|${ids.slide ?? ''}`
const named = (ids: Ids): boolean => ids.door !== null || ids.hinge !== null || ids.slide !== null

let found = new Map<string, Found>() // the last read of each set of ids that landed, by keyOf
let reading = new Set<string>()
let generation = 0 // bumped by reset, so a read still on its way from before it is ignored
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

// Whether the library's refusal says the entry isn't there: an id it doesn't have, or refuses.
const notThere = (e: unknown): boolean => e instanceof LibraryError && (e.status === 404 || e.status === 400)

// The door the Doors shelf entry `id` is, when it can be placed as one door; undefined when it can't
// be used. Throws when the library didn't answer.
async function doorEntry(id: string): Promise<Model | undefined> {
  let item: LibraryItem
  try {
    item = await getLibraryItem(id)
  } catch (e) {
    if (notThere(e)) return undefined
    throw e
  }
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

// The entries a set of ids names, each that can't be used left to the built-in one. Throws when the
// library didn't answer.
async function entriesOf(ids: Ids): Promise<Found> {
  const [door, listed] = await Promise.all([
    ids.door ? doorEntry(ids.door) : Promise.resolve(undefined),
    ids.hinge || ids.slide ? listLibrary('hardware') : Promise.resolve([]),
  ])
  return {
    door,
    hinge: ids.hinge ? hardwareEntry(listed, ids.hinge, ['hinge']) : undefined,
    slide: ids.slide ? hardwareEntry(listed, ids.slide, ['slide', 'runners']) : undefined,
  }
}

// Reads the entries a set of ids names, unless a read of it is on its way already; one that fails
// keeps nothing (see above).
function read(ids: Ids): void {
  const key = keyOf(ids)
  if (reading.has(key)) return
  reading.add(key)
  const mine = generation
  void entriesOf(ids)
    .then(
      (got) => {
        if (mine === generation) found.set(key, got)
      },
      () => undefined,
    )
    .finally(() => {
      if (mine !== generation) return
      reading.delete(key)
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

// `revalidate`: read again when this reader mounts (and when How I build names other entries), even
// with a copy; the designer asks for it. Any other reader reads only when the app has no copy.
export function useCabinetSources(opts: { revalidate?: boolean } = {}): { sources: Sources; loading: boolean } {
  const { shop, loading: shopLoading } = useHowIBuild()
  useSyncExternalStore(subscribe, () => version)
  const ids = idsOf(shop)
  const key = keyOf(ids)
  const revalidate = opts.revalidate === true
  const readHere = useRef<string | null>(null) // the set this reader has read again since it mounted
  useEffect(() => {
    if (shopLoading || !named(ids)) return
    if (revalidate && readHere.current !== key) {
      readHere.current = key
      read(ids)
    } else if (!found.has(key)) read(ids)
  }, [shopLoading, key]) // eslint-disable-line react-hooks/exhaustive-deps -- the ids are the key
  const got = found.get(key)
  return { sources: sourcesOf(shop, got), loading: shopLoading || (named(ids) && !got) }
}

// Forgets what was read, for a test that starts from a fresh server.
export function resetCabinetSources(): void {
  generation++
  found = new Map()
  reading = new Set()
  changed()
}
