import { describe, it, expect } from 'vitest'
import { evaluateRules, frameBlock, makeEmptyModel, removeSplit, setSplitCount, seqIds, splitSection, SHOP_DEFAULTS, worldAABB } from '@tenon/core'
import type { Model } from '@tenon/core'
import { groupOf, railOf, readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { cutView } from '../model/cutView.js'
import { change, converted, cutOf, SPECIES, starter, storedByBuild1, SWING } from './fixtures.js'
import type { StarterName } from './fixtures.js'

// readDoor: the door a model's block record describes (a frame of stiles, rails and sections, or a
// slab), what each part plays in it, and its joint groups.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

const NINE: StarterName[] = [
  'Three-panel door',
  'Shaker cabinet door',
  'Two panels side by side',
  'Four-panel door',
  'Five-panel door',
  'Six-panel door',
  'Two over one',
  'Glass over panel',
  'Slab door',
]

const T = (n: number) => `brd_three_panel_${n}`
const J = (n: number) => `jnt_three_panel_${n}`
const ROOT = 'sec_three_panel_1'

// What a group is, without its ids: which, dir, how many boards, its joint.
const shapeOf = (door: Door) => door.groups.map((g) => [g.which, g.dir, g.ids.length, g.kind, g.through, g.haunchLen])
const namesOf = (door: Door, ids: string[]) => ids.map((id) => door.partById[id].name)

describe('readDoor: every starter', () => {
  it('every starter reads: groups, parts, roles', () => {
    for (const name of NINE) {
      const model = starter(name)
      const door = must(readDoor(model))
      expect(door.parts.map((p) => p.id)).toEqual(model.boards.map((b) => b.id))
      expect(door.block).toEqual(model.blocks![0])
      // Every board the starter has plays a part in the door.
      expect(door.parts.filter((p) => p.role === 'other')).toEqual([])
      if (name === 'Slab door') continue
      expect(door.groups.slice(0, 2).map((g) => g.key)).toEqual(['top', 'bottom'])
      // Every divider is in exactly one group, with a joint at each end.
      const dividers = door.parts.filter((p) => p.which === 'divider').map((p) => p.id)
      expect(door.groups.slice(2).flatMap((g) => g.ids).sort()).toEqual(dividers.sort())
      for (const g of door.groups) expect(g.joints).toHaveLength(g.ids.length)
    }

    // The pocket door: the top and bottom rails, and the root's split of two rails, low to high.
    const pocket = must(readDoor(starter('Three-panel door')))
    expect(pocket.groups.map((g) => [g.key, g.which, g.dir, g.ids])).toEqual([
      ['top', 'top', 'rails', [T(3)]],
      ['bottom', 'bottom', 'rails', [T(4)]],
      [ROOT, 'divider', 'rails', [T(6), T(7)]],
    ])
    expect(namesOf(pocket, [T(6), T(7)])).toEqual(['Lock rail', 'Intermediate rail'])
    expect(pocket.parts.map((p) => [p.id, p.role, p.which])).toEqual([
      [T(1), 'stile', 'left'],
      [T(2), 'stile', 'right'],
      [T(3), 'rail', 'top'],
      [T(4), 'rail', 'bottom'],
      [T(6), 'rail', 'divider'],
      [T(7), 'rail', 'divider'],
      [T(8), 'panel', null],
      [T(9), 'panel', null],
      [T(10), 'panel', null],
    ])
    expect(pocket.panels).toEqual([T(8), T(9), T(10)])

    // The six-panel door: a lock rail, a frieze rail above it, and three mullion groups.
    const six = must(readDoor(starter('Six-panel door')))
    expect(six.groups.map((g) => [g.which, g.dir, namesOf(six, g.ids)])).toEqual([
      ['top', 'rails', ['Top rail']],
      ['bottom', 'rails', ['Bottom rail']],
      ['divider', 'rails', ['Lock rail']],
      ['divider', 'mullions', ['Mullion, lower section']],
      ['divider', 'rails', ['Intermediate rail']],
      ['divider', 'mullions', ['Mullion, upper section, lower section']],
      ['divider', 'mullions', ['Mullion, upper section, upper section']],
    ])
    expect(six.groups.slice(2).map((g) => g.key)).toEqual([
      'sec_six_panel_1',
      'sec_six_panel_2',
      'sec_six_panel_3',
      'sec_six_panel_4',
      'sec_six_panel_5',
    ])
    expect(six.panels).toHaveLength(6)
  })

  it('the five-panel door lists its middle rails from the bottom', () => {
    const door = must(readDoor(starter('Five-panel door')))
    const mids = must(railOf(door, 'sec_five_panel_1'))
    expect(mids.ids).toEqual(['brd_five_panel_6', 'brd_five_panel_7', 'brd_five_panel_8', 'brd_five_panel_9'])
    const ys = mids.ids.map((id) => door.partById[id].box.min[1])
    expect([...ys].sort((a, b) => a - b)).toEqual(ys)
  })

  it('a converted door reads as the starter does, apart from ids', () => {
    for (const name of ['Three-panel door', 'Shaker cabinet door', 'Slab door'] as const) {
      const fresh = must(readDoor(starter(name)))
      const old = must(readDoor(converted(name)))
      expect(old.kind).toBe(fresh.kind)
      expect(shapeOf(old)).toEqual(shapeOf(fresh))
      const parts = (d: Door) => d.parts.map((p) => [p.name, p.role, p.which, p.box]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      expect(parts(old)).toEqual(parts(fresh))
      expect(old.panels.map((id) => old.partById[id].name)).toEqual(fresh.panels.map((id) => fresh.partById[id].name))
    }
    // Its old ids stay: the former copy of the middle rail is the split's second rail.
    const old = must(readDoor(converted('Three-panel door')))
    expect(old.groups.map((g) => [g.key, g.ids])).toEqual([
      ['top', ['brd_rail_top']],
      ['bottom', ['brd_rail_bottom']],
      ['sec_root', ['brd_rail_mid', 'brd_rail_mid__1']],
    ])
    expect(old.partById['brd_rail_mid__1'].copyOf).toBeNull()
  })

  it('a door as build 1 stored it reads as the starter does: the screen reads the stored JSON unparsed', () => {
    for (const name of NINE) {
      // As designerData reads it: the stored model, evaluated, then read.
      const [fresh, raw] = [starter(name), storedByBuild1(starter(name))].map((m) => evaluateRules(m).model)
      const parsed = must(readDoor(fresh))
      const door = readDoor(raw)
      expect(door, name).not.toBeNull()
      expect(door!.kind).toBe(parsed.kind)
      expect(shapeOf(door!)).toEqual(shapeOf(parsed))
      const parts = (d: Door) => d.parts.map((p) => [p.id, p.name, p.role, p.which, p.section, p.box])
      expect(parts(door!)).toEqual(parts(parsed))
      expect(door!.panels).toEqual(parsed.panels)
      expect(cutView(raw, door, cutOf(raw), SPECIES, SWING)).toEqual(cutView(fresh, parsed, cutOf(fresh), SPECIES, SWING))
    }
  })
})

describe('readDoor: the three-panel door', () => {
  const door = must(readDoor(starter('Three-panel door')))

  it('is a frame door with its stiles and block', () => {
    expect(door.kind).toBe('frame')
    expect(door.block.id).toBe('blk_three_panel_1')
    expect(door.stileL).toBe(T(1))
    expect(door.stileR).toBe(T(2))
    expect(door.slab).toBeNull()
  })

  it('reads the piece: name, size, numbers and species', () => {
    expect(door.name).toBe('Three-panel door')
    expect(door.size).toEqual([42, 80, 1.75])
    expect(door.nums).toEqual({
      stile_w: 5,
      top_rail_w: 5,
      bottom_rail_w: 10,
      mid_rail_w: 5,
      panel_t: 0.5,
      groove_d: 0.5,
      groove_w: 0.5,
      tenon_len: 3,
      tenon_t: 0.5,
    })
    expect(door.species).toBe('spc_white_oak')
  })

  it('reads each group with each board’s two joints and the first joint’s kind', () => {
    expect(door.groups.map((g) => [g.key, g.kind, g.joints])).toEqual([
      ['top', 'mt', [{ left: J(1), right: J(2) }]],
      ['bottom', 'twin', [{ left: J(3), right: J(4) }]],
      [
        ROOT,
        'mt',
        [
          { left: J(5), right: J(6) },
          { left: J(7), right: J(8) },
        ],
      ],
    ])
    expect(door.groups.map((g) => [g.through, g.haunchLen])).toEqual([
      [false, null],
      [false, null],
      [false, null],
    ])
  })

  it('finds a group by key, and the group a board is in', () => {
    expect(railOf(door, 'top')?.which).toBe('top')
    expect(railOf(door, ROOT)?.ids).toEqual([T(6), T(7)])
    expect(railOf(door, 'mid')).toBeNull()
    expect(groupOf(door, T(7))?.key).toBe(ROOT)
    expect(groupOf(door, T(1))).toBeNull()
  })

  it('gives a divider and a fill the section they belong to', () => {
    expect(door.partById[T(6)].section).toBe(ROOT)
    expect(door.panels.map((id) => door.partById[id].section)).toEqual(['sec_three_panel_2', 'sec_three_panel_3', 'sec_three_panel_4'])
    expect(door.partById[T(1)].section).toBeNull()
    expect(door.partById[T(3)].section).toBeNull()
  })

  it('describes the right stile as the left one mirrored', () => {
    const right = door.partById[T(2)]
    expect(right.mirrorOf).toBe(T(1))
    expect(right.source).toBe(T(1))
    expect(right.copyOf).toBeNull()
    const left = door.partById[T(1)]
    expect(left.source).toBe(T(1))
    expect(left.mirrorOf).toBeNull()
  })

  it('gives every board one part, with its box in the world and its board', () => {
    const model = starter('Three-panel door')
    expect(Object.keys(door.partById).sort()).toEqual(model.boards.map((b) => b.id).sort())
    for (const b of model.boards) {
      expect(door.partById[b.id].board).toEqual(b)
      expect(door.partById[b.id].box).toEqual(worldAABB(b))
    }
  })
})

describe('readDoor: the other starters', () => {
  it('Shaker cabinet door: stub tenons at the top and bottom rails, no split', () => {
    const door = must(readDoor(starter('Shaker cabinet door')))
    expect(door.kind).toBe('frame')
    expect(door.size).toEqual([15, 30, 0.75])
    expect(door.species).toBe('spc_black_cherry')
    expect(door.groups.map((g) => [g.key, g.kind])).toEqual([
      ['top', 'stub'],
      ['bottom', 'stub'],
    ])
    expect(door.panels).toEqual(['brd_shaker_5'])
  })

  it('Slab door: one slab board, no groups or stiles', () => {
    const door = must(readDoor(starter('Slab door')))
    expect(door.kind).toBe('slab')
    expect(door.slab).toBe('brd_slab_1')
    expect(door.groups).toEqual([])
    expect(door.stileL).toBeNull()
    expect(door.stileR).toBeNull()
    expect(door.panels).toEqual([])
    expect(door.size).toEqual([15, 30, 0.75])
    expect(door.species).toBe('spc_black_cherry')
    expect(door.parts.map((p) => [p.id, p.role, p.which, p.source])).toEqual([['brd_slab_1', 'slab', null, 'brd_slab_1']])
  })
})

describe('readDoor: part roles', () => {
  it('part roles: mullion, glass, stop', () => {
    const glass = must(readDoor(starter('Glass over panel')))
    const roles = (d: Door) => Object.fromEntries(d.parts.map((p) => [p.id, [p.role, p.which]]))
    const g = (n: number) => `brd_glass_over_panel_${n}`
    expect(roles(glass)).toMatchObject({
      [g(6)]: ['rail', 'divider'],
      [g(7)]: ['panel', null],
      [g(9)]: ['glass', null],
      [g(10)]: ['stop', null],
      [g(11)]: ['stop', null],
      [g(12)]: ['stop', null],
      [g(13)]: ['stop', null],
    })
    expect(glass.partById[g(10)].section).toBe('sec_glass_over_panel_3')
    expect(glass.panels).toEqual([g(7)]) // the glass is no panel

    const two = must(readDoor(starter('Two over one')))
    expect(two.partById['brd_two_over_one_9'].role).toBe('mullion')
    expect(two.partById['brd_two_over_one_9'].which).toBe('divider')
    expect(two.partById['brd_two_over_one_6'].role).toBe('rail')
    const mullions = must(railOf(two, 'sec_two_over_one_3'))
    expect(mullions.dir).toBe('mullions')
    // A mullion's joints: its bottom end into the middle rail, its top end into the top rail.
    const [joints] = mullions.joints
    const model = starter('Two over one')
    const ends = [joints.left, joints.right].map((id) => model.joints.find((j) => j.id === id)?.a)
    expect(ends).toEqual(['brd_two_over_one_6', 'brd_two_over_one_3'])
  })

  it('cut row names: "Mullion" for three identical mullions', () => {
    const shaker = starter('Shaker cabinet door')
    const block = must(frameBlock(shaker))
    const model = change(shaker, splitSection(shaker, block.id, block.root.id, 'mullions', 3, SHOP_DEFAULTS, seqIds('t')))
    const door = must(readDoor(model))
    const view = cutView(model, door, cutOf(model), SPECIES, SWING)
    const row = must(view.rows.find((r) => r.boardIds.includes('brd_t_1')))
    expect(row.name).toBe('Mullion')
    expect(row.qty).toBe(3)
    expect(row.boardIds).toEqual(['brd_t_1', 'brd_t_2', 'brd_t_3'])
  })
})

describe('readDoor: through, kinds and settings', () => {
  const ends = (left: string, right: string, params: Record<string, unknown>): unknown[] =>
    [left, right].map((id) => ({ op: 'update_joint', id, patch: { params } }))

  it('only a tenon or double-tenon rail reads as through; a stub ignores a leftover flag', () => {
    const m = change(starter('Three-panel door'), [
      ...ends(J(1), J(2), { through: true, stub: true }),
      ...ends(J(3), J(4), { through: true }),
    ])
    expect(must(readDoor(m)).groups.map((r) => [r.key, r.kind, r.through])).toEqual([
      ['top', 'stub', false],
      ['bottom', 'twin', true],
      [ROOT, 'mt', false],
    ])
  })

  it('{loose: true} on both top joints makes the top rail loose', () => {
    const door = must(readDoor(change(starter('Three-panel door'), ends(J(1), J(2), { loose: true, haunch: 'none' }))))
    expect(railOf(door, 'top')?.kind).toBe('loose')
    expect(railOf(door, 'bottom')?.kind).toBe('twin')
  })

  it('haunch_len is read in inches', () => {
    const door = must(readDoor(change(starter('Three-panel door'), ends(J(1), J(2), { haunch_len: 1.25 }))))
    expect(railOf(door, 'top')?.haunchLen).toBe(1.25)
    expect(railOf(door, 'bottom')?.haunchLen).toBeNull()
  })

  it('a butt joint is butt, with no tenon settings', () => {
    const base = starter('Three-panel door')
    const butted: Model = {
      ...base,
      joints: base.joints.map((j) => (j.id === J(1) || j.id === J(2) ? { ...j, type: 'butt' as const, params: { fastener: 'none' as const, dia: 0.375 } } : j)),
    }
    const rail = railOf(must(readDoor(butted)), 'top')
    expect(rail?.kind).toBe('butt')
    expect(rail?.through).toBe(false)
    expect(rail?.haunchLen).toBeNull()
  })

  it('a stub joint is stub, even with other settings on it', () => {
    const base = starter('Three-panel door')
    const stubbed: Model = {
      ...base,
      joints: base.joints.map((j) =>
        j.type === 'mortise_tenon' && (j.id === J(1) || j.id === J(2)) ? { ...j, params: { ...j.params, stub: true, twin: true } } : j,
      ),
    }
    expect(railOf(must(readDoor(stubbed)), 'top')?.kind).toBe('stub')
  })
})

describe('readDoor: after a change', () => {
  const pocket = () => starter('Three-panel door')
  const blk = 'blk_three_panel_1'

  it('removing the split leaves the top and bottom rails and one panel', () => {
    const m = pocket()
    const door = must(readDoor(change(m, removeSplit(m, blk, ROOT, SHOP_DEFAULTS, seqIds('t')))))
    expect(door.groups.map((g) => g.key)).toEqual(['top', 'bottom'])
    expect(door.panels).toHaveLength(1)
    expect(door.partById[T(6)]).toBeUndefined()
  })

  it('three middle rails read as one group with three ids', () => {
    const m = pocket()
    const door = must(readDoor(change(m, setSplitCount(m, blk, ROOT, 3, SHOP_DEFAULTS, seqIds('t')))))
    expect(railOf(door, ROOT)?.ids).toHaveLength(3)
    expect(door.panels).toHaveLength(4)
  })

  it('still reads after a resize', () => {
    const door = must(readDoor(change(pocket(), [{ op: 'set_piece_size', size: [36, 80, 1.75] }])))
    expect(door.size).toEqual([36, 80, 1.75])
    expect(door.panels).toHaveLength(3)
  })

  it('a group a joint is missing from is left out; the door still reads', () => {
    const base = pocket()
    const door = must(readDoor({ ...base, joints: base.joints.filter((j) => j.id !== J(2)) }))
    expect(door.groups.map((g) => g.key)).toEqual(['bottom', ROOT])
    expect(door.partById[T(3)].role).toBe('rail')
  })
})

describe('readDoor: not a door', () => {
  it('a model without a block is null', () => {
    const pocket = starter('Three-panel door')
    expect(readDoor({ ...pocket, blocks: [] })).toBeNull()
    expect(readDoor(makeEmptyModel('mdl_empty', 'Nothing yet'))).toBeNull()
    const free = change(makeEmptyModel('mdl_free', 'A piece'), [
      { op: 'set_piece_size', size: [24, 30, 1] },
      {
        op: 'add_board',
        board: { name: 'Plank', dims: { l: 24, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } },
      },
    ])
    expect(free.piece).not.toBeNull()
    expect(readDoor(free)).toBeNull()
  })

  it('a block naming a board the model no longer has', () => {
    const base = starter('Three-panel door')
    const without = (id: string): Model => ({ ...base, boards: base.boards.filter((b) => b.id !== id), joints: base.joints.filter((j) => j.b !== id) })
    expect(readDoor(without(T(3)))).toBeNull()
    expect(readDoor(without(T(7)))).toBeNull()
    expect(readDoor(without(T(9)))).toBeNull()
  })

  it('does not throw on a model without a piece', () => {
    const noPiece: Model = { ...starter('Three-panel door'), piece: null }
    expect(() => readDoor(noPiece)).not.toThrow()
    expect(readDoor(noPiece)).toBeNull()
  })
})
