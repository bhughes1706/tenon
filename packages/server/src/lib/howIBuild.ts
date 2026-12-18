// "How I build" (build 1, door layouts, Task 12): the shop's defaults. The settings row
// `how_i_build` holds them as JSON, and every read goes through ShopDefaultsSchema, so what leaves
// here is always the parsed whole: the layout edits and the starter doors are built from it.
// A row that is missing means the defaults, and so does one that no longer parses (the schema
// changed under it, or it was written by hand), after saying so: start-up must not fail on it.
import { ShopDefaultsSchema, SHOP_DEFAULTS } from '@tenon/core'
import type { ShopDefaults } from '@tenon/core'
import { getDb } from '../db.js'
import { doorEntry, hingeEntry, slideEntry } from './sources.js'
import type { Entry } from './sources.js'

const KEY = 'how_i_build'

// Input that can't be used: `status` is the HTTP status the REST route answers with, as
// LibraryError's is.
export class HowIBuildError extends Error {
  readonly status = 400
  constructor(message: string) {
    super(message)
    this.name = 'HowIBuildError'
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// A copy of the defaults each time, so nothing a caller does to its result can reach SHOP_DEFAULTS.
const defaults = (): ShopDefaults => ShopDefaultsSchema.parse({})

// The shop's defaults: what is stored, or the defaults when nothing is stored or what is stored
// can't be read.
export function getHowIBuild(): ShopDefaults {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined
  if (!row) return defaults()
  let stored: unknown
  try {
    stored = JSON.parse(row.value)
  } catch {
    console.error('how_i_build: the stored value is not JSON, so the defaults are in use. Save How I build again to mend it.')
    return defaults()
  }
  const parsed = ShopDefaultsSchema.safeParse(stored)
  if (!parsed.success) {
    console.error(
      `how_i_build: the stored value no longer fits (${words(parsed.error.issues)}), so the defaults are in use. ` +
        'Save How I build again to mend it.',
    )
    return defaults()
  }
  return parsed.data
}

// The settings that name a library entry, and what the entry must be.
const LIBRARY_SETTINGS: ['doors' | 'drawers', string, (id: string) => Entry<unknown>][] = [
  ['doors', 'cabinet_door', doorEntry],
  ['doors', 'hinge', hingeEntry],
  ['drawers', 'slide', slideEntry],
]

// A full or partial ShopDefaults merged into what is there (a section's own keys one by one), then
// parsed as a whole and stored. Returns the saved whole. Throws a HowIBuildError, saving nothing,
// for anything that isn't a setting or isn't a value one can take, and for a library id (the cabinet
// door, the hinge, the slide) sent that isn't an entry of the right kind on the right shelf.
export function setHowIBuild(input: unknown): ShopDefaults {
  if (!isObject(input)) {
    throw new HowIBuildError(
      'Send How I build as an object: the settings to change, like { "joints": { "tenon_len_fraction": 0.6 } }.',
    )
  }
  const current = getHowIBuild() as Record<string, unknown>
  const merged: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(input)) {
    const there = current[key]
    merged[key] = isObject(there) && isObject(value) ? { ...there, ...value } : value
  }
  const parsed = ShopDefaultsSchema.safeParse(merged)
  if (!parsed.success) throw new HowIBuildError(words(parsed.error.issues))
  // Only the ids this call sends are checked: one saved earlier whose entry has since been deleted must
  // not stop another setting being saved (a cabinet started under it falls back, resolveSources). The
  // slide's 'runners' (wooden runners) is no library id, and needs no entry.
  for (const [section, key, entry] of LIBRARY_SETTINGS) {
    const sent = input[section]
    const id = (parsed.data[section] as Record<string, unknown>)[key]
    if (isObject(sent) && key in sent && typeof id === 'string' && id !== 'runners') {
      const found = entry(id)
      if (!found.ok) throw new HowIBuildError(found.why)
    }
  }
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(parsed.data))
  return parsed.data
}

// ── Saying what is wrong ─────────────────────────────────────────────────────

type Issue = { code: string; path: Array<string | number>; message: string; keys?: string[] }

// The settings there are, for the message that names one that isn't: every section of the defaults
// (so a section added later is listed without anyone remembering to).
const SECTIONS = Object.keys(SHOP_DEFAULTS)
const SETTINGS: Record<string, string[]> = Object.fromEntries(Object.entries(SHOP_DEFAULTS).map(([section, set]) => [section, Object.keys(set)]))
const sectionList = `${SECTIONS.slice(0, -1).join(', ')} and ${SECTIONS[SECTIONS.length - 1]}`

function words(issues: Issue[]): string {
  return issues
    .map((i) => {
      const where = i.path.join('.')
      if (i.code === 'unrecognized_keys') {
        const named = (i.keys ?? []).map((k) => (where ? `${where}.${k}` : k))
        const known = where ? `The settings in ${where} are ${(SETTINGS[where] ?? []).join(', ')}.` : `How I build has the sections ${sectionList}.`
        return `${named.join(', ')} ${named.length === 1 ? "isn't a How I build setting" : "aren't How I build settings"}. ${known}`
      }
      const what = i.code === 'invalid_union' ? "isn't a value this setting takes" : i.message
      return `${where || 'How I build'}: ${what}`
    })
    .join(' ')
}
