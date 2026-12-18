import { describe, it, expect } from 'vitest'
import { blockBoxes, buildStarterPieces, builtInSources, evaluateRules, makeEmptyModel, SHOP_DEFAULTS, STARTER_HARDWARE } from '@tenon/core'
import type { Model, ShopDefaults } from '@tenon/core'
import { invertOps } from '../../lib/clientOps.js'
import { readCabinet } from '../model/cabinet.js'
import { asStarted, fillOps } from '../model/fillOps.js'
import { cabinet, change, starter } from './fixtures.js'
import type { CabinetKey } from './fixtures.js'

// Filling an empty piece from a door on the Doors shelf: the batches that make the piece the
// door, through the engine's own path (validated, then applied), as the server takes them.

// All nine starters: a door with a rail set at a place is anchored to its block, so it has to be made
// with a block that is already there.
const STARTERS = [
  'Three-panel door',
  'Shaker cabinet door',
  'Two panels side by side',
  'Four-panel door',
  'Five-panel door',
  'Six-panel door',
  'Two over one',
  'Glass over panel',
  'Slab door',
] as const
const libId = (name: string) => `lib_${name.toLowerCase().replace(/[^a-z]+/g, '_')}`
const itemOf = (name: (typeof STARTERS)[number]) => ({ id: libId(name), name, doc: starter(name) })

// What a piece is made of, in an order that doesn't depend on how it was built.
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((a, b) => a.id.localeCompare(b.id))
const parts = (m: Model) => ({
  piece: m.piece,
  boards: byId(m.boards),
  joints: byId(m.joints),
  openings: byId(m.openings),
  hardware: byId(m.hardware),
  groups: byId(m.groups),
  blocks: byId(m.blocks),
})

// The empty piece filled: the piece batch (when there is one), then the build batch.
function fill(empty: Model, item: { id: string; name: string; doc: Model }) {
  const { piece, build } = fillOps(empty, item)
  const sized = piece.length > 0 ? change(empty, piece) : empty
  return { sized, build, after: change(sized, build) }
}

describe('fillOps: an empty piece made into a door from the shelf', () => {
  for (const name of STARTERS) {
    it(`makes the ${name} exactly as starting a new door from it would`, () => {
      const item = itemOf(name)
      const { after } = fill(makeEmptyModel('mdl_blank', 'Untitled'), item)
      // The copy the server makes for "Start a new door from this": the item's own doc, with
      // where it came from.
      const copy = starter(name, { fromLibraryId: item.id })
      expect(parts(after)).toEqual(parts(copy))
      expect(after.piece?.from).toEqual({ library_id: item.id, name })
    })
  }

  it('gives a piece with no size its size first, in a batch of its own', () => {
    const { piece, build } = fillOps(makeEmptyModel('mdl_blank', 'Untitled'), itemOf('Slab door'))
    expect(piece).toEqual([{ op: 'set_piece_size', size: starter('Slab door').piece!.size }])
    expect(build[0]).toEqual({
      op: 'set_piece_size',
      size: starter('Slab door').piece!.size,
      from: { library_id: 'lib_slab_door', name: 'Slab door' },
    })
  })

  it('needs no piece batch when the empty piece already has a size', () => {
    const sized = change(makeEmptyModel('mdl_blank', 'Untitled'), [{ op: 'set_piece_size', size: [10, 10, 1] }])
    const { piece } = fillOps(sized, itemOf('Slab door'))
    expect(piece).toEqual([])
  })

  it('names a piece still called Untitled after the door, and keeps a name someone gave it', () => {
    const named = fill(makeEmptyModel('mdl_blank', 'Untitled'), itemOf('Shaker cabinet door')).after
    expect(named.name).toBe('Shaker cabinet door')
    const kept = fill(makeEmptyModel('mdl_blank', 'Pantry left door'), itemOf('Shaker cabinet door')).after
    expect(kept.name).toBe('Pantry left door')
  })

  for (const name of STARTERS) {
    it(`the build batch undoes back to an empty piece (${name})`, () => {
      const { sized, build, after } = fill(makeEmptyModel('mdl_blank', 'Untitled'), itemOf(name))
      const inverse = invertOps(build, sized)
      expect(inverse.length).toBeGreaterThan(0) // one undo step
      const undone = change(after, inverse)
      expect(undone.boards).toEqual([])
      expect(undone.joints).toEqual([])
      expect(undone.openings).toEqual([])
      expect(undone.hardware).toEqual([])
      expect(undone.groups).toEqual([])
      expect(undone.blocks).toEqual([])
      expect(undone.piece?.numbers).toEqual([])
      expect(undone.piece?.from).toBeNull()
      expect(undone.name).toBe('Untitled')
      // And redo, the same batch again, makes the door again.
      expect(parts(change(undone, build))).toEqual(parts(after))
    })
  }
})

// The five starter cabinets (build 2a, Task 19): a board may be set against an opening (a drawer box
// against its opening), so each board and opening goes after what it is set against.
const CABINETS: CabinetKey[] = ['base_drawer_door', 'base_drawers_pair', 'drawer_bank', 'sink_base', 'wall_pair']

describe('fillOps: an empty piece made into a cabinet from the Cases shelf', () => {
  for (const key of CABINETS) {
    it(`makes ${key} exactly as starting a new cabinet from it would, and undoes back to empty`, () => {
      const doc = cabinet(key)
      const item = { id: `lib_${key}`, name: doc.name, doc }
      const { sized, build, after } = fill(makeEmptyModel('mdl_blank', 'Untitled'), item)
      expect(evaluateRules(after).errors).toEqual([])
      expect(parts(after)).toEqual(parts({ ...doc, piece: doc.piece && { ...doc.piece, from: { library_id: item.id, name: doc.name } } }))
      const undone = change(after, invertOps(build, sized))
      expect(undone.boards).toEqual([])
      expect(undone.blocks).toEqual([])
      expect(undone.hardware).toEqual([])
      expect(undone.openings).toEqual([])
      expect(parts(change(undone, build))).toEqual(parts(after))
    })
  }

  it('a door’s boards and openings land in the order they did before', () => {
    for (const name of STARTERS) {
      const doc = starter(name)
      const { build } = fillOps(makeEmptyModel('mdl_blank', 'Untitled'), itemOf(name))
      const made = build.flatMap((op) => (op.op === 'add_board' ? [op.board.id] : []))
      const fills = (b: Model['boards'][number]) => b.place?.kind === 'fills'
      const boards = doc.boards.filter((b) => !b.generated)
      expect(made, name).toEqual([...boards.filter((b) => !fills(b)), ...boards.filter(fills)].map((b) => b.id))
      expect(build.flatMap((op) => (op.op === 'add_opening' ? [op.opening.id] : [])), name).toEqual(doc.openings.map((o) => o.id))
    }
  })
})

// A shelf item as a piece starts from it (build 2a, Task 19): a built-in starter built fresh from How I
// build, as the server builds one (server lib/library.ts freshStarter); anything Brian saved as stored.
describe('asStarted: a built-in starter is built fresh', () => {
  const shelfItem = (key: string | null, shelf = 'cases', doc: Model = cabinet('base_drawer_door')) => ({
    id: 'lib_b18', name: doc.name, shelf, starter_key: key, doc,
  })
  const undermount = STARTER_HARDWARE.find((t) => t.key === 'slide_under')!
  const boxWidth = (m: Model): number => {
    const cab = readCabinet(m)!
    const box = blockBoxes(m).get(cab.blocks.find((b) => b.words === 'Drawer box, upper')!.id)!
    return box.max[0] - box.min[0]
  }

  it('builds a starter fresh from How I build and the slide it names; the item keeps its id and name', () => {
    const sources = { ...builtInSources(SHOP_DEFAULTS), slide: undermount }
    const item = shelfItem('base_drawer_door')
    const made = asStarted(item, SHOP_DEFAULTS, sources)
    if ('refusal' in made) throw new Error(made.refusal)
    expect(made.id).toBe('lib_b18')
    expect(made.name).toBe(item.name)
    expect(boxWidth(item.doc)).toBe(14) // stored with the side-mount slide
    expect(boxWidth(made.doc)).toBe(14.375) // built with the undermount
    // A door starter too, from How I build's joints.
    const half: ShopDefaults = { ...SHOP_DEFAULTS, joints: { ...SHOP_DEFAULTS.joints, tenon_len_fraction: 0.5 } }
    const door = asStarted(shelfItem('three_panel', 'doors', starter('Three-panel door')), half, builtInSources(half))
    if ('refusal' in door) throw new Error(door.refusal)
    expect(door.doc.piece!.numbers.find((n) => n.name === 'tenon_len')!.value).toBe(2.5)
  })

  it('copies an item Brian saved as stored, and one off the Doors and Cases shelves', () => {
    const mine = shelfItem(null)
    expect(asStarted(mine, SHOP_DEFAULTS, builtInSources(SHOP_DEFAULTS))).toEqual({ id: mine.id, name: mine.name, doc: mine.doc })
    const parts = shelfItem('base_drawer_door', 'parts')
    expect(asStarted(parts, SHOP_DEFAULTS, builtInSources(SHOP_DEFAULTS))).toEqual({ id: parts.id, name: parts.name, doc: parts.doc })
  })

  it('refuses a starter How I build makes impossible in the server’s words', () => {
    const long = { ...builtInSources(SHOP_DEFAULTS), slide: { ...undermount, slide: { ...undermount.slide!, lengths: [30] } } }
    const made = asStarted(shelfItem('base_drawer_door'), SHOP_DEFAULTS, long)
    expect('refusal' in made && made.refusal).toMatch(/^"Base cabinet, drawer over door" can't be built with How I build as it is: /)
    expect('refusal' in made && made.refusal).toContain('the shortest is 30″')
    expect('refusal' in made && made.refusal).not.toMatch(/RULE_|Fix that step|core\/src|\.ts\b/)
  })

  it('lets anything else through: a fault is not a refusal', () => {
    expect(() => asStarted(shelfItem('no_such_starter'), SHOP_DEFAULTS, builtInSources(SHOP_DEFAULTS))).toThrow(/There is no starter "no_such_starter"/)
    // Every starter the shelves seed is one it can build.
    for (const p of buildStarterPieces()) {
      const made = asStarted(shelfItem(p.key, p.shelf, p.doc), SHOP_DEFAULTS, builtInSources(SHOP_DEFAULTS))
      expect('refusal' in made, p.key).toBe(false)
    }
  })
})
