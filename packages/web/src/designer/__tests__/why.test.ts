import { describe, it, expect } from 'vitest'
import { divideLayout, evaluateRules, fitPanel, makeEmptyModel, removeSplit, seqIds, setSectionFill, setSplitCount, setSplitSpacing, SHOP_DEFAULTS } from '@tenon/core'
import type { Board, CutlistSpecies, Model, Spacing } from '@tenon/core'
import { readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { jointKindOps, midRailsOps, numberOps, throughOps } from '../model/doorOps.js'
import { r32 } from '../model/inches.js'
import { bearingWhy, haunchWhy, railLengthWhy, ruleNotes, sourceLine, whyForAxis } from '../model/why.js'
import type { Tok, Why } from '../model/why.js'
import { change, starter } from './fixtures.js'

const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

// The why trees (digest §2.5): the arithmetic behind a size that follows, built from the
// engine's explain, on the three-panel door (42 × 80 × 1 3/4, stiles 5, top rail 5, bottom
// rail 10, two 5″ middle rails, tenons 3″, groove 1/2″).

const OAK: CutlistSpecies = { kind: 'solid', cost_bf: 6.5, common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 }

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const board = (m: Model, id: string): Board => must(m.boards.find((b) => b.id === id))

// A model with what the screen holds for it: the evaluated model, its explain and its door.
const read = (m: Model): { model: Model; explain: ReturnType<typeof evaluateRules>['explain']; door: Door } => ({
  model: m,
  explain: evaluateRules(m).explain,
  door: must(readDoor(m)),
})

// Tokens in a form a test can spell out: a number as { v, kind, label, key?, unit }, an operator
// as its sign.
type Brief = string | { v: number; kind: string; label: string; key?: string; unit: string }
const brief = (toks: Tok[]): Brief[] =>
  toks.map((t) =>
    t.t === 'op' ? t.s : { v: t.v, kind: t.kind, label: t.label, ...(t.key !== undefined ? { key: t.key } : {}), unit: t.unit },
  )
const Y = (v: number, label: string, key: string, unit = 'in'): Brief => ({ v, kind: 'yours', label, key, unit })
const F = (v: number, label: string, unit = 'in'): Brief => ({ v, kind: 'follows', label, unit })
const C = (v: number, label = '', unit = 'n'): Brief => ({ v, kind: 'const', label, unit })
// Tokens with their values to 1e-6, for trees whose numbers are thirds.
const near = (b: Brief[]): Brief[] => b.map((t) => (typeof t === 'string' ? t : { ...t, v: Math.round(t.v * 1e6) / 1e6 }))

// The k-th number token of a tree.
const numTok = (w: Why, k: number): Extract<Tok, { t: 'num' }> => {
  const nums = w.tokens.filter((t): t is Extract<Tok, { t: 'num' }> => t.t === 'num')
  return must(nums[k])
}
const drill = (w: Why, k: number): Why => must(numTok(w, k).why)

// The tokens worked out with the usual precedence (× and ÷ before + and −), for checking a
// tree against its result.
function evaluate(tokens: Tok[]): number {
  let i = 0
  const factor = (): number => {
    const t = tokens[i++]
    if (t.t === 'op' && t.s === '(') {
      const v = sum()
      i++ // ')'
      return v
    }
    if (t.t === 'op' && t.s === '−') return -factor()
    return t.t === 'num' ? t.v : NaN
  }
  const product = (): number => {
    let v = factor()
    for (let t = tokens[i]; t && t.t === 'op' && (t.s === '×' || t.s === '÷'); t = tokens[i]) {
      i++
      const r = factor()
      v = t.s === '×' ? v * r : v / r
    }
    return v
  }
  const sum = (): number => {
    let v = product()
    for (let t = tokens[i]; t && t.t === 'op' && (t.s === '+' || t.s === '−'); t = tokens[i]) {
      i++
      const r = product()
      v = t.s === '+' ? v + r : v - r
    }
    return v
  }
  return sum()
}

// A tree of only + and −, each term rounded to 1/32″ as the screen shows it; null otherwise.
function shownSum(tokens: Tok[]): number | null {
  let total = 0
  let sign = 1
  for (const t of tokens) {
    if (t.t === 'op') {
      if (t.s !== '+' && t.s !== '−') return null
      sign = t.s === '+' ? 1 : -1
    } else {
      total += sign * r32(t.v)
      sign = 1
    }
  }
  return total
}

const STUB = 'stub tenon, as deep as the groove'
const THROUGH = 'through tenon, the stile width'

describe('railLengthWhy', () => {
  const m = starter('Three-panel door')
  const { model, explain, door } = read(m)
  const between = [Y(42, 'door width', 'size.0'), '−', Y(5, 'stile', 'stile_w'), '−', Y(5, 'stile', 'stile_w')]

  it('the top rail: between the stiles, and a tenon at each end', () => {
    const w = railLengthWhy(model, explain, door, 'brd_three_panel_3')
    expect(w.title).toBe('Top rail length')
    expect(w.result).toBe(38)
    expect(w.unit).toBe('in')
    expect(brief(w.tokens)).toEqual([F(32, 'between the stiles'), '+', Y(3, 'tenon', 'tenon_len'), '+', Y(3, 'tenon', 'tenon_len')])
    const b = drill(w, 0)
    expect(b.title).toBe('Between the stiles')
    expect(b.result).toBe(32)
    expect(brief(b.tokens)).toEqual(between)
  })

  it('the bottom rail has double tenons', () => {
    const w = railLengthWhy(model, explain, door, 'brd_three_panel_4')
    expect(w.title).toBe('Bottom rail length')
    expect(w.result).toBe(38)
    expect(brief(w.tokens)).toEqual([
      F(32, 'between the stiles'),
      '+',
      Y(3, 'double tenons', 'tenon_len'),
      '+',
      Y(3, 'double tenons', 'tenon_len'),
    ])
  })

  it('every middle rail is titled "Middle rail length"', () => {
    for (const id of ['brd_three_panel_6', 'brd_three_panel_7']) {
      const w = railLengthWhy(model, explain, door, id)
      expect(w.title).toBe('Middle rail length')
      expect(w.result).toBe(38)
      expect(brief(w.tokens)).toEqual([F(32, 'between the stiles'), '+', Y(3, 'tenon', 'tenon_len'), '+', Y(3, 'tenon', 'tenon_len')])
      expect(brief(drill(w, 0).tokens)).toEqual(between)
    }
  })

  it('a stub tenon is as deep as the groove, at both ends', () => {
    const stubbed = read(change(m, jointKindOps(m, door, 'top', 'stub')))
    const w = railLengthWhy(stubbed.model, stubbed.explain, stubbed.door, 'brd_three_panel_3')
    expect(w.result).toBe(33)
    expect(brief(w.tokens)).toEqual([F(32, 'between the stiles'), '+', Y(0.5, STUB, 'groove_d'), '+', Y(0.5, STUB, 'groove_d')])
  })

  it('a through tenon is the stile width, and drills to it', () => {
    const through = read(change(m, throughOps(m, door, true)))
    for (const id of ['brd_three_panel_3', 'brd_three_panel_4']) {
      const w = railLengthWhy(through.model, through.explain, through.door, id)
      expect(w.result).toBe(42)
      expect(brief(w.tokens)).toEqual([F(32, 'between the stiles'), '+', F(5, THROUGH), '+', F(5, THROUGH)])
      for (const k of [1, 2]) {
        const t = drill(w, k)
        expect(t.title).toBe('Through tenon length')
        expect(t.result).toBe(5)
        expect(brief(t.tokens)).toEqual([Y(5, 'stile width', 'stile_w')])
      }
    }
  })

  it('a loose tenon and a butt joint add nothing: square ends', () => {
    const loose = read(change(m, jointKindOps(m, door, 'top', 'loose')))
    const lw = railLengthWhy(loose.model, loose.explain, loose.door, 'brd_three_panel_3')
    expect(lw.result).toBe(32)
    expect(brief(lw.tokens)).toEqual([
      F(32, 'between the stiles'),
      '+',
      C(0, 'loose tenon, square end', 'in'),
      '+',
      C(0, 'loose tenon, square end', 'in'),
    ])
    const butt = read(change(m, jointKindOps(m, door, 'top', 'butt')))
    const bw = railLengthWhy(butt.model, butt.explain, butt.door, 'brd_three_panel_3')
    expect(bw.result).toBe(32)
    expect(brief(bw.tokens)).toEqual([F(32, 'between the stiles'), '+', C(0, 'butt joint', 'in'), '+', C(0, 'butt joint', 'in')])
  })

  it("a tenon's length is each joint's own: an unlinked right end is not tenon_len's", () => {
    // the right joint keeps its 3″ depth but no longer follows tenon_len
    const unlinked = read(change(m, [{ op: 'set_links', target: 'jnt_three_panel_2', links: { 'params.depth': null } }]))
    expect(unlinked.model.joints.find((j) => j.id === 'jnt_three_panel_2')?.links['params.depth']).toBeUndefined()
    const w = railLengthWhy(unlinked.model, unlinked.explain, unlinked.door, 'brd_three_panel_3')
    expect(w.result).toBe(38)
    expect(brief(w.tokens)).toEqual([F(32, 'between the stiles'), '+', Y(3, 'tenon', 'tenon_len'), '+', F(3, 'tenon')])
    expect(numTok(w, 2).key).toBeUndefined()
  })
})

describe('whyForAxis on the door', () => {
  const m = starter('Three-panel door')
  const { model, explain, door } = read(m)
  const height = [Y(80, 'door height', 'size.1'), '−', Y(5, 'top rail', 'top_rail_w'), '−', Y(10, 'bottom rail', 'bottom_rail_w')]

  it('the middle rails divide the gap: the frame less its rails, over the panels', () => {
    const w = must(whyForAxis(model, explain, door, 'brd_three_panel_6', 'y', 'Opening height'))
    expect(w.title).toBe('Opening height')
    expect(w.result).toBeCloseTo(55 / 3, 12)
    expect(w.unit).toBe('in')
    expect(brief(w.tokens)).toEqual(['(', ...height, '−', F(10, '2 middle rails'), ')', '÷', F(3, 'panels', 'n')])
    expect(evaluate(w.tokens)).toBeCloseTo(w.result, 12)

    const together = drill(w, 3)
    expect(together.title).toBe('Middle rails together')
    expect(together.result).toBe(10)
    expect(together.unit).toBe('in')
    expect(brief(together.tokens)).toEqual([C(2, 'middle rails'), '×', Y(5, 'middle rail width', 'mid_rail_w')])
    expect(evaluate(together.tokens)).toBe(10)

    const panels = drill(w, 4)
    expect(panels.title).toBe('Panels')
    expect(panels.result).toBe(3)
    expect(panels.unit).toBe('n')
    expect(brief(panels.tokens)).toEqual([C(2, 'middle rails'), '+', C(1)])

    const other = must(whyForAxis(model, explain, door, 'brd_three_panel_7', 'y', 'Opening height'))
    expect(brief(other.tokens)).toEqual(brief(w.tokens))
  })

  it("each panel's height is the space between the rails beside it, and every one is the gap", () => {
    const want: Record<string, Brief[]> = {
      brd_three_panel_8: [F(85 / 3, 'Lock rail bottom edge'), '−', Y(10, 'bottom rail', 'bottom_rail_w')],
      brd_three_panel_9: [F(155 / 3, 'Intermediate rail bottom edge'), '−', F(100 / 3, 'Lock rail top edge')],
      brd_three_panel_10: [Y(80, 'door height', 'size.1'), '−', Y(5, 'top rail', 'top_rail_w'), '−', F(170 / 3, 'Intermediate rail top edge')],
    }
    for (const [id, tokens] of Object.entries(want)) {
      const w = must(whyForAxis(model, explain, door, id, 'y', 'Opening height'))
      expect(near(brief(w.tokens))).toEqual(near(tokens))
      expect(w.result).toBeCloseTo(55 / 3, 12)
    }
  })

  it('one middle rail is "1 middle rail"', () => {
    const one = read(change(m, midRailsOps(m, 1, SHOP_DEFAULTS, seqIds('t'))))
    const w = must(whyForAxis(one.model, one.explain, one.door, 'brd_three_panel_6', 'y', 'Opening height'))
    expect(w.result).toBe(30)
    expect(brief(w.tokens)).toEqual(['(', ...height, '−', F(5, '1 middle rail'), ')', '÷', F(2, 'panels', 'n')])
    expect(must(whyForAxis(one.model, one.explain, one.door, 'brd_three_panel_8', 'y', 'Opening height')).result).toBe(30)
  })

  it('with no middle rail, the opening is the frame less its rails: no division', () => {
    const none = read(change(m, removeSplit(m, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t'))))
    const w = must(whyForAxis(none.model, none.explain, none.door, must(none.door.panels[0]), 'y', 'Opening height'))
    expect(w.result).toBe(65)
    expect(brief(w.tokens)).toEqual(height)
  })

  it("the panel's width is the door's less both stiles", () => {
    const w = must(whyForAxis(model, explain, door, 'brd_three_panel_8', 'x', 'Opening width'))
    expect(w.title).toBe('Opening width')
    expect(w.result).toBe(32)
    expect(brief(w.tokens)).toEqual([Y(42, 'door width', 'size.0'), '−', Y(5, 'stile', 'stile_w'), '−', Y(5, 'stile', 'stile_w')])
  })

  it("a stile's length and thickness are the door's; the mirrored stile's too", () => {
    for (const id of ['brd_three_panel_1', 'brd_three_panel_2']) {
      const len = must(whyForAxis(model, explain, door, id, 'y', 'Stile length'))
      expect(len.title).toBe('Stile length')
      expect(len.result).toBe(80)
      expect(brief(len.tokens)).toEqual([Y(80, 'door height', 'size.1')])
      const thick = must(whyForAxis(model, explain, door, id, 'z', 'Stile thickness'))
      expect(thick.result).toBe(1.75)
      expect(brief(thick.tokens)).toEqual([Y(1.75, 'door thickness', 'size.2')])
    }
  })

  it("an axis the rules don't size has no why: the panel's thickness", () => {
    expect(whyForAxis(model, explain, door, 'brd_three_panel_8', 'z', 'Panel thickness')).toBeNull()
  })
})

describe('haunchWhy', () => {
  const { model, door } = read(starter('Three-panel door'))

  it('a quarter of the rail inside its groove: top', () => {
    const w = haunchWhy(model, door, 'top')
    expect(w.title).toBe('Haunch width')
    expect(w.result).toBe(1.125)
    expect(w.unit).toBe('in')
    expect(brief(w.tokens)).toEqual(['(', Y(5, 'top rail width', 'top_rail_w'), '−', Y(0.5, 'groove depth', 'groove_d'), ')', '÷', C(4)])
    expect(evaluate(w.tokens)).toBe(w.result)
  })

  it('and bottom', () => {
    const w = haunchWhy(model, door, 'bottom')
    expect(w.result).toBe(2.375)
    expect(brief(w.tokens)).toEqual(['(', Y(10, 'bottom rail width', 'bottom_rail_w'), '−', Y(0.5, 'groove depth', 'groove_d'), ')', '÷', C(4)])
    expect(evaluate(w.tokens)).toBe(w.result)
  })
})

describe('bearingWhy', () => {
  const { model } = read(starter('Three-panel door'))
  const panel = board(model, 'brd_three_panel_8')
  const fitted = fitPanel(panel, OAK, 4)

  it('the groove depth less half the movement', () => {
    const w = bearingWhy(fitted, panel.dims.w, 10.5, 4, 'groove_d')
    expect(w.title).toBe('In the groove at its driest')
    expect(w.result).toBe(11 / 32)
    expect(brief(w.tokens)).toEqual([Y(0.5, 'groove depth', 'groove_d'), '−', F(5 / 16, 'movement'), '÷', C(2)])
    expect(evaluate(w.tokens)).toBe(w.result)
  })

  it('a groove depth that follows no number is a follows token, with no key', () => {
    const w = bearingWhy(fitted, panel.dims.w, 10.5, 4, null)
    expect(w.result).toBe(11 / 32)
    expect(brief(w.tokens)).toEqual([F(0.5, 'groove depth'), '−', F(5 / 16, 'movement'), '÷', C(2)])
    expect(numTok(w, 0).key).toBeUndefined()
    expect(numTok(w, 0).why ?? null).toBeNull()
  })

  it('the movement drills to the shrinkage sum; across the grain drills no further', () => {
    const mv = drill(bearingWhy(fitted, panel.dims.w, 10.5, 4, 'groove_d'), 1)
    expect(mv.title).toBe('Movement, rounded up to 1/16″')
    expect(mv.result).toBe(5 / 16)
    expect(brief(mv.tokens)).toEqual([
      F(panel.dims.w, 'across the grain'),
      '×',
      C(10.5, 'shrinkage', 'pct'),
      '÷',
      C(30),
      '×',
      C(4, 'swing', 'pct'),
    ])
    expect(r32(numTok(mv, 0).v)).toBe(18 + 11 / 32)
    expect(numTok(mv, 0).why ?? null).toBeNull()
  })
})

describe('exact sums', () => {
  it('every + and − tree adds up, to 1/32″, to its result', () => {
    const m = starter('Three-panel door')
    const base = read(m)
    const variants = [
      base,
      read(change(m, jointKindOps(m, base.door, 'top', 'stub'))),
      read(change(m, throughOps(m, base.door, true))),
      read(change(m, jointKindOps(m, base.door, 'top', 'loose'))),
      read(change(m, jointKindOps(m, base.door, 'top', 'butt'))),
      read(change(m, removeSplit(m, 'blk_three_panel_1', MID, SHOP_DEFAULTS, seqIds('t')))),
      read(change(m, numberOps(m, 'size.0', 36.4375))),
    ]
    const trees: Why[] = []
    for (const { model, explain, door } of variants) {
      for (const r of door.groups) for (const id of r.ids) trees.push(railLengthWhy(model, explain, door, id))
      for (const id of door.panels) {
        trees.push(must(whyForAxis(model, explain, door, id, 'x', 'Opening width')))
        trees.push(must(whyForAxis(model, explain, door, id, 'y', 'Opening height')))
      }
      for (const id of [door.stileL, door.stileR].map(must)) {
        trees.push(must(whyForAxis(model, explain, door, id, 'y', 'Stile length')))
        trees.push(must(whyForAxis(model, explain, door, id, 'z', 'Stile thickness')))
      }
    }
    // the trees and every tree they drill to
    const all: Why[] = []
    const visit = (w: Why): void => {
      all.push(w)
      for (const t of w.tokens) if (t.t === 'num' && t.why) visit(t.why)
    }
    trees.forEach(visit)
    // A sum of terms on the 1/32″ grid: the pocket door's panels sit between rails spaced in
    // thirds, and thirds shown to 1/32″ need not add up.
    const exact = (w: Why): boolean => w.tokens.every((t) => t.t === 'op' || r32(t.v) === t.v)
    const sums = all.filter((w) => shownSum(w.tokens) !== null && w.unit === 'in' && exact(w))
    expect(sums.length).toBeGreaterThan(60)
    for (const w of sums) expect([w.title, shownSum(w.tokens)]).toEqual([w.title, r32(w.result)])
    // and the rest, worked out in full, come to their results
    for (const w of all) expect(evaluate(w.tokens)).toBeCloseTo(w.result, 9)
  })
})

describe('whyForAxis on a model that is not a door', () => {
  it('a v1 model of one free board has no why', () => {
    const model = change(makeEmptyModel('mdl_v1', 'A plank'), [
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
    expect(readDoor(model)).toBeNull()
    const { explain } = evaluateRules(model)
    for (const axis of ['x', 'y', 'z'] as const) expect(whyForAxis(model, explain, null, 'brd_plank', axis, 'Length')).toBeNull()
  })

  it("a placed board: the explain's terms, anchors named by their board and edge", () => {
    const piece = { of: 'piece', at: 'min' } as const
    const top = { of: 'piece', at: 'max' } as const
    const side = {
      kind: 'axes',
      x: { rule: 'at', mine: 'min', to: piece },
      y: { rule: 'span', from: piece, to: top },
      z: { rule: 'span', from: piece, to: top },
    }
    const mirrored = { kind: 'mirror', of: 'brd_side_l', axis: 'x' }
    const oak = { species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } }
    const sideDims = { l: 0.75, w: 30, t: 12 }
    const model = change(makeEmptyModel('mdl_box', 'A box'), [
      { op: 'set_piece_size', size: [24, 30, 12] },
      { op: 'add_board', board: { ...oak, id: 'brd_side_l', name: 'Left side', dims: sideDims, place: side } },
      { op: 'add_board', board: { ...oak, id: 'brd_side_r', name: 'Right side', dims: sideDims, place: mirrored } },
      {
        op: 'add_board',
        board: {
          ...oak,
          id: 'brd_shelf',
          name: 'Shelf',
          dims: { l: 1, w: 0.75, t: 1 },
          place: {
            kind: 'axes',
            x: { rule: 'span', from: { of: 'brd_side_l', at: 'max' }, to: { of: 'brd_side_r', at: 'min' } },
            y: { rule: 'at', mine: 'min', to: piece, offset: 10 },
            z: { rule: 'span', from: { of: 'brd_side_l', at: 'min' }, to: { of: 'brd_side_l', at: 'max' } },
          },
        },
      },
      {
        op: 'add_board',
        board: {
          ...oak,
          id: 'brd_divider',
          name: 'Divider',
          dims: { l: 0.75, w: 1, t: 12 },
          place: {
            ...side,
            x: { rule: 'at', mine: 'mid', to: { of: 'piece', at: 'mid' } },
            y: { rule: 'span', from: { of: 'brd_shelf', at: 'max' }, to: top },
          },
        },
      },
    ])
    const { explain, errors } = evaluateRules(model)
    expect(errors).toEqual([])
    expect(readDoor(model)).toBeNull()

    const shelf = must(whyForAxis(model, explain, null, 'brd_shelf', 'x', 'Shelf length'))
    expect(shelf.result).toBe(22.5)
    expect(brief(shelf.tokens)).toEqual([F(23.25, 'Right side left edge'), '−', F(0.75, 'Left side right edge')])

    // the back face is at 0, so it drops out
    const deep = must(whyForAxis(model, explain, null, 'brd_shelf', 'z', 'Shelf depth'))
    expect(deep.result).toBe(12)
    expect(brief(deep.tokens)).toEqual([F(12, 'Left side front face')])

    const divider = must(whyForAxis(model, explain, null, 'brd_divider', 'y', 'Divider length'))
    expect(divider.result).toBe(19.25)
    expect(brief(divider.tokens)).toEqual([Y(30, 'door height', 'size.1'), '−', F(10.75, 'Shelf top edge')])
  })
})

// ── What a pane runs past, a block's real edge, how a split is spaced (R57) ──────────────────────

describe('whyForAxis: a span that runs past its anchors (M2.7)', () => {
  const shaker = starter('Shaker cabinet door') // 15 × 30, stiles 2 1/4, rails 2 1/4 and 2 3/4
  const glassDoor = change(shaker, setSectionFill(shaker, 'blk_shaker_1', 'sec_shaker_1', { kind: 'glass', held: 'in_groove' }, SHOP_DEFAULTS, seqIds('g')))
  const pane = (r: ReturnType<typeof read>): Board => must(r.door.parts.find((p) => p.role === 'glass')).board
  const SEAT = Y(0.3125, 'glass seat', 'glass_seat')

  it('a pane is the opening and the glass seat past it at each end, so the terms add up to its size', () => {
    const r = read(glassDoor)
    const w = must(whyForAxis(r.model, r.explain, r.door, pane(r).id, 'x', 'Glass width'))
    expect(w.result).toBeCloseTo(11.125, 12)
    expect(brief(w.tokens)).toEqual([Y(15, 'door width', 'size.0'), '−', Y(2.25, 'stile', 'stile_w'), '−', Y(2.25, 'stile', 'stile_w'), '+', SEAT, '+', SEAT])
    expect(evaluate(w.tokens)).toBeCloseTo(w.result, 12)
    const h = must(whyForAxis(r.model, r.explain, r.door, pane(r).id, 'y', 'Glass height'))
    expect(h.result).toBeCloseTo(25.625, 12)
    expect(brief(h.tokens)).toEqual([Y(30, 'door height', 'size.1'), '−', Y(2.25, 'top rail', 'top_rail_w'), '−', Y(2.75, 'bottom rail', 'bottom_rail_w'), '+', SEAT, '+', SEAT])
    expect(evaluate(h.tokens)).toBeCloseTo(h.result, 12)
  })

  it('an extend that follows no number is a plain term; one that runs short is taken away', () => {
    const r0 = read(glassDoor)
    const id = pane(r0).id
    const own = change(glassDoor, [
      { op: 'set_links', target: id, links: { 'place.x.extend.0': null, 'place.x.extend.1': null } },
      { op: 'set_placement', id, place: { ...pane(r0).place, x: { ...(pane(r0).place as { x: object }).x, extend: [0.5, -0.25] } } },
    ])
    const r = read(own)
    const w = must(whyForAxis(r.model, r.explain, r.door, id, 'x', 'Glass width'))
    expect(w.result).toBeCloseTo(10.5 + 0.5 - 0.25, 12)
    expect(brief(w.tokens)).toEqual([
      Y(15, 'door width', 'size.0'), '−', Y(2.25, 'stile', 'stile_w'), '−', Y(2.25, 'stile', 'stile_w'),
      '+', C(0.5, 'past the left end', 'in'), '−', C(0.25, 'short of the right end', 'in'),
    ])
    expect(evaluate(w.tokens)).toBeCloseTo(w.result, 12)
  })
})

describe('whyForAxis: an edge placed from a block reads the block’s real size (M3.4)', () => {
  const marks = (): Model => {
    const shaker = starter('Shaker cabinet door')
    const oak = { species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } }
    const at = (to: object): object => ({ kind: 'axes', x: { rule: 'at', mine: 'min', to }, y: { rule: 'at', mine: 'min', to: { of: 'piece', at: 'min' } }, z: { rule: 'at', mine: 'min', to: { of: 'piece', at: 'min' } } })
    return change(shaker, [
      { op: 'add_board', board: { ...oak, id: 'brd_mark_1', name: 'Marker one', dims: { l: 2, w: 1, t: 1 }, place: at({ of: 'blk_shaker_1', at: 'max' }) } },
      { op: 'add_board', board: { ...oak, id: 'brd_mark_2', name: 'Marker two', dims: { l: 1, w: 1, t: 1 }, place: at({ of: 'brd_mark_1', at: 'max' }) } },
      { op: 'add_board', board: { ...oak, id: 'brd_mark_4', name: 'Marker four', dims: { l: 4, w: 1, t: 1 }, place: { ...(at({ of: 'blk_shaker_1', at: 'mid' }) as object), x: { rule: 'at', mine: 'mid', to: { of: 'blk_shaker_1', at: 'mid' }, offset: 0 } } } },
      { op: 'add_board', board: { ...oak, id: 'brd_mark_3', name: 'Marker three', dims: { l: 1, w: 1, t: 1 }, place: at({ of: 'brd_mark_4', at: 'mid' }) } },
    ])
  }

  it('a block’s max edge is the piece’s size, not 0', () => {
    const r = read(marks())
    expect(r.explain['brd_mark_2'].x?.value).toBe(17) // 15 for the block's right edge, and Marker one's 2
    const w = must(whyForAxis(r.model, r.explain, r.door, 'brd_mark_2', 'x', 'Marker two position'))
    expect(w.result).toBe(17)
    expect(brief(w.tokens)).toEqual([Y(15, 'door width', 'size.0'), '+', F(2, 'Marker one')])
    expect(evaluate(w.tokens)).toBe(17)
  })

  it('a block’s middle is half the piece’s size', () => {
    const r = read(marks())
    // Marker four is centred on the block, 15 wide, so its middle is 7 1/2; Marker three stands on it.
    expect(r.explain['brd_mark_3'].x?.value).toBe(7.5)
    const w = must(whyForAxis(r.model, r.explain, r.door, 'brd_mark_3', 'x', 'Marker three position'))
    expect(w.result).toBe(7.5)
    expect(evaluate(w.tokens)).toBe(7.5)
    expect(brief(w.tokens)).toEqual([F(7.5, 'door middle')])
  })
})

describe('whyForAxis: a split that is not spaced evenly (M2.7)', () => {
  const pocket = starter('Three-panel door') // 80″ tall, rails 5 and 10, two 5″ middle rails
  const spaced = (spacing: Spacing) => read(change(pocket, setSplitSpacing(pocket, 'blk_three_panel_1', MID, spacing)))
  const LOWER = 'brd_three_panel_6'
  const UPPER = 'brd_three_panel_7'
  const openings = (spacing: Spacing): number[] => {
    const lay = divideLayout(10, 75, 2, 5, spacing) // the room between the bottom and top rails
    if ('problem' in lay) throw new Error('no room')
    return lay.openings
  }
  const opening = (r: ReturnType<typeof read>, id: string): Why => must(whyForAxis(r.model, r.explain, r.door, id, 'y', 'Opening height'))

  it('graduated by a step: the even share, and the steps this opening is from the middle one', () => {
    const spacing: Spacing = { kind: 'graduated', step: 2, from: 'min' }
    const r = spaced(spacing)
    const [below, above] = [opening(r, LOWER), opening(r, UPPER)]
    expect([below.result, above.result].map((x) => Math.round(x * 1e6))).toEqual(openings(spacing).slice(0, 2).map((x) => Math.round(x * 1e6)))
    expect(below.result).toBeCloseTo(55 / 3 - 2, 12) // not the even share
    expect(near(brief(below.tokens))).toEqual(near([F(55 / 3, 'even share'), '−', C(2, 'step', 'in'), '×', C(1, 'step from the middle opening')]))
    expect(evaluate(below.tokens)).toBeCloseTo(below.result, 12)
    expect(near(brief(above.tokens))).toEqual(near([F(55 / 3, 'even share')])) // the middle opening is the even share
    expect(drill(below, 0).title).toBe('Even share of the room')
    expect(evaluate(drill(below, 0).tokens)).toBeCloseTo(55 / 3, 12)
  })

  it('graduated from the far end counts its steps from there', () => {
    const spacing: Spacing = { kind: 'graduated', step: 2, from: 'max' }
    const r = spaced(spacing)
    const below = opening(r, LOWER)
    expect(below.result).toBeCloseTo(openings(spacing)[0], 12)
    expect(below.result).toBeCloseTo(55 / 3 + 2, 12)
    expect(near(brief(below.tokens))).toEqual(near([F(55 / 3, 'even share'), '+', C(2, 'step', 'in'), '×', C(1, 'step from the middle opening')]))
  })

  it('graduated by a ratio: what the openings share, by this one’s part of the ratios added', () => {
    const spacing: Spacing = { kind: 'graduated', ratio: 2, from: 'min' }
    const r = spaced(spacing)
    const upper = opening(r, UPPER)
    expect(upper.result).toBeCloseTo(openings(spacing)[1], 12)
    expect(upper.result).toBeCloseTo((55 * 2) / 7, 12)
    expect(evaluate(upper.tokens)).toBeCloseTo(upper.result, 12)
    const labels = upper.tokens.filter((t): t is Extract<Tok, { t: 'num' }> => t.t === 'num').map((t) => t.label)
    expect(labels.slice(-2)).toEqual(['ratio over 1 step', 'all the ratios added'])
  })

  it('opening sizes: the size you set, and what is left for the last opening', () => {
    const set = spaced({ kind: 'openings', sizes: [20, 15], from: 'min' })
    expect(brief(opening(set, LOWER).tokens)).toEqual([C(20, 'opening you set', 'in')])
    expect(opening(set, LOWER).result).toBe(20)
    expect(opening(set, UPPER).result).toBe(15)
    // counted from the top, the opening under the lower rail is the one that is left
    const far = spaced({ kind: 'openings', sizes: [20, 15], from: 'max' })
    const left = opening(far, LOWER)
    expect(left.result).toBeCloseTo(20, 12)
    expect(evaluate(left.tokens)).toBeCloseTo(20, 12)
    expect(brief(left.tokens).slice(-4)).toEqual(['−', C(20, 'opening you set', 'in'), '−', C(15, 'opening you set', 'in')])
  })

  // Every opening of 1 to 4 dividers, counted from either end, graduated by a step or a ratio: the
  // tokens work out to the result. With a step, the number of steps an opening is from the middle is
  // whole when the row has a middle opening (an even number of dividers) and 0.5, 1.5, … when it has
  // a middle divider instead (an odd number), said by what it is from, with no "÷" chip and no "half".
  describe.each([1, 2, 3, 4])('%i dividers (R60, R61)', (count) => {
    const door = change(pocket, setSplitCount(pocket, 'blk_three_panel_1', MID, count, SHOP_DEFAULTS, seqIds('n')))
    const rails = must(read(door).door.groups.find((g) => g.key === MID)).ids
    const nums = (why: Why) => why.tokens.filter((t): t is Extract<Tok, { t: 'num' }> => t.t === 'num')
    const spacings: [string, Spacing][] = [
      ['step from the bottom', { kind: 'graduated', step: 1, from: 'min' }],
      ['step from the top', { kind: 'graduated', step: 1, from: 'max' }],
      ['ratio from the bottom', { kind: 'graduated', ratio: 1.5, from: 'min' }],
      ['ratio from the top', { kind: 'graduated', ratio: 1.5, from: 'max' }],
    ]

    it.each(spacings)('%s', (_, spacing) => {
      const r = read(change(door, setSplitSpacing(door, 'blk_three_panel_1', MID, spacing)))
      const lay = divideLayout(10, 75, count, 5, spacing)
      if ('problem' in lay) throw new Error('no room')
      expect(rails).toHaveLength(count)
      rails.forEach((id, k) => {
        const why = must(whyForAxis(r.model, r.explain, r.door, id, 'y', 'Opening height'))
        expect(why.result).toBeCloseTo(lay.openings[k], 9)
        expect(evaluate(why.tokens)).toBeCloseTo(why.result, 9)
        const labels = nums(why).map((t) => t.label).join(' | ')
        expect(labels).not.toMatch(/half/)
        if (!('step' in spacing)) return
        // opening k, from the end the spacing counts from, is `away` steps from the middle of the row
        const away = (spacing.from === 'max' ? count - k : k) - count / 2
        expect(why.tokens.some((t) => t.t === 'op' && t.s === '÷')).toBe(false)
        if (away === 0) return expect(brief(why.tokens)).toHaveLength(1) // the middle opening is the even share
        const steps = nums(why)[2]
        expect(steps.v).toBeCloseTo(Math.abs(away), 12)
        if (count % 2 === 0) {
          expect(Number.isInteger(steps.v)).toBe(true) // a middle opening: whole steps from it
          expect(steps.label).toMatch(/^steps? from the middle opening$/)
        } else {
          expect(steps.v % 1).toBeCloseTo(0.5, 12) // a middle divider: half a step, one and a half, …
          expect(steps.label).toBe('steps from the middle divider')
        }
        // "middle opening" is said only where the row has one
        if (count % 2 === 1) expect(labels).not.toMatch(/middle opening/)
      })
    })
  })

  it('an odd number of dividers: the even share sits at the middle divider, half a step away', () => {
    const one = change(pocket, setSplitCount(pocket, 'blk_three_panel_1', MID, 1, SHOP_DEFAULTS, seqIds('n')))
    const spacing: Spacing = { kind: 'graduated', step: 2, from: 'min' }
    const r = read(change(one, setSplitSpacing(one, 'blk_three_panel_1', MID, spacing)))
    const only = must(read(one).door.groups.find((g) => g.key === MID)).ids[0]
    const below = must(whyForAxis(r.model, r.explain, r.door, only, 'y', 'Opening height'))
    expect(below.result).toBeCloseTo((65 - 5) / 2 - 1, 12) // two openings of 30 less and more half a step
    expect(near(brief(below.tokens))).toEqual(near([F(30, 'even share'), '−', C(2, 'step', 'in'), '×', C(0.5, 'steps from the middle divider')]))
    expect(evaluate(below.tokens)).toBeCloseTo(29, 12)
  })

  it('three dividers: one and a half steps from the middle divider, and half a step', () => {
    const three = change(pocket, setSplitCount(pocket, 'blk_three_panel_1', MID, 3, SHOP_DEFAULTS, seqIds('n')))
    const spacing: Spacing = { kind: 'graduated', step: 2, from: 'min' }
    const r = read(change(three, setSplitSpacing(three, 'blk_three_panel_1', MID, spacing)))
    const ids = must(read(three).door.groups.find((g) => g.key === MID)).ids
    const steps = ids.map((id) => {
      const why = must(whyForAxis(r.model, r.explain, r.door, id, 'y', 'Opening height'))
      return why.tokens.find((t): t is Extract<Tok, { t: 'num' }> => t.t === 'num' && t.label.startsWith('steps'))?.v
    })
    expect(steps).toEqual([1.5, 0.5, 0.5]) // under the three dividers: −1.5, −0.5 and +0.5 steps from the middle divider
  })

  it('an even split is as it was', () => {
    const r = read(pocket)
    expect(opening(r, LOWER).title).toBe('Opening height')
    expect(brief(opening(r, LOWER).tokens)).toContainEqual(F(10, '2 middle rails'))
  })
})

// ── The rule a number follows, in the why popover (R57) ──────────────────────────────────────────

describe('ruleNotes: a number with a rule, where it is in a why', () => {
  const m = starter('Three-panel door')
  const { model, explain, door } = read(m)
  const top = railLengthWhy(model, explain, door, 'brd_three_panel_3')
  const typed = change(m, [{ op: 'set_number', name: 'tenon_len', value: 2.5 }])

  it('the tenon length follows How I build’s rule: its words, its value and where it started', () => {
    expect(ruleNotes(model, top)).toEqual([
      {
        key: 'tenon_len',
        label: 'Tenon length',
        value: 3,
        following: true,
        rule: '0.6 × stile width, rounded down to 1/16″',
        wouldGive: null,
        source: 'how_i_build',
      },
    ])
  })

  it('a number you typed over keeps its rule and says what it would give', () => {
    const r = read(typed)
    const notes = ruleNotes(r.model, railLengthWhy(r.model, r.explain, r.door, 'brd_three_panel_3'))
    expect(notes).toEqual([
      {
        key: 'tenon_len',
        label: 'Tenon length',
        value: 2.5,
        following: false,
        rule: '0.6 × stile width, rounded down to 1/16″',
        wouldGive: 3,
        source: 'how_i_build',
      },
    ])
  })

  it('where a number started: How I build, this door, the block, or nowhere', () => {
    expect(sourceLine('how_i_build')).toBe('From How I build.')
    expect(sourceLine('piece')).toBe("From this door's own numbers.")
    expect(sourceLine('block')).toBe("The door's built-in starting value.")
    expect(sourceLine(null)).toBeNull()
  })

  it('a number without a rule has no note, and a why with none has none', () => {
    expect(ruleNotes(model, drill(top, 0))).toEqual([]) // between the stiles: the door width and the stile width
    expect(ruleNotes(null, top)).toEqual([])
  })
})
