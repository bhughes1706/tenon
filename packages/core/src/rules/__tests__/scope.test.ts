import { describe, it, expect } from 'vitest'
import {
  BlockSchema,
  NamedNumberSchema,
  applyOps,
  buildStarterPieces,
  evaluateRules,
  invertOps,
  makeEmptyModel,
  resolveNumberRules,
  validateOps,
} from '../../index.js'
import type { Block, Model, NumberExpr, NumberRule, Op, RuleError } from '../../index.js'
import { dropUnused } from '../blocks/split.js'
import { roundTrip } from '../blocks/__tests__/helpers.js'
import { B, P, board, get } from './fixtures.js'

// Task 2 of build 2a: numbers belong to a block. A name is unique within a block; a board's links,
// a joint's, a number's rule and a block's box read their own block's numbers first, then its
// partner's (a pair's second door), then its parents', then the piece's.

type N = { name: string; label: string; value: number; block?: string | null; rule?: NumberRule | null }
const num = (n: N) => NamedNumberSchema.parse({ block: null, ...n })

function piece(numbers: N[], size: [number, number, number] = [36, 30, 0.75]): Model {
  const m = makeEmptyModel('mdl_scope', 'Scope')
  m.piece = { size, numbers: numbers.map(num), from: null }
  return m
}

// A slab block naming one board; its box is the piece's unless `over` gives one.
const slab = (id: string, name: string, part: string, over: Record<string, unknown> = {}): Block =>
  BlockSchema.parse({ id, name, type: 'slab', parts: { slab: part }, ...over })

// A free board whose width follows `link`.
const linked = (id: string, name: string, link = 'stile_w') => board({ id, name, links: { 'dims.w': link } })

const span = (of: string, extend: [NumberExpr, NumberExpr] = [0, 0]) => ({ rule: 'span', from: { of, at: 'min' }, to: { of, at: 'max' }, extend })
const neg = (name: string): NumberExpr => ({ op: 'sub', a: 0, b: { n: name } })
const codes = (errors: RuleError[]) => errors.map((e) => e.code)
const width = (m: Model, id: string) => get(m, id).dims.w

// Two doors side by side, each with its own stile width: Left door's is 2, Right door's 3.
function twoDoors(): Model {
  const m = piece([
    { name: 'stile_w', label: 'Stile width', value: 2, block: 'blk_l' },
    { name: 'stile_w', label: 'Stile width', value: 3, block: 'blk_r' },
  ])
  m.boards.push(linked('brd_l', 'Left board'), linked('brd_r', 'Right board'))
  m.blocks = [slab('blk_l', 'Left door', 'brd_l'), slab('blk_r', 'Right door', 'brd_r')]
  return evaluateRules(m).model
}

const stileOf = (m: Model, block: string) => m.piece!.numbers.find((n) => n.name === 'stile_w' && n.block === block)

describe('numbers belong to a block', () => {
  it('each block reads its own stile width', () => {
    const r = evaluateRules(twoDoors())
    expect(r.errors).toEqual([])
    expect(width(r.model, 'brd_l')).toBe(2)
    expect(width(r.model, 'brd_r')).toBe(3)
  })

  it('a block reads its parents’ numbers', () => {
    const m = piece([{ name: 'ff_overhang', label: 'Face frame overhang', value: 0.25, block: 'blk_ff' }])
    m.boards.push(board({ id: 'brd_ff', name: 'Face frame' }), board({ id: 'brd_door', name: 'Door' }))
    const box = { kind: 'axes', x: span('piece', [neg('ff_overhang'), neg('ff_overhang')]), y: span('piece'), z: span('piece') }
    m.blocks = [slab('blk_ff', 'Face frame', 'brd_ff'), slab('blk_door', 'Door', 'brd_door', { parent: 'blk_ff', box })]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(r.boxes.blk_door).toEqual({ min: [0.25, 0, 0], max: [35.75, 30, 0.75] })

    // A block that doesn't sit in the face frame can't read it.
    m.blocks[1] = { ...m.blocks[1], parent: null }
    const loose = evaluateRules(m)
    expect(codes(loose.errors)).toEqual(['RULE_UNKNOWN_NUMBER'])
    expect(loose.boxes.blk_door).toBeUndefined()
  })

  it('a pair’s second door reads its partner’s numbers', () => {
    const m = piece([
      { name: 'stile_w', label: 'Stile width', value: 2.5, block: 'blk_l' },
      { name: 'stile_w', label: 'Stile width', value: 3, block: 'blk_other' },
    ])
    m.boards.push(linked('brd_l', 'Left stile'), linked('brd_r', 'Right stile'), linked('brd_o', 'Other stile'))
    m.blocks = [
      slab('blk_l', 'Left door', 'brd_l'),
      slab('blk_r', 'Right door', 'brd_r', { shares: 'blk_l' }),
      slab('blk_other', 'Other door', 'brd_o'),
    ]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(width(r.model, 'brd_r')).toBe(2.5)
    expect(width(r.model, 'brd_o')).toBe(3)
  })

  it('the piece’s numbers are read by every block', () => {
    const m = piece([{ name: 'stile_w', label: 'Stile width', value: 1.75 }])
    m.boards.push(linked('brd_l', 'Left'), linked('brd_r', 'Right'), linked('brd_free', 'Free'))
    m.blocks = [slab('blk_l', 'Left door', 'brd_l'), slab('blk_r', 'Right door', 'brd_r')]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(['brd_l', 'brd_r', 'brd_free'].map((id) => width(r.model, id))).toEqual([1.75, 1.75, 1.75])
  })

  it('a free board reads a block’s number by a name only one block has', () => {
    // A stored door: its numbers are its block's, and a board made by hand is in no block.
    const m = piece([{ name: 'stile_w', label: 'Stile width', value: 2.25, block: 'blk_door' }])
    m.boards.push(linked('brd_stile', 'Stile'), linked('brd_extra', 'Extra rail'))
    m.blocks = [slab('blk_door', 'Door', 'brd_stile')]
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    expect(width(r.model, 'brd_extra')).toBe(2.25)
  })

  it('a free board can’t tell two blocks’ numbers apart', () => {
    const m = twoDoors()
    m.boards.push(linked('brd_free', 'Shelf'))
    const r = evaluateRules(m)
    expect(codes(r.errors)).toEqual(['RULE_BAD_LINK'])
    expect(r.errors[0].boards).toEqual(['brd_free'])
    expect(r.errors[0].msg).toContain('Left door')
    expect(r.errors[0].msg).toContain('Right door')
    expect(r.errors[0].msg).toContain('Shelf')
  })

  it('{size: 2} reads the block’s own depth', () => {
    const third: NumberRule = { expr: { op: 'div', a: { size: 2 }, b: 3 }, round: 'near16' }
    const m = piece(
      [
        { name: 'tenon_t', label: 'Tenon thickness', value: 1, block: 'blk_thin', rule: third },
        { name: 'tenon_t', label: 'Tenon thickness', value: 1, rule: third },
        // The box's depth reads a number that follows a rule of its own, stored stale: worked out first.
        { name: 'door_t', label: 'Door thickness', value: 1, block: 'blk_thin', rule: { expr: { op: 'add', a: 0.5, b: 0.25 }, round: 'none' } },
      ],
      [20, 30, 1.75],
    )
    m.boards.push(board({ id: 'brd_thin', name: 'Thin' }))
    const z = { rule: 'at', mine: 'min', to: P('min'), size: { n: 'door_t' } }
    m.blocks = [slab('blk_thin', 'Thin door', 'brd_thin', { box: { kind: 'axes', x: span('piece'), y: span('piece'), z } })]
    const r = resolveNumberRules(m)
    expect(r.errors).toEqual([])
    const tenon = (block: string | null) => r.model.piece!.numbers.find((n) => n.name === 'tenon_t' && n.block === block)!.value
    expect(tenon('blk_thin')).toBe(0.25)
    expect(tenon(null)).toBe(0.5625)
  })

  it('{size: 0} of a block sized by its opening is refused', () => {
    const half: NumberRule = { expr: { op: 'div', a: { size: 0 }, b: 2 }, round: 'none' }
    const m = piece([{ name: 'pull_at', label: 'Pull position', value: 4, block: 'blk_front', rule: half }])
    m.boards.push(
      board({ id: 'brd_a', name: 'Left stile', dims: { l: 30, w: 2, t: 0.75 } }),
      board({ id: 'brd_b', name: 'Right stile', dims: { l: 30, w: 2, t: 0.75 }, transform: { pos: [20, 0, 0], rot: [0, 0, 0] } }),
      board({ id: 'brd_front', name: 'Drawer front' }),
    )
    const x = { rule: 'span', from: B('brd_a', 'max'), to: B('brd_b', 'min'), extend: [0, 0] }
    m.blocks = [slab('blk_front', 'Drawer front', 'brd_front', { box: { kind: 'axes', x, y: span('piece'), z: span('piece') } })]
    const r = resolveNumberRules(m)
    expect(codes(r.errors)).toEqual(['RULE_BAD_RULE'])
    expect(r.errors[0].msg).toBe("Pull position reads Drawer front's width, which follows its opening: type a value instead.")
    expect(r.model.piece!.numbers[0].value).toBe(4) // left as it was
  })
})

describe('set_number and remove_number name the block', () => {
  it('set_number with no block on a name two blocks have is refused', () => {
    const v = validateOps([{ op: 'set_number', name: 'stile_w', value: 3 }], twoDoors())
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual(['ops[0] (set_number): Stile width is in Left door and Right door: give the block (blk_…) of the one to change.'])
  })

  it('a refusal names a number’s block where two blocks hold its label', () => {
    const v = validateOps([{ op: 'set_number', name: 'stile_w', block: 'blk_l', value: -1 }], twoDoors())
    expect(v.ok).toBe(false)
    expect(v.errors).toHaveLength(1)
    expect(v.errors[0]).toMatch(/^RULE_BAD_LINK: Stile width \(Left door, stile_w\) is /)
    expect(v.errors[0]).toMatch(/Set Stile width \(Left door\) to more than 0\.$/)
  })

  it('set_number with a block changes that block’s number only', () => {
    const m = twoDoors()
    const v = validateOps([{ op: 'set_number', name: 'stile_w', block: 'blk_l', value: 4 }], m)
    expect(v.errors).toEqual([])
    const after = applyOps(m, v.ops).model
    expect(width(after, 'brd_l')).toBe(4)
    expect(width(after, 'brd_r')).toBe(3)
    expect(after.piece!.numbers.filter((n) => n.name === 'stile_w')).toHaveLength(2)
    expect(stileOf(after, 'blk_r')!.value).toBe(3)

    // A block with no number of that name gets its own; the piece's null makes one for the piece.
    const own = validateOps([{ op: 'set_number', name: 'stile_w', block: null, value: 1, label: 'Stile width' }], m)
    expect(own.errors).toEqual([])
    expect(applyOps(m, own.ops).model.piece!.numbers.filter((n) => n.name === 'stile_w').map((n) => n.block)).toEqual(['blk_l', 'blk_r', null])
  })

  it('remove_number with a block', () => {
    const m = twoDoors()
    expect(validateOps([{ op: 'remove_number', name: 'stile_w' }], m).errors).toEqual([
      'ops[0] (remove_number): Stile width is in Left door and Right door: give the block (blk_…) of the one to remove.',
    ])
    // Still read by Right board: refused, naming only the board that reads that block's number.
    const inUse = validateOps([{ op: 'remove_number', name: 'stile_w', block: 'blk_r' }], m)
    expect(inUse.errors).toHaveLength(1)
    expect(inUse.errors[0]).toMatch(/Right board \(dims\.w\)/)
    expect(inUse.errors[0]).not.toMatch(/Left board/)

    const ops: Op[] = [
      { op: 'set_links', target: 'brd_r', links: { 'dims.w': null } },
      { op: 'remove_number', name: 'stile_w', block: 'blk_r' },
    ]
    const v = validateOps(ops, m)
    expect(v.errors).toEqual([])
    const after = applyOps(m, v.ops).model
    expect(after.piece!.numbers.map((n) => [n.name, n.block])).toEqual([['stile_w', 'blk_l']])
    expect(width(after, 'brd_l')).toBe(2)
  })

  it('undo restores the right block’s number', () => {
    const m = twoDoors()
    const set: Op[] = [{ op: 'set_number', name: 'stile_w', block: 'blk_r', value: 5 }]
    expect(invertOps(set, m)).toEqual([{ op: 'set_number', name: 'stile_w', block: 'blk_r', value: 3 }])
    expect(stileOf(roundTrip(m, set), 'blk_r')!.value).toBe(5)

    const remove: Op[] = [
      { op: 'set_links', target: 'brd_r', links: { 'dims.w': null } },
      { op: 'remove_number', name: 'stile_w', block: 'blk_r' },
    ]
    const inverse = invertOps(remove, m)
    expect(inverse[0]).toEqual({ op: 'set_number', name: 'stile_w', block: 'blk_r', value: 3, label: 'Stile width' })
    expect(stileOf(roundTrip(m, remove), 'blk_r')).toBeUndefined()

    const made: Op[] = [{ op: 'set_number', name: 'stile_w', block: null, value: 1, label: 'Stile width' }]
    expect(invertOps(made, m)).toEqual([{ op: 'remove_number', name: 'stile_w', block: null }])
    roundTrip(m, made)
  })

  it('a door’s numbers work as before with no block given', () => {
    const shaker = buildStarterPieces().find((p) => p.key === 'shaker')!.doc
    expect(shaker.piece!.numbers.find((n) => n.name === 'stile_w')!.block).toMatch(/^blk_/)
    const v = validateOps([{ op: 'set_number', name: 'stile_w', value: 3 }], shaker)
    expect(v.errors).toEqual([])
    const after = applyOps(shaker, v.ops).model
    const stiles = after.boards.filter((b) => /stile/i.test(b.name))
    expect(stiles.map((b) => b.dims.w)).toEqual([3, 3])
    expect(invertOps(v.ops, shaker)).toEqual([{ op: 'set_number', name: 'stile_w', block: shaker.blocks[0].id, value: 2.25 }])
  })
})

describe('what still reads a number', () => {
  it('a negated link’s number counts as read', () => {
    const m = piece([{ name: 'div_w_1', label: 'Mullion width', value: 1.5, block: 'blk_door' }])
    const at = { rule: 'at', mine: 'min', to: P('min'), offset: 0 }
    m.boards.push(
      board({ id: 'brd_door', name: 'Door' }),
      board({ id: 'brd_kick', name: 'Kick', place: { kind: 'axes', x: at, y: at, z: at }, links: { 'place.x.offset': '-div_w_1' } }),
    )
    m.blocks = [slab('blk_door', 'Door', 'brd_door')]
    expect(dropUnused(m, 'blk_door', [], ['div_w_1'], 0)).toEqual([])

    // A refusal names the number a negated link follows, not '-div_w_1'.
    const moved = { kind: 'axes', x: { ...at, offset: 2 }, y: at, z: at }
    const v = validateOps([{ op: 'update_board', id: 'brd_kick', patch: { place: moved } }], evaluateRules(m).model)
    expect(v.errors).toHaveLength(1)
    expect(v.errors[0]).toContain(
      'follows the negative of Mullion width (div_w_1); change it with set_number {"name": "div_w_1", "value": …} instead',
    )
  })
})
