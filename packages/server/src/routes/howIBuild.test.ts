import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { SHOP_DEFAULTS } from '@tenon/core'
import type { ShopDefaults } from '@tenon/core'
import { openDb, getDb } from '../db.js'
import { getHowIBuild } from '../lib/howIBuild.js'
import { listLibrary, seedStarterLibrary } from '../lib/library.js'
import howIBuildRouter from './howIBuild.js'

// The REST face of "How I build" (build 1, Task 12): the shop's defaults, stored as the settings
// row how_i_build and always read through ShopDefaultsSchema, over a real temp-dir SQLite and a
// real (ephemeral-port) express app.

let server: Server
let base: string

beforeAll(async () => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-how-i-build-')))
  seedStarterLibrary() // the library entries a setting may name
  const app = express()
  app.use(express.json())
  app.use('/api/how-i-build', howIBuildRouter)
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()) })
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/how-i-build`
})

afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()) }))

const forget = () => getDb().prepare("DELETE FROM settings WHERE key = 'how_i_build'").run()
afterEach(() => {
  forget()
  vi.restoreAllMocks()
})

const call = async (method: string, body?: unknown) => {
  const res = await fetch(base, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

const stored = () => (getDb().prepare("SELECT value FROM settings WHERE key = 'how_i_build'").get() as { value: string } | undefined)?.value

describe('/api/how-i-build', () => {
  it('GET gives the defaults on a fresh db', async () => {
    const r = await call('GET')
    expect(r.status).toBe(200)
    expect(r.body).toEqual(SHOP_DEFAULTS)
    expect(stored()).toBeUndefined() // reading stores nothing
  })

  it('PUT a partial saves and GET returns the whole', async () => {
    const first = await call('PUT', { doors: { glass_held: 'in_groove' } })
    expect(first.status).toBe(200)
    const whole: ShopDefaults = {
      ...SHOP_DEFAULTS,
      doors: { ...SHOP_DEFAULTS.doors, glass_held: 'in_groove' },
    }
    expect(first.body).toEqual(whole)
    expect((await call('GET')).body).toEqual(whole)

    // A second partial adds to the first, in another section and in the same one.
    const second = await call('PUT', { joints: { tenon_len_fraction: 0.5 }, doors: { mullion_w: 2 } })
    expect(second.status).toBe(200)
    expect(second.body).toEqual({
      ...SHOP_DEFAULTS,
      joints: { ...SHOP_DEFAULTS.joints, tenon_len_fraction: 0.5 },
      doors: { ...SHOP_DEFAULTS.doors, glass_held: 'in_groove', mullion_w: 2 },
    })
    expect((await call('GET')).body).toEqual(second.body)
    expect(getHowIBuild()).toEqual(second.body)

    // A whole one replaces them all.
    expect((await call('PUT', SHOP_DEFAULTS)).body).toEqual(SHOP_DEFAULTS)
  })

  it('PUT takes cases and drawers, and refuses an id on the wrong shelf', async () => {
    const hardware = (key: string) => listLibrary('hardware').find((i) => i.starter_key === key)!.id
    const door = listLibrary('doors').find((i) => i.name === 'Slab door')!.id
    const bank = listLibrary('cases')[0].id

    const saved = await call('PUT', { cases: { base_h: 5 }, drawers: { slide: hardware('slide_under'), bottom_up: 0.375 } })
    expect(saved.status).toBe(200)
    expect(saved.body.cases).toEqual({ ...SHOP_DEFAULTS.cases, base_h: 5 })
    expect(saved.body.drawers).toEqual({ ...SHOP_DEFAULTS.drawers, slide: hardware('slide_under'), bottom_up: 0.375 })
    expect((await call('GET')).body).toEqual(saved.body)
    expect(JSON.parse(stored()!).cases.base_h).toBe(5)

    for (const [body, words] of [
      [{ doors: { cabinet_door: bank } }, "That door isn't on the Doors shelf."],
      [{ doors: { hinge: door } }, "That isn't a hinge on the Hardware shelf."],
      [{ drawers: { slide: hardware('hinge_ff_half') } }, "That isn't a slide on the Hardware shelf."],
    ] as const) {
      const r = await call('PUT', body)
      expect(r.status).toBe(400)
      expect(r.body.error).toBe(words)
    }
    expect((await call('GET')).body).toEqual(saved.body) // the refused ones saved nothing
    const unknown = await call('PUT', { cases: { colour: 'red' } })
    expect(unknown.status).toBe(400)
    expect(unknown.body.error).toContain('The settings in cases are stock')
  })

  it('PUT an unknown key is 400 with a message', async () => {
    const top = await call('PUT', { colour: 'red' })
    expect(top.status).toBe(400)
    expect(top.body.error).toContain('colour')
    expect(top.body.error).toMatch(/isn't a How I build setting/)

    const nested = await call('PUT', { joints: { tenon_thickness: 0.4 } })
    expect(nested.status).toBe(400)
    expect(nested.body.error).toContain('joints.tenon_thickness')
    expect(nested.body.error).toContain('tenon_t_fraction') // it lists the ones there are

    // Nothing was saved by either.
    expect(stored()).toBeUndefined()
    expect((await call('GET')).body).toEqual(SHOP_DEFAULTS)
  })

  it('PUT a value that is out of range, or a body that is not an object, is 400 and saves nothing', async () => {
    const range = await call('PUT', { joints: { tenon_t_fraction: 2 } })
    expect(range.status).toBe(400)
    expect(range.body.error).toContain('joints.tenon_t_fraction')

    const kind = await call('PUT', { doors: { glass_held: 'glued' } })
    expect(kind.status).toBe(400)
    expect(kind.body.error).toContain('doors.glass_held')

    const list = await call('PUT', [])
    expect(list.status).toBe(400)
    expect(list.body.error).toMatch(/object/)
    expect(stored()).toBeUndefined()
  })

  it('a stored value that no longer parses falls back to the defaults, and says so', async () => {
    const say = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const bad of ['{"joints":{"tenon_t_fraction":"a third"}}', '{"colour":"red"}', 'not json at all', '"a string"']) {
      getDb().prepare("INSERT INTO settings (key, value) VALUES ('how_i_build', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(bad)
      expect(getHowIBuild()).toEqual(SHOP_DEFAULTS)
      expect((await call('GET')).body).toEqual(SHOP_DEFAULTS)
    }
    expect(say).toHaveBeenCalled()
    expect(String(say.mock.calls[0][0])).toContain('how_i_build')

    // A PUT then merges into the defaults, not into the bad value, and mends the row.
    const r = await call('PUT', { doors: { glass_t: 0.25 } })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, glass_t: 0.25 } })
    expect(JSON.parse(stored()!)).toEqual(r.body)
  })
})
