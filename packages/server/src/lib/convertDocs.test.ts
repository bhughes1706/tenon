import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import Database from 'better-sqlite3'
import {
  ModelSchema, STARTER_HARDWARE, ShopDefaultsSchema, applyOps, buildStarterPieces, evaluateRules, generateCutlist, oldStarters,
  upgradeDoc, validateOps,
} from '@tenon/core'
import type { Model } from '@tenon/core'
import { openDb, getDb, REQUIRED_MIGRATIONS } from '../db.js'
import { convertDocs } from './convertDocs.js'
import { deleteLibraryItem, listLibrary, seedStarterLibrary } from './library.js'
import { createModel, getCutlist, loadCutlistOpts, loadModel } from './modelService.js'
import { shelvedDoc } from './shelvedDoc.js'
import { oldShelvedDoor, oldThreePanelDoor } from './testFixtures/oldThreePanelDoor.js'

// The conversion of stored documents at server start (build 1, Task 12). Brian's real database
// goes through it at deploy, so these tests hold it to three promises: one backup, made before
// anything is written; one transaction; and no row ever lost. They build a database as the server
// left it before this build (migrations 001-006, old docs at version 2) and open it as the server
// does. The starters, which the same start-up seeds, follow at the end.

const SOURCE = path.join(__dirname, '../../migrations')
const T0 = '2026-11-01T10:00:00.000Z'
const T1 = '2026-11-02T09:30:00.000Z'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-convert-'))
const backups = (data: string) => fs.readdirSync(data).filter((f) => /^pre-convert-.*\.db$/.test(f))

// A database as the server left it before this build: migrations 001-006 run, then `fill`.
function databaseAtSix(fill: (db: Database.Database) => void): string {
  const data = tmp()
  const db = new Database(path.join(data, 'tenon.db'))
  for (const f of REQUIRED_MIGRATIONS.slice(0, 6)) db.exec(fs.readFileSync(path.join(SOURCE, f), 'utf8'))
  db.pragma('user_version = 6')
  fill(db)
  db.close()
  return data
}

// A database as the server left it with build 1 (migrations 001-007 run, starters at version 2), then `fill`.
function databaseAtSeven(fill: (db: Database.Database) => void): string {
  const data = tmp()
  const db = new Database(path.join(data, 'tenon.db'))
  for (const f of REQUIRED_MIGRATIONS.slice(0, 7)) db.exec(fs.readFileSync(path.join(SOURCE, f), 'utf8'))
  db.pragma('user_version = 7')
  fill(db)
  db.close()
  return data
}

// A model as build 1 stored it (doc_version 3): without the fields build 2a added with a parse-time default (the same
// as core's tests make them: a block's use, parent and shares, a mirror's about, a placement's placed_by, a hardware
// type's what, mount, slide, hinge, holes and key).
function storedByBuild1(m: Model): Model {
  const raw = JSON.parse(JSON.stringify(m)) as Record<string, any>
  for (const b of raw.blocks ?? []) for (const k of ['use', 'parent', 'shares']) delete b[k]
  for (const b of raw.boards) if (b.place?.kind === 'mirror') delete b.place.about
  for (const h of raw.hardware ?? []) {
    delete h.placed_by
    for (const k of ['what', 'mount', 'slide', 'hinge', 'holes', 'key']) delete h.type[k]
  }
  return raw as Model
}

const text = (doc: unknown): string => (typeof doc === 'string' ? doc : JSON.stringify(doc))

const putModel = (db: Database.Database, id: string, rev: number, doc: unknown) =>
  db.prepare('INSERT INTO models (id, job_id, name, rev, doc, thumbnail, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, NULL, ?, ?)')
    .run(id, 'A model', rev, text(doc), T0, T0)

const putSnapshot = (db: Database.Database, modelId: string, rev: number, doc: unknown) =>
  db.prepare('INSERT INTO model_snapshots (model_id, rev, doc, created_at) VALUES (?, ?, ?, ?)').run(modelId, rev, text(doc), T0)

const putItem = (db: Database.Database, id: string, shelf: string, name: string, doc: unknown, created: string, updated: string) =>
  db.prepare('INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .run(id, shelf, name, text(doc), created, updated)

type AnyRow = Record<string, unknown>
const row = (db: Database.Database, sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as AnyRow
const docOf = (r: AnyRow): Model => JSON.parse(r.doc as string) as Model
// Every row of the three tables, as stored: two starts must leave exactly this.
const everything = (db: Database.Database) => ({
  models: db.prepare('SELECT * FROM models ORDER BY id').all() as AnyRow[],
  snapshots: db.prepare('SELECT * FROM model_snapshots ORDER BY model_id, rev').all() as AnyRow[],
  library: db.prepare('SELECT * FROM library_items ORDER BY id').all() as AnyRow[],
})

// What the real start-up says is not what these tests are about.
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('a server start over a database with old documents', () => {
  it('a database with old docs is converted once, with one backup', () => {
    const old = oldThreePanelDoor('mdl_OLDONE0001', 7)
    const data = databaseAtSix((db) => {
      putModel(db, 'mdl_OLDONE0001', 7, old)
      putSnapshot(db, 'mdl_OLDONE0001', 5, oldThreePanelDoor('mdl_OLDONE0001', 5))
      putItem(db, 'lib_OLDONE0001', 'doors', 'My pocket door', oldShelvedDoor('mdl_SHELF00001'), T0, T1)
    })
    expect(old.boards.some((b) => b.generated)).toBe(true) // the old doc holds the rules' copies

    const first = openDb(data)
    const afterFirst = everything(first)

    // The model: converted, its revision up by exactly one (in the column and in the doc, which the
    // edit pipeline reads), kept under its own id, every board id of the old door still there.
    const m = row(first, "SELECT * FROM models WHERE id = 'mdl_OLDONE0001'")
    expect(m.rev).toBe(8)
    expect(m.updated_at).not.toBe(T0)
    expect(m.created_at).toBe(T0)
    const model = docOf(m)
    expect(model).toMatchObject({ doc_version: 3, rev: 8, id: 'mdl_OLDONE0001' })
    expect(ModelSchema.safeParse(model).success).toBe(true)
    expect(model.blocks).toHaveLength(1)
    expect(model.boards.map((b) => b.id).sort()).toEqual(old.boards.map((b) => b.id).sort())
    expect(model.boards.some((b) => b.generated)).toBe(false) // the former copies are ordinary boards now
    expect(model.boards.map((b) => b.id)).toContain('brd_rail_mid__1')

    // The snapshot: only its doc. Its revision is the one it was taken at.
    const s = row(first, "SELECT * FROM model_snapshots WHERE model_id = 'mdl_OLDONE0001'")
    expect(s.rev).toBe(5)
    expect(s.created_at).toBe(T0)
    expect(docOf(s)).toMatchObject({ doc_version: 3, rev: 5 })
    expect(docOf(s).blocks).toHaveLength(1)

    // The library item: its doc converted, stored as the library keeps them (no copies, rev 0),
    // its row's own dates left alone, so the shelf still knows an untouched item from a saved one.
    const l = row(first, "SELECT * FROM library_items WHERE id = 'lib_OLDONE0001'")
    expect(l).toMatchObject({ name: 'My pocket door', shelf: 'doors', created_at: T0, updated_at: T1 })
    expect(docOf(l)).toMatchObject({ doc_version: 3, rev: 0 })
    expect(docOf(l).blocks).toHaveLength(1)
    expect(docOf(l).boards.some((b) => b.generated)).toBe(false)
    first.close()

    // The second start finds nothing to do: not one byte changes, and no second backup is made.
    const second = openDb(data)
    expect(everything(second)).toEqual(afterFirst)
    second.close()
    expect(backups(data)).toHaveLength(1)

    // The backup is the database as it was, before anything was written to it.
    const backup = new Database(path.join(data, backups(data)[0]), { readonly: true })
    expect(docOf(row(backup, "SELECT doc FROM models WHERE id = 'mdl_OLDONE0001'"))).toMatchObject({ doc_version: 2, rev: 7 })
    expect(row(backup, "SELECT rev FROM models WHERE id = 'mdl_OLDONE0001'").rev).toBe(7)
    expect(docOf(row(backup, "SELECT doc FROM model_snapshots WHERE rev = 5"))).toMatchObject({ doc_version: 2 })
    expect(docOf(row(backup, "SELECT doc FROM library_items WHERE id = 'lib_OLDONE0001'"))).toMatchObject({ doc_version: 2 })
    backup.close()
  })

  it('a fresh database makes no backup', () => {
    const data = tmp()
    openDb(data).close()
    expect(backups(data)).toEqual([])

    // Nor does one that holds only documents of the current version.
    const db = openDb(data)
    putModel(db, 'mdl_CURRENT001', 3, { ...buildStarterPieces()[0].doc, id: 'mdl_CURRENT001', rev: 3 })
    db.close()
    const again = openDb(data)
    expect(docOf(row(again, "SELECT doc FROM models WHERE id = 'mdl_CURRENT001'"))).toMatchObject({ doc_version: 3 })
    expect(row(again, "SELECT rev FROM models WHERE id = 'mdl_CURRENT001'").rev).toBe(3)
    again.close()
    expect(backups(data)).toEqual([])
  })
})

// convertDocs run directly, over a database opened (and migrated) as the server opens it.
describe('convertDocs', () => {
  const open = () => {
    const data = tmp()
    return { data, db: openDb(data) }
  }
  const logOf = () => {
    const lines = { info: [] as string[], error: [] as string[] }
    return { lines, log: { info: (m: string) => lines.info.push(m), error: (m: string) => lines.error.push(m) } }
  }

  it('one bad row never stops the rest: it is left as it is, logged by table and id, and counted apart', () => {
    const { data, db } = open()
    const garbage = '{"id": "mdl_BROKEN0001", "boards": ['
    const notAModel = JSON.stringify({ hello: 'world' })
    putModel(db, 'mdl_GOOD000001', 2, oldThreePanelDoor('mdl_GOOD000001', 2))
    putModel(db, 'mdl_BROKEN0001', 4, garbage)
    putModel(db, 'mdl_GOOD000002', 9, oldThreePanelDoor('mdl_GOOD000002', 9))
    putModel(db, 'mdl_NOTAMODEL01', 1, notAModel)
    putModel(db, 'mdl_NULLDOC0001', 1, 'null')
    putSnapshot(db, 'mdl_GOOD000001', 1, oldThreePanelDoor('mdl_GOOD000001', 1))
    putSnapshot(db, 'mdl_BROKEN0001', 3, garbage)
    putItem(db, 'lib_GOOD000001', 'doors', 'Good door', oldShelvedDoor('mdl_SHELF00001'), T0, T0)
    putItem(db, 'lib_BROKEN0001', 'doors', 'Broken door', garbage, T0, T0)
    // The hardware shelf holds hardware types, not documents: it is not looked at.
    const knob = JSON.stringify({ name: 'Knob', kind: 'knob', size: [1, 1, 1], unit_cost: null, supplier: null })
    putItem(db, 'lib_KNOB0000001', 'hardware', 'Knob', knob, T0, T0)
    const before = everything(db)

    const { lines, log } = logOf()
    const counts = convertDocs(db, data, log)

    expect(counts).toEqual({ models: 2, snapshots: 1, library: 1, failed: 5 })
    // The good ones, all in the same run.
    for (const id of ['mdl_GOOD000001', 'mdl_GOOD000002']) {
      expect(docOf(row(db, 'SELECT doc FROM models WHERE id = ?', id))).toMatchObject({ doc_version: 3 })
    }
    expect(row(db, "SELECT rev FROM models WHERE id = 'mdl_GOOD000002'").rev).toBe(10)
    expect(docOf(row(db, "SELECT doc FROM model_snapshots WHERE model_id = 'mdl_GOOD000001'"))).toMatchObject({ doc_version: 3 })
    expect(docOf(row(db, "SELECT doc FROM library_items WHERE id = 'lib_GOOD000001'"))).toMatchObject({ doc_version: 3 })
    // The bad ones, byte for byte as they were, revision and all.
    const after = everything(db)
    const keep = (rows: AnyRow[], key: string, ids: string[]) => rows.filter((r) => ids.includes(r[key] as string))
    expect(keep(after.models, 'id', ['mdl_BROKEN0001', 'mdl_NOTAMODEL01', 'mdl_NULLDOC0001']))
      .toEqual(keep(before.models, 'id', ['mdl_BROKEN0001', 'mdl_NOTAMODEL01', 'mdl_NULLDOC0001']))
    expect(keep(after.snapshots, 'model_id', ['mdl_BROKEN0001'])).toEqual(keep(before.snapshots, 'model_id', ['mdl_BROKEN0001']))
    expect(keep(after.library, 'id', ['lib_BROKEN0001', 'lib_KNOB0000001']))
      .toEqual(keep(before.library, 'id', ['lib_BROKEN0001', 'lib_KNOB0000001']))
    // No row lost, none added.
    expect(after.models).toHaveLength(5)
    expect(after.snapshots).toHaveLength(2)
    expect(after.library).toHaveLength(3)

    // Each bad row is named by its table and id.
    const said = lines.error.join('\n')
    expect(lines.error).toHaveLength(5)
    expect(said).toContain('models mdl_BROKEN0001')
    expect(said).toContain('models mdl_NOTAMODEL01')
    expect(said).toContain('models mdl_NULLDOC0001')
    expect(said).toContain('model_snapshots mdl_BROKEN0001 rev 3')
    expect(said).toContain('library_items lib_BROKEN0001')
    expect(said).not.toContain('lib_KNOB0000001')
    expect(lines.info.join('\n')).toMatch(/2 models, 1 snapshot, 1 library item/)
    expect(backups(data)).toHaveLength(1)
  })

  it('rows that are not doors are converted too, so they are not tried at every start', () => {
    const { data, db } = open()
    const bench = ModelSchema.parse({
      id: 'mdl_BENCH000001',
      rev: 4,
      name: 'Bench',
      units: 'in',
      boards: [{ id: 'brd_top', name: 'Top', species: 'spc_white_oak', dims: { l: 30, w: 12, t: 0.75 }, transform: { pos: [0, 0, 0], rot: [0, 0, 0] } }],
      joints: [],
      groups: [],
      meta: { notes: 'from 2025', created_at: T0, updated_at: T0 },
    })
    putModel(db, 'mdl_BENCH000001', 4, { ...bench, doc_version: 1 })
    putItem(db, 'lib_BENCH000001', 'parts', 'Bench top', { ...bench, doc_version: 1 }, T0, T1)

    const first = convertDocs(db, data, logOf().log)
    expect(first).toEqual({ models: 1, snapshots: 0, library: 1, failed: 0 })
    expect(docOf(row(db, "SELECT doc FROM models WHERE id = 'mdl_BENCH000001'"))).toMatchObject({
      doc_version: 3, rev: 5, blocks: [], boards: [{ id: 'brd_top' }],
    })
    expect(row(db, "SELECT rev FROM models WHERE id = 'mdl_BENCH000001'").rev).toBe(5)
    expect(row(db, "SELECT updated_at FROM library_items WHERE id = 'lib_BENCH000001'").updated_at).toBe(T1)

    // Nothing is left to do: no counts, and no second backup.
    expect(convertDocs(db, data, logOf().log)).toEqual({ models: 0, snapshots: 0, library: 0, failed: 0 })
    expect(backups(data)).toHaveLength(1)
  })

  it('a library table with the ordinary leg corner converts: two aprons into one leg at right angles are not refused (R63)', () => {
    const { data, db } = open()
    const part = (id: string, name: string, l: number, w: number, t: number, pos: number[], rot: number[]) =>
      ({ id, name, species: 'spc_white_oak', dims: { l, w, t }, transform: { pos, rot } })
    const table = ModelSchema.parse({
      id: 'mdl_TABLE000001',
      rev: 3,
      name: 'Side table',
      units: 'in',
      boards: [
        part('brd_leg', 'Leg', 28, 1.75, 1.75, [0.875, 0.875, 14], [0, 90, 0]),
        part('brd_front', 'Front apron', 20, 4, 0.75, [10.75, 0.875, 24], [90, 0, 0]),
        part('brd_side', 'Side apron', 20, 4, 0.75, [0.875, 10.75, 24], [0, 90, 90]),
      ],
      joints: [
        { id: 'jnt_front', type: 'mortise_tenon', a: 'brd_leg', b: 'brd_front', params: { depth: 1 } },
        { id: 'jnt_side', type: 'mortise_tenon', a: 'brd_leg', b: 'brd_side', params: { depth: 1 } },
      ],
      groups: [],
      meta: { notes: '', created_at: T0, updated_at: T0 },
    })
    putItem(db, 'lib_TABLE000001', 'parts', 'Side table', { ...table, doc_version: 2 }, T0, T1)

    const { lines, log } = logOf()
    expect(convertDocs(db, data, log)).toEqual({ models: 0, snapshots: 0, library: 1, failed: 0 })
    expect(lines.error).toEqual([])
    const stored = docOf(row(db, "SELECT doc FROM library_items WHERE id = 'lib_TABLE000001'"))
    expect(stored).toMatchObject({ doc_version: 3, joints: [{ id: 'jnt_front' }, { id: 'jnt_side' }] })
    expect(convertDocs(db, data, logOf().log)).toEqual({ models: 0, snapshots: 0, library: 0, failed: 0 })
  })

  it('a library doc comes back as saving would store it: no generated copies', () => {
    const { data, db } = open()
    // A door with a peg repeated up it is not one the block form holds, so it comes back as it was.
    // A shelf never holds the rules' copies, but this one does; the write must leave them out.
    const piece = (at: 'min' | 'max') => ({ of: 'piece', at })
    const door = oldThreePanelDoor('mdl_PEGDOOR0001')
    const addPeg = [{
      op: 'add_board',
      board: {
        id: 'brd_peg', name: 'Peg', species: 'spc_white_oak', dims: { l: 2, w: 1, t: 1 }, transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        place: {
          kind: 'axes',
          x: { rule: 'span', from: { of: 'brd_stile_l', at: 'max' }, to: { of: 'brd_stile_r', at: 'min' } },
          y: { rule: 'repeat', count: 3, from: piece('min'), to: piece('max') },
          z: { rule: 'at', mine: 'min', to: piece('min') },
        },
      },
    }]
    const checked = validateOps(addPeg, door)
    if (!checked.ok) throw new Error(checked.errors.join(' | '))
    const withPegs: Model = { ...applyOps(door, checked.ops).model, doc_version: 2, rev: 0 }
    expect(withPegs.boards.filter((b) => b.generated?.from === 'brd_peg')).toHaveLength(2)
    putItem(db, 'lib_PEGDOOR0001', 'doors', 'Door with pegs', withPegs, T0, T1)

    expect(convertDocs(db, data, logOf().log)).toEqual({ models: 0, snapshots: 0, library: 1, failed: 0 })
    const stored = docOf(row(db, "SELECT doc FROM library_items WHERE id = 'lib_PEGDOOR0001'"))
    expect(stored).toMatchObject({ doc_version: 3, rev: 0 })
    expect(stored.boards.some((b) => b.generated)).toBe(false)
    expect(stored.joints.some((j) => j.generated)).toBe(false)
    expect(stored.boards.map((b) => b.id)).toContain('brd_peg')
    expect(stored.boards.map((b) => b.id)).not.toContain('brd_peg__1')
  })

  it('writes everything in one transaction: a write that fails leaves every row as it was', () => {
    const { data, db } = open()
    putModel(db, 'mdl_GOOD000001', 2, oldThreePanelDoor('mdl_GOOD000001', 2))
    putSnapshot(db, 'mdl_GOOD000001', 1, oldThreePanelDoor('mdl_GOOD000001', 1))
    putItem(db, 'lib_GOOD000001', 'doors', 'Good door', oldShelvedDoor('mdl_SHELF00001'), T0, T0)
    const before = everything(db)
    // The library item is written last; this makes its write fail after the model's has been made.
    db.exec("CREATE TRIGGER no_library_writes BEFORE UPDATE ON library_items BEGIN SELECT RAISE(ABORT, 'disk said no'); END")

    expect(() => convertDocs(db, data, logOf().log)).toThrowError(/disk said no/)
    expect(everything(db)).toEqual(before) // the model and the snapshot were rolled back too
    expect(backups(data)).toHaveLength(1) // and the backup was made before any of it

    // The next start, with the fault gone, converts all of it.
    db.exec('DROP TRIGGER no_library_writes')
    expect(convertDocs(db, data, logOf().log)).toEqual({ models: 1, snapshots: 1, library: 1, failed: 0 })
    expect(docOf(row(db, "SELECT doc FROM models WHERE id = 'mdl_GOOD000001'"))).toMatchObject({ doc_version: 3, rev: 3 })
  })

  it('does not convert when the backup fails: it throws, and nothing is written', () => {
    const { data, db } = open()
    putModel(db, 'mdl_GOOD000001', 2, oldThreePanelDoor('mdl_GOOD000001', 2))
    const before = everything(db)

    const nowhere = path.join(data, 'no', 'such', 'folder')
    expect(() => convertDocs(db, nowhere, logOf().log)).toThrowError(/back up.*nothing was converted/s)
    expect(everything(db)).toEqual(before)
    expect(fs.existsSync(nowhere)).toBe(false)
  })

  it('library items the rules refuse once converted are said in one line, not one each (R66 minor 7)', () => {
    // A shelved piece the rules refuse once converted can't be stored in the new form (shelvedDoc),
    // so it stays as it was and is tried again at every start: one line says them all.
    const { data, db } = open()
    const refused = (id: string, name: string) => ModelSchema.parse({
      id,
      rev: 0,
      name,
      units: 'in',
      boards: [{
        id: 'brd_top', name: 'Top', species: 'spc_white_oak', dims: { l: 30, w: 12, t: 0.75 },
        transform: { pos: [0, 0, 0], rot: [0, 0, 0] }, links: { 'dims.l': 'top_len' },
      }],
      joints: [],
      groups: [],
      meta: { notes: '', created_at: T0, updated_at: T0 },
    })
    putItem(db, 'lib_REFUSED0001', 'parts', 'Bench top', { ...refused('mdl_R1', 'Bench top'), doc_version: 2 }, T0, T0)
    putItem(db, 'lib_REFUSED0002', 'parts', 'Shelf', { ...refused('mdl_R2', 'Shelf'), doc_version: 2 }, T0, T0)
    putItem(db, 'lib_BROKEN0001', 'doors', 'Broken door', '{"id": ', T0, T0)
    putItem(db, 'lib_GOOD000001', 'doors', 'Good door', oldShelvedDoor('mdl_SHELF00001'), T0, T0)
    const before = everything(db).library.filter((r) => r.id !== 'lib_GOOD000001')

    const { lines, log } = logOf()
    expect(convertDocs(db, data, log)).toEqual({ models: 0, snapshots: 0, library: 1, failed: 3 })
    expect(everything(db).library.filter((r) => r.id !== 'lib_GOOD000001')).toEqual(before)
    // The broken row is a fault of its own, said by itself; the two the rules refuse share one line.
    expect(lines.error).toHaveLength(2)
    expect(lines.error[0]).toContain('library_items lib_BROKEN0001')
    const said = lines.error[1]
    expect(said).toMatch(/^convertDocs: left 2 library items as they were, because the rules refuse them once converted/)
    expect(said).toContain('lib_REFUSED0001 "Bench top"')
    expect(said).toContain('lib_REFUSED0002 "Shelf"')
    expect(said).toContain('top_len')
    expect(lines.info.join('\n')).toContain('3 rows left as they were')

    // The next start says it again, in the same one line.
    const again = logOf()
    expect(convertDocs(db, data, again.log)).toEqual({ models: 0, snapshots: 0, library: 0, failed: 3 })
    expect(again.lines.error).toHaveLength(2)
  })

  it('rows it cannot convert make no backup and no change', () => {
    const { data, db } = open()
    putModel(db, 'mdl_BROKEN0001', 4, '{"id": ')
    const before = everything(db)
    const { lines, log } = logOf()
    expect(convertDocs(db, data, log)).toEqual({ models: 0, snapshots: 0, library: 0, failed: 1 })
    expect(everything(db)).toEqual(before)
    expect(backups(data)).toEqual([])
    expect(lines.error).toHaveLength(1)
  })

  it('makes the backup in a folder with a quote in its name', () => {
    const { db } = open()
    const there = path.join(tmp(), "Brian's backups")
    fs.mkdirSync(there)
    putModel(db, 'mdl_GOOD000001', 2, oldThreePanelDoor('mdl_GOOD000001', 2))
    expect(convertDocs(db, there, logOf().log).models).toBe(1)
    expect(backups(there)).toHaveLength(1)
  })
})

// The starters, which the same start-up seeds once conversion is done (seedStarterLibrary).
describe('the starter library across a start', () => {
  // The old Three-panel door starter with `ops` applied, as a library item kept it at version 2: no
  // copies, rev 0, and the starter's own model name unless `name` says otherwise. With no ops it is the
  // starter itself (in its id, rev and dates only), so what `ops` change is the only difference.
  const savedWith = (id: string, ops: unknown[], name = 'Three-panel door'): Model => {
    const door = { ...oldThreePanelDoor(id), name }
    const checked = validateOps(ops, door)
    if (!checked.ok) throw new Error(checked.errors.join(' | '))
    const m = applyOps(door, checked.ops).model
    return { ...m, rev: 0, doc_version: 2, boards: m.boards.filter((b) => !b.generated), joints: m.joints.filter((j) => !j.generated) }
  }
  // A door saved under the pocket door's name with one size changed: the old starter's stiles, 4″ not 5″.
  const resizedPocketDoor = (): Model => savedWith('mdl_RESIZED0001', [{ op: 'set_number', name: 'stile_w', value: 4 }])
  const backwards = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(backwards)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, backwards(x)]))
        : v
  // What seeding says: the lines it logs.
  const sayings = () => {
    const lines: string[] = []
    return { lines, log: { info: (m: string) => lines.push(m) } }
  }
  const KEYS = ['three_panel', 'shaker', 'two_side', 'four_panel', 'five_panel', 'six_panel', 'two_over_one', 'glass_over_panel', 'slab']
  const CASE_KEYS = ['base_drawer_door', 'base_drawers_pair', 'drawer_bank', 'sink_base', 'wall_pair']
  const doors = () =>
    getDb().prepare("SELECT id, name, starter_key FROM library_items WHERE shelf = 'doors' ORDER BY created_at, rowid").all() as
      { id: string; name: string; starter_key: string | null }[]
  const version = () => {
    const r = getDb().prepare("SELECT value FROM settings WHERE key = 'library_starters_version'").get() as { value: string } | undefined
    return r ? (JSON.parse(r.value) as number) : undefined
  }

  it("old untouched starters are replaced by the nine; a user's saved door is converted, kept", () => {
    const data = databaseAtSix((db) => {
      // The three starters as the first seeding left them: one moment for all, no key. The second
      // is written with every object's keys the other way round: property order is not content.
      for (const [i, { name, doc }] of oldStarters().entries()) putItem(db, `lib_OLDSTART00${i}`, 'doors', name, i === 1 ? backwards(doc) : doc, T0, T0)
      putItem(db, 'lib_OLDHARDWARE', 'hardware', 'Old knob', { name: 'Old knob', kind: 'knob', size: [1, 1, 1], unit_cost: null, supplier: null }, T0, T0)
      // Brian's own. A door saved under a starter's name and changed (one size), whose dates match
      // the starters' (it was saved and never touched again): it is not a starter, so it stays (R33).
      putItem(db, 'lib_RESIZED0001', 'doors', 'Three-panel door', resizedPocketDoor(), T0, T0)
      // One that can't be read at all, under a starter's name, is not deleted either.
      putItem(db, 'lib_UNREADABLE1', 'doors', 'Slab door', 'not json at all', T0, T0)
      // Saved from a model (so its dates are its own), and a starter he saved over.
      putItem(db, 'lib_MYPOCKET001', 'doors', 'My pocket door', oldShelvedDoor('mdl_MYPOCKET001'), T0, T1)
      putItem(db, 'lib_MYSLAB00001', 'doors', 'Slab door', oldShelvedDoor('mdl_MYSLAB00001'), T0, T1)
    })
    const db = openDb(data)

    // Seeding adds the nine doors, the five cabinets and the ten hardware entries (his own old knob is not
    // one of them, so it stays beside them). Of the old starters it replaces only the three that are
    // still exactly what the first seeding made.
    const { lines, log } = sayings()
    expect(seedStarterLibrary(log)).toBe(24)
    // It says what it removed and which old-named rows it kept, by id and name, for the journal.
    expect(lines.filter((l) => l.includes('replaced'))).toEqual([
      'starter library: replaced the untouched old starter "Three-panel door" (lib_OLDSTART000)',
      'starter library: replaced the untouched old starter "Shaker cabinet door" (lib_OLDSTART001)',
      'starter library: replaced the untouched old starter "Slab door" (lib_OLDSTART002)',
    ])
    expect(lines.filter((l) => l.includes('kept'))).toHaveLength(3)
    expect(lines.join('\n')).toMatch(/kept "Three-panel door" \(lib_RESIZED0001\): .*differs/)
    expect(lines.join('\n')).toMatch(/kept "Slab door" \(lib_UNREADABLE1\): .*can't be read/)
    expect(lines.join('\n')).toMatch(/kept "Slab door" \(lib_MYSLAB00001\): .*changed since/)
    expect(lines.join('\n')).not.toContain('lib_MYPOCKET001') // not an old name: not mentioned
    const shelf = doors()
    const ids = shelf.map((i) => i.id)
    for (let i = 0; i < 3; i++) expect(ids).not.toContain(`lib_OLDSTART00${i}`) // the old starters are gone
    expect(shelf.filter((i) => i.starter_key === null).map((i) => i.id)).toEqual([
      'lib_RESIZED0001', 'lib_UNREADABLE1', 'lib_MYPOCKET001', 'lib_MYSLAB00001',
    ])
    expect(shelf.filter((i) => i.starter_key !== null).map((i) => i.starter_key)).toEqual(KEYS)
    expect(shelf.filter((i) => i.starter_key !== null).map((i) => i.name)).toEqual(
      buildStarterPieces().filter((p) => p.shelf === 'doors').map((p) => p.name),
    )
    expect(listLibrary('hardware').map((i) => i.id)[0]).toBe('lib_OLDHARDWARE')
    expect(listLibrary('hardware').map((i) => i.starter_key)).toEqual([null, ...STARTER_HARDWARE.map((h) => h.key)])
    expect(version()).toBe(3)

    // His doors are converted, with their ids and their dates.
    for (const id of ['lib_MYPOCKET001', 'lib_MYSLAB00001']) {
      const r = row(db, 'SELECT * FROM library_items WHERE id = ?', id)
      expect(r).toMatchObject({ created_at: T0, updated_at: T1 })
      expect(docOf(r)).toMatchObject({ doc_version: 3, rev: 0 })
      expect(docOf(r).blocks).toHaveLength(1)
    }
    // The resized one kept its size; the unreadable one is as it was.
    const resized = row(db, "SELECT * FROM library_items WHERE id = 'lib_RESIZED0001'")
    expect(resized).toMatchObject({ name: 'Three-panel door', created_at: T0, updated_at: T0 })
    expect(docOf(resized).boards.find((b) => b.id === 'brd_stile_l')?.dims.w).toBe(4)
    expect(docOf(resized).blocks).toHaveLength(1)
    expect(row(db, "SELECT doc FROM library_items WHERE id = 'lib_UNREADABLE1'").doc).toBe('not json at all')
    // The starter doors are stored as saving stores them.
    for (const r of db.prepare("SELECT doc FROM library_items WHERE shelf = 'doors' AND starter_key IS NOT NULL").all() as AnyRow[]) {
      const d = docOf(r)
      expect(d).toMatchObject({ doc_version: 3, rev: 0 })
      expect(d.blocks).toHaveLength(1)
      expect(d.boards.some((b) => b.generated)).toBe(false)
      expect(d.piece?.from).toBeNull()
    }
    db.close()
  })

  it('a door that differs from an old starter in only one thing is kept, whatever that thing is', () => {
    // Saved as new items under the starter's own name (so their dates match too), each changed in
    // exactly one way the sizes don't show: the wood, a bit of hardware, a part's name, the model's
    // own name (R33b). Everything else about each is the old starter's, which the control proves: the
    // same door with no change at all is the starter, and is replaced.
    const variants: { id: string; ops: unknown[]; name?: string }[] = [
      { id: 'lib_SPECIES0001', ops: [{ op: 'update_board', id: 'brd_stile_l', patch: { species: 'spc_black_cherry' } }] },
      {
        id: 'lib_HARDWARE001',
        ops: [{
          op: 'add_hardware',
          placement: {
            id: 'hwp_knob_one', type: { name: 'Knob', kind: 'knob', size: [1, 1, 1] }, on: 'brd_stile_r',
            face: 'front', u: { from: 'min', dist: 2 }, v: { from: 'min', dist: 40 },
          },
        }],
      },
      { id: 'lib_PARTNAME001', ops: [{ op: 'update_board', id: 'brd_rail_top', patch: { name: 'Crown rail' } }] },
      { id: 'lib_MODELNAME01', ops: [], name: 'Pocket door' },
    ]
    const data = databaseAtSix((db) => {
      for (const [i, { name, doc }] of oldStarters().entries()) putItem(db, `lib_OLDSTART00${i}`, 'doors', name, doc, T0, T0)
      putItem(db, 'lib_CONTROL00001', 'doors', 'Three-panel door', savedWith('mdl_CONTROL00001', []), T0, T0)
      for (const { id, ops, name } of variants) putItem(db, id, 'doors', 'Three-panel door', savedWith(`mdl_${id.slice(4)}`, ops, name), T0, T0)
    })
    const db = openDb(data)

    const { lines, log } = sayings()
    expect(seedStarterLibrary(log)).toBe(24) // the nine doors, the five cabinets, and the hardware shelf was empty
    const shelf = doors()
    expect(shelf.filter((i) => i.starter_key === null).map((i) => i.id)).toEqual(variants.map((v) => v.id))
    for (let i = 0; i < 3; i++) expect(shelf.map((s) => s.id)).not.toContain(`lib_OLDSTART00${i}`) // the real ones are replaced
    expect(shelf.map((s) => s.id)).not.toContain('lib_CONTROL00001') // and so is a copy that changes nothing
    expect(lines.filter((l) => l.includes('replaced'))).toHaveLength(4)
    expect(lines.join('\n')).toContain('(lib_CONTROL00001)')
    for (const { id } of variants) expect(lines.join('\n')).toMatch(new RegExp(`kept "Three-panel door" \\(${id}\\)`))

    // Each is still its own door, converted, with the change it had.
    const doc = (id: string) => docOf(row(db, 'SELECT doc FROM library_items WHERE id = ?', id))
    expect(doc('lib_SPECIES0001').boards.find((b) => b.id === 'brd_stile_l')?.species).toBe('spc_black_cherry')
    expect(doc('lib_HARDWARE001').hardware.map((h) => h.id)).toEqual(['hwp_knob_one'])
    expect(doc('lib_PARTNAME001').boards.find((b) => b.id === 'brd_rail_top')?.name).toBe('Crown rail')
    expect(doc('lib_MODELNAME01').name).toBe('Pocket door')
    db.close()
  })

  it('a fresh database gets the nine doors, the five cases and the ten hardware types', () => {
    const db = openDb(tmp())
    expect(seedStarterLibrary()).toBe(24)
    expect(doors().map((i) => i.starter_key)).toEqual(KEYS)
    expect(listLibrary('cases').map((i) => i.starter_key)).toEqual(CASE_KEYS)
    expect(listLibrary('hardware')).toHaveLength(10)
    expect(version()).toBe(3)
    db.close()
  })

  it('a deleted starter does not come back on restart', () => {
    const data = tmp()
    const first = openDb(data)
    seedStarterLibrary()
    const slab = doors().find((i) => i.starter_key === 'slab')!
    expect(deleteLibraryItem(slab.id)).toBe(true)
    expect(doors()).toHaveLength(8)
    first.close()

    const second = openDb(data)
    expect(seedStarterLibrary()).toBe(0)
    expect(doors().map((i) => i.starter_key)).toEqual(KEYS.filter((k) => k !== 'slab'))
    second.close()
  })

  it('a start that lost its version row adds only what is missing', () => {
    // As if the last start stopped after the starters went in but before the version was written
    // (it can't happen in one transaction, but the guard must hold anyway).
    const db = openDb(tmp())
    seedStarterLibrary()
    db.prepare("DELETE FROM settings WHERE key = 'library_starters_version'").run()
    db.prepare("DELETE FROM library_items WHERE starter_key = 'six_panel'").run()

    expect(seedStarterLibrary()).toBe(1)
    expect(doors().map((i) => i.starter_key).sort()).toEqual([...KEYS].sort()) // each once
    expect(listLibrary('cases')).toHaveLength(5) // the cabinets, and the hardware, were all there
    expect(listLibrary('hardware')).toHaveLength(10)
    expect(version()).toBe(3)
    db.close()
  })

  it('a deleted cabinet starter stays deleted', () => {
    const data = tmp()
    const first = openDb(data)
    seedStarterLibrary()
    const bank = listLibrary('cases').find((i) => i.starter_key === 'drawer_bank')!
    expect(deleteLibraryItem(bank.id)).toBe(true)
    first.close()

    const second = openDb(data)
    expect(seedStarterLibrary()).toBe(0)
    expect(listLibrary('cases').map((i) => i.starter_key)).toEqual(CASE_KEYS.filter((k) => k !== 'drawer_bank'))
    second.close()
  })

  // The library as build 1 left it (starters version 2): the nine doors, with their keys, and the first six hardware
  // types as build 1 stored them, with no key and no what or mount. `without` are left off, as if he had deleted them.
  const build1Hardware = (h: (typeof STARTER_HARDWARE)[number]) => ({ name: h.name, kind: h.kind, size: h.size, unit_cost: null, supplier: null })
  const OLD_SIX = STARTER_HARDWARE.slice(0, 6)
  const libraryOfBuild1 = (without: { door?: string; hardware?: string } = {}) => (db: Database.Database) => {
    for (const [i, p] of buildStarterPieces().filter((x) => x.shelf === 'doors' && x.key !== without.door).entries()) {
      db.prepare('INSERT INTO library_items (id, shelf, name, doc, thumbnail, created_at, updated_at, starter_key) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)')
        .run(`lib_DOOR00000${i}`, 'doors', p.name, text(storedByBuild1(shelvedDoc(p.doc, T0))), T0, T0, p.key)
    }
    for (const [i, h] of OLD_SIX.filter((x) => x.key !== without.hardware).entries()) putItem(db, `lib_HARDWARE00${i}`, 'hardware', h.name, build1Hardware(h), T0, T0)
    db.prepare("INSERT INTO settings (key, value) VALUES ('library_starters_version', '2')").run()
  }

  it('a version 2 database gains the five cases and four hardware entries, once, and its six get keys', () => {
    const data = databaseAtSeven((db) => {
      libraryOfBuild1()(db)
      // One of the six he has edited (the cost), and renamed in the doc's own fields only: it still has its name.
      db.prepare("UPDATE library_items SET doc = ? WHERE name = 'Knob, 1¼″'").run(text({ ...build1Hardware(STARTER_HARDWARE[4]), unit_cost: 3.5 }))
      putItem(db, 'lib_MYOWNPULL01', 'hardware', 'My own pull', { name: 'My own pull', kind: 'bar_pull', size: [4, 0.5, 1] }, T0, T0)
    })
    const db = openDb(data)
    const doorsBefore = db.prepare("SELECT id, doc, updated_at FROM library_items WHERE shelf = 'doors' ORDER BY id").all()
    expect(version()).toBe(2)

    expect(seedStarterLibrary()).toBe(9) // the five cases and the four new hardware entries
    expect(listLibrary('cases').map((i) => i.starter_key)).toEqual(CASE_KEYS)
    const hardware = listLibrary('hardware')
    expect(hardware).toHaveLength(11) // his own pull among them
    expect(hardware.filter((i) => i.starter_key !== null).map((i) => i.starter_key).sort()).toEqual(STARTER_HARDWARE.map((h) => h.key).sort())
    expect(hardware.find((i) => i.id === 'lib_MYOWNPULL01')!.starter_key).toBeNull()
    // The six now carry their key in the column and in the entry; each is as it was otherwise, now read in full.
    for (const [i, h] of OLD_SIX.entries()) {
      const item = hardware.find((x) => x.id === `lib_HARDWARE00${i}`)!
      expect(item.starter_key, h.name).toBe(h.key)
      expect(item.hardware_type, h.name).toMatchObject({ key: h.key, kind: h.kind, what: h.what, mount: h.mount, size: h.size })
      expect(JSON.parse(row(db, 'SELECT doc FROM library_items WHERE id = ?', item.id).doc as string).key, h.name).toBe(h.key)
      expect(row(db, 'SELECT updated_at FROM library_items WHERE id = ?', item.id).updated_at, h.name).toBe(T0) // a key is not an edit
    }
    expect(hardware.find((i) => i.id === 'lib_HARDWARE004')!.hardware_type!.unit_cost).toBe(3.5) // his edit is kept
    // The new four, whole.
    for (const key of ['slide_side_full', 'slide_under', 'hinge_ff_half', 'hinge_inset']) {
      expect(hardware.find((i) => i.starter_key === key)!.hardware_type).toEqual(STARTER_HARDWARE.find((h) => h.key === key))
    }
    // The nine doors are as they were, byte for byte.
    expect(db.prepare("SELECT id, doc, updated_at FROM library_items WHERE shelf = 'doors' ORDER BY id").all()).toEqual(doorsBefore)
    expect(version()).toBe(3)

    // Once: a second start adds nothing and changes nothing.
    const afterFirst = everything(db)
    db.close()
    const again = openDb(data)
    expect(seedStarterLibrary()).toBe(0)
    expect(everything(again)).toEqual(afterFirst)
    again.close()
  })

  it('a version 2 database does not bring back a starter he deleted', () => {
    const data = databaseAtSeven(libraryOfBuild1({ door: 'slab', hardware: 'knob' }))
    const db = openDb(data)
    expect(seedStarterLibrary()).toBe(9) // the five cases and the four new hardware entries, and not the slab door or the knob
    expect(doors().map((i) => i.starter_key)).toEqual(KEYS.filter((k) => k !== 'slab'))
    const keys = listLibrary('hardware').map((i) => i.starter_key)
    expect(keys).not.toContain('knob')
    expect(keys.sort()).toEqual(STARTER_HARDWARE.map((h) => h.key).filter((k) => k !== 'knob').sort())
    expect(listLibrary('cases')).toHaveLength(5)
    db.close()
  })

  it('a version 2 database keeps the key of an untouched starter door and loses the key of one saved over in build 1', () => {
    // Build 1's save-over kept the item's starter_key and moved its updated_at (seeding gave every starter one
    // moment for both). So a keyed door whose dates differ is his: a model started from it must copy what he
    // saved, and not be rebuilt from How I build as a starter is.
    const five = buildStarterPieces().find((p) => p.key === 'five_panel')!.doc
    const saved = storedByBuild1(shelvedDoc(five, T1))
    const data = databaseAtSeven((db) => {
      libraryOfBuild1()(db)
      db.prepare("UPDATE library_items SET doc = ?, updated_at = ? WHERE starter_key = 'slab'").run(text(saved), T1)
    })
    const db = openDb(data)
    const { lines, log } = sayings()
    expect(seedStarterLibrary(log)).toBe(9)

    const keyed = doors().filter((i) => i.starter_key !== null).map((i) => i.starter_key)
    expect(keyed).toEqual(KEYS.filter((k) => k !== 'slab')) // the other eight are untouched starters
    const slab = doors().find((i) => i.name === 'Slab door')!
    expect(slab.starter_key).toBeNull()
    expect(lines).toEqual([`starter library: "Slab door" (${slab.id}) was saved over since it was made, so it is no longer a starter`])
    expect(docOf(row(db, 'SELECT doc FROM library_items WHERE id = ?', slab.id))).toEqual(saved) // his document is as he saved it
    expect(row(db, 'SELECT updated_at FROM library_items WHERE id = ?', slab.id).updated_at).toBe(T1)

    // Started from, his door is copied as saved: the five-panel door under the slab door's name. The starter
    // that was never saved over is built fresh, as before.
    const made = loadModel(createModel('From his slab', null, slab.id).row.id)!
    expect(made.blocks.map((b) => b.id)).toEqual(saved.blocks.map((b) => b.id))
    expect(made.piece?.from).toEqual({ library_id: slab.id, name: 'Slab door' })
    const untouched = doors().find((i) => i.starter_key === 'shaker')!
    expect(createModel('From the shaker', null, untouched.id).row.name).toBe('From the shaker')

    // Once: a start from version 3 touches no key.
    db.close()
    const again = openDb(data)
    expect(seedStarterLibrary()).toBe(0)
    expect(doors().filter((i) => i.starter_key !== null)).toHaveLength(8)
    again.close()
  })

  it('a version 2 database leaves a door he saved under a starter’s name alone', () => {
    // Saved from a model, so it has no key; and the three old starters are not looked for at version 2.
    const data = databaseAtSeven((db) => {
      libraryOfBuild1()(db)
      putItem(db, 'lib_MYSLAB00001', 'doors', 'Slab door', oldShelvedDoor('mdl_MYSLAB00001'), T0, T0)
    })
    const db = openDb(data)
    const { lines, log } = sayings()
    expect(seedStarterLibrary(log)).toBe(9)
    expect(lines).toEqual([]) // no old starter was looked for, so none was replaced or kept
    expect(doors().filter((i) => i.starter_key === null).map((i) => i.id)).toEqual(['lib_MYSLAB00001'])
    db.close()
  })

  it('a version 7 database starts with every stored door’s cut list unchanged', () => {
    // The nine doors as build 1 stored them, and three that carry what a hand makes: a board of his own, a pull on
    // the middle rail's former copy (a board once made by a rule), and a number Claude made with no block.
    const stored = (m: Model, id: string, rev: number): Model => storedByBuild1({ ...m, id, rev })
    const edited = (m: Model, ops: unknown[]): Model => {
      const checked = validateOps(ops, m)
      if (!checked.ok) throw new Error(checked.errors.join(' | '))
      return applyOps(m, checked.ops).model
    }
    const shaker = buildStarterPieces().find((p) => p.key === 'shaker')!.doc
    const former = upgradeDoc(oldThreePanelDoor('mdl_FORMER00001', 4)).doc // the old door's copies are ordinary boards now
    const docs: Model[] = [
      ...buildStarterPieces().filter((p) => p.shelf === 'doors').map((p, i) => stored(p.doc, `mdl_DOOR000000${i}`, 3)),
      stored(
        edited(shaker, [{
          op: 'add_board',
          board: { id: 'brd_free_one', name: 'Free board', dims: { l: 20, w: 3, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } },
        }]),
        'mdl_FREEBOARD01', 6,
      ),
      stored(
        edited(former, [{
          op: 'add_hardware',
          placement: {
            id: 'hwp_pull_mid', type: { name: 'Bar pull, 5″', kind: 'bar_pull', size: [5.5, 0.5, 1.25] }, on: 'brd_rail_mid__1',
            face: 'front', u: { from: 'min', dist: 3 }, v: { from: 'min', dist: 1 },
          },
        }]),
        'mdl_PULLEDRAIL1', 9,
      ),
      stored(edited(shaker, [{ op: 'set_number', name: 'finger_gap', value: 0.25, label: 'Finger gap' }]), 'mdl_CLAUDENUMB1', 2),
    ]
    expect(docs[docs.length - 2].boards.some((b) => b.id === 'brd_rail_mid__1')).toBe(true)
    const data = databaseAtSeven((db) => {
      for (const d of docs) putModel(db, d.id, d.rev, d)
      libraryOfBuild1()(db)
    })
    const rowsBefore = Object.fromEntries(docs.map((d) => [d.id, text(d)]))

    const db = openDb(data)
    seedStarterLibrary()
    const opts = loadCutlistOpts()
    for (const d of docs) {
      // Not one stored document is touched by the migration, the conversion or the seeding.
      expect(row(db, 'SELECT doc, rev FROM models WHERE id = ?', d.id), d.id).toEqual({ doc: rowsBefore[d.id], rev: d.rev })
      // So the cut list the server gives is the one the document gave before.
      const now = getCutlist(d.id)!
      expect(now.rows.length, d.id).toBeGreaterThan(0)
      expect(now, d.id).toEqual(generateCutlist(evaluateRules(ModelSchema.parse(JSON.parse(rowsBefore[d.id]))).model, opts))
    }
    expect(backups(data)).toEqual([])
    db.close()
  })

  it('the starters are built from How I build', () => {
    // Stored as it was before the cabinet topics: only joints and doors.
    const written = {
      joints: { tenon_t_fraction: 0.25, tenon_len_fraction: 0.6, double_tenon_over: 6, divider_tenon_clear: 0.25 },
      doors: { mullion_w: 'stile', glass_held: 'rout_after', glass_t: 0.125, glass_clear: 0.0625, panel_cut_at: 'dry' },
    }
    const shop = ShopDefaultsSchema.parse(written)
    const db = openDb(tmp())
    db.prepare("INSERT INTO settings (key, value) VALUES ('how_i_build', ?)").run(JSON.stringify(written))
    seedStarterLibrary()

    const tenonT = (m: Model) => m.piece!.numbers.find((n) => n.name === 'tenon_t')!.value
    const stored = docOf(row(db, "SELECT doc FROM library_items WHERE starter_key = 'five_panel'"))
    const mine = buildStarterPieces(shop).find((p) => p.key === 'five_panel')!.doc
    const plain = buildStarterPieces().find((p) => p.key === 'five_panel')!.doc
    expect(tenonT(stored)).toBe(tenonT(mine))
    expect(tenonT(stored)).not.toBe(tenonT(plain))
    db.close()
  })
})
