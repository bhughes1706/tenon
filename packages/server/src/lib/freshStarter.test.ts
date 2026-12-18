import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { openDb, getDb } from '../db.js'
import { createModel, listModels } from './modelService.js'
import { LibraryError, listLibrary, seedStarterLibrary } from './library.js'
import { RulesRefuseShelving } from './shelvedDoc.js'
import * as shelved from './shelvedDoc.js'
import * as sources from './sources.js'

// A starter built fresh when a model is started from it (build 2a, Task 15): only a refusal of the
// starter itself becomes the person's 400. Anything else is a fault, and is let through. The real
// refusals are in library.test.ts; these two need a fault that can't be got from a setting.

// Each is its real self until a test says otherwise.
vi.mock('./sources.js', async (original) => {
  const real = await original<typeof import('./sources.js')>()
  return { ...real, resolveSources: vi.fn(real.resolveSources) }
})
vi.mock('./shelvedDoc.js', async (original) => {
  const real = await original<typeof import('./shelvedDoc.js')>()
  return { ...real, shelvedDoc: vi.fn(real.shelvedDoc) }
})

beforeAll(() => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-fresh-starter-')))
  seedStarterLibrary()
})
afterEach(() => vi.mocked(sources.resolveSources).mockClear())

const bank = () => listLibrary('cases').find((i) => i.starter_key === 'drawer_bank')!.id
const modelCount = () => (getDb().prepare('SELECT COUNT(*) AS n FROM models').get() as { n: number }).n

describe('starting a built-in starter', () => {
  it('lets a fault through: it is not a refusal, and nothing is made or hidden in the log', () => {
    const say = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const fault = new TypeError('the database went away')
      vi.mocked(sources.resolveSources).mockImplementationOnce(() => {
        throw fault
      })
      expect(() => createModel('Faulty', null, bank())).toThrowError(fault)
      expect(modelCount()).toBe(0)
      expect(say).not.toHaveBeenCalled()
      // The next one is as usual.
      expect(createModel('Fine', null, bank()).row.name).toBe('Fine')
    } finally {
      say.mockRestore()
    }
  })

  it('refuses a fresh starter the rules refuse in the same words as one that cannot be built', () => {
    const rules = ["Back has no room between Left side's right edge (9 1/4″) and Right side's left edge (8 3/4″). Make Left side and Right side thinner, or make the piece wider."]
    vi.mocked(shelved.shelvedDoc).mockImplementationOnce(() => {
      throw new RulesRefuseShelving("The piece can't go on the shelf while the rules are refusing it: ... Fix that, then save again.", 'Drawer bank, four drawers', rules)
    })
    const before = modelCount()
    let refused: unknown
    try {
      createModel('Refused', null, bank())
    } catch (e) {
      refused = e
    }
    expect(refused).toBeInstanceOf(LibraryError)
    expect((refused as LibraryError).status).toBe(400)
    expect((refused as LibraryError).message).toBe(`"Drawer bank, four drawers" can't be built with How I build as it is: ${rules[0]}`)
    expect(modelCount()).toBe(before)
    expect(listModels().some((m) => m.name === 'Refused')).toBe(false)
  })
})
