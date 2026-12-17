import { describe, it, expect } from 'vitest'
import {
  BlockSchema,
  NamedNumberSchema,
  OpeningSchema,
  SHOP_DEFAULTS,
  applyOps,
  blockBoxes,
  boxesOf,
  boxSizeFromNumbers,
  evaluateRules,
  makeEmptyModel,
  makeFrameDoorOps,
  resolveOpenings,
  seqIds,
  validateOps,
  worldAABB,
} from '../../index.js'
import type { Block, Model, NumberExpr, RuleError } from '../../index.js'
import { shakerSpec } from '../starters/shakerCabinetDoor.js'
import { B, P, board, get } from './fixtures.js'

// Task 1 of build 2a: a block's own box, measured from the piece, another block or an opening, and
// the anchors that read it. The piece is the B18 base cabinet's (plan D4): 18 × 34½ × 24, with the
// case's numbers.

const NUMBERS = [
  { name: 'ff_overhang', label: 'Face frame overhang', value: 0.25 },
  { name: 'ff_t', label: 'Face frame thickness', value: 0.75 },
  { name: 'base_h', label: 'Base height', value: 4 },
  { name: 'base_setback', label: 'Toe-kick depth', value: 3 },
]

function cabinet(): Model {
  const m = makeEmptyModel('mdl_cab', 'Cabinet')
  m.piece = { size: [18, 34.5, 24], numbers: NUMBERS.map((n) => NamedNumberSchema.parse(n)), from: null }
  return m
}

const neg = (name: string): NumberExpr => ({ op: 'sub', a: 0, b: { n: name } })
const span = (of: string, extend: [NumberExpr, NumberExpr] = [0, 0], from = 'min', to = 'max') => ({
  rule: 'span',
  from: { of, at: from },
  to: { of, at: to },
  extend,
})
const atMin = (to: { of: string; at: string }) => ({ rule: 'at', mine: 'min', to })

// A block with its own box; its type and parts don't matter to the box.
const block = (id: string, name: string, box: Record<string, unknown>): Block =>
  BlockSchema.parse({ id, name, type: 'slab', box, parts: { slab: 'brd_none' } })

// Plan D4: the case is the piece, in by the face frame's overhang at each side and its thickness at
// the front; the face frame is the case grown by the overhang, raised by the base, on its front.
const CASE = block('blk_case', 'Case', {
  kind: 'axes',
  x: span('piece', [neg('ff_overhang'), neg('ff_overhang')]),
  y: span('piece'),
  z: span('piece', [0, neg('ff_t')]),
})
const FACE_FRAME = block('blk_ff', 'Face frame', {
  kind: 'axes',
  x: span('blk_case', [{ n: 'ff_overhang' }, { n: 'ff_overhang' }]),
  y: span('blk_case', [neg('base_h'), 0]),
  z: { rule: 'at', mine: 'min', to: B('blk_case', 'max'), size: { n: 'ff_t' } },
})
const WHOLE = block('blk_door', 'Door', { kind: 'piece' })

// A board placed on each axis by `place` (the piece's min edge where left out).
const placed = (id: string, name: string, dims: { l: number; w: number; t: number }, place: Record<string, unknown>) =>
  board({ id, name, dims, place: { kind: 'axes', x: atMin(P('min')), y: atMin(P('min')), z: atMin(P('min')), ...place } })

const extent = (m: Model, id: string, i: 0 | 1 | 2): [number, number] => {
  const box = worldAABB(get(m, id))
  return [box.min[i], box.max[i]]
}
const codes = (errors: RuleError[]) => errors.map((e) => e.code)

// The Shaker cabinet door on its own, 15 × 30 × ¾ with 2¼″ stiles: its opening runs x 2¼–12¾.
function shaker(): { m: Model; opening: string } {
  const m = applyOps(makeEmptyModel('mdl_s', 'S'), makeFrameDoorOps(shakerSpec('S', [15, 30, 0.75]), SHOP_DEFAULTS, seqIds('s'))).model
  return { m, opening: m.openings[0].id }
}

// A block in the Shaker door's opening, from its left edge to its middle, ½″ past the left edge and
// 1/16″ short of the middle.
const inOpening = (opening: string, z: Record<string, unknown> = span('piece')) =>
  block('blk_inner', 'Inner', {
    kind: 'axes',
    x: { rule: 'span', from: { of: opening, at: 'min' }, to: { of: opening, at: 'mid' }, extend: [0.5, -0.0625] },
    y: span(opening),
    z,
  })

// The drawer box of the longest-slide tests: against the piece's front, its room running back to the
// Back's front face, 1″ kept clear.
const SLIDES = [10, 12, 14, 16, 18, 20, 22, 24]
function drawer(backT: number, lengths: number[]): Model {
  const m = cabinet()
  m.boards.push(placed('brd_back', 'Back', { l: 17, w: 30, t: backT }, {}))
  m.blocks = [
    block('blk_box', 'Drawer box', {
      kind: 'axes',
      x: span('piece'),
      y: span('piece'),
      z: { rule: 'longest', mine: 'max', to: P('max'), room_to: B('brd_back', 'max'), clear: 1, lengths },
    }),
  ]
  return m
}

describe('a block’s own box', () => {
  it('a stored block and a stored mirror read as before', () => {
    const stored = BlockSchema.parse({ id: 'blk_door', type: 'slab', name: 'Door', parts: { slab: 'brd_door' } })
    expect(stored).toMatchObject({ box: { kind: 'piece' }, parent: null, shares: null })
    const mirror = board({ id: 'brd_r', name: 'Right stile', place: { kind: 'mirror', of: 'brd_l', axis: 'x' } })
    expect(mirror.place).toEqual({ kind: 'mirror', of: 'brd_l', axis: 'x', about: null })
  })

  it('a block measured from the piece by numbers', () => {
    const m = cabinet()
    m.blocks = [CASE]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(r.boxes.blk_case).toEqual({ min: [0.25, 0, 0], max: [17.75, 34.5, 23.25] })
    expect(r.explain.blk_case.x).toMatchObject({ rule: 'span', value: 17.5 })
    expect(r.explain.blk_case.x!.terms).toEqual([
      { kind: 'piece', axis: 'x', at: 'min', value: 0 },
      { kind: 'piece', axis: 'x', at: 'max', value: 18 },
      { kind: 'expr', text: '0″ − face frame overhang', value: -0.25 },
      { kind: 'expr', text: '0″ − face frame overhang', value: -0.25 },
    ])
  })

  it('a board against a block reads the block’s own box', () => {
    const m = cabinet()
    m.blocks = [CASE, WHOLE]
    m.boards.push(
      placed('brd_side', 'Left side', { l: 0.75, w: 30, t: 20 }, { x: atMin(B('blk_case', 'min')) }),
      placed('brd_free', 'Shelf', { l: 0.75, w: 30, t: 20 }, { x: atMin(B('blk_door', 'min')) }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(extent(r.model, 'brd_side', 0)).toEqual([0.25, 1])
    expect(r.explain.brd_side.x!.terms[0]).toEqual({ kind: 'block', block: 'blk_case', axis: 'x', at: 'min', value: 0.25 })
    // a block whose box is the piece's reads the piece, exactly as before
    expect(extent(r.model, 'brd_free', 0)).toEqual([0, 0.75])
    expect(r.explain.brd_free.x!.terms[0]).toEqual({ kind: 'piece', axis: 'x', at: 'min', value: 0 })
  })

  it('a block measured from another block', () => {
    const m = cabinet()
    m.blocks = [FACE_FRAME, CASE] // listed before the block it is measured from
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(r.boxes.blk_ff).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })
    expect(r.explain.blk_ff.z).toMatchObject({ rule: 'at', value: 23.25 })
  })

  it('an opening is an anchor, and so is its middle', () => {
    const { m, opening } = shaker()
    m.blocks.push(inOpening(opening))
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(r.boxes.blk_inner.min[0]).toBeCloseTo(1.75, 9)
    expect(r.boxes.blk_inner.max[0]).toBeCloseTo(7.4375, 9)
    expect(r.boxes.blk_inner.min[1]).toBeCloseTo(2.75, 9)
    expect(r.boxes.blk_inner.max[1]).toBeCloseTo(27.75, 9)
    expect(r.explain.blk_inner.x!.terms[1]).toEqual({ kind: 'opening', opening, axis: 'x', at: 'mid', value: 7.5 })
  })

  it('an opening has no depth', () => {
    const { m, opening } = shaker()
    m.blocks.push(inOpening(opening, span(opening)))
    const r = evaluateRules(m)
    expect(codes(r.errors)).toEqual(['RULE_UNKNOWN_ANCHOR'])
    expect(r.errors[0].msg).toContain('an opening has no depth')
    expect(r.errors[0].msg).toContain('Inner')
    expect(r.errors[0].blocks).toEqual(['blk_inner'])
    expect(r.boxes.blk_inner).toBeUndefined()
  })

  it('blocks and boards evaluate in the order they depend on each other', () => {
    const { m, opening } = shaker()
    m.blocks.push(inOpening(opening))
    m.boards.unshift(placed('brd_pull', 'Pull block', { l: 1, w: 1, t: 1 }, { x: atMin(B('blk_inner', 'min')) }))
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(extent(r.model, 'brd_pull', 0)[0]).toBeCloseTo(1.75, 9)
  })

  it('a board against an opening depends on what bounds it', () => {
    const { m, opening } = shaker()
    m.boards.unshift(placed('brd_pull', 'Pull block', { l: 1, w: 1, t: 1 }, { x: atMin({ of: opening, at: 'mid' }) }))
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(extent(r.model, 'brd_pull', 0)).toEqual([7.5, 8.5])
  })

  it('a cycle through a block is refused', () => {
    const m = cabinet()
    m.blocks = [block('blk_bay', 'Bay', { kind: 'axes', x: span('brd_post'), y: span('piece'), z: span('piece') })]
    m.boards.push(placed('brd_post', 'Post', { l: 1, w: 30, t: 20 }, { x: atMin(B('blk_bay', 'min')) }))
    const r = evaluateRules(m)
    const cycle = r.errors.find((e) => e.code === 'RULE_CYCLE')
    expect(cycle?.msg).toContain('Bay')
    expect(cycle?.msg).toContain('Post')
    expect(cycle?.boards).toEqual(['brd_post'])
    expect(cycle?.blocks).toEqual(['blk_bay'])
    expect(r.boxes.blk_bay).toBeUndefined()
  })

  it('mirror about a block', () => {
    const m = cabinet()
    m.blocks = [CASE]
    m.boards.push(
      placed('brd_l', 'Left side', { l: 0.75, w: 30, t: 20 }, { x: atMin(B('blk_case', 'min')) }),
      board({ id: 'brd_r', name: 'Right side', dims: { l: 0.75, w: 30, t: 20 }, place: { kind: 'mirror', of: 'brd_l', axis: 'x', about: 'blk_case' } }),
      placed('brd_back', 'Back', { l: 10, w: 10, t: 0.75 }, { z: atMin(B('blk_case', 'min')) }),
      board({ id: 'brd_front', name: 'Front', dims: { l: 10, w: 10, t: 0.75 }, place: { kind: 'mirror', of: 'brd_back', axis: 'z', about: 'blk_case' } }),
      board({ id: 'brd_far', name: 'Far', dims: { l: 10, w: 10, t: 0.75 }, place: { kind: 'mirror', of: 'brd_back', axis: 'z' } }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(extent(r.model, 'brd_l', 0)).toEqual([0.25, 1])
    expect(extent(r.model, 'brd_r', 0)).toEqual([17, 17.75])
    expect(extent(r.model, 'brd_front', 2)).toEqual([22.5, 23.25])
    // with `about` null it mirrors about the piece, as before
    expect(extent(r.model, 'brd_far', 2)).toEqual([23.25, 24])
  })

  it('the longest length that fits', () => {
    const r = evaluateRules(drawer(0.25, SLIDES))
    expect(r.errors).toEqual([])
    expect(r.boxes.blk_box.min[2]).toBe(2)
    expect(r.boxes.blk_box.max[2]).toBe(24)
    expect(r.explain.blk_box.z).toMatchObject({ rule: 'longest', value: 22 })
    expect(r.explain.blk_box.z!.terms[3]).toEqual({ kind: 'lengths', lengths: SLIDES, room: 22.75, value: 22 })

    const whole = evaluateRules(drawer(0.25, []))
    expect(whole.errors).toEqual([])
    expect(whole.boxes.blk_box.max[2] - whole.boxes.blk_box.min[2]).toBe(22.75)
  })

  it('no length fits, in words', () => {
    const r = evaluateRules(drawer(15, SLIDES))
    expect(codes(r.errors)).toEqual(['RULE_NO_LENGTH_FITS'])
    expect(r.errors[0].msg).toBe(
      'Drawer box has no length that fits: 8″ of room once 1″ is kept clear, and the shortest is 10″. ' +
        'Make the cabinet deeper or pick a shorter slide.',
    )
    expect(r.errors[0].blocks).toEqual(['blk_box'])
    expect(r.boxes.blk_box).toBeUndefined()
  })

  it('a box with no room is refused', () => {
    const { m, opening } = shaker()
    m.piece!.numbers = m.piece!.numbers.map((n) => (n.name === 'stile_w' ? { ...n, value: 7 } : n)) // a 1″ opening
    m.blocks.push(
      block('blk_inner', 'Inner', { kind: 'axes', x: span(opening, [-0.5, -0.5]), y: span(opening), z: span('piece') }),
    )
    m.boards.push(placed('brd_pull', 'Pull block', { l: 1, w: 1, t: 1 }, { x: atMin(B('blk_inner', 'min')) }))
    const r = evaluateRules(m)
    expect(codes(r.errors)).toEqual(['RULE_BOX_TOO_SMALL'])
    expect(r.errors[0].msg).toContain('would be 0″ wide')
    expect(r.errors[0].msg).toMatch(/^Inner has no room/)
    // what depends on it waits, and nothing is left NaN
    expect(get(r.model, 'brd_pull').transform.pos).toEqual([0, 0, 0])
    for (const b of r.model.boards) for (const v of [...b.transform.pos, b.dims.l, b.dims.w, b.dims.t]) expect(Number.isFinite(v)).toBe(true)
  })

  it('a negated link follows the number’s negative', () => {
    const m = cabinet()
    m.boards.push(
      board({
        id: 'brd_kick',
        name: 'Toe kick',
        dims: { l: 17, w: 4, t: 0.75 },
        place: { kind: 'axes', x: atMin(P('min')), y: atMin(P('min')), z: { rule: 'at', mine: 'max', to: P('max') } },
        links: { 'place.z.offset': '-base_setback' },
      }),
    )
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(extent(r.model, 'brd_kick', 2)[1]).toBe(21)
    expect(r.explain.brd_kick.z!.terms[1]).toEqual({ kind: 'number', name: 'base_setback', value: -3 })

    const set = validateOps([{ op: 'set_links', target: 'brd_kick', links: { 'place.z.offset': '-base_setback' } }], m)
    expect(set.errors).toEqual([])
    const unknown = validateOps([{ op: 'set_links', target: 'brd_kick', links: { 'place.z.offset': '-setback' } }], m)
    expect(unknown.ok).toBe(false)
    expect(unknown.errors.join(' ')).toContain('no number named setback')
    const inUse = validateOps([{ op: 'remove_number', name: 'base_setback' }], m)
    expect(inUse.ok).toBe(false)
  })

  it('blockBoxes of an evaluated model gives the evaluator’s boxes', () => {
    const m = cabinet()
    m.blocks = [FACE_FRAME, CASE, WHOLE]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(r.boxes.blk_door).toEqual({ min: [0, 0, 0], max: [18, 34.5, 24] })
    expect(blockBoxes(r.model)).toEqual(new Map(Object.entries(r.boxes)))
    expect([...blockBoxes(r.model).keys()]).toEqual(['blk_ff', 'blk_case', 'blk_door'])
  })

  it('blockBoxes gives no box the evaluator refused, nor an opening bounded by one', () => {
    // The Bay is measured from the Post; an opening runs across the Bay. The Post is left where it
    // stood (x 4½–5½) when the evaluator stops it.
    const bay = (post: Record<string, unknown>, links: Record<string, string> = {}): Model => {
      const m = cabinet()
      m.blocks = [block('blk_bay', 'Bay', { kind: 'axes', x: span('brd_post'), y: span('piece'), z: span('piece') }), WHOLE]
      const b = placed('brd_post', 'Post', { l: 1, w: 30, t: 20 }, post)
      b.transform.pos = [5, 15, 10]
      b.links = links
      m.boards.push(b)
      m.openings = [
        OpeningSchema.parse({
          id: 'opn_bay',
          name: 'Bay opening',
          kind: 'rect',
          plane: 'xy',
          lo: [B('blk_bay', 'min'), P('min')],
          hi: [B('blk_bay', 'max'), P('max')],
        }),
      ]
      return m
    }
    const agree = (m: Model, code: string) => {
      const r = evaluateRules(m)
      expect(codes(r.errors)).toContain(code)
      expect(r.boxes.blk_bay).toBeUndefined()
      expect(blockBoxes(r.model)).toEqual(new Map(Object.entries(r.boxes)))
      expect([...blockBoxes(r.model).keys()]).toEqual(['blk_door'])
      expect(resolveOpenings(r.model, boxesOf(r.model)).openings).toEqual([])
    }
    // a cycle: the Post is set against the Bay it measures
    agree(bay({ x: atMin(B('blk_bay', 'min')) }), 'RULE_CYCLE')
    // a failed link: the Post's length follows a number the piece lacks
    agree(bay({}, { 'dims.l': 'post_w' }), 'RULE_UNKNOWN_NUMBER')
    // with nothing refused, the opening is the Bay's
    const ok = evaluateRules(bay({}))
    expect(ok.errors).toEqual([])
    expect(resolveOpenings(ok.model, boxesOf(ok.model)).openings).toEqual([
      { id: 'opn_bay', index: 0, plane: 'xy', min: [0, 0], max: [1, 34.5] },
    ])
  })

  it('a box’s size from the numbers alone, NaN where it needs a board’s place', () => {
    const m = cabinet()
    m.blocks = [CASE, FACE_FRAME, WHOLE]
    expect(boxSizeFromNumbers(m, 'blk_case', 0)).toBe(17.5)
    expect(boxSizeFromNumbers(m, 'blk_ff', 0)).toBe(18)
    expect(boxSizeFromNumbers(m, 'blk_ff', 1)).toBe(30.5)
    expect(boxSizeFromNumbers(m, 'blk_ff', 2)).toBe(0.75)
    expect(boxSizeFromNumbers(m, 'blk_door', 1)).toBe(34.5)
    const { m: door, opening } = shaker()
    door.blocks.push(inOpening(opening))
    expect(boxSizeFromNumbers(door, 'blk_inner', 0)).toBeNaN()
    expect(boxSizeFromNumbers(door, 'blk_inner', 2)).toBe(0.75)
  })
})

describe('refusals for what a box or an anchor names', () => {
  const side = (place: Record<string, unknown>) =>
    placed('brd_side', 'Left side', { l: 0.75, w: 30, t: 20 }, place)

  it('an anchor naming a block or an opening the piece lacks', () => {
    const m = cabinet()
    const toBlock = validateOps([{ op: 'add_board', board: side({ x: atMin(B('blk_nope', 'min')) }) }], m)
    expect(toBlock.ok).toBe(false)
    expect(toBlock.errors.join(' ')).toContain("block 'blk_nope' does not exist")
    const toOpening = validateOps([{ op: 'add_board', board: side({ x: atMin(B('opn_nope', 'min')) }) }], m)
    expect(toOpening.ok).toBe(false)
    expect(toOpening.errors.join(' ')).toContain("opening 'opn_nope' does not exist")
  })

  it('a mirror about something that isn’t a block', () => {
    const m = cabinet()
    m.boards.push(side({}))
    const mirror = board({ id: 'brd_r', name: 'Right side', dims: { l: 0.75, w: 30, t: 20 }, place: { kind: 'mirror', of: 'brd_side', axis: 'x', about: 'blk_nope' } })
    const r = validateOps([{ op: 'add_board', board: mirror }], m)
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toContain("block 'blk_nope' does not exist")
  })

  it('a box set against what the piece lacks, or reading a number it lacks', () => {
    const m = cabinet()
    m.boards.push(placed('brd_none', 'Slab', { l: 1, w: 1, t: 1 }, {}))
    const lacking = block('blk_case', 'Case', {
      kind: 'axes',
      x: span('brd_nope'),
      y: span('opn_nope'),
      z: { rule: 'at', mine: 'min', to: P('min'), size: { n: 'case_d' } },
    })
    const r = validateOps([{ op: 'set_block', block: lacking }], m)
    expect(r.ok).toBe(false)
    const words = r.errors.join(' ')
    expect(words).toContain('brd_nope')
    expect(words).toContain('opn_nope')
    expect(words).toContain('case_d')
    expect(validateOps([{ op: 'set_block', block: CASE }], m).errors).toEqual([])
  })
})
