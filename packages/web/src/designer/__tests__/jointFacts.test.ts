import { describe, it, expect } from 'vitest'
import type { Model } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { haunchOps, jointKindOps, numberOps, panelOps, throughOps } from '../model/doorOps.js'
import { jointFacts } from '../model/jointFacts.js'
import type { Fact } from '../model/jointFacts.js'
import { change, SPECIES, SWING, starter } from './fixtures.js'

const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

// The close-up's "What you see" facts (digest §3.8), on the three-panel door: tenons 3″ × 1/2″ in
// 1 3/4″ stock, groove 1/2″, panels 1/2″ with the grain across the door.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const factsOf = (m: Model, which: string): Fact[] => jointFacts(m, doorOf(m), which, SPECIES, SWING)
const fact = (facts: Fact[], k: string): Fact => must(facts.find((f) => f.k === k))
const keys = (facts: Fact[]): string[] => facts.map((f) => f.k)
const withNumber = (m: Model, key: string, value: number): Model => change(m, numberOps(m, key, value))
const withKind = (m: Model, which: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), which, kind))

describe('jointFacts: the top rail, a tenon with a haunch', () => {
  const facts = factsOf(starter('Three-panel door'), 'top')

  it('lists every fact, in order, in the digest’s words', () => {
    expect(facts).toEqual([
      { k: 'Tenon', v: '3 3/8″ wide, 3″ long, 1/2″ thick' },
      { k: 'Into the stile', v: '3″ of the 5″ width, leaving 2″ behind it' },
      { k: 'Haunch', v: '1 1/8″ wide, 1/2″ long: it fills the groove to the end of the stile (a quarter of the rail)' },
      { k: 'End of the stile', v: '1 1/8″ of stile beyond the mortise, cut only 1/2″ deep for the haunch' },
      { k: 'Cheeks beside the tenon', v: '5/8″ each side' },
      { k: 'Walls beside the groove', v: '5/8″ each side' },
      { k: 'Panel in the groove', v: 'A snug fit, no play' },
      { k: 'Panel into the rail grooves', v: '11/32″ at its driest, pinned at mid-height' },
      { k: 'If it isn’t pinned', v: 'It can drop and leave 3/16″ in the top groove', bad: true },
      { k: 'Panel into the stile grooves', v: 'The full 1/2″' },
    ])
  })

  it('marks only what is wrong', () => {
    expect(facts.filter((f) => f.bad).map((f) => f.k)).toEqual(['If it isn’t pinned'])
  })
})

describe('jointFacts: the bottom rail, double tenons', () => {
  const facts = factsOf(starter('Three-panel door'), 'bottom')

  it('names each tenon, the haunch, the stub between and the wood beyond the mortise', () => {
    expect(fact(facts, 'Each tenon').v).toBe('2 3/8″ wide, 3″ long, 1/2″ thick')
    expect(keys(facts).slice(0, 5)).toEqual(['Each tenon', 'Into the stile', 'Haunch', 'Between the tenons', 'End of the stile'])
    expect(fact(facts, 'Haunch').v).toBe('2 3/8″ wide, 1/2″ long: it fills the groove to the end of the stile (a quarter of the rail)')
    expect(fact(facts, 'Between the tenons').v).toBe('A stub 2 3/8″ wide, 1/2″ long, fills the groove')
    expect(fact(facts, 'End of the stile').v).toBe('2 3/8″ of stile beyond the mortise, cut only 1/2″ deep for the haunch')
  })

  it('the top rail with double tenons measures the end of the stile from its highest tenon', () => {
    // The mockup measured from the lowest tenon and said 3 3/8″.
    const twin = withKind(starter('Three-panel door'), 'top', 'twin')
    const top = factsOf(twin, 'top')
    expect(fact(top, 'Each tenon').v).toBe('1 1/8″ wide, 3″ long, 1/2″ thick')
    expect(fact(top, 'End of the stile').v).toBe('1 1/8″ of stile beyond the mortise, cut only 1/2″ deep for the haunch')
  })
})

describe('jointFacts: the middle rail has no haunch and no end of the stile', () => {
  const facts = factsOf(starter('Three-panel door'), MID)
  it('lists a tenon and nothing about a haunch', () => {
    expect(fact(facts, 'Tenon').v).toBe('4″ wide, 3″ long, 1/2″ thick')
    expect(keys(facts)).not.toContain('Haunch')
    expect(keys(facts)).not.toContain('End of the stile')
  })
})

describe('jointFacts: what is wrong with a joint', () => {
  it('a tenon 3/8″ thick is thin for the stock, and its haunch slot shows in a 1/2″ groove', () => {
    const facts = factsOf(withNumber(starter('Three-panel door'), 'tenon_t', 0.375), 'top')
    expect(fact(facts, 'Tenon thickness')).toEqual({
      k: 'Tenon thickness',
      v: 'Thin for 1 3/4″ stock: about a third (9/16″) is usual',
      bad: true,
    })
    expect(fact(facts, 'Haunch and groove')).toEqual({
      k: 'Haunch and groove',
      v: 'The haunch is 3/8″ thick in a 1/2″ groove, so its slot shows at the end of the stile',
      bad: true,
    })
    expect(fact(facts, 'Cheeks beside the tenon').v).toBe('11/16″ each side')
  })

  it('a good tenon raises neither', () => {
    const facts = factsOf(starter('Three-panel door'), 'top')
    expect(keys(facts)).not.toContain('Tenon thickness')
    expect(keys(facts)).not.toContain('Haunch and groove')
  })

  it('a groove of 3/8″ leaves the panel short in it', () => {
    const facts = factsOf(withNumber(starter('Three-panel door'), 'groove_d', 0.375), 'top')
    expect(fact(facts, 'Panel into the rail grooves')).toEqual({
      k: 'Panel into the rail grooves',
      v: '7/32″ at its driest, pinned at mid-height; it needs at least 1/4″',
      bad: true,
    })
    expect(fact(facts, 'Panel into the stile grooves').v).toBe('The full 3/8″')
  })

  it('a groove of 1/4″ would let an unpinned panel leave the top groove', () => {
    const facts = factsOf(withNumber(starter('Three-panel door'), 'groove_d', 0.25), 'top')
    expect(fact(facts, 'If it isn’t pinned')).toEqual({
      k: 'If it isn’t pinned',
      v: 'It can drop and leave nothing in the top groove',
      bad: true,
    })
  })

  it('quartersawn panels move less: a pinned panel keeps more, and an unpinned one still keeps enough', () => {
    const base = starter('Three-panel door')
    const quarter = change(base, panelOps(base, doorOf(base), { sawn: 'quarter' }))
    const facts = factsOf(quarter, 'top')
    expect(fact(facts, 'Panel into the rail grooves').v).toBe('13/32″ at its driest, pinned at mid-height')
    expect(fact(facts, 'If it isn’t pinned')).toEqual({ k: 'If it isn’t pinned', v: 'It can drop and leave 5/16″ in the top groove' })
    expect(facts.some((f) => f.bad)).toBe(false)
  })
})

describe('jointFacts: the panel in its groove', () => {
  it('a 3/4″ panel in a 1/2″ groove is rabbeted on the front', () => {
    const facts = factsOf(withNumber(starter('Three-panel door'), 'panel_t', 0.75), 'top')
    expect(fact(facts, 'Panel in the groove').v).toBe('Rabbeted on the front to a 1/2″ tongue, 5/8″ wide')
  })

  it('a thin panel plays in a wide groove', () => {
    const facts = factsOf(withNumber(starter('Three-panel door'), 'panel_t', 0.25), 'top')
    expect(fact(facts, 'Panel in the groove').v).toBe('1/8″ of play each side')
  })

  it('grain running up and down: the stile grooves hold the panel, the rail grooves are full', () => {
    const facts = factsOf(starter('Shaker cabinet door'), 'top')
    expect(fact(facts, 'Panel into the stile grooves').v).toBe('5/16″ at its driest')
    expect(fact(facts, 'Panel into the rail grooves').v).toBe('The full 3/8″')
    expect(keys(facts)).not.toContain('If it isn’t pinned')
    expect(facts.some((f) => f.bad)).toBe(false)
  })
})

describe('jointFacts: a haunch with no groove to say how long it is', () => {
  const base = starter('Three-panel door')
  const bare: Model = { ...base, boards: base.boards.map((b) => (b.id === 'brd_three_panel_1' ? { ...b, edge_grooves: [] } : b)) }

  it('leaves the haunch’s length out of the haunch and the end of the stile', () => {
    const facts = factsOf(bare, 'top')
    expect(fact(facts, 'Haunch').v).toBe('1 1/8″ wide: it fills the groove to the end of the stile (a quarter of the rail)')
    expect(fact(facts, 'End of the stile').v).toBe('1 1/8″ of stile beyond the mortise')
  })

  it('and of the stub between double tenons', () => {
    const facts = factsOf(bare, 'bottom')
    expect(fact(facts, 'Between the tenons').v).toBe('A stub 2 3/8″ wide fills the groove')
    expect(fact(facts, 'End of the stile').v).toBe('2 3/8″ of stile beyond the mortise')
  })

  it('the joint’s own haunch depth is still used', () => {
    const joints = bare.joints.map((j) =>
      j.type === 'mortise_tenon' && ['jnt_three_panel_1', 'jnt_three_panel_2'].includes(j.id) ? { ...j, params: { ...j.params, haunch_depth: 3 / 8 } } : j,
    )
    const facts = factsOf({ ...bare, joints }, 'top')
    expect(fact(facts, 'Haunch').v).toBe('1 1/8″ wide, 3/8″ long: it fills the groove to the end of the stile (a quarter of the rail)')
    expect(fact(facts, 'End of the stile').v).toBe('1 1/8″ of stile beyond the mortise, cut only 3/8″ deep for the haunch')
  })
})

describe('jointFacts: through, haunch, stub, loose and butt', () => {
  const base = starter('Three-panel door')

  it('a through tenon runs the whole stile', () => {
    const facts = factsOf(change(base, throughOps(base, doorOf(base), true)), 'top')
    expect(fact(facts, 'Tenon').v).toBe('3 3/8″ wide, 5″ long, 1/2″ thick')
    expect(fact(facts, 'Into the stile').v).toBe('All the way through the 5″ stile; the end shows on its outer edge')
  })

  it('a haunch you set says it is yours', () => {
    const facts = factsOf(change(base, haunchOps(doorOf(base), 'top', 1.1875)), 'top')
    expect(fact(facts, 'Haunch').v).toBe('1 3/16″ wide, 1/2″ long: it fills the groove to the end of the stile (yours)')
    expect(fact(facts, 'End of the stile').v).toBe('1 3/16″ of stile beyond the mortise, cut only 1/2″ deep for the haunch')
    expect(fact(facts, 'Tenon').v).toBe('3 5/16″ wide, 3″ long, 1/2″ thick')
  })

  it('a stub tenon fills the groove', () => {
    const facts = factsOf(withKind(base, 'top', 'stub'), 'top')
    expect(facts[0]).toEqual({ k: 'Stub tenon', v: '1/2″ long and 1/2″ thick: it fills the groove' })
    expect(keys(facts)).not.toContain('Cheeks beside the tenon')
    expect(fact(facts, 'Walls beside the groove').v).toBe('5/8″ each side')
  })

  it('a loose tenon says how long it is cut, from the cut list, and where the groove shows', () => {
    const facts = factsOf(withKind(base, 'top', 'loose'), 'top')
    expect(facts[0]).toEqual({
      k: 'Loose tenon',
      v: '3 3/8″ wide, 5 15/16″ long, 1/2″ thick, in 3″ mortises in the stile and the rail; 1/16″ short so it can’t bottom out',
    })
    expect(fact(facts, 'End of the stile').v).toBe(
      '1 1/8″ of stile beyond the mortise; the groove shows at the end unless you stop it or plug it',
    )
    expect(fact(facts, 'Cheeks beside the tenon').v).toBe('5/8″ each side')
    expect(keys(facts)).not.toContain('Haunch')
    expect(keys(facts)).not.toContain('Haunch and groove')
  })

  it('a loose tenon on a middle rail has no end of the stile', () => {
    const facts = factsOf(withKind(base, MID, 'loose'), MID)
    expect(fact(facts, 'Loose tenon').v).toMatch(/^4″ wide, 5 15\/16″ long, 1\/2″ thick, in 3″ mortises/)
    expect(keys(facts)).not.toContain('End of the stile')
  })

  it('a butt joint is wrong, and the groove shows at the end of the stile', () => {
    const facts = factsOf(withKind(base, 'top', 'butt'), 'top')
    expect(facts[0]).toEqual({
      k: 'Butt joint',
      v: 'No tenon: it needs screws or dowels to hold, and the groove shows at the end of the stile',
      bad: true,
    })
    expect(keys(facts)).not.toContain('Cheeks beside the tenon')
  })

  it('a butt joint on a middle rail says only that it needs screws or dowels', () => {
    const facts = factsOf(withKind(base, MID, 'butt'), MID)
    expect(facts[0]).toEqual({ k: 'Butt joint', v: 'No tenon: it needs screws or dowels to hold', bad: true })
  })

  it('a rail the door does not have has no facts', () => {
    const shaker = starter('Shaker cabinet door')
    expect(jointFacts(shaker, doorOf(shaker), MID, SPECIES, SWING)).toEqual([])
  })
})
