import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { openDb, getDb } from '../db.js'
import { seedStarterLibrary, listLibrary } from '../lib/library.js'
import { setHowIBuild } from '../lib/howIBuild.js'
import { listModels, loadModel } from '../lib/modelService.js'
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
    expect((await call('GET', '/library')).body).toHaveLength(24)
    expect((await call('GET', '/library?shelf=hardware')).body[0].hardware_type.kind).toBe('pocket_hanger')
  })

  it('lists the Cases shelf, and every item carries its starter_key', async () => {
    const cases = await call('GET', '/library?shelf=cases')
    expect(cases.status).toBe(200)
    expect(cases.body.map((i: { starter_key: string }) => i.starter_key)).toEqual([
      'base_drawer_door', 'base_drawers_pair', 'drawer_bank', 'sink_base', 'wall_pair',
    ])
    expect(cases.body[0].doc).toBeUndefined()
    const all = (await call('GET', '/library')).body as { shelf: string; starter_key: string | null; hardware_type?: { what: string; hinge: { overlays: number[] } } }[]
    expect(all.every((i) => i.starter_key !== undefined)).toBe(true)
    expect(all.filter((i) => i.starter_key === null)).toEqual([]) // every one on a fresh shelf is a starter
    expect(all.find((i) => i.starter_key === 'hinge_inset')!.hardware_type).toMatchObject({ what: 'hinge', hinge: { overlays: [0] } })
    // A saved item has none.
    const mine = await call('POST', '/library', { shelf: 'hardware', name: 'Mine', hardware_type: { name: 'Mine', kind: 'knob', size: [1, 1, 1] } })
    expect(mine.body.starter_key).toBeNull()
    expect((await call('GET', `/library/${mine.body.id}`)).body.starter_key).toBeNull()
    expect((await call('DELETE', `/library/${mine.body.id}`)).status).toBe(204)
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

// ── The Hardware page's routes, and saving out of a cabinet (build 2a, Task 15) ──

const starter = (key: string) => listLibrary('hardware').find((i) => i.starter_key === key)!

describe('PUT /api/library/:id/hardware', () => {
  it('editing a hardware entry changes it, and no model', async () => {
    const sideMount = starter('slide_side_full')
    const cabinet = await call('POST', '/models', {
      name: 'Bank', job_id: JOB, from_library_id: listLibrary('cases').find((i) => i.starter_key === 'drawer_bank')!.id,
    })
    const modelBefore = JSON.stringify(loadModel(cabinet.body.id))
    const slide = (sideMount.hardware_type as { slide: object }).slide

    const r = await call('PUT', `/library/${sideMount.id}/hardware`, { hardware_type: { slide: { ...slide, side_clear: 0.4375 } } })
    expect(r.status).toBe(200)
    expect(r.body.id).toBe(sideMount.id)
    expect(r.body.doc.slide.side_clear).toBe(0.4375)
    expect(r.body.doc.slide.lengths).toEqual([10, 12, 14, 16, 18, 20, 22, 24])
    expect(r.body.starter_key).toBe('slide_side_full')
    expect((await call('GET', `/library/${sideMount.id}`)).body.doc.slide.side_clear).toBe(0.4375)
    expect((await call('GET', '/library?shelf=hardware')).body.find((i: { id: string }) => i.id === sideMount.id).hardware_type.slide.side_clear).toBe(0.4375)
    expect(JSON.stringify(loadModel(cabinet.body.id))).toBe(modelBefore) // the model holds its own copy
  })

  it('400s with the schema’s words, 400s a non-hardware item, 404s an unknown one', async () => {
    const knob = starter('knob')
    const bad = await call('PUT', `/library/${knob.id}/hardware`, { hardware_type: { size: [1, 0, 1] } })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toContain('hardware_type.size')
    expect((await call('PUT', `/library/${knob.id}/hardware`, { hardware_type: { colour: 'red' } })).status).toBe(400)
    expect((await call('PUT', `/library/${knob.id}/hardware`, {})).body.error).toMatch(/hardware_type must be an object/)
    expect((await call('GET', `/library/${knob.id}`)).body.doc.size).toEqual([1.25, 1.25, 1.125]) // unchanged

    const door = listLibrary('doors')[0]
    const notHardware = await call('PUT', `/library/${door.id}/hardware`, { hardware_type: { name: 'x' } })
    expect(notHardware.status).toBe(400)
    expect(notHardware.body.error).toBe('Only a hardware entry can be changed this way.')
    expect((await call('PUT', '/library/lib_ZZZZZZZZZZ/hardware', { hardware_type: { name: 'x' } })).status).toBe(404)
  })
})

describe('POST /api/library/:id/copy', () => {
  it('copies a hardware entry as a new one of his own (201)', async () => {
    const under = starter('slide_under')
    const r = await call('POST', `/library/${under.id}/copy`, { name: 'Undermount, the other maker' })
    expect(r.status).toBe(201)
    expect(r.body.id).not.toBe(under.id)
    expect(r.body.name).toBe('Undermount, the other maker')
    expect(r.body.starter_key).toBeNull()
    expect(r.body.doc).toMatchObject({ name: 'Undermount, the other maker', key: null, what: 'slide', kind: 'under_slide' })
    expect(r.body.doc.slide).toEqual(under.hardware_type!.slide)
    expect(listLibrary('hardware').filter((i) => i.starter_key === 'slide_under')).toHaveLength(1)
    expect((await call('DELETE', `/library/${r.body.id}`)).status).toBe(204)
  })

  it('400s no name or an item that is not hardware, 404s an unknown one', async () => {
    const under = starter('slide_under')
    expect((await call('POST', `/library/${under.id}/copy`, {})).status).toBe(400)
    const door = await call('POST', `/library/${listLibrary('doors')[0].id}/copy`, { name: 'x' })
    expect(door.status).toBe(400)
    expect(door.body.error).toBe('Only a hardware entry can be copied.')
    expect((await call('POST', '/library/lib_ZZZZZZZZZZ/copy', { name: 'x' })).status).toBe(404)
  })
})

describe('POST /api/library from a cabinet', () => {
  const cabinet = async (key: string) => {
    const r = await call('POST', '/models', { name: key, job_id: JOB, from_library_id: listLibrary('cases').find((i) => i.starter_key === key)!.id })
    return r.body.id as string
  }

  it('saves a door out of a cabinet, on its own, with block_id', async () => {
    const id = await cabinet('base_drawer_door')
    const door = loadModel(id)!.blocks.find((b) => b.type === 'frame' && b.use === 'door')!
    const r = await call('POST', '/library', { shelf: 'doors', name: 'Cabinet door', model_id: id, block_id: door.id })
    expect(r.status).toBe(201)
    expect(r.body.shelf).toBe('doors')
    expect(r.body.doc.blocks).toHaveLength(1)
    expect(r.body.doc.blocks[0].parent).toBeNull()
    expect(r.body.doc.name).toBe('Cabinet door')

    expect((await call('POST', '/library', { shelf: 'doors', name: 'x', model_id: id, block_id: 'blk_ZZZZZZZZZZ' })).body.error).toBe('That piece has no door blk_ZZZZZZZZZZ.')
    expect((await call('POST', '/library', { shelf: 'doors', name: 'x', model_id: id, block_id: 7 })).body.error).toContain('block_id must be a string')
  })

  it('a cabinet saves to Cases and not to Doors', async () => {
    const id = await cabinet('wall_pair')
    const refused = await call('POST', '/library', { shelf: 'doors', name: 'My wall cabinet', model_id: id })
    expect(refused.status).toBe(400)
    expect(refused.body.error).toBe('That piece is a cabinet: save it to the Cases shelf, or save one of its doors.')
    const saved = await call('POST', '/library', { shelf: 'cases', name: 'My wall cabinet', model_id: id })
    expect(saved.status).toBe(201)
    expect(saved.body.starter_key).toBeNull()

    const door = await call('POST', '/models', { name: 'A slab', job_id: JOB, from_library_id: listLibrary('doors').find((i) => i.name === 'Slab door')!.id })
    const notACabinet = await call('POST', '/library', { shelf: 'cases', name: 'Not one', model_id: door.body.id })
    expect(notACabinet.status).toBe(400)
    expect(notACabinet.body.error).toBe('Only a cabinet goes on the Cases shelf.')

    // Saved over, an item keeps its id, loses any key.
    const over = await call('POST', '/library', { shelf: 'cases', name: 'My wall cabinet', model_id: id, replace_id: saved.body.id })
    expect(over.status).toBe(200)
    expect(over.body.id).toBe(saved.body.id)
  })

  it('a starter How I build makes impossible is a 400 in the engine’s words, and no model is made', async () => {
    const lib = listLibrary('cases').find((i) => i.starter_key === 'drawer_bank')!
    const models = listModels().length
    setHowIBuild({ cases: { stock_t: 9 } }) // sides so thick the back has no room between them
    try {
      const r = await call('POST', '/models', { name: 'Impossible', job_id: JOB, from_library_id: lib.id })
      expect(r.status).toBe(400)
      expect(r.body.error).toMatch(/^"Drawer bank, four drawers" can't be built with How I build as it is: Back has no room between /)
      expect(r.body.error).not.toMatch(/RULE_|Fix that step|core\/src/)
      expect(listModels()).toHaveLength(models)
    } finally {
      getDb().prepare("DELETE FROM settings WHERE key = 'how_i_build'").run()
    }
    expect((await call('POST', '/models', { name: 'Possible', job_id: JOB, from_library_id: lib.id })).status).toBe(201)
  })

  it('starts a cabinet from the shelf as a model (the starter is built fresh)', async () => {
    const lib = listLibrary('cases').find((i) => i.starter_key === 'sink_base')!
    const r = await call('POST', '/models', { name: 'Sink', job_id: JOB, from_library_id: lib.id })
    expect(r.status).toBe(201)
    expect(loadModel(r.body.id)?.piece?.from).toEqual({ library_id: lib.id, name: 'Sink base, fixed front over a pair' })
  })
})
