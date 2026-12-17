// Converting stored documents at start (build 1, door layouts, Task 12). Document version 3 has the
// block records; the doors saved before it sit in the models, model_snapshots and library_items
// tables in the old form. openDb runs convertDocs after the migrations, and core's upgradeDoc
// turns each into the block form (or, when it can't hold the door exactly, bumps its version and
// leaves its boards alone). Brian's real database goes through this at deploy, so it keeps three
// promises:
//   - one backup, made before anything is written (VACUUM INTO, next to the migration backup), and
//     only when there is something to write. If the backup fails nothing is converted: it throws,
//     so the server does not start on an unbacked conversion;
//   - one transaction: every write lands, or none does, so a start that dies halfway leaves the
//     database as it was and the next start does it all again;
//   - no row lost, and no row stopped by another: a row that can't be read (bad JSON, not a model)
//     or can't be converted is left exactly as it is, said in the log by table and id, and counted
//     apart. Every other row still converts, in the same transaction. A library item the rules
//     refuse once converted (shelvedDoc) is not a fault of the row: it stays as it was until it
//     is fixed and saved again, so it is tried at every start, and all of them are said in one
//     line rather than a line each (R66).
// A second start finds every document at the current version and does nothing at all.
//
// What each table gets:
//   - models: the converted doc, `rev` + 1 (in the column and in the doc, which the edit pipeline
//     reads), and a new updated_at, so a screen holding the old revision reloads rather than
//     editing a door that has changed shape under it;
//   - model_snapshots: only the doc: a snapshot stays the revision it was taken at;
//   - library_items (not the hardware shelf: its docs are hardware types): the doc as saving
//     stores it, the rules' copies left out (shelvedDoc.ts). The row's own updated_at is
//     left alone: the shelf tells an untouched starter from a saved one by it (seedStarterLibrary).
import path from 'path'
import type Database from 'better-sqlite3'
import { CURRENT_DOC_VERSION, upgradeDoc } from '@tenon/core'
import type { Model } from '@tenon/core'
import { RulesRefuseShelving, shelvedDoc } from './shelvedDoc.js'

// How many rows of each table were converted, and how many were left as they were.
export type ConvertCounts = { models: number; snapshots: number; library: number; failed: number }
export type ConvertLog = { info(message: string): void; error(message: string): void }

const consoleLog: ConvertLog = { info: (m) => console.log(m), error: (m) => console.error(m) }

type Write = { counts: 'models' | 'snapshots' | 'library'; sql: string; params: unknown[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isOld = (doc: unknown): boolean =>
  !(isObject(doc) && typeof doc.doc_version === 'number' && doc.doc_version >= CURRENT_DOC_VERSION)

export function convertDocs(db: Database.Database, dataDir: string, log: ConvertLog = consoleLog): ConvertCounts {
  const now = new Date().toISOString()
  const counts: ConvertCounts = { models: 0, snapshots: 0, library: 0, failed: 0 }
  const writes: Write[] = []
  const refused: string[] = [] // library items the rules refuse once converted, said together below
  const n = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

  // A row left as it is, and said.
  const leave = (label: string, why: string): null => {
    counts.failed++
    log.error(`convertDocs: left ${label} as it was: ${why}`)
    return null
  }
  // The stored text → the document converted (and finished by `finish`), or null when it is
  // already current or can't be converted: then the row is left alone, and said if it is a fault.
  const converted = (json: string, label: string, finish: (m: Model) => Model = (m) => m): Model | null => {
    let stored: unknown
    try {
      stored = JSON.parse(json)
    } catch {
      return leave(label, 'what is stored is not valid JSON')
    }
    if (!isOld(stored)) return null
    try {
      return finish(upgradeDoc(stored).doc)
    } catch (e) {
      if (e instanceof RulesRefuseShelving) {
        counts.failed++
        refused.push(`${label.replace(/^library_items /, '')} "${e.piece}" (${e.rules.join(' ')})`)
        return null
      }
      return leave(label, e instanceof Error ? e.message : String(e))
    }
  }

  // Plan every write first, touching nothing, so the backup can be made only when there is one.
  for (const r of db.prepare('SELECT id, rev, doc FROM models').iterate() as Iterable<{ id: string; rev: number; doc: string }>) {
    const rev = r.rev + 1
    const doc = converted(r.doc, `models ${r.id}`, (m) => ({ ...m, rev, meta: { ...m.meta, updated_at: now } }))
    if (doc) writes.push({ counts: 'models', sql: 'UPDATE models SET doc = ?, rev = ?, updated_at = ? WHERE id = ?', params: [JSON.stringify(doc), rev, now, r.id] })
  }
  for (const r of db.prepare('SELECT model_id, rev, doc FROM model_snapshots').iterate() as Iterable<{ model_id: string; rev: number; doc: string }>) {
    const doc = converted(r.doc, `model_snapshots ${r.model_id} rev ${r.rev}`)
    if (doc) writes.push({ counts: 'snapshots', sql: 'UPDATE model_snapshots SET doc = ? WHERE model_id = ? AND rev = ?', params: [JSON.stringify(doc), r.model_id, r.rev] })
  }
  for (const r of db.prepare("SELECT id, doc FROM library_items WHERE shelf != 'hardware'").iterate() as Iterable<{ id: string; doc: string }>) {
    const doc = converted(r.doc, `library_items ${r.id}`, (m) => shelvedDoc(m, now))
    if (doc) writes.push({ counts: 'library', sql: 'UPDATE library_items SET doc = ? WHERE id = ?', params: [JSON.stringify(doc), r.id] })
  }
  if (refused.length > 0) {
    const many = refused.length > 1
    log.error(
      `convertDocs: left ${n(refused.length, 'library item')} as ${many ? 'they were' : 'it was'}, because the rules refuse ` +
        `${many ? 'them' : 'it'} once converted; open each, fix it and save it again (until then this is said at every ` +
        `start): ${refused.join('; ')}`,
    )
  }
  if (writes.length === 0) return counts

  const backup = path.join(dataDir, `pre-convert-${now.replace(/[:.]/g, '-')}.db`)
  try {
    db.prepare('VACUUM INTO ?').run(backup)
  } catch (e) {
    throw new Error(
      `Could not back up the database to ${backup} before converting its documents ` +
        `(${e instanceof Error ? e.message : String(e)}), so nothing was converted and the server will not start. ` +
        `Fix that (disk space, the folder's permissions), then start it again.`,
    )
  }

  db.transaction(() => {
    for (const w of writes) {
      db.prepare(w.sql).run(...w.params)
      counts[w.counts]++
    }
  })()

  log.info(
    `convertDocs: converted ${n(counts.models, 'model')}, ${n(counts.snapshots, 'snapshot')}, ` +
      `${n(counts.library, 'library item')} to the current document version; the database before it is ${backup}` +
      (counts.failed > 0 ? `; ${n(counts.failed, 'row')} left as they were (see above)` : ''),
  )
  return counts
}
