import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { openDb, getDb } from '../db.js'
import { seedStarterLibrary, listLibrary } from '../lib/library.js'
import { loadModel } from '../lib/modelService.js'
import libraryRouter from './library.js'
import modelsRouter from './models.js'

// The REST face of the library: statuses and teaching error strings, over a real temp-dir
// SQLite and a real (ephemeral-port) express app.

const JOB = 'job_ROUTESJOB'
let server: Server
let base: string

beforeAll(async () => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-library-routes-')))
  getDb().prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Routes job', 'lead')").run(JOB)
  seedStarterLibrary()
  const app = express()
  app.use(express.json())
  app.use('/api/library', libraryRouter)
  app.use('/api/models', modelsRouter)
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

describe('/api/library', () => {
  it('lists a shelf, and every shelf', async () => {
    const doors = await call('GET', '/library?shelf=doors')
    expect(doors.status).toBe(200)
    expect(doors.body.map((i: { name: string }) => i.name)).toEqual(['Three-panel door', 'Shaker cabinet door', 'Two panels side by side', 'Four-panel door', 'Five-panel door', 'Six-panel door', 'Two over one', 'Glass over panel', 'Slab door'])
    expect(doors.body[0].doc).toBeUndefined()
    expect((await call('GET', '/library')).body).toHaveLength(19)
    expect((await call('GET', '/library?shelf=hardware')).body[0].hardware_type.kind).toBe('pocket_hanger')
  })

  it('400s an unknown shelf, naming the shelves', async () => {
    const r = await call('GET', '/library?shelf=attic')
    expect(r.status).toBe(400)
    expect(r.body.error).toContain('doors, cases, drawers, parts, hardware')
  })

  it('gets an item with its doc, or 404s', async () => {
    const id = listLibrary('doors')[0].id
    const r = await call('GET', `/library/${id}`)
    expect(r.status).toBe(200)
    expect(r.body.doc.boards.length).toBeGreaterThan(0)
    const missing = await call('GET', '/library/lib_ZZZZZZZZZZ')
    expect(missing.status).toBe(404)
    expect(missing.body.error).toContain('list_library')
  })

  it('saves a hardware type (201), replaces it (200), renames it, deletes it (204)', async () => {
    const type = { name: 'Brass knob', kind: 'knob', size: [1, 1, 1] }
    const made = await call('POST', '/library', { shelf: 'hardware', name: 'Brass knob', hardware_type: type })
    expect(made.status).toBe(201)
    expect(made.body.id).toMatch(/^lib_/)

    const bigger = { ...type, size: [1.5, 1.5, 1] }
    const replaced = await call('POST', '/library', {
      shelf: 'hardware', name: 'Brass knob', hardware_type: bigger, replace_id: made.body.id,
    })
    expect(replaced.status).toBe(200)
    expect(replaced.body.id).toBe(made.body.id)
    expect(replaced.body.doc.size).toEqual([1.5, 1.5, 1])

    const renamed = await call('PATCH', `/library/${made.body.id}`, { name: 'Big brass knob' })
    expect(renamed.status).toBe(200)
    expect(renamed.body.name).toBe('Big brass knob')
    expect((await call('PATCH', `/library/${made.body.id}`, {})).status).toBe(400)
    expect((await call('PATCH', '/library/lib_ZZZZZZZZZZ', { name: 'x' })).status).toBe(404)

    expect((await call('DELETE', `/library/${made.body.id}`)).status).toBe(204)
    expect((await call('DELETE', `/library/${made.body.id}`)).status).toBe(404)
  })

  it('400s a save with the wrong sources, a bad type or a non-string id', async () => {
    const both = await call('POST', '/library', {
      shelf: 'doors', name: 'x', model_id: 'mdl_x', hardware_type: { name: 'k', kind: 'knob', size: [1, 1, 1] },
    })
    expect(both.status).toBe(400)
    expect(both.body.error).toContain('exactly one of model_id or hardware_type')
    expect((await call('POST', '/library', { shelf: 'doors', name: 'x' })).status).toBe(400)
    expect((await call('POST', '/library', { name: 'x', model_id: 'mdl_x' })).body.error).toContain('shelf must be one of')
    expect((await call('POST', '/library', { shelf: 'doors', name: 'x', model_id: 7 })).body.error).toContain('model_id must be a string')
    const bad = await call('POST', '/library', { shelf: 'hardware', name: 'x', hardware_type: { name: 'x', kind: 'Sprocket', size: [1, 1, 1] } })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toContain('hardware_type.kind')
    expect((await call('POST', '/library', { shelf: 'doors', name: 'x', model_id: 'mdl_ZZZZZZZZZZ' })).status).toBe(404)
  })
})

describe('POST /api/models from_library_id', () => {
  it('makes a new piece in the job from a shelf door', async () => {
    const lib = listLibrary('doors').find((i) => i.name === 'Shaker cabinet door')!
    const r = await call('POST', '/models', { name: 'Kitchen door', job_id: JOB, from_library_id: lib.id })
    expect(r.status).toBe(201)
    expect(r.body.job_id).toBe(JOB)
    expect(loadModel(r.body.id)?.piece?.from).toEqual({ library_id: lib.id, name: 'Shaker cabinet door' })
  })

  it('refuses a hardware item (400), an unknown item (404), an unknown job (400)', async () => {
    const hw = listLibrary('hardware')[0]
    const refused = await call('POST', '/models', { name: 'x', from_library_id: hw.id })
    expect(refused.status).toBe(400)
    expect(refused.body.error).toContain('is a hardware type, not a piece; add it to a part with add_hardware')
    expect((await call('POST', '/models', { name: 'x', from_library_id: 'lib_ZZZZZZZZZZ' })).status).toBe(404)
    const lib = listLibrary('doors')[0]
    const noJob = await call('POST', '/models', { name: 'x', job_id: 'job_ZZZZZZZZZZ', from_library_id: lib.id })
    expect(noJob.status).toBe(400)
    expect(noJob.body.error).toContain('unknown job_id')
    expect((await call('POST', '/models', { name: 'x', from_library_id: 7 })).status).toBe(400)
    expect((await call('POST', '/models', {})).status).toBe(400)
  })

  it('still makes an empty model without from_library_id', async () => {
    const r = await call('POST', '/models', { name: 'Empty one' })
    expect(r.status).toBe(201)
    expect(loadModel(r.body.id)?.boards).toEqual([])
  })
})
