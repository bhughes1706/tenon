import { describe, it, expect } from 'vitest'
import { applyOps, buildStarterPieces, evaluateRules, makeEmptyModel, tenonsMeet, validateOps } from '../../index.js'
import type { Board, Model } from '../../index.js'
import { board, groove, mt } from './fixtures.js'

// A middle rail along x, 3″ wide (y 8½–11½), with a mullion standing on each of its edges, each
// held by a blind tenon. The mullions are free boards, 3″ wide across x and 10″ long, and go
// `into` inches into the rail's edge.

const rail = (w = 3, y = 10, id = 'brd_rail', name = 'Middle rail', over: Record<string, unknown> = {}): Board =>
  board({ id, name, dims: { l: 30, w, t: 1.75 }, transform: { pos: [15, y, 0.875], rot: [0, 0, 0] }, ...over })

// A mullion above the rail (`up`), whose foot goes into the rail's top edge, or below it, whose
// head goes into the bottom edge. `x` is where it stands along the rail.
const mullion = (id: string, name: string, up: boolean, into: number, x = 15, railW = 3, railY = 10): Board => {
  const l = 10
  const edge = up ? railY + railW / 2 - into : railY - railW / 2 + into
  return board({ id, name, dims: { l, w: 3, t: 1.75 }, transform: { pos: [x, up ? edge + l / 2 : edge - l / 2, 0.875], rot: [0, 0, 90] } })
}

const tenon = (b: string, depth: number | undefined, more: Record<string, unknown> = {}, a = 'brd_rail') =>
  mt(`jnt_${b}`, a, b, { thickness: 0.5, ...(depth === undefined ? {} : { depth }), ...more })

// The two mullions, one on each edge of the 3″ rail, with tenons of `above` and `below` inches.
const rig = (above: number, below: number): Model => {
  const m = makeEmptyModel('mdl_mullions', 'Mullions')
  m.boards.push(rail(), mullion('brd_up', 'Upper mullion', true, above), mullion('brd_down', 'Lower mullion', false, below))
  m.joints.push(tenon('brd_up', above), tenon('brd_down', below))
  return m
}

describe('tenonsMeet', () => {
  it('two blind tenons from opposite edges of a 3″ rail, 1 1/2″ each, meet', () => {
    const errors = tenonsMeet(rig(1.5, 1.5))
    expect(errors).toHaveLength(1)
    expect(errors[0].code).toBe('RULE_TENONS_MEET')
    expect(errors[0].boards).toEqual(['brd_rail', 'brd_up', 'brd_down'])
    expect(errors[0].joints).toEqual(['jnt_brd_up', 'jnt_brd_down'])
    // (3 − 1/16) ÷ 2 = 1.46875, down to a 1/16
    expect(errors[0].msg).toBe(
      'The tenons from Upper mullion and Lower mullion would meet inside Middle rail: make Middle rail wider or the tenons shorter (each 1 7/16″ or less).',
    )
  })

  it('1 7/16″ each leaves room: no error', () => {
    expect(tenonsMeet(rig(1.4375, 1.4375))).toEqual([])
  })

  it('tenons 1/16″ apart are not a conflict, and less than that is', () => {
    expect(tenonsMeet(rig(1.5, 1.4375))).toEqual([]) // 1/16″ left between them
    expect(tenonsMeet(rig(1.5, 1.46875))).toHaveLength(1) // 1/32″
  })

  it('tenons of different lengths: the message gives the equal length that fits', () => {
    const errors = tenonsMeet(rig(2, 1)) // 2″ and 1″ in a 3″ rail: they touch
    expect(errors).toHaveLength(1)
    expect(errors[0].msg).toContain('(each 1 7/16″ or less)')
  })

  it('the length it names leaves room, and a 1/16″ more does not', () => {
    for (const [up, down] of [[1.5, 1.5], [2, 1], [2.25, 0.75], [1.52, 1.5]] as const) {
      const named = /each ([\d /]+)″ or less/.exec(tenonsMeet(rig(up, down))[0].msg)![1]
      const [whole, fraction = '0/1'] = named.split(' ')
      const [n, d] = fraction.split('/').map(Number)
      const max = Number(whole) + n / d
      expect(tenonsMeet(rig(max, max)), `${up} and ${down}`).toEqual([])
      expect(tenonsMeet(rig(max + 1 / 16, max + 1 / 16)), `${up} and ${down}`).toHaveLength(1)
    }
  })

  it('two tenons from the same edge whose mortises overlap meet', () => {
    // Both mullions stand on the rail's top edge, 2″ apart across a 3″ width: the tenons
    // overlap, and no length keeps them apart.
    const m = makeEmptyModel('mdl_same', 'Same edge')
    m.boards.push(rail(), mullion('brd_a', 'Mullion A', true, 1, 14), mullion('brd_b', 'Mullion B', true, 1, 16))
    m.joints.push(tenon('brd_a', 1), tenon('brd_b', 1))
    const errors = tenonsMeet(m)
    expect(errors).toHaveLength(1)
    expect(errors[0].boards).toEqual(['brd_rail', 'brd_a', 'brd_b'])
    expect(errors[0].msg).toBe(
      "The tenons from Mullion A and Mullion B would meet inside Middle rail: shortening them won't keep them apart, so move Mullion A or Mullion B.",
    )
  })

  it('two tenons from the same edge with room between them do not meet', () => {
    const m = makeEmptyModel('mdl_apart', 'Apart')
    m.boards.push(rail(), mullion('brd_a', 'Mullion A', true, 1, 8), mullion('brd_b', 'Mullion B', true, 1, 22))
    m.joints.push(tenon('brd_a', 1), tenon('brd_b', 1))
    expect(tenonsMeet(m)).toEqual([])
  })

  it('a twin tenon does not meet itself', () => {
    const m = makeEmptyModel('mdl_twin', 'Twin')
    m.boards.push(rail(), mullion('brd_up', 'Upper mullion', true, 1.5))
    m.joints.push(tenon('brd_up', 1.5, { twin: true, width_shoulders: [0, 0] }))
    expect(tenonsMeet(m)).toEqual([])
  })

  it('a twin tenon does meet another joint, once, not once for each tenon', () => {
    const m = rig(1.5, 1.5)
    m.joints = [tenon('brd_up', 1.5, { twin: true }), tenon('brd_down', 1.5)]
    expect(tenonsMeet(m)).toHaveLength(1)
  })

  it('tenons into different parts never meet', () => {
    const m = makeEmptyModel('mdl_two', 'Two rails')
    m.boards.push(
      rail(),
      rail(3, 40, 'brd_rail2', 'Other rail'),
      mullion('brd_up', 'Upper mullion', true, 1.5),
      mullion('brd_down', 'Lower mullion', false, 1.5, 15, 3, 40),
    )
    m.joints.push(tenon('brd_up', 1.5), tenon('brd_down', 1.5, {}, 'brd_rail2'))
    expect(tenonsMeet(m)).toEqual([])
  })

  it('a through tenon is exempt', () => {
    // 3″ tenons through a 3″ rail from each side: blind tenons they are not.
    expect(tenonsMeet(rig(3, 3))).toEqual([])
  })

  it('a disabled joint is not counted', () => {
    const m = rig(1.5, 1.5)
    m.joints = m.joints.map((j) => (j.id === 'jnt_brd_down' ? { ...j, enabled: false } : j))
    expect(tenonsMeet(m)).toEqual([])
  })

  it('a loose tenon counts', () => {
    // Two mullions that stop at the rail's edges, with a 1 1/2″ loose tenon into the rail from each.
    const m = makeEmptyModel('mdl_loose', 'Loose')
    m.boards.push(rail(), mullion('brd_up', 'Upper mullion', true, 0), mullion('brd_down', 'Lower mullion', false, 0))
    m.joints.push(tenon('brd_up', 1.5, { loose: true }), tenon('brd_down', 1.5, { loose: true }))
    const errors = tenonsMeet(m)
    expect(errors).toHaveLength(1)
    expect(errors[0].msg).toContain('(each 1 7/16″ or less)')
  })

  it('a stub tenon counts, and no length helps it', () => {
    // A 0.9″ rail grooved 1/2″ deep from each edge: the two stubs fill the grooves, and the
    // grooves overlap.
    const m = makeEmptyModel('mdl_stub', 'Stubs')
    m.boards.push(
      rail(0.9, 10, 'brd_rail', 'Thin rail', { edge_grooves: [groove('egv_t', 'top'), groove('egv_b', 'bottom')] }),
      mullion('brd_up', 'Upper panel', true, 0.5, 15, 0.9),
      mullion('brd_down', 'Lower panel', false, 0.5, 15, 0.9),
    )
    m.joints.push(tenon('brd_up', undefined, { stub: true }), tenon('brd_down', undefined, { stub: true }))
    const errors = tenonsMeet(m)
    expect(errors).toHaveLength(1)
    expect(errors[0].msg).toContain("shortening them won't keep them apart")
  })

  it('a part turned off square is left alone: its boxes are only a bound', () => {
    // The whole assembly turned 30° about z.
    const th = (30 * Math.PI) / 180
    const m = rig(1.5, 1.5)
    m.boards = m.boards.map((b) => {
      const [x, y, z] = b.transform.pos
      return {
        ...b,
        transform: {
          pos: [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th), z],
          rot: [b.transform.rot[0], b.transform.rot[1], b.transform.rot[2] + 30],
        },
      }
    })
    expect(tenonsMeet(m)).toEqual([])
  })

  it('the starter doors have none', () => {
    const starters = buildStarterPieces().filter((p) => p.shelf === 'doors')
    expect(starters.map((p) => p.name)).toHaveLength(9)
    for (const p of starters) expect(tenonsMeet(p.doc), p.name).toEqual([])
  })
})

// R63: only tenons that go into one part along the same axis, from the same face or from opposite
// faces, are checked (door layouts §5.4). A table leg's two aprons go in at right angles: the shop
// mitres the tips, and build 1 doesn't check that corner (the build before had no check at all).
describe('tenonsMeet: tenons at right angles', () => {
  // A 1 3/4″ leg standing up z, a front apron along x and a side apron along y, each 4″ wide with
  // a 1″ tenon into the leg's top: the ordinary table-leg corner.
  const corner = (depth = 1): Model => {
    const m = makeEmptyModel('mdl_table', 'Table corner')
    m.boards.push(
      board({ id: 'brd_leg', name: 'Leg', dims: { l: 28, w: 1.75, t: 1.75 }, transform: { pos: [0.875, 0.875, 14], rot: [0, 90, 0] } }),
      board({ id: 'brd_front', name: 'Front apron', dims: { l: 20, w: 4, t: 0.75 }, transform: { pos: [10.75, 0.875, 24], rot: [90, 0, 0] } }),
      board({ id: 'brd_side', name: 'Side apron', dims: { l: 20, w: 4, t: 0.75 }, transform: { pos: [0.875, 10.75, 24], rot: [0, 90, 90] } }),
    )
    m.joints.push(mt('jnt_front', 'brd_leg', 'brd_front', { depth }), mt('jnt_side', 'brd_leg', 'brd_side', { depth }))
    return m
  }

  it('the table-leg corner is not refused, though the two tenons cross inside the leg', () => {
    expect(tenonsMeet(corner())).toEqual([])
    expect(evaluateRules(corner()).errors).toEqual([])
  })

  it('a batch that makes the corner is taken', () => {
    const m = corner()
    m.joints = m.joints.filter((j) => j.id !== 'jnt_side')
    const r = validateOps([{ op: 'add_joint', joint: { id: 'jnt_side', type: 'mortise_tenon', a: 'brd_leg', b: 'brd_side', params: { depth: 1 } } }], m)
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
  })

  it('the door case is still refused: tenons along one axis, from opposite faces and from the same face', () => {
    expect(tenonsMeet(rig(1.5, 1.5)).map((e) => e.code)).toEqual(['RULE_TENONS_MEET'])
    const same = makeEmptyModel('mdl_same', 'Same edge')
    same.boards.push(rail(), mullion('brd_a', 'Left mullion', true, 1.5, 14), mullion('brd_b', 'Right mullion', true, 1.5, 16))
    same.joints.push(tenon('brd_a', 1.5), tenon('brd_b', 1.5))
    expect(tenonsMeet(same).map((e) => e.code)).toEqual(['RULE_TENONS_MEET'])
  })

  it('a third tenon along an axis one of them shares is still checked against it', () => {
    // The leg corner, and a second front apron below the first whose tenon runs into it.
    const m = corner()
    m.boards.push(board({ id: 'brd_low', name: 'Low rail', dims: { l: 20, w: 4, t: 0.75 }, transform: { pos: [10.75, 0.875, 21], rot: [90, 0, 0] } }))
    m.joints.push(mt('jnt_low', 'brd_leg', 'brd_low', { depth: 1 }))
    const errors = tenonsMeet(m)
    expect(errors.map((e) => e.joints)).toEqual([['jnt_front', 'jnt_low']])
  })
})

describe('tenonsMeet in the rules', () => {
  it('evaluateRules reports it', () => {
    expect(evaluateRules(rig(1.5, 1.5)).errors.map((e) => e.code)).toEqual(['RULE_TENONS_MEET'])
    expect(evaluateRules(rig(1.4375, 1.4375)).errors).toEqual([])
  })

  it('validateOps refuses a batch that brings it, and takes the one that clears it', () => {
    const m = rig(1.5, 1.5)
    m.joints = m.joints.filter((j) => j.id !== 'jnt_brd_down')
    const add = (depth: number) => [
      { op: 'add_joint', joint: { id: 'jnt_brd_down', type: 'mortise_tenon', a: 'brd_rail', b: 'brd_down', params: { depth, thickness: 0.5 } } },
    ]
    const refused = validateOps(add(1.5), m)
    expect(refused.ok).toBe(false)
    expect(refused.errors.join('\n')).toContain('RULE_TENONS_MEET: The tenons from Upper mullion and Lower mullion would meet')
    expect(refused.rule_errors.map((e) => e.code)).toEqual(['RULE_TENONS_MEET'])

    const ok = validateOps(add(1.4375), m)
    expect(ok.errors).toEqual([])
    expect(applyOps(m, ok.ops).rule_errors).toEqual([])
  })

  it('a model that already has it can still take other edits', () => {
    const r = validateOps([{ op: 'update_board', id: 'brd_up', patch: { name: 'Top mullion' } }], rig(1.5, 1.5))
    expect(r.errors).toEqual([])
    expect(r.rule_errors.map((e) => e.code)).toEqual(['RULE_TENONS_MEET'])
  })

  it('a part the rules left as it was is not reported', () => {
    // The tenons' boards cannot be placed (a rule names a board that is not there), so where
    // they stand is not known: say nothing about them.
    const m = rig(1.5, 1.5)
    const at = { rule: 'at', mine: 'min', to: { of: 'brd_missing', at: 'min' } }
    m.boards = m.boards.map((b) =>
      b.id === 'brd_up'
        ? { ...b, place: { kind: 'axes', x: at, y: at, z: at } as Board['place'] }
        : b,
    )
    const codes = evaluateRules(m).errors.map((e) => e.code)
    expect(codes).toEqual(['RULE_UNKNOWN_ANCHOR'])
  })
})
