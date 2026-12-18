import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { SHOP_DEFAULTS } from '@tenon/core'
import { openDb, getDb } from '../db.js'
import { HowIBuildError, getHowIBuild, setHowIBuild } from './howIBuild.js'
import { listLibrary, seedStarterLibrary } from './library.js'

// How I build as the service reads and writes it (build 1, Task 12; build 2a, Task 15): the words it
// uses for a setting that isn't one, and the library ids it takes for the door, hinge and slide.

beforeAll(() => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-how-i-build-lib-')))
  seedStarterLibrary()
})
afterEach(() => getDb().prepare("DELETE FROM settings WHERE key = 'how_i_build'").run())

const refusal = (body: unknown): string => {
  try {
    setHowIBuild(body)
  } catch (e) {
    expect(e).toBeInstanceOf(HowIBuildError)
    return (e as HowIBuildError).message
  }
  throw new Error('How I build took what it should have refused')
}

describe('the words for a setting that is not one', () => {
  it('list the settings of every section: cases and drawers too', () => {
    const sections = Object.keys(SHOP_DEFAULTS) as (keyof typeof SHOP_DEFAULTS)[]
    expect(sections).toEqual(['joints', 'doors', 'cases', 'drawers'])
    for (const section of sections) {
      const words = refusal({ [section]: { colour: 'red' } })
      expect(words).toContain(`${section}.colour isn't a How I build setting.`)
      expect(words).toContain(`The settings in ${section} are ${Object.keys(SHOP_DEFAULTS[section]).join(', ')}.`)
    }
    // The ones that were left out before: a case's base height, a drawer's slide.
    expect(refusal({ cases: { colour: 1 } })).toContain('base_h')
    expect(refusal({ drawers: { colour: 1 } })).toContain('slide')
  })

  it('name the sections there are, in a sentence that reads', () => {
    expect(refusal({ colour: 'red' })).toBe(
      "colour isn't a How I build setting. How I build has the sections joints, doors, cases and drawers.",
    )
  })
})

describe('the library ids How I build takes', () => {
  const door = (name: string) => listLibrary('doors').find((i) => i.name === name)!.id
  const hardware = (key: string) => listLibrary('hardware').find((i) => i.starter_key === key)!.id
  const bank = () => listLibrary('cases').find((i) => i.starter_key === 'drawer_bank')!.id

  it('How I build takes cases and drawers, and refuses an id on the wrong shelf', () => {
    // The two new sections save, merged into what is there.
    const saved = setHowIBuild({ cases: { base_h: 5, joint: 'rabbet' }, drawers: { bottom_up: 0.375 } })
    expect(saved.cases).toEqual({ ...SHOP_DEFAULTS.cases, base_h: 5, joint: 'rabbet' })
    expect(saved.drawers).toEqual({ ...SHOP_DEFAULTS.drawers, bottom_up: 0.375 })
    expect(getHowIBuild()).toEqual(saved)

    // The right ids are taken: a door from the Doors shelf, a hinge and a slide (or runners) from Hardware.
    const ok = setHowIBuild({ doors: { cabinet_door: door('Slab door'), hinge: hardware('hinge_inset') }, drawers: { slide: hardware('slide_under') } })
    expect(ok.doors).toMatchObject({ cabinet_door: door('Slab door'), hinge: hardware('hinge_inset') })
    expect(ok.drawers.slide).toBe(hardware('slide_under'))
    // ...and null puts the built-in one back.
    expect(setHowIBuild({ doors: { cabinet_door: null, hinge: null }, drawers: { slide: null } }).doors).toMatchObject({ cabinet_door: null, hinge: null })

    // The wrong shelf, or no such entry, is refused in shop words, and nothing is saved.
    const before = getHowIBuild()
    expect(refusal({ doors: { cabinet_door: bank() } })).toBe("That door isn't on the Doors shelf.")
    expect(refusal({ doors: { cabinet_door: hardware('hinge_inset') } })).toBe("That door isn't on the Doors shelf.")
    expect(refusal({ doors: { cabinet_door: 'lib_ZZZZZZZZZZ' } })).toBe("That door isn't on the Doors shelf.")
    expect(refusal({ doors: { hinge: door('Slab door') } })).toBe("That isn't a hinge on the Hardware shelf.")
    expect(refusal({ doors: { hinge: hardware('bar_pull') } })).toBe("That isn't a hinge on the Hardware shelf.")
    expect(refusal({ drawers: { slide: hardware('hinge_inset') } })).toBe("That isn't a slide on the Hardware shelf.")
    expect(refusal({ drawers: { slide: door('Slab door') } })).toBe("That isn't a slide on the Hardware shelf.")
    expect(refusal({ cases: { base_h: 6 }, drawers: { slide: 'lib_ZZZZZZZZZZ' } })).toBe("That isn't a slide on the Hardware shelf.")
    expect(getHowIBuild()).toEqual(before) // not even the base height that came with it
  })

  it('takes a hinge stored by build 1, and a runners entry, as the right kind', () => {
    const put = (id: string, doc: { name: string }) =>
      getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES (?, 'hardware', ?, ?, 't', 't')").run(id, doc.name, JSON.stringify(doc))
    put('lib_OLDBUTT0002', { name: 'Old butt hinge 2', kind: 'butt_hinge', size: [3, 1, 0.125] } as { name: string })
    put('lib_RUNNERS0002', { name: 'Runners 2', kind: 'runners', what: 'runners', mount: 'between', size: [0.75, 0.75, 0.75] } as { name: string })
    expect(setHowIBuild({ doors: { hinge: 'lib_OLDBUTT0002' }, drawers: { slide: 'lib_RUNNERS0002' } }).doors.hinge).toBe('lib_OLDBUTT0002')
  })

  it('takes wooden runners for the slide, with no library entry, and a word that is neither is refused', () => {
    expect(setHowIBuild({ drawers: { slide: 'runners' } }).drawers.slide).toBe('runners')
    expect(getHowIBuild().drawers.slide).toBe('runners')
    expect(refusal({ drawers: { slide: 'rails' } })).toContain('drawers.slide')
    expect(getHowIBuild().drawers.slide).toBe('runners')
  })

  it('checks only the ids it is sent: a setting saved with an entry since deleted does not stop another being saved', () => {
    const slide = hardware('slide_under')
    setHowIBuild({ drawers: { slide } })
    getDb().prepare('DELETE FROM library_items WHERE id = ?').run(slide)
    expect(setHowIBuild({ cases: { base_h: 5 } }).drawers.slide).toBe(slide)
    // Sent again, it is refused.
    expect(refusal({ drawers: { slide } })).toBe("That isn't a slide on the Hardware shelf.")
  })

  it('refuses an entry on the Doors shelf that is not one door, in the words the entry gives', () => {
    const shaker = getDb().prepare("SELECT doc FROM library_items WHERE starter_key = 'shaker'").get() as { doc: string }
    const doc = JSON.parse(shaker.doc) as { blocks: Record<string, unknown>[] }
    doc.blocks.push({ ...doc.blocks[0], id: 'blk_second_one' })
    getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES ('lib_TWOBLOCKS02', 'doors', 'Two blocks', ?, 't', 't')")
      .run(JSON.stringify(doc))
    expect(refusal({ doors: { cabinet_door: 'lib_TWOBLOCKS02' } })).toBe("That library entry isn't a door: it holds 2 blocks.")
  })
})
