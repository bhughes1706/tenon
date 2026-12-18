// Shared model pipeline (chunk 11) — ONE implementation of the §4.2 ops commit,
// model CRUD, and cut-list assembly, consumed by BOTH the REST routes
// (routes/models.ts) and the MCP model tools (mcp/server.ts). Splitting the two
// surfaces would eventually drift them; the §11 design rule is that every write
// tool returns the same OpResult shape the REST channel does.
//
// Everything here is base @tenon/core (analytic, WASM-free) — the §6 "server
// bundle has 0 manifold refs" invariant must keep holding.
import { getDb } from '../db.js'
import { emitSse } from '../sse.js'
import {
  makeModelId, makeEmptyModel, ModelSchema, validateOps, applyOps, recomputeWarnings, generateCutlist, SETTINGS_DEFAULTS,
  randomIds,
} from '@tenon/core'
import type {
  Model, Op, OpResult, Warning, CutlistOpts, CutlistResult, CutlistSpecies, IdMaker, ShopDefaults,
} from '@tenon/core'
import { scheduleThumbnail } from './thumbnail.js'
import { syncDrawingHardware } from './hardwareSync.js'
import { getHowIBuild } from './howIBuild.js'
import { LibraryError, getLibraryItem, pieceFromLibraryItem, unknownItemMessage } from './library.js'

// Snapshot every 25 revisions — automatic safety net (§16.2 / §9)
const SNAPSHOT_INTERVAL = 25

export function loadModel(id: string): Model | null {
  const db = getDb()
  const row = db.prepare('SELECT doc FROM models WHERE id = ?').get(id) as { doc: string } | undefined
  if (!row) return null
  const parsed = ModelSchema.safeParse(JSON.parse(row.doc))
  // Throws rather than returning null so the caller can distinguish "not found"
  // from "exists but corrupt/unmigrated" (§16.1 migrate-on-read lands in chunk 16).
  if (!parsed.success) throw new Error(`model ${id} doc schema mismatch — needs doc migration`)
  return parsed.data
}

export interface ModelRow {
  id: string
  job_id: string | null
  name: string
  rev: number
  thumbnail: string | null
  created_at: string
  updated_at: string
}

// A new model: empty, or — with `fromLibraryId` — the job's own copy of a library item (a door
// from the Doors shelf, a cabinet from the Cases shelf). The copy keeps the item's ids, gets a new
// model id, rev 0 and a fresh meta, remembers where it came from in piece.from, and is evaluated
// (library.ts, pieceFromLibraryItem). A built-in starter (an item with a starter_key) is built fresh
// from How I build, with the door, hinge and slide it names, instead of copied; anything else is
// copied as it is saved. It never reads the library again, so library edits can't reach it.
// Throws a LibraryError (with the HTTP status for REST) for an unknown item, a hardware item,
// or an item that can't be read; the callers turn it into their own refusal.
export function createModel(
  name: string,
  jobId?: string | null,
  fromLibraryId?: string | null,
): { row: ModelRow & { doc: Model } } {
  const db = getDb()
  const id = makeModelId()
  const now = new Date().toISOString()
  let model: Model
  if (fromLibraryId) {
    const item = getLibraryItem(fromLibraryId)
    if (!item) throw new LibraryError(unknownItemMessage(fromLibraryId), 404)
    model = pieceFromLibraryItem(item, name, id, now)
  } else {
    model = makeEmptyModel(id, name)
  }
  db.transaction(() => {
    db.prepare(
      'INSERT INTO models (id, job_id, name, rev, doc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, jobId ?? null, name, 0, JSON.stringify(model), now, now)
    // A piece that came with hardware puts it on the job's list, as a commit would.
    if (jobId && model.hardware.length > 0) syncDrawingHardware(db, id)
  })()
  emitSse('model_changed', { id, event: 'created' })
  if (model.boards.length > 0) scheduleThumbnail(id)
  return {
    row: { id, job_id: jobId ?? null, name, rev: 0, doc: model, thumbnail: null, created_at: now, updated_at: now },
  }
}

// List models with board/joint counts (§11.2 list_models). Counts come from the
// doc — cheap at single-user scale, and always consistent with what get_model
// would return.
export function listModels(jobId?: string): Array<ModelRow & { board_count: number; joint_count: number }> {
  const db = getDb()
  const params: string[] = []
  let sql = 'SELECT id, job_id, name, rev, doc, thumbnail, created_at, updated_at FROM models'
  if (jobId) { sql += ' WHERE job_id = ?'; params.push(jobId) }
  sql += ' ORDER BY updated_at DESC'
  const rows = db.prepare(sql).all(...params) as Array<ModelRow & { doc: string }>
  return rows.map(({ doc, ...row }) => {
    let boardCount = 0
    let jointCount = 0
    try {
      const parsed = JSON.parse(doc) as { boards?: unknown[]; joints?: unknown[] }
      boardCount = parsed.boards?.length ?? 0
      jointCount = parsed.joints?.length ?? 0
    } catch { /* corrupt doc — surface zeros rather than failing the list */ }
    return { ...row, board_count: boardCount, joint_count: jointCount }
  })
}

// The 409 for an expected_rev that is not the model's rev now; null when it is.
function staleRev(model: Model, expectedRev: number): { status: number; result: OpResult } | null {
  if (expectedRev === model.rev) return null
  return {
    status: 409,
    result: {
      ok: false,
      rev: model.rev,
      applied: [],
      warnings: [],
      rule_errors: [],
      errors: [
        `rev conflict: you sent expected_rev ${expectedRev} but the model is now at rev ${model.rev} — ` +
        `another edit landed first. Fetch the model again (get_model) for the current rev and doc, ` +
        `reapply your change on top of it, and retry with expected_rev ${model.rev}.`,
      ],
    },
  }
}

// The §4.2 ops pipeline: validate → apply → CAS commit (rev check + name-column
// sync + periodic snapshot) → authoritative analytic lint → SSE. `ops` enters as
// unknown[] because parsing IS validation step 1 — REST and MCP feed it raw.
//
// Returns the OpResult in ALL cases plus the HTTP status the REST route should
// use; MCP callers return the OpResult body directly (ok:false is a valid,
// teaching response — §11.4). `null` means the model does not exist.
export function applyOpsCommit(
  modelId: string,
  expectedRev: number,
  ops: unknown[],
): { status: number; result: OpResult } | null {
  const db = getDb()
  const model = loadModel(modelId)
  if (!model) return null

  // Fast pre-validation rejection — avoids paying validation cost on obvious stale reads (§3.3)
  const stale = staleRev(model, expectedRev)
  if (stale) return stale

  // Steps 1–3: schema, referential integrity, the rules evaluation, joint preconditions
  // (core validateOps). A rules refusal comes back with its RuleErrors beside the strings.
  const validation = validateOps(ops, model)
  if (!validation.ok) {
    return {
      status: 422,
      result: {
        ok: false, rev: model.rev, applied: [], warnings: [], errors: validation.errors,
        rule_errors: validation.rule_errors,
      },
    }
  }

  // applyOps ends with the rules evaluation, so the stored doc holds the evaluated boards.
  const { model: updated, applied } = applyOps(model, validation.ops)
  const now = new Date().toISOString()
  const newRev = updated.rev

  // CAS write — guards against a concurrent write landing between our load and this
  // transaction (the fast check above is outside the transaction, so the window exists).
  // `changes === 0` means another writer updated rev while we were validating (§3.3).
  const committed = db.transaction((): boolean => {
    // `set_model_meta` can change doc.name — keep the `models.name` column (used by list
    // queries) in sync so it doesn't drift from the doc (which the designer reads).
    const info = model.name === updated.name
      ? db.prepare('UPDATE models SET doc = ?, rev = ?, updated_at = ? WHERE id = ? AND rev = ?')
          .run(JSON.stringify(updated), newRev, now, modelId, expectedRev)
      : db.prepare('UPDATE models SET doc = ?, rev = ?, name = ?, updated_at = ? WHERE id = ? AND rev = ?')
          .run(JSON.stringify(updated), newRev, updated.name, now, modelId, expectedRev)
    if (info.changes === 0) return false
    if (newRev % SNAPSHOT_INTERVAL === 0) {
      db.prepare('INSERT OR REPLACE INTO model_snapshots (model_id, rev, doc, created_at) VALUES (?, ?, ?, ?)')
        .run(modelId, newRev, JSON.stringify(updated), now)
    }
    // The job's hardware list follows the drawing, in the same transaction so the two never
    // disagree (a model with no job has no list to write to; the sync then only clears). The
    // model before the batch is what the rows were written from: what differs was typed.
    syncDrawingHardware(db, modelId, model)
    return true
  })()

  if (!committed) {
    const current = db.prepare('SELECT rev FROM models WHERE id = ?').get(modelId) as { rev: number } | undefined
    return {
      status: 409,
      result: {
        ok: false,
        rev: current?.rev ?? model.rev,
        applied: [],
        warnings: [],
        rule_errors: [],
        errors: [
          `rev conflict: another write committed while this batch was validating (the model is now at ` +
          `rev ${current?.rev ?? model.rev}) — fetch the model again for the current rev and retry.`,
        ],
      },
    }
  }

  // Step 4 (§6): the analytic lint pass over the committed model is the AUTHORITY for
  // UNRESOLVED_COLLISION and JOINT_PRECONDITION_FAILED (no Manifold in Node — warnings,
  // not meshes). Both are persistent model state, re-derived here on every commit.
  const warnings: Warning[] = [...validation.warnings, ...recomputeWarnings(updated)]

  emitSse('model_changed', { id: modelId, rev: newRev })
  // Fire-and-forget (§15 row 14) — a blank model has nothing worth a render.
  if (applied.length > 0 && updated.boards.length > 0) scheduleThumbnail(modelId)
  // rule_errors: refusals the model already had before this batch, still standing — they
  // never refuse a batch, but the screen keeps showing them.
  return {
    status: 200,
    result: { ok: true, rev: newRev, applied, warnings, errors: [], rule_errors: validation.rule_errors },
  }
}

// What a layout edit gives back: the ops it works out, or why it won't (a refusal in plain words,
// for a request that names a part the model doesn't have).
export type EditBuild = (model: Model, shop: ShopDefaults, ids: IdMaker) => Op[] | { refusal: string }

// The OpResult, and a note when there was nothing to commit.
export type EditResult = OpResult & { note?: string }

// Runs a layout edit (the pure functions in @tenon/core's rules/blocks, which turn one edit into one
// batch of ordinary ops plus a set_block) and commits what it gives, so every layout tool does the
// same three things: load the model; build the ops from it, How I build and fresh ids; send them
// through applyOpsCommit, the one pipeline every write goes through. The result has the shape
// applyOpsCommit gives, and null means the model does not exist.
//
// A stale expected_rev is the 409 before anything is built, so an edit that would do nothing still
// says the model has moved. An edit that does nothing (an empty batch) is ok:true with the note
// "Nothing to change.": nothing is committed and the rev stays. A refusal from the build is a refused
// batch (422) in the words it gives.
export function commitEdit(
  modelId: string,
  expectedRev: number,
  build: EditBuild,
): { status: number; result: EditResult } | null {
  const model = loadModel(modelId)
  if (!model) return null
  const stale = staleRev(model, expectedRev)
  if (stale) return stale

  const ops = build(model, getHowIBuild(), randomIds)
  if (!Array.isArray(ops)) {
    return {
      status: 422,
      result: { ok: false, rev: model.rev, applied: [], warnings: [], errors: [ops.refusal], rule_errors: [] },
    }
  }
  if (ops.length === 0) {
    return {
      status: 200,
      result: { ok: true, rev: model.rev, applied: [], warnings: [], errors: [], rule_errors: [], note: 'Nothing to change.' },
    }
  }
  return applyOpsCommit(modelId, expectedRev, ops)
}

// Build CutlistOpts from the species table + settings (with core defaults as fallback).
export function loadCutlistOpts(): CutlistOpts {
  const db = getDb()

  const species: Record<string, CutlistSpecies> = {}
  const rows = db.prepare('SELECT id, common_name, kind, cost_bf, shrink_tan_pct, shrink_rad_pct FROM species').all() as Array<{
    id: string
    common_name: string
    kind: string
    cost_bf: number
    shrink_tan_pct: number | null
    shrink_rad_pct: number | null
  }>
  for (const r of rows) {
    species[r.id] = {
      kind: r.kind === 'sheet' ? 'sheet' : 'solid',
      cost_bf: r.cost_bf,
      common_name: r.common_name,
      shrink_tan_pct: r.shrink_tan_pct ?? undefined,
      shrink_rad_pct: r.shrink_rad_pct ?? undefined,
    }
  }

  const settings = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const num = (key: string, fallback: number): number => {
    const row = settings.find((s) => s.key === key)
    if (!row) return fallback
    try {
      const v = JSON.parse(row.value) as unknown
      return typeof v === 'number' ? v : fallback
    } catch {
      return fallback
    }
  }

  return {
    species,
    wasteFactorSolid: num('waste_factor_solid', SETTINGS_DEFAULTS.waste_factor_solid),
    wasteFactorSheet: num('waste_factor_sheet', SETTINGS_DEFAULTS.waste_factor_sheet),
    fractionPrecision: num('fraction_precision', SETTINGS_DEFAULTS.fraction_precision),
    // No migration seeds this row: a database from before the setting existed falls back to the default.
    mcSwing: num('seasonal_mc_swing', SETTINGS_DEFAULTS.seasonal_mc_swing),
  }
}

export function getCutlist(modelId: string): CutlistResult | null {
  const model = loadModel(modelId)
  if (!model) return null
  return generateCutlist(model, loadCutlistOpts())
}

// §11.2 validate_model — the lint pass without any edit (warnings only).
export function validateModel(modelId: string): { warnings: Warning[] } | null {
  const model = loadModel(modelId)
  if (!model) return null
  return { warnings: recomputeWarnings(model) }
}

// Metadata-only update (name / job assignment) — deliberately separate from the
// §4.2 ops pipeline: it does not touch doc.boards/joints and does not bump rev.
// `job_id: undefined` leaves the assignment untouched, `null` clears it — callers
// (the PATCH route) must distinguish "key absent" from "key explicitly null".
export type UpdateModelMetaResult =
  | { ok: true; row: ModelRow }
  | { ok: false; reason: 'not_found' | 'unknown_job' }

export function updateModelMeta(
  id: string,
  patch: { name?: string; job_id?: string | null },
): UpdateModelMetaResult {
  const db = getDb()
  const current = db.prepare('SELECT doc, job_id FROM models WHERE id = ?').get(id) as
    | { doc: string; job_id: string | null }
    | undefined
  if (!current) return { ok: false, reason: 'not_found' }

  if (patch.job_id != null) {
    const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(patch.job_id)
    if (!job) return { ok: false, reason: 'unknown_job' }
  }
  // better-sqlite3 rejects `undefined` bind params, so resolve "absent" to the
  // current value up front rather than binding patch.job_id directly.
  const nextJobId = patch.job_id !== undefined ? patch.job_id : current.job_id
  const now = new Date().toISOString()

  db.transaction(() => {
    if (patch.name !== undefined) {
      // `name` is duplicated in the `models.name` column (list queries) and `doc.name`
      // (the designer reads the whole doc) — keep both in sync or they drift.
      const doc = JSON.parse(current.doc) as Model
      doc.name = patch.name
      doc.meta.updated_at = now
      db.prepare('UPDATE models SET name = ?, job_id = ?, doc = ?, updated_at = ? WHERE id = ?')
        .run(patch.name, nextJobId, JSON.stringify(doc), now, id)
    } else if (patch.job_id !== undefined) {
      db.prepare('UPDATE models SET job_id = ?, updated_at = ? WHERE id = ?').run(nextJobId, now, id)
    }
    // Another job, or none: the drawing's hardware rows go with it (hardwareSync.ts).
    if (nextJobId !== current.job_id) syncDrawingHardware(db, id)
  })()

  const updated = db.prepare(
    'SELECT id, job_id, name, rev, thumbnail, created_at, updated_at FROM models WHERE id = ?'
  ).get(id) as ModelRow
  return { ok: true, row: updated }
}

// Deletes a model and everything that references it. `hardware.model_id` has an
// FK (§ hardware, "NULL = job-level" — nulling preserves a hand-entered hardware line, just
// detaches it); the lines the drawing wrote (from_drawing = 1) are the model's own, so they
// go with it. `model_snapshots.model_id` has no FK, so it must be cleared explicitly or
// it'd become orphaned dead rows.
export function deleteModel(id: string): boolean {
  const db = getDb()
  const deleted = db.transaction((): boolean => {
    db.prepare('DELETE FROM hardware WHERE model_id = ? AND from_drawing = 1').run(id)
    db.prepare('UPDATE hardware SET model_id = NULL WHERE model_id = ?').run(id)
    db.prepare('DELETE FROM model_snapshots WHERE model_id = ?').run(id)
    const info = db.prepare('DELETE FROM models WHERE id = ?').run(id)
    return info.changes > 0
  })()
  if (deleted) emitSse('model_changed', { id, event: 'deleted' })
  return deleted
}
