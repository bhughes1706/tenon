import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { SHOP_DEFAULTS, builtInSources, woodenRunners } from '@tenon/core'
import type { Model, ShopDefaults, Sources } from '@tenon/core'
import { openDb, getDb } from '../db.js'
import { listLibrary, seedStarterLibrary, updateHardwareEntry } from './library.js'
import { resolveSources } from './sources.js'

// Where a new cabinet's door, hinge and slide come from (build 2a, Task 15): the library entries How
// I build names where they are on the right shelf, otherwise the built-in ones, with a line in the log.

beforeAll(() => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-sources-')))
  seedStarterLibrary()
})

const say = vi.spyOn(console, 'error').mockImplementation(() => {})
afterEach(() => say.mockClear())

// A door built twice differs in the moment it was made (its meta): nothing else.
const sameBuild = (door: Model): Model => ({ ...door, meta: { ...door.meta, created_at: '', updated_at: '' } })
const same = (got: Sources, want: Sources, why?: string) =>
  expect({ ...got, door: sameBuild(got.door) }, why).toEqual({ ...want, door: sameBuild(want.door) })

const shop = (doors: Partial<ShopDefaults['doors']> = {}, drawers: Partial<ShopDefaults['drawers']> = {}): ShopDefaults => ({
  ...SHOP_DEFAULTS,
  doors: { ...SHOP_DEFAULTS.doors, ...doors },
  drawers: { ...SHOP_DEFAULTS.drawers, ...drawers },
})
const idOf = (shelf: string, pick: (i: ReturnType<typeof listLibrary>[number]) => boolean) => listLibrary(shelf).find(pick)!.id
const hardware = (key: string) => idOf('hardware', (i) => i.starter_key === key)

describe('resolveSources', () => {
  it('is the built-in sources when How I build names nothing and the shelf\'s starters are as seeded', () => {
    same(resolveSources(SHOP_DEFAULTS), builtInSources(SHOP_DEFAULTS))
    expect(say).not.toHaveBeenCalled()
  })

  it('uses the entries How I build names, where they are on the right shelf', () => {
    const slab = idOf('doors', (i) => i.name === 'Slab door')
    const got = resolveSources(shop({ cabinet_door: slab, hinge: hardware('hinge_inset') }, { slide: hardware('slide_under') }))
    expect(got.door.name).toBe('Slab door')
    expect(got.door.blocks.map((b) => b.type)).toEqual(['slab'])
    expect(got.hinge).toMatchObject({ name: 'Concealed hinge, inset', what: 'hinge', key: 'hinge_inset' })
    expect(got.slide).toMatchObject({ name: 'Undermount slide, full extension', what: 'slide', key: 'slide_under' })
    expect(say).not.toHaveBeenCalled()
  })

  it('takes runners as a slide, and a hinge or slide stored by build 1 as what its kind says', () => {
    const runners = { name: 'Runners', kind: 'runners', what: 'runners', mount: 'between', size: [0.75, 0.75, 0.75] }
    const butt = { name: 'Old butt hinge', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null }
    const put = (id: string, doc: unknown) =>
      getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES (?, 'hardware', ?, ?, 't', 't')")
        .run(id, (doc as { name: string }).name, JSON.stringify(doc))
    put('lib_RUNNERS0001', runners)
    put('lib_OLDBUTT0001', butt)
    const got = resolveSources(shop({ hinge: 'lib_OLDBUTT0001' }, { slide: 'lib_RUNNERS0001' }))
    expect(got.hinge).toMatchObject({ name: 'Old butt hinge', what: 'hinge', mount: 'edge' }) // as the schema reads a build 1 type
    expect(got.slide).toMatchObject({ name: 'Runners', what: 'runners' })
    expect(say).not.toHaveBeenCalled()
  })

  it('falls back to the built-in one, with one line in the log, for an id that is not what it should be', () => {
    const builtIn = builtInSources(SHOP_DEFAULTS)
    const slab = idOf('doors', (i) => i.name === 'Slab door')
    const bank = idOf('cases', (i) => i.starter_key === 'drawer_bank')
    const cases: [string, Partial<ShopDefaults['doors']>, Partial<ShopDefaults['drawers']>][] = [
      ['a door that is not there', { cabinet_door: 'lib_ZZZZZZZZZZ' }, {}],
      ['a cabinet where a door goes', { cabinet_door: bank }, {}],
      ['a hinge where a door goes', { cabinet_door: hardware('hinge_ff_half') }, {}],
      ['a door where a slide goes', {}, { slide: slab }],
      ['a pull where a hinge goes', { hinge: hardware('bar_pull') }, {}],
      ['a hinge where a slide goes', {}, { slide: hardware('hinge_ff_half') }],
    ]
    for (const [what, doors, drawers] of cases) {
      same(resolveSources(shop(doors, drawers)), builtIn, what) // each one falls back, the other two are built-in anyway
      expect(say, what).toHaveBeenCalledTimes(1)
      expect(String(say.mock.calls[0][0]), what).toContain('how_i_build')
      say.mockClear()
    }
  })

  it('falls back to the built-in door for an entry on the Doors shelf that is not one door', () => {
    // Two blocks: a door and another.
    const shaker = getDb().prepare("SELECT doc FROM library_items WHERE starter_key = 'shaker'").get() as { doc: string }
    const doc = JSON.parse(shaker.doc) as { blocks: Record<string, unknown>[] }
    doc.blocks.push({ ...doc.blocks[0], id: 'blk_second_one' })
    getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES ('lib_TWOBLOCKS01', 'doors', 'Two blocks', ?, 't', 't')")
      .run(JSON.stringify(doc))
    const got = resolveSources(shop({ cabinet_door: 'lib_TWOBLOCKS01' }))
    expect(sameBuild(got.door)).toEqual(sameBuild(builtInSources(SHOP_DEFAULTS).door))
    expect(say).toHaveBeenCalledTimes(1)
    expect(String(say.mock.calls[0][0])).toContain('isn\'t a door')
  })

  it('the built-in hinge follows the fit when How I build names none', () => {
    expect(resolveSources(shop({ cabinet_fit: 'inset' })).hinge.key).toBe('hinge_inset')
    expect(resolveSources(shop({ cabinet_fit: 'overlay' })).hinge.key).toBe('hinge_ff_half')
  })

  it("How I build's wooden runners are the runners from its own clearances, with nothing in the log", () => {
    const runners = shop({}, { slide: 'runners', runner_side: 0.0625, runner_top: 0.125 })
    expect(resolveSources(runners).slide).toEqual(woodenRunners(runners))
    expect(resolveSources(runners).slide.slide).toMatchObject({ side_clear: 0.0625, top_clear: 0.125 })
    expect(say).not.toHaveBeenCalled()
  })
})

describe('the default hinge and slide: the Hardware shelf entries (final review I2)', () => {
  // With How I build naming no hinge or slide, a new cabinet takes the Hardware shelf's starter entry for
  // the role (spec §5.5–5.6), as he has edited it; the copy in code only when that entry is gone or can't
  // be used. Each test puts the shelf back as it found it.
  type Row = { id: string; shelf: string; name: string; doc: string; created_at: string; updated_at: string; starter_key: string }
  const rowOf = (id: string) => getDb().prepare('SELECT id, shelf, name, doc, created_at, updated_at, starter_key FROM library_items WHERE id = ?').get(id) as Row
  const putBack = (row: Row) => {
    getDb().prepare('DELETE FROM library_items WHERE id = ?').run(row.id)
    getDb().prepare('INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at, starter_key) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.id, row.shelf, row.name, row.doc, row.created_at, row.updated_at, row.starter_key)
  }
  const gone = (id: string) => getDb().prepare('DELETE FROM library_items WHERE id = ?').run(id)
  const builtIn = (s: ShopDefaults) => builtInSources(s)

  it('the slide is the shelf\'s side-mount starter, as he edited it', () => {
    const was = rowOf(hardware('slide_side_full'))
    try {
      updateHardwareEntry(was.id, { slide: { side_clear: 0.4375 }, unit_cost: 21 })
      const got = resolveSources(SHOP_DEFAULTS).slide
      expect(got).toMatchObject({ key: 'slide_side_full', unit_cost: 21 })
      expect(got.slide?.side_clear).toBe(0.4375)
      expect(say).not.toHaveBeenCalled()
    } finally {
      putBack(was)
    }
  })

  it('with the side-mount starter gone from the shelf, the slide is the built-in one, with a line in the log', () => {
    const was = rowOf(hardware('slide_side_full'))
    try {
      gone(was.id)
      expect(resolveSources(SHOP_DEFAULTS).slide).toEqual(builtIn(SHOP_DEFAULTS).slide)
      expect(say).toHaveBeenCalledTimes(1)
      expect(String(say.mock.calls[0][0])).toContain('how_i_build')
      expect(String(say.mock.calls[0][0])).toContain('slide_side_full')
    } finally {
      putBack(was)
    }
  })

  it('the hinge is the shelf\'s starter for the fit, as he edited it', () => {
    for (const [fit, key] of [['overlay', 'hinge_ff_half'], ['inset', 'hinge_inset']] as const) {
      const was = rowOf(hardware(key))
      try {
        updateHardwareEntry(was.id, { unit_cost: 7.5, hinge: { from_ends: 2.5 } })
        const got = resolveSources(shop({ cabinet_fit: fit })).hinge
        expect(got, fit).toMatchObject({ key, unit_cost: 7.5 })
        expect(got.hinge?.from_ends, fit).toBe(2.5)
        expect(say, fit).not.toHaveBeenCalled()
      } finally {
        putBack(was)
      }
    }
  })

  it('with the starter hinge for the fit gone, or not a hinge, the hinge is the built-in one, with a line in the log', () => {
    for (const [fit, key] of [['overlay', 'hinge_ff_half'], ['inset', 'hinge_inset']] as const) {
      const s = shop({ cabinet_fit: fit })
      const was = rowOf(hardware(key))
      try {
        gone(was.id)
        expect(resolveSources(s).hinge, fit).toEqual(builtIn(s).hinge)
        expect(say, fit).toHaveBeenCalledTimes(1)
        expect(String(say.mock.calls[0][0]), fit).toContain(key)
        say.mockClear()
        // Stored as something that isn't a hinge (a pull, under the starter's key): it can't be used.
        putBack({ ...was, doc: JSON.stringify({ ...JSON.parse(was.doc), kind: 'bar_pull', what: 'pull', hinge: null }) })
        expect(resolveSources(s).hinge, fit).toEqual(builtIn(s).hinge)
        expect(say, fit).toHaveBeenCalledTimes(1)
        say.mockClear()
      } finally {
        putBack(was)
      }
    }
  })
})
