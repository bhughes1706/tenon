import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { HardwareTypeSchema, ModelSchema, STARTER_SLIDE_KEY, builtInSources, doorEntryRefusal, starterHingeKey, whatOf } from '@tenon/core'
import type { HardwareType, Model, ShopDefaults, Sources } from '@tenon/core'
import { LibraryError, getLibraryItem, listLibrary } from './libraryApi.js'
import type { LibraryItem } from './libraryApi.js'
import { useHowIBuild } from './useHowIBuild.js'

// Where a cabinet's new door, hinge and slide come from (build 2a, Task 18), as the server resolves
// them (packages/server/src/lib/sources.ts): How I build names a library entry for each
// (doors.cabinet_door on the Doors shelf, doors.hinge and drawers.slide on the Hardware shelf). A hinge
// or slide setting that names none is the Hardware shelf's starter entry for the role, found in the
// listing by its starter_key, as he has edited it on the Hardware page (spec §5.5–5.6, final review
// I2): the side-mount slide, and the concealed hinge for the fit (core's STARTER_SLIDE_KEY,
// starterHingeKey). A door setting that names none is the built-in Shaker door. An entry that is gone
// or can't be used (not on its shelf, not one door, not a hinge or a slide) gives the built-in one
// (core's builtInSources); so does a slide of 'runners', the wooden runners core makes from How I
// build's clearances. A door is taken only when core's doorEntryRefusal has nothing to say about it; a
// hinge's or a slide's `what` is read through whatOf (a type stored by build 1 has none).
//
// One copy for the app, per set of settings: the first reader of a set reads the shelves, every reader
// after that has it at once. While it is read, `loading` is true (the edits that need the entries wait:
// useBlockEdit) and `sources` the built-in ones. The built-in ones are made only when an edit asks for
// one of them. A reader that `skip`s (on a piece that isn't a cabinet, or a shelf of doors) reads
// nothing: only a cabinet uses the entries.
//
// The server reads its library on every edit, so the screen reads again too (fix round 1):
//   - a read that fails (the library didn't answer) keeps nothing: a copy read before stays, and with
//     none `failed` is true, so an edit never quietly uses the built-in one for an entry the shelf
//     has; the edits that need an entry are refused in words, the others go ahead (useBlockEdit), and
//     the screen says the library couldn't be read, with Try again (`retry`; final review M8). The
//     window taking the focus, or coming back online, reads again too, as does the next reader to
//     mount. An entry the library says isn't there (404, or an id it refuses, 400) is one that can't
//     be used, which the server too answers with the built-in one;
//   - a reader that asks (`revalidate`: the designer, as it does How I build) has the copy the app has
//     at once and reads again each time it mounts, taking what comes (stale while revalidating), so an
//     entry changed on the Hardware page or by the connector is the one its next edit uses.

// What a setting asks of the library: an entry by its id, the Hardware shelf's starter entry for the
// role (a hinge or slide setting of null), or nothing (the built-in door, the wooden runners).
type Want = { id: string } | { starter: string } | null
type Wants = { door: string | null; hinge: Want; slide: Want }
type Found = { door?: Model; hinge?: HardwareType; slide?: HardwareType }

const wantsOf = (shop: ShopDefaults): Wants => ({
  door: shop.doors.cabinet_door,
  hinge: shop.doors.hinge === null ? { starter: starterHingeKey(shop) } : { id: shop.doors.hinge },
  slide: shop.drawers.slide === 'runners' ? null : shop.drawers.slide === null ? { starter: STARTER_SLIDE_KEY } : { id: shop.drawers.slide },
})
const wantKey = (w: Want): string => (w === null ? '' : 'id' in w ? w.id : `starter:${w.starter}`)
const keyOf = (w: Wants): string => `${w.door ?? ''}|${wantKey(w.hinge)}|${wantKey(w.slide)}`
const named = (w: Wants): boolean => w.door !== null || w.hinge !== null || w.slide !== null

let found = new Map<string, Found>() // the last read of each set of settings that landed, by keyOf
let reading = new Set<string>()
let failed = new Set<string>() // the sets whose last read failed, with none landed since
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

type Listed = { id: string; starter_key?: string | null; hardware_type?: unknown }[]

// The Hardware shelf entry a setting wants (by its id, or the first listed that is the starter: the
// listing is in the order the server keeps), when its `what` is one of `whats`.
function hardwareEntry(listed: Listed, want: Want, whats: readonly string[]): HardwareType | undefined {
  if (want === null) return undefined
  const item = 'id' in want ? listed.find((i) => i.id === want.id) : listed.find((i) => i.starter_key === want.starter)
  const parsed = HardwareTypeSchema.safeParse(item?.hardware_type)
  if (!parsed.success) return undefined
  const what = whatOf(parsed.data)
  return what !== null && whats.includes(what) ? parsed.data : undefined
}

// The entries a set of settings wants, each that can't be used left to the built-in one. Throws when
// the library didn't answer.
async function entriesOf(wants: Wants): Promise<Found> {
  const [door, listed] = await Promise.all([
    wants.door ? doorEntry(wants.door) : Promise.resolve(undefined),
    wants.hinge || wants.slide ? listLibrary('hardware') : Promise.resolve([]),
  ])
  return {
    door,
    hinge: hardwareEntry(listed, wants.hinge, ['hinge']),
    slide: hardwareEntry(listed, wants.slide, ['slide', 'runners']),
  }
}

// Reads the entries a set of settings wants, unless a read of it is on its way already; one that
// fails keeps nothing (see above).
function read(wants: Wants): void {
  const key = keyOf(wants)
  if (reading.has(key)) return
  reading.add(key)
  const mine = generation
  void entriesOf(wants)
    .then(
      (got) => {
        if (mine !== generation) return
        found.set(key, got)
        failed.delete(key)
      },
      () => {
        if (mine === generation) failed.add(key)
      },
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

export type CabinetSources = {
  sources: Sources
  loading: boolean // the first read is on its way: the edits that need an entry wait
  failed: boolean // the read failed, with none landed: the edits that need an entry are refused, in words
  retry: () => void // reads again
  fromLibrary: Record<keyof Sources, boolean> // which of the three is a library entry (the others: How I build's own)
}

// `revalidate`: read again when this reader mounts (and when How I build names other entries), even
// with a copy; the designer asks for it. Any other reader reads only when the app has no copy.
// `skip`: read nothing (a piece that isn't a cabinet; a shelf of doors).
export function useCabinetSources(opts: { revalidate?: boolean; skip?: boolean } = {}): CabinetSources {
  const { shop, loading: shopLoading } = useHowIBuild()
  useSyncExternalStore(subscribe, () => version)
  const wants = wantsOf(shop)
  const key = keyOf(wants)
  const revalidate = opts.revalidate === true
  const skip = opts.skip === true
  const readHere = useRef<string | null>(null) // the set this reader has read again since it mounted
  useEffect(() => {
    if (skip || shopLoading || !named(wants)) return
    if (revalidate && readHere.current !== key) {
      readHere.current = key
      read(wants)
    } else if (!found.has(key)) read(wants)
  }, [skip, shopLoading, key]) // eslint-disable-line react-hooks/exhaustive-deps -- the settings are the key
  const got = found.get(key)
  const unread = named(wants) && !got
  const didFail = !skip && !shopLoading && unread && failed.has(key)
  // A failed read is tried again when the window takes the focus or comes back online.
  useEffect(() => {
    if (!didFail) return
    const again = () => read(wants)
    window.addEventListener('focus', again)
    window.addEventListener('online', again)
    return () => {
      window.removeEventListener('focus', again)
      window.removeEventListener('online', again)
    }
  }, [didFail, key]) // eslint-disable-line react-hooks/exhaustive-deps -- the settings are the key
  const retry = useCallback(() => {
    if (!shopLoading && named(wants)) read(wants)
  }, [shopLoading, key]) // eslint-disable-line react-hooks/exhaustive-deps -- the settings are the key
  const fromLibrary = { door: wants.door !== null, hinge: wants.hinge !== null, slide: wants.slide !== null }
  return { sources: sourcesOf(shop, got), loading: shopLoading || (unread && !didFail), failed: didFail, retry, fromLibrary }
}

// Forgets what was read, for a test that starts from a fresh server.
export function resetCabinetSources(): void {
  generation++
  found = new Map()
  reading = new Set()
  failed = new Set()
  changed()
}
