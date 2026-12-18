import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import pino from 'pino'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { openDb, getDb } from '../db.js'
import { getLibraryItem, listLibrary, seedStarterLibrary } from '../lib/library.js'
import { applyOpsCommit, createModel, getCutlist, loadModel } from '../lib/modelService.js'
import { handleMcpRequest } from './server.js'
import { inOneBatch } from './cabinetTools.js'
import { getHowIBuild, setHowIBuild } from '../lib/howIBuild.js'
import {
  HardwareTypeSchema, applyOps, blockBoards, invertOps, isDoorBlock, isFaceFrame, isHinge, randomIds, setCabinetWood, setCaseBack, setCaseBase,
  setCaseJoint, setCaseTop, setDrawerFront, setDrawerJoint, setDrawerSlide, setFaceFrameJoint, validateOps,
} from '@tenon/core'
import type { Model } from '@tenon/core'

// The cabinet tools (build 2a, Task 16), called the way the connector calls them: JSON-RPC tools/call
// over the real /mcp handler (stateless, one server per request) on an ephemeral port.

// The batch apply_model_ops commits, read where it is handed on (spied on, never changed).
vi.mock('../lib/modelService.js', async (original) => {
  const real = await original<typeof import('../lib/modelService.js')>()
  return { ...real, applyOpsCommit: vi.fn(real.applyOpsCommit) }
})

let server: Server
let url: string
let nextId = 1

beforeAll(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-cabinet-mcp-'))
  openDb(dataDir)
  seedStarterLibrary({ info: () => {} })
  const auditLog = pino({ level: 'silent' })
  const app = express()
  app.use(express.json())
  app.use('/mcp', (req, res, next) => { handleMcpRequest(req, res, auditLog, dataDir).catch(next) })
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()) })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`
})

afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()) }))

// One tools/call; the reply is a single JSON-RPC message in an SSE frame.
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

// ── Cabinets to work on ──────────────────────────────────────────────────────

type Opening = {
  section_id: string
  block_id: string
  part_of: string
  where: string
  size_in: [number, number] | null
  holds: string
  fit?: string
  hinged?: string
  hinge?: string
  slide?: string
  attached?: string
  blocks?: string[]
  shelves?: number
  hinge_note?: string
}
type BlockOut = {
  block_id: string
  words: string
  type: string
  in: string | null
  size_in: [number, number, number] | null
  numbers: { name: string; label: string; value: number; source: string | null }[]
  choices?: Record<string, string>
}
type Cabinet = {
  model_id: string
  rev: number
  blocks: BlockOut[]
  openings: Opening[]
  splits: { section_id: string; block_id: string; part_of: string; where: string; dir: string; dividers: { divider_id: string; name: string | null }[]; sections: string[] }[]
  wood: string | null
  note?: string
}

const caseItem = (key: string): string => listLibrary('cases').find((i) => i.starter_key === key)!.id
const hardwareItem = (key: string): string => listLibrary('hardware').find((i) => i.starter_key === key)!.id
const doorItem = (name: string): string => listLibrary('doors').find((i) => i.name === name)!.id

// B18: an 18″ base cabinet, a drawer over a door hinged on the left.
const b18 = (): string => createModel('B18', null, caseItem('base_drawer_door')).row.id

async function cabinetOf(modelId: string): Promise<Cabinet> {
  const got = await tool('get_cabinet', { model_id: modelId })
  expect(got.isError).toBe(false)
  return got.body
}
const opening = (c: Cabinet, where: string, partOf = 'face frame'): Opening => {
  const found = c.openings.find((o) => o.where === where && o.part_of === partOf)
  if (!found) throw new Error(`no ${partOf} opening "${where}" in ${JSON.stringify(c.openings.map((o) => [o.part_of, o.where]))}`)
  return found
}
const blockOf = (c: Cabinet, type: string): BlockOut => c.blocks.find((b) => b.type === type)!

// One edit through a cabinet tool, at the model's rev now.
async function edit(modelId: string, name: string, args: Record<string, unknown>) {
  return tool(name, { model_id: modelId, expected_rev: loadModel(modelId)!.rev, ...args })
}

// What no refusal a person reads may hold: an op's name, its place in a batch, a rule's code.
const OP_WORDS = /\bops\[|\bRULE_|\b(set_block|set_number|set_piece_size|add_board|remove_board|set_placement|add_joint|remove_joint|set_links|remove_block|add_opening|remove_opening|add_hardware|update_hardware|remove_hardware)\b/
const inShopWords = (said: unknown): void => {
  const text = JSON.stringify(said)
  expect(text).not.toMatch(OP_WORDS)
  expect(text).not.toContain('NaN')
}

describe('the cabinet tools', () => {
  it('are listed with their input schemas', async () => {
    const { result } = await rpc('tools/list', {})
    const byName = new Map<string, any>(result.tools.map((t: { name: string }) => [t.name, t]))
    const props = (name: string) => Object.keys(byName.get(name).inputSchema.properties).sort()
    const edit = ['expected_rev', 'model_id']
    expect(props('get_cabinet')).toEqual(['model_id'])
    expect(props('fill_opening')).toEqual([...edit, 'hinged', 'holds', 'section_id'].sort())
    expect(byName.get('fill_opening').inputSchema.properties.holds.enum).toEqual(['open', 'door', 'pair', 'drawer', 'fixed'])
    expect(props('set_fit')).toEqual([...edit, 'fit', 'section_id'].sort())
    expect(props('set_hinged')).toEqual([...edit, 'section_id', 'side'].sort())
    expect(props('set_door_style')).toEqual([...edit, 'library_id', 'section_id'].sort())
    expect(props('set_drawer')).toEqual([...edit, 'attached', 'back_joint', 'front_joint', 'front_style', 'section_id', 'slide_library_id'].sort())
    expect(props('set_case')).toEqual([...edit, 'back', 'base', 'case_id', 'face_frame_joint', 'joint', 'top'].sort())
    expect(props('set_shelves')).toEqual([...edit, 'count', 'section_id'].sort())
    expect(byName.get('set_shelves').inputSchema.properties.count).toMatchObject({ type: 'integer', minimum: 0, maximum: 12 })
    expect(props('set_opening_size')).toEqual([...edit, 'section_id', 'size_in'].sort())
    expect(props('update_hardware_entry')).toEqual(['library_id', 'patch'])
    expect(props('copy_hardware_entry')).toEqual(['library_id', 'name'])
    expect(props('save_to_library')).toContain('block_id')
  })

  it('get_door_layout and How I build say what they cover', async () => {
    const { result } = await rpc('tools/list', {})
    const byName = new Map<string, any>(result.tools.map((t: { name: string }) => [t.name, t]))
    expect(byName.get('get_door_layout').description).toContain('door or cabinet')
    // Every How I build section is named, with its settings, cases and drawers among them.
    const read = byName.get('get_how_i_build').description as string
    for (const word of ['joints', 'doors', 'cases', 'drawers', 'cabinet_fit', 'ff_overhang', 'back_joint', 'slide']) expect(read, word).toContain(word)
    const set = byName.get('set_how_i_build').description as string
    for (const word of ['joints', 'doors', 'cases', 'drawers']) expect(set, word).toContain(word)
  })

  it('make a sink base', async () => {
    const made = await tool('create_model', { name: 'Sink base', from_library_id: caseItem('sink_base') })
    expect(made.isError).toBe(false)
    const cabinet = await cabinetOf(made.body.id)
    expect(cabinet).toMatchObject({ model_id: made.body.id, rev: 0 })

    // A fixed front over a pair of doors.
    const upper = opening(cabinet, 'upper section')
    const lower = opening(cabinet, 'lower section')
    expect(upper).toMatchObject({ holds: 'fixed', fit: 'overlay', size_in: [33, 5] })
    expect(upper.blocks).toHaveLength(1)
    expect(lower).toMatchObject({ holds: 'pair', fit: 'overlay', hinge: expect.any(String) })
    expect(lower.blocks).toHaveLength(2)
    expect(lower.size_in![1]).toBeGreaterThan(upper.size_in![1])

    // The blocks, each with its words, type, box and numbers: the case, the face frame, the fronts.
    expect(blockOf(cabinet, 'case')).toMatchObject({ words: 'Case', in: null, choices: { top: 'stretchers', back: 'inset', base: 'separate', joint: 'dado' } })
    expect(blockOf(cabinet, 'case').size_in).toEqual([35.5, 34.5, 23.25])
    expect(blockOf(cabinet, 'case').numbers.find((n) => n.name === 'ff_t')).toMatchObject({ label: 'Face frame thickness', value: 0.75 })
    const ff = blockOf(cabinet, 'face_frame')
    expect(ff).toMatchObject({ in: blockOf(cabinet, 'case').block_id, choices: { joint: 'pocket_screws' } })
    expect(ff.numbers.map((n) => n.name)).toContain('stile_w')
    const fixed = cabinet.blocks.find((b) => b.block_id === upper.blocks![0])!
    expect(fixed).toMatchObject({ words: 'Fixed front, upper', type: 'slab', in: ff.block_id })
    const [left, right] = lower.blocks!.map((id) => cabinet.blocks.find((b) => b.block_id === id)!)
    expect(left.words).toBe('Left door, lower')
    expect(right.words).toBe('Right door, lower')
    // The right door shares the left's numbers, so it owns none.
    expect(right.numbers).toEqual([])
    expect(left.numbers.map((n) => n.name)).toEqual(expect.arrayContaining(['overlay', 'pair_gap', 'door_t']))
    inShopWords(cabinet)

    // The case's interior is listed too.
    expect(opening(cabinet, 'whole case interior', 'case interior').holds).toBe('open')
  })

  it('get_cabinet on a piece with no cabinet says so, and an unknown model is an error', async () => {
    const plain = createModel('Plain').row.id
    const none = await tool('get_cabinet', { model_id: plain })
    expect(none.isError).toBe(false)
    expect(none.body.blocks).toEqual([])
    expect(none.body.note).toContain('no cabinet')
    const missing = await tool('get_cabinet', { model_id: 'mdl_ZZZZZZZZZZ' })
    expect(missing.isError).toBe(true)
    expect(missing.body.error).toContain('list_models')
  })

  it('fill an opening', async () => {
    const id = b18()
    const lower = opening(await cabinetOf(id), 'lower section')
    expect(lower.holds).toBe('door')

    const filled = await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'pair' })
    expect(filled.isError).toBe(false)
    expect(filled.body).toMatchObject({ ok: true, rev: 1 })
    const now = opening(await cabinetOf(id), 'lower section')
    expect(now).toMatchObject({ section_id: lower.section_id, holds: 'pair', fit: 'overlay' })
    expect(now.blocks).toHaveLength(2)
    expect(loadModel(id)!.rev).toBe(1)

    // Holding what it holds already is nothing to change.
    const same = await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'pair' })
    expect(same.body).toMatchObject({ ok: true, rev: 1, note: 'Nothing to change.' })
    // A stale rev is refused with the rev now, and nothing is made.
    const stale = await tool('fill_opening', { model_id: id, expected_rev: 0, section_id: lower.section_id, holds: 'drawer' })
    expect(stale.body).toMatchObject({ ok: false, rev: 1 })
    expect(stale.body.errors[0]).toContain('rev conflict')
    expect(opening(await cabinetOf(id), 'lower section').holds).toBe('pair')

    // A door hinged on the right, then nothing in it.
    expect((await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'door', hinged: 'right' })).body.ok).toBe(true)
    expect(opening(await cabinetOf(id), 'lower section')).toMatchObject({ holds: 'door', hinged: 'right' })
    expect((await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'open' })).body.ok).toBe(true)
    expect(opening(await cabinetOf(id), 'lower section').holds).toBe('open')

    // A drawer needs How I build's slide to have its figures: one with none is told so, and nothing is made.
    const bare = await tool('copy_hardware_entry', { library_id: hardwareItem('slide_under'), name: 'A slide with no figures' })
    await tool('update_hardware_entry', { library_id: bare.body.id, patch: { slide: null } })
    setHowIBuild({ drawers: { slide: bare.body.id } })
    try {
      const rev = loadModel(id)!.rev
      const none = await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'drawer' })
      expect(none.body.ok).toBe(false)
      expect(none.body.errors[0]).toContain('no slide figures')
      expect(loadModel(id)!.rev).toBe(rev)
    } finally {
      setHowIBuild({ drawers: { slide: null } })
    }

    // hinged is for a door only.
    const odd = await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'pair', hinged: 'left' })
    expect(odd.body.ok).toBe(false)
    inShopWords(odd.body)
    expect(odd.body.errors[0]).toContain('door')
  })

  it('an id no face frame or case has is refused, pointing to get_cabinet', async () => {
    const id = b18()
    const calls: [string, Record<string, unknown>][] = [
      ['fill_opening', { section_id: 'sec_ZZZZZZZZZZ', holds: 'door' }],
      ['set_fit', { section_id: 'sec_ZZZZZZZZZZ', fit: 'inset' }],
      ['set_hinged', { section_id: 'sec_ZZZZZZZZZZ', side: 'right' }],
      ['set_door_style', { section_id: 'sec_ZZZZZZZZZZ', library_id: doorItem('Slab door') }],
      ['set_drawer', { section_id: 'sec_ZZZZZZZZZZ', front_joint: 'through' }],
      ['set_shelves', { section_id: 'sec_ZZZZZZZZZZ', count: 2 }],
      ['set_opening_size', { section_id: 'sec_ZZZZZZZZZZ', size_in: 6 }],
    ]
    for (const [name, args] of calls) {
      const got = await edit(id, name, args)
      expect(got.isError, name).toBe(false)
      expect(got.body.ok, name).toBe(false)
      expect(got.body.errors, name).toEqual(['No opening or case section has that id. get_cabinet lists them.'])
    }
    // A door's own section is no cabinet section either.
    const door = loadModel(id)!.blocks.find((b) => b.type === 'frame' && isDoorBlock(b))!
    const doorSection = door.type === 'frame' ? door.root.id : ''
    expect((await edit(id, 'set_opening_size', { section_id: doorSection, size_in: 6 })).body.errors[0]).toContain('get_cabinet')
    expect(loadModel(id)!.rev).toBe(0)
  })

  it('a refused edit says why in shop words', async () => {
    const id = b18()
    const before = loadModel(id)!
    const upper = opening(await cabinetOf(id), 'upper section')
    // A 40″ drawer opening in a cabinet 34 1/2″ tall.
    const refused = await edit(id, 'set_opening_size', { section_id: upper.section_id, size_in: 40 })
    expect(refused.isError).toBe(false)
    expect(refused.body.ok).toBe(false)
    expect(refused.body.rev).toBe(0)
    expect(refused.body.errors.length).toBeGreaterThan(0)
    inShopWords(refused.body)
    const after = loadModel(id)!
    expect(after.rev).toBe(0)
    expect(after.boards).toEqual(before.boards)
    expect(after.blocks).toEqual(before.blocks)

    // A size it can take: the drawer opening 6″ tall.
    const taller = await edit(id, 'set_opening_size', { section_id: upper.section_id, size_in: 6 })
    expect(taller.body).toMatchObject({ ok: true, rev: 1 })
    expect(opening(await cabinetOf(id), 'upper section').size_in![1]).toBeCloseTo(6, 6)

    // Edits that don't suit what an opening holds are told so, in words.
    const lower = opening(await cabinetOf(id), 'lower section')
    const caseRoot = opening(await cabinetOf(id), 'whole case interior', 'case interior')
    const wrong: [string, Record<string, unknown>, string][] = [
      ['set_hinged', { section_id: upper.section_id, side: 'right' }, 'door'],
      ['set_drawer', { section_id: lower.section_id, front_joint: 'through' }, 'drawer'],
      ['set_fit', { section_id: upper.section_id, fit: 'inset' }, 'drawer'],
      ['set_shelves', { section_id: lower.section_id, count: 1 }, 'case'],
      ['fill_opening', { section_id: caseRoot.section_id, holds: 'door' }, 'face frame'],
    ]
    for (const [name, args, word] of wrong) {
      const got = await edit(id, name, args)
      expect(got.body.ok, name).toBe(false)
      expect(got.body.errors[0], name).toContain(word)
      inShopWords(got.body)
    }
    expect(loadModel(id)!.rev).toBe(1)
  })

  it('set_number with no block on a shared name is refused naming both blocks', async () => {
    const id = b18()
    const cabinet = await cabinetOf(id)
    const ff = blockOf(cabinet, 'face_frame')
    const door = cabinet.blocks.find((b) => b.words === 'Door, lower')!
    expect(ff.numbers.map((n) => n.name)).toContain('stile_w')
    expect(door.numbers.map((n) => n.name)).toContain('stile_w')

    const refused = await tool('apply_model_ops', { model_id: id, expected_rev: 0, ops: [{ op: 'set_number', name: 'stile_w', value: 2 }] })
    expect(refused.body.ok).toBe(false)
    const said = refused.body.errors.join(' ')
    expect(said).toContain('Face frame')
    expect(said).toContain('Door, lower')
    expect(loadModel(id)!.rev).toBe(0)

    // With its block, only that block's number moves.
    const set = await tool('apply_model_ops', { model_id: id, expected_rev: 0, ops: [{ op: 'set_number', name: 'stile_w', value: 2, block: ff.block_id }] })
    expect(set.body.ok).toBe(true)
    const now = await cabinetOf(id)
    expect(blockOf(now, 'face_frame').numbers.find((n) => n.name === 'stile_w')!.value).toBe(2)
    expect(now.blocks.find((b) => b.words === 'Door, lower')!.numbers.find((n) => n.name === 'stile_w')!.value).toBe(
      door.numbers.find((n) => n.name === 'stile_w')!.value,
    )
  })

  it("build 1's split_section works in a case interior", async () => {
    const id = b18()
    const interior = opening(await cabinetOf(id), 'whole case interior', 'case interior')
    const split = await edit(id, 'split_section', { section_id: interior.section_id, dir: 'rails', count: 1 })
    expect(split.isError).toBe(false)
    expect(split.body).toMatchObject({ ok: true, rev: 1 })

    const cabinet = await cabinetOf(id)
    const made = cabinet.splits.find((s) => s.section_id === interior.section_id)!
    expect(made).toMatchObject({ part_of: 'case interior', dir: 'rails' })
    expect(made.dividers).toHaveLength(1)
    expect(made.sections).toHaveLength(2)
    expect(opening(cabinet, 'lower section', 'case interior').holds).toBe('open')
    expect(opening(cabinet, 'upper section', 'case interior').holds).toBe('open')
    // The fixed shelf is the case's own board.
    const shelf = loadModel(id)!.boards.find((b) => b.id === made.dividers[0].divider_id)!
    expect(shelf.species).toBe('spc_bb_ply_34')

    // And then shelves in one of the two.
    const upper = opening(cabinet, 'upper section', 'case interior')
    const shelves = await edit(id, 'set_shelves', { section_id: upper.section_id, count: 2 })
    expect(shelves.body).toMatchObject({ ok: true, rev: 2 })
    expect(opening(await cabinetOf(id), 'upper section', 'case interior')).toMatchObject({ holds: 'shelves', shelves: 2 })

    // The divider tools find a case's divider too.
    const even = await edit(id, 'space_evenly', { divider_id: made.dividers[0].divider_id })
    expect(even.body).toMatchObject({ ok: true, note: 'Nothing to change.' })
    // A door's panel and glass are not a cabinet's: that tool says which ones are.
    const glass = await edit(id, 'set_section_fill', { section_id: upper.section_id, fill: 'glass' })
    expect(glass.body.ok).toBe(false)
    expect(glass.body.errors[0]).toContain('set_shelves')
  })

  it("build 1's layout tools work on a face frame", async () => {
    const id = b18()
    const lower = opening(await cabinetOf(id), 'lower section')
    // Two doors side by side: a mullion in the lower opening.
    const split = await edit(id, 'split_section', { section_id: lower.section_id, dir: 'mullions', count: 1 })
    expect(split.body).toMatchObject({ ok: true, rev: 1 })
    const cabinet = await cabinetOf(id)
    expect(cabinet.splits.find((s) => s.section_id === lower.section_id)).toMatchObject({ part_of: 'face frame', dir: 'mullions' })
  })

  it('save a door out of a cabinet', async () => {
    const id = b18()
    const before = loadModel(id)!
    const door = (await cabinetOf(id)).blocks.find((b) => b.words === 'Door, lower')!
    const saved = await tool('save_to_library', { shelf: 'doors', name: 'B18 door', model_id: id, block_id: door.block_id })
    expect(saved.isError).toBe(false)
    expect(saved.body).toMatchObject({ shelf: 'doors', name: 'B18 door' })
    expect(saved.body.doc.blocks).toHaveLength(1)
    expect(saved.body.doc.blocks[0]).toMatchObject({ type: 'frame', parent: null, name: 'B18 door' })
    expect(saved.body.doc.piece.size).toEqual([16, 22, 0.75])
    expect(loadModel(id)).toEqual(before) // the cabinet stays as it is

    // A block that isn't a door is refused, in words.
    const ff = (await cabinetOf(id)).blocks.find((b) => b.type === 'face_frame')!
    const refused = await tool('save_to_library', { shelf: 'doors', name: 'No', model_id: id, block_id: ff.block_id })
    expect(refused.isError).toBe(true)
    expect(refused.body.error).toContain('no door')
  })
})

describe('fronts and doors through the connector', () => {
  it('set_fit and set_hinged change the door, and say when there is nothing to do', async () => {
    const id = b18()
    const lower = opening(await cabinetOf(id), 'lower section')
    const inset = await edit(id, 'set_fit', { section_id: lower.section_id, fit: 'inset' })
    expect(inset.body).toMatchObject({ ok: true, rev: 1 })
    let now = opening(await cabinetOf(id), 'lower section')
    expect(now.fit).toBe('inset')
    const door = (await cabinetOf(id)).blocks.find((b) => b.block_id === now.blocks![0])!
    expect(door.numbers.find((n) => n.name === 'inset_gap')).toBeDefined()
    expect(door.numbers.find((n) => n.name === 'overlay')).toBeUndefined()
    // The overlay hinge on an inset door: the note says so.
    expect(now.hinge_note).toBe('This hinge is for an overlay door; this door is inset.')

    const right = await edit(id, 'set_hinged', { section_id: lower.section_id, side: 'right' })
    expect(right.body).toMatchObject({ ok: true, rev: 2 })
    now = opening(await cabinetOf(id), 'lower section')
    expect(now.hinged).toBe('right')
    expect((await edit(id, 'set_hinged', { section_id: lower.section_id, side: 'right' })).body).toMatchObject({ ok: true, note: 'Nothing to change.' })

    // A pair hangs on both sides: no side to pick.
    await edit(id, 'fill_opening', { section_id: lower.section_id, holds: 'pair' })
    const pair = await edit(id, 'set_hinged', { section_id: lower.section_id, side: 'left' })
    expect(pair.body.ok).toBe(false)
    expect(pair.body.errors[0]).toContain('pair')
  })

  it('set_door_style swaps the door for a Doors shelf entry, and refuses what is not a door', async () => {
    const id = b18()
    const lower = opening(await cabinetOf(id), 'lower section')
    const slab = await edit(id, 'set_door_style', { section_id: lower.section_id, library_id: doorItem('Slab door') })
    expect(slab.body).toMatchObject({ ok: true, rev: 1 })
    const now = await cabinetOf(id)
    const door = now.blocks.find((b) => b.block_id === opening(now, 'lower section').blocks![0])!
    expect(door).toMatchObject({ type: 'slab', words: 'Door, lower' })
    expect(opening(now, 'lower section')).toMatchObject({ holds: 'door', hinged: 'left', fit: 'overlay' })

    // Not on the Doors shelf: a hardware entry, a cabinet from the Cases shelf, an id that is nothing.
    for (const libraryId of [hardwareItem('slide_under'), caseItem('wall_pair'), 'lib_ZZZZZZZZZZ']) {
      const got = await edit(id, 'set_door_style', { section_id: lower.section_id, library_id: libraryId })
      expect(got.body.ok).toBe(false)
      expect(got.body.errors).toEqual(['No door on the Doors shelf has that id. list_library with shelf "doors" lists them.'])
    }
    // On the Doors shelf, but a cabinet: the engine's own words.
    const cabinetDoc = JSON.stringify(loadModel(id))
    getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES ('lib_CABONDOORS', 'doors', 'A cabinet', ?, 't', 't')").run(cabinetDoc)
    const cab = await edit(id, 'set_door_style', { section_id: lower.section_id, library_id: 'lib_CABONDOORS' })
    expect(cab.body.ok).toBe(false)
    expect(cab.body.errors).toEqual(['That library entry is a cabinet, not a door: pick a door from the Doors shelf.'])
    expect(loadModel(id)!.rev).toBe(1)
  })
})

describe('drawers through the connector', () => {
  it('set_drawer changes the slide, the joints and the front in one batch', async () => {
    const id = b18()
    const upper = opening(await cabinetOf(id), 'upper section')
    expect(upper).toMatchObject({ holds: 'drawer', attached: 'applied', slide: expect.any(String) })
    const under = getLibraryItem(hardwareItem('slide_under'))!

    const changed = await edit(id, 'set_drawer', {
      section_id: upper.section_id,
      slide_library_id: under.id,
      front_joint: 'through',
      back_joint: 'through',
      attached: 'integral',
    })
    expect(changed.isError).toBe(false)
    expect(changed.body).toMatchObject({ ok: true, rev: 1 }) // one batch: one rev, one undo step
    const now = await cabinetOf(id)
    const drawer = opening(now, 'upper section')
    expect(drawer).toMatchObject({ holds: 'drawer', slide: under.name, attached: 'integral' })
    const box = now.blocks.find((b) => b.block_id === drawer.blocks![1])!
    expect(box).toMatchObject({ type: 'drawer_box', choices: { front_joint: 'through', back_joint: 'through' } })

    // A front style from the Doors shelf: the Slab door.
    const styled = await edit(id, 'set_drawer', { section_id: upper.section_id, attached: 'applied', front_style: doorItem('Slab door') })
    expect(styled.body).toMatchObject({ ok: true, rev: 2 })
    expect(opening(await cabinetOf(id), 'upper section')).toMatchObject({ attached: 'applied' })

    const same = await edit(id, 'set_drawer', { section_id: upper.section_id, front_joint: 'through' })
    expect(same.body).toMatchObject({ ok: true, rev: 2, note: 'Nothing to change.' })

    // Only a slab can be the box's own front: a frame door style can't be made integral.
    const shaker = doorItem('Shaker cabinet door')
    const framed = await edit(id, 'set_drawer', { section_id: upper.section_id, attached: 'integral', front_style: shaker })
    expect(framed.body.ok).toBe(false)
    expect(framed.body.errors[0]).toContain('slab')
    inShopWords(framed.body)
    expect(loadModel(id)!.rev).toBe(2)
  })

  it('set_drawer refuses a slide or a front that is not one, in words', async () => {
    const id = b18()
    const upper = opening(await cabinetOf(id), 'upper section')
    const knob = await edit(id, 'set_drawer', { section_id: upper.section_id, slide_library_id: hardwareItem('knob') })
    expect(knob.body.ok).toBe(false)
    expect(knob.body.errors[0]).toContain("isn't a drawer slide")
    const door = await edit(id, 'set_drawer', { section_id: upper.section_id, slide_library_id: doorItem('Slab door') })
    expect(door.body.errors[0]).toContain('No slide on the Hardware shelf has that id')
    const front = await edit(id, 'set_drawer', { section_id: upper.section_id, front_style: hardwareItem('knob') })
    expect(front.body.errors).toEqual(['No door on the Doors shelf has that id. list_library with shelf "doors" lists them.'])
    // A refusal from the batch's middle changes nothing of what came before it.
    const mixed = await edit(id, 'set_drawer', { section_id: upper.section_id, front_joint: 'box', front_style: 'lib_ZZZZZZZZZZ' })
    expect(mixed.body.ok).toBe(false)
    expect(loadModel(id)!.rev).toBe(0)
    for (const got of [knob, door, front, mixed]) inShopWords(got.body)
  })
})

describe('the case through the connector', () => {
  it('set_case changes the top, the back, the base and the joints in one batch', async () => {
    const id = b18()
    const changed = await edit(id, 'set_case', { top: 'solid', base: 'notched', joint: 'screws', face_frame_joint: 'dowels' })
    expect(changed.isError).toBe(false)
    expect(changed.body).toMatchObject({ ok: true, rev: 1 })
    const now = await cabinetOf(id)
    expect(blockOf(now, 'case').choices).toEqual({ top: 'solid', back: 'inset', base: 'notched', joint: 'screws' })
    expect(blockOf(now, 'face_frame').choices).toEqual({ joint: 'dowels' })

    const full = await edit(id, 'set_case', { back: 'full' })
    expect(full.body).toMatchObject({ ok: true, rev: 2 })
    expect(blockOf(await cabinetOf(id), 'case').choices!.back).toBe('full')
    expect((await edit(id, 'set_case', { back: 'full' })).body).toMatchObject({ ok: true, rev: 2, note: 'Nothing to change.' })
  })

  it('set_case on a piece with no case, or two, is told which', async () => {
    const door = createModel('Door', null, doorItem('Shaker cabinet door')).row.id
    const none = await edit(door, 'set_case', { top: 'solid' })
    expect(none.body.ok).toBe(false)
    expect(none.body.errors[0]).toContain('no case')

    // Two cases in one piece (a hand-made document): set_case asks which.
    const id = b18()
    const model = loadModel(id)!
    const first = model.blocks.find((b) => b.type === 'case')!
    getDb().prepare('UPDATE models SET doc = ? WHERE id = ?').run(JSON.stringify({ ...model, blocks: [...model.blocks, { ...first, id: 'blk_SECONDCASE', name: 'Upper case' }] }), id)
    const which = await edit(id, 'set_case', { top: 'solid' })
    expect(which.body.ok).toBe(false)
    expect(which.body.errors[0]).toContain(first.id)
    expect(which.body.errors[0]).toContain('blk_SECONDCASE')
    expect(which.body.errors[0]).toContain('case_id')
    const wrong = await edit(id, 'set_case', { top: 'solid', case_id: 'blk_ZZZZZZZZZZ' })
    expect(wrong.body.errors[0]).toContain('get_cabinet')
  })

  it('set_shelves puts adjustable shelves in a case section', async () => {
    const id = createModel('W3030', null, caseItem('wall_pair')).row.id
    const interior = opening(await cabinetOf(id), 'whole case interior', 'case interior')
    expect(interior).toMatchObject({ holds: 'shelves', shelves: 2 })
    const three = await edit(id, 'set_shelves', { section_id: interior.section_id, count: 3 })
    expect(three.body).toMatchObject({ ok: true, rev: 1 })
    expect(opening(await cabinetOf(id), 'whole case interior', 'case interior')).toMatchObject({ holds: 'shelves', shelves: 3 })
    const none = await edit(id, 'set_shelves', { section_id: interior.section_id, count: 0 })
    expect(none.body.ok).toBe(true)
    expect(opening(await cabinetOf(id), 'whole case interior', 'case interior').holds).toBe('open')
    const over = await edit(id, 'set_shelves', { section_id: interior.section_id, count: 13 })
    expect(over.isError).toBe(true)
  })
})

describe('one batch from several edits', () => {
  // A model less what every applied batch changes (the rev and the time), and less the order of the lists
  // an undo adds back to (core's rules/blocks/__tests__/helpers.ts settled).
  const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
  const settled = (m: Model) => ({
    ...m,
    rev: 0,
    boards: byId(m.boards),
    joints: byId(m.joints),
    openings: byId(m.openings),
    hardware: byId(m.hardware),
    blocks: byId(m.blocks),
    piece: m.piece && { ...m.piece, numbers: [...m.piece.numbers].sort((p, q) => p.name.localeCompare(q.name) || (p.block ?? '').localeCompare(q.block ?? '')) },
    meta: { ...m.meta, updated_at: '' },
  })

  it('a set_case or set_drawer batch undoes to the exact cabinet', async () => {
    const shop = getHowIBuild()
    const under = HardwareTypeSchema.parse(getLibraryItem(hardwareItem('slide_under'))!.doc)
    for (const which of ['case', 'drawer']) {
      const id = b18()
      const before = loadModel(id)!
      const cabinet = await cabinetOf(id)
      const [c, ff] = [blockOf(cabinet, 'case').block_id, blockOf(cabinet, 'face_frame').block_id]
      const sec = opening(cabinet, 'upper section').section_id
      const ops = inOneBatch(before, which === 'case'
        ? [
            (m) => setCaseTop(m, c, 'solid', shop, randomIds),
            (m) => setCaseBack(m, c, 'full', shop, randomIds),
            (m) => setCaseBase(m, c, 'notched', shop, randomIds),
            (m) => setCaseJoint(m, c, 'screws', randomIds),
            (m) => setFaceFrameJoint(m, ff, 'mt', shop, randomIds),
          ]
        : [
            (m) => setDrawerSlide(m, ff, sec, under, shop, randomIds),
            (m) => setDrawerJoint(m, ff, sec, 'front', 'through', randomIds),
            (m) => setDrawerJoint(m, ff, sec, 'back', 'through', randomIds),
            (m) => setDrawerFront(m, ff, sec, { attached: 'integral' }, shop, randomIds),
          ])
      if (!Array.isArray(ops)) throw new Error(ops.refusal)
      const checked = validateOps(ops, before)
      expect(checked.ok, which).toBe(true)
      const after = applyOps(before, checked.ops).model
      const inverse = invertOps(checked.ops, before)
      expect(inverse.length, which).toBeGreaterThan(0)
      const undo = validateOps(inverse, after)
      expect(undo.ok, which).toBe(true)
      expect(settled(applyOps(after, undo.ops).model), which).toEqual(settled(before))
    }
  })

  it('a refused step refuses the batch in its words, and a step with nothing to change adds nothing', async () => {
    const id = b18()
    const before = loadModel(id)!
    expect(inOneBatch(before, [() => [], () => []])).toEqual([])
    // Face frame stiles 10″ wide leave an 18″ cabinet no opening: the rules refuse it, in words.
    const ff = blockOf(await cabinetOf(id), 'face_frame').block_id
    const refused = inOneBatch(before, [() => [], () => [{ op: 'set_number', name: 'stile_w', value: 10, block: ff }]])
    expect(refused).toMatchObject({ refusal: expect.stringContaining('room') })
    inShopWords(refused)
  })
})

describe('hardware entries through the connector', () => {
  it('update_hardware_entry merges a slide one level, and refuses the key', async () => {
    const copy = await tool('copy_hardware_entry', { library_id: hardwareItem('slide_under'), name: 'Undermount, the other maker' })
    expect(copy.isError).toBe(false)
    expect(copy.body).toMatchObject({ shelf: 'hardware', name: 'Undermount, the other maker', starter_key: null })
    const was = copy.body.doc.slide
    expect(was.bottom_recess).not.toBeNull()

    const edited = await tool('update_hardware_entry', { library_id: copy.body.id, patch: { slide: { side_clear: 0.25 }, unit_cost: 12 } })
    expect(edited.isError).toBe(false)
    expect(edited.body.doc.slide).toEqual({ ...was, side_clear: 0.25 }) // every other figure kept, bottom_recess with them
    expect(edited.body.doc.unit_cost).toBe(12)

    const key = await tool('update_hardware_entry', { library_id: copy.body.id, patch: { key: 'slide_under' } })
    expect(key.isError).toBe(true)
    expect(key.body.error).toContain('key')
    expect(getLibraryItem(copy.body.id)!.doc).toEqual(edited.body.doc)

    const cleared = await tool('update_hardware_entry', { library_id: copy.body.id, patch: { slide: null } })
    expect(cleared.body.doc.slide).toBeNull()

    const bad = await tool('update_hardware_entry', { library_id: copy.body.id, patch: { size: [1, 0, 1] } })
    expect(bad.isError).toBe(true)
    const missing = await tool('update_hardware_entry', { library_id: 'lib_ZZZZZZZZZZ', patch: { unit_cost: 1 } })
    expect(missing.isError).toBe(true)
    expect(missing.body.error).toContain('list_library')
    const door = await tool('copy_hardware_entry', { library_id: doorItem('Slab door'), name: 'x' })
    expect(door.isError).toBe(true)
    expect(door.body.error).toBe('Only a hardware entry can be copied.')
  })
})

// ── The cabinet's wood (Task 18b) ────────────────────────────────────────────

describe("the cabinet's wood through the connector", () => {
  // A board of the model by id.
  const boardOf = (m: Model, id: string) => m.boards.find((b) => b.id === id)!
  const OAK = 'spc_white_oak'

  it('set_cabinet_wood re-woods the cabinet, and get_cabinet reads wood', async () => {
    const { result } = await rpc('tools/list', {})
    const listed = result.tools.find((t: { name: string }) => t.name === 'set_cabinet_wood')
    expect(Object.keys(listed.inputSchema.properties).sort()).toEqual(['expected_rev', 'model_id', 'species_id'])

    // B18 from the Cases shelf: the Shaker cabinet door's black cherry.
    const id = b18()
    const before = loadModel(id)!
    expect((await cabinetOf(id)).wood).toBe('spc_black_cherry')

    const set = await edit(id, 'set_cabinet_wood', { species_id: OAK })
    expect(set.isError).toBe(false)
    expect(set.body).toMatchObject({ ok: true, rev: 1, errors: [] })
    expect(set.body.note).toBeUndefined()
    expect((await cabinetOf(id)).wood).toBe(OAK)

    // The face frame, the door and the drawer front are oak, and the slide spacers; the case and the
    // drawer box keep their own stock.
    const m = loadModel(id)!
    const ff = m.blocks.find((b) => b.type === 'frame' && isFaceFrame(b))!
    const fronts = m.blocks.filter((b) => isDoorBlock(b) && b.parent === ff.id)
    expect(fronts).toHaveLength(2)
    const box = m.blocks.find((b) => b.type === 'drawer_box')!
    const theCase = m.blocks.find((b) => b.type === 'case')!
    if (box.type !== 'drawer_box' || theCase.type !== 'case') throw new Error('expected a drawer box and a case')
    for (const part of [...blockBoards(ff), ...fronts.flatMap(blockBoards), ...box.parts.spacers]) expect(boardOf(m, part).species, boardOf(m, part).name).toBe(OAK)
    for (const part of [box.parts.side_l, box.parts.bottom, theCase.parts.side_l, theCase.parts.back!, ...theCase.parts.base]) {
      expect(boardOf(m, part).species, boardOf(m, part).name).toBe(boardOf(before, part).species)
      expect(boardOf(m, part).species, boardOf(m, part).name).not.toBe(OAK)
    }

    // One step: its batch, inverted, gives back the cabinet as it was.
    const ops = setCabinetWood(before, OAK, randomIds)
    const checked = validateOps(ops, before)
    expect(checked.ok).toBe(true)
    const done = applyOps(before, checked.ops).model
    expect(done.boards.map((b) => [b.id, b.species])).toEqual(m.boards.map((b) => [b.id, b.species]))
    expect(applyOps(done, invertOps(checked.ops, before)).model.boards).toEqual(before.boards)

    // Already that wood: nothing to change.
    expect((await edit(id, 'set_cabinet_wood', { species_id: OAK })).body).toMatchObject({ ok: true, rev: 1, note: 'Nothing to change.' })
  })

  it('an unknown wood, a sheet good, or a piece with no face frame is told so in words', async () => {
    const id = b18()
    const unknown = await edit(id, 'set_cabinet_wood', { species_id: 'spc_unobtainium' })
    expect(unknown.isError).toBe(false)
    expect(unknown.body.ok).toBe(false)
    expect(unknown.body.errors[0]).toContain('"spc_unobtainium"')
    expect(unknown.body.errors[0]).toContain('White Oak (spc_white_oak)') // the solid woods, by name and id
    expect(unknown.body.errors[0]).not.toContain('spc_bb_ply_34')
    inShopWords(unknown.body)

    const sheet = await edit(id, 'set_cabinet_wood', { species_id: 'spc_bb_ply_34' })
    expect(sheet.body.ok).toBe(false)
    expect(sheet.body.errors[0]).toMatch(/^Baltic Birch Ply 3\/4" is a sheet good/)
    inShopWords(sheet.body)
    expect(loadModel(id)!.rev).toBe(0)

    const door = createModel('Door', null, doorItem('Shaker cabinet door')).row.id
    const none = await edit(door, 'set_cabinet_wood', { species_id: OAK })
    expect(none.body.ok).toBe(false)
    expect(none.body.errors[0]).toContain('no face frame')
    inShopWords(none.body)
    expect(loadModel(door)!.rev).toBe(0)
    expect((await cabinetOf(door)).wood).toBeNull()
  })

  it('a locked part keeps its wood, and the answer names it', async () => {
    const id = b18()
    const m = loadModel(id)!
    const ff = m.blocks.find((b) => b.type === 'frame' && isFaceFrame(b))!
    if (ff.type !== 'frame') throw new Error('expected a face frame')
    const lock = await tool('apply_model_ops', { model_id: id, expected_rev: 0, ops: [{ op: 'update_board', id: ff.parts.rail_top, patch: { locked: true } }] })
    expect(lock.body.ok).toBe(true)

    const set = await edit(id, 'set_cabinet_wood', { species_id: OAK })
    expect(set.body).toMatchObject({ ok: true, rev: 2, note: 'Locked, so it keeps its own wood: Top rail · Face frame.' })
    const after = loadModel(id)!
    expect(boardOf(after, ff.parts.rail_top).species).toBe('spc_black_cherry')
    expect(boardOf(after, ff.parts.rail_bottom).species).toBe(OAK)
  })

  it("a locked left stile of the face frame keeps the cabinet's wood: the rest change, but its wood and later fronts stay the stile's (final review M18)", async () => {
    const id = b18()
    const m = loadModel(id)!
    const ff = m.blocks.find((b) => b.type === 'frame' && isFaceFrame(b))!
    if (ff.type !== 'frame') throw new Error('expected a face frame')
    const lock = await tool('apply_model_ops', { model_id: id, expected_rev: 0, ops: [{ op: 'update_board', id: ff.parts.stile_l, patch: { locked: true } }] })
    expect(lock.body.ok).toBe(true)

    const set = await edit(id, 'set_cabinet_wood', { species_id: OAK })
    expect(set.body).toMatchObject({ ok: true, rev: 2 })
    expect(set.body.note).toMatch(/^Locked, so it keeps its own wood: .*Face frame\.$/)
    const after = loadModel(id)!
    expect(boardOf(after, ff.parts.stile_l).species).toBe('spc_black_cherry')
    expect(boardOf(after, ff.parts.rail_bottom).species).toBe(OAK)
    // The cabinet's wood is its left stile's, so it is still black cherry ...
    expect((await cabinetOf(id)).wood).toBe('spc_black_cherry')
    // ... and a front made later is black cherry, not oak.
    const upper = opening(await cabinetOf(id), 'upper section')
    const fixed = await edit(id, 'fill_opening', { section_id: upper.section_id, holds: 'fixed' })
    expect(fixed.body.ok).toBe(true)
    const [front] = opening(await cabinetOf(id), 'upper section').blocks ?? []
    const made = loadModel(id)!
    const ids = new Set(blockBoards(made.blocks.find((b) => b.id === front)!))
    const species = made.boards.filter((b) => ids.has(b.id)).map((b) => b.species)
    expect(species.length).toBeGreaterThan(0)
    expect(new Set(species)).toEqual(new Set(['spc_black_cherry']))
  })
})

describe('a raw batch through apply_model_ops', () => {
  // The screen sends every batch on a model with blocks through core's withNames, which brings the
  // hinges, glue-up and drawer supports the batch calls for, in the same batch (final review I1).
  it('a taller B18 gets its third hinge in the same batch, the cut list says 3, and one undo brings back 2', async () => {
    const id = b18()
    const before = loadModel(id)!
    const door = before.blocks.find((b) => isDoorBlock(b) && b.type === 'frame' && !isFaceFrame(b))!
    const hinges = (m: Model) => m.hardware.filter((h) => h.placed_by === door.id && isHinge(h.type))
    const hingeRow = (modelId: string) => getCutlist(modelId)!.hardware.filter((r) => r.what === 'hinge')
    expect(hinges(before)).toHaveLength(2)
    expect(hingeRow(id).map((r) => r.count)).toEqual([2])

    vi.mocked(applyOpsCommit).mockClear()
    const taller = await tool('apply_model_ops', { model_id: id, expected_rev: 0, ops: [{ op: 'set_piece_size', size: [18, 60, 24] }] })
    expect(taller.body).toMatchObject({ ok: true, rev: 1 })
    const after = loadModel(id)!
    expect(hinges(after)).toHaveLength(3)
    const cut = await tool('get_cutlist', { model_id: id })
    expect(cut.body.hardware.filter((r: { what: string }) => r.what === 'hinge').map((r: { count: number }) => r.count)).toEqual([3])

    // One batch: its inverse is the one undo step, and it brings back the two hinges.
    expect(applyOpsCommit).toHaveBeenCalledTimes(1)
    const sent = vi.mocked(applyOpsCommit).mock.calls[0][2]
    const checked = validateOps(sent, before)
    expect(checked.ok).toBe(true)
    const undo = validateOps(invertOps(checked.ops, before), after)
    expect(undo.ok).toBe(true)
    const undone = applyOps(after, undo.ops).model
    expect(hinges(undone)).toHaveLength(2)
    expect(undone.piece?.size).toEqual(before.piece?.size)
  })

  it('a batch that does not parse goes on as it was sent, so its teaching errors come back', async () => {
    const id = b18()
    const bad = await tool('apply_model_ops', { model_id: id, expected_rev: 0, ops: [{ op: 'set_piece_size', size: [18, 'tall', 24] }] })
    expect(bad.body.ok).toBe(false)
    expect(bad.body.errors[0]).toMatch(/^ops\[0\]/)
    expect(loadModel(id)!.rev).toBe(0)
  })
})
