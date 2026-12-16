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

interface State {
  shop: ShopDefaults | null // null until the first read lands
  error: string | null // why the first read failed
}

let state: State = { shop: null, error: null }
let inflight: Promise<void> | null = null
let queue: Promise<unknown> = Promise.resolve() // the saves, one after another
let generation = 0 // bumped by reset, so a read still on its way from before it is ignored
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

function load(): void {
  if (state.shop || inflight) return
  const mine = generation
  if (state.error) set({ error: null })
  inflight = getHowIBuild()
    .then(
      (shop) => {
        if (mine === generation) set({ shop, error: null })
      },
      (e) => {
        if (mine === generation) set({ error: say(e) })
      },
    )
    .finally(() => {
      if (mine === generation) inflight = null
    })
}

// Saves `patch` (the settings to change, by section) and takes the saved whole as the shop's.
// Saves go to the server one after another, so the last one sent is the one that stays. Rejects with
// the server's words, and leaves the shop as it was, when it refuses.
function save(patch: ShopPatch): Promise<void> {
  const run = queue.then(async () => {
    set({ shop: await putHowIBuild(patch), error: null })
  })
  queue = run.catch(() => undefined) // one that fails doesn't hold up the next
  return run
}

export function useHowIBuild(): {
  shop: ShopDefaults
  loading: boolean
  error: string | null
  save(patch: ShopPatch): Promise<void>
} {
  const { shop, error } = useSyncExternalStore(subscribe, () => state)
  useEffect(load, [])
  return { shop: shop ?? SHOP_DEFAULTS, loading: shop === null && error === null, error, save }
}

// Forgets what was read, for a test that starts from a fresh server.
export function resetHowIBuild(): void {
  generation++
  inflight = null
  queue = Promise.resolve()
  set({ shop: null, error: null })
}
