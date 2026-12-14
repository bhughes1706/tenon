import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { openDb, getDb } from '../db.js'
import { applyOpsCommit, createModel, deleteModel, loadModel, updateModelMeta } from './modelService.js'
import { syncDrawingHardware } from './hardwareSync.js'

// The job's hardware list follows the drawing: every commit rewrites the model's from_drawing rows.
// Integration tests over a real temp-dir SQLite (migrations included).

const JOB_A = 'job_AAAAAAAAAA'
const JOB_B = 'job_BBBBBBBBBB'

const SLAB = {
  id: 'brd_SLABSLABSL',
  name: 'Slab door',
  dims: { l: 30, w: 20, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
}

const FLUSH = { name: 'Flush pull', kind: 'flush_pull', size: [2, 2, 0.125], unit_cost: 12.5, supplier: 'Rockler' }
const FLUSH_LATER = { ...FLUSH, unit_cost: 99, supplier: 'Elsewhere' } // same item, a different price: the first one wins
const EDGE = { name: 'Edge pull', kind: 'edge_pull', size: [1, 3, 0.5] }

const pull = (id: string, type: Record<string, unknown>, dist: number) => ({
  op: 'add_hardware',
  placement: { id, type, on: SLAB.id, face: 'front', u: { from: 'min', dist }, v: { from: 'min', dist: 10 } },
})

beforeAll(() => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-hardwaresync-')))
  const db = getDb()
  db.prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Job A', 'lead')").run(JOB_A)
  db.prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Job B', 'lead')").run(JOB_B)
})

// A model in job A with a slab, committed at rev 1.
function modelInJob(jobId: string | null = JOB_A) {
  const { row } = createModel('Door', jobId)
  const out = applyOpsCommit(row.id, 0, [{ op: 'add_board', board: SLAB }])!
  expect(out.result.errors).toEqual([])
  return row.id
}

const commit = (id: string, ops: unknown[]) => {
  const rev = loadModel(id)!.rev
  const out = applyOpsCommit(id, rev, ops)!
  expect(out.result.errors).toEqual([])
  return out
}

const lines = (modelId: string) =>
  getDb()
    .prepare('SELECT item, qty, unit, unit_cost, supplier, job_id, from_drawing FROM hardware WHERE model_id = ? ORDER BY rowid')
    .all(modelId) as Array<{ item: string; qty: number; unit: string; unit_cost: number | null; supplier: string | null; job_id: string; from_drawing: number }>

const handEntered = (modelId: string, jobId: string) =>
  getDb()
    .prepare("INSERT INTO hardware (id, job_id, model_id, item, qty, unit) VALUES (?, ?, ?, 'Brass hinges', 3, 'pair')")
    .run(`hdw_${modelId.slice(4)}`, jobId, modelId)

describe('hardware lines follow the drawing', () => {
  it('two flush pulls and one edge pull give rows qty 2 and qty 1, from the drawing', () => {
    const id = modelInJob()
    commit(id, [pull('hwp_one', FLUSH, 5), pull('hwp_two', FLUSH_LATER, 15), pull('hwp_edge', EDGE, 25)])
    expect(lines(id)).toEqual([
      { item: 'Flush pull', qty: 2, unit: 'ea', unit_cost: 12.5, supplier: 'Rockler', job_id: JOB_A, from_drawing: 1 },
      { item: 'Edge pull', qty: 1, unit: 'ea', unit_cost: null, supplier: null, job_id: JOB_A, from_drawing: 1 },
    ])
  })

  it('removing one pull gives qty 1, and removing them all removes the row', () => {
    const id = modelInJob()
    commit(id, [pull('hwp_one', FLUSH, 5), pull('hwp_two', FLUSH, 15)])
    expect(lines(id).map((l) => [l.item, l.qty])).toEqual([['Flush pull', 2]])
    commit(id, [{ op: 'remove_hardware', id: 'hwp_two' }])
    expect(lines(id).map((l) => [l.item, l.qty])).toEqual([['Flush pull', 1]])
    commit(id, [{ op: 'remove_hardware', id: 'hwp_one' }])
    expect(lines(id)).toEqual([])
  })

  it('does not double the rows when other ops commit, and takes a changed price', () => {
    const id = modelInJob()
    commit(id, [pull('hwp_one', FLUSH, 5)])
    commit(id, [{ op: 'update_board', id: SLAB.id, patch: { name: 'Slab' } }])
    commit(id, [{ op: 'update_hardware', id: 'hwp_one', patch: { type: { ...FLUSH, unit_cost: 20 } } }])
    expect(lines(id).map((l) => [l.item, l.qty, l.unit_cost])).toEqual([['Flush pull', 1, 20]])
  })

  it('keeps the same name apart when the kind differs', () => {
    const id = modelInJob()
    commit(id, [pull('hwp_a', { ...FLUSH, name: 'Pull', kind: 'flush_pull' }, 5), pull('hwp_b', { ...FLUSH, name: 'Pull', kind: 'bar_pull' }, 15)])
    expect(lines(id).map((l) => [l.item, l.qty])).toEqual([['Pull', 1], ['Pull', 1]])
  })

  it('leaves a hand-entered row alone', () => {
    const id = modelInJob()
    handEntered(id, JOB_A)
    commit(id, [pull('hwp_one', FLUSH, 5)])
    commit(id, [{ op: 'remove_hardware', id: 'hwp_one' }])
    expect(lines(id)).toEqual([{ item: 'Brass hinges', qty: 3, unit: 'pair', unit_cost: null, supplier: null, job_id: JOB_A, from_drawing: 0 }])
  })

  it('moves the drawing rows with the model to another job, and drops them when it leaves every job', () => {
    const id = modelInJob()
    handEntered(id, JOB_A)
    commit(id, [pull('hwp_one', FLUSH, 5), pull('hwp_edge', EDGE, 25)])

    expect(updateModelMeta(id, { job_id: JOB_B }).ok).toBe(true)
    const moved = lines(id)
    expect(moved.filter((l) => l.from_drawing === 1).map((l) => [l.item, l.qty, l.job_id])).toEqual([
      ['Flush pull', 1, JOB_B],
      ['Edge pull', 1, JOB_B],
    ])
    // the hand-entered row stays where Brian put it
    expect(moved.filter((l) => l.from_drawing === 0).map((l) => [l.item, l.job_id])).toEqual([['Brass hinges', JOB_A]])
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM hardware WHERE job_id = ? AND from_drawing = 1 AND model_id = ?").get(JOB_A, id)).toEqual({ n: 0 })

    // a rename alone changes nothing
    updateModelMeta(id, { name: 'Renamed' })
    expect(lines(id).filter((l) => l.from_drawing === 1)).toHaveLength(2)

    expect(updateModelMeta(id, { job_id: null }).ok).toBe(true)
    expect(lines(id).map((l) => l.item)).toEqual(['Brass hinges'])
  })

  it('writes the rows when a model that already has hardware is put in a job', () => {
    const id = modelInJob(null)
    commit(id, [pull('hwp_one', FLUSH, 5)])
    expect(lines(id)).toEqual([]) // no job, no list to put it on
    updateModelMeta(id, { job_id: JOB_A })
    expect(lines(id).map((l) => [l.item, l.qty, l.job_id])).toEqual([['Flush pull', 1, JOB_A]])
  })

  it('deletes a model’s drawing rows with it, and keeps the hand-entered one, detached', () => {
    const id = modelInJob()
    handEntered(id, JOB_A)
    commit(id, [pull('hwp_one', FLUSH, 5)])
    expect(lines(id)).toHaveLength(2)

    expect(deleteModel(id)).toBe(true)
    const db = getDb()
    expect(lines(id)).toEqual([])
    expect(db.prepare('SELECT COUNT(*) AS n FROM hardware WHERE from_drawing = 1 AND item = ? AND job_id = ? AND model_id IS NULL').get('Flush pull', JOB_A)).toEqual({ n: 0 })
    const kept = db.prepare("SELECT item, model_id, job_id FROM hardware WHERE id = ?").get(`hdw_${id.slice(4)}`)
    expect(kept).toEqual({ item: 'Brass hinges', model_id: null, job_id: JOB_A })
  })

  it('can be run again at any time and gives the same rows', () => {
    const id = modelInJob()
    commit(id, [pull('hwp_one', FLUSH, 5), pull('hwp_two', FLUSH, 15)])
    const before = lines(id)
    syncDrawingHardware(getDb(), id)
    syncDrawingHardware(getDb(), id)
    expect(lines(id)).toEqual(before)
    // an unknown model is nothing to do
    expect(() => syncDrawingHardware(getDb(), 'mdl_ZZZZZZZZZZ')).not.toThrow()
  })

  it('a refused batch leaves the list alone', () => {
    const id = modelInJob()
    commit(id, [pull('hwp_one', FLUSH, 5)])
    const out = applyOpsCommit(id, loadModel(id)!.rev, [pull('hwp_bad', FLUSH, 5), { op: 'remove_hardware', id: 'hwp_missing' }])!
    expect(out.result.ok).toBe(false)
    expect(lines(id).map((l) => [l.item, l.qty])).toEqual([['Flush pull', 1]])
  })
})
