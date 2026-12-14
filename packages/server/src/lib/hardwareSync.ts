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
import type Database from 'better-sqlite3'
import { makeHardwareId } from '@tenon/core'

type Line = { item: string; qty: number; unit_cost: number | null; supplier: string | null }

// The document is read as plain JSON, a field at a time: a list line is never worth refusing a
// model for, and a document the schema has moved past still has its hardware to count.
function linesOf(doc: string): Line[] {
  const placed = (JSON.parse(doc) as { hardware?: Array<{ type?: Record<string, unknown> }> }).hardware ?? []
  const lines = new Map<string, Line>()
  for (const { type } of placed) {
    if (!type || typeof type.name !== 'string' || type.name === '') continue
    const key = `${String(type.kind)}\u0000${type.name}`
    const line = lines.get(key)
    if (line) line.qty += 1
    else {
      lines.set(key, {
        item: type.name,
        qty: 1,
        unit_cost: typeof type.unit_cost === 'number' ? type.unit_cost : null,
        supplier: typeof type.supplier === 'string' ? type.supplier : null,
      })
    }
  }
  return [...lines.values()]
}

export function syncDrawingHardware(db: Database.Database, modelId: string): void {
  db.transaction(() => {
    // The old rows go whichever job they were on: a model that moved job takes them with it.
    db.prepare('DELETE FROM hardware WHERE model_id = ? AND from_drawing = 1').run(modelId)

    const model = db.prepare('SELECT job_id, doc FROM models WHERE id = ?').get(modelId) as
      | { job_id: string | null; doc: string }
      | undefined
    if (!model || model.job_id === null) return // no job, no list to put them on

    const insert = db.prepare(
      `INSERT INTO hardware (id, job_id, model_id, item, qty, unit, unit_cost, supplier, from_drawing)
       VALUES (?, ?, ?, ?, ?, 'ea', ?, ?, 1)`,
    )
    for (const line of linesOf(model.doc)) {
      insert.run(makeHardwareId(), model.job_id, modelId, line.item, line.qty, line.unit_cost, line.supplier)
    }
  })()
}
