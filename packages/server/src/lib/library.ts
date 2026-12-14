// The library (designer part A, Task 11): pieces and hardware types kept on shelves for reuse.
// ONE implementation behind both the REST routes (routes/library.ts) and the MCP tools
// (mcp/server.ts), like modelService.ts is for models.
//
// A piece on a shelf is a model document with the rules' generated copies left out, rev 0 and no
// job; a hardware item is one hardware type. Making a model from an item (modelService's
// createModel, through pieceFromLibraryItem below) COPIES the doc, so a model never reads the
// library again: saving over an item, renaming it or deleting it cannot reach a model made from
// it. The model keeps the item's name in `piece.from`, so "Your copy of ... from the Doors shelf"
// still reads after the item is gone.
//
// This file must not import modelService.ts (which imports it); it reads the models table itself.
import { getDb } from '../db.js'
import {
  ModelSchema, HardwareTypeSchema, evaluateRules, buildStarterPieces, makeLibraryId, STARTER_HARDWARE,
} from '@tenon/core'
import type { Model, HardwareType } from '@tenon/core'

export const LIBRARY_SHELVES = ['doors', 'cases', 'drawers', 'parts', 'hardware'] as const
export type LibraryShelf = (typeof LIBRARY_SHELVES)[number]

const SHELF_LIST = LIBRARY_SHELVES.join(', ')
const isShelf = (v: unknown): v is LibraryShelf => (LIBRARY_SHELVES as readonly unknown[]).includes(v)

// A refusal that teaches. `status` is the HTTP status the REST route answers with: 400 for input
// that can't be used, 404 for an id that isn't there, 500 for a stored doc that can't be read.
export class LibraryError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 500 = 400) {
    super(message)
    this.name = 'LibraryError'
  }
}

export interface LibraryItem {
  id: string
  shelf: LibraryShelf
  name: string
  // A piece: a model document. A hardware item: one hardware type.
  doc: unknown
  thumbnail: string | null
  created_at: string | null
  updated_at: string | null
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
}

const toItem = (r: Row): LibraryItem => ({
  id: r.id,
  shelf: r.shelf as LibraryShelf,
  name: r.name,
  doc: JSON.parse(r.doc) as unknown,
  thumbnail: r.thumbnail,
  created_at: r.created_at,
  updated_at: r.updated_at,
})

const issuesOf = (error: { issues: Array<{ path: Array<string | number>; message: string }> }, root: string): string =>
  error.issues.map((i) => `${[root, ...i.path].join('.')}: ${i.message}`).join('; ')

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

export function listLibrary(shelf?: string): LibrarySummary[] {
  if (shelf !== undefined) checkShelf(shelf)
  const where = shelf === undefined ? '' : ' WHERE shelf = ?'
  const rows = getDb()
    .prepare(
      `SELECT id, shelf, name, thumbnail, created_at, updated_at,
              CASE WHEN shelf = 'hardware' THEN doc END AS hardware_doc
       FROM library_items${where} ORDER BY created_at, rowid`,
    )
    .all(...(shelf === undefined ? [] : [shelf])) as Array<Omit<Row, 'doc'> & { hardware_doc: string | null }>
  return rows.map(({ hardware_doc, ...r }) => ({
    ...r,
    shelf: r.shelf as LibraryShelf,
    ...(hardware_doc ? { hardware_type: JSON.parse(hardware_doc) as HardwareType } : {}),
  }))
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

// A model as it is kept on a shelf: the rules' generated copies left out (evaluation makes them
// again), rev 0, a plain meta, and no origin — the item IS the original, not a copy of one. The
// job is a column of the models table, not part of the doc, so it never comes along. Refused
// when the rules are refusing the piece, because a model could not be made from it.
function shelvedDoc(model: Model, now: string): Model {
  const copy = JSON.parse(JSON.stringify(model)) as Model
  copy.boards = copy.boards.filter((b) => b.generated == null)
  copy.joints = copy.joints.filter((j) => j.generated == null)
  copy.rev = 0
  copy.meta = { notes: '', created_at: now, updated_at: now }
  if (copy.piece) copy.piece.from = null

  const parsed = ModelSchema.safeParse(copy)
  if (!parsed.success) {
    throw new LibraryError(
      `The piece "${model.name}" can't go on the shelf: its document is not valid — ${issuesOf(parsed.error, 'doc')}.`,
      500,
    )
  }
  const { errors } = evaluateRules(parsed.data)
  if (errors.length > 0) {
    throw new LibraryError(
      `The piece "${model.name}" can't go on the shelf while the rules are refusing it: ` +
        `${errors.map((e) => e.msg).join(' ')} Fix that (or undo the change that caused it), then save again.`,
    )
  }
  return parsed.data
}

function checkHardwareType(input: unknown): HardwareType {
  const parsed = HardwareTypeSchema.safeParse(input)
  if (!parsed.success) {
    throw new LibraryError(
      `hardware_type is not a hardware type — ${issuesOf(parsed.error, 'hardware_type')}. ` +
        `A hardware type is { name, kind: ${HardwareTypeSchema.shape.kind.options.join('|')}, ` +
        `size: [u, v, out] in inches (all above 0), unit_cost?, supplier? }.`,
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
}

export function saveToLibrary(input: SaveToLibraryInput): LibraryItem {
  const db = getDb()
  const shelf = checkShelf(input.shelf)
  const name = checkName(input.name)

  const hasModel = input.modelId != null && input.modelId !== ''
  const hasHardware = input.hardwareType != null
  if (hasModel === hasHardware) {
    throw new LibraryError(
      `Give exactly one of model_id or hardware_type: model_id saves a piece from a job, hardware_type saves a ` +
        `hardware type. You gave ${hasModel ? 'both' : 'neither'}.`,
    )
  }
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
  const doc = hasHardware ? checkHardwareType(input.hardwareType) : shelvedDoc(modelForShelf(input.modelId as string), now)
  const json = JSON.stringify(doc)

  if (replacing) {
    // The item keeps its id and its created_at; a thumbnail of the old doc would mislead.
    db.prepare('UPDATE library_items SET shelf = ?, name = ?, doc = ?, thumbnail = NULL, updated_at = ? WHERE id = ?')
      .run(shelf, name, json, now, replacing.id)
    return getLibraryItem(replacing.id) as LibraryItem
  }
  const id = makeLibraryId()
  db.prepare('INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .run(id, shelf, name, json, now, now)
  return getLibraryItem(id) as LibraryItem
}

// ── Seeding ──────────────────────────────────────────────────────────────────

// The starter doors and hardware, put on the shelves when they are empty (server start). Stored
// the way saving stores them. Returns how many items it added: 0 when the library has anything.
export function seedStarterLibrary(): number {
  const db = getDb()
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM library_items').get() as { n: number }
  if (n > 0) return 0

  const now = new Date().toISOString()
  const insert = db.prepare(
    'INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
  )
  let added = 0
  db.transaction(() => {
    for (const { shelf, name, doc } of buildStarterPieces()) {
      insert.run(makeLibraryId(), shelf, name, JSON.stringify(shelvedDoc(doc, now)), now, now)
      added++
    }
    for (const type of STARTER_HARDWARE) {
      insert.run(makeLibraryId(), 'hardware', type.name, JSON.stringify(checkHardwareType(type)), now, now)
      added++
    }
  })()
  return added
}

// ── Making a model from an item ──────────────────────────────────────────────

// The document of a new model made from a library item (modelService's createModel stores it):
// a deep copy of the item's doc with the ids of its boards, joints, openings and hardware kept, a
// new model id, rev 0, a fresh meta, the name asked for and `piece.from` pointing back at the
// item; then evaluated, so its generated copies are there. Nothing in the result is shared with
// the item. A hardware item is refused: it goes on a part, not into a job as a model.
export function pieceFromLibraryItem(item: LibraryItem, name: string, modelId: string, now: string): Model {
  if (item.shelf === 'hardware') {
    throw new LibraryError(
      `"${item.name}" is a hardware type, not a piece; add it to a part with add_hardware. ` +
        `Pick an item from the doors, cases, drawers or parts shelf to start a model.`,
    )
  }
  const parsed = ModelSchema.safeParse(item.doc) // a fresh copy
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
