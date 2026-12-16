import { useEffect, useSyncExternalStore } from 'react'
import { SHOP_DEFAULTS } from '@tenon/core'
import type { ShopDefaults } from '@tenon/core'
import { getHowIBuild, putHowIBuild } from './howIBuildApi.js'
import type { ShopPatch } from './howIBuildApi.js'

// The shop's "How I build" defaults, for the page that edits them and for the designer, which
// starts every new part from them. One copy lives in this module: the first reader fetches it, every
// reader after that has it at once, and a save reaches all of them. Until it has arrived, and when
// it can't be read, `shop` is the standard defaults (core's SHOP_DEFAULTS) and `error` says why;
// the next reader to mount tries again.
//
// The set may be changed in another tab, so a reader that asks (`revalidate`: the designer, the How I
// build page) shows the copy the app has at once and reads again meanwhile, taking what comes (stale
// while revalidating). A read that fails then leaves the copy as it was, with no error. A read never
// overwrites a save: one that began before a save landed, or that lands while one is on its way,
// may be older than what the save gave, so its answer is left.

interface State {
  shop: ShopDefaults | null // null until the first read lands
  error: string | null // why the first read failed
}

let state: State = { shop: null, error: null }
let inflight: Promise<void> | null = null
let queue: Promise<unknown> = Promise.resolve() // the saves, one after another
let generation = 0 // bumped by reset, so a read still on its way from before it is ignored
let saving = 0 // saves queued or on their way
let saved = 0 // saves that have landed
const listeners = new Set<() => void>()

function set(next: Partial<State>): void {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

const say = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// Reads the saved set, unless a read is on its way already.
function read(): void {
  if (inflight) return
  const mine = generation
  const landedThen = saved
  if (state.error) set({ error: null })
  inflight = getHowIBuild()
    .then(
      (shop) => {
        if (mine === generation && landedThen === saved && saving === 0) set({ shop, error: null })
      },
      (e) => {
        if (mine === generation && !state.shop) set({ error: say(e) }) // a copy that is there stays, unquestioned
      },
    )
    .finally(() => {
      if (mine === generation) inflight = null
    })
}

// A reader that has no copy yet reads one.
function load(): void {
  if (!state.shop) read()
}

// Saves `patch` (the settings to change, by section) and takes the saved whole as the shop's.
// Saves go to the server one after another, so the last one sent is the one that stays. Rejects with
// the server's words, and leaves the shop as it was, when it refuses.
function save(patch: ShopPatch): Promise<void> {
  saving++
  const run = queue.then(async () => {
    try {
      const shop = await putHowIBuild(patch)
      saved++
      set({ shop, error: null })
    } finally {
      saving--
      if (!state.shop) read() // a first read this save kept out, and a save that didn't give the set
    }
  })
  queue = run.catch(() => undefined) // one that fails doesn't hold up the next
  return run
}

export function useHowIBuild(opts: { revalidate?: boolean } = {}): {
  shop: ShopDefaults
  loading: boolean
  error: string | null
  save(patch: ShopPatch): Promise<void>
} {
  const { shop, error } = useSyncExternalStore(subscribe, () => state)
  const revalidate = opts.revalidate === true
  useEffect(revalidate ? read : load, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, when it mounts
  return { shop: shop ?? SHOP_DEFAULTS, loading: shop === null && error === null, error, save }
}

// Forgets what was read, for a test that starts from a fresh server.
export function resetHowIBuild(): void {
  generation++
  inflight = null
  queue = Promise.resolve()
  set({ shop: null, error: null })
}
