// Keeps a job's hardware list in step with the drawing (designer part A, Task 9). The drawing
// places each pull, hinge and hanger on a part (model.hardware); the job's list says what to
// buy. Each sync rewrites the model's own rows (from_drawing = 1) and leaves the ones entered
// by hand alone:
//   - after every committed ops batch (applyOpsCommit);
//   - when the model changes job, or leaves every job (updateModelMeta);
//   - when a model is made into a job (the library, Task 11);
//   - deleteModel drops the rows with the model, instead of detaching them.
// One row per distinct (kind, name): item = the name, qty = how many are placed, unit_cost and
// supplier from the first placement of that item.
//
// What Brian types on a drawing row is his: a unit cost or a supplier that differs from what the
// drawing gave the row, and any notes (the drawing gives none), carry over to the item's row in
// every later sync, over the drawing's. A value he left as the drawing gave it keeps following
// the drawing. The count and the name are the drawing's: the job route refuses hand edits to
// them (routes/hardware.ts).
import type Database from 'better-sqlite3'
import { makeHardwareId } from '@tenon/core'

type Line = { key: string; item: string; qty: number; unit_cost: number | null; supplier: string | null }
type Typed = { unit_cost?: number; supplier?: string; notes?: string }
type Row = { item: string; unit_cost: number | null; supplier: string | null; notes: string | null }

// The document is read as plain JSON, a field at a time: a list line is never worth refusing a
// model for, and a document the schema has moved past still has its hardware to count.
function linesOf(doc: unknown): Line[] {
  const placed = (doc as { hardware?: Array<{ type?: Record<string, unknown> }> } | null)?.hardware ?? []
  const lines = new Map<string, Line>()
  for (const { type } of placed) {
    if (!type || typeof type.name !== 'string' || type.name === '') continue
    const key = `${String(type.kind)}\u0000${type.name}`
    const line = lines.get(key)
    if (line) line.qty += 1
    else {
      lines.set(key, {
        key,
        item: type.name,
        qty: 1,
        unit_cost: typeof type.unit_cost === 'number' ? type.unit_cost : null,
        supplier: typeof type.supplier === 'string' ? type.supplier : null,
      })
    }
  }
  return [...lines.values()]
}

// The values typed on the rows the last sync wrote, by the (kind, name) of their item. Each row
// was written from a line of the drawing as it was (`before`), in its order, so the k-th row
// named X is the k-th line named X; what differs from that line was typed. A row with no line to
// match (rows out of step with the drawing) counts every value it has as typed, by its name.
function typedValues(rows: Row[], before: Line[]): Map<string, Typed> {
  const typed = new Map<string, Typed>()
  const seen = new Map<string, number>()
  for (const row of rows) {
    const k = seen.get(row.item) ?? 0
    seen.set(row.item, k + 1)
    const line = before.filter((l) => l.item === row.item)[k]
    const t: Typed = {}
    if (row.unit_cost !== null && row.unit_cost !== line?.unit_cost) t.unit_cost = row.unit_cost
    if (row.supplier !== null && row.supplier !== line?.supplier) t.supplier = row.supplier
    if (row.notes !== null) t.notes = row.notes
    if (Object.keys(t).length > 0) typed.set(line ? line.key : `\u0001${row.item}`, t)
  }
  return typed
}

// `before` is the document the rows were last written from: the model before the batch, for a
// commit. Left out (a job move, a new model), it is the stored document, which hasn't changed.
export function syncDrawingHardware(db: Database.Database, modelId: string, before?: unknown): void {
  db.transaction(() => {
    const model = db.prepare('SELECT job_id, doc FROM models WHERE id = ?').get(modelId) as
      | { job_id: string | null; doc: string }
      | undefined
    const doc: unknown = model ? JSON.parse(model.doc) : null
    const rows = db
      .prepare('SELECT item, unit_cost, supplier, notes FROM hardware WHERE model_id = ? AND from_drawing = 1 ORDER BY rowid')
      .all(modelId) as Row[]
    const typed = typedValues(rows, linesOf(before ?? doc))

    // The old rows go whichever job they were on: a model that moved job takes them with it.
    db.prepare('DELETE FROM hardware WHERE model_id = ? AND from_drawing = 1').run(modelId)
    if (!model || model.job_id === null) return // no job, no list to put them on

    const insert = db.prepare(
      `INSERT INTO hardware (id, job_id, model_id, item, qty, unit, unit_cost, supplier, notes, from_drawing)
       VALUES (?, ?, ?, ?, ?, 'ea', ?, ?, ?, 1)`,
    )
    for (const line of linesOf(doc)) {
      const t = typed.get(line.key) ?? typed.get(`\u0001${line.item}`) ?? {}
      insert.run(
        makeHardwareId(), model.job_id, modelId, line.item, line.qty,
        t.unit_cost ?? line.unit_cost, t.supplier ?? line.supplier, t.notes ?? null,
      )
    }
  })()
}
