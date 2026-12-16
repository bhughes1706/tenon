import { describe, it, expect } from 'vitest'
import type { Model } from '@tenon/core'
import { partsUsing } from '../model/affected.js'
import { readDoor } from '../model/door.js'
import { jointKindOps } from '../model/doorOps.js'
import { change, starter } from './fixtures.js'

// The parts a number moves (hover lighting, digest §2.3), on the three-panel door: what the
// engine moves when the number is nudged, what follows it by a link, and both parts of every
// joint that follows it.

const STILES = ['brd_three_panel_1', 'brd_three_panel_2']
const MID_RAILS = ['brd_three_panel_6', 'brd_three_panel_7']
const RAILS = ['brd_three_panel_3', 'brd_three_panel_4', ...MID_RAILS]
const PANELS = ['brd_three_panel_8', 'brd_three_panel_9', 'brd_three_panel_10']

const sorted = (ids: string[]): string[] => [...ids].sort()

describe('partsUsing', () => {
  const m = starter('Three-panel door')

  it("the door's width moves the rails, the panels and the right stile, not the left stile", () => {
    const parts = partsUsing(m, 'size.0')
    expect(sorted(parts)).toEqual(sorted(['brd_three_panel_2', ...RAILS, ...PANELS]))
    expect(parts).not.toContain('brd_three_panel_1')
  })

  it("the door's thickness: stiles, rails, and the panels, which move to stay centred", () => {
    expect(sorted(partsUsing(m, 'size.2'))).toEqual(sorted([...STILES, ...RAILS, ...PANELS]))
  })

  it('the stile width: stiles, rails and panels', () => {
    expect(sorted(partsUsing(m, 'stile_w'))).toEqual(sorted([...STILES, ...RAILS, ...PANELS]))
  })

  it('the middle rails: the middle rails and the panels', () => {
    expect(sorted(partsUsing(m, 'mid_rails'))).toEqual(sorted([...MID_RAILS, ...PANELS]))
  })

  it('the tenon thickness: the stiles and every rail with a tenon, through the joints', () => {
    expect(sorted(partsUsing(m, 'tenon_t'))).toEqual(sorted([...STILES, ...RAILS]))
    // a stub is as thick as the groove is wide, so the top rail no longer follows it
    const door = readDoor(m)
    if (!door) throw new Error('expected a door')
    const stubbed = change(m, jointKindOps(m, door, 'top', 'stub'))
    expect(sorted(partsUsing(stubbed, 'tenon_t'))).toEqual(sorted([...STILES, 'brd_three_panel_4', ...MID_RAILS]))
  })

  it('the groove depth: stiles (the mirrored one too), rails and panels', () => {
    expect(sorted(partsUsing(m, 'groove_d'))).toEqual(sorted([...STILES, ...RAILS, ...PANELS]))
  })

  it('a key the piece has no number for moves nothing', () => {
    expect(partsUsing(m, 'no_such_number')).toEqual([])
  })

  it('is worked out once per model', () => {
    const first = partsUsing(m, 'stile_w')
    expect(partsUsing(m, 'stile_w')).toBe(first)
    const other: Model = { ...m }
    expect(partsUsing(other, 'stile_w')).not.toBe(first)
    expect(sorted(partsUsing(other, 'stile_w'))).toEqual(sorted(first))
  })
})
