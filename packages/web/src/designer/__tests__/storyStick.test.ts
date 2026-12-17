import { describe, it, expect } from 'vitest'
import { frameBlock, jointLayout, removeSplit, seqIds, SHOP_DEFAULTS, splitSection } from '@tenon/core'
import type { Model } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { jointKindOps, throughOps } from '../model/doorOps.js'
import { frac } from '../model/inches.js'
import { storyStick } from '../model/storyStick.js'
import type { StickRow } from '../model/storyStick.js'
import { change, starter } from './fixtures.js'

// The story sticks (digest §5): each stile's, every rail into it with its edges and its mortises,
// measured up from the bottom of the stile. Three-panel door: the pocket door's four rails.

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
const writeRows = (rows: StickRow[]): [string, string, string][] =>
  rows.map((r) => [r.name, span(r.edges), r.mortises.length ? r.mortises.map(span).join(', ') : 'None'])
// The left stile's stick as written, or the right's (`k` 1).
const written = (m: Model, k = 0): [string, string, string][] => writeRows(stickOf(m).stiles[k].rows)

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

  it('each stile has its own stick, named for it; on this door the two say the same', () => {
    const { stiles } = stickOf(model)
    expect(stiles.map((s) => s.part)).toEqual(['Left stile', 'Right stile'])
    expect(written(model, 1)).toEqual(written(model))
    expect(stiles[1].note).toBe(stiles[0].note)
  })

  it('gives the numbers themselves, not words', () => {
    const rows = stickOf(model).stiles[0].rows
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
    expect(stickOf(model).stiles[0].note).toBe(
      'Inches up from the bottom of the stile. Mortises 1/2″ wide, 3″ deep, centred on the inside edge; the groove fills the rest.',
    )
  })

  it('says through when the tenons go through', () => {
    const through = change(model, throughOps(model, doorOf(model), true))
    expect(stickOf(through).stiles[0].note).toBe(
      'Inches up from the bottom of the stile. Mortises 1/2″ wide, through, centred on the inside edge; the groove fills the rest.',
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
    for (const stick of stickOf(stubs).stiles) {
      expect(stick.rows).toHaveLength(4)
      for (const r of stick.rows) expect(r.mortises).toEqual([])
      expect(stick.note).toBe('Inches up from the bottom of the stile.')
    }
  })

  it('butt joints cut no mortises', () => {
    const butt = withKind(model, 'bottom', 'butt')
    expect(written(butt)[0]).toEqual(['Bottom rail', '0 to 10', 'None'])
  })

  it('a door with no middle rail has two rows', () => {
    const none = change(model, removeSplit(model, 'blk_three_panel_1', MID))
    expect(stickOf(none).stiles[0].rows.map((r) => r.name)).toEqual(['Bottom rail', 'Top rail'])
  })
})

describe('storyStick: other doors', () => {
  it('the Shaker door’s stub tenons leave no mortises', () => {
    const [stick] = stickOf(starter('Shaker cabinet door')).stiles
    expect(stick.rows.map((r) => r.name)).toEqual(['Bottom rail', 'Top rail'])
    expect(stick.rows.map((r) => r.mortises)).toEqual([[], []])
    expect(stick.note).toBe('Inches up from the bottom of the stile.')
  })

  it('a slab door has no stile to lay out', () => {
    expect(stickOf(starter('Slab door'))).toEqual({ stiles: [], mullions: [], rails: [] })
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
    expect(rails.map((r) => r.part)).toEqual(['Intermediate rail', 'Top rail'])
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

  it('the stiles’ sticks do not change, and no mullion has one: no rail goes into it', () => {
    expect(stickOf(mulled).stiles).toEqual(stickOf(pocket).stiles)
    expect(stickOf(mulled).mullions).toEqual([])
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

// Final review I1 (R64): each stile's stick lists the rails that go into that stile, and a mullion that
// rails go into has a stick of its own. Every mortise is core's tenon band for that end's own joint.
describe('storyStick: each stile its own, and a mullion that rails go into (I1, R64)', () => {
  const BLOCK = 'blk_three_panel_1'
  const pocket = starter('Three-panel door')
  const columns = (m: Model): string[] => must(must(frameBlock(m)).root.split).sections.map((s) => s.id)
  const idsOf = (m: Model, key: string): string[] => must(doorOf(m).groups.find((g) => g.key === key)).ids
  // Core's tenon bands where `b`'s end goes into `a`.
  const bandsOf = (m: Model, a: string, b: string): [number, number][] => {
    const board = (id: string) => must(m.boards.find((x) => x.id === id))
    const joint = must(m.joints.find((j) => j.a === a && j.b === b))
    if (joint.type !== 'mortise_tenon') throw new Error('not a mortise and tenon')
    return must(jointLayout(board(a), board(b), joint.params)).tenonBands
  }

  describe('the review’s nested door: the pocket door’s top section split by a mullion, a rail in its left column', () => {
    const ids = seqIds('n')
    const mulled = change(pocket, splitSection(pocket, BLOCK, 'sec_three_panel_4', 'mullions', 1, SHOP_DEFAULTS, ids))
    const top = must(must(frameBlock(mulled)).root.split).sections[2]
    const left = must(top.split).sections[0].id
    const nested = change(mulled, splitSection(mulled, BLOCK, left, 'rails', 1, SHOP_DEFAULTS, ids))
    const [rail] = idsOf(nested, left)
    const [post] = idsOf(nested, top.id)
    const NAME = 'Intermediate rail, top section, left section'

    it('the rail is on the left stile’s stick, at core’s band, and not on the right stile’s', () => {
      const [l, r] = stickOf(nested).stiles
      expect(l.rows.map((x) => x.name)).toEqual(['Bottom rail', 'Lock rail', 'Intermediate rail', NAME, 'Top rail'])
      expect(r.rows.map((x) => x.name)).toEqual(['Bottom rail', 'Lock rail', 'Intermediate rail', 'Top rail'])
      expect(must(l.rows.find((x) => x.name === NAME)).mortises).toEqual(bandsOf(nested, must(doorOf(nested).stileL), rail))
    })

    it('the mullion has a stick of the rail, measured up from the bottom of the door, at core’s band and depth', () => {
      const { mullions } = stickOf(nested)
      expect(mullions.map((s) => s.part)).toEqual(['Mullion'])
      const [stick] = mullions
      expect(stick.note).toBe('Inches up from the bottom of the door. Mortises 1/2″ wide, 2 3/8″ deep, centred on the edge the rails meet.')
      expect(stick.rows.map((x) => x.name)).toEqual([NAME])
      const box = doorOf(nested).partById[rail].box
      expect(stick.rows[0].edges).toEqual([box.min[1], box.max[1]])
      expect(stick.rows[0].mortises).toEqual(bandsOf(nested, post, rail))
    })
  })

  describe('layout A with a rail in each column', () => {
    const ids = seqIds('a')
    const one = change(pocket, removeSplit(pocket, BLOCK, MID))
    const mulled = change(one, splitSection(one, BLOCK, MID, 'mullions', 1, SHOP_DEFAULTS, ids))
    const railIn = (m: Model, k: number): Model => change(m, splitSection(m, BLOCK, columns(m)[k], 'rails', 1, SHOP_DEFAULTS, ids))
    const both = railIn(railIn(mulled, 0), 1)
    const [leftRail] = idsOf(both, columns(both)[0])
    const [rightRail] = idsOf(both, columns(both)[1])
    const [post] = idsOf(both, MID)
    const door = doorOf(both)

    it('each stile lists its own column’s rail, at core’s band for the stile end', () => {
      const [l, r] = stickOf(both).stiles
      expect(writeRows(l.rows)).toEqual([
        ['Bottom rail', '0 to 10', '2 3/8 to 4 3/4, 7 1/8 to 9 1/2'],
        ['Intermediate rail, left section', '40 to 45', '40 1/2 to 44 1/2'],
        ['Top rail', '75 to 80', '75 1/2 to 78 7/8'],
      ])
      expect(writeRows(r.rows)).toEqual([
        ['Bottom rail', '0 to 10', '2 3/8 to 4 3/4, 7 1/8 to 9 1/2'],
        ['Intermediate rail, right section', '40 to 45', '40 1/2 to 44 1/2'],
        ['Top rail', '75 to 80', '75 1/2 to 78 7/8'],
      ])
      expect(l.rows[1].mortises).toEqual(bandsOf(both, must(door.stileL), leftRail))
      expect(r.rows[1].mortises).toEqual(bandsOf(both, must(door.stileR), rightRail))
    })

    it('the mullion’s stick has both rails, one from each side, at core’s bands', () => {
      const [stick] = stickOf(both).mullions
      expect(stick.part).toBe('Mullion')
      expect(writeRows(stick.rows)).toEqual([
        ['Intermediate rail, left section', '40 to 45', '40 1/2 to 44 1/2'],
        ['Intermediate rail, right section', '40 to 45', '40 1/2 to 44 1/2'],
      ])
      expect(stick.rows.map((x) => x.mortises)).toEqual([bandsOf(both, post, leftRail), bandsOf(both, post, rightRail)])
      expect(stick.note).toBe('Inches up from the bottom of the door. Mortises 1/2″ wide, 2 3/8″ deep, centred on the edge the rails meet.')
    })

    it('the top and bottom rails keep their sticks of the mullion', () => {
      expect(stickOf(both).rails.map((s) => [s.part, s.rows.map((x) => x.name)])).toEqual([
        ['Bottom rail', ['Mullion']],
        ['Top rail', ['Mullion']],
      ])
    })
  })
})
