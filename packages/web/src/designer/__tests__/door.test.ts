import { describe, it, expect } from 'vitest'
import { makeEmptyModel, worldAABB } from '@tenon/core'
import type { Model } from '@tenon/core'
import { railOf, readDoor } from '../model/door.js'
import { change, starter } from './fixtures.js'

// readDoor: whether a model is a frame-and-panel door or a slab door, and what its parts are.

// The batch the screen sends for "Remove the middle rail" (core's door.golden.test.ts): one
// rect opening between the bottom and top rails, the panel moved to it, the gaps opening
// and then the rail removed.
const REMOVE_MIDDLE_RAIL: unknown[] = [
  {
    op: 'add_opening',
    opening: {
      id: 'opn_panel',
      name: 'Panel',
      kind: 'rect',
      plane: 'xy',
      lo: [{ of: 'brd_stile_l', at: 'max' }, { of: 'brd_rail_bottom', at: 'max' }],
      hi: [{ of: 'brd_stile_r', at: 'min' }, { of: 'brd_rail_top', at: 'min' }],
    },
  },
  { op: 'set_placement', id: 'brd_panel', place: { kind: 'fills', opening: 'opn_panel', fit: 'groove' } },
  { op: 'remove_opening', id: 'opn_gaps' },
  { op: 'remove_board', id: 'brd_rail_mid' },
]

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

describe('readDoor: the three-panel door', () => {
  const door = must(readDoor(starter('Three-panel door')))

  it('is a frame door with its stiles', () => {
    expect(door.kind).toBe('frame')
    expect(door.stileL).toBe('brd_stile_l')
    expect(door.stileR).toBe('brd_stile_r')
    expect(door.slab).toBeNull()
  })

  it('reads the piece: name, size, numbers and species', () => {
    expect(door.name).toBe('Three-panel door')
    expect(door.size).toEqual([42, 80, 1.75])
    expect(door.nums.stile_w).toBe(5)
    expect(door.nums).toEqual({
      stile_w: 5,
      top_rail_w: 5,
      bottom_rail_w: 10,
      mid_rails: 2,
      mid_rail_w: 5,
      panel_t: 0.5,
      groove_d: 0.5,
      groove_w: 0.5,
      tenon_len: 3,
      tenon_t: 0.5,
    })
    expect(door.species).toBe('spc_white_oak')
  })

  it('reads the rails in top, bottom, mid order with their joints', () => {
    expect(door.rails.map((r) => [r.which, r.kind])).toEqual([
      ['top', 'mt'],
      ['bottom', 'twin'],
      ['mid', 'mt'],
    ])
    expect(door.rails.map((r) => r.joints)).toEqual([
      { left: 'jnt_top_l', right: 'jnt_top_r' },
      { left: 'jnt_bottom_l', right: 'jnt_bottom_r' },
      { left: 'jnt_mid_l', right: 'jnt_mid_r' },
    ])
    expect(door.rails.map((r) => [r.through, r.haunchLen])).toEqual([
      [false, null],
      [false, null],
      [false, null],
    ])
  })

  it('lists a rail source first, then its copies', () => {
    expect(door.rails.map((r) => r.ids)).toEqual([
      ['brd_rail_top'],
      ['brd_rail_bottom'],
      ['brd_rail_mid', 'brd_rail_mid__1'],
    ])
    expect(railOf(door, 'mid')?.ids).toEqual(['brd_rail_mid', 'brd_rail_mid__1'])
    expect(railOf(door, 'top')?.which).toBe('top')
  })

  it('reads the three panels, the source first', () => {
    expect(door.panels).toEqual(['brd_panel', 'brd_panel__1', 'brd_panel__2'])
    expect(door.panelSource).toBe('brd_panel')
  })

  it('describes a copy by where it came from', () => {
    const copy = door.partById['brd_rail_mid__1']
    expect(copy.copyOf).toBe('brd_rail_mid')
    expect(copy.source).toBe('brd_rail_mid')
    expect(copy.mirrorOf).toBeNull()
    expect(copy.name).toBe('Middle rail 2')
    expect(copy.role).toBe('rail')
    expect(copy.which).toBe('mid')
    const panelCopy = door.partById['brd_panel__2']
    expect(panelCopy.role).toBe('panel')
    expect(panelCopy.source).toBe('brd_panel')
  })

  it('describes the right stile as the left one mirrored', () => {
    const right = door.partById['brd_stile_r']
    expect(right.mirrorOf).toBe('brd_stile_l')
    expect(right.source).toBe('brd_stile_l')
    expect(right.copyOf).toBeNull()
    expect(right.which).toBe('right')
    expect(right.role).toBe('stile')
    const left = door.partById['brd_stile_l']
    expect(left.which).toBe('left')
    expect(left.source).toBe('brd_stile_l')
    expect(left.mirrorOf).toBeNull()
  })

  it('gives every board one part, with its box in the world and its board', () => {
    const model = starter('Three-panel door')
    expect(door.parts.map((p) => p.id)).toEqual(model.boards.map((b) => b.id))
    expect(Object.keys(door.partById).sort()).toEqual(model.boards.map((b) => b.id).sort())
    for (const b of model.boards) {
      expect(door.partById[b.id].board).toEqual(b)
      expect(door.partById[b.id].box).toEqual(worldAABB(b))
    }
    expect(door.partById['brd_rail_top'].role).toBe('rail')
    expect(door.partById['brd_rail_top'].which).toBe('top')
    expect(door.partById['brd_panel'].which).toBeNull()
  })
})

describe('readDoor: the other starters', () => {
  it('Shaker cabinet door: stub tenons at every rail, no middle rail', () => {
    const door = must(readDoor(starter('Shaker cabinet door')))
    expect(door.kind).toBe('frame')
    expect(door.size).toEqual([15, 30, 0.75])
    expect(door.species).toBe('spc_black_cherry')
    expect(door.rails.map((r) => r.which)).toEqual(['top', 'bottom'])
    expect(door.rails.map((r) => r.kind)).toEqual(['stub', 'stub'])
    expect(door.rails.every((r) => r.which !== 'mid')).toBe(true)
    expect(railOf(door, 'mid')).toBeNull()
    expect(door.panels).toEqual(['brd_panel'])
  })

  it('Slab door: one slab board, no rails or stiles', () => {
    const door = must(readDoor(starter('Slab door')))
    expect(door.kind).toBe('slab')
    expect(door.slab).toBe('brd_slab')
    expect(door.rails).toEqual([])
    expect(door.stileL).toBeNull()
    expect(door.stileR).toBeNull()
    expect(door.panels).toEqual([])
    expect(door.panelSource).toBeNull()
    expect(door.size).toEqual([15, 30, 0.75])
    expect(door.species).toBe('spc_black_cherry')
    expect(door.parts.map((p) => [p.id, p.role, p.which, p.source])).toEqual([['brd_slab', 'slab', null, 'brd_slab']])
  })
})

describe('readDoor: through', () => {
  it('only a tenon or double-tenon rail reads as through; a stub ignores a leftover flag', () => {
    const ends = (rail: string, params: Record<string, unknown>) =>
      ['l', 'r'].map((side) => ({ op: 'update_joint', id: `jnt_${rail}_${side}`, patch: { params } }))
    const m = change(starter('Three-panel door'), [
      ...ends('top', { through: true, stub: true }),
      ...ends('bottom', { through: true }),
    ])
    const door = must(readDoor(m))
    expect(door.rails.map((r) => [r.which, r.kind, r.through])).toEqual([
      ['top', 'stub', false],
      ['bottom', 'twin', true],
      ['mid', 'mt', false],
    ])
  })
})

describe('readDoor: after a change', () => {
  it('removing the middle rail leaves no mid rail and one panel', () => {
    const door = must(readDoor(change(starter('Three-panel door'), REMOVE_MIDDLE_RAIL)))
    expect(door.rails.map((r) => r.which)).toEqual(['top', 'bottom'])
    expect(railOf(door, 'mid')).toBeNull()
    expect(door.panels).toEqual(['brd_panel'])
    expect(door.partById['brd_rail_mid']).toBeUndefined()
    expect(door.partById['brd_rail_mid__1']).toBeUndefined()
  })

  it('still reads after a resize', () => {
    const door = must(readDoor(change(starter('Three-panel door'), [{ op: 'set_piece_size', size: [36, 80, 1.75] }])))
    expect(door.size).toEqual([36, 80, 1.75])
    expect(door.panels).toHaveLength(3)
  })

  it('reads three middle rails as one rail with three ids', () => {
    const door = must(readDoor(change(starter('Three-panel door'), [{ op: 'set_number', name: 'mid_rails', value: 3 }])))
    expect(railOf(door, 'mid')?.ids).toEqual(['brd_rail_mid', 'brd_rail_mid__1', 'brd_rail_mid__2'])
    expect(door.panels).toHaveLength(4)
  })
})

describe('readDoor: the joint kinds and their settings', () => {
  const top = (params: Record<string, unknown>): unknown[] =>
    ['jnt_top_l', 'jnt_top_r'].map((id) => ({ op: 'update_joint', id, patch: { params } }))

  it('{loose: true} on both top joints makes the top rail loose', () => {
    const door = must(readDoor(change(starter('Three-panel door'), top({ loose: true, haunch: 'none' }))))
    expect(door.rails.map((r) => [r.which, r.kind])).toEqual([
      ['top', 'loose'],
      ['bottom', 'twin'],
      ['mid', 'mt'],
    ])
  })

  it('through: true shows as a through tenon', () => {
    const door = must(readDoor(change(starter('Three-panel door'), top({ through: true }))))
    expect(railOf(door, 'top')?.through).toBe(true)
    expect(railOf(door, 'bottom')?.through).toBe(false)
    expect(railOf(door, 'top')?.kind).toBe('mt')
  })

  it('haunch_len is read in inches', () => {
    const door = must(readDoor(change(starter('Three-panel door'), top({ haunch_len: 1.25 }))))
    expect(railOf(door, 'top')?.haunchLen).toBe(1.25)
    expect(railOf(door, 'bottom')?.haunchLen).toBeNull()
  })

  it('a butt joint is butt, with no tenon settings', () => {
    const base = starter('Three-panel door')
    const butted: Model = {
      ...base,
      joints: base.joints.map((j) =>
        j.id === 'jnt_top_l' || j.id === 'jnt_top_r' ? { ...j, type: 'butt' as const, params: { fastener: 'none' as const, dia: 0.375 } } : j,
      ),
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
        j.type === 'mortise_tenon' && j.id.startsWith('jnt_top_') ? { ...j, params: { ...j.params, stub: true, twin: true } } : j,
      ),
    }
    expect(railOf(must(readDoor(stubbed)), 'top')?.kind).toBe('stub')
  })
})

describe('readDoor: not a door', () => {
  it('an empty model', () => {
    expect(readDoor(makeEmptyModel('mdl_empty', 'Nothing yet'))).toBeNull()
  })

  it('a v1 model of one free board', () => {
    const model = change(makeEmptyModel('mdl_v1', 'A plank'), [
      {
        op: 'add_board',
        board: { name: 'Plank', dims: { l: 24, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } },
      },
    ])
    expect(model.piece).toBeNull()
    expect(model.boards).toHaveLength(1)
    expect(readDoor({ ...model, doc_version: 1 })).toBeNull()
  })

  it('a piece with only free boards', () => {
    const model = change(makeEmptyModel('mdl_free', 'A piece'), [
      { op: 'set_piece_size', size: [24, 30, 1] },
      {
        op: 'add_board',
        board: { name: 'Plank', dims: { l: 24, w: 5.5, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } },
      },
    ])
    expect(model.piece).not.toBeNull()
    expect(readDoor(model)).toBeNull()
  })

  it('the three-panel door with every board turned on its side by hand', () => {
    const door = starter('Three-panel door')
    const sources = door.boards.filter((b) => !b.generated).map((b) => b.id)
    const turned = change(door, [
      ...sources.map((id) => ({ op: 'set_placement', id, place: null })),
      ...sources.map((id) => ({ op: 'transform_board', id, rot: [90, 0, 0] })),
    ])
    expect(turned.boards.length).toBeGreaterThan(0)
    for (const b of turned.boards) expect(b.transform.rot).toEqual([90, 0, 0])
    expect(readDoor(turned)).toBeNull()
  })

  it('a door whose stile no longer stands along y', () => {
    const base = starter('Three-panel door')
    const turned: Model = {
      ...base,
      boards: base.boards.map((b) => (b.id === 'brd_stile_l' ? { ...b, transform: { ...b.transform, rot: [0, 0, 0] as [number, number, number] } } : b)),
    }
    expect(readDoor(turned)).toBeNull()
  })

  it('a door whose rail no longer runs along x', () => {
    const base = starter('Three-panel door')
    const turned: Model = {
      ...base,
      boards: base.boards.map((b) => (b.id === 'brd_rail_top' ? { ...b, transform: { ...b.transform, rot: [0, 0, 90] as [number, number, number] } } : b)),
    }
    expect(readDoor(turned)).toBeNull()
  })

  it('a rail with no joint to a stile', () => {
    const base = starter('Three-panel door')
    expect(readDoor({ ...base, joints: base.joints.filter((j) => j.id !== 'jnt_top_r') })).toBeNull()
    expect(readDoor({ ...base, joints: base.joints.filter((j) => !j.id.startsWith('jnt_bottom_')) })).toBeNull()
  })

  it('a door missing its top or bottom rail', () => {
    const base = starter('Three-panel door')
    const without = (id: string): Model => ({
      ...base,
      boards: base.boards.filter((b) => b.id !== id),
      joints: base.joints.filter((j) => j.b !== id),
    })
    expect(readDoor(without('brd_rail_top'))).toBeNull()
    expect(readDoor(without('brd_rail_bottom'))).toBeNull()
  })

  it('a slab with an extra board is no slab', () => {
    const slab = starter('Slab door')
    const extra = { ...slab.boards[0], id: 'brd_extra', name: 'Extra' }
    expect(readDoor({ ...slab, boards: [...slab.boards, extra] })).toBeNull()
  })

  it('a slab that is not as big as the piece', () => {
    const slab = starter('Slab door')
    const board = { ...slab.boards[0], place: null }
    expect(readDoor({ ...slab, boards: [board] })).toBeNull()
  })

  it('a glued-up panel in a frame is not a slab', () => {
    const slab = starter('Slab door')
    const board = { ...slab.boards[0], panel_fit: { groove_depth: 0.375, cut_at: 'dry' as const } }
    expect(readDoor({ ...slab, boards: [board] })).toBeNull()
  })

  it('does not throw on a model without a piece', () => {
    const noPiece: Model = { ...starter('Three-panel door'), piece: null }
    expect(() => readDoor(noPiece)).not.toThrow()
    expect(readDoor(noPiece)).toBeNull()
  })
})
