import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildStarterPieces, evaluateRules } from '@tenon/core'
import type { Model } from '@tenon/core'
import { openDb, getDb } from '../db.js'
import { createModel, getCutlist, listModels, loadModel, applyOpsCommit } from './modelService.js'
import {
  LibraryError, deleteLibraryItem, getLibraryItem, listLibrary, renameLibraryItem, saveToLibrary,
  seedStarterLibrary,
} from './library.js'

// Integration tests over a real temp-dir SQLite (migrations included): the library of starter
// doors and hardware, and the one place a model is made from a library item (designer part A,
// Task 11). Seeding is idempotent, so any test may call it to be sure the starters are there.

const JOB = 'job_LIBRARYJOB'

beforeAll(() => {
  openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-library-')))
  getDb().prepare("INSERT INTO jobs (id, title, status) VALUES (?, 'Library job', 'lead')").run(JOB)
})

function starterId(name: string): string {
  seedStarterLibrary()
  const item = listLibrary('doors').find((i) => i.name === name)
  if (!item) throw new Error(`the starter "${name}" is not on the Doors shelf`)
  return item.id
}

const rawModel = (id: string) => getDb().prepare('SELECT * FROM models WHERE id = ?').get(id)
const docOf = (itemId: string) => getLibraryItem(itemId)!.doc as Model

describe('seedStarterLibrary', () => {
  it('seeds nine doors and ten hardware types once', () => {
    expect(seedStarterLibrary()).toBe(19)
    expect(listLibrary('doors').map((i) => i.name)).toEqual([
      'Three-panel door', 'Shaker cabinet door', 'Two panels side by side', 'Four-panel door', 'Five-panel door',
      'Six-panel door', 'Two over one', 'Glass over panel', 'Slab door',
    ])
    expect(listLibrary('hardware')).toHaveLength(10)
    expect(listLibrary()).toHaveLength(19)

    // Each door is kept with the key core gives its starter; the hardware has none.
    const keys = getDb().prepare('SELECT shelf, starter_key FROM library_items ORDER BY created_at, rowid').all() as
      { shelf: string; starter_key: string | null }[]
    expect(keys.filter((k) => k.shelf === 'doors').map((k) => k.starter_key)).toEqual(
      buildStarterPieces().filter((p) => p.shelf === 'doors').map((p) => p.key), // the cabinets wait for Task 15
    )
    expect(keys.filter((k) => k.shelf === 'cases')).toEqual([])
    expect(keys.filter((k) => k.shelf === 'hardware').every((k) => k.starter_key === null)).toBe(true)

    // A second call finds them seeded and inserts nothing.
    expect(seedStarterLibrary()).toBe(0)
    expect(listLibrary()).toHaveLength(19)
  })

  it('stores each starter the way saving would: no copies, rev 0, no job, no origin', () => {
    for (const { id } of listLibrary('doors')) {
      const doc = docOf(id)
      expect(doc.rev).toBe(0)
      expect(doc.boards.some((b) => b.generated)).toBe(false)
      expect(doc.joints.some((j) => j.generated)).toBe(false)
      expect(doc.piece?.from).toBeNull()
      expect(doc.meta.notes).toBe('')
    }
  })

  it('lists the hardware shelf with each type, so the tray needs no second request', () => {
    const flush = listLibrary('hardware').find((i) => i.name === 'Flush cup pull, 2″ round')!
    expect(flush.hardware_type).toMatchObject({ kind: 'flush_pull', size: [2, 2, 0.125] })
    expect(listLibrary('doors')[0].hardware_type).toBeUndefined()
  })
})

describe('createModel from a library item', () => {
  it('a model made from the three-panel door evaluates', () => {
    const libId = starterId('Three-panel door')
    const { row } = createModel('Pocket door', null, libId)

    expect(row.rev).toBe(0)
    expect(row.name).toBe('Pocket door')
    const model = loadModel(row.id)!
    expect(model.name).toBe('Pocket door')
    expect(model.id).toBe(row.id)
    expect(model.id).not.toBe(docOf(libId).id)
    expect(model.piece?.from).toEqual({ library_id: libId, name: 'Three-panel door' })
    expect(model.rev).toBe(0)
    expect(model.meta).toEqual({ notes: '', created_at: row.created_at, updated_at: row.created_at }) // fresh, not the item's

    // Its three panels are ordinary boards of the door's block, not copies the rules make.
    expect(model.boards.filter((b) => b.kind === 'panel')).toHaveLength(3)
    expect(model.boards.some((b) => b.generated)).toBe(false)
    expect(model.blocks).toHaveLength(1)
    // Ids of boards, joints, openings and blocks are the item's own.
    const item = docOf(libId)
    expect(model.boards.map((b) => b.id)).toEqual(item.boards.map((b) => b.id))
    expect(model.joints.map((j) => j.id)).toEqual(item.joints.map((j) => j.id))
    expect(model.openings.map((o) => o.id)).toEqual(item.openings.map((o) => o.id))
    expect(model.blocks.map((b) => b.id)).toEqual(item.blocks.map((b) => b.id))
    expect(model.boards.some((b) => b.id === 'brd_three_panel_1')).toBe(true)
    expect(model.joints.some((j) => j.id === 'jnt_three_panel_1')).toBe(true)
    expect(model.openings.some((o) => o.id === 'opn_three_panel_2')).toBe(true)

    const cut = getCutlist(row.id)!
    expect(cut.rows.length).toBeGreaterThan(0)
  })

  it('a door from the shelf is a new piece in the job', () => {
    const first = createModel('Pocket door', JOB, starterId('Three-panel door')).row
    const before = rawModel(first.id)

    const second = createModel('Shaker cabinet door', JOB, starterId('Shaker cabinet door')).row

    expect(rawModel(first.id)).toEqual(before) // byte for byte: the piece that was open is not touched
    expect(second.id).not.toBe(first.id)
    expect(second.job_id).toBe(JOB)
    expect(loadModel(second.id)?.piece?.from?.name).toBe('Shaker cabinet door')
    expect(listModels(JOB).map((m) => m.id).sort()).toEqual([first.id, second.id].sort())
  })

  it('puts the item’s hardware on the job’s list when it is made into a job', () => {
    // A piece with a pull on its front, saved to the shelf.
    const { row: src } = createModel('Pulled slab')
    const out = applyOpsCommit(src.id, 0, [
      {
        op: 'add_board',
        board: {
          id: 'brd_slab_pull', name: 'Slab', dims: { l: 30, w: 20, t: 0.75 }, species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
      {
        op: 'add_hardware',
        placement: {
          id: 'hwp_pull_one',
          type: { name: 'Bar pull, 5″', kind: 'bar_pull', size: [5.5, 0.5, 1.25] },
          on: 'brd_slab_pull', face: 'front', u: { from: 'min', dist: 10 }, v: { from: 'min', dist: 10 },
        },
      },
    ])!
    expect(out.result.errors).toEqual([])
    const item = saveToLibrary({ shelf: 'parts', name: 'Pulled slab', modelId: src.id })

    const { row } = createModel('Pulled slab for the job', JOB, item.id)
    const lines = getDb()
      .prepare('SELECT item, qty, from_drawing FROM hardware WHERE model_id = ?')
      .all(row.id)
    expect(lines).toEqual([{ item: 'Bar pull, 5″', qty: 1, from_drawing: 1 }])
  })

  it('refuses a hardware item, and says how to use it', () => {
    seedStarterLibrary()
    const hw = listLibrary('hardware')[0]
    let thrown: unknown
    try { createModel('Nope', null, hw.id) } catch (e) { thrown = e }
    expect(thrown).toBeInstanceOf(LibraryError)
    expect((thrown as LibraryError).status).toBe(400)
    expect((thrown as LibraryError).message).toContain(
      `"${hw.name}" is a hardware type, not a piece; add it to a part with add_hardware`,
    )
    expect(listModels().some((m) => m.name === 'Nope')).toBe(false)
  })

  it('refuses an unknown item, and says where the ids are', () => {
    let thrown: unknown
    try { createModel('Nope', null, 'lib_ZZZZZZZZZZ') } catch (e) { thrown = e }
    expect(thrown).toBeInstanceOf(LibraryError)
    expect((thrown as LibraryError).status).toBe(404)
    expect((thrown as LibraryError).message).toMatch(/lib_ZZZZZZZZZZ.*list_library/)
  })

  it('keeps the two-argument behaviour: an empty model at rev 0', () => {
    const { row } = createModel('Plain', JOB)
    const model = loadModel(row.id)!
    expect(model.boards).toEqual([])
    expect(model.piece).toBeNull()
  })
})

describe('saveToLibrary', () => {
  it('saving strips generated copies', () => {
    const { row } = createModel('Pocket door to keep', null, starterId('Three-panel door'))
    // The starters hold no copies the rules make, so give the door something that repeats: a peg
    // up the door's side, three of it, joined to the left stile.
    const piece = (at: 'min' | 'max') => ({ of: 'piece', at })
    const pegged = applyOpsCommit(row.id, 0, [
      {
        op: 'add_board',
        board: {
          id: 'brd_peg', name: 'Peg', species: 'spc_white_oak', dims: { l: 2, w: 1, t: 1 }, transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
          place: {
            kind: 'axes',
            x: { rule: 'span', from: { of: 'brd_three_panel_1', at: 'max' }, to: { of: 'brd_three_panel_2', at: 'min' } },
            y: { rule: 'repeat', count: 3, from: piece('min'), to: piece('max') },
            z: { rule: 'at', mine: 'min', to: piece('min') },
          },
        },
      },
      { op: 'add_joint', joint: { id: 'jnt_peg', type: 'butt', a: 'brd_three_panel_1', b: 'brd_peg', params: {} } },
    ])!
    expect(pegged.result.errors).toEqual([])
    const made = loadModel(row.id)!
    expect(made.boards.some((b) => b.generated)).toBe(true) // the starting point has copies
    expect(made.joints.some((j) => j.generated)).toBe(true)

    const item = saveToLibrary({ shelf: 'doors', name: 'My pocket door', modelId: row.id })
    const stored = getLibraryItem(item.id)!.doc as Model

    expect(stored.boards.some((b) => b.generated)).toBe(false)
    expect(stored.joints.some((j) => j.generated)).toBe(false)
    expect(stored.boards.length).toBeLessThan(made.boards.length)
    expect(stored.boards.some((b) => b.id === 'brd_peg')).toBe(true) // the peg itself is kept
    expect(stored.rev).toBe(0)
    expect(stored.piece?.from).toBeNull() // the shelf item is not a copy of anything
    // It evaluates back to the boards it was saved from.
    expect(evaluateRules(stored).model.boards).toEqual(made.boards)
    // The job it sat in does not travel with it: the doc has no job, and the model is untouched.
    expect(loadModel(row.id)).toEqual(made)
  })

  it('save needs exactly one source', () => {
    const { row } = createModel('Source')
    const hw = { name: 'Knob', kind: 'knob', size: [1, 1, 1] }
    for (const input of [
      { shelf: 'doors', name: 'Both', modelId: row.id, hardwareType: hw },
      { shelf: 'doors', name: 'Neither' },
    ]) {
      expect(() => saveToLibrary(input)).toThrowError(LibraryError)
      expect(() => saveToLibrary(input)).toThrowError(/exactly one of model_id or hardware_type/)
    }
    expect(listLibrary().some((i) => i.name === 'Both' || i.name === 'Neither')).toBe(false)
  })

  it('a piece goes on a piece shelf and hardware on the hardware shelf', () => {
    const { row } = createModel('Source')
    const hw = { name: 'Knob', kind: 'knob', size: [1, 1, 1] }
    expect(() => saveToLibrary({ shelf: 'hardware', name: 'Wrong', modelId: row.id })).toThrowError(
      /hardware shelf holds hardware types/,
    )
    expect(() => saveToLibrary({ shelf: 'doors', name: 'Wrong', hardwareType: hw })).toThrowError(
      /hardware type goes on the hardware shelf/,
    )
    expect(() => saveToLibrary({ shelf: 'attic', name: 'Wrong', modelId: row.id })).toThrowError(
      /doors, cases, drawers, parts, hardware/,
    )
    expect(() => saveToLibrary({ shelf: 'doors', name: '  ', modelId: row.id })).toThrowError(/name/)
    expect(() => saveToLibrary({ shelf: 'doors', name: 'Ghost', modelId: 'mdl_ZZZZZZZZZZ' })).toThrowError(
      /mdl_ZZZZZZZZZZ.*list_models/,
    )
  })

  it('parses a hardware type strictly before storing it', () => {
    expect(() =>
      saveToLibrary({ shelf: 'hardware', name: 'Bad', hardwareType: { name: 'Bad', kind: 'knob', size: [1, 0, 1] } }),
    ).toThrowError(/hardware_type.*size/)
    expect(() =>
      saveToLibrary({ shelf: 'hardware', name: 'Bad', hardwareType: { name: 'Bad', kind: 'knob', size: [1, 1, 1], colour: 'red' } }),
    ).toThrowError(/hardware_type.*colour/)

    const item = saveToLibrary({
      shelf: 'hardware', name: 'Brass knob', hardwareType: { name: 'Brass knob', kind: 'knob', size: [1, 1, 1] },
    })
    // Defaults are filled in by the parse: what and mount from its kind, and the rest as a plain item.
    expect(item.doc).toEqual({
      name: 'Brass knob', kind: 'knob', what: 'knob', mount: 'face', size: [1, 1, 1], unit_cost: null, supplier: null,
      slide: null, hinge: null, holes: [], key: null,
    })
  })

  it('will not shelve a piece the rules are refusing, because it could not be made into a model', () => {
    const { row } = createModel('Too narrow', null, starterId('Three-panel door'))
    // Stiles wider than half the door: the rails' span goes to nothing.
    const stored = JSON.parse((rawModel(row.id) as { doc: string }).doc) as Model
    stored.piece!.numbers.find((n) => n.name === 'stile_w')!.value = 30
    getDb().prepare('UPDATE models SET doc = ? WHERE id = ?').run(JSON.stringify(stored), row.id)

    expect(() => saveToLibrary({ shelf: 'doors', name: 'Too narrow', modelId: row.id })).toThrowError(
      /can't go on the shelf.*Top rail/,
    )
  })
})

describe('library edits never reach a model made earlier', () => {
  it('saving over an item and deleting it leave the model byte for byte as it was', () => {
    // An item of our own to edit (the starters stay as they are).
    const { row: src } = createModel('Original', null, starterId('Three-panel door'))
    const item = saveToLibrary({ shelf: 'doors', name: 'Door to edit', modelId: src.id })

    const { row } = createModel('Made from it', JOB, item.id)
    const firstLook = loadModel(row.id)!
    const firstRow = rawModel(row.id)

    // Save a different door over the item: same id, a new doc, a later updated_at.
    const { row: other } = createModel('A different door', null, starterId('Shaker cabinet door'))
    const replaced = saveToLibrary({ shelf: 'doors', name: 'Door to edit', modelId: other.id, replaceId: item.id })
    expect(replaced.id).toBe(item.id)
    expect(replaced.created_at).toBe(item.created_at)
    expect(replaced.updated_at! >= item.updated_at!).toBe(true)
    expect(docOf(item.id).boards.map((b) => b.id)).not.toEqual(firstLook.boards.map((b) => b.id))
    expect(loadModel(row.id)).toEqual(firstLook)

    // Rename it, then delete it.
    expect(renameLibraryItem(item.id, 'Renamed door')?.name).toBe('Renamed door')
    expect(deleteLibraryItem(item.id)).toBe(true)
    expect(getLibraryItem(item.id)).toBeNull()

    expect(loadModel(row.id)).toEqual(firstLook)
    expect(rawModel(row.id)).toEqual(firstRow)
    // "Your copy of ..." keeps working: the name is in the model, not looked up.
    expect(loadModel(row.id)?.piece?.from).toEqual({ library_id: item.id, name: 'Door to edit' })
  })

  it('replacing keeps the shelf kind: a door cannot be saved over a hardware type', () => {
    seedStarterLibrary()
    const hw = listLibrary('hardware')[0]
    const { row } = createModel('Source')
    expect(() =>
      saveToLibrary({ shelf: 'doors', name: 'Oops', modelId: row.id, replaceId: hw.id }),
    ).toThrowError(/hardware type/)
    expect(() =>
      saveToLibrary({ shelf: 'doors', name: 'Oops', modelId: row.id, replaceId: 'lib_ZZZZZZZZZZ' }),
    ).toThrowError(/lib_ZZZZZZZZZZ/)
  })
})

describe('rename and delete', () => {
  it('say so when the item is not there', () => {
    expect(renameLibraryItem('lib_ZZZZZZZZZZ', 'x')).toBeNull()
    expect(deleteLibraryItem('lib_ZZZZZZZZZZ')).toBe(false)
    expect(getLibraryItem('lib_ZZZZZZZZZZ')).toBeNull()
    seedStarterLibrary()
    expect(() => renameLibraryItem(listLibrary()[0].id, '   ')).toThrowError(/name/)
    expect(() => listLibrary('attic')).toThrowError(/doors, cases, drawers, parts, hardware/)
  })
})

// The whole round through the server's own functions: a door from the shelf into a job, resized
// in one batch, saved as a new shelf item, and made into a job again.
describe('a resized door through the library', () => {
  it('saved and made again, its cut list is the resized door, and the first model is untouched', () => {
    const { row: first } = createModel('Cabinet door', JOB, starterId('Three-panel door'))
    // The tenon length is not set: How I build's rule gives it, 3/5 of the stile, down to 1/16.
    const out = applyOpsCommit(first.id, 0, [
      { op: 'set_piece_size', size: [15, 30, 0.75] },
      { op: 'set_number', name: 'stile_w', value: 2.25 },
      { op: 'set_number', name: 'top_rail_w', value: 2.25 },
      { op: 'set_number', name: 'bottom_rail_w', value: 2.75 },
      { op: 'set_number', name: 'mid_rail_w', value: 2.25 },
      { op: 'set_number', name: 'panel_t', value: 0.25 },
      { op: 'set_number', name: 'groove_d', value: 0.375 },
      { op: 'set_number', name: 'groove_w', value: 0.25 },
      { op: 'set_number', name: 'tenon_t', value: 0.25 },
    ])!
    expect(out.result.errors).toEqual([])
    expect(out.result.ok).toBe(true)
    const resized = rawModel(first.id)

    const item = saveToLibrary({ shelf: 'doors', name: 'Cabinet door, 15 × 30', modelId: first.id })
    const { row: second } = createModel('Second cabinet door', JOB, item.id)

    expect(rawModel(first.id)).toEqual(resized) // saving it and making another leave it alone
    const made = loadModel(second.id)!
    expect(made.piece?.size).toEqual([15, 30, 0.75])
    expect(made.piece?.from).toEqual({ library_id: item.id, name: 'Cabinet door, 15 × 30' })
    const rails = made.boards.filter((b) => b.name.endsWith('rail'))
    expect(rails).toHaveLength(4) // top, bottom and the starter's two middle rails
    for (const r of rails) expect(r.dims.l).toBeCloseTo(10.5 + 2 * 1.3125, 9) // between the stiles, and a tenon at each end
    expect(made.boards.filter((b) => b.kind === 'panel')).toHaveLength(3)

    const cut = getCutlist(second.id)!
    expect(cut).toEqual(getCutlist(first.id))
    expect(cut.rows.some((r) => Math.abs(r.finished.l - 13.125) < 1e-9)).toBe(true)
    expect(cut.rows.some((r) => Math.abs(r.finished.l - 38) < 1e-9)).toBe(false) // not the 42″ door's rails
  })
})
