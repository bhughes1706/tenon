import { describe, it, expect } from 'vitest'
import { makeEmptyModel } from '@tenon/core'
import type { Model } from '@tenon/core'
import { invertOps } from '../../lib/clientOps.js'
import { fillOps } from '../model/fillOps.js'
import { change, starter } from './fixtures.js'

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
function fill(empty: Model, item: ReturnType<typeof itemOf>) {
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
