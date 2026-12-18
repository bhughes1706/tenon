// Where a new cabinet's door, hinge and slide come from (build 2a, Task 15). How I build names a
// library entry for each (doors.cabinet_door on the Doors shelf, doors.hinge and drawers.slide on
// the Hardware shelf). A hinge or slide setting that names none is the Hardware shelf's starter entry
// for the role, as he has edited it (spec §5.5–5.6, final review I2): the side-mount slide
// (slide_side_full), and the concealed hinge for the fit (hinge_ff_half, or hinge_inset when
// doors.cabinet_fit is 'inset'). A door setting that names none is the built-in Shaker door. An entry
// that is gone or isn't what it should be gives the built-in one (core's builtInSources), and says so
// in the log.
//
// This file reads the library's table itself, as howIBuild.ts and library.ts read what they need,
// and imports neither: howIBuild.ts uses it to check the ids it is given, and library.ts uses
// resolveSources to start a built-in cabinet.
import { HardwareTypeSchema, ModelSchema, STARTER_SLIDE_KEY, builtInSources, doorEntryRefusal, starterHingeKey, whatOf } from '@tenon/core'
import type { HardwareType, Model, ShopDefaults, Sources } from '@tenon/core'
import { getDb } from '../db.js'

// An entry as it can be used, or why it can't, in shop words.
export type Entry<T> = { ok: true; value: T } | { ok: false; why: string }

// The Hardware shelf's entry that is the starter `key` (its starter_key), the first made where there
// were ever two; undefined when the shelf has none.
function starterOn(key: string): string | undefined {
  const row = getDb()
    .prepare("SELECT id FROM library_items WHERE shelf = 'hardware' AND starter_key = ? ORDER BY created_at, rowid LIMIT 1")
    .get(key) as { id: string } | undefined
  return row?.id
}

// The stored document of the library item `id`, when it is on `shelf` and is JSON.
function docOn(id: string, shelf: 'doors' | 'hardware'): unknown {
  const row = getDb().prepare('SELECT doc FROM library_items WHERE id = ? AND shelf = ?').get(id, shelf) as { doc: string } | undefined
  if (!row) return undefined
  try {
    return JSON.parse(row.doc) as unknown
  } catch {
    return undefined
  }
}

// A door from the Doors shelf: one door, as the edits that place a door in a cabinet can use it.
export function doorEntry(id: string): Entry<Model> {
  const notThere: Entry<Model> = { ok: false, why: "That door isn't on the Doors shelf." }
  const doc = docOn(id, 'doors')
  const parsed = doc === undefined ? null : ModelSchema.safeParse(doc)
  if (!parsed?.success) return notThere
  const refusal = doorEntryRefusal(parsed.data)
  return refusal === null ? { ok: true, value: parsed.data } : { ok: false, why: refusal }
}

// A hardware entry whose `what` (read as the schema reads it: a type stored by build 1 has none, and
// whatOf takes it from its kind) is one of `whats`. `noun` is the word the refusal uses.
function hardwareEntry(id: string, whats: readonly string[], noun: string): Entry<HardwareType> {
  const doc = docOn(id, 'hardware')
  const parsed = doc === undefined ? null : HardwareTypeSchema.safeParse(doc)
  if (parsed?.success) {
    const what = whatOf(parsed.data)
    if (what !== null && whats.includes(what)) return { ok: true, value: parsed.data }
  }
  return { ok: false, why: `That isn't a ${noun} on the Hardware shelf.` }
}

export const hingeEntry = (id: string): Entry<HardwareType> => hardwareEntry(id, ['hinge'], 'hinge')
export const slideEntry = (id: string): Entry<HardwareType> => hardwareEntry(id, ['slide', 'runners'], 'slide')

// The sources of a new cabinet made under `shop`: the entry each of its three settings names where
// it is the right kind; for a hinge or slide setting that names none, the Hardware shelf's starter for
// the role; else the built-in one. Each that falls back says so, once, in the log (a setting saved with
// an entry that has since been deleted, a starter he deleted from the shelf, or a database restored
// from elsewhere). A slide of 'runners' names no entry: the built-in sources make wooden runners from
// How I build.
export function resolveSources(shop: ShopDefaults): Sources {
  let builtIn: Sources | undefined
  const fallback = (): Sources => (builtIn ??= builtInSources(shop))

  const pick = <K extends keyof Sources>(setting: string, id: string | null, entry: (id: string) => Entry<Sources[K]>, source: K): Sources[K] => {
    if (id === null) return fallback()[source]
    const found = entry(id)
    if (found.ok) return found.value
    console.error(`how_i_build: ${setting} is ${id}, which can't be used (${found.why}), so the built-in one is used.`)
    return fallback()[source]
  }
  // A setting of null: the shelf's starter entry `key`, as he has edited it.
  const starter = <K extends 'hinge' | 'slide'>(setting: string, key: string, entry: (id: string) => Entry<Sources[K]>, source: K): Sources[K] => {
    const id = starterOn(key)
    const found = id === undefined ? null : entry(id)
    if (found?.ok) return found.value
    const why = found === null ? "it isn't on the Hardware shelf" : found.why
    console.error(`how_i_build: ${setting} names none, and the Hardware shelf's starter ${key} can't be used (${why}), so the built-in one is used.`)
    return fallback()[source]
  }
  return {
    door: pick('doors.cabinet_door', shop.doors.cabinet_door, doorEntry, 'door'),
    hinge: shop.doors.hinge === null
      ? starter('doors.hinge', starterHingeKey(shop), hingeEntry, 'hinge')
      : pick('doors.hinge', shop.doors.hinge, hingeEntry, 'hinge'),
    slide: shop.drawers.slide === null
      ? starter('drawers.slide', STARTER_SLIDE_KEY, slideEntry, 'slide')
      : pick('drawers.slide', shop.drawers.slide === 'runners' ? null : shop.drawers.slide, slideEntry, 'slide'),
  }
}
