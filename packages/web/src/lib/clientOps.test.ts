import { describe, it, expect } from 'vitest'
import type { Board, Joint, Model, Op } from '@tenon/core'
import { BoardSchema, JointSchema, NamedNumberSchema, OpSchema, applyOps, buildStarterPieces, makeEmptyModel, validateOps } from '@tenon/core'
import { applyOpsLocal, duplicateOps, invertOps } from './clientOps.js'

function board(id: string, over: Partial<Board> = {}): Board {
  return {
    id,
    name: id,
    kind: 'board',
    dims: { l: 24, w: 3, t: 0.75 },
    species: 'spc_red_oak',
    grain: 'x',
    sawn: 'flat',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    qty: 1,
    tags: [],
    locked: false,
    glue_up: null,
    edge_grooves: [],
    edge_profiles: [],
    panel_fit: null,
    place: null,
    links: {},
    generated: null,
    shape_note: null,
    ...over,
  }
}

function model(boards: Board[], joints: Joint[] = []): Model {
  const now = '2026-06-13T00:00:00.000Z'
  return {
    id: 'mdl_test',
    rev: 5,
    doc_version: 1,
    name: 'Test',
    units: 'in',
    boards,
    joints,
    groups: [],
    piece: null,
    openings: [],
    hardware: [],
    blocks: [],
    meta: { notes: '', created_at: now, updated_at: now },
  }
}

// Compare the geometric content (id-keyed), ignoring rev / timestamps and array order.
function norm(m: Model) {
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id))
  return { boards: byId(m.boards), joints: byId(m.joints), groups: byId(m.groups) }
}

function roundTrip(start: Model, ops: Op[]) {
  const after = applyOpsLocal(start, ops)
  const inverse = invertOps(ops, start)
  const restored = applyOpsLocal(after, inverse)
  return { after, inverse, restored }
}

describe('applyOpsLocal', () => {
  it('bumps rev and refreshes updated_at', () => {
    const m = applyOpsLocal(model([board('brd_a')]), [{ op: 'transform_board', id: 'brd_a', pos: [1, 2, 3] }])
    expect(m.rev).toBe(6)
    expect(m.boards[0].transform.pos).toEqual([1, 2, 3])
  })

  it('cascades joint removal when a referenced board is removed', () => {
    const j: Joint = { id: 'jnt_1', type: 'butt', a: 'brd_a', b: 'brd_b', enabled: true, params: { fastener: 'none', dia: 0.375 }, links: {}, generated: null }
    const m = applyOpsLocal(model([board('brd_a'), board('brd_b')], [j]), [{ op: 'remove_board', id: 'brd_a' }])
    expect(m.boards.map((b) => b.id)).toEqual(['brd_b'])
    expect(m.joints).toHaveLength(0)
  })
})

describe('invertOps round-trips', () => {
  it('add_board ↔ remove_board', () => {
    const start = model([board('brd_a')])
    const { restored } = roundTrip(start, [{ op: 'add_board', board: board('brd_new') }])
    expect(norm(restored)).toEqual(norm(start))
  })

  it('transform_board restores prior pose', () => {
    const start = model([board('brd_a', { transform: { pos: [1, 1, 1], rot: [0, 90, 0] } })])
    const { restored } = roundTrip(start, [{ op: 'transform_board', id: 'brd_a', pos: [5, 6, 7], rot: [0, 0, 45] }])
    expect(norm(restored)).toEqual(norm(start))
  })

  it('update_board restores patched fields', () => {
    const start = model([board('brd_a', { dims: { l: 24, w: 3, t: 0.75 }, species: 'spc_red_oak' })])
    const { restored } = roundTrip(start, [
      { op: 'update_board', id: 'brd_a', patch: { dims: { l: 30, w: 4, t: 1 }, species: 'spc_walnut' } } as unknown as Op,
    ])
    expect(norm(restored)).toEqual(norm(start))
  })

  it('remove_board restores the board and its cascaded joints', () => {
    const j: Joint = { id: 'jnt_1', type: 'butt', a: 'brd_a', b: 'brd_b', enabled: true, params: { fastener: 'none', dia: 0.375 }, links: {}, generated: null }
    const start = model([board('brd_a'), board('brd_b')], [j])
    const { restored } = roundTrip(start, [{ op: 'remove_board', id: 'brd_a' }])
    expect(norm(restored)).toEqual(norm(start))
  })

  // Undo re-sends the stored joint through the strict add_joint input, so the rules fields on a
  // stored joint (links) must be accepted there too, on every model, v1 included.
  it('undo re-adds a removed joint', () => {
    const j: Joint = {
      id: 'jnt_1', type: 'butt', a: 'brd_a', b: 'brd_b', enabled: true,
      params: { fastener: 'none', dia: 0.375 }, links: { 'params.dia': 'dowel_dia' }, generated: null,
    }
    const start = model([board('brd_a'), board('brd_b')], [j])
    const { after, inverse, restored } = roundTrip(start, [{ op: 'remove_joint', id: 'jnt_1' }])
    expect(after.joints).toHaveLength(0)
    // the inverse is a real op: the server would parse it, not just the local applier
    expect(OpSchema.safeParse(inverse[0]).success).toBe(true)
    expect(restored.joints).toHaveLength(1)
    expect(restored.joints[0].links).toEqual({ 'params.dia': 'dowel_dia' })
    expect(norm(restored)).toEqual(norm(start))
  })

  it('chains multi-op batches in reverse', () => {
    const start = model([board('brd_a')])
    const { restored } = roundTrip(start, [
      { op: 'add_board', board: board('brd_b') },
      { op: 'transform_board', id: 'brd_b', pos: [2, 0, 0] },
    ])
    expect(norm(restored)).toEqual(norm(start))
  })

  it('declines to invert duplicate_board (server-assigned id)', () => {
    const start = model([board('brd_a')])
    expect(invertOps([{ op: 'duplicate_board', id: 'brd_a', offset: [1, 0, 0] }], start)).toEqual([])
  })

  // Chunk 8: duplicateSelected emits add_board with an explicit id (not the
  // non-invertible duplicate_board op) so the copy is undoable.
  it('duplicate-as-add_board with explicit id round-trips', () => {
    const start = model([board('brd_a')])
    const copy = board('brd_copy', { name: 'left front leg copy', transform: { pos: [2, 0, 2], rot: [0, 0, 0] } })
    const { after, restored } = roundTrip(start, [{ op: 'add_board', board: copy }])
    expect(after.boards.map((b) => b.id)).toEqual(['brd_a', 'brd_copy'])
    expect(norm(restored)).toEqual(norm(start))
  })

  // Chunk 8: groupSelected supplies an explicit grp_ id so group is invertible.
  it('group ↔ ungroup round-trips when the group id is explicit', () => {
    const start = model([board('brd_a'), board('brd_b')])
    const { after, restored } = roundTrip(start, [
      { op: 'group', member_ids: ['brd_a', 'brd_b'], id: 'grp_test01' },
    ])
    expect(after.groups).toHaveLength(1)
    expect(after.groups[0].members).toEqual(['brd_a', 'brd_b'])
    expect(norm(restored)).toEqual(norm(start))
  })
})

// ── The rule ops (designer Task 8) ────────────────────────────────────────────
// The fixture is the three-panel door the core rules tests build on (core's
// rules/__tests__/fixtures.ts), with a few extras the cases below need: unused numbers, a stray
// board joined to the repeated middle rail, a board with a link on its placement.

const P = (at: 'min' | 'max' | 'mid') => ({ of: 'piece', at })
const B = (id: string, at: 'min' | 'max' | 'mid') => ({ of: id, at })
const rb = (over: Record<string, unknown>): Board =>
  BoardSchema.parse({
    dims: { l: 10, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    ...over,
  })
const rj = (over: Record<string, unknown>): Joint =>
  JointSchema.parse({ type: 'mortise_tenon', params: { depth: 3, thickness: 0.5 }, ...over })
const groove = (id: string, edge: 'top' | 'bottom') => ({
  id, edge, depth: 0.5, width: 0.5, offset: 0, stopped: false, stop_near: null, stop_far: null,
})

const railX = { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') }
const back = { rule: 'at', mine: 'min', to: P('min') }

function doorModel(): Model {
  const m = makeEmptyModel('mdl_door', 'Door')
  m.piece = {
    size: [42, 80, 1.75],
    from: null,
    numbers: [
      { name: 'stile_w', label: 'Stile width', value: 5, group: 'Frame' },
      { name: 'mid_rails', label: 'Middle rails', value: 2, group: 'Panels' },
      { name: 'mid_rail_w', label: 'Middle rail width', value: 5, group: 'Panels' },
      { name: 'panel_t', label: 'Panel thickness', value: 0.5, group: 'Joints' },
      { name: 'tenon_t', label: 'Tenon thickness', value: 0.5, group: 'Joints' },
      { name: 'shelf_h', label: 'Shelf height', value: 12, group: 'Frame' },
      { name: 'tenon_len', label: 'Tenon length', value: 2.5, group: 'Joints' },
      { name: 'spare', label: 'Spare', value: 1, group: 'Extras' },
      { name: 'loose_end', label: 'Loose end', value: 7 }, // no group
    ].map((n) => NamedNumberSchema.parse(n)), // a stored number has the rule fields filled in
  }
  m.boards.push(
    rb({
      id: 'brd_stile_l', name: 'Left stile', dims: { l: 70, w: 3, t: 1.75 }, transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
      edge_grooves: [groove('egv_stile', 'bottom')],
      place: { kind: 'axes', x: { rule: 'at', mine: 'min', to: P('min') }, y: { rule: 'span', from: P('min'), to: P('max') }, z: back },
      links: { 'dims.w': 'stile_w' },
    }),
    rb({
      id: 'brd_stile_r', name: 'Right stile', dims: { l: 70, w: 3, t: 1.75 }, transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
      place: { kind: 'mirror', of: 'brd_stile_l', axis: 'x' },
    }),
    rb({
      id: 'brd_rail_top', name: 'Top rail', edge_grooves: [groove('egv_top', 'bottom')],
      place: { kind: 'axes', x: railX, y: { rule: 'at', mine: 'max', to: P('max') }, z: back },
    }),
    rb({
      id: 'brd_rail_bot', name: 'Bottom rail', dims: { l: 10, w: 10, t: 1.75 }, edge_grooves: [groove('egv_bot', 'top')],
      place: { kind: 'axes', x: railX, y: { rule: 'at', mine: 'min', to: P('min') }, z: back },
    }),
    rb({
      id: 'brd_rail_mid', name: 'Middle rail', edge_grooves: [groove('egv_mid_t', 'top'), groove('egv_mid_b', 'bottom')],
      place: {
        kind: 'axes', x: railX, z: back,
        y: { rule: 'repeat', count: 2, from: B('brd_rail_bot', 'max'), to: B('brd_rail_top', 'min') },
      },
      links: { 'place.y.count': 'mid_rails', 'dims.w': 'mid_rail_w' },
    }),
    rb({
      id: 'brd_panel', name: 'Panel', kind: 'panel', dims: { l: 10, w: 10, t: 0.5 },
      panel_fit: { groove_depth: 0.5, groove_width: 0.5 },
      place: { kind: 'fills', opening: 'opn_gaps', fit: 'groove' },
      links: { 'dims.t': 'panel_t' },
    }),
    // A shelf block whose height above the floor follows a number: a link on its placement.
    rb({
      id: 'brd_shelf', name: 'Shelf block', dims: { l: 4, w: 2, t: 1 },
      place: {
        kind: 'axes', x: { rule: 'at', mine: 'min', to: P('min'), offset: 20 },
        y: { rule: 'at', mine: 'min', to: P('min'), offset: 12 }, z: { rule: 'at', mine: 'min', to: P('min') },
      },
      links: { 'place.y.offset': 'shelf_h' },
    }),
    // A rail written with its own length, free to be spanned (a placed board that keeps its size).
    rb({
      id: 'brd_cleat', name: 'Cleat', dims: { l: 10, w: 1, t: 1 },
      place: { kind: 'axes', x: { rule: 'at', mine: 'min', to: B('brd_stile_l', 'max'), offset: 2 }, y: { rule: 'at', mine: 'min', to: P('min'), offset: 30 }, z: back },
    }),
    // Free boards: one to place, one to link, one joined to the repeated middle rail.
    rb({ id: 'brd_free', name: 'Loose board', dims: { l: 6, w: 2, t: 1 }, transform: { pos: [10, 20, 3], rot: [0, 0, 0] } }),
    rb({ id: 'brd_stick', name: 'Stick', dims: { l: 8, w: 3, t: 1 }, transform: { pos: [30, 50, 3], rot: [0, 0, 0] } }),
  )
  m.joints.push(
    rj({ id: 'jnt_top_l', a: 'brd_stile_l', b: 'brd_rail_top', links: { 'params.thickness': 'tenon_t' } }),
    rj({ id: 'jnt_top_r', a: 'brd_stile_r', b: 'brd_rail_top' }),
    rj({ id: 'jnt_bot_l', a: 'brd_stile_l', b: 'brd_rail_bot' }),
    rj({ id: 'jnt_bot_r', a: 'brd_stile_r', b: 'brd_rail_bot' }),
    rj({ id: 'jnt_mid_l', a: 'brd_stile_l', b: 'brd_rail_mid' }),
    rj({ id: 'jnt_mid_r', a: 'brd_stile_r', b: 'brd_rail_mid' }),
  )
  m.openings.push(
    { id: 'opn_gaps', name: 'Panels', kind: 'repeat_gaps', of: 'brd_rail_mid' },
    {
      id: 'opn_spare', name: 'Spare opening', kind: 'rect', plane: 'xy',
      lo: [B('brd_stile_l', 'max'), B('brd_rail_bot', 'max')], hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
      rabbet: null,
    },
  )
  return m
}

// An evaluated model, as the store holds one (the server's answer to every batch).
function evaluated(m: Model): Model {
  const out = applyOps(m, [])
  expect(out.rule_errors.map((e) => e.msg)).toEqual([])
  return out.model
}

// The whole document, ignoring rev and updated_at and the order of lists: undoing a removal puts
// the thing back at the end of its list.
function full(m: Model) {
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id))
  const { rev: _rev, meta, piece, ...rest } = m
  return {
    ...rest,
    meta: { ...meta, updated_at: '' },
    piece: piece && { ...piece, numbers: [...piece.numbers].sort((a, b) => a.name.localeCompare(b.name)) },
    boards: byId(m.boards),
    joints: byId(m.joints),
    groups: byId(m.groups),
    openings: byId(m.openings),
    hardware: byId(m.hardware),
  }
}

// The batch, then its inverse as the server would take it: over the wire as JSON, validated against
// the model after the batch, applied as validated. The result must be the starting document.
function undoes(start: Model, ops: Op[]) {
  const first = validateOps(ops, start)
  expect(first.errors).toEqual([])
  const after = applyOpsLocal(start, first.ops)
  const inverse = JSON.parse(JSON.stringify(invertOps(first.ops, start))) as Op[]
  expect(inverse.length).toBeGreaterThan(0)
  const second = validateOps(inverse, after)
  expect(second.errors).toEqual([])
  const restored = applyOpsLocal(after, second.ops)
  expect(full(restored)).toEqual(full(start))
  return { after, inverse, restored }
}

describe('undo round-trips each rule op', () => {
  const m = evaluated(doorModel())

  it('starts from a model the rules accept', () => {
    expect(m.boards.filter((b) => b.generated).map((b) => b.id)).toEqual(['brd_rail_mid__1', 'brd_panel__1', 'brd_panel__2'])
  })

  describe('set_piece_size', () => {
    it('puts the previous size back', () => {
      const { after, inverse } = undoes(m, [{ op: 'set_piece_size', size: [48, 84, 2] }])
      expect(after.piece?.size).toEqual([48, 84, 2])
      expect(inverse).toEqual([{ op: 'set_piece_size', size: [42, 80, 1.75] }])
    })

    it('puts back where the piece came from when it said, and leaves it out when it did not', () => {
      const from = { library_id: 'lib_slab_door', name: 'Slab door' }
      const was = m.piece!.from
      const { after, inverse } = undoes(m, [{ op: 'set_piece_size', size: [48, 84, 2], from }])
      expect(after.piece?.from).toEqual(from)
      expect(inverse).toEqual([{ op: 'set_piece_size', size: [42, 80, 1.75], from: was }])
    })

    it('is not undoable when it creates the piece', () => {
      const none = evaluated({ ...doorModel(), piece: null, boards: [], joints: [], openings: [] })
      expect(none.piece).toBeNull()
      expect(invertOps([{ op: 'set_piece_size', size: [42, 80, 1.75] }], none)).toEqual([])
    })
  })

  describe('set_number', () => {
    it('puts the previous value back, and what follows it with it', () => {
      const { after } = undoes(m, [{ op: 'set_number', name: 'mid_rails', value: 3 }])
      expect(after.boards.filter((b) => b.id.startsWith('brd_rail_mid')).length).toBe(3)
    })

    it('puts back the label and group it changed, and only those', () => {
      const ops: Op[] = [{ op: 'set_number', name: 'spare', value: 2, label: 'Spare two', group: 'Panels' }]
      const { inverse } = undoes(m, ops)
      expect(inverse).toEqual([{ op: 'set_number', name: 'spare', value: 1, label: 'Spare', group: 'Extras' }])
      expect(invertOps([{ op: 'set_number', name: 'spare', value: 2 }], m)).toEqual([{ op: 'set_number', name: 'spare', value: 1 }])
    })

    it('removes a number it created', () => {
      const ops: Op[] = [{ op: 'set_number', name: 'fresh', value: 4, label: 'Fresh', group: 'Frame' }]
      const { inverse } = undoes(m, ops)
      expect(inverse).toEqual([{ op: 'remove_number', name: 'fresh' }])
    })

    it('puts the value back on a number that had no group, leaving the group it was given (a group cannot be cleared)', () => {
      const { after, restored } = undoes(m, [{ op: 'set_number', name: 'loose_end', value: 9 }])
      expect(after.piece?.numbers.find((n) => n.name === 'loose_end')?.value).toBe(9)
      expect(restored.piece?.numbers.find((n) => n.name === 'loose_end')).toEqual({
        name: 'loose_end', label: 'Loose end', value: 7, rule: null, follows: true, block: null, source: null,
      })
      // …but giving it a group is the one change set_number cannot take back exactly
      const grouped = invertOps([{ op: 'set_number', name: 'loose_end', value: 9, group: 'Frame' }], m)
      expect(grouped).toEqual([{ op: 'set_number', name: 'loose_end', value: 7 }])
    })
  })

  describe('remove_number', () => {
    it('brings back the value, label and group', () => {
      const { inverse } = undoes(m, [{ op: 'remove_number', name: 'spare' }])
      expect(inverse).toEqual([{ op: 'set_number', name: 'spare', value: 1, label: 'Spare', group: 'Extras' }])
    })

    it('brings back a number that had no group without one', () => {
      const { inverse } = undoes(m, [{ op: 'remove_number', name: 'loose_end' }])
      expect(inverse).toEqual([{ op: 'set_number', name: 'loose_end', value: 7, label: 'Loose end' }])
    })

    it('undoes unlinking and removing a number that was in use, in the right order', () => {
      undoes(m, [
        { op: 'set_links', target: 'brd_shelf', links: { 'place.y.offset': null } },
        { op: 'remove_number', name: 'shelf_h' },
      ])
    })
  })

  describe('set_placement', () => {
    it('puts a previous placement back', () => {
      const place = {
        kind: 'axes' as const,
        x: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 25 },
        y: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 5 },
        z: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 0 },
      }
      const { inverse } = undoes(m, [{ op: 'set_placement', id: 'brd_shelf', place }])
      expect(inverse[0]).toMatchObject({ op: 'set_placement', id: 'brd_shelf', place: { kind: 'axes' } })
    })

    it('sets a placed board free and undoes it with its placement and the links on it', () => {
      const { after, inverse } = undoes(m, [{ op: 'set_placement', id: 'brd_shelf', place: null }])
      expect(after.boards.find((b) => b.id === 'brd_shelf')?.place).toBeNull()
      expect(inverse.map((o) => o.op)).toEqual(['set_placement', 'set_links'])
    })

    it('sets a free board on a placement and restores its own sizes and position, freed first', () => {
      const place = {
        kind: 'axes' as const,
        x: { rule: 'span' as const, from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min'), extend: [0, 0] as [number, number] },
        y: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 40 },
        z: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 0 },
      }
      const { after, inverse } = undoes(m, [{ op: 'set_placement', id: 'brd_free', place }])
      expect(after.boards.find((b) => b.id === 'brd_free')?.dims.l).not.toBe(6)
      expect(inverse.map((o) => o.op)).toEqual(['set_placement', 'update_board'])
      expect(inverse[0]).toMatchObject({ place: null })
    })

    it('changes the rule on an axis that was keeping its own size, and puts that size back', () => {
      const place = {
        kind: 'axes' as const,
        x: { rule: 'span' as const, from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min'), extend: [0, 0] as [number, number] },
        y: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 30 },
        z: { rule: 'at' as const, mine: 'min' as const, to: P('min'), offset: 0 },
      }
      const { after, inverse } = undoes(m, [{ op: 'set_placement', id: 'brd_cleat', place }])
      expect(after.boards.find((b) => b.id === 'brd_cleat')?.dims.l).not.toBe(10)
      expect(inverse.map((o) => o.op)).toEqual(['set_placement', 'update_board'])
    })

    it('undoes setting two boards free and placing them again in one batch', () => {
      undoes(m, [
        { op: 'set_placement', id: 'brd_shelf', place: null },
        { op: 'set_placement', id: 'brd_cleat', place: null },
      ])
    })
  })

  describe('set_links', () => {
    it('unlinks a field a link had set, and puts the value it held before back', () => {
      const { after, inverse } = undoes(m, [{ op: 'set_links', target: 'brd_stick', links: { 'dims.w': 'stile_w' } }])
      expect(after.boards.find((b) => b.id === 'brd_stick')?.dims.w).toBe(5)
      expect(inverse).toEqual([
        { op: 'set_links', target: 'brd_stick', links: { 'dims.w': null } },
        { op: 'update_board', id: 'brd_stick', patch: { dims: { l: 8, w: 3, t: 1 } } },
      ])
    })

    it('puts back the number a field followed before', () => {
      const { inverse } = undoes(m, [{ op: 'set_links', target: 'brd_panel', links: { 'dims.t': 'spare' } }])
      expect(inverse).toEqual([{ op: 'set_links', target: 'brd_panel', links: { 'dims.t': 'panel_t' } }])
    })

    it('links it again after an unlink', () => {
      const { inverse } = undoes(m, [{ op: 'set_links', target: 'brd_stile_l', links: { 'dims.w': null } }])
      expect(inverse).toEqual([{ op: 'set_links', target: 'brd_stile_l', links: { 'dims.w': 'stile_w' } }])
    })

    it('puts a placement offset back when its link is undone', () => {
      const { inverse } = undoes(m, [{ op: 'set_links', target: 'brd_cleat', links: { 'place.y.offset': 'shelf_h' } }])
      expect(inverse.map((o) => o.op)).toEqual(['set_links', 'set_placement'])
    })

    it('clears a joint parameter the link made, and restores one it overwrote', () => {
      const first = undoes(m, [{ op: 'set_links', target: 'jnt_top_r', links: { 'params.haunch_len': 'spare' } }])
      expect(first.inverse).toEqual([
        { op: 'set_links', target: 'jnt_top_r', links: { 'params.haunch_len': null } },
        { op: 'update_joint', id: 'jnt_top_r', patch: { params: { haunch_len: null } } },
      ])
      const second = undoes(m, [{ op: 'set_links', target: 'jnt_mid_l', links: { 'params.depth': 'tenon_len' } }])
      expect(second.inverse).toEqual([
        { op: 'set_links', target: 'jnt_mid_l', links: { 'params.depth': null } },
        { op: 'update_joint', id: 'jnt_mid_l', patch: { params: { depth: 3 } } },
      ])
    })
  })

  describe('add_opening and remove_opening', () => {
    const opening = {
      id: 'opn_new', name: 'Window', kind: 'rect' as const, plane: 'xy' as const,
      lo: [B('brd_stile_l', 'max'), B('brd_rail_bot', 'max')], hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
    }

    it('add_opening is taken back with remove_opening', () => {
      const { inverse } = undoes(m, [{ op: 'add_opening', opening: opening as never }])
      expect(inverse).toEqual([{ op: 'remove_opening', id: 'opn_new' }])
    })

    it('remove_opening is taken back with the whole opening', () => {
      const { inverse } = undoes(m, [{ op: 'remove_opening', id: 'opn_spare' }])
      expect(inverse).toEqual([{ op: 'add_opening', opening: m.openings.find((o) => o.id === 'opn_spare') }])
    })

    it('does not undo an add_opening whose id the server would choose', () => {
      const { id: _id, ...noId } = opening
      expect(invertOps([{ op: 'add_opening', opening: noId as never }], m)).toEqual([])
    })
  })

  describe('update_joint', () => {
    it('clears a parameter that had no value before, with null (JSON drops undefined)', () => {
      const { after, inverse } = undoes(m, [{ op: 'update_joint', id: 'jnt_mid_l', patch: { params: { haunch_len: 1 } } }])
      expect((after.joints.find((j) => j.id === 'jnt_mid_l')?.params as Record<string, unknown>).haunch_len).toBe(1)
      expect(inverse).toEqual([{ op: 'update_joint', id: 'jnt_mid_l', patch: { enabled: true, params: { haunch_len: null } } }])
    })

    it('steps back to the value before when there was one', () => {
      const stepped = applyOpsLocal(m, [{ op: 'update_joint', id: 'jnt_mid_l', patch: { params: { haunch_len: 1 } } }])
      const { inverse } = undoes(stepped, [{ op: 'update_joint', id: 'jnt_mid_l', patch: { params: { haunch_len: 1.5 } } }])
      expect(inverse).toEqual([{ op: 'update_joint', id: 'jnt_mid_l', patch: { enabled: true, params: { haunch_len: 1 } } }])
    })

    it('puts a cleared parameter back', () => {
      const stepped = applyOpsLocal(m, [{ op: 'update_joint', id: 'jnt_mid_l', patch: { params: { haunch_len: 1 } } }])
      undoes(stepped, [{ op: 'update_joint', id: 'jnt_mid_l', patch: { params: { haunch_len: null } } }])
    })
  })

  describe('remove_board', () => {
    it('leaves out the copies the rules make, which are rebuilt', () => {
      // A free board joined to the repeated middle rail: the model holds the joint and its copy.
      const rail = m.boards.find((b) => b.id === 'brd_rail_mid')!
      const [x, y] = rail.transform.pos
      const joined = evaluated({
        ...m,
        boards: [...m.boards, rb({ id: 'brd_strut', name: 'Strut', dims: { l: 2, w: 2, t: 1 }, transform: { pos: [x, y, 1.75 + 0.5], rot: [0, 0, 0] } })],
        joints: [...m.joints, JointSchema.parse({ id: 'jnt_strut', type: 'butt', a: 'brd_strut', b: 'brd_rail_mid', params: {} })],
      })
      expect(joined.joints.filter((j) => j.generated).map((j) => `${j.a}>${j.b}`)).toContain('brd_strut>brd_rail_mid__1')

      const { inverse } = undoes(joined, [{ op: 'remove_board', id: 'brd_strut' }])
      const added = inverse.flatMap((o) => (o.op === 'add_joint' ? [o.joint] : []))
      expect(added.map((j) => j.id)).toEqual(['jnt_strut'])
      expect(added.every((j) => !j.generated)).toBe(true)
    })
  })

  describe('add_hardware, update_hardware and remove_hardware', () => {
    const pull = {
      id: 'hwp_pull',
      type: { name: 'Flush pull', kind: 'flush_pull' as const, size: [2, 2, 0.125] as [number, number, number], unit_cost: 12, supplier: 'Rockler' },
      on: 'brd_stile_l',
      face: 'front' as const,
      u: { from: 'min' as const, dist: 1.5 },
      v: { from: 'min' as const, dist: 36 },
    }
    const hinge = {
      id: 'hwp_hinge',
      type: { name: 'Butt hinge', kind: 'butt_hinge' as const, size: [1.5, 3, 0.25] as [number, number, number], unit_cost: null, supplier: null },
      on: 'brd_stile_r',
      face: 'back' as const,
      u: { from: 'max' as const, dist: 1 },
      v: { from: 'max' as const, dist: 10 },
    }
    const withPulls: Model = { ...m, hardware: [pull, hinge] }

    it('add_hardware is taken back with remove_hardware', () => {
      const { after, inverse } = undoes(m, [{ op: 'add_hardware', placement: pull }])
      expect(after.hardware).toEqual([pull])
      expect(inverse).toEqual([{ op: 'remove_hardware', id: 'hwp_pull' }])
    })

    it('does not undo an add_hardware whose id the server would choose', () => {
      const { id: _id, ...noId } = pull
      expect(invertOps([{ op: 'add_hardware', placement: noId }], m)).toEqual([])
    })

    it('remove_hardware is taken back with the whole placement', () => {
      const { after, inverse } = undoes(withPulls, [{ op: 'remove_hardware', id: 'hwp_hinge' }])
      expect(after.hardware).toEqual([pull])
      expect(inverse).toEqual([{ op: 'add_hardware', placement: hinge }])
    })

    it('update_hardware puts back what it patched, and only that', () => {
      const ops: Op[] = [{ op: 'update_hardware', id: 'hwp_pull', patch: { v: { from: 'max', dist: 30 }, face: 'back' } }]
      const { after, inverse } = undoes(withPulls, ops)
      expect(after.hardware[0]).toMatchObject({ face: 'back', v: { from: 'max', dist: 30 }, u: pull.u })
      expect(inverse).toEqual([{ op: 'update_hardware', id: 'hwp_pull', patch: { v: pull.v, face: 'front' } }])
    })

    it('update_hardware moves an item to another part and swaps its kind, and takes it back', () => {
      const { after } = undoes(withPulls, [
        {
          op: 'update_hardware',
          id: 'hwp_pull',
          patch: { on: 'brd_rail_top', type: { name: 'Knob', kind: 'knob', size: [1, 1, 1], unit_cost: null, supplier: null } },
        },
      ])
      expect(after.hardware[0]).toMatchObject({ on: 'brd_rail_top', type: { name: 'Knob' } })
    })

    it('undoes a batch that adds, moves and removes hardware, each inverted against the state before it', () => {
      undoes(withPulls, [
        { op: 'add_hardware', placement: { ...pull, id: 'hwp_second', u: { from: 'min', dist: 4 } } },
        { op: 'update_hardware', id: 'hwp_second', patch: { v: { from: 'min', dist: 40 } } },
        { op: 'update_hardware', id: 'hwp_pull', patch: { u: { from: 'max', dist: 3 } } },
        { op: 'remove_hardware', id: 'hwp_hinge' },
      ])
    })

    it('does not undo what names no hardware', () => {
      expect(invertOps([{ op: 'update_hardware', id: 'hwp_missing', patch: {} }], withPulls)).toEqual([])
      expect(invertOps([{ op: 'remove_hardware', id: 'hwp_missing' }], withPulls)).toEqual([])
    })
  })

  it('undoes a batch of several rule ops, each inverted against the state before it', () => {
    undoes(m, [
      { op: 'set_piece_size', size: [48, 84, 1.75] },
      { op: 'set_number', name: 'mid_rails', value: 3 },
      { op: 'set_number', name: 'mid_rails', value: 4 },
      { op: 'set_links', target: 'brd_stick', links: { 'dims.w': 'stile_w' } },
      { op: 'set_placement', id: 'brd_shelf', place: null },
      { op: 'update_joint', id: 'jnt_mid_l', patch: { params: { haunch_len: 1 } } },
    ])
  })
})

// The screen's fix for a bad middle-rail count, "Remove the middle rail" (core's door golden test
// applies it): one rect opening between the bottom and top rails, the panel moved to it, then the
// gaps opening and the rail removed. Its opening has an id, so the batch can be undone.
describe('undo of removing the middle rail', () => {
  it('undo brings the middle rail back', () => {
    const door = buildStarterPieces().find((p) => p.name === 'Three-panel door')!.doc
    const batch = [
      {
        op: 'add_opening',
        opening: {
          id: 'opn_panel', name: 'Panel', kind: 'rect', plane: 'xy',
          lo: [B('brd_stile_l', 'max'), B('brd_rail_bottom', 'max')], hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
        },
      },
      { op: 'set_placement', id: 'brd_panel', place: { kind: 'fills', opening: 'opn_panel', fit: 'groove' } },
      { op: 'remove_opening', id: 'opn_gaps' },
      { op: 'remove_board', id: 'brd_rail_mid' },
    ] as Op[]
    const panels = (m: Model) => m.boards.filter((b) => b.id === 'brd_panel' || b.generated?.from === 'brd_panel')

    // undoes: the batch, then its inverse, each validated as the server takes it; the door that
    // comes back equals the starter apart from rev, updated_at and the order of its lists (undo
    // re-adds the rail and its joints at the end).
    const { after, restored } = undoes(door, batch)
    expect(panels(after)).toHaveLength(1)
    expect(after.boards.some((b) => b.id === 'brd_rail_mid')).toBe(false)
    expect(panels(restored)).toHaveLength(3)
    expect(restored.boards.filter((b) => b.id === 'brd_rail_mid' || b.generated?.from === 'brd_rail_mid')).toHaveLength(2)
  })
})

// The designer's Duplicate (modelStore.duplicateSelected): add_board with explicit ids, so it can be
// undone. A copy of a ruled board is a free board with the source's sizes and place as they stand;
// a copy the rules made is not duplicated.
describe('duplicateOps', () => {
  const door = () => buildStarterPieces().find((p) => p.name === 'Three-panel door')!.doc
  let n = 0
  const ids = () => `brd_dup${String(++n).padStart(7, '0')}`
  const added = (ops: Op[]) => ops.map((o) => (o as Extract<Op, { op: 'add_board' }>).board)

  it('a ruled rail comes out free, with its evaluated size, beside its source', () => {
    const m = door()
    const src = m.boards.find((b) => b.id === 'brd_rail_top')!
    expect(src.place).not.toBeNull() // the rail spans between the stiles
    const { ops, newIds, message } = duplicateOps(m, ['brd_rail_top'], ids)
    expect(message).toBeNull()
    const [copy] = added(ops)
    expect(newIds).toEqual([copy.id])
    expect(copy).toMatchObject({ name: 'Top rail copy', locked: false, place: null, links: {}, generated: null })
    expect(copy.dims).toEqual(src.dims)
    expect(copy.transform.pos).toEqual([src.transform.pos[0] + 2, src.transform.pos[1], src.transform.pos[2] + 2])
    expect(copy.transform.rot).toEqual(src.transform.rot)

    // the server takes it, and the copy stays as it was made: not pulled back onto its source
    const v = validateOps(ops, m)
    expect(v.errors).toEqual([])
    const after = applyOps(m, v.ops)
    expect(after.rule_errors).toEqual([])
    const placed = after.model.boards.find((b) => b.id === copy.id)!
    expect(placed.dims).toEqual(src.dims)
    expect(placed.transform).toEqual(copy.transform)
    expect(after.model.boards.find((b) => b.id === 'brd_rail_top')).toEqual(src)
  })

  it("leaves out a copy the rules made, and duplicates the rest", () => {
    const m = door()
    expect(m.boards.some((b) => b.id === 'brd_rail_mid__1')).toBe(true)
    const { ops, message } = duplicateOps(m, ['brd_rail_mid__1', 'brd_stile_l'], ids)
    expect(added(ops).map((b) => b.name)).toEqual(['Left stile copy'])
    expect(message).toBeNull()
    expect(validateOps(ops, m).errors).toEqual([])
  })

  it('with only copies the rules made selected, makes nothing and says why', () => {
    const { ops, newIds, message } = duplicateOps(door(), ['brd_rail_mid__1', 'brd_panel__2'], ids)
    expect(ops).toEqual([])
    expect(newIds).toEqual([])
    expect(message).toContain('Middle rail 2 is copy 1 of Middle rail')
    expect(message).toContain('Panel 3 is copy 2 of Panel')
    expect(message).toContain('duplicate Middle rail or Panel instead')
  })

  it('a free board is copied as it is', () => {
    const m = model([board('brd_a', { name: 'leg', locked: true, links: { 'dims.t': 'leg_t' } })])
    const [copy] = added(duplicateOps(m, ['brd_a'], ids).ops)
    expect(copy).toMatchObject({ name: 'leg copy', locked: false, place: null, links: { 'dims.t': 'leg_t' }, generated: null })
    expect(copy.transform.pos).toEqual([2, 0, 2])
  })
})
