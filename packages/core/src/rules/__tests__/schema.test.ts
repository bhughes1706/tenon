import { describe, it, expect } from 'vitest'
import {
  AnchorSchema, AxisRuleSchema, PlacementSchema, OpeningSchema, NamedNumberSchema, PieceSchema,
  LinksSchema, HardwareTypeSchema, HardwarePlacementSchema,
  BoardSchema, BoardInputSchema, JointSchema, JointInputSchema, ModelSchema, OpSchema,
  makeEmptyModel, makeOpeningId, makeHardwarePlacementId, makeLibraryId, generateCutlist,
} from '../../index.js'
import type { Model } from '../../index.js'

// The shape of the board in server/src/lib/modelService.test.ts (a v1 document board: none of
// the rules fields are present).
const BOARD_A = {
  id: 'brd_AAAAAAAAAA',
  name: 'stile',
  dims: { l: 30, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
}

const V1_DOC = {
  id: 'mdl_AAAAAAAAAA',
  rev: 3,
  doc_version: 1,
  name: 'Old model',
  units: 'in',
  boards: [BOARD_A],
  joints: [],
  groups: [],
  meta: { notes: '', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
}

const piece = (id = 'piece') => ({ of: id, at: 'min' })

describe('rules schema', () => {
  it('a v1 document parses with rules defaulted', () => {
    const m = ModelSchema.parse(V1_DOC)
    expect(m.doc_version).toBe(1) // never silently upgraded
    expect(m.boards[0].place).toBeNull()
    expect(m.boards[0].links).toEqual({})
    expect(m.boards[0].generated).toBeNull()
    expect(m.boards[0].shape_note).toBeNull()
    expect(m.piece).toBeNull()
    expect(m.openings).toEqual([])
    expect(m.hardware).toEqual([])
  })

  it('placements parse', () => {
    const axes = PlacementSchema.parse({
      kind: 'axes',
      x: { rule: 'at', mine: 'min', to: piece() },
      y: { rule: 'span', from: piece('brd_A'), to: { of: 'brd_B', at: 'max' } },
      z: { rule: 'repeat', count: 3, from: piece(), to: { of: 'piece', at: 'max' } },
    })
    expect(axes.kind === 'axes' && axes.x).toEqual({ rule: 'at', mine: 'min', to: piece(), offset: 0 })
    expect(PlacementSchema.parse({ kind: 'mirror', of: 'brd_AAAAAAAAAA', axis: 'x' }).kind).toBe('mirror')

    const across = { rule: 'at', mine: 'mid', to: { of: 'piece', at: 'mid' }, offset: 0.25 }
    const withAcross = PlacementSchema.parse({ kind: 'fills', opening: 'opn_AAAAAAAAAA', fit: 'groove', across })
    expect(withAcross.kind === 'fills' && withAcross.across).toEqual(across)
    const without = PlacementSchema.parse({ kind: 'fills', opening: 'opn_AAAAAAAAAA', fit: 'groove' })
    expect(without.kind === 'fills' && without.across).toBeUndefined()

    // a board carries one of them, and a rule on one axis cannot be the wrong shape
    expect(BoardSchema.parse({ ...BOARD_A, place: { kind: 'mirror', of: 'brd_B', axis: 'z' } }).place).toEqual({
      kind: 'mirror', of: 'brd_B', axis: 'z', about: null,
    })
    expect(AxisRuleSchema.safeParse({ rule: 'span', from: piece() }).success).toBe(false)
  })

  it('repeat count must be a whole number of at least 1', () => {
    const rule = (count: number) => ({ rule: 'repeat', count, from: piece(), to: { of: 'piece', at: 'max' } })
    expect(AxisRuleSchema.safeParse(rule(1)).success).toBe(true)
    expect(AxisRuleSchema.safeParse(rule(0)).success).toBe(false)
    expect(AxisRuleSchema.safeParse(rule(-2)).success).toBe(false)
    const frac = AxisRuleSchema.safeParse(rule(1.5))
    expect(frac.success).toBe(false)
    // the message teaches what to do
    expect(!frac.success && frac.error.issues[0].message).toMatch(/whole number/)
  })

  it('strict: unknown keys rejected', () => {
    expect(AnchorSchema.safeParse({ of: 'piece', at: 'min', extra: 1 }).success).toBe(false)
    expect(AnchorSchema.safeParse({ of: 'piece', at: 'min' }).success).toBe(true)
    expect(AnchorSchema.safeParse({ of: 'frame', at: 'min' }).success).toBe(false) // not 'piece' or brd_
    expect(PlacementSchema.safeParse({ kind: 'mirror', of: 'brd_A', axis: 'x', oops: true }).success).toBe(false)
    expect(BoardSchema.safeParse({ ...BOARD_A, plac: null }).success).toBe(false)
    expect(ModelSchema.safeParse({ ...V1_DOC, pieces: [] }).success).toBe(false)
  })

  it('openings parse', () => {
    const rect = OpeningSchema.parse({
      id: 'opn_AAAAAAAAAA', name: 'panel', kind: 'rect', plane: 'xy',
      lo: [piece(), piece('brd_R')], hi: [{ of: 'piece', at: 'max' }, { of: 'brd_T', at: 'min' }],
    })
    expect(rect.kind).toBe('rect')
    expect(OpeningSchema.parse({ id: 'opn_BBBBBBBBBB', name: 'gaps', kind: 'repeat_gaps', of: 'brd_M' }).kind).toBe('repeat_gaps')
    expect(OpeningSchema.safeParse({ id: 'brd_x', name: 'bad', kind: 'repeat_gaps', of: 'brd_M' }).success).toBe(false)
  })

  it('numbers carry a group; the piece remembers where it came from', () => {
    const n = NamedNumberSchema.parse({ name: 'stile_w', label: 'Stile width', value: 3.5, group: 'Frame' })
    expect(n.group).toBe('Frame')
    expect(NamedNumberSchema.parse({ name: 'x', label: 'X', value: 1 }).group).toBeUndefined()
    expect(NamedNumberSchema.safeParse({ name: 'Stile W', label: 'Stile width', value: 3.5 }).success).toBe(false)
    expect(NamedNumberSchema.safeParse({ name: 'stile_w', label: '', value: 3.5 }).success).toBe(false)

    const p = PieceSchema.parse({ size: [36, 80, 1.75], numbers: [n], from: { library_id: 'lib_AAAAAAAAAA', name: 'Three-panel door' } })
    expect(p.from).toEqual({ library_id: 'lib_AAAAAAAAAA', name: 'Three-panel door' })
    const bare = PieceSchema.parse({ size: [36, 80, 1.75] })
    expect(bare.numbers).toEqual([])
    expect(bare.from).toBeNull()
    expect(PieceSchema.safeParse({ size: [36, 0, 1.75] }).success).toBe(false)

    expect(LinksSchema.parse({ 'place.x.offset': 'stile_w' })).toEqual({ 'place.x.offset': 'stile_w' })
    expect(LinksSchema.safeParse({ 'place.x.offset': 'Stile W' }).success).toBe(false)
  })

  it('hardware types and placements parse', () => {
    const type = HardwareTypeSchema.parse({ name: 'Pocket hanger', kind: 'pocket_hanger', size: [2, 4, 0.5] })
    expect(type.unit_cost).toBeNull()
    expect(type.supplier).toBeNull()
    const hw = HardwarePlacementSchema.parse({
      id: 'hwp_AAAAAAAAAA', type, on: 'brd_AAAAAAAAAA', face: 'front',
      u: { from: 'min', dist: 3 }, v: { from: 'max', dist: 0 },
    })
    expect(hw.face).toBe('front')
    expect(HardwarePlacementSchema.safeParse({ ...hw, face: 'side' }).success).toBe(false)
    expect(HardwarePlacementSchema.safeParse({ ...hw, u: { from: 'min', dist: -1 } }).success).toBe(false)
    expect(HardwareTypeSchema.safeParse({ ...type, size: [2, 0, 0.5] }).success).toBe(false)
  })

  it('a model carries a piece, openings and hardware', () => {
    const m = ModelSchema.parse({
      ...V1_DOC,
      doc_version: 2,
      piece: { size: [36, 80, 1.75] },
      openings: [{ id: 'opn_AAAAAAAAAA', name: 'gaps', kind: 'repeat_gaps', of: 'brd_AAAAAAAAAA' }],
    })
    expect(m.doc_version).toBe(2)
    expect(m.piece?.numbers).toEqual([])
    expect(m.openings).toHaveLength(1)
  })

  it('makeEmptyModel is a version-3 document with the rules fields empty', () => {
    const m = makeEmptyModel('mdl_AAAAAAAAAA', 'New door')
    expect(m.doc_version).toBe(3)
    expect(m.piece).toBeNull()
    expect(m.openings).toEqual([])
    expect(m.hardware).toEqual([])
    expect(m.blocks).toEqual([])
    expect(ModelSchema.parse(m)).toEqual(m) // already complete: parsing adds nothing
  })

  it('new id helpers use their prefixes', () => {
    expect(makeOpeningId()).toMatch(/^opn_[A-Za-z0-9_-]{10}$/)
    expect(makeHardwarePlacementId()).toMatch(/^hwp_[A-Za-z0-9_-]{10}$/)
    expect(makeLibraryId()).toMatch(/^lib_[A-Za-z0-9_-]{10}$/)
  })
})

describe('generated copies are made by the evaluator, never sent in', () => {
  const stored = { id: 'jnt_AAAAAAAAAA', a: 'brd_A', b: 'brd_B', type: 'butt', params: {} }

  it('a stored joint re-sent as input is accepted', () => {
    const joint = JointSchema.parse({ ...stored, links: { 'params.depth': 'tenon_len' } })
    expect(joint.links).toEqual({ 'params.depth': 'tenon_len' })
    expect(joint.generated).toBeNull()
    const again = JointInputSchema.safeParse(joint)
    expect(again.success).toBe(true)
    expect(again.success && again.data.links).toEqual({ 'params.depth': 'tenon_len' })
    // and as an add_joint op
    expect(OpSchema.safeParse({ op: 'add_joint', joint }).success).toBe(true)
  })

  it('a joint with generated set is refused as input, with a message that says what to do', () => {
    const stored2 = JointSchema.parse({ ...stored, generated: { from: 'jnt_BBBBBBBBBB', index: 1 } })
    expect(stored2.generated).toEqual({ from: 'jnt_BBBBBBBBBB', index: 1 }) // a stored copy is a valid document
    const r = JointInputSchema.safeParse(stored2)
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0].message).toMatch(/generated copies are made by the rules; leave generated out/)
    expect(OpSchema.safeParse({ op: 'add_joint', joint: stored2 }).success).toBe(false)
  })

  it('a board with generated set is refused as add_board input, accepted when stored', () => {
    const copy = { ...BOARD_A, id: 'brd_AAAAAAAAAA__1', generated: { from: 'brd_AAAAAAAAAA', index: 1 } }
    expect(BoardSchema.parse(copy).generated).toEqual({ from: 'brd_AAAAAAAAAA', index: 1 })
    const r = BoardInputSchema.safeParse(copy)
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0].message).toMatch(/generated copies are made by the rules; leave generated out/)
    expect(OpSchema.safeParse({ op: 'add_board', board: copy }).success).toBe(false)
    expect(OpSchema.safeParse({ op: 'add_board', board: BOARD_A }).success).toBe(true)
    // a free board comes back through the input schema untouched, rules fields defaulted
    const free = BoardInputSchema.parse(BOARD_A)
    expect(free.generated).toBeNull()
    expect(free.place).toBeNull()
  })

  it('update_board cannot turn a board into a copy either', () => {
    const op = (generated: unknown) => OpSchema.safeParse({ op: 'update_board', id: 'brd_AAAAAAAAAA', patch: { generated } })
    expect(op({ from: 'brd_BBBBBBBBBB', index: 1 }).success).toBe(false)
    expect(op(null).success).toBe(true)
  })
})

describe('shape note', () => {
  it('shows in the cut list notes', () => {
    const model: Model = {
      ...makeEmptyModel('mdl_AAAAAAAAAA', 'Door'),
      boards: [BoardSchema.parse({ ...BOARD_A, shape_note: 'arched top rail, 1-1/2 in rise' })],
    }
    const result = generateCutlist(model, {
      species: { spc_red_oak: { kind: 'solid', cost_bf: 5.5, common_name: 'Red Oak' } },
      wasteFactorSolid: 0.2,
      wasteFactorSheet: 0.1,
    })
    expect(result.rows[0].notes).toContain('Shaped later: arched top rail, 1-1/2 in rise')
  })

  it('a board without one has no such note', () => {
    const model: Model = { ...makeEmptyModel('mdl_AAAAAAAAAA', 'Door'), boards: [BoardSchema.parse(BOARD_A)] }
    const result = generateCutlist(model, {
      species: { spc_red_oak: { kind: 'solid', cost_bf: 5.5, common_name: 'Red Oak' } },
      wasteFactorSolid: 0.2,
      wasteFactorSheet: 0.1,
    })
    expect(result.rows[0].notes.some((n) => n.startsWith('Shaped later'))).toBe(false)
  })
})
