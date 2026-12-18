import { describe, it, expect } from 'vitest'
import {
  HardwareTypeSchema,
  buildStarterPieces,
  evaluateRules,
  frameBlock,
  generateCutlist,
  holeNotes,
  isDoorBlock,
  isFaceFrame,
  isHinge,
  nameOps,
  withNames,
} from '../../../index.js'
import type { Model, Op } from '../../../index.js'
import { OPTS, change, storedByBuild1 } from './helpers.js'

// A door build 1 stored (doc_version 3) holds none of the fields build 2a added with a parse-time
// default, and the screen reads it as stored: GET /api/models/:id sends the JSON unparsed, and the
// Doors shelf reads its entries the same way. So every reader the screen or the server calls on a
// model takes a missing field as its default: a frame with no `use` is a door, a mirror with no
// `about` mirrors about the piece, a hardware type with no `what` is what its kind says.

const STARTERS = buildStarterPieces().filter((p) => p.shelf === 'doors')
const cutOf = (m: Model) => generateCutlist(evaluateRules(m).model, OPTS)

// The butt hinge as build 1 stored it: its name, kind, size, cost and supplier, nothing else.
const BUILD1_HINGE = { name: 'Butt hinge, 3″', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null }

describe('a door as build 1 stored it', () => {
  it('reproduces the stored shape: none of the fields build 2a added', () => {
    for (const { doc } of STARTERS) {
      const json = JSON.stringify(storedByBuild1(doc))
      for (const field of ['use', 'parent', 'shares', 'about', 'placed_by']) expect(json).not.toContain(`"${field}"`)
    }
  })

  it('every starter is still its door: frameBlock finds it, nameOps renames nothing, the cut list is the same', () => {
    expect(STARTERS).toHaveLength(9)
    for (const { name, doc } of STARTERS) {
      const raw = storedByBuild1(doc)
      // The frame doors are found as doors; the slab door has no frame either way.
      expect(frameBlock(raw)?.id ?? null, name).toBe(frameBlock(doc)?.id ?? null)
      if (name !== 'Slab door') expect(frameBlock(raw), name).not.toBeNull()
      for (const block of raw.blocks) {
        expect(isFaceFrame(block), name).toBe(false)
        expect(isDoorBlock(block), name).toBe(true)
      }
      expect(nameOps(raw, []), name).toEqual([])
      expect(cutOf(raw), name).toEqual(cutOf(doc))
    }
  })

  it('a stored hinge is still a hinge: its stiles keep their hinge and lock names', () => {
    const shaker = STARTERS.find((s) => s.name === 'Shaker cabinet door')!.doc
    const door = frameBlock(shaker)!
    const hinge: Op = {
      op: 'add_hardware',
      placement: {
        id: 'hwp_h1',
        type: HardwareTypeSchema.parse(BUILD1_HINGE),
        on: door.parts.stile_l,
        face: 'front',
        u: { from: 'min', dist: 1 },
        v: { from: 'min', dist: 7 },
        placed_by: null,
      },
    }
    const hinged = change(shaker, withNames(shaker, [hinge]))
    const names = (m: Model) => [door.parts.stile_l, door.parts.stile_r].map((id) => m.boards.find((b) => b.id === id)!.name)
    expect(names(hinged)).toEqual(['Hinge stile', 'Lock stile'])

    const raw = storedByBuild1(hinged)
    expect(raw.hardware[0].type).toEqual(BUILD1_HINGE)
    expect(isHinge(raw.hardware[0].type)).toBe(true)
    expect(holeNotes(raw.hardware[0].type, 2, String)).toEqual([])
    expect(frameBlock(raw)?.id).toBe(door.id)
    expect(nameOps(raw, [])).toEqual([])
    expect(cutOf(raw)).toEqual(cutOf(hinged))
  })
})
