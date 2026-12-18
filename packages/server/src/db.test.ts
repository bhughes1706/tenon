import { describe, it, expect } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import Database from 'better-sqlite3'
import { openDb, REQUIRED_MIGRATIONS } from './db.js'

// The startup guard: the Windows build copies migrations into dist/migrations by hand, and one
// left out would leave the database behind the code (every model edit then fails on a missing
// column). openDb refuses to start, naming the missing files and where they go.

const SOURCE = path.join(__dirname, '../migrations')
const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))

function migrationsDir(files: readonly string[]): string {
  const dir = tmp('tenon-migrations-')
  for (const f of files) fs.copyFileSync(path.join(SOURCE, f), path.join(dir, f))
  return dir
}

describe('openDb', () => {
  it('knows every migration in the repo', () => {
    const inRepo = fs.readdirSync(SOURCE).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort()
    expect([...REQUIRED_MIGRATIONS]).toEqual(inRepo)
  })

  it('008 adds the 1/4" plywood the cabinet backs and drawer bottoms are cut from, once', () => {
    const data = tmp('tenon-ply-')
    const db = openDb(data)
    expect(db.prepare("SELECT * FROM species WHERE id = 'spc_ply_14'").get()).toEqual({
      id: 'spc_ply_14', common_name: 'Plywood 1/4"', botanical: null, kind: 'sheet', density_lb_ft3: null, janka_lbf: null,
      shrink_tan_pct: null, shrink_rad_pct: null, cost_bf: 35, thicknesses: '["1/4"]', texture: null, notes: 'per sheet 4x8',
    })
    db.close()
    // A second start runs nothing again, and the row is as it was.
    const again = openDb(data)
    expect(again.prepare("SELECT COUNT(*) AS n FROM species WHERE id = 'spc_ply_14'").get()).toEqual({ n: 1 })
    again.close()
  })

  it('refuses to start when migrations are missing, naming them and where they go', () => {
    // A database at version 4, as the server left it before 005 to 008, and a new build whose
    // dist/migrations was copied without them.
    const data = tmp('tenon-guard-')
    const old = new Database(path.join(data, 'tenon.db'))
    for (const f of REQUIRED_MIGRATIONS.slice(0, 4)) old.exec(fs.readFileSync(path.join(SOURCE, f), 'utf8'))
    old.pragma('user_version = 4')
    old.close()
    const dir = migrationsDir(REQUIRED_MIGRATIONS.slice(0, 4))
    let thrown: unknown
    try {
      openDb(data, dir)
    } catch (e) {
      thrown = e
    }
    expect(thrown).toBeInstanceOf(Error)
    const msg = (thrown as Error).message
    expect(msg).toContain('schema version 4')
    expect(msg).toContain('needs 8')
    expect(msg).toContain('005_hardware_from_drawing.sql, 006_library.sql, 007_starters_and_glass.sql, 008_cabinets.sql')
    expect(msg).toContain(dir)
    expect(msg).toContain('dist/migrations')

    // with the files in place, the same database migrates and opens
    for (const f of REQUIRED_MIGRATIONS.slice(4)) fs.copyFileSync(path.join(SOURCE, f), path.join(dir, f))
    const db = openDb(data, dir)
    expect(db.pragma('user_version', { simple: true })).toBe(8)
  })

  it('refuses a gap too, before running anything: 006 run without 005 would skip it for good', () => {
    const data = tmp('tenon-guard-gap-')
    const dir = migrationsDir(REQUIRED_MIGRATIONS.filter((f) => !f.startsWith('005')))
    expect(() => openDb(data, dir)).toThrowError(/schema version 0.*the migration files 005_hardware_from_drawing\.sql are missing/)
    const db = new Database(path.join(data, 'tenon.db'))
    expect(db.pragma('user_version', { simple: true })).toBe(0) // nothing ran
    db.close()
  })
})
