import { describe, it, expect } from 'vitest'
import { removeSplit, seqIds, SHOP_DEFAULTS, splitSection } from '@tenon/core'
import type { Model } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { jointKindOps, throughOps } from '../model/doorOps.js'
import { frac } from '../model/inches.js'
import { storyStick } from '../model/storyStick.js'
import { change, starter } from './fixtures.js'

// The stile's story stick (digest §5): every rail with its edges and its mortises, measured up
// from the bottom of the stile. Three-panel door: the pocket door's four rails.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const stickOf = (m: Model) => storyStick(m, doorOf(m))
const withKind = (m: Model, group: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), group, kind))
const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

// A row the way the screen writes it: numbers through frac, no ″ mark, "a to b" joined with ", ".
const span = (a: [number, number]): string => `${frac(a[0]).s} to ${frac(a[1]).s}`
const written = (m: Model): [string, string, string][] =>
  stickOf(m).rows.map((r) => [r.name, span(r.edges), r.mortises.length ? r.mortises.map(span).join(', ') : 'None'])

describe('storyStick: the three-panel door', () => {
  const model = starter('Three-panel door')

  it('has one row per rail, from the bottom up, in the digest’s numbers', () => {
    expect(written(model)).toEqual([
      ['Bottom rail', '0 to 10', '2 3/8 to 4 3/4, 7 1/8 to 9 1/2'],
      ['Lock rail', '28 11/32 to 33 11/32', '28 27/32 to 32 27/32'],
      ['Intermediate rail', '51 21/32 to 56 21/32', '52 5/32 to 56 5/32'],
      ['Top rail', '75 to 80', '75 1/2 to 78 7/8'],
    ])
  })

  it('gives the numbers themselves, not words', () => {
    const rows = stickOf(model).rows
    expect(rows[0].edges).toEqual([0, 10])
    expect(rows[0].mortises).toEqual([
      [2.375, 4.75],
      [7.125, 9.5],
    ])
    expect(rows[3].edges).toEqual([75, 80])
    expect(rows[3].mortises).toEqual([[75.5, 78.875]])
    expect(rows[1].mortises[0][0]).toBeCloseTo(28 + 5 / 6, 6) // the engine's number; 28 27/32 is how it is written
  })

  it('says how the mortises are cut', () => {
    expect(stickOf(model).note).toBe(
      'Inches up from the bottom of each stile. Mortises 1/2″ wide, 3″ deep, centred on the inside edge; the groove fills the rest.',
    )
  })

  it('says through when the tenons go through', () => {
    const through = change(model, throughOps(model, doorOf(model), true))
    expect(stickOf(through).note).toBe(
      'Inches up from the bottom of each stile. Mortises 1/2″ wide, through, centred on the inside edge; the groove fills the rest.',
    )
  })

  it('a stub tenon fills the groove, so it has no mortise of its own', () => {
    const stub = withKind(model, 'top', 'stub')
    expect(written(stub)[3]).toEqual(['Top rail', '75 to 80', 'None'])
    expect(written(stub)[0][2]).toBe('2 3/8 to 4 3/4, 7 1/8 to 9 1/2')
  })

  it('a loose tenon’s mortise is the whole band it sits in', () => {
    const loose = withKind(model, 'top', 'loose')
    expect(written(loose)[3]).toEqual(['Top rail', '75 to 80', '75 1/2 to 78 7/8'])
  })

  it('all stubs: no mortises, and the note is only the measure', () => {
    const stubs = ['top', 'bottom', MID].reduce((m, w) => withKind(m, w, 'stub'), model)
    const stick = stickOf(stubs)
    expect(stick.rows).toHaveLength(4)
    for (const r of stick.rows) expect(r.mortises).toEqual([])
    expect(stick.note).toBe('Inches up from the bottom of each stile.')
  })

  it('butt joints cut no mortises', () => {
    const butt = withKind(model, 'bottom', 'butt')
    expect(written(butt)[0]).toEqual(['Bottom rail', '0 to 10', 'None'])
  })

  it('a door with no middle rail has two rows', () => {
    const none = change(model, removeSplit(model, 'blk_three_panel_1', MID))
    expect(stickOf(none).rows.map((r) => r.name)).toEqual(['Bottom rail', 'Top rail'])
  })
})

describe('storyStick: other doors', () => {
  it('the Shaker door’s stub tenons leave no mortises', () => {
    const stick = stickOf(starter('Shaker cabinet door'))
    expect(stick.rows.map((r) => r.name)).toEqual(['Bottom rail', 'Top rail'])
    expect(stick.rows.map((r) => r.mortises)).toEqual([[], []])
    expect(stick.note).toBe('Inches up from the bottom of each stile.')
  })

  it('a slab door has no stile to lay out', () => {
    expect(stickOf(starter('Slab door'))).toEqual({ note: '', rows: [], rails: [] })
  })
})

describe('storyStick: the mullions along their rails (Task 18)', () => {
  // The three-panel door's top panel split by one mullion, 5″ wide, centred between the stiles.
  const pocket = starter('Three-panel door')
  const mulled = change(pocket, splitSection(pocket, 'blk_three_panel_1', 'sec_three_panel_4', 'mullions', 1, SHOP_DEFAULTS, seqIds('a')))

  it('a door with no mullion has none', () => {
    expect(stickOf(pocket).rails).toEqual([])
  })

  it('each rail the mullion goes into has a stick, from the bottom up, measured from the left edge of the door', () => {
    const { rails } = stickOf(mulled)
    expect(rails.map((r) => r.rail)).toEqual(['Intermediate rail', 'Top rail'])
    for (const r of rails) {
      expect(r.rows).toHaveLength(1)
      expect(r.rows[0].name).toBe('Mullion')
      expect(r.rows[0].edges[0]).toBeCloseTo(18.5, 6)
      expect(r.rows[0].edges[1]).toBeCloseTo(23.5, 6)
      expect(r.rows[0].mortises).toHaveLength(1)
      expect(r.rows[0].mortises[0][0]).toBeCloseTo(19, 6)
      expect(r.rows[0].mortises[0][1]).toBeCloseTo(23, 6)
    }
    expect(rails[0].note).toBe('Inches along from the left edge of the door. Mortises 1/2″ wide, 2 3/8″ deep, centred on the edge the mullions meet.')
  })

  it('the stile’s stick does not change', () => {
    expect(stickOf(mulled).rows).toEqual(stickOf(pocket).rows)
    expect(stickOf(mulled).note).toBe(stickOf(pocket).note)
  })

  it('a stub tenon leaves no mortise, and the note is only the measure', () => {
    const stub = withKind(mulled, 'sec_three_panel_4', 'stub')
    for (const r of stickOf(stub).rails) expect(r.rows[0].mortises).toEqual([])
    expect(stickOf(stub).rails[0].note).toBe('Inches along from the left edge of the door.')
  })

  it('a mullion is listed by its name: a rename shows on the stick', () => {
    const id = must(doorOf(mulled).groups.find((g) => g.dir === 'mullions')).ids[0]
    const named = change(mulled, [{ op: 'update_board', id, patch: { name: 'Centre post' } }])
    expect(stickOf(named).rails.map((r) => r.rows[0].name)).toEqual(['Centre post', 'Centre post'])
  })
})
