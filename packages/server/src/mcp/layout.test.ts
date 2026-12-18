import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import pino from 'pino'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { openDb } from '../db.js'
import { seedStarterLibrary, listLibrary } from '../lib/library.js'
import { createModel, loadModel } from '../lib/modelService.js'
import { setHowIBuild } from '../lib/howIBuild.js'
import { handleMcpRequest } from './server.js'

// The door layout tools, called the way the connector calls them: JSON-RPC tools/call over the real
// /mcp handler (stateless, one server per request) on an ephemeral port.

let server: Server
let url: string
let nextId = 1

beforeAll(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-layout-mcp-'))
  openDb(dataDir)
  seedStarterLibrary()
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

// A refusal as a person reads it, the same words the cards show (core inWords, final review M15): no
// rule's code, no place in a batch, and the rules' standing refusals without their codes.
const inShopWords = (body: { errors: string[]; rule_errors: object[] }): void => {
  expect(body.errors).toHaveLength(1)
  expect(JSON.stringify(body.errors)).not.toMatch(/\bops\[|\bRULE_/)
  for (const e of body.rule_errors) expect(e).not.toHaveProperty('code')
}

// ── A door to work on ────────────────────────────────────────────────────────

// A fresh one-panel cabinet door, the Shaker starter: 15 × 30, stiles 2 1/4″.
type Section = {
  section_id: string
  where?: string
  fill?: { kind: string; board_id: string; name: string; held?: string; stops?: number }
  split?: {
    dir: string
    spacing: unknown
    width: { number: string; label: string; value: number }
    dividers: { divider_id: string; name: string; centre_in: number }[]
    sections: Section[]
  }
}
type Named = { board_id: string; name: string | null }
type Layout = {
  model_id: string
  rev: number
  doors: {
    block_id: string
    type: string
    panels: number
    glass: number
    parts: { left_stile: Named; right_stile: Named; top_rail: Named; bottom_rail: Named }
    layout: Section
  }[]
}

const shaker = () => listLibrary('doors').find((i) => i.name === 'Shaker cabinet door')!.id
const newDoor = (): string => createModel('Cabinet door', null, shaker()).row.id

async function layoutOf(modelId: string): Promise<Layout> {
  const got = await tool('get_door_layout', { model_id: modelId })
  expect(got.isError).toBe(false)
  return got.body
}
const leaves = (s: Section): Section[] => (s.split ? s.split.sections.flatMap(leaves) : [s])
const rootOf = async (modelId: string): Promise<Section> => (await layoutOf(modelId)).doors[0].layout

// One edit through a layout tool, at the model's rev now.
async function edit(modelId: string, name: string, args: Record<string, unknown>) {
  const { rev } = await layoutOf(modelId)
  return tool(name, { model_id: modelId, expected_rev: rev, ...args })
}

// How I build is shared by the whole database, so each test that changes it puts it back.
afterEach(() => { setHowIBuild({ doors: { mullion_w: 'stile' } }) })

describe('the layout tools', () => {
  it('are listed with their input schemas, and the counts are capped there', async () => {
    const { result } = await rpc('tools/list', {})
    const byName = new Map<string, any>(result.tools.map((t: { name: string }) => [t.name, t]))
    const names = [
      'get_door_layout', 'split_section', 'set_split_count', 'remove_split', 'set_divider_position',
      'space_evenly', 'same_split_in_other_panels', 'set_split_spacing', 'set_section_fill', 'rename_part', 'get_how_i_build',
      'set_how_i_build',
    ]
    for (const name of names) expect(byName.has(name), name).toBe(true)

    const props = (name: string) => byName.get(name).inputSchema.properties
    expect(Object.keys(props('split_section')).sort()).toEqual(['count', 'dir', 'expected_rev', 'model_id', 'section_id'])
    expect(props('split_section').dir.enum).toEqual(['rails', 'mullions'])
    // R35: a whole number, 1 to 20 to split, 0 to 20 to change a split (0 takes it out).
    expect(props('split_section').count).toMatchObject({ type: 'integer', minimum: 1, maximum: 20 })
    expect(props('set_split_count').count).toMatchObject({ type: 'integer', minimum: 0, maximum: 20 })
    expect(byName.get('set_split_count').description).toContain('0')
    expect(Object.keys(props('set_divider_position')).sort()).toEqual(['centre_in', 'divider_id', 'expected_rev', 'model_id'])
    expect(Object.keys(props('set_split_spacing')).sort()).toEqual(['expected_rev', 'model_id', 'section_id', 'spacing'])
    // The spacing is core's own schema: even, graduated (step or ratio) or openings.
    expect(JSON.stringify(props('set_split_spacing').spacing)).toMatch(/even.*graduated.*openings/s)
    expect(props('set_section_fill').fill.enum).toEqual(['panel', 'glass'])
    expect(props('set_section_fill').held.enum).toEqual(['rout_after', 'rabbet_first', 'in_groove'])
    expect(Object.keys(props('rename_part')).sort()).toEqual(['board_id', 'expected_rev', 'model_id', 'name'])
    expect(Object.keys(props('set_how_i_build'))).toEqual(['patch'])
  })

  it('apply_model_ops teaches the new ops, rules and the glass kind, and points to the layout tools', async () => {
    const { result } = await rpc('tools/list', {})
    const { description } = result.tools.find((t: { name: string }) => t.name === 'apply_model_ops')
    for (const word of ['set_block', 'remove_block', 'prefer the layout tools', 'set_split_spacing', 'divide', 'extend', 'glass', 'follows', 'rule']) {
      expect(description, word).toContain(word)
    }
    // The old line said set_number took {name, value, label?, group?} only.
    expect(description).not.toContain('set_number {name, value, label?, group?}')
  })

  it('get_door_layout reads a one-panel door, and a model with no door says so', async () => {
    const id = newDoor()
    const layout = await layoutOf(id)
    expect(layout.rev).toBe(0)
    expect(layout.doors).toHaveLength(1)
    const [door] = layout.doors
    expect(door).toMatchObject({ type: 'frame', panels: 1, glass: 0 })
    expect(door.layout.section_id).toMatch(/^sec_/)
    expect(door.layout.fill).toMatchObject({ kind: 'panel', name: 'Panel' })
    expect(door.layout.split).toBeUndefined()

    const plain = createModel('Plain').row.id
    const none = await tool('get_door_layout', { model_id: plain })
    expect(none.isError).toBe(false)
    expect(none.body.doors).toEqual([])
    expect(none.body.note).toContain('no door layout')

    const missing = await tool('get_door_layout', { model_id: 'mdl_ZZZZZZZZZZ' })
    expect(missing.isError).toBe(true)
    expect(missing.body.error).toContain('list_models')
  })

  it('get_door_layout shows each split with its divider names, widths and width number', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    expect((await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })).body.ok).toBe(true)

    const split = (await rootOf(id)).split!
    expect(split.dir).toBe('mullions')
    expect(split.spacing).toEqual({ kind: 'even' })
    // The mullion is as wide as a stile, 2 1/4″, and 7 1/2″ from the left of a 15″ door.
    expect(split.width).toMatchObject({ number: expect.stringMatching(/^div_w_/), label: 'Mullion width', value: 2.25 })
    expect(split.dividers).toEqual([{ divider_id: expect.stringMatching(/^brd_/), name: 'Mullion', centre_in: 7.5 }])
    expect(split.sections.map((s) => s.where)).toEqual(['left section', 'right section'])
    expect(split.sections.every((s) => s.fill?.kind === 'panel')).toBe(true)
    expect((await layoutOf(id)).doors[0].panels).toBe(2)
  })
})

describe('splitting through the connector', () => {
  it('split_section makes layout B through the connector', async () => {
    const id = newDoor()
    const root = await rootOf(id)

    // Layout B: two middle rails, then a mullion in the bottom section, then the same in the others.
    const rails = await edit(id, 'split_section', { section_id: root.section_id, dir: 'rails', count: 2 })
    expect(rails.body).toMatchObject({ ok: true, rev: 1 })
    const [bottom] = (await rootOf(id)).split!.sections
    const mullion = await edit(id, 'split_section', { section_id: bottom.section_id, dir: 'mullions', count: 1 })
    expect(mullion.body).toMatchObject({ ok: true, rev: 2 })
    const same = await edit(id, 'same_split_in_other_panels', { section_id: bottom.section_id })
    expect(same.body).toMatchObject({ ok: true, rev: 3 })

    const layout = await layoutOf(id)
    expect(layout.doors[0].panels).toBe(6)
    expect(leaves(layout.doors[0].layout)).toHaveLength(6)
    // The stored door agrees with what the tool read back: six panels, each its own board.
    expect(loadModel(id)!.boards.filter((b) => b.kind === 'panel')).toHaveLength(6)
  })

  it('a stale expected_rev is a 409 result', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    expect((await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })).body.ok).toBe(true)

    // The model is at rev 1; this call still believes it is at rev 0.
    const stale = await tool('split_section', { model_id: id, expected_rev: 0, section_id: root.section_id, dir: 'rails', count: 1 })
    expect(stale.isError).toBe(false)
    expect(stale.body.ok).toBe(false)
    expect(stale.body.rev).toBe(1)
    expect(stale.body.errors[0]).toContain('rev conflict')
    expect(stale.body.errors[0]).toContain('expected_rev 1')
    expect(loadModel(id)!.rev).toBe(1)

    // A stale rev with nothing to do is still a conflict, not "Nothing to change."
    const quiet = await tool('same_split_in_other_panels', { model_id: id, expected_rev: 0, section_id: root.section_id })
    expect(quiet.body.ok).toBe(false)
    expect(quiet.body.errors[0]).toContain('rev conflict')
  })

  it('a count above 20 is turned away by the tool, before the door is touched', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    const over = await tool('split_section', { model_id: id, expected_rev: 0, section_id: root.section_id, dir: 'rails', count: 21 })
    expect(over.isError).toBe(true)
    expect(String(over.body)).toContain('count')
    const none = await tool('split_section', { model_id: id, expected_rev: 0, section_id: root.section_id, dir: 'rails', count: 0 })
    expect(none.isError).toBe(true)
    const half = await tool('split_section', { model_id: id, expected_rev: 0, section_id: root.section_id, dir: 'rails', count: 1.5 })
    expect(half.isError).toBe(true)
    expect(loadModel(id)!.rev).toBe(0)
  })

  it('a split the door cannot take is refused in words, and the door is unchanged', async () => {
    const id = newDoor()
    const before = loadModel(id)!
    const root = await rootOf(id)
    // Five 2 1/4″ mullions need more room than a 15″ door has between its stiles.
    const refused = await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 5 })
    expect(refused.isError).toBe(false)
    expect(refused.body.ok).toBe(false)
    expect(refused.body.errors.length).toBeGreaterThan(0)
    expect(JSON.stringify(refused.body.errors)).not.toContain('NaN')
    inShopWords(refused.body)
    const after = loadModel(id)!
    expect(after.rev).toBe(0)
    expect(after.boards).toEqual(before.boards)
    expect(after.blocks).toEqual(before.blocks)
  })

  it('set_split_count changes the count, and 0 takes the split out; remove_split does the same', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    await edit(id, 'split_section', { section_id: root.section_id, dir: 'rails', count: 1 })
    expect((await layoutOf(id)).doors[0].panels).toBe(2)

    expect((await edit(id, 'set_split_count', { section_id: root.section_id, count: 3 })).body.ok).toBe(true)
    expect((await layoutOf(id)).doors[0].panels).toBe(4)
    expect((await rootOf(id)).split!.dividers).toHaveLength(3)

    const none = await edit(id, 'set_split_count', { section_id: root.section_id, count: 0 })
    expect(none.body.ok).toBe(true)
    const whole = await rootOf(id)
    expect(whole.split).toBeUndefined()
    expect(whole.fill?.kind).toBe('panel')
    expect(loadModel(id)!.boards.filter((b) => b.kind === 'panel')).toHaveLength(1)

    await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 2 })
    expect((await layoutOf(id)).doors[0].panels).toBe(3)
    const removed = await edit(id, 'remove_split', { section_id: root.section_id })
    expect(removed.body.ok).toBe(true)
    expect((await layoutOf(id)).doors[0].panels).toBe(1)
  })

  it('an id the door does not have is a refusal that points to get_door_layout', async () => {
    const id = newDoor()
    const calls: [string, Record<string, unknown>][] = [
      ['split_section', { section_id: 'sec_ZZZZZZZZZZ', dir: 'rails', count: 1 }],
      ['set_split_count', { section_id: 'sec_ZZZZZZZZZZ', count: 2 }],
      ['remove_split', { section_id: 'sec_ZZZZZZZZZZ' }],
      ['same_split_in_other_panels', { section_id: 'sec_ZZZZZZZZZZ' }],
      ['set_section_fill', { section_id: 'sec_ZZZZZZZZZZ', fill: 'glass' }],
      ['set_divider_position', { divider_id: 'brd_ZZZZZZZZZZ', centre_in: 10 }],
      ['space_evenly', { divider_id: 'brd_ZZZZZZZZZZ' }],
      ['set_split_spacing', { section_id: 'sec_ZZZZZZZZZZ', spacing: { kind: 'even' } }],
    ]
    for (const [name, args] of calls) {
      const got = await edit(id, name, args)
      expect(got.isError, name).toBe(false)
      expect(got.body.ok, name).toBe(false)
      expect(got.body.errors[0], name).toContain('get_door_layout')
      expect(got.body.rev, name).toBe(0)
    }
    expect(loadModel(id)!.rev).toBe(0)
  })

  it('an edit that changes nothing says so, and does not bump the rev', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    // One panel has no others in its row to match.
    const quiet = await edit(id, 'same_split_in_other_panels', { section_id: root.section_id })
    expect(quiet.isError).toBe(false)
    expect(quiet.body).toMatchObject({ ok: true, rev: 0, applied: [], note: 'Nothing to change.' })
    expect(loadModel(id)!.rev).toBe(0)

    // Splitting a section that is already split is the same: set_split_count is the tool for that.
    await edit(id, 'split_section', { section_id: root.section_id, dir: 'rails', count: 1 })
    const again = await edit(id, 'split_section', { section_id: root.section_id, dir: 'rails', count: 2 })
    expect(again.body).toMatchObject({ ok: true, note: 'Nothing to change.' })
    expect(loadModel(id)!.rev).toBe(1)
  })
})

describe('arranging and filling through the connector', () => {
  it('set_divider_position puts a divider where it is told, and space_evenly gives that back', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })
    const [divider] = (await rootOf(id)).split!.dividers
    expect(divider.centre_in).toBe(7.5)

    const moved = await edit(id, 'set_divider_position', { divider_id: divider.divider_id, centre_in: 5 })
    expect(moved.body.ok).toBe(true)
    const set = await rootOf(id)
    expect(set.split!.dividers[0].centre_in).toBe(5)
    expect(set.split!.spacing).toMatchObject({ kind: 'set' })

    const even = await edit(id, 'space_evenly', { divider_id: divider.divider_id })
    expect(even.body.ok).toBe(true)
    const back = await rootOf(id)
    expect(back.split!.spacing).toEqual({ kind: 'even' })
    expect(back.split!.dividers[0].centre_in).toBe(7.5)

    // Spaced evenly already: nothing to do.
    const quiet = await edit(id, 'space_evenly', { divider_id: divider.divider_id })
    expect(quiet.body).toMatchObject({ ok: true, note: 'Nothing to change.' })
  })

  it('set_divider_position into a rail is refused in words', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })
    const [divider] = (await rootOf(id)).split!.dividers
    const refused = await edit(id, 'set_divider_position', { divider_id: divider.divider_id, centre_in: 1 })
    expect(refused.body.ok).toBe(false)
    expect(refused.body.errors.length).toBeGreaterThan(0)
    expect(loadModel(id)!.rev).toBe(1)
  })

  it('set_section_fill holds glass the way How I build says, or the way it is asked, and panel puts a panel back', async () => {
    const id = newDoor()
    const root = await rootOf(id)
    await edit(id, 'split_section', { section_id: root.section_id, dir: 'rails', count: 1 })
    const [lower, upper] = (await rootOf(id)).split!.sections

    // No `held`: How I build's way, groove then rout.
    const glass = await edit(id, 'set_section_fill', { section_id: upper.section_id, fill: 'glass' })
    expect(glass.body.ok).toBe(true)
    let sections = (await rootOf(id)).split!.sections
    expect(sections[1].fill).toMatchObject({ kind: 'glass', held: 'rout_after', stops: 4 })
    expect(loadModel(id)!.boards.filter((b) => b.kind === 'glass')).toHaveLength(1)
    expect((await layoutOf(id)).doors[0]).toMatchObject({ panels: 1, glass: 1 })

    const groove = await edit(id, 'set_section_fill', { section_id: upper.section_id, fill: 'glass', held: 'in_groove' })
    expect(groove.body.ok).toBe(true)
    sections = (await rootOf(id)).split!.sections
    expect(sections[1].fill).toMatchObject({ kind: 'glass', held: 'in_groove', stops: 0 })

    const same = await edit(id, 'set_section_fill', { section_id: upper.section_id, fill: 'glass', held: 'in_groove' })
    expect(same.body).toMatchObject({ ok: true, note: 'Nothing to change.' })

    const panel = await edit(id, 'set_section_fill', { section_id: upper.section_id, fill: 'panel' })
    expect(panel.body.ok).toBe(true)
    expect((await layoutOf(id)).doors[0]).toMatchObject({ panels: 2, glass: 0 })

    // `held` is for glass only.
    const odd = await edit(id, 'set_section_fill', { section_id: lower.section_id, fill: 'panel', held: 'in_groove' })
    expect(odd.body.ok).toBe(false)
    expect(odd.body.errors[0]).toContain('glass')
  })
})

describe('spacing a split through the connector', () => {
  // The Shaker door is 30″ high: its bottom rail's top edge is at 2 3/4″ and its top rail's bottom edge at
  // 27 3/4″, so two 2 1/4″ middle rails leave 20 1/2″ for three panels. A rail's centre is a half rail
  // (1 1/8″) above its lower edge.
  const threePanels = async (): Promise<{ id: string; root: Section }> => {
    const id = newDoor()
    const root = await rootOf(id)
    expect((await edit(id, 'split_section', { section_id: root.section_id, dir: 'rails', count: 2 })).body.ok).toBe(true)
    return { id, root }
  }
  const centres = async (id: string): Promise<number[]> => (await rootOf(id)).split!.dividers.map((d) => d.centre_in)

  it('graduated spacing gives each panel a step more than the one below it', async () => {
    const { id, root } = await threePanels()
    expect(await centres(id)).toEqual([10.7083, 19.7917]) // even: panels of 6 5/6″ each
    const graduated = await edit(id, 'set_split_spacing', {
      section_id: root.section_id, spacing: { kind: 'graduated', step: 1, from: 'min' },
    })
    expect(graduated.body).toMatchObject({ ok: true, rev: 2 })
    // Panels of 5 5/6″, 6 5/6″ and 7 5/6″ from the bottom: the rails' centres 9 17/24″ and 18 19/24″ up.
    const split = (await rootOf(id)).split!
    expect(split.spacing).toEqual({ kind: 'graduated', step: 1, from: 'min' })
    expect(split.dividers.map((d) => d.centre_in)).toEqual([9.7083, 18.7917])
    // Every part and its id stays: the rails are the same boards, the panels the same panels.
    expect(loadModel(id)!.boards.filter((b) => b.kind === 'panel')).toHaveLength(3)

    // From the top it runs the other way: the smallest panel is the top one.
    const fromTop = await edit(id, 'set_split_spacing', {
      section_id: root.section_id, spacing: { kind: 'graduated', step: 1, from: 'max' },
    })
    expect(fromTop.body.ok).toBe(true)
    expect(await centres(id)).toEqual([11.7083, 20.7917])

    // A ratio does the same with a multiple: panels in the proportion 1 : 2 : 4 from the bottom.
    const ratio = await edit(id, 'set_split_spacing', {
      section_id: root.section_id, spacing: { kind: 'graduated', ratio: 2, from: 'min' },
    })
    expect(ratio.body.ok).toBe(true)
    expect(await centres(id)).toEqual([6.8036, 14.9107])

    // Even again; and asking for even when it is even is nothing to do.
    const even = await edit(id, 'set_split_spacing', { section_id: root.section_id, spacing: { kind: 'even' } })
    expect(even.body.ok).toBe(true)
    expect((await rootOf(id)).split!.spacing).toEqual({ kind: 'even' })
    expect(await centres(id)).toEqual([10.7083, 19.7917])
    const same = await edit(id, 'set_split_spacing', { section_id: root.section_id, spacing: { kind: 'even' } })
    expect(same.body).toMatchObject({ ok: true, note: 'Nothing to change.' })
  })

  it('openings spacing takes each panel\'s size from the end it counts from', async () => {
    const { id, root } = await threePanels()
    const sized = await edit(id, 'set_split_spacing', {
      section_id: root.section_id, spacing: { kind: 'openings', sizes: [6, 7], from: 'min' },
    })
    expect(sized.body.ok).toBe(true)
    // Panels of 6″, 7″ and what is left, 7 1/2″.
    const split = (await rootOf(id)).split!
    expect(split.spacing).toEqual({ kind: 'openings', sizes: [6, 7], from: 'min' })
    expect(split.dividers.map((d) => d.centre_in)).toEqual([9.875, 19.125])
  })

  it('openings that do not fit are refused in words, and the door is unchanged', async () => {
    const { id, root } = await threePanels()
    const before = loadModel(id)!
    // 12″ and 12″ leave nothing for the last panel.
    const tooBig = await edit(id, 'set_split_spacing', {
      section_id: root.section_id, spacing: { kind: 'openings', sizes: [12, 12], from: 'min' },
    })
    expect(tooBig.isError).toBe(false)
    expect(tooBig.body.ok).toBe(false)
    expect(tooBig.body.errors.length).toBeGreaterThan(0)
    expect(JSON.stringify(tooBig.body.errors)).not.toContain('NaN')
    inShopWords(tooBig.body)
    // Two rails take two sizes: one size is not enough.
    const short = await edit(id, 'set_split_spacing', {
      section_id: root.section_id, spacing: { kind: 'openings', sizes: [6], from: 'min' },
    })
    expect(short.body.ok).toBe(false)
    expect(short.body.errors.length).toBeGreaterThan(0)

    const after = loadModel(id)!
    expect(after.rev).toBe(before.rev)
    expect(after.boards).toEqual(before.boards)
    expect(after.blocks).toEqual(before.blocks)
  })

  it('a count change on a by-openings split is refused, because its sizes are kept', async () => {
    const { id, root } = await threePanels()
    await edit(id, 'set_split_spacing', { section_id: root.section_id, spacing: { kind: 'openings', sizes: [6, 7], from: 'min' } })
    const before = loadModel(id)!
    const more = await edit(id, 'set_split_count', { section_id: root.section_id, count: 3 })
    expect(more.body.ok).toBe(false)
    expect(more.body.errors.length).toBeGreaterThan(0)
    expect(loadModel(id)!.rev).toBe(before.rev)
    expect(loadModel(id)!.boards).toEqual(before.boards)
  })

  it('a spacing that is not one of the three is turned away by the tool', async () => {
    const { id, root } = await threePanels()
    const both = await tool('set_split_spacing', {
      model_id: id, expected_rev: 1, section_id: root.section_id, spacing: { kind: 'graduated', step: 1, ratio: 2, from: 'min' },
    })
    expect(both.isError).toBe(true)
    const neither = await tool('set_split_spacing', {
      model_id: id, expected_rev: 1, section_id: root.section_id, spacing: { kind: 'graduated', from: 'min' },
    })
    expect(neither.isError).toBe(true)
    const odd = await tool('set_split_spacing', {
      model_id: id, expected_rev: 1, section_id: root.section_id, spacing: { kind: 'random' },
    })
    expect(odd.isError).toBe(true)
    expect(loadModel(id)!.rev).toBe(1)
  })

  it('does nothing for a section that is not split, or a divider set to a position', async () => {
    const { id, root } = await threePanels()
    const panel = (await rootOf(id)).split!.sections[0]
    const whole = await edit(id, 'set_split_spacing', { section_id: panel.section_id, spacing: { kind: 'graduated', step: 1, from: 'min' } })
    expect(whole.body).toMatchObject({ ok: true, note: 'Nothing to change.' })

    const [divider] = (await rootOf(id)).split!.dividers
    expect((await edit(id, 'set_divider_position', { divider_id: divider.divider_id, centre_in: 12 })).body.ok).toBe(true)
    const held = await edit(id, 'set_split_spacing', { section_id: root.section_id, spacing: { kind: 'graduated', step: 1, from: 'min' } })
    expect(held.body).toMatchObject({ ok: true, note: 'Nothing to change.' })
  })
})

describe('naming parts', () => {
  it('rename_part keeps the name through a later split', async () => {
    const id = newDoor()
    const model = loadModel(id)!
    const stile = model.blocks[0].type === 'frame' ? model.blocks[0].parts.stile_l : ''
    expect(model.boards.find((b) => b.id === stile)!.name).toBe('Left stile')

    const renamed = await edit(id, 'rename_part', { board_id: stile, name: 'Spine' })
    expect(renamed.body).toMatchObject({ ok: true, rev: 1 }) // one batch: the name and the record together
    let now = loadModel(id)!
    expect(now.boards.find((b) => b.id === stile)!.name).toBe('Spine')
    expect(now.blocks[0].renamed).toEqual([stile])

    // A layout edit renames every part to match the layout, but not one Brian named.
    const root = await rootOf(id)
    expect((await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })).body.ok).toBe(true)
    now = loadModel(id)!
    expect(now.boards.find((b) => b.id === stile)!.name).toBe('Spine')
    expect(now.blocks[0].renamed).toEqual([stile])
    // The door's own record of the part is the same board, so the layout the connector reads gives its name.
    expect((await layoutOf(id)).doors[0].parts.left_stile).toEqual({ board_id: stile, name: 'Spine' })

    // Naming it again changes the name and does not list it twice.
    expect((await edit(id, 'rename_part', { board_id: stile, name: 'Hinge side' })).body.ok).toBe(true)
    now = loadModel(id)!
    expect(now.boards.find((b) => b.id === stile)!.name).toBe('Hinge side')
    expect(now.blocks[0].renamed).toEqual([stile])
  })

  it('rename_part on a set divider relabels its position number in the same batch (R66 minor 1)', async () => {
    // A set divider's position is labelled with the divider's name; the screen's rename relabels it
    // (core withNames), and so does the connector's.
    const id = newDoor()
    const root = await rootOf(id)
    expect((await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })).body.ok).toBe(true)
    const [divider] = (await rootOf(id)).split!.dividers
    expect((await edit(id, 'set_divider_position', { divider_id: divider.divider_id, centre_in: 6 })).body.ok).toBe(true)
    const position = () => {
      const block = loadModel(id)!.blocks[0]
      const at = block.type === 'frame' && block.root.split?.spacing.kind === 'set' ? block.root.split.spacing.at : ''
      return loadModel(id)!.piece!.numbers.find((n) => n.name === at)!
    }
    expect(position().label).toBe('Mullion, centre from the left')
    const before = position().value

    const renamed = await edit(id, 'rename_part', { board_id: divider.divider_id, name: 'Centre stile' })
    expect(renamed.body).toMatchObject({ ok: true })
    expect(position().label).toBe('Centre stile, centre from the left')
    expect(position().value).toBe(before)
    expect(loadModel(id)!.boards.find((b) => b.id === divider.divider_id)!.name).toBe('Centre stile')
  })

  it('without rename_part a hand-typed name is put back by the next layout edit', async () => {
    // The reason rename_part adds the board to `renamed`: the contrast case.
    const id = newDoor()
    const model = loadModel(id)!
    const stile = model.blocks[0].type === 'frame' ? model.blocks[0].parts.stile_l : ''
    const { rev } = await layoutOf(id)
    const patched = await tool('apply_model_ops', { model_id: id, expected_rev: rev, ops: [{ op: 'update_board', id: stile, patch: { name: 'Spine' } }] })
    expect(patched.body.ok).toBe(true)
    const root = await rootOf(id)
    await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })
    expect(loadModel(id)!.boards.find((b) => b.id === stile)!.name).toBe('Left stile')
  })

  it('rename_part on a board no door names just renames it, and an unknown board is refused', async () => {
    const id = createModel('Loose').row.id
    const add = await tool('apply_model_ops', {
      model_id: id,
      expected_rev: 0,
      ops: [{
        op: 'add_board',
        board: { id: 'brd_LOOSEBOARD', name: 'Shelf', dims: { l: 30, w: 10, t: 0.75 }, species: 'spc_red_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } },
      }],
    })
    expect(add.body.ok).toBe(true)
    const renamed = await tool('rename_part', { model_id: id, expected_rev: 1, board_id: 'brd_LOOSEBOARD', name: 'Top shelf' })
    expect(renamed.body).toMatchObject({ ok: true, rev: 2 })
    expect(loadModel(id)!.boards[0].name).toBe('Top shelf')
    expect(loadModel(id)!.blocks).toEqual([])

    const unknown = await tool('rename_part', { model_id: id, expected_rev: 2, board_id: 'brd_ZZZZZZZZZZ', name: 'x' })
    expect(unknown.body.ok).toBe(false)
    expect(unknown.body.errors.length).toBeGreaterThan(0)
    const empty = await tool('rename_part', { model_id: id, expected_rev: 2, board_id: 'brd_LOOSEBOARD', name: '  ' })
    expect(empty.isError).toBe(true)
  })
})

describe('How I build through the connector', () => {
  it('get_how_i_build reads the shop defaults; set_how_i_build changes some and keeps the rest', async () => {
    const before = await tool('get_how_i_build', {})
    expect(before.isError).toBe(false)
    expect(before.body.doors).toMatchObject({ mullion_w: 'stile', glass_held: 'rout_after' })

    const set = await tool('set_how_i_build', { patch: { doors: { glass_held: 'in_groove' } } })
    expect(set.isError).toBe(false)
    expect(set.body.doors).toMatchObject({ mullion_w: 'stile', glass_held: 'in_groove' })
    expect(set.body.joints).toEqual(before.body.joints)
    expect((await tool('get_how_i_build', {})).body.doors.glass_held).toBe('in_groove')
    setHowIBuild({ doors: { glass_held: 'rout_after' } })

    const bad = await tool('set_how_i_build', { patch: { doors: { mullion_w: -3 } } })
    expect(bad.isError).toBe(true)
    expect(typeof bad.body.error).toBe('string')
    const unknown = await tool('set_how_i_build', { patch: { joints: { tenon_color: 'red' } } })
    expect(unknown.isError).toBe(true)
    expect(unknown.body.error).toContain('tenon_color')
  })

  it('set_how_i_build then split uses the new mullion width', async () => {
    const set = await tool('set_how_i_build', { patch: { doors: { mullion_w: 3 } } })
    expect(set.body.doors.mullion_w).toBe(3)

    const id = newDoor()
    const root = await rootOf(id)
    expect((await edit(id, 'split_section', { section_id: root.section_id, dir: 'mullions', count: 1 })).body.ok).toBe(true)
    const split = (await rootOf(id)).split!
    expect(split.width.value).toBe(3)
    const mullion = loadModel(id)!.boards.find((b) => b.id === split.dividers[0].divider_id)!
    expect(mullion.dims.w).toBe(3)
  })
})
