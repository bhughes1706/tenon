import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { convertDocs } from './lib/convertDocs.js'

let _db: Database.Database | null = null

export function getDb(): Database.Database {
  if (!_db) throw new Error('DB not initialized — call openDb() first')
  return _db
}

// The migrations this code needs, in order. Its queries read what they make (the drawing's
// hardware sync, run in every model commit, writes hardware.from_drawing from 005), so a
// database behind them fails every edit: openDb refuses to start instead (checkMigrations).
// A test checks the list against migrations/, so a new migration must be added here.
export const REQUIRED_MIGRATIONS = [
  '001_init.sql',
  '002_bits.sql',
  '003_bits_geom.sql',
  '004_cherry_shrinkage.sql',
  '005_hardware_from_drawing.sql',
  '006_library.sql',
  '007_starters_and_glass.sql',
  '008_cabinets.sql',
] as const

// In the production bundle (dist/), migrations are copied alongside index.js.
// In dev (tsx, __dirname = src/), they live one level up. Try both.
function findMigrationsDir(): string {
  const candidates = [
    path.join(__dirname, 'migrations'),
    path.join(__dirname, '../migrations'),
  ]
  return candidates.find(p => fs.existsSync(p)) ?? candidates[0]
}

// `migrationsDir` is for tests; the server finds its own.
export function openDb(dataDir: string, migrationsDir: string = findMigrationsDir()): Database.Database {
  fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true })

  const db = new Database(path.join(dataDir, 'tenon.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  try {
    // Before migrating, so a gap (006 there, 005 not) can't be run past and skipped for good;
    // after, so the database is never left short of what the code reads.
    checkMigrations(db, migrationsDir, (f) => fs.existsSync(path.join(migrationsDir, f)))
    runMigrations(db, dataDir, migrationsDir)
    checkMigrations(db, migrationsDir, () => false)
    // The stored documents older than the current version, converted once, after one backup. A
    // throw (its backup or its transaction failed) leaves them as they were and stops the start.
    convertDocs(db, dataDir)
  } catch (err) {
    db.close()
    throw err
  }
  _db = db
  return db
}

const versionOf = (file: string): number => parseInt(file.slice(0, 3), 10)

// Throws when a migration this code needs is past the database's version and not `present`:
// they go missing only from the directory the server reads (on the Windows build, dist/migrations
// is filled by hand), so the message names them and where they go.
function checkMigrations(db: Database.Database, migrationsDir: string, present: (file: string) => boolean): void {
  const version = db.pragma('user_version', { simple: true }) as number
  const needs = versionOf(REQUIRED_MIGRATIONS[REQUIRED_MIGRATIONS.length - 1])
  const missing = REQUIRED_MIGRATIONS.filter((f) => versionOf(f) > version && !present(f))
  if (missing.length === 0) return
  throw new Error(
    `The database is at schema version ${version}, but this server needs ${needs}: the migration files ` +
      `${missing.join(', ')} are missing from ${migrationsDir}. Copy them from packages/server/migrations into ` +
      `dist/migrations (next to index.js) and start the server again; they run once, on the next start.`,
  )
}

// §16.2: forward-only runner. Reads PRAGMA user_version, executes each pending
// SQL file inside a transaction, updates the version. Failures roll back and
// propagate — systemd will hold the previous release.
function runMigrations(db: Database.Database, dataDir: string, migrationsDir: string): void {
  const currentVersion = db.pragma('user_version', { simple: true }) as number

  const files = fs.readdirSync(migrationsDir)
    .filter(f => /^\d{3}_.*\.sql$/.test(f))
    .sort()

  const pending = files.filter(f => parseInt(f.slice(0, 3), 10) > currentVersion)
  if (pending.length === 0) return

  // VACUUM INTO backup once before the first pending migration (§16.2)
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = path.join(dataDir, `pre-migrate-${ts}.db`)
  db.exec(`VACUUM INTO '${backupPath}'`)

  for (const file of pending) {
    const version = parseInt(file.slice(0, 3), 10)
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    const run = db.transaction(() => {
      db.exec(sql)
      db.pragma(`user_version = ${version}`)
    })
    run()
  }
}
