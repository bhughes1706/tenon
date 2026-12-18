import { describe, it, expect } from 'vitest'
import { STARTER_HARDWARE, evaluateRules, makeEmptyModel, makeHardwarePlacementId } from '@tenon/core'
import type { Explain, Model } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { haunchOps, jointKindOps, numberOps, throughOps } from '../model/doorOps.js'
import { frac } from '../model/inches.js'
import { haunchWhy, railLengthWhy, whyForAxis } from '../model/why.js'
import type { Why } from '../model/why.js'
import { boardDimKey, boardDimOps, doorDims, jointDims, labelSize, placeLabels } from '../drawing/dims.js'
import type { Dim } from '../drawing/dims.js'
import { drawDoor } from '../drawing/doorScene.js'
import type { DoorDrawOpts } from '../drawing/doorScene.js'
import { jointScene } from '../drawing/jointScene.js'
import type { JointMode } from '../drawing/jointScene.js'
import { JOINT_PAD, DOOR_PAD, boundsOf, cam, corners, fitView, project } from '../drawing/projection.js'
import type { Shape } from '../drawing/projection.js'
import { SPECIES, SWING, cabinet, change, starter } from './fixtures.js'

const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

// Sizes on the drawing (digest §2.4, §3.4, §3.5, §3.9): which dimensions show for what is
// picked on the whole door and in the joint close-up, with the engine's values, kinds, keys and
// why trees, and where their labels go. From run.cjs #45, #49, #196–202, #210, #214, #217, #221.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

// What the screen holds for a model: the evaluated model, its explain and its door.
const read = (m: Model): { model: Model; explain: Explain; door: Door } => {
  const r = evaluateRules(m)
  return { model: r.model, explain: r.explain, door: must(readDoor(r.model)) }
}
const withKind = (m: Model, which: string, kind: JointKind): Model => change(m, jointKindOps(m, must(readDoor(m)), which, kind))
const withNumber = (m: Model, key: string, value: number): Model => change(m, numberOps(m, key, value))

const three = starter('Three-panel door')

const brief = (ds: Dim[]) => ds.map((d) => ({ title: d.title, kind: d.kind, value: d.value, key: d.key }))
const byKey = (ds: Dim[], key: string): Dim => must(ds.find((d) => d.key === key))
const byTitle = (ds: Dim[], title: string): Dim => must(ds.find((d) => d.title === title))
const whyOf = (d: Dim): Why => must(d.why)

// The stage's shapes for the whole door.
const shapesOf = (model: Model, door: Door, o: Partial<DoorDrawOpts>): Shape[] =>
  drawDoor(model, door, { apart: false, pick: null, hoverPart: null, lit: new Set(), dropFace: null, ...o }).shapes

describe('doorDims: the whole door', () => {
  const { model, explain, door } = read(three)

  it('nothing picked: Width, Height and Thickness, all yours (run.cjs #45)', () => {
    const ds = doorDims(model, door, explain, null)
    expect(brief(ds)).toEqual([
      { title: 'Width', kind: 'yours', value: 42, key: 'size.0' },
      { title: 'Height', kind: 'yours', value: 80, key: 'size.1' },
      { title: 'Thickness', kind: 'yours', value: 1.75, key: 'size.2' },
    ])
    // along the bottom front edge, up the left front edge, and through the thickness at the right
    expect(ds.map((d) => [d.a, d.b, d.off, d.level])).toEqual([
      [[0, 0, 1.75], [42, 0, 1.75], [0, -1, 0], 0],
      [[0, 0, 1.75], [0, 80, 1.75], [-1, 0, 0], 0],
      [[42, 0, 0], [42, 0, 1.75], [1, 0, 0], 0],
    ])
    expect(new Set(ds.map((d) => d.id)).size).toBe(3)
  })

  it('a pick that is gone, or an empty pick, keeps the door sizes', () => {
    expect(doorDims(model, door, explain, {}).length).toBe(3)
    expect(doorDims(model, door, explain, { part: 'brd_gone' }).length).toBe(3)
    expect(doorDims(model, door, explain, { hw: 'hwp_gone' }).length).toBe(3)
  })
})

describe('doorDims: a rail', () => {
  const { model, explain, door } = read(three)

  it('top rail: a tenon at each end, between the stiles, its length and its width (run.cjs #49)', () => {
    const ds = doorDims(model, door, explain, { part: 'brd_three_panel_3' })
    expect(ds.map((d) => d.value)).toEqual([3, 3, 32, 38, 5])
    expect(ds.map((d) => d.kind)).toEqual(['yours', 'yours', 'follows', 'follows', 'yours'])
    const [a, b, between, length, width] = ds
    for (const end of [a, b]) {
      expect(end.key).toBe('tenon_len')
      expect(end.title).toBe('Tenon length')
    }
    expect([a.outside, b.outside]).toEqual(['a', 'b'])

    const rail = railLengthWhy(model, explain, door, 'brd_three_panel_3')
    expect(length.title).toBe('Top rail length')
    expect(length.why).toEqual(rail)
    expect(length.level).toBe(1)
    expect(between.title).toBe('Between the stiles')
    const first = rail.tokens.find((t) => t.t === 'num')
    expect(between.why).toEqual(first?.t === 'num' ? first.why : undefined)
    expect(whyOf(between).title).toBe('Between the stiles')

    expect(width.title).toBe('Top rail width')
    expect(width.key).toBe('top_rail_w')

    // on the rail's top edge, at its front: the ends outside the stiles' faces at 5 and 37
    expect([a.a, a.b]).toEqual([[2, 80, 1.75], [5, 80, 1.75]])
    expect([b.a, b.b]).toEqual([[37, 80, 1.75], [40, 80, 1.75]])
    expect([between.a, between.b]).toEqual([[5, 80, 1.75], [37, 80, 1.75]])
    expect([length.a, length.b]).toEqual([[2, 80, 1.75], [40, 80, 1.75]])
    // the width up the door's right edge
    expect([width.a, width.b, width.off]).toEqual([[42, 75, 1.75], [42, 80, 1.75], [1, 0, 0]])
  })

  it('the bottom rail is measured on its bottom edge; a middle rail names itself', () => {
    const bottom = doorDims(model, door, explain, { part: 'brd_three_panel_4' })
    expect(bottom.map((d) => d.off[1]).slice(0, 4)).toEqual([-1, -1, -1, -1])
    expect(byTitle(bottom, 'Bottom rail width').key).toBe('bottom_rail_w')

    const mid = doorDims(model, door, explain, { part: 'brd_three_panel_7' })
    expect(mid.map((d) => d.value)).toEqual([3, 3, 32, 38, 5])
    expect(mid[3].title).toBe('Intermediate rail length')
    expect(whyOf(mid[3]).title).toBe('Middle rail length')
    expect(byTitle(mid, 'Middle rail width').key).toBe('mid_rail_w')
  })

  it('stub: the ends are the groove depth, yours', () => {
    const s = read(withKind(three, 'top', 'stub'))
    const rail = doorDims(s.model, s.door, s.explain, { part: 'brd_three_panel_3' })
    expect(rail.map((d) => d.value)).toEqual([0.5, 0.5, 32, 33, 5])
    for (const end of rail.slice(0, 2)) {
      expect(end).toMatchObject({ kind: 'yours', key: 'groove_d', title: 'Stub tenon length (the groove depth)' })
    }
  })

  it('the Shaker door: its stub tenons are a yours 3/8 (run.cjs #88)', () => {
    const s = read(starter('Shaker cabinet door'))
    const ends = doorDims(s.model, s.door, s.explain, { part: must(s.door.groups[0]).ids[0] }).filter((d) => d.outside)
    expect(ends.map((d) => [d.kind, frac(d.value).s, d.key])).toEqual([
      ['yours', '3/8', 'groove_d'],
      ['yours', '3/8', 'groove_d'],
    ])
  })

  it('through: the ends follow the stile width', () => {
    const t = read(change(three, throughOps(three, door, true)))
    const rail = doorDims(t.model, t.door, t.explain, { part: 'brd_three_panel_3' })
    expect(rail.map((d) => d.value)).toEqual([5, 5, 32, 42, 5])
    for (const end of rail.slice(0, 2)) {
      expect(end.kind).toBe('follows')
      expect(end.title).toBe('Through tenon length')
      expect(end.key).toBeUndefined()
      expect(whyOf(end).title).toBe('Through tenon length')
    }
  })

  it('loose: square ends, so no end labels and no length beyond the span', () => {
    const l = read(withKind(three, 'top', 'loose'))
    const rail = doorDims(l.model, l.door, l.explain, { part: 'brd_three_panel_3' })
    expect(rail.map((d) => d.title)).toEqual(['Between the stiles', 'Top rail width'])
    expect(rail.map((d) => d.value)).toEqual([32, 5])
  })
})

describe('doorDims: a stile, a panel, the slab', () => {
  const { model, explain, door } = read(three)

  it('stile: length follows the door height, width is yours, thickness follows', () => {
    for (const id of ['brd_three_panel_1', 'brd_three_panel_2']) {
      const ds = doorDims(model, door, explain, { part: id })
      expect(brief(ds)).toEqual([
        { title: 'Stile length', kind: 'follows', value: 80, key: undefined },
        { title: 'Stile width', kind: 'yours', value: 5, key: 'stile_w' },
        { title: 'Stile thickness', kind: 'follows', value: 1.75, key: undefined },
      ])
      expect(ds[0].why).toEqual(whyForAxis(model, explain, door, id, 'y', 'Stile length'))
      expect(ds[2].why).toEqual(whyForAxis(model, explain, door, id, 'z', 'Stile thickness'))
    }
    const left = doorDims(model, door, explain, { part: 'brd_three_panel_1' })
    const right = doorDims(model, door, explain, { part: 'brd_three_panel_2' })
    expect(left[0].off).toEqual([-1, 0, 0])
    expect(left[0].a[0]).toBeCloseTo(0, 12)
    expect(right[0].off).toEqual([1, 0, 0])
    expect(right[0].a[0]).toBeCloseTo(42, 12)
  })

  it('panel: the opening follows, the thickness is yours', () => {
    const ds = doorDims(model, door, explain, { part: 'brd_three_panel_8' })
    expect(ds.map((d) => [d.title, d.kind, d.key])).toEqual([
      ['Opening width', 'follows', undefined],
      ['Opening height', 'follows', undefined],
      ['Panel thickness', 'yours', 'panel_t'],
    ])
    expect(ds[0].value).toBe(32)
    expect(ds[1].value).toBeCloseTo(55 / 3, 12)
    expect(ds[2].value).toBe(0.5)
    expect(ds[0].why).toEqual(whyForAxis(model, explain, door, 'brd_three_panel_8', 'x', 'Opening width'))
    expect(ds[1].why).toEqual(whyForAxis(model, explain, door, 'brd_three_panel_8', 'y', 'Opening height'))
  })

  it('pulled apart, the labels move with their part', () => {
    const together = doorDims(model, door, explain, { part: 'brd_three_panel_8' })
    const apart = doorDims(model, door, explain, { part: 'brd_three_panel_8' }, true)
    const drawn = (a: boolean, id: string) =>
      boundsOf(must(shapesOf(model, door, { apart: a }).find((s) => s.id === id)))
    const dz = drawn(true, 'brd_three_panel_8').max[2] - drawn(false, 'brd_three_panel_8').max[2]
    expect(dz).toBeGreaterThan(0)
    expect(apart[0].a[2] - together[0].a[2]).toBeCloseTo(dz, 12)

    // the rail's width sits at the right stile's outer edge, which moves out
    const dx = drawn(true, 'brd_three_panel_2').max[0] - drawn(false, 'brd_three_panel_2').max[0]
    const rail = doorDims(model, door, explain, { part: 'brd_three_panel_3' }, true)
    expect(byTitle(rail, 'Top rail width').a[0]).toBeCloseTo(42 + dx, 12)
    // the rail itself stays
    expect(byTitle(rail, 'Between the stiles').a).toEqual([5, 80, 1.75])
  })

  it('the slab door: picking the slab keeps the door sizes', () => {
    const slab = starter('Slab door')
    const r = evaluateRules(slab)
    const d = must(readDoor(r.model))
    const ds = doorDims(r.model, d, r.explain, { part: must(d.slab) })
    expect(ds.map((x) => x.key)).toEqual(['size.0', 'size.1', 'size.2'])
  })
})

describe('doorDims: hardware', () => {
  const flush = must(STARTER_HARDWARE.find((t) => t.kind === 'flush_pull'))
  const id = makeHardwarePlacementId()
  const withPull = change(three, [
    {
      op: 'add_hardware',
      placement: { id, type: flush, on: 'brd_three_panel_1', face: 'front', u: { from: 'min', dist: 1.5 }, v: { from: 'min', dist: 36 } },
    },
  ])
  const { model, explain, door } = read(withPull)

  it('a flush pull on the left stile front: from the left edge and from the bottom, both yours', () => {
    const ds = doorDims(model, door, explain, { hw: id })
    expect(ds.map((d) => [d.title, d.kind, d.value, d.editHw])).toEqual([
      ['From the left edge of the door', 'yours', 1.5, { id, axis: 'u' }],
      ['From the bottom of the door', 'yours', 36, { id, axis: 'v' }],
    ])
    // from the door's edge to the pull's centre, on the stile's front face
    expect([ds[0].a, ds[0].b, ds[0].off]).toEqual([[0, 36, 1.75], [1.5, 36, 1.75], [0, -1, 0]])
    expect([ds[1].a, ds[1].b, ds[1].off]).toEqual([[1.5, 0, 1.75], [1.5, 36, 1.75], [-1, 0, 0]])
    for (const d of ds) expect(d.key).toBeUndefined()
  })

  it('measured from the far edge: from the right edge, from the top', () => {
    const far = change(three, [
      {
        op: 'add_hardware',
        placement: { id, type: flush, on: 'brd_three_panel_2', face: 'front', u: { from: 'max', dist: 2.5 }, v: { from: 'max', dist: 40 } },
      },
    ])
    const f = read(far)
    const ds = doorDims(f.model, f.door, f.explain, { hw: id })
    expect(ds.map((d) => [d.title, d.value])).toEqual([
      ['From the right edge of the door', 2.5],
      ['From the top of the door', 40],
    ])
    expect([ds[0].a[0], ds[0].b[0]]).toEqual([42, 39.5])
    expect([ds[1].a[1], ds[1].b[1]]).toEqual([80, 40])
  })

  it('pulled apart, it moves with its stile', () => {
    const together = doorDims(model, door, explain, { hw: id })
    const apart = doorDims(model, door, explain, { hw: id }, true)
    const dx = apart[0].a[0] - together[0].a[0]
    expect(dx).toBeLessThan(0)
    expect(apart[0].b[0] - together[0].b[0]).toBeCloseTo(dx, 12)
    expect(apart[1].a[0] - together[1].a[0]).toBeCloseTo(dx, 12)
  })
})

describe('doorDims: a model that is not a door', () => {
  const plank = change(makeEmptyModel('mdl_v1', 'A plank'), [
    {
      op: 'add_board',
      board: {
        id: 'brd_plank',
        name: 'Plank',
        dims: { l: 24, w: 5.5, t: 0.75 },
        species: 'spc_white_oak',
        transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      },
    },
  ])

  it('a free board: length, width and thickness are yours, edited through update_board', () => {
    const { model, explain } = evaluateRules(plank)
    expect(readDoor(model)).toBeNull()
    const ds = doorDims(model, null, explain, { part: 'brd_plank' })
    expect(brief(ds)).toEqual([
      { title: 'Plank length', kind: 'yours', value: 24, key: boardDimKey('brd_plank', 'l') },
      { title: 'Plank width', kind: 'yours', value: 5.5, key: boardDimKey('brd_plank', 'w') },
      { title: 'Plank thickness', kind: 'yours', value: 0.75, key: boardDimKey('brd_plank', 't') },
    ])
    const ops = must(boardDimOps(model, must(ds[0].key), 30))
    expect(ops).toEqual([{ op: 'update_board', id: 'brd_plank', patch: { dims: { l: 30, w: 5.5, t: 0.75 } } }])
    expect(must(change(model, ops).boards.find((b) => b.id === 'brd_plank')).dims.l).toBe(30)
    // a number name, a piece size or a haunch is not a board's own size
    for (const key of ['stile_w', 'size.0', 'haunch:top']) expect(boardDimOps(model, key, 30)).toBeNull()
  })

  it('nothing picked on a model with no piece: no sizes', () => {
    const { model, explain } = evaluateRules(plank)
    expect(doorDims(model, null, explain, null)).toEqual([])
  })

  it('a placed board: a span follows, a linked size is yours with the number, the rest is its own', () => {
    const piece = { of: 'piece', at: 'min' } as const
    const top = { of: 'piece', at: 'max' } as const
    const oak = { species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } }
    const box = change(makeEmptyModel('mdl_box', 'A box'), [
      { op: 'set_piece_size', size: [24, 30, 12] },
      { op: 'set_number', name: 'shelf_t', value: 0.75, label: 'Shelf thickness', group: 'Size' },
      {
        op: 'add_board',
        board: {
          ...oak,
          id: 'brd_shelf',
          name: 'Shelf',
          dims: { l: 1, w: 0.75, t: 1 },
          place: {
            kind: 'axes',
            x: { rule: 'span', from: piece, to: top },
            y: { rule: 'at', mine: 'min', to: piece, offset: 10 },
            z: { rule: 'span', from: piece, to: top },
          },
          links: { 'dims.w': 'shelf_t' },
        },
      },
    ])
    const { model, explain, errors } = evaluateRules(box)
    expect(errors).toEqual([])
    expect(readDoor(model)).toBeNull()
    const ds = doorDims(model, null, explain, { part: 'brd_shelf' })
    expect(brief(ds)).toEqual([
      { title: 'Shelf length', kind: 'follows', value: 24, key: undefined },
      { title: 'Shelf width', kind: 'yours', value: 0.75, key: 'shelf_t' },
      { title: 'Shelf thickness', kind: 'follows', value: 12, key: undefined },
    ])
    expect(ds[0].why).toEqual(whyForAxis(model, explain, null, 'brd_shelf', 'x', 'Shelf length'))
    // nothing picked: the piece's own three sizes
    expect(doorDims(model, null, explain, null).map((d) => [d.key, d.value])).toEqual([
      ['size.0', 24],
      ['size.1', 30],
      ['size.2', 12],
    ])
  })
})

// ── The joint close-up ──────────────────────────────────────────────────────

const JOINT_CAM = cam(-32, 22)
const STAGE = { w: 772, h: 756 }

function closeUp(m: Model, which: string, mode: JointMode) {
  const { model, door } = read(m)
  const scene = jointScene(model, door, which, mode, SPECIES, SWING, JOINT_CAM)
  return { model, door, scene, dims: jointDims(model, door, which, mode, scene, SPECIES, SWING) }
}
const steppers = (ds: Dim[]): string[] => ds.filter((d) => d.stepper).map((d) => must(d.key)).sort()

describe('jointDims: the top rail, apart (run.cjs #196–200)', () => {
  const { model, door, dims } = closeUp(three, 'top', 'apart')

  it('the digest order: tenon length, tenon thickness, haunch, groove depth, stile width, groove width, panel thickness, bearing', () => {
    expect(dims.map((d) => d.title)).toEqual([
      'Tenon length',
      'Tenon thickness',
      'Haunch width',
      'Groove depth',
      'Stile width',
      'Groove width',
      'Panel thickness',
      'Panel in the groove at its driest',
    ])
    expect(new Set(dims.map((d) => d.id)).size).toBe(dims.length)
  })

  it('steppers exactly for the joint sizes, each named', () => {
    expect(steppers(dims)).toEqual(['groove_d', 'groove_w', 'haunch:top', 'panel_t', 'tenon_len', 'tenon_t'])
    for (const d of dims.filter((x) => x.stepper)) expect(must(d.stepper).length).toBeGreaterThan(4)
    expect(byKey(dims, 'tenon_len').stepper).toBe('Tenon length, all rails')
    expect(byKey(dims, 'tenon_t').stepper).toBe('Tenon thickness, all rails')
    expect(byKey(dims, 'haunch:top').stepper).toBe('Haunch width')
    expect(byKey(dims, 'groove_d').stepper).toBe('Groove depth')
    expect(byKey(dims, 'groove_w').stepper).toBe('Groove width')
    expect(byKey(dims, 'panel_t').stepper).toBe('Panel thickness')
  })

  it('the values: tenon 3 × 1/2, groove 1/2 × 1/2, stile 5, panel 1/2', () => {
    expect(dims.map((d) => [d.key, d.kind, d.value]).slice(0, 7)).toEqual([
      ['tenon_len', 'yours', 3],
      ['tenon_t', 'yours', 0.5],
      ['haunch:top', 'follows', 1.125],
      ['groove_d', 'yours', 0.5],
      ['stile_w', 'yours', 5],
      ['groove_w', 'yours', 0.5],
      ['panel_t', 'yours', 0.5],
    ])
  })

  it('the haunch follows at 1 1/8, a quarter of the rail', () => {
    const h = byKey(dims, 'haunch:top')
    expect(h.kind).toBe('follows')
    expect(frac(h.value).s).toBe('1 1/8')
    expect(h.why).toEqual(haunchWhy(model, door, 'top'))
  })

  it('the stile width is a plain chip, no stepper', () => {
    const s = byKey(dims, 'stile_w')
    expect(s.kind).toBe('yours')
    expect(s.stepper).toBeUndefined()
    expect(s.level).toBe(1)
  })

  it('the bearing follows at 11/32, with the groove-depth-less-half-the-movement tree', () => {
    const b = byTitle(dims, 'Panel in the groove at its driest')
    expect(b.kind).toBe('follows')
    expect(frac(b.value).s).toBe('11/32')
    expect(b.under).toBe(false)
    expect(b.key).toBeUndefined()
    expect(b.stepper).toBeUndefined()
    const why = whyOf(b)
    expect(why.title).toBe('In the groove at its driest')
    expect(why.result).toBe(11 / 32)
    const groove = why.tokens[0]
    expect(groove.t === 'num' && [groove.kind, groove.key]).toEqual(['yours', 'groove_d'])
  })

  it('cut in half drops the sizes through the thickness; the tenon length stays (run.cjs #217)', () => {
    const cut = closeUp(three, 'top', 'cut').dims
    const keys = cut.map((d) => d.key)
    for (const k of ['groove_w', 'panel_t', 'tenon_t']) expect(keys).not.toContain(k)
    expect(keys).toContain('tenon_len')
    expect(keys).toContain('haunch:top')
    expect(keys).toContain('groove_d')
  })

  it('together shows the same sizes as apart', () => {
    expect(closeUp(three, 'top', 'together').dims.map((d) => d.key)).toEqual(dims.map((d) => d.key))
  })
})

describe('jointDims: other joints', () => {
  it('a 3/8 groove leaves the panel 7/32 at its driest: short, without "under" (run.cjs #210)', () => {
    const { dims } = closeUp(withNumber(three, 'groove_d', 0.375), 'top', 'apart')
    const b = byTitle(dims, 'Panel in the groove at its driest')
    expect(b.kind).toBe('short')
    expect(frac(b.value).s).toBe('7/32')
    expect(b.under).toBe(false)
    expect(byKey(dims, 'groove_d').value).toBe(0.375)
  })

  it('a haunch of your own is yours, still on its stepper', () => {
    const m = change(three, haunchOps(read(three).door, 'top', 1.1875))
    const h = byKey(closeUp(m, 'top', 'apart').dims, 'haunch:top')
    expect([h.kind, h.value, h.stepper]).toEqual(['yours', 1.1875, 'Haunch width'])
  })

  it('through: no tenon length to step; a follows 5 for the stile width (run.cjs #214)', () => {
    const t = change(three, throughOps(three, read(three).door, true))
    const { dims } = closeUp(t, 'top', 'apart')
    expect(dims.map((d) => d.key)).not.toContain('tenon_len')
    const len = byTitle(dims, 'Through tenon length')
    expect([len.kind, len.value, len.stepper]).toEqual(['follows', 5, undefined])
    expect(whyOf(len).title).toBe('Through tenon length')
    expect(steppers(dims)).toEqual(['groove_d', 'groove_w', 'haunch:top', 'panel_t', 'tenon_t'])
  })

  it('the middle rail has no haunch (run.cjs #221)', () => {
    const { dims } = closeUp(three, MID, 'apart')
    expect(dims.some((d) => /haunch/.test(d.key ?? ''))).toBe(false)
    expect(dims.map((d) => d.key)).toContain('tenon_len')
  })

  it('the bottom rail: double tenons, a haunch of 2 3/8', () => {
    const { dims } = closeUp(three, 'bottom', 'apart')
    expect(byKey(dims, 'haunch:bottom').value).toBe(2.375)
    expect(byKey(dims, 'tenon_len').value).toBe(3)
  })

  it('a stub tenon: no tenon sizes and no haunch', () => {
    const { dims } = closeUp(withKind(three, 'top', 'stub'), 'top', 'apart')
    const keys = dims.map((d) => d.key)
    for (const k of ['tenon_len', 'tenon_t', 'haunch:top']) expect(keys).not.toContain(k)
    expect(keys).toContain('groove_d')
  })

  it('a loose tenon: its length and thickness, no haunch', () => {
    const { dims } = closeUp(withKind(three, 'top', 'loose'), 'top', 'apart')
    expect(byKey(dims, 'tenon_len').value).toBe(3)
    expect(byKey(dims, 'tenon_t').kind).toBe('yours')
    expect(dims.some((d) => d.key === 'haunch:top')).toBe(false)
  })

  it('a butt joint: only the groove, the stile, the panel and the bearing', () => {
    const { dims } = closeUp(withKind(three, 'top', 'butt'), 'top', 'apart')
    expect(dims.map((d) => d.title)).toEqual([
      'Groove depth',
      'Stile width',
      'Groove width',
      'Panel thickness',
      'Panel in the groove at its driest',
    ])
  })

  it('the Shaker door: grain up and down, the bearing sits in the stile groove, one level out', () => {
    const { dims } = closeUp(starter('Shaker cabinet door'), 'top', 'apart')
    const b = byTitle(dims, 'Panel in the groove at its driest')
    expect(b.level).toBe(1)
    expect(b.a[1]).toBe(b.b[1]) // across the door, at the panel's end
    expect(['follows', 'short']).toContain(b.kind)
  })
})

// ── Label placement ─────────────────────────────────────────────────────────

const overlap = (a: number[], b: number[]): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const rectOf = (l: { x: number; y: number; w: number; h: number }): number[] => [
  l.x - l.w / 2,
  l.y - l.h / 2,
  l.x + l.w / 2,
  l.y + l.h / 2,
]

describe('labelSize: the digest §3.4 estimates', () => {
  const dim = (value: number, extra: Partial<Dim> = {}): Dim => ({
    id: 'd',
    a: [0, 0, 0],
    b: [1, 0, 0],
    off: [0, 1, 0],
    level: 0,
    kind: 'yours',
    value,
    title: 'Tenon length',
    ...extra,
  })

  it('a chip: 22 + 8.8 per whole digit + 17 for a fraction + 8, 30 high', () => {
    expect(labelSize(dim(42), false)).toEqual({ w: 22 + 8.8 * 2 + 8, h: 30 })
    expect(labelSize(dim(1.75), false)).toEqual({ w: 22 + 8.8 + 17 + 8, h: 30 })
    expect(labelSize(dim(11 / 32), false)).toEqual({ w: 22 + 17 + 8, h: 30 })
    expect(labelSize(dim(0.2, { kind: 'short', under: true }), false)).toEqual({ w: 22 + 17 + 8 + 40, h: 30 })
  })

  it('a stepper: wide enough for the chip and its buttons, or its name; 58 high. Typing: 96 × 36', () => {
    const name = 'Tenon length, all rails'
    expect(labelSize(dim(3, { stepper: name }), false)).toEqual({ w: Math.max(22 + 8.8 + 8 + 70, name.length * 6.3 + 18), h: 58 })
    expect(labelSize(dim(3, { stepper: name }), true)).toEqual({ w: 96, h: 36 })
  })
})

describe('placeLabels', () => {
  it('the close-up at 772 × 756: inside the stage, apart from each other, moved ones led (run.cjs #201–202)', () => {
    const { scene, dims } = closeUp(three, 'top', 'apart')
    const pr = fitView(scene.shapes, JOINT_CAM, STAGE, JOINT_PAD)
    const placed = placeLabels(dims, scene.shapes, JOINT_CAM, pr, STAGE, { joint: true })
    expect(placed.map((p) => p.dim)).toEqual(dims)
    for (const l of placed) {
      expect(l.x - l.w / 2).toBeGreaterThanOrEqual(0)
      expect(l.x + l.w / 2).toBeLessThanOrEqual(STAGE.w)
      expect(l.y - l.h / 2).toBeGreaterThanOrEqual(56)
      expect(l.y + l.h / 2).toBeLessThanOrEqual(STAGE.h)
      expect(l).toMatchObject(labelSize(l.dim, false))
      expect(Number.isInteger(l.x) && Number.isInteger(l.y)).toBe(true)
      expect(l.line).toMatch(/^M[-\d.]+ [-\d.]+L/)
    }
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) expect(overlap(rectOf(placed[i]), rectOf(placed[j]))).toBe(false)
    }
    // where the mockup puts them (its component, same view and stage, run in Node)
    expect(placed.map((l) => [l.x, l.y, l.h])).toEqual([
      [466, 560, 58],
      [264, 451, 58],
      [368, 194, 58],
      [227, 200, 58],
      [140, 209, 30],
      [414, 115, 58],
      [682, 549, 58],
      [663, 375, 30],
    ])
    // all but the tenon thickness (no room within reach) keep off the joint's own boxes
    const boxes = scene.shapes.map((sh) => {
      const { min, max } = boundsOf(sh)
      const pts = corners(min, max).map((p) => project(p, JOINT_CAM, pr))
      const xs = pts.map((p) => p[0])
      const ys = pts.map((p) => p[1])
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    })
    const onJoint = placed.filter((l) => boxes.some((b) => overlap(rectOf(l), b))).map((l) => l.dim.key)
    expect(onJoint).toEqual(['tenon_t'])
    // a label moved more than 10px from where its dimension put it gets a leader to it
    const led = placed.filter((l) => l.leader)
    expect(led.length).toBeGreaterThan(0)
    for (const l of led) {
      const [x0, y0, x1, y1] = must(l.leader)
      expect([x1, y1]).toEqual([l.x, l.y])
      expect(Math.hypot(x1 - x0, y1 - y0)).toBeGreaterThan(10)
    }
  })

  it('the bottom and middle rails and cut in half fit too', () => {
    for (const [which, mode] of [['bottom', 'apart'], [MID, 'together'], ['top', 'cut']] as const) {
      const { scene, dims } = closeUp(three, which, mode)
      const pr = fitView(scene.shapes, JOINT_CAM, STAGE, JOINT_PAD)
      const placed = placeLabels(dims, scene.shapes, JOINT_CAM, pr, STAGE, { joint: true })
      for (const l of placed) {
        expect(l.y - l.h / 2).toBeGreaterThanOrEqual(64)
        expect(l.y + l.h / 2).toBeLessThanOrEqual(STAGE.h - 40)
      }
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) expect(overlap(rectOf(placed[i]), rectOf(placed[j]))).toBe(false)
      }
    }
  })

  it('the label being typed in is 96 × 36', () => {
    const { scene, dims } = closeUp(three, 'top', 'apart')
    const pr = fitView(scene.shapes, JOINT_CAM, STAGE, JOINT_PAD)
    const placed = placeLabels(dims, scene.shapes, JOINT_CAM, pr, STAGE, { joint: true, editing: dims[0].id })
    expect([placed[0].w, placed[0].h]).toEqual([96, 36])
    expect([placed[1].w, placed[1].h]).toEqual([labelSize(dims[1], false).w, 58])
  })

  // The whole door in the corner view, placed as the mockup's component places them.
  const CORNER = cam(30, 14)
  const doorPlaced = (m: Model, pick: { part?: string; hw?: string } | null, apart = false) => {
    const { model, explain, door } = read(m)
    const shapes = shapesOf(model, door, { apart, pick, cam: CORNER })
    const pr = fitView(shapes, CORNER, STAGE, DOOR_PAD)
    const dims = doorDims(model, door, explain, pick, apart)
    return { dims, pr, placed: placeLabels(dims, shapes, CORNER, pr, STAGE) }
  }
  const spots = (placed: { x: number; y: number }[]) => placed.map((l) => [l.x, l.y])

  it('the whole door: the three sizes just off the door, where the mockup puts them, no leaders', () => {
    const { dims, pr, placed } = doorPlaced(three, null)
    expect(spots(placed)).toEqual([
      [383, 674],
      [235, 363],
      [571, 677],
    ])
    for (const l of placed) {
      expect(l.leader).toBeNull()
      expect(l.y - l.h / 2).toBeGreaterThanOrEqual(56)
    }
    // the width label 22px below the bottom front edge's middle
    const [A, B] = [project(dims[0].a, CORNER, pr), project(dims[0].b, CORNER, pr)]
    const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
    expect(Math.hypot(placed[0].x - mid[0], placed[0].y - mid[1])).toBeCloseTo(22, 0)
  })

  it('picked parts and hardware, together and apart, where the mockup puts them', () => {
    expect(spots(doorPlaced(three, { part: 'brd_three_panel_3' }).placed)).toEqual([
      [247, 73],
      [519, 111],
      [383, 92],
      [383, 71],
      [560, 156],
    ])
    expect(spots(doorPlaced(three, { part: 'brd_three_panel_2' }).placed)).toEqual([
      [531, 404],
      [494, 85],
      [512, 701],
    ])
    expect(spots(doorPlaced(three, { part: 'brd_three_panel_8' }).placed)).toEqual([
      [385, 439],
      [503, 539],
      [235, 563],
    ])
    // the mockup's cup at (2.2, 36.9) on the left stile snaps to 2 1/2 across, 36 up
    const flush = must(STARTER_HARDWARE.find((t) => t.kind === 'flush_pull'))
    const cup = { id: 'hwp_cup', type: flush, on: 'brd_three_panel_1', face: 'front', u: { from: 'min', dist: 2.5 }, v: { from: 'min', dist: 36 } }
    const withCup = change(three, [{ op: 'add_hardware', placement: cup }])
    expect(spots(doorPlaced(withCup, { hw: 'hwp_cup' }).placed)).toEqual([
      [264, 439],
      [294, 519],
    ])
    expect(spots(doorPlaced(withCup, { hw: 'hwp_cup' }, true).placed)).toEqual([
      [234, 434],
      [263, 512],
    ])
  })

  it('the top rail: its short tenon labels go outside the ends, with a stub of line', () => {
    const { model, explain, door } = read(three)
    const c = cam(0, 0)
    const shapes = shapesOf(model, door, { pick: { part: 'brd_three_panel_3' }, cam: c })
    const pr = fitView(shapes, c, STAGE, DOOR_PAD)
    const dims = doorDims(model, door, explain, { part: 'brd_three_panel_3' })
    const placed = placeLabels(dims, shapes, c, pr, STAGE)
    const [a, b, between] = placed
    const ax = project(dims[0].a, c, pr)[0]
    const bx = project(dims[1].b, c, pr)[0]
    expect(a.x).toBeLessThan(ax) // left of the left end
    expect(b.x).toBeGreaterThan(bx) // right of the right end
    expect(between.x).toBeCloseTo((project(dims[2].a, c, pr)[0] + project(dims[2].b, c, pr)[0]) / 2, 0)
    // the outside labels carry one more segment
    expect((a.line.match(/M/g) ?? []).length).toBe((between.line.match(/M/g) ?? []).length + 1)
  })

  it('a dimension too short to see is left out', () => {
    const { model, explain, door } = read(three)
    const c = cam(0, 0) // the thickness runs straight at the viewer
    const shapes = shapesOf(model, door, { cam: c })
    const pr = fitView(shapes, c, STAGE, DOOR_PAD)
    const placed = placeLabels(doorDims(model, door, explain, null), shapes, c, pr, STAGE)
    expect(placed.map((p) => p.dim.key)).toEqual(['size.0', 'size.1'])
  })
})

describe('doorDims: a cabinet (final review M3)', () => {
  it("nothing picked: a cabinet's third size reads Depth, as the numbers column says it; a door's still reads Thickness", () => {
    const r = evaluateRules(cabinet('base_drawer_door'))
    expect(brief(doorDims(r.model, null, r.explain, null))).toEqual([
      { title: 'Width', kind: 'yours', value: 18, key: 'size.0' },
      { title: 'Height', kind: 'yours', value: 34.5, key: 'size.1' },
      { title: 'Depth', kind: 'yours', value: 24, key: 'size.2' },
    ])
    const { model, explain, door } = read(three)
    expect(doorDims(model, door, explain, null).map((d) => d.title)).toEqual(['Width', 'Height', 'Thickness'])
  })
})
