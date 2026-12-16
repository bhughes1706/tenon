import { describe, it, expect, beforeAll, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { openDb, getDb } from '../db.js'
import {
  applyOpsCommit, commitEdit, createModel, deleteModel, getCutlist, listModels, loadCutlistOpts, loadModel,
  updateModelMeta, validateModel,
} from './modelService.js'
import { SHOP_DEFAULTS } from '@tenon/core'
import type { Op } from '@tenon/core'

// Integration tests over a real temp-dir SQLite (migrations included) — this is
// the ONE §4.2 pipeline both the REST routes and the MCP model tools sit on.

const BOARD_A = {
  id: 'brd_AAAAAAAAAA',
  name: 'stile',
  dims: { l: 30, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
}
// Overlaps A (x∈[11,15] ∩ [-15,15]) so joints between them pass preconditions.
const BOARD_B = {
  id: 'brd_BBBBBBBBBB',
  name: 'rail',
  dims: { l: 18, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [20, 0, 0], rot: [0, 0, 0] },
}

beforeAll(() => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-modelservice-')))
})

describe('createModel / loadModel / listModels', () => {
  it('creates an empty model at rev 0 and lists it with zero counts', () => {
    const { row } = createModel('Test Bench')
    expect(row.rev).toBe(0)
    expect(loadModel(row.id)?.name).toBe('Test Bench')
    const listed = listModels().find((m) => m.id === row.id)!
    expect(listed.board_count).toBe(0)
    expect(listed.joint_count).toBe(0)
  })

  it('loadModel returns null for an unknown id', () => {
    expect(loadModel('mdl_ZZZZZZZZZZ')).toBeNull()
  })
})

describe('applyOpsCommit — the §4.2 pipeline', () => {
  it('applies a valid batch, bumps rev, and returns authoritative warnings', () => {
    const { row } = createModel('Ops Test')
    const outcome = applyOpsCommit(row.id, 0, [
      { op: 'add_board', board: BOARD_A },
      { op: 'add_board', board: BOARD_B },
    ])!
    expect(outcome.status).toBe(200)
    expect(outcome.result.ok).toBe(true)
    expect(outcome.result.rev).toBe(1)
    // A and B genuinely overlap with no joint → the persistent collision lint.
    expect(outcome.result.warnings.map((w) => w.code)).toContain('UNRESOLVED_COLLISION')
    expect(loadModel(row.id)?.boards).toHaveLength(2)
  })

  it('rejects a stale expected_rev with 409 and the current rev', () => {
    const { row } = createModel('Rev Conflict')
    applyOpsCommit(row.id, 0, [{ op: 'add_board', board: BOARD_A }])
    const outcome = applyOpsCommit(row.id, 0, [{ op: 'add_board', board: BOARD_B }])!
    expect(outcome.status).toBe(409)
    expect(outcome.result.ok).toBe(false)
    expect(outcome.result.rev).toBe(1)
    expect(outcome.result.errors[0]).toMatch(/rev conflict/)
  })

  it('rejects an invalid batch with 422 and a teaching per-op error', () => {
    const { row } = createModel('Validation')
    const outcome = applyOpsCommit(row.id, 0, [
      { op: 'update_board', id: 'brd_XXXXXXXXXX', patch: { name: 'nope' } },
    ])!
    expect(outcome.status).toBe(422)
    expect(outcome.result.ok).toBe(false)
    expect(outcome.result.errors[0]).toMatch(/does not exist/)
    expect(loadModel(row.id)?.rev).toBe(0) // nothing committed
  })

  it('returns null for an unknown model', () => {
    expect(applyOpsCommit('mdl_ZZZZZZZZZZ', 0, [{ op: 'set_model_meta', patch: {} }])).toBeNull()
  })

  it('keeps the name column in sync when set_model_meta renames the doc', () => {
    const { row } = createModel('Old Name')
    const outcome = applyOpsCommit(row.id, 0, [{ op: 'set_model_meta', patch: { name: 'New Name' } }])!
    expect(outcome.result.ok).toBe(true)
    const col = getDb().prepare('SELECT name FROM models WHERE id = ?').get(row.id) as { name: string }
    expect(col.name).toBe('New Name')
    expect(loadModel(row.id)?.name).toBe('New Name')
  })

  it('adding a joint between the colliding pair clears the collision lint', () => {
    const { row } = createModel('Joint Resolve')
    applyOpsCommit(row.id, 0, [
      { op: 'add_board', board: BOARD_A },
      { op: 'add_board', board: BOARD_B },
    ])
    expect(validateModel(row.id)!.warnings.map((w) => w.code)).toContain('UNRESOLVED_COLLISION')
    const outcome = applyOpsCommit(row.id, 1, [
      {
        op: 'add_joint',
        joint: { id: 'jnt_AAAAAAAAAA', type: 'mortise_tenon', a: BOARD_A.id, b: BOARD_B.id, params: {} },
      },
    ])!
    expect(outcome.result.ok).toBe(true)
    expect(outcome.result.warnings.map((w) => w.code)).not.toContain('UNRESOLVED_COLLISION')
    expect(validateModel(row.id)!.warnings).toHaveLength(0)
  })

  it('writes a snapshot every 25 revisions', () => {
    const { row } = createModel('Snapshots')
    applyOpsCommit(row.id, 0, [{ op: 'add_board', board: BOARD_A }])
    for (let rev = 1; rev < 25; rev++) {
      const out = applyOpsCommit(row.id, rev, [
        { op: 'transform_board', id: BOARD_A.id, pos: [rev % 2, 0, 0] },
      ])!
      expect(out.result.ok).toBe(true)
    }
    const snap = getDb()
      .prepare('SELECT rev FROM model_snapshots WHERE model_id = ?')
      .all(row.id) as { rev: number }[]
    expect(snap.map((s) => s.rev)).toEqual([25])
  })

  it('rule ops commit through REST pipeline', () => {
    const { row } = createModel('Rules')
    const added = applyOpsCommit(row.id, 0, [
      {
        op: 'add_board',
        board: {
          id: 'brd_stile_l',
          name: 'Left stile',
          dims: { l: 10, w: 3, t: 1.75 },
          species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 90] }, // standing: its length runs up the piece
        },
      },
    ])!
    expect(added.status).toBe(200)
    expect(added.result.rule_errors).toEqual([])

    const piece = (at: 'min' | 'max') => ({ of: 'piece', at })
    const place = (y: { from: unknown; to: unknown }) => ({
      kind: 'axes',
      x: { rule: 'at', mine: 'min', to: piece('min') },
      y: { rule: 'span', ...y },
      z: { rule: 'at', mine: 'min', to: piece('min') },
    })
    const outcome = applyOpsCommit(row.id, 1, [
      { op: 'set_piece_size', size: [42, 80, 1.75] },
      { op: 'set_number', name: 'stile_w', value: 5, label: 'Stile width', group: 'Frame' },
      { op: 'set_links', target: 'brd_stile_l', links: { 'dims.w': 'stile_w' } },
      { op: 'set_placement', id: 'brd_stile_l', place: place({ from: piece('min'), to: piece('max') }) },
    ])!
    expect(outcome.status).toBe(200)
    expect(outcome.result).toMatchObject({ ok: true, rev: 2, errors: [], rule_errors: [] })
    const stile = loadModel(row.id)!.boards[0]
    expect(stile.dims).toEqual({ l: 80, w: 5, t: 1.75 })
    expect(stile.transform.pos).toEqual([2.5, 40, 0.875])

    // A refused batch says why by code, beside the teaching text, and commits nothing.
    const refused = applyOpsCommit(row.id, 2, [
      { op: 'set_placement', id: 'brd_stile_l', place: place({ from: piece('max'), to: piece('min') }) },
    ])!
    expect(refused.status).toBe(422)
    expect(refused.result.ok).toBe(false)
    expect(refused.result.rule_errors.map((e) => e.code)).toEqual(['RULE_SPAN_TOO_SHORT'])
    expect(refused.result.errors[0]).toBe(`RULE_SPAN_TOO_SHORT: ${refused.result.rule_errors[0].msg}`)
    expect(loadModel(row.id)!.rev).toBe(2)
  })
})

// The helper the layout tools run an edit function through: load, build with How I build and fresh ids,
// commit through applyOpsCommit.
describe('commitEdit', () => {
  const rename = (name: string): Op[] => [{ op: 'set_model_meta', patch: { name } }]

  it('builds from the model, How I build and a fresh id maker, then commits like applyOpsCommit', () => {
    const { row } = createModel('Edit me')
    const build = vi.fn((_m: unknown, _shop: unknown, _ids: unknown) => rename('Edited'))
    const outcome = commitEdit(row.id, 0, build)!
    expect(outcome.status).toBe(200)
    expect(outcome.result).toMatchObject({ ok: true, rev: 1, errors: [] })
    expect(loadModel(row.id)?.name).toBe('Edited')

    const [model, shop, ids] = build.mock.calls[0]
    expect((model as { id: string }).id).toBe(row.id)
    expect(shop).toEqual(SHOP_DEFAULTS)
    const idMaker = ids as (prefix: 'brd_' | 'sec_') => string
    expect(idMaker('brd_')).toMatch(/^brd_/)
    expect(idMaker('sec_')).toMatch(/^sec_/)
    expect(idMaker('brd_')).not.toBe(idMaker('brd_'))
  })

  it('returns null for an unknown model, and builds nothing', () => {
    const build = vi.fn(() => rename('x'))
    expect(commitEdit('mdl_ZZZZZZZZZZ', 0, build)).toBeNull()
    expect(build).not.toHaveBeenCalled()
  })

  it('a stale expected_rev is a 409 before anything is built', () => {
    const { row } = createModel('Stale')
    applyOpsCommit(row.id, 0, rename('Stale 1'))
    const build = vi.fn(() => rename('never'))
    const outcome = commitEdit(row.id, 0, build)!
    expect(outcome.status).toBe(409)
    expect(outcome.result).toMatchObject({ ok: false, rev: 1 })
    expect(outcome.result.errors[0]).toContain('rev conflict')
    expect(build).not.toHaveBeenCalled()
  })

  it('an empty batch is ok with a note, and commits nothing', () => {
    const { row } = createModel('Quiet')
    const outcome = commitEdit(row.id, 0, () => [])!
    expect(outcome.status).toBe(200)
    expect(outcome.result).toEqual({ ok: true, rev: 0, applied: [], warnings: [], errors: [], rule_errors: [], note: 'Nothing to change.' })
    expect(loadModel(row.id)?.rev).toBe(0)
  })

  it('a refusal from the build comes back in words, as a refused batch does', () => {
    const { row } = createModel('Refused')
    const outcome = commitEdit(row.id, 0, () => ({ refusal: 'There is no such section: call get_door_layout.' }))!
    expect(outcome.status).toBe(422)
    expect(outcome.result).toEqual({
      ok: false, rev: 0, applied: [], warnings: [], rule_errors: [], errors: ['There is no such section: call get_door_layout.'],
    })
    expect(loadModel(row.id)?.rev).toBe(0)
  })

  it('a batch the rules refuse is the 422 applyOpsCommit gives', () => {
    const { row } = createModel('Bad batch')
    const outcome = commitEdit(row.id, 0, () => [{ op: 'remove_board', id: 'brd_ZZZZZZZZZZ' }])!
    expect(outcome.status).toBe(422)
    expect(outcome.result.ok).toBe(false)
    expect(outcome.result.errors.length).toBeGreaterThan(0)
  })
})

describe('updateModelMeta', () => {
  const makeJob = (id: string) => {
    getDb().prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Test Job', 'lead')").run(id)
    return id
  }

  it('assigns a job, then explicit null clears it while absent leaves it untouched', () => {
    const jobId = makeJob('job_AAAAAAAAAA')
    const { row } = createModel('Standalone')
    expect(row.job_id).toBeNull()

    const assigned = updateModelMeta(row.id, { job_id: jobId })
    expect(assigned).toEqual({ ok: true, row: expect.objectContaining({ job_id: jobId }) })

    const renamedOnly = updateModelMeta(row.id, { name: 'Renamed' })
    expect(renamedOnly.ok).toBe(true)
    expect((renamedOnly as { ok: true; row: { job_id: string | null } }).row.job_id).toBe(jobId)
    expect(loadModel(row.id)?.name).toBe('Renamed')

    const cleared = updateModelMeta(row.id, { job_id: null })
    expect(cleared.ok).toBe(true)
    expect((cleared as { ok: true; row: { job_id: string | null } }).row.job_id).toBeNull()
  })

  it('rejects an unknown job_id', () => {
    const { row } = createModel('Bad Job')
    expect(updateModelMeta(row.id, { job_id: 'job_ZZZZZZZZZZ' })).toEqual({ ok: false, reason: 'unknown_job' })
  })

  it('returns not_found for an unknown model', () => {
    expect(updateModelMeta('mdl_ZZZZZZZZZZ', { name: 'x' })).toEqual({ ok: false, reason: 'not_found' })
  })
})

describe('deleteModel', () => {
  it('deletes the model, its snapshots, and detaches (does not delete) hardware', () => {
    const { row } = createModel('To Delete')
    applyOpsCommit(row.id, 0, [{ op: 'add_board', board: BOARD_A }])
    getDb().prepare('INSERT OR REPLACE INTO model_snapshots (model_id, rev, doc, created_at) VALUES (?, 1, ?, ?)')
      .run(row.id, JSON.stringify(loadModel(row.id)), new Date().toISOString())
    getDb().prepare("INSERT INTO jobs (id, title, status) VALUES ('job_HHHHHHHHHH', 'Hardware Job', 'lead')").run()
    getDb().prepare(
      "INSERT INTO hardware (id, job_id, model_id, item, qty) VALUES ('hw_AAAAAAAAAA', 'job_HHHHHHHHHH', ?, 'hinge', 2)"
    ).run(row.id)

    expect(deleteModel(row.id)).toBe(true)
    expect(loadModel(row.id)).toBeNull()
    expect(getDb().prepare('SELECT * FROM model_snapshots WHERE model_id = ?').all(row.id)).toHaveLength(0)
    const hw = getDb().prepare('SELECT model_id FROM hardware WHERE id = ?').get('hw_AAAAAAAAAA') as { model_id: string | null }
    expect(hw.model_id).toBeNull()
  })

  it('returns false for an unknown model', () => {
    expect(deleteModel('mdl_ZZZZZZZZZZ')).toBe(false)
  })
})

describe('getCutlist / validateModel', () => {
  it('produces cut-list rows for a model with boards', () => {
    const { row } = createModel('Cutlist')
    applyOpsCommit(row.id, 0, [{ op: 'add_board', board: BOARD_A }])
    const result = getCutlist(row.id)!
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].finished.l).toBe(30)
  })

  it('returns null for unknown models', () => {
    expect(getCutlist('mdl_ZZZZZZZZZZ')).toBeNull()
    expect(validateModel('mdl_ZZZZZZZZZZ')).toBeNull()
  })
})

describe('panel movement settings and species data', () => {
  // A 32 in-wide flat-sawn white oak panel (grain x → 32 in across the grain), groove 3/8.
  const PANEL = {
    id: 'brd_PPPPPPPPPP',
    name: 'center panel',
    kind: 'panel',
    dims: { l: 20, w: 32, t: 0.5 },
    species: 'spc_white_oak',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    panel_fit: { groove_depth: 0.375 },
  }
  const panelWidth = () => {
    const { row } = createModel('Panel')
    applyOpsCommit(row.id, 0, [{ op: 'add_board', board: PANEL }])
    return getCutlist(row.id)!.rows[0].finished.w
  }

  it('cherry shrinkage is corrected', () => {
    // 001 seeded 8.2%; the USDA Wood Handbook says 7.1% tangential (migration 004)
    const cherry = getDb().prepare("SELECT shrink_tan_pct, shrink_rad_pct FROM species WHERE id = 'spc_black_cherry'").get() as
      { shrink_tan_pct: number; shrink_rad_pct: number }
    expect(cherry.shrink_tan_pct).toBe(7.1)
    expect(cherry.shrink_rad_pct).toBe(3.7)
  })

  it('the cherry correction leaves a value the user has edited alone', () => {
    const db = getDb()
    const sql = fs.readFileSync(path.join(__dirname, '../../migrations/004_cherry_shrinkage.sql'), 'utf8')
    db.prepare("UPDATE species SET shrink_tan_pct = 7.6 WHERE id = 'spc_black_cherry'").run()
    try {
      db.exec(sql)
      const cherry = db.prepare("SELECT shrink_tan_pct FROM species WHERE id = 'spc_black_cherry'").get() as { shrink_tan_pct: number }
      expect(cherry.shrink_tan_pct).toBe(7.6)
    } finally {
      db.prepare("UPDATE species SET shrink_tan_pct = 7.1 WHERE id = 'spc_black_cherry'").run()
    }
  })

  it('loadCutlistOpts passes radial shrinkage through with the tangential figure', () => {
    const oak = loadCutlistOpts().species.spc_white_oak
    expect(oak.shrink_tan_pct).toBe(10.5)
    expect(oak.shrink_rad_pct).toBe(5.6)
  })

  it('an old database without a seasonal_mc_swing row falls back to the default of 4', () => {
    expect(getDb().prepare("SELECT 1 FROM settings WHERE key = 'seasonal_mc_swing'").get()).toBeUndefined()
    expect(loadCutlistOpts().mcSwing).toBe(4)
    // swing 4: 32 × 10.5 ÷ 100 ÷ 30 × 4 = 0.448 → 1/2; 32 + 3/4 − 1/2
    expect(panelWidth()).toBeCloseTo(32.25, 10)
  })

  it('reads seasonal_mc_swing from settings when set', () => {
    getDb().prepare("INSERT INTO settings (key, value) VALUES ('seasonal_mc_swing', '2')").run()
    try {
      expect(loadCutlistOpts().mcSwing).toBe(2)
      // swing 2: raw 0.224 → 1/4; 32 + 3/4 − 1/4
      expect(panelWidth()).toBeCloseTo(32.5, 10)
    } finally {
      getDb().prepare("DELETE FROM settings WHERE key = 'seasonal_mc_swing'").run()
    }
  })

  it('a stored value that is not a number falls back to the default', () => {
    getDb().prepare("INSERT INTO settings (key, value) VALUES ('seasonal_mc_swing', '\"lots\"')").run()
    try {
      expect(loadCutlistOpts().mcSwing).toBe(4)
    } finally {
      getDb().prepare("DELETE FROM settings WHERE key = 'seasonal_mc_swing'").run()
    }
  })
})
