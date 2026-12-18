import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { SHOP_DEFAULTS, builtInSources, woodenRunners } from '@tenon/core'
import type { Model, ShopDefaults, Sources } from '@tenon/core'
import { openDb, getDb } from '../db.js'
import { listLibrary, seedStarterLibrary } from './library.js'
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
  it('is the built-in sources when How I build names nothing', () => {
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
