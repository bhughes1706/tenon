import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  HardwareTypeSchema, ModelSchema, STARTER_HARDWARE, blockBoards, buildStarterPieces, evaluateRules, isDoorBlock, isFaceFrame, topBlocks,
} from '@tenon/core'
import type { Model } from '@tenon/core'
import { openDb, getDb } from '../db.js'
import { createModel, getCutlist, listModels, loadModel, applyOpsCommit } from './modelService.js'
import { setHowIBuild } from './howIBuild.js'
import {
  LibraryError, copyHardwareEntry, deleteLibraryItem, getLibraryItem, listLibrary, renameLibraryItem, saveToLibrary,
  seedStarterLibrary, updateHardwareEntry,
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
  it('a new database has nine doors, five cases and ten hardware entries', () => {
    expect(seedStarterLibrary()).toBe(24)
    expect(listLibrary('doors').map((i) => i.name)).toEqual([
      'Three-panel door', 'Shaker cabinet door', 'Two panels side by side', 'Four-panel door', 'Five-panel door',
      'Six-panel door', 'Two over one', 'Glass over panel', 'Slab door',
    ])
    expect(listLibrary('cases').map((i) => i.name)).toEqual([
      'Base cabinet, drawer over door', 'Base cabinet, two drawers over a pair', 'Drawer bank, four drawers',
      'Sink base, fixed front over a pair', 'Wall cabinet, a pair and two shelves',
    ])
    expect(listLibrary('hardware')).toHaveLength(10)
    expect(listLibrary()).toHaveLength(24)

    // Each door and cabinet is kept with the key core gives its starter, and each hardware entry with its own,
    // on the row (the listing carries it) and in the entry's document.
    const keys = getDb().prepare('SELECT shelf, starter_key FROM library_items ORDER BY created_at, rowid').all() as
      { shelf: string; starter_key: string | null }[]
    const keysOn = (shelf: string) => keys.filter((k) => k.shelf === shelf).map((k) => k.starter_key)
    expect(keysOn('doors')).toEqual(buildStarterPieces().filter((p) => p.shelf === 'doors').map((p) => p.key))
    expect(keysOn('cases')).toEqual(buildStarterPieces().filter((p) => p.shelf === 'cases').map((p) => p.key))
    expect(keysOn('hardware')).toEqual(STARTER_HARDWARE.map((h) => h.key))
    expect(listLibrary('cases').map((i) => i.starter_key)).toEqual(keysOn('cases'))
    expect(listLibrary('hardware').map((i) => i.hardware_type?.key)).toEqual(STARTER_HARDWARE.map((h) => h.key))
    expect(listLibrary().every((i) => i.starter_key !== undefined)).toBe(true)

    // A second call finds them seeded and inserts nothing.
    expect(seedStarterLibrary()).toBe(0)
    expect(listLibrary()).toHaveLength(24)
  })

  it('stores each cabinet as saving would: no copies, rev 0, no origin, and nothing the rules refuse', () => {
    for (const { id } of listLibrary('cases')) {
      const doc = docOf(id)
      expect(doc.rev).toBe(0)
      expect(doc.boards.some((b) => b.generated)).toBe(false)
      expect(doc.piece?.from).toBeNull()
      expect(doc.blocks.some((b) => b.type === 'case')).toBe(true)
      expect(evaluateRules(doc).errors).toEqual([])
    }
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
    expect(flush.hardware_type).toMatchObject({ kind: 'flush_pull', what: 'pull', mount: 'face', size: [2, 2, 0.125], key: 'flush_pull' })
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

// ── The Cases shelf and the new hardware (build 2a, Task 15) ─────────────────

const caseId = (name: string): string => {
  seedStarterLibrary()
  const item = listLibrary('cases').find((i) => i.name === name)
  if (!item) throw new Error(`the starter "${name}" is not on the Cases shelf`)
  return item.id
}
const hardwareId = (key: string): string => {
  seedStarterLibrary()
  const item = listLibrary('hardware').find((i) => i.starter_key === key)
  if (!item) throw new Error(`the hardware starter "${key}" is not on the Hardware shelf`)
  return item.id
}
const forgetHowIBuild = () => getDb().prepare("DELETE FROM settings WHERE key = 'how_i_build'").run()

// The first drawer box's front board: its length is the box's width.
const boxWidth = (m: Model): number => {
  const box = m.blocks.find((b) => b.type === 'drawer_box')!
  const front = blockBoards(box).map((id) => m.boards.find((b) => b.id === id)!).find((b) => b.name === 'Box front')!
  return front.dims.l
}

describe('starting a built-in starter', () => {
  afterEach(forgetHowIBuild)

  it('starting a built-in starter builds it fresh from How I build', () => {
    const bank = caseId('Drawer bank, four drawers')
    const before = createModel('Bank as it was', JOB, bank).row
    const beforeRow = rawModel(before.id)
    expect(boxWidth(loadModel(before.id)!)).toBe(14) // the side-mount slide: 1/2" each side of the 15" opening

    // How I build now names the undermount slide, which leaves 5/16" each side.
    setHowIBuild({ drawers: { slide: hardwareId('slide_under') } })
    const after = createModel('Bank on undermounts', JOB, bank).row
    expect(boxWidth(loadModel(after.id)!)).toBe(14.375)
    expect(loadModel(after.id)?.piece?.from).toEqual({ library_id: bank, name: 'Drawer bank, four drawers' })
    expect(loadModel(after.id)?.rev).toBe(0)
    expect(loadModel(after.id)?.id).toBe(after.id)
    expect(getCutlist(after.id)!.rows.length).toBeGreaterThan(0)

    // The one started before is not touched, and neither is the shelf's own copy.
    expect(rawModel(before.id)).toEqual(beforeRow)
    expect(boxWidth(docOf(bank))).toBe(14)

    // A door starter is built fresh from How I build too.
    setHowIBuild({ joints: { tenon_t_fraction: 0.25 } })
    const door = createModel('Door at a quarter', null, starterId('Five-panel door')).row
    const tenonT = (m: Model) => m.piece!.numbers.find((n) => n.name === 'tenon_t')!.value
    expect(tenonT(loadModel(door.id)!)).not.toBe(tenonT(docOf(starterId('Five-panel door'))))
  })

  it("Brian's own saved cabinet is copied as it was", () => {
    const { row: src } = createModel('Cabinet to keep', null, caseId('Drawer bank, four drawers'))
    const mine = saveToLibrary({ shelf: 'cases', name: "Brian's bank", modelId: src.id })
    expect(getDb().prepare('SELECT starter_key FROM library_items WHERE id = ?').get(mine.id)).toEqual({ starter_key: null })

    setHowIBuild({ drawers: { slide: hardwareId('slide_under') } })
    const { row } = createModel('From his cabinet', null, mine.id)
    expect(boxWidth(loadModel(row.id)!)).toBe(14) // as he saved it, not as How I build would start it now
    expect(loadModel(row.id)?.piece?.from).toEqual({ library_id: mine.id, name: "Brian's bank" })

    // A starter he saves over stops being a starter: its key is gone, and it is copied as it is. (An item of
    // his own, given a starter's key for the test, so the shelf's real starter is left alone.)
    getDb().prepare("UPDATE library_items SET starter_key = 'drawer_bank' WHERE id = ?").run(mine.id)
    const asStarter = createModel('Started fresh', null, mine.id).row
    expect(boxWidth(loadModel(asStarter.id)!)).toBe(14.375) // with its key it is built fresh
    const replaced = saveToLibrary({ shelf: 'cases', name: "Brian's bank", modelId: src.id, replaceId: mine.id })
    expect(replaced.id).toBe(mine.id)
    expect(getLibraryItem(mine.id)!.starter_key).toBeNull()
    expect(listLibrary('cases').find((i) => i.id === mine.id)!.starter_key).toBeNull()
    expect(boxWidth(loadModel(createModel('From the saved-over one', null, mine.id).row.id)!)).toBe(14)
  })

  it('refuses a starter How I build makes impossible, in shop words naming it, and makes no model', () => {
    // A copy of the side-mount slide that only comes 30" long: no length fits a 24"-deep cabinet.
    const copy = copyHardwareEntry(hardwareId('slide_side_full'), 'Slide that is too long')!
    const slide = (copy.doc as { slide: object }).slide
    updateHardwareEntry(copy.id, { slide: { ...slide, lengths: [30] } })
    setHowIBuild({ drawers: { slide: copy.id } })
    const models = listModels().length
    const say = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      let refused: unknown
      try {
        createModel('Impossible bank', JOB, caseId('Drawer bank, four drawers'))
      } catch (e) {
        refused = e
      }
      expect(refused).toBeInstanceOf(LibraryError)
      const { status, message } = refused as LibraryError
      expect(status).toBe(400)
      expect(message).toMatch(/^"Drawer bank, four drawers" can't be built with How I build as it is: /)
      expect(message).toContain('has no length that fits')
      expect(message).toContain('the shortest is 30″')
      expect(message).not.toMatch(/RULE_|Fix that step|core\/src|\.ts\b/) // the engine's words, not a code or a hint to a developer
      expect(listModels()).toHaveLength(models) // nothing was made
      expect(say).not.toHaveBeenCalled() // and it is the person who is told, not only the log
    } finally {
      say.mockRestore()
    }
    // A starter with no drawer is not touched by a slide: it starts as usual under the same settings.
    const wall = createModel('A wall cabinet is fine', JOB, caseId('Wall cabinet, a pair and two shelves')).row
    expect(loadModel(wall.id)!.blocks.some((b) => b.type === 'case')).toBe(true)
  })

  it('refuses a cabinet whose joints How I build makes too short, in the shop\'s words and with no op or code in them', () => {
    // A mortise and tenon in the face frame, a third as long as the stile is wide: 0.438″ in a 1½″ stile.
    setHowIBuild({ cases: { ff_joint: 'mt' }, joints: { tenon_len_fraction: 0.3 } })
    const models = listModels().length
    const say = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      let refused: unknown
      try {
        createModel('Short tenons', JOB, caseId('Base cabinet, drawer over door'))
      } catch (e) {
        refused = e
      }
      expect(refused).toBeInstanceOf(LibraryError)
      const { status, message } = refused as LibraryError
      expect(status).toBe(400)
      expect(message).toMatch(/^"Base cabinet, drawer over door" can't be built with How I build as it is: /)
      expect(message).toContain('Top rail engages Left stile by only 0.438')
      expect(message).not.toMatch(/ops\[|\(add_joint\)|RULE_|Fix that step|core\/src|\.ts\b/)
      expect(listModels()).toHaveLength(models) // nothing was made
      expect(say).not.toHaveBeenCalled()
    } finally {
      say.mockRestore()
    }
  })
})

describe('saving out of a cabinet', () => {
  it('saving a door out of a cabinet puts it on the Doors shelf, on its own', () => {
    const { row: cabinet } = createModel('Kitchen base', JOB, caseId('Base cabinet, drawer over door'))
    const made = loadModel(cabinet.id)!
    const door = made.blocks.find((b) => b.type === 'frame' && b.use === 'door')!
    expect(door).toBeDefined()
    const inCabinet = getCutlist(cabinet.id)!.groups.find((g) => g.blocks.includes(door.id))!

    const item = saveToLibrary({ shelf: 'doors', name: 'Kitchen door', modelId: cabinet.id, blockId: door.id })
    expect(item.shelf).toBe('doors')
    expect(item.starter_key).toBeNull()
    const parsed = ModelSchema.safeParse(item.doc)
    expect(parsed.success).toBe(true)
    const stored = parsed.data!
    expect(topBlocks(stored)).toHaveLength(1)
    expect(stored.blocks.some((b) => b.type === 'case')).toBe(false)
    expect(stored.name).toBe('Kitchen door')
    expect(stored.rev).toBe(0)
    expect(stored.piece?.from).toBeNull()
    expect(stored.boards.some((b) => b.generated)).toBe(false)
    expect(isDoorBlock(stored.blocks[0])).toBe(true)

    // Made into a piece of its own, its cut list is the door's rows in the cabinet.
    const { row: alone } = createModel('Kitchen door alone', null, item.id)
    expect(getCutlist(alone.id)!.rows).toEqual(inCabinet.rows)
    expect(loadModel(cabinet.id)).toEqual(made) // the cabinet is as it was
  })

  it('refuses a block that is not a door of the piece, in shop words', () => {
    const { row: cabinet } = createModel('Kitchen base 2', JOB, caseId('Base cabinet, drawer over door'))
    const made = loadModel(cabinet.id)!
    const faceFrame = made.blocks.find((b) => b.type === 'frame' && b.use === 'face_frame')!
    const door = made.blocks.find((b) => b.type === 'frame' && b.use === 'door')!
    for (const blockId of [faceFrame.id, made.blocks.find((b) => b.type === 'case')!.id, 'blk_ZZZZZZZZZZ']) {
      expect(() => saveToLibrary({ shelf: 'doors', name: 'Nope', modelId: cabinet.id, blockId })).toThrowError(
        `That piece has no door ${blockId}.`,
      )
    }
    expect(() => saveToLibrary({ shelf: 'cases', name: 'Nope', modelId: cabinet.id, blockId: door.id })).toThrowError(
      'A door taken out of a piece goes on the Doors shelf.',
    )
    expect(() => saveToLibrary({ shelf: 'hardware', name: 'Nope', blockId: door.id, hardwareType: { name: 'k', kind: 'knob', size: [1, 1, 1] } })).toThrowError(
      'block_id names a door of a piece: send model_id with it.',
    )
    expect(listLibrary('doors').some((i) => i.name === 'Nope')).toBe(false)
  })

  it('a cabinet saves to Cases and not to Doors', () => {
    const { row: cabinet } = createModel('Kitchen base 3', JOB, caseId('Base cabinet, drawer over door'))
    const before = listLibrary().length
    expect(() => saveToLibrary({ shelf: 'doors', name: 'My cabinet', modelId: cabinet.id })).toThrowError(
      new LibraryError('That piece is a cabinet: save it to the Cases shelf, or save one of its doors.'),
    )
    expect(listLibrary()).toHaveLength(before)

    const item = saveToLibrary({ shelf: 'cases', name: 'My cabinet', modelId: cabinet.id })
    expect(item.shelf).toBe('cases')
    expect(item.starter_key).toBeNull()
    expect((item.doc as Model).blocks.some((b) => b.type === 'case')).toBe(true)

    // And a door, or a piece with no case, does not go there.
    const { row: door } = createModel('Plain door', JOB, starterId('Slab door'))
    expect(() => saveToLibrary({ shelf: 'cases', name: 'Not a cabinet', modelId: door.id })).toThrowError(
      new LibraryError('Only a cabinet goes on the Cases shelf.'),
    )
    const { row: empty } = createModel('Nothing yet', JOB)
    expect(() => saveToLibrary({ shelf: 'cases', name: 'Not a cabinet', modelId: empty.id })).toThrowError(
      'Only a cabinet goes on the Cases shelf.',
    )
    // The other shelves do not care.
    expect(saveToLibrary({ shelf: 'parts', name: 'A cabinet as a part', modelId: cabinet.id }).shelf).toBe('parts')
    expect(saveToLibrary({ shelf: 'doors', name: 'A door as a door', modelId: door.id }).shelf).toBe('doors')
  })
})

describe('hardware entries', () => {
  it('lists a hardware entry stored by build 1 as the type it was, with what and mount from its kind', () => {
    const build1 = { name: 'Old butt hinge', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null }
    getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES ('lib_BUILD1HINGE', 'hardware', 'Old butt hinge', ?, 't', 't')")
      .run(JSON.stringify(build1))
    const listed = listLibrary('hardware').find((i) => i.id === 'lib_BUILD1HINGE')!
    expect(listed.hardware_type).toEqual({
      ...build1, what: 'hinge', mount: 'edge', slide: null, hinge: null, holes: [], key: null,
    })
    expect(listed.starter_key).toBeNull()
    // What the library holds is left as it was stored: only the listing reads it as a type.
    expect(getLibraryItem('lib_BUILD1HINGE')!.doc).toEqual(build1)
  })

  it('leaves a hardware row that is not a hardware type out of the listing, and says so', () => {
    const say = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      getDb().prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES ('lib_BADHARDWARE', 'hardware', 'Bad', ?, 't', 't')")
        .run(JSON.stringify({ name: 'Bad', kind: 'Sprocket', size: [1, 1, 1] }))
      const listed = listLibrary('hardware').find((i) => i.id === 'lib_BADHARDWARE')!
      expect(listed.name).toBe('Bad')
      expect(listed.hardware_type).toBeUndefined()
      expect(say).toHaveBeenCalledTimes(1)
      expect(String(say.mock.calls[0][0])).toContain('lib_BADHARDWARE')
    } finally {
      say.mockRestore()
      getDb().prepare("DELETE FROM library_items WHERE id = 'lib_BADHARDWARE'").run()
    }
  })

  it('editing a hardware entry changes it, and no model', () => {
    const sideMount = hardwareId('slide_side_full')
    const { row } = createModel('A drawer bank with the entry copied in', JOB, caseId('Drawer bank, four drawers'))
    const modelBefore = rawModel(row.id)
    expect((modelBefore as { doc: string }).doc).toContain('"side_clear":0.5')
    const stored = getLibraryItem(sideMount)!
    const slide = (stored.doc as { slide: Record<string, unknown> }).slide

    const edited = updateHardwareEntry(sideMount, { slide: { ...slide, side_clear: 0.4375 } })!
    expect(edited.id).toBe(sideMount)
    expect(edited.shelf).toBe('hardware')
    expect((edited.doc as { slide: { side_clear: number } }).slide.side_clear).toBe(0.4375)
    expect(edited.doc).toMatchObject({ name: 'Side-mount slide, full extension', key: 'slide_side_full', what: 'slide' }) // the rest is as it was
    expect(edited.starter_key).toBe('slide_side_full')
    expect(edited.updated_at! >= stored.updated_at!).toBe(true)
    expect(listLibrary('hardware').find((i) => i.id === sideMount)!.hardware_type!.slide!.side_clear).toBe(0.4375)

    expect(rawModel(row.id)).toEqual(modelBefore) // the model holds its own copy of the entry
    expect(updateHardwareEntry('lib_ZZZZZZZZZZ', { name: 'x' })).toBeNull()
  })

  it('an edit that makes the entry something the schema refuses is refused in its words, and changes nothing', () => {
    const sideMount = hardwareId('slide_side_full')
    const before = getLibraryItem(sideMount)!
    expect(() => updateHardwareEntry(sideMount, { size: [1, 0, 1] })).toThrowError(LibraryError)
    expect(() => updateHardwareEntry(sideMount, { size: [1, 0, 1] })).toThrowError(/hardware_type\.size/)
    expect(() => updateHardwareEntry(sideMount, { colour: 'red' })).toThrowError(/hardware_type.*colour/)
    expect(() => updateHardwareEntry(sideMount, 'nonsense')).toThrowError(/hardware_type must be an object/)
    expect(() => updateHardwareEntry(sideMount, { name: '  ' })).toThrowError(/name is required/)
    expect(getLibraryItem(sideMount)).toEqual(before)
    // Only a hardware entry is edited this way.
    expect(() => updateHardwareEntry(starterId('Slab door'), { name: 'x' })).toThrowError('Only a hardware entry can be changed this way.')
  })

  it('an edit that names the key is refused, and a name in it renames the entry, keeping its key', () => {
    const hinge = hardwareId('hinge_inset')
    const before = getLibraryItem(hinge)!
    // The key is the app's: it tells a starter from his own, so a patch can't set it, even to what it is.
    expect(() => updateHardwareEntry(hinge, { key: 'something_else', name: 'Renamed' })).toThrowError(LibraryError)
    expect(() => updateHardwareEntry(hinge, { key: 'hinge_inset' })).toThrowError(/key.*isn't yours to set/)
    expect(getLibraryItem(hinge)).toEqual(before)

    const edited = updateHardwareEntry(hinge, { name: 'Concealed hinge, inset, from the other maker' })!
    expect(edited.starter_key).toBe('hinge_inset')
    expect(edited.doc).toMatchObject({ key: 'hinge_inset' })
    expect(edited.name).toBe('Concealed hinge, inset, from the other maker')
    expect(HardwareTypeSchema.parse(edited.doc).name).toBe('Concealed hinge, inset, from the other maker')
  })

  it('an edit merges a slide or a hinge onto the one stored, one level, and null clears it', () => {
    const copy = copyHardwareEntry(hardwareId('slide_under'), 'Undermount to edit')!
    const slide = (copy.doc as { slide: Record<string, unknown> }).slide
    expect(slide.bottom_recess).not.toBeNull()
    // Only the figure sent changes: every other slide figure stays, the bottom recess among them.
    const edited = updateHardwareEntry(copy.id, { slide: { side_clear: 0.25 } })!
    expect((edited.doc as { slide: unknown }).slide).toEqual({ ...slide, side_clear: 0.25 })
    // A list inside it is a figure like any other: replaced whole.
    const lengths = updateHardwareEntry(copy.id, { slide: { lengths: [12, 15, 18] } })!
    expect((lengths.doc as { slide: unknown }).slide).toEqual({ ...slide, side_clear: 0.25, lengths: [12, 15, 18] })
    // A figure the slide doesn't have is refused in the schema's words.
    expect(() => updateHardwareEntry(copy.id, { slide: { min_len: 12 } })).toThrowError(/min_len/)

    const hinge = copyHardwareEntry(hardwareId('hinge_inset'), 'Inset hinge to edit')!
    const spec = (hinge.doc as { hinge: Record<string, unknown> }).hinge
    expect((updateHardwareEntry(hinge.id, { hinge: { gap: 0.125 } })!.doc as { hinge: unknown }).hinge).toEqual({ ...spec, gap: 0.125 })
    expect((updateHardwareEntry(hinge.id, { hinge: null })!.doc as { hinge: unknown }).hinge).toBeNull()
    expect((updateHardwareEntry(copy.id, { slide: null })!.doc as { slide: unknown }).slide).toBeNull()
  })

  it('copying a hardware entry', () => {
    const under = hardwareId('slide_under')
    const copy = copyHardwareEntry(under, '  Undermount, the other maker  ')!
    expect(copy.id).not.toBe(under)
    expect(copy.shelf).toBe('hardware')
    expect(copy.name).toBe('Undermount, the other maker')
    expect(copy.starter_key).toBeNull()
    const original = getLibraryItem(under)!
    expect(copy.doc).toEqual({ ...(original.doc as object), name: 'Undermount, the other maker', key: null })
    // Its own: changing the copy leaves the starter alone.
    updateHardwareEntry(copy.id, { unit_cost: 99 })
    expect(getLibraryItem(under)).toEqual(original)
    expect(listLibrary('hardware').find((i) => i.id === copy.id)!.hardware_type!.unit_cost).toBe(99)

    expect(copyHardwareEntry('lib_ZZZZZZZZZZ', 'x')).toBeNull()
    expect(() => copyHardwareEntry(under, '  ')).toThrowError(/name is required/)
    expect(() => copyHardwareEntry(starterId('Slab door'), 'x')).toThrowError('Only a hardware entry can be copied.')
  })

  it('a hardware type saved to the shelf is his own: no key, even when it came from a starter', () => {
    const under = getLibraryItem(hardwareId('slide_under'))!.doc
    const saved = saveToLibrary({ shelf: 'hardware', name: 'Undermount from a drawing', hardwareType: under })
    expect(saved.starter_key).toBeNull()
    expect(saved.doc).toMatchObject({ key: null })
    const replaced = saveToLibrary({ shelf: 'hardware', name: 'Undermount, replaced', hardwareType: under, replaceId: saved.id })
    expect(replaced.doc).toMatchObject({ key: null })
    // An entry saved over is no longer a starter (this one is Brian's, given a starter's key for the test).
    getDb().prepare("UPDATE library_items SET starter_key = 'pretend' WHERE id = ?").run(saved.id)
    const over = saveToLibrary({ shelf: 'hardware', name: 'My knob', hardwareType: { name: 'My knob', kind: 'knob', size: [1, 1, 1] }, replaceId: saved.id })
    expect(over.starter_key).toBeNull()
  })
})

// ── Seeding over his own library (final review M19 and the seeding hardening) ──
// Each test opens a database of its own, so these run last.

describe('seeding keeps what he has', () => {
  const freshDb = () => openDb(fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-seeding-')))
  const sayings = () => {
    const lines: string[] = []
    return { lines, log: { info: (line: string) => void lines.push(line) } }
  }

  it('a hardware row stored by build 1 under a starter\'s name gains its key, and nothing else', () => {
    // The library as build 1 left it (starters at version 2): the knob stored with no key, and none of the
    // fields build 2a reads from its kind (what, mount, slide, hinge, holes); his cost on it.
    freshDb()
    seedStarterLibrary({ info: () => {} })
    const knob = STARTER_HARDWARE.find((h) => h.key === 'knob')!
    getDb().prepare("DELETE FROM library_items WHERE starter_key = 'knob'").run()
    const stored = { name: knob.name, kind: knob.kind, size: knob.size, unit_cost: 3.5, supplier: null }
    getDb()
      .prepare("INSERT INTO library_items (id, shelf, name, doc, created_at, updated_at) VALUES ('lib_OLDKNOB0001', 'hardware', ?, ?, 't0', 't0')")
      .run(knob.name, JSON.stringify(stored))
    getDb().prepare("UPDATE settings SET value = '2' WHERE key = 'library_starters_version'").run()

    seedStarterLibrary({ info: () => {} })
    const row = getDb().prepare("SELECT doc, starter_key, updated_at FROM library_items WHERE id = 'lib_OLDKNOB0001'").get() as
      { doc: string; starter_key: string | null; updated_at: string }
    expect(row.starter_key).toBe('knob')
    expect(JSON.parse(row.doc)).toEqual({ ...stored, key: 'knob' }) // as stored, plus its key: no field derived from its kind
    expect(row.updated_at).toBe('t0')
    expect(listLibrary('hardware').find((i) => i.id === 'lib_OLDKNOB0001')!.hardware_type).toMatchObject({ key: 'knob', what: knob.what, mount: knob.mount, unit_cost: 3.5 }) // read in full, as before
  })

  it('a How I build that refuses one starter still seeds all five cases, that one from the defaults, logged once; the next start is silent', () => {
    freshDb()
    // An adjustable shelf set back 13″ has no length in the 12″-deep wall cabinet; the others have no adjustable
    // shelf. And face frame stiles 2″ wide, which every cabinet built from his settings shows.
    setHowIBuild({ cases: { shelf_setback: 13, ff_stile_w: 2 } })
    const { lines, log } = sayings()
    expect(seedStarterLibrary(log)).toBe(24)
    const cases = listLibrary('cases')
    expect(cases.map((i) => i.starter_key)).toEqual(['base_drawer_door', 'base_drawers_pair', 'drawer_bank', 'sink_base', 'wall_pair'])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^starter library: "Wall cabinet, a pair and two shelves" can't be built with How I build as it is \(.+\), so it is seeded from the defaults$/)
    expect(lines[0]).not.toMatch(/Fix that step|core\/src|\.ts\b/)

    // The others are his settings' cabinets; the wall cabinet is the defaults' (its face frame stiles 1 1/2″).
    const ffStile = (doc: Model): number => {
      const ff = doc.blocks.find(isFaceFrame)!
      return doc.piece!.numbers.find((n) => n.block === ff.id && n.name === 'stile_w')!.value
    }
    for (const item of cases) {
      const doc = getLibraryItem(item.id)!.doc as Model
      expect(evaluateRules(doc).errors, item.name).toEqual([])
      expect(ffStile(doc), item.name).toBe(item.starter_key === 'wall_pair' ? 1.5 : 2)
    }

    // The next start finds version 3 and says nothing.
    const again = sayings()
    expect(seedStarterLibrary(again.log)).toBe(0)
    expect(again.lines).toEqual([])
  })
})
