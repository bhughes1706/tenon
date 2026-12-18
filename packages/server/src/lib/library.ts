// The library (designer part A, Task 11): pieces and hardware types kept on shelves for reuse.
// ONE implementation behind both the REST routes (routes/library.ts) and the MCP tools
// (mcp/server.ts), like modelService.ts is for models.
//
// A piece on a shelf is a model document with the rules' generated copies left out, rev 0 and no
// job; a hardware item is one hardware type. Making a model from an item (modelService's
// createModel, through pieceFromLibraryItem below) COPIES the doc, so a model never reads the
// library again: saving over an item, renaming it or deleting it cannot reach a model made from
// it. The model keeps the item's name in `piece.from`, so "Your copy of ... from the Doors shelf"
// still reads after the item is gone. The exception is a built-in starter (an item with a
// starter_key): it is built fresh from How I build when a model is started from it, so the
// settings the shop has now reach the new piece (never one that exists).
//
// This file must not import modelService.ts (which imports it); it reads the models table itself.
import { getDb } from '../db.js'
import {
  ModelSchema, HardwareTypeSchema, StarterRefused, evaluateRules, buildStarter, buildStarterPieces, builtInSources, blockById, extractDoor,
  isDoorBlock, makeLibraryId, makeModelId, oldStarters, upgradeDoc, SHOP_DEFAULTS, STARTER_HARDWARE,
} from '@tenon/core'
import type { Model, HardwareType, ShopDefaults, Sources, StarterPiece } from '@tenon/core'
import { getHowIBuild } from './howIBuild.js'
import { LibraryError } from './libraryError.js'
import { RulesRefuseShelving, issuesOf, shelvedDoc } from './shelvedDoc.js'
import { resolveSources } from './sources.js'

// The error and the shelved form live in files of their own, which don't touch the database, so
// convertDocs.ts (run by openDb) can use them without importing db.js back. The error is
// re-exported here, where the routes and tools import it from.
export { LibraryError }

export const LIBRARY_SHELVES = ['doors', 'cases', 'drawers', 'parts', 'hardware'] as const
export type LibraryShelf = (typeof LIBRARY_SHELVES)[number]

const SHELF_LIST = LIBRARY_SHELVES.join(', ')
const isShelf = (v: unknown): v is LibraryShelf => (LIBRARY_SHELVES as readonly unknown[]).includes(v)

export interface LibraryItem {
  id: string
  shelf: LibraryShelf
  name: string
  // A piece: a model document. A hardware item: one hardware type.
  doc: unknown
  thumbnail: string | null
  created_at: string | null
  updated_at: string | null
  // The key of the built-in starter this item is (core's buildStarterPieces and STARTER_HARDWARE give
  // them), or null for anything he saved, and for a starter he has saved over.
  starter_key: string | null
}

// What a shelf listing carries: no piece docs (fetch one with getLibraryItem), but the hardware
// shelf's types, which are tiny and are all the tray needs.
export type LibrarySummary = Omit<LibraryItem, 'doc'> & { hardware_type?: HardwareType }

type Row = {
  id: string
  shelf: string
  name: string
  doc: string
  thumbnail: string | null
  created_at: string | null
  updated_at: string | null
  starter_key: string | null
}

const toItem = (r: Row): LibraryItem => ({
  id: r.id,
  shelf: r.shelf as LibraryShelf,
  name: r.name,
  doc: JSON.parse(r.doc) as unknown,
  thumbnail: r.thumbnail,
  created_at: r.created_at,
  updated_at: r.updated_at,
  starter_key: r.starter_key,
})

function checkShelf(shelf: unknown): LibraryShelf {
  if (!isShelf(shelf)) {
    throw new LibraryError(`shelf must be one of ${SHELF_LIST}${shelf === undefined ? '' : ` (you sent ${JSON.stringify(shelf)})`}.`)
  }
  return shelf
}

function checkName(name: unknown, what = 'name'): string {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new LibraryError(`${what} is required: say what to call this on the shelf.`)
  }
  return name.trim()
}

// ── Reading ──────────────────────────────────────────────────────────────────

// A hardware item's document read as a hardware type: one stored by build 1 has no what, mount or
// key, and the schema fills them in (from its kind), so what the listing and resolveSources read
// is whole. Undefined, and said once in the log, for a document that is not a hardware type.
function hardwareTypeOf(id: string, json: string): HardwareType | undefined {
  try {
    const parsed = HardwareTypeSchema.safeParse(JSON.parse(json))
    if (parsed.success) return parsed.data
    console.error(`library: the hardware item ${id} is not a hardware type (${issuesOf(parsed.error, 'doc')}), so its type is left out of the listing.`)
  } catch {
    console.error(`library: the hardware item ${id} is not valid JSON, so its type is left out of the listing.`)
  }
  return undefined
}

export function listLibrary(shelf?: string): LibrarySummary[] {
  if (shelf !== undefined) checkShelf(shelf)
  const where = shelf === undefined ? '' : ' WHERE shelf = ?'
  const rows = getDb()
    .prepare(
      `SELECT id, shelf, name, thumbnail, created_at, updated_at, starter_key,
              CASE WHEN shelf = 'hardware' THEN doc END AS hardware_doc
       FROM library_items${where} ORDER BY created_at, rowid`,
    )
    .all(...(shelf === undefined ? [] : [shelf])) as Array<Omit<Row, 'doc'> & { hardware_doc: string | null }>
  return rows.map(({ hardware_doc, ...r }) => {
    const type = hardware_doc ? hardwareTypeOf(r.id, hardware_doc) : undefined
    return { ...r, shelf: r.shelf as LibraryShelf, ...(type ? { hardware_type: type } : {}) }
  })
}

export function getLibraryItem(id: string): LibraryItem | null {
  const row = getDb().prepare('SELECT * FROM library_items WHERE id = ?').get(id) as Row | undefined
  return row ? toItem(row) : null
}

export const unknownItemMessage = (id: string): string =>
  `no library item ${id} — list_library (GET /api/library) shows the ids on each shelf.`

// ── Changing ─────────────────────────────────────────────────────────────────

export function deleteLibraryItem(id: string): boolean {
  return getDb().prepare('DELETE FROM library_items WHERE id = ?').run(id).changes > 0
}

export function renameLibraryItem(id: string, name: string): LibraryItem | null {
  const trimmed = checkName(name)
  const info = getDb()
    .prepare('UPDATE library_items SET name = ?, updated_at = ? WHERE id = ?')
    .run(trimmed, new Date().toISOString(), id)
  return info.changes > 0 ? getLibraryItem(id) : null
}

function checkHardwareType(input: unknown): HardwareType {
  const parsed = HardwareTypeSchema.safeParse(input)
  if (!parsed.success) {
    throw new LibraryError(
      `hardware_type is not a hardware type — ${issuesOf(parsed.error, 'hardware_type')}. ` +
        `A hardware type is { name, kind (a lowercase word, the icon: knob, bar_pull, butt_hinge, …), ` +
        `what? (hinge, slide, pull, knob, hanger, …), mount? (face|edge|between), ` +
        `size: [u, v, out] in inches (all above 0), unit_cost?, supplier? }. ` +
        `A kind this app doesn't know needs its what and mount.`,
    )
  }
  return parsed.data
}

// The model's stored doc, read here rather than through modelService (see the file header).
function modelForShelf(modelId: string): Model {
  const row = getDb().prepare('SELECT doc FROM models WHERE id = ?').get(modelId) as { doc: string } | undefined
  if (!row) throw new LibraryError(`no model ${modelId} — list_models shows the ids.`, 404)
  const parsed = ModelSchema.safeParse(JSON.parse(row.doc))
  if (!parsed.success) {
    throw new LibraryError(`model ${modelId} can't be read (${issuesOf(parsed.error, 'doc')}) — it needs doc migration.`, 500)
  }
  return parsed.data
}

export interface SaveToLibraryInput {
  shelf: string
  name: string
  modelId?: string | null // a piece, from a job's model ...
  hardwareType?: unknown // ... or a hardware type: exactly one of the two
  replaceId?: string | null // overwrite this item instead of adding one
  blockId?: string | null // with modelId: save just this door of the piece, as a door on its own
}

const CABINET_ON_DOORS = 'That piece is a cabinet: save it to the Cases shelf, or save one of its doors.'
const NOT_A_CABINET = 'Only a cabinet goes on the Cases shelf.'

// Door `blockId` of `model` as a door on its own (core's extractDoor), named `name`; or the refusal, in shop
// words: the piece has no such door, or a part of it is set against something that isn't the door's.
function doorOut(model: Model, blockId: string, name: string): Model {
  const block = blockById(model, blockId)
  if (!block || !isDoorBlock(block)) throw new LibraryError(`That piece has no door ${blockId}.`)
  try {
    return extractDoor(model, blockId, makeModelId(), name)
  } catch (e) {
    throw new LibraryError((e as Error).message)
  }
}

export function saveToLibrary(input: SaveToLibraryInput): LibraryItem {
  const db = getDb()
  const shelf = checkShelf(input.shelf)
  const name = checkName(input.name)

  const hasModel = input.modelId != null && input.modelId !== ''
  const hasHardware = input.hardwareType != null
  const hasBlock = input.blockId != null && input.blockId !== ''
  if (hasModel === hasHardware) {
    throw new LibraryError(
      `Give exactly one of model_id or hardware_type: model_id saves a piece from a job, hardware_type saves a ` +
        `hardware type. You gave ${hasModel ? 'both' : 'neither'}.`,
    )
  }
  if (hasBlock && !hasModel) throw new LibraryError('block_id names a door of a piece: send model_id with it.')
  if (hasBlock && shelf !== 'doors') throw new LibraryError('A door taken out of a piece goes on the Doors shelf.')
  if (hasModel && shelf === 'hardware') {
    throw new LibraryError(
      'The hardware shelf holds hardware types, not pieces: send hardware_type, or pick the doors, cases, ' +
        'drawers or parts shelf for model_id.',
    )
  }
  if (hasHardware && shelf !== 'hardware') {
    throw new LibraryError(
      `A hardware type goes on the hardware shelf, not "${shelf}": use shelf "hardware" for hardware_type, ` +
        `or send model_id to put a piece on "${shelf}".`,
    )
  }

  const replacing = input.replaceId ? getLibraryItem(input.replaceId) : null
  if (input.replaceId && !replacing) {
    throw new LibraryError(`no library item ${input.replaceId} to replace — list_library shows the ids.`, 404)
  }
  if (replacing && (replacing.shelf === 'hardware') !== hasHardware) {
    throw new LibraryError(
      `${replacing.id} ("${replacing.name}") is ${replacing.shelf === 'hardware' ? 'a hardware type' : 'a piece'}, ` +
        `and ${hasHardware ? 'a hardware type' : 'a piece'} can't replace it: save this as a new item, or ` +
        `replace one of the same kind.`,
    )
  }

  const now = new Date().toISOString()
  let doc: Model | HardwareType
  if (hasHardware) {
    // Whatever he saves is his own: it is no built-in starter, whatever a drawing's copy of one carries.
    doc = { ...checkHardwareType(input.hardwareType), key: null }
  } else {
    const model = modelForShelf(input.modelId as string)
    if (hasBlock) {
      doc = shelvedDoc(doorOut(model, input.blockId as string, name), now)
    } else {
      // A cabinet is not a door, and only a cabinet is a case (a piece with a case block).
      const cabinet = model.blocks.some((b) => b.type === 'case')
      if (shelf === 'doors' && cabinet) throw new LibraryError(CABINET_ON_DOORS)
      if (shelf === 'cases' && !cabinet) throw new LibraryError(NOT_A_CABINET)
      doc = shelvedDoc(model, now)
    }
  }
  const json = JSON.stringify(doc)

  if (replacing) {
    // The item keeps its id and its created_at; a thumbnail of the old doc would mislead. It is no
    // longer the built-in starter it may have been: a model started from it copies what is saved.
    db.prepare('UPDATE library_items SET shelf = ?, name = ?, doc = ?, thumbnail = NULL, starter_key = NULL, updated_at = ? WHERE id = ?')
      .run(shelf, name, json, now, replacing.id)
    return getLibraryItem(replacing.id) as LibraryItem
  }
  const id = makeLibraryId()
  db.prepare('INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .run(id, shelf, name, json, now, now)
  return getLibraryItem(id) as LibraryItem
}

// ── Hardware entries ────────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// The hardware item `id`; null when there is no such item, and a refusal when it is on another shelf.
function hardwareItem(id: string, doing: string): LibraryItem | null {
  const item = getLibraryItem(id)
  if (item && item.shelf !== 'hardware') throw new LibraryError(`Only a hardware entry can be ${doing}.`)
  return item
}

// The fields of hardware entry `id` changed to `patch` (a part of a hardware type), merged one level:
// a field sent replaces the one there, except a slide or a hinge (an object), which is laid over the
// one stored, figure by figure, so { slide: { side_clear: 0.5 } } keeps every other slide figure; a list
// inside it (lengths, overlays, counts) is a figure, replaced whole, and null takes the slide or hinge
// away. The REST route and the connector both edit through here. The result must still be a hardware
// type, in the schema's own words when it isn't, and nothing is written. A patch that names the key is
// refused: the key is the app's, telling a starter from his own, and the entry keeps it. Its name on the
// shelf follows a name the patch gives. Returns the item, or null when there is none. A model keeps
// its own copy of the entry, so no model changes.
export function updateHardwareEntry(id: string, patch: unknown): LibraryItem | null {
  const item = hardwareItem(id, 'changed this way')
  if (!item) return null
  if (!isObject(patch)) {
    throw new LibraryError('hardware_type must be an object: the fields to change, like { "unit_cost": 6 }.')
  }
  if ('key' in patch) {
    throw new LibraryError(
      "An entry's key is the app's own: it tells a starter entry from one of yours, so it isn't yours to set. Leave key out.",
    )
  }
  const stored = item.doc as Record<string, unknown>
  const merged: Record<string, unknown> = { ...stored }
  for (const [field, value] of Object.entries(patch)) {
    const there = stored[field]
    merged[field] = isObject(value) && isObject(there) ? { ...there, ...value } : value
  }
  const type = checkHardwareType({ ...merged, key: item.starter_key })
  const name = 'name' in patch ? checkName(type.name) : item.name
  getDb()
    .prepare('UPDATE library_items SET name = ?, doc = ?, updated_at = ? WHERE id = ?')
    .run(name, JSON.stringify(type), new Date().toISOString(), id)
  return getLibraryItem(id)
}

// A new hardware entry that is a copy of `id`, called `name`, with no key: it is his own, and the
// starter it came from is left as it is. Null when there is no such item.
export function copyHardwareEntry(id: string, name: unknown): LibraryItem | null {
  const item = hardwareItem(id, 'copied')
  if (!item) return null
  const called = checkName(name)
  const type = checkHardwareType({ ...(item.doc as Record<string, unknown>), name: called, key: null })
  const copy = makeLibraryId()
  const now = new Date().toISOString()
  getDb()
    .prepare('INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at, starter_key) VALUES (?, ?, ?, ?, NULL, ?, ?, NULL)')
    .run(copy, 'hardware', called, JSON.stringify(type), now, now)
  return getLibraryItem(copy)
}

// ── Seeding ──────────────────────────────────────────────────────────────────

// The starters this build puts on the shelves: the nine doors and the five cabinets (core's
// buildStarterPieces, from How I build) and the hardware types. The settings row
// `library_starters_version` records that the shelves have had them: 2 is the nine doors (and the first
// six hardware types), 3 adds the five cabinets and four more hardware types. No row, or a lower number,
// means the library is empty or still as the first seeding left it (three doors with no starter_key,
// and the hardware).
const STARTERS_VERSION = 3

// The hardware starters version 2 put on the shelf. He may have deleted any since, and a start from
// version 2 does not bring them back.
const HARDWARE_OF_VERSION_2 = ['pocket_hanger', 'flush_pull', 'edge_pull', 'butt_hinge', 'knob', 'bar_pull']

export type SeedLog = { info(message: string): void }
const consoleLog: SeedLog = { info: (m) => console.log(m) }

// Every key of every object in key order, so two documents with the same content give the same text
// whatever order their properties came in. Arrays keep their order.
const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v !== null && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))
            .map(([k, x]) => [k, sorted(x)]),
        )
      : v

// A door as text to compare with an old starter (R33b): the whole document except what differs from
// one copy of the same door to the next: its meta, rev and id, its blocks (their ids are the
// conversion's own), and the copies the rules make. So a door that differs in a board's wood or
// name or place, a joint, an opening, a bit of hardware, a number or the piece's size is not the
// starter, however alike its sizes.
function fingerprint(model: Model): string {
  const kept: Record<string, unknown> = {
    ...model,
    boards: model.boards.filter((x) => x.generated == null),
    joints: model.joints.filter((x) => x.generated == null),
  }
  for (const key of ['meta', 'rev', 'id', 'blocks']) delete kept[key]
  return JSON.stringify(sorted(kept))
}

// What each of the three starters the first seeding made holds in its stored row now, by name:
// core builds them from the frozen op lists, and upgradeDoc converts them as the start did.
function oldStarterPrints(): Map<string, string> {
  return new Map(oldStarters().map(({ name, doc }) => [name, fingerprint(upgradeDoc(doc).doc)]))
}

// Why an old-named row is not replaced, or null when it is the untouched old starter.
function whyKept(row: { name: string; doc: string; created_at: string | null; updated_at: string | null }, prints: Map<string, string>): string | null {
  if (row.created_at === null || row.created_at !== row.updated_at) return 'its dates show it was changed since it was made'
  let stored: unknown
  try {
    stored = JSON.parse(row.doc)
  } catch {
    return "its document can't be read"
  }
  const parsed = ModelSchema.safeParse(stored)
  if (!parsed.success) return "its document can't be read"
  return fingerprint(parsed.data) === prints.get(row.name) ? null : 'it differs from the old starter (a board, joint, opening, hardware, number or size)'
}

function startersVersion(): number {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'library_starters_version'").get() as { value: string } | undefined
  if (!row) return 0
  try {
    const v: unknown = JSON.parse(row.value)
    return typeof v === 'number' ? v : 0
  } catch {
    return 0
  }
}

// Puts the starters on the shelves (server start, after the documents are converted). Stored the
// way saving stores them. Below version 3 it:
//   1. (below version 2 only) deletes the untouched old starters: Doors items with no starter_key,
//      one of the three old names, created_at = updated_at (the first seeding made them in one
//      moment, and saving over or renaming one moves updated_at), AND the whole document of the old
//      starter of that name (fingerprint above), so a door saved under the same name and changed in
//      any way, or one that can't be read, is never deleted on its name (Task 12, R33 and R33b).
//      What doesn't match stays, with no starter_key. Each one deleted, and each old-named row kept
//      and why, is logged with its id and name once the transaction has committed;
//   1b. (version 2 only) clears the starter_key of a Doors item whose updated_at is not its created_at: build
//      1's save-over kept the key, so one he saved over would be rebuilt from How I build, ignoring his
//      document. It is logged as the others are;
//   2. adds each of the nine doors (below version 2 only) and each of the five cabinets whose key
//      isn't on its shelf yet, with its starter_key. Each is built from his How I build; one his settings
//      refuse is built, for that starter alone, from the defaults (seededDoc), and says so in the log, so
//      seeding never fails on his settings (final review);
//   3. gives each hardware item with the name of a starter and no key that starter's key (in the
//      starter_key column and in its document, which is otherwise left as stored: final review M19),
//      which is how the six of version 2 are told from his own;
//   4. adds each hardware starter whose key isn't on the shelf (from version 2: only the four it
//      didn't have, so one he deleted is not brought back);
//   5. records version 3.
// All in one transaction. At version 3 or above it does nothing, so a starter Brian deleted stays
// deleted. Returns how many items it added.
export function seedStarterLibrary(log: SeedLog = consoleLog): number {
  const db = getDb()
  const from = startersVersion()
  if (from >= STARTERS_VERSION) return 0

  const now = new Date().toISOString()
  const insert = db.prepare(
    'INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at, starter_key) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
  )
  let added = 0
  const said: string[] = []
  db.transaction(() => {
    if (from < 2) {
      const prints = oldStarterPrints()
      const candidates = db
        .prepare(
          `SELECT id, name, doc, created_at, updated_at FROM library_items
             WHERE shelf = 'doors' AND starter_key IS NULL AND name IN (${[...prints.keys()].map(() => '?').join(', ')})
             ORDER BY created_at, rowid`,
        )
        .all(...prints.keys()) as { id: string; name: string; doc: string; created_at: string | null; updated_at: string | null }[]
      for (const c of candidates) {
        const why = whyKept(c, prints)
        if (why === null) {
          db.prepare('DELETE FROM library_items WHERE id = ?').run(c.id)
          said.push(`starter library: replaced the untouched old starter "${c.name}" (${c.id})`)
        } else {
          said.push(`starter library: kept "${c.name}" (${c.id}): ${why}`)
        }
      }
    }

    // A starter door he has saved over in build 1 kept its key (build 1's save-over did not clear it), and
    // would be rebuilt from How I build, ignoring what he saved. Seeding gave every starter one moment for
    // created_at and updated_at, and saving over moves updated_at: so a keyed door whose dates differ is
    // his, and loses the key. (A starter he only renamed loses it too, and is then copied as stored.)
    if (from === 2) {
      const saved = db
        .prepare("SELECT id, name FROM library_items WHERE shelf = 'doors' AND starter_key IS NOT NULL AND updated_at IS NOT created_at ORDER BY created_at, rowid")
        .all() as { id: string; name: string }[]
      for (const { id, name } of saved) {
        db.prepare('UPDATE library_items SET starter_key = NULL WHERE id = ?').run(id)
        said.push(`starter library: "${name}" (${id}) was saved over since it was made, so it is no longer a starter`)
      }
    }

    // The starters on the shelves already, as shelf/key (a key is only unique on its shelf).
    const have = new Set(
      (db.prepare('SELECT shelf, starter_key FROM library_items WHERE starter_key IS NOT NULL').all() as { shelf: string; starter_key: string }[])
        .map((r) => `${r.shelf}/${r.starter_key}`),
    )
    // The doors, below version 2 (a door he deleted since is not brought back), and the cabinets.
    const shop = getHowIBuild()
    const sources = builtInSources(shop)
    for (const starter of buildStarterPieces(SHOP_DEFAULTS, builtInSources(SHOP_DEFAULTS))) {
      const { key, shelf, name } = starter
      if (have.has(`${shelf}/${key}`) || (shelf === 'doors' && from >= 2)) continue
      insert.run(makeLibraryId(), shelf, name, JSON.stringify(seededDoc(starter, shop, sources, now, said)), now, now, key)
      added++
    }

    // The hardware: a stored entry with a starter's name and no key is that starter (the six of version 2,
    // which were stored with none), and gets its key; each starter not on the shelf is then added.
    const unkeyed = db
      .prepare("SELECT id, name, doc FROM library_items WHERE shelf = 'hardware' AND starter_key IS NULL ORDER BY created_at, rowid")
      .all() as { id: string; name: string; doc: string }[]
    for (const row of unkeyed) {
      const starter = STARTER_HARDWARE.find((h) => h.name === row.name && !have.has(`hardware/${h.key}`))
      const type = starter && hardwareTypeOf(row.id, row.doc)
      if (!starter || !type) continue
      // Its document as stored, plus the key: the fields the schema derives from its kind stay derived (no
      // stored document is converted), and `type` is only the check that the row is a hardware type.
      const stored = JSON.parse(row.doc) as Record<string, unknown>
      db.prepare('UPDATE library_items SET doc = ?, starter_key = ? WHERE id = ?').run(JSON.stringify({ ...stored, key: starter.key }), starter.key, row.id)
      have.add(`hardware/${starter.key}`)
    }
    for (const type of STARTER_HARDWARE) {
      if (have.has(`hardware/${type.key}`) || (from >= 2 && HARDWARE_OF_VERSION_2.includes(type.key as string))) continue
      insert.run(makeLibraryId(), 'hardware', type.name, JSON.stringify(checkHardwareType(type)), now, now, type.key)
      added++
    }

    db.prepare("INSERT INTO settings (key, value) VALUES ('library_starters_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify(STARTERS_VERSION))
  })()
  for (const line of said) log.info(line)
  return added
}

// A starter's document for its shelf, built from his How I build (`shop`, and `sources` from it); one his
// settings refuse (the build, StarterRefused, or the shelf, RulesRefuseShelving) is `defaults`, the starter
// as the defaults build it, with a line in `said`. The shelf's document only makes its picture: a model
// started from it is built fresh from his How I build then (freshStarter), and refused in words if it
// still can't be.
function seededDoc(defaults: StarterPiece, shop: ShopDefaults, sources: Sources, now: string, said: string[]): Model {
  try {
    return shelvedDoc(buildStarter(defaults.key, shop, sources).doc, now)
  } catch (e) {
    const reason = e instanceof StarterRefused ? e.reason : e instanceof RulesRefuseShelving ? e.rules.join(' ') : null
    if (reason === null) throw e
    said.push(`starter library: "${defaults.name}" can't be built with How I build as it is (${reason}), so it is seeded from the defaults`)
    return shelvedDoc(defaults.doc, now)
  }
}

// ── Making a model from an item ──────────────────────────────────────────────

// A built-in starter (an item with a starter_key on the Doors or Cases shelf) as it is built now, from How
// I build and the door, hinge and slide it names (resolveSources), in the form a shelf keeps it. Null for
// any other item. A starter that How I build as it is makes impossible to build (a slide none of whose
// lengths fits, a stock too thick for the case), or that the rules refuse once built, is refused with a
// 400 in the engine's own words, so the person is told and no piece is made. Anything else that goes
// wrong is a fault, and is let through.
function freshStarter(item: LibraryItem, now: string): Model | null {
  if (item.starter_key === null || (item.shelf !== 'doors' && item.shelf !== 'cases')) return null
  const shop = getHowIBuild()
  const cannot = (starter: string, reason: string) =>
    new LibraryError(`"${starter}" can't be built with How I build as it is: ${reason}`)
  try {
    return shelvedDoc(buildStarter(item.starter_key, shop, resolveSources(shop)).doc, now)
  } catch (e) {
    if (e instanceof StarterRefused) throw cannot(e.starter, e.reason)
    if (e instanceof RulesRefuseShelving) throw cannot(e.piece, e.rules.join(' '))
    throw e
  }
}

// The document of a new model made from a library item (modelService's createModel stores it):
// a deep copy of the item's doc (a built-in starter: the starter built fresh from How I build) with
// the ids of its boards, joints, openings and hardware kept, a new model id, rev 0, a fresh meta,
// the name asked for and `piece.from` pointing back at the item; then evaluated, so its generated
// copies are there. Nothing in the result is shared with the item. A hardware item is refused: it
// goes on a part, not into a job as a model.
export function pieceFromLibraryItem(item: LibraryItem, name: string, modelId: string, now: string): Model {
  if (item.shelf === 'hardware') {
    throw new LibraryError(
      `"${item.name}" is a hardware type, not a piece; add it to a part with add_hardware. ` +
        `Pick an item from the doors, cases, drawers or parts shelf to start a model.`,
    )
  }
  const parsed = ModelSchema.safeParse(freshStarter(item, now) ?? item.doc) // a fresh copy
  if (!parsed.success) {
    throw new LibraryError(
      `library item ${item.id} ("${item.name}") can't be read as a piece — ${issuesOf(parsed.error, 'doc')}. ` +
        `Save it over from a working model (replace_id ${item.id}), or delete it.`,
      500,
    )
  }
  const doc = parsed.data
  doc.id = modelId
  doc.name = name
  doc.rev = 0
  doc.meta = { notes: '', created_at: now, updated_at: now }
  if (doc.piece) doc.piece.from = { library_id: item.id, name: item.name }

  const { model, errors } = evaluateRules(doc)
  if (errors.length > 0) {
    throw new LibraryError(
      `library item ${item.id} ("${item.name}") doesn't evaluate: ${errors.map((e) => e.msg).join(' ')} ` +
        `Save it over from a working model (replace_id ${item.id}), or delete it.`,
      500,
    )
  }
  return model
}
