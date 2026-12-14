import { Router } from 'express'
import { getDb } from '../db.js'
import { makeHardwareId } from '@tenon/core'

const router: Router = Router()

const UNITS = ['ea', 'pair', 'set', 'box', 'ft'] as const

type Row = { id: string; model_id: string | null; item: string; qty: number; unit: string | null; from_drawing: number }

// A line the drawing wrote (lib/hardwareSync.ts) follows the hardware placed on the model's
// parts: its name, count and unit come from there, and the next commit would put back a hand
// edit to them or a deleted line. Its unit cost, supplier and notes are Brian's, and last.
function followsDrawing(row: Row, what: string): string {
  const model = getDb().prepare('SELECT name FROM models WHERE id = ?').get(row.model_id) as { name: string } | undefined
  return (
    `"${row.item}" follows the drawing of ${model?.name ?? 'its model'}, so ${what} — change the hardware on the ` +
    `part in the designer (or with update_hardware / remove_hardware). Its unit cost, supplier and notes can be ` +
    `changed here.`
  )
}

router.get('/jobs/:jobId/hardware', (req, res) => {
  const job = getDb().prepare('SELECT id FROM jobs WHERE id = ?').get(req.params.jobId)
  if (!job) return res.status(404).json({ error: 'job not found' })
  res.json(getDb().prepare('SELECT * FROM hardware WHERE job_id = ? ORDER BY rowid').all(req.params.jobId))
})

router.post('/jobs/:jobId/hardware', (req, res) => {
  const db = getDb()
  const job = db.prepare('SELECT id FROM jobs WHERE id = ?').get(req.params.jobId)
  if (!job) return res.status(404).json({ error: 'job not found' })

  const body = req.body as Record<string, unknown>
  const { item, qty = 1, unit = 'ea', unit_cost, supplier, notes, model_id } = body
  if (!item || typeof item !== 'string') return res.status(400).json({ error: 'item is required' })
  if (unit && !UNITS.includes(unit as typeof UNITS[number])) {
    return res.status(400).json({ error: `unit must be one of: ${UNITS.join(', ')}` })
  }

  const id = makeHardwareId()
  db.prepare(
    'INSERT INTO hardware (id, job_id, model_id, item, qty, unit, unit_cost, supplier, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, req.params.jobId, model_id ?? null, item, qty, unit, unit_cost ?? null, supplier ?? null, notes ?? null)
  res.status(201).json(db.prepare('SELECT * FROM hardware WHERE id = ?').get(id))
})

router.patch('/hardware/:id', (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM hardware WHERE id = ?').get(req.params.id) as Row | undefined
  if (!existing) return res.status(404).json({ error: 'not found' })
  const { item, qty, unit, unit_cost, supplier, notes } = req.body as Record<string, unknown>
  if (unit && !UNITS.includes(unit as typeof UNITS[number])) {
    return res.status(400).json({ error: `unit must be one of: ${UNITS.join(', ')}` })
  }
  if (existing.from_drawing === 1) {
    // the row sent back whole is fine: only a change to what the drawing sets is refused
    const sent = { item, qty, unit }
    const words = { item: 'name', qty: 'count', unit: 'unit' } as const
    const changed = (['item', 'qty', 'unit'] as const).filter((k) => sent[k] != null && sent[k] !== existing[k])
    if (changed.length > 0) {
      const names = changed.map((k) => words[k])
      const what = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
      return res.status(409).json({ error: followsDrawing(existing, `its ${what} can't be changed by hand`) })
    }
  }
  db.prepare(`UPDATE hardware SET
    item = COALESCE(?, item),
    qty = COALESCE(?, qty),
    unit = COALESCE(?, unit),
    unit_cost = COALESCE(?, unit_cost),
    supplier = COALESCE(?, supplier),
    notes = COALESCE(?, notes)
    WHERE id = ?`
  ).run(item ?? null, qty ?? null, unit ?? null, unit_cost ?? null, supplier ?? null, notes ?? null, req.params.id)
  res.json(db.prepare('SELECT * FROM hardware WHERE id = ?').get(req.params.id))
})

router.delete('/hardware/:id', (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM hardware WHERE id = ?').get(req.params.id) as Row | undefined
  if (!existing) return res.status(404).json({ error: 'not found' })
  if (existing.from_drawing === 1) {
    return res.status(409).json({ error: followsDrawing(existing, "this line can't be deleted by hand") })
  }
  db.prepare('DELETE FROM hardware WHERE id = ?').run(req.params.id)
  res.status(204).send()
})

export default router
