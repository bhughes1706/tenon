import { describe, it, expect } from 'vitest'
import { OpSchema, applyOps, evaluateRules, jointLayout } from '../../index.js'
import type { Model, Op } from '../../index.js'
import { B, door, frame, get } from './fixtures.js'

// The rule ops (Task 7), applied through core's applyOps, which ends with the evaluation:
// each result below is already the evaluated model, as the server stores it.

// A fixture as it is stored: evaluated, with no refusals.
const evaluated = (m: Model): Model => {
  const r = evaluateRules(m)
  expect(r.errors).toEqual([])
  return r.model
}

// Ops reach applyOps parsed (defaults filled), as validateOps hands them over.
const apply = (m: Model, ops: unknown[]) => applyOps(m, ops.map((o) => OpSchema.parse(o) as Op))

const number = (m: Model, name: string) => m.piece?.numbers.find((n) => n.name === name)

describe('rule ops', () => {
  it('set_number creates then updates', () => {
    const m0 = evaluated(frame())
    const r1 = apply(m0, [{ op: 'set_number', name: 'rail_w', value: 4, label: 'Rail width', group: 'Frame' }])
    // A new number follows no rule, and has no block or source, until it is given them.
    const plain = { rule: null, follows: true, block: null, source: null }
    expect(number(r1.model, 'rail_w')).toEqual({ name: 'rail_w', label: 'Rail width', value: 4, group: 'Frame', ...plain })

    // An update keeps the label and group it isn't given.
    const r2 = apply(r1.model, [{ op: 'set_number', name: 'rail_w', value: 4.5 }])
    expect(number(r2.model, 'rail_w')).toEqual({ name: 'rail_w', label: 'Rail width', value: 4.5, group: 'Frame', ...plain })

    // A number in use drives its parts at once: applyOps ends with the evaluation.
    const r3 = apply(m0, [{ op: 'set_number', name: 'stile_w', value: 4 }])
    expect(r3.rule_errors).toEqual([])
    expect(get(r3.model, 'brd_stile_l').dims.w).toBe(4)
    expect(get(r3.model, 'brd_stile_r').dims.w).toBe(4)
    expect(get(r3.model, 'brd_rail_top').dims.l).toBe(42 - 4 - 4 + 3 + 3)
  })

  it('set_piece_size creates the piece, then resizes it', () => {
    const empty: Model = { ...evaluated(frame()), piece: null, boards: [], joints: [] }
    const r1 = apply(empty, [{ op: 'set_piece_size', size: [15, 30, 0.75] }])
    expect(r1.model.piece).toEqual({ size: [15, 30, 0.75], numbers: [], from: null })

    const r2 = apply(evaluated(frame()), [{ op: 'set_piece_size', size: [36, 80, 1.75] }])
    expect(r2.model.piece!.size).toEqual([36, 80, 1.75])
    expect(r2.model.piece!.numbers.map((n) => n.name)).toEqual(['stile_w'])
    expect(get(r2.model, 'brd_rail_top').dims.l).toBe(36 - 10 + 6)
  })

  it('set_piece_size with `from` says where the piece came from; without it, that is left alone', () => {
    const from = { library_id: 'lib_three_panel_door', name: 'Three-panel door' }
    const empty: Model = { ...evaluated(frame()), piece: null, boards: [], joints: [] }
    // Creating the piece with it.
    const r1 = apply(empty, [{ op: 'set_piece_size', size: [15, 30, 0.75], from }])
    expect(r1.model.piece).toEqual({ size: [15, 30, 0.75], numbers: [], from })
    // A resize without it keeps it; with null it is taken off.
    const r2 = apply(r1.model, [{ op: 'set_piece_size', size: [16, 30, 0.75] }])
    expect(r2.model.piece!.from).toEqual(from)
    const r3 = apply(r2.model, [{ op: 'set_piece_size', size: [16, 30, 0.75], from: null }])
    expect(r3.model.piece!.from).toBeNull()
    // On a piece that has one already.
    const r4 = apply(evaluated(frame()), [{ op: 'set_piece_size', size: [36, 80, 1.75], from }])
    expect(r4.model.piece!.from).toEqual(from)
  })

  it('set_piece_size refuses a `from` that is not a library item', () => {
    expect(OpSchema.safeParse({ op: 'set_piece_size', size: [15, 30, 0.75], from: { library_id: 'mdl_x', name: 'X' } }).success).toBe(false)
    expect(OpSchema.safeParse({ op: 'set_piece_size', size: [15, 30, 0.75], from: { library_id: 'lib_x' } }).success).toBe(false)
  })

  it('a piece made on a v1 document makes it a v2 one', () => {
    const v1: Model = { ...evaluated(frame()), doc_version: 1, piece: null, boards: [], joints: [] }
    expect(apply(v1, [{ op: 'update_board', id: 'brd_none', patch: {} }]).model.doc_version).toBe(1) // other ops leave it
    const r = apply(v1, [{ op: 'set_piece_size', size: [15, 30, 0.75] }])
    expect(r.model.piece).not.toBeNull()
    expect(r.model.doc_version).toBe(2)
    expect(v1.doc_version).toBe(1) // the input is untouched
  })

  it('remove_number takes it off the piece', () => {
    const m0 = evaluated(frame(5, [{ name: 'spare', label: 'Spare', value: 1 }]))
    const r = apply(m0, [{ op: 'remove_number', name: 'spare' }])
    expect(r.model.piece!.numbers.map((n) => n.name)).toEqual(['stile_w'])
  })

  it('set_placement null keeps evaluated geometry', () => {
    const m0 = evaluated(door())
    const top = get(m0, 'brd_rail_top')
    const r = apply(m0, [{ op: 'set_placement', id: 'brd_rail_top', place: null }])
    expect(r.rule_errors).toEqual([])
    const freed = get(r.model, 'brd_rail_top')
    expect(freed.place).toBeNull()
    expect(freed.dims).toEqual(top.dims)
    expect(freed.transform).toEqual(top.transform)

    // Free, it no longer follows: wider stiles lengthen the bottom rail, not the top one.
    const r2 = apply(r.model, [{ op: 'set_number', name: 'stile_w', value: 4 }])
    expect(get(r2.model, 'brd_rail_top').dims).toEqual(top.dims)
    expect(get(r2.model, 'brd_rail_bot').dims.l).toBe(get(m0, 'brd_rail_bot').dims.l + 2)

    // Freed later in a batch, it keeps the sizes it has at that point of the batch.
    const r3 = apply(m0, [
      { op: 'set_number', name: 'stile_w', value: 4 },
      { op: 'set_placement', id: 'brd_rail_top', place: null },
    ])
    expect(get(r3.model, 'brd_rail_top').dims.l).toBe(top.dims.l + 2)

    // Its placement's own links go with the placement; the others stay.
    const r4 = apply(m0, [{ op: 'set_placement', id: 'brd_rail_mid', place: null }])
    expect(get(r4.model, 'brd_rail_mid').links).toEqual({ 'dims.w': 'mid_rail_w' })
  })

  it('set_placement places a free board', () => {
    const m0 = evaluated(frame())
    const r = apply(m0, [
      { op: 'set_placement', id: 'brd_rail_top', place: null },
      {
        op: 'set_placement',
        id: 'brd_rail_top',
        place: {
          kind: 'axes',
          x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') },
          y: { rule: 'at', mine: 'max', to: { of: 'piece', at: 'max' }, offset: -10 },
          z: { rule: 'at', mine: 'min', to: { of: 'piece', at: 'min' } },
        },
      },
    ])
    expect(r.rule_errors).toEqual([])
    expect(get(r.model, 'brd_rail_top').transform.pos[1]).toBe(80 - 10 - 2.5)
  })

  it('set_links null removes', () => {
    const m0 = evaluated(frame())
    const r = apply(m0, [{ op: 'set_links', target: 'brd_stile_l', links: { 'dims.w': null } }])
    expect(get(r.model, 'brd_stile_l').links).toEqual({})
    const r2 = apply(r.model, [{ op: 'set_number', name: 'stile_w', value: 4 }])
    expect(get(r2.model, 'brd_stile_l').dims.w).toBe(5)

    // Linked again, it follows again.
    const r3 = apply(r2.model, [{ op: 'set_links', target: 'brd_stile_l', links: { 'dims.w': 'stile_w' } }])
    expect(get(r3.model, 'brd_stile_l').dims.w).toBe(4)

    // A joint's links too.
    const d = evaluated(door())
    const r4 = apply(d, [{ op: 'set_links', target: 'jnt_top_l', links: { 'params.thickness': null } }])
    expect(r4.model.joints.find((j) => j.id === 'jnt_top_l')!.links).toEqual({})
  })

  it('add_opening assigns opn_ id', () => {
    const m0 = evaluated(door())
    const opening = {
      name: 'Big',
      kind: 'rect',
      plane: 'xy',
      lo: [B('brd_stile_l', 'max'), B('brd_rail_bot', 'max')],
      hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
    }
    const r = apply(m0, [{ op: 'add_opening', opening }])
    expect(r.applied).toHaveLength(1)
    expect(r.applied[0]).toMatch(/^opn_/)
    expect(r.model.openings.find((o) => o.id === r.applied[0])).toMatchObject({ name: 'Big', kind: 'rect' })

    // An id it is given is kept; remove_opening takes an opening away.
    const r2 = apply(m0, [{ op: 'add_opening', opening: { ...opening, id: 'opn_big' } }])
    expect(r2.applied).toEqual(['opn_big'])
    const r3 = apply(r2.model, [{ op: 'remove_opening', id: 'opn_big' }])
    expect(r3.model.openings.map((o) => o.id)).toEqual(['opn_gaps'])
  })

  it('update_joint with a null param clears it', () => {
    const m0 = evaluated(door())
    const params = (m: Model) => {
      const j = m.joints.find((x) => x.id === 'jnt_top_l')!
      if (j.type !== 'mortise_tenon') throw new Error('not a mortise and tenon')
      return j.params
    }
    const haunch = (m: Model) => {
      const lay = jointLayout(get(m, 'brd_stile_l'), get(m, 'brd_rail_top'), params(m))!
      return lay.haunchBand![1] - lay.haunchBand![0]
    }

    const r1 = apply(m0, [{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { haunch: 'square', haunch_len: 1.25 } } }])
    expect(haunch(r1.model)).toBeCloseTo(1.25, 9)

    const r2 = apply(r1.model, [{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { haunch_len: null } } }])
    expect('haunch_len' in params(r2.model)).toBe(false)
    expect(params(r2.model).haunch).toBe('square')
    // Back to a quarter of the rail's usable width: (5 − ½) ÷ 4.
    expect(haunch(r2.model)).toBeCloseTo((5 - 0.5) / 4, 9)

    // A param with a default gets its default back.
    const r3 = apply(r2.model, [{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { haunch: null } } }])
    expect(params(r3.model).haunch).toBe('none')
    // Its other params stay.
    expect(params(r3.model)).toMatchObject({ depth: 3, thickness: 0.5 })
  })

  it('duplicate_board of a ruled board makes a free copy', () => {
    const m0 = evaluated(door())
    const top = get(m0, 'brd_rail_top')
    const r = apply(m0, [{ op: 'duplicate_board', id: 'brd_rail_top', offset: [0, -30, 0] }])
    expect(r.rule_errors).toEqual([])
    const copy = get(r.model, r.applied[0])
    expect(copy.place).toBeNull()
    expect(copy.links).toEqual({})
    expect(copy.generated).toBeNull()
    expect(copy.dims).toEqual(top.dims)
    expect(copy.transform.pos).toEqual([top.transform.pos[0], top.transform.pos[1] - 30, top.transform.pos[2]])
  })

  it('duplicate_board later in a batch copies the sizes its source has then', () => {
    const m0 = evaluated(door())
    const top = get(m0, 'brd_rail_top')
    const r = apply(m0, [
      { op: 'set_number', name: 'stile_w', value: 4 },
      { op: 'duplicate_board', id: 'brd_rail_top', offset: [0, -30, 0] },
    ])
    expect(r.rule_errors).toEqual([])
    const src = get(r.model, 'brd_rail_top')
    expect(src.dims.l).toBe(top.dims.l + 2)
    const copy = get(r.model, r.applied[0])
    expect(copy.dims).toEqual(src.dims)
    expect(copy.transform.pos).toEqual([src.transform.pos[0], src.transform.pos[1] - 30, src.transform.pos[2]])
  })
})
