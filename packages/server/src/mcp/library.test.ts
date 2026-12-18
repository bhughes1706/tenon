import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import pino from 'pino'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { openDb, getDb } from '../db.js'
import { seedStarterLibrary, listLibrary } from '../lib/library.js'
import { loadModel } from '../lib/modelService.js'
import { handleMcpRequest } from './server.js'

// The library's connector tools, called the way the connector calls them: JSON-RPC tools/call
// over the real /mcp handler (stateless, one server per request) on an ephemeral port.

const JOB = 'job_MCPLIBRARY'
let server: Server
let url: string
let nextId = 1

beforeAll(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-library-mcp-'))
  openDb(dataDir)
  getDb().prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Mcp job', 'lead')").run(JOB)
  seedStarterLibrary()
  const auditLog = pino({ level: 'silent' })
  const app = express()
  app.use(express.json())
  app.use('/mcp', (req, res, next) => { handleMcpRequest(req, res, auditLog, dataDir).catch(next) })
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()) })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`
})

afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()) }))

// One tools/call; the reply is a single JSON-RPC message in an SSE frame. Returns the parsed text
// of the tool's first content block and whether the tool reported isError.
async function rpc(method: string, params: Record<string, unknown>): Promise<{ result?: any; error?: { message: string } }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  })
  const raw = await res.text()
  const data = raw.split('\n').find((l) => l.startsWith('data: '))?.slice(6) ?? raw
  return JSON.parse(data)
}

async function tool(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; body: any }> {
  const message = await rpc('tools/call', { name, arguments: args })
  if (!message.result) throw new Error(`tool ${name} failed at the protocol level: ${message.error?.message}`)
  const text = message.result.content[0].text
  let body: unknown
  try { body = JSON.parse(text) } catch { body = text }
  return { isError: message.result.isError === true, body }
}

describe('the library tools', () => {
  it('are listed with their input schemas, so the connector can show them', async () => {
    const { result } = await rpc('tools/list', {})
    const byName = new Map<string, any>(result.tools.map((t: { name: string }) => [t.name, t]))
    for (const name of ['list_library', 'get_library_item', 'save_to_library']) expect(byName.has(name)).toBe(true)
    expect(Object.keys(byName.get('save_to_library').inputSchema.properties).sort()).toEqual(
      ['block_id', 'hardware_type', 'model_id', 'name', 'replace_id', 'shelf'],
    )
    expect(byName.get('save_to_library').inputSchema.properties.shelf.enum).toEqual(
      ['doors', 'cases', 'drawers', 'parts', 'hardware'],
    )
    expect(Object.keys(byName.get('create_model').inputSchema.properties)).toContain('from_library_id')
  })

  it('list_library lists a shelf, and get_library_item reads one with its doc', async () => {
    const doors = await tool('list_library', { shelf: 'doors' })
    expect(doors.isError).toBe(false)
    expect(doors.body.map((i: { name: string }) => i.name)).toEqual(['Three-panel door', 'Shaker cabinet door', 'Two panels side by side', 'Four-panel door', 'Five-panel door', 'Six-panel door', 'Two over one', 'Glass over panel', 'Slab door'])

    const item = await tool('get_library_item', { id: doors.body[0].id })
    expect(item.body.doc.piece.size).toEqual([42, 80, 1.75])

    const missing = await tool('get_library_item', { id: 'lib_ZZZZZZZZZZ' })
    expect(missing.isError).toBe(true)
    expect(missing.body.error).toContain('list_library')
  })

  it('create_model with from_library_id makes the job’s own copy; a hardware item is refused', async () => {
    const lib = listLibrary('doors')[0]
    const made = await tool('create_model', { name: 'Pocket door', job_id: JOB, from_library_id: lib.id })
    expect(made.isError).toBe(false)
    expect(made.body.job_id).toBe(JOB)
    expect(loadModel(made.body.id)?.piece?.from).toEqual({ library_id: lib.id, name: 'Three-panel door' })

    const hw = await tool('create_model', { name: 'Nope', from_library_id: listLibrary('hardware')[0].id })
    expect(hw.isError).toBe(true)
    expect(hw.body.error).toContain('add it to a part with add_hardware')

    expect((await tool('create_model', { name: 'Nope', job_id: 'job_ZZZZZZZZZZ' })).isError).toBe(true)
    // Without a library item: an empty model, as before.
    const plain = await tool('create_model', { name: 'Plain' })
    expect(plain.isError).toBe(false)
    expect(loadModel(plain.body.id)?.boards).toEqual([])
  })

  it('save_to_library saves a piece and a hardware type, and teaches when it is asked wrongly', async () => {
    const lib = listLibrary('doors')[2]
    const made = await tool('create_model', { name: 'Slab to keep', from_library_id: lib.id })
    const saved = await tool('save_to_library', { shelf: 'doors', name: 'My slab', model_id: made.body.id })
    expect(saved.isError).toBe(false)
    expect(saved.body.id).toMatch(/^lib_/)
    expect(saved.body.doc.rev).toBe(0)

    const knob = await tool('save_to_library', {
      shelf: 'hardware', name: 'Glass knob', hardware_type: { name: 'Glass knob', kind: 'knob', size: [1.5, 1.5, 1] },
    })
    expect(knob.isError).toBe(false)
    expect(knob.body.doc.unit_cost).toBeNull()

    const replaced = await tool('save_to_library', {
      shelf: 'doors', name: 'My slab', model_id: made.body.id, replace_id: saved.body.id,
    })
    expect(replaced.body.id).toBe(saved.body.id)

    const both = await tool('save_to_library', {
      shelf: 'doors', name: 'x', model_id: made.body.id, hardware_type: { name: 'k', kind: 'knob', size: [1, 1, 1] },
    })
    expect(both.isError).toBe(true)
    expect(both.body.error).toContain('exactly one of model_id or hardware_type')
    expect((await tool('save_to_library', { shelf: 'doors', name: 'x' })).isError).toBe(true)
  })
})
