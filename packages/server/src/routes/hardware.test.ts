import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { openDb, getDb } from '../db.js'
import { applyOpsCommit, createModel, loadModel } from '../lib/modelService.js'
import hardwareRouter from './hardware.js'

// The job's hardware list over REST: a line the drawing wrote follows the drawing, so its count
// and name can't be edited or the line deleted by hand (the next commit would put them back);
// its unit cost, supplier and notes can, and they last. Over a real temp-dir SQLite and a real
// (ephemeral-port) express app.

const JOB = 'job_HWROUTESJB'
let server: Server
let base: string

beforeAll(async () => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-hardware-routes-')))
  getDb().prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Hardware job', 'lead')").run(JOB)
  const app = express()
  app.use(express.json())
  app.use('/api', hardwareRouter)
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()) })
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
})

afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()) }))

const call = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

const SLAB = {
  id: 'brd_SLABSLABSL', name: 'Slab', dims: { l: 30, w: 20, t: 0.75 }, species: 'spc_red_oak',
  transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
}
const EDGE = { name: 'Edge pull', kind: 'edge_pull', size: [3.5, 1, 0.125] }

// A model "Pantry door" in the job with one edge pull: its line, and the model's id.
function drawingLine(): { modelId: string; lineId: string } {
  const { row } = createModel('Pantry door', JOB)
  const out = applyOpsCommit(row.id, 0, [
    { op: 'add_board', board: SLAB },
    {
      op: 'add_hardware',
      placement: { id: 'hwp_edge', type: EDGE, on: SLAB.id, face: 'front', u: { from: 'min', dist: 5 }, v: { from: 'min', dist: 10 } },
    },
  ])!
  expect(out.result.errors).toEqual([])
  const line = getDb().prepare('SELECT id FROM hardware WHERE model_id = ? AND from_drawing = 1').get(row.id) as { id: string }
  return { modelId: row.id, lineId: line.id }
}

const lineOf = (modelId: string) =>
  getDb().prepare('SELECT item, qty, unit, unit_cost, supplier, notes FROM hardware WHERE model_id = ? AND from_drawing = 1').all(modelId)

describe('a line from the drawing', () => {
  it('refuses a delete, and says where to change it', async () => {
    const { modelId, lineId } = drawingLine()
    const r = await call('DELETE', `/hardware/${lineId}`)
    expect(r.status).toBe(409)
    expect(r.body.error).toContain('follows the drawing of Pantry door')
    expect(r.body.error).toContain('change the hardware on the part')
    expect(lineOf(modelId)).toHaveLength(1)
  })

  it('refuses a new count, name or unit', async () => {
    const { modelId, lineId } = drawingLine()
    for (const patch of [{ qty: 5 }, { item: 'Brass edge pull' }, { unit: 'pair' }, { qty: 2, unit_cost: 4 }]) {
      const r = await call('PATCH', `/hardware/${lineId}`, patch)
      expect(r.status, JSON.stringify(patch)).toBe(409)
      expect(r.body.error).toContain('follows the drawing of Pantry door')
      expect(r.body.error).toContain('change the hardware on the part')
    }
    const all = await call('PATCH', `/hardware/${lineId}`, { item: 'Pulls', qty: 3, unit: 'set' })
    expect(all.body.error).toContain("its name, count and unit can't be changed by hand")
    expect(lineOf(modelId)).toEqual([{ item: 'Edge pull', qty: 1, unit: 'ea', unit_cost: null, supplier: null, notes: null }])
  })

  it('takes a cost, supplier and notes, and they last through the next commit', async () => {
    const { modelId, lineId } = drawingLine()
    // the row sent back whole, with the same name and count, is fine
    const r = await call('PATCH', `/hardware/${lineId}`, { item: 'Edge pull', qty: 1, unit: 'ea', unit_cost: 6.5, supplier: 'Lee Valley', notes: 'oil-rubbed' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ unit_cost: 6.5, supplier: 'Lee Valley', notes: 'oil-rubbed' })

    const rev = loadModel(modelId)!.rev
    expect(applyOpsCommit(modelId, rev, [{ op: 'update_board', id: SLAB.id, patch: { name: 'Door slab' } }])!.result.ok).toBe(true)
    expect(lineOf(modelId)).toEqual([{ item: 'Edge pull', qty: 1, unit: 'ea', unit_cost: 6.5, supplier: 'Lee Valley', notes: 'oil-rubbed' }])
  })
})

describe('a line entered by hand', () => {
  it('can still be changed and deleted', async () => {
    const made = await call('POST', `/jobs/${JOB}/hardware`, { item: 'Brass hinges', qty: 3, unit: 'pair' })
    expect(made.status).toBe(201)
    const patched = await call('PATCH', `/hardware/${made.body.id}`, { qty: 4, item: 'Brass butt hinges' })
    expect(patched.status).toBe(200)
    expect(patched.body).toMatchObject({ qty: 4, item: 'Brass butt hinges' })
    expect((await call('DELETE', `/hardware/${made.body.id}`)).status).toBe(204)
  })
})
