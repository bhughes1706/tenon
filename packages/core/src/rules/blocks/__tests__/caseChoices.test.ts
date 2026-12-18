import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  blockBoxes,
  boxesOf,
  makeCabinetOps,
  makeEmptyModel,
  nameOps,
  resolveOpenings,
  seqIds,
  setCaseBack,
  setCaseBase,
  setCaseJoint,
  setCaseTop,
  setFaceFrameJoint,
  tenonLenRule,
  tenonThickRule,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { Board, CabinetSpec, CaseBlock, FrameBlock, IdMaker, Joint, Model, Op, ShopDefaults } from '../../../index.js'
import { build, change, roundTrip } from './helpers.js'

// The case's choices and the face frame's joint (build 2a, Task 9; cabinets design §5.2–5.3, plan
// D4): each is one edit, one batch and one undo step, changing the choice and only the parts it
// owns. Every size is the plan's D4 table for the 18″ base cabinet (B18, its face frame not yet
// split) and the 30″ wall cabinet (W3030).

const shop = SHOP_DEFAULTS
const B18: CabinetSpec = { name: 'Case', size: [18, 34.5, 24], wood: 'spc_black_cherry', top: 'stretchers', base: true, nailer: true }
const W3030: CabinetSpec = { name: 'Case', size: [30, 30, 12], wood: 'spc_black_cherry', top: 'solid', base: false, nailer: true }

// A cabinet, with the ids its edits go on taking (so no id is made twice), and its two blocks.
type Cabinet = { m: Model; ids: IdMaker; caseId: string; ffId: string }
function cabinet(spec: CabinetSpec, tag: string, how: ShopDefaults = shop): Cabinet {
  const ids = seqIds(tag)
  const m = build(makeCabinetOps(spec, how, ids))
  return { m, ids, caseId: caseOf(m).id, ffId: faceFrameOf(m).id }
}

const caseOf = (m: Model): CaseBlock => {
  const b = (m.blocks ?? []).find((x): x is CaseBlock => x.type === 'case')
  if (!b) throw new Error('no case block')
  return b
}
const faceFrameOf = (m: Model): FrameBlock => {
  const b = (m.blocks ?? []).find((x): x is FrameBlock => x.type === 'frame' && x.use === 'face_frame')
  if (!b) throw new Error('no face frame block')
  return b
}
// The one board with that name.
const part = (m: Model, name: string): Board => {
  const found = m.boards.filter((b) => b.name === name)
  if (found.length !== 1) throw new Error(`${found.length} boards named ${name}`)
  return found[0]
}
const has = (m: Model, name: string): boolean => m.boards.some((b) => b.name === name)
// A board's world box, to within rounding: [x min, x max], [y min, y max], [z min, z max].
function expectBox(b: Board, x: [number, number], y: [number, number], z: [number, number]): void {
  const { min, max } = worldAABB(b)
  ;[x, y, z].forEach(([lo, hi], i) => {
    expect(min[i], `${b.name} min ${'xyz'[i]}`).toBeCloseTo(lo, 9)
    expect(max[i], `${b.name} max ${'xyz'[i]}`).toBeCloseTo(hi, 9)
  })
}
const cut = (b: Board): [string, number, number, number] => [b.name, b.dims.l, b.dims.w, b.dims.t]
const cuts = (m: Model) => m.boards.map(cut).sort((p, q) => p[0].localeCompare(q[0]))
const joints = (m: Model, a: string, b: string): Joint[] =>
  m.joints.filter((j) => (j.a === a && j.b === b) || (j.a === b && j.b === a))
const between = (m: Model, a: string, b: string): Joint[] => joints(m, part(m, a).id, part(m, b).id)
const number = (m: Model, block: string, name: string) => m.piece?.numbers.find((n) => n.block === block && n.name === name)
// What an axes placement's rule on one axis is set against.
function anchoredTo(b: Board, axis: 'x' | 'y' | 'z'): string[] {
  const p = b.place
  if (p?.kind !== 'axes') throw new Error(`${b.name} is not placed on axes`)
  const r = p[axis]
  return r.rule === 'at' ? [r.to.of] : [r.from.of, r.to.of]
}
// The case's interior opening, as the rules resolve it, and the parts its top bound names.
function interior(m: Model): { min: number[]; max: number[]; top: string } {
  const id = caseOf(m).root.fill!.opening
  const o = m.openings.find((x) => x.id === id)
  const r = resolveOpenings(m, boxesOf(m)).openings.find((x) => x.id === id)
  if (o?.kind !== 'rect' || !r) throw new Error('no interior opening')
  return { min: r.min, max: r.max, top: o.hi[1].of }
}
const ruleErrors = (m: Model) => validateOps([], m).rule_errors

describe('setCaseTop', () => {
  it('a solid top instead of stretchers', () => {
    const { m, ids, caseId } = cabinet(B18, 'b18')
    const solid = change(m, setCaseTop(m, caseId, 'solid', shop, ids))
    const top = part(solid, 'Top')

    // Between the sides in dadoes, from the Back's front face to the case's front, at the case's top.
    expect(cut(top)).toEqual(['Top', 16.5, 23, 0.75])
    expectBox(top, [0.75, 17.25], [33.75, 34.5], [0.25, 23.25])
    for (const side of ['Left side', 'Right side']) {
      expect(between(solid, side, 'Top')).toMatchObject([{ type: 'housing', a: part(solid, side).id, links: { 'params.depth': 'dado_d' } }])
    }
    // The nailer sits under it, and the interior's opening reaches its underside.
    expect(anchoredTo(part(solid, 'Nailer'), 'y')).toEqual([top.id])
    expectBox(part(solid, 'Nailer'), [1, 17], [30.25, 33.75], [0.25, 1])
    expect(interior(solid)).toEqual({ min: [1, 5.5], max: [17, 33.75], top: top.id })
    // The stretchers are gone, and the case's record says so.
    expect(has(solid, 'Front stretcher') || has(solid, 'Back stretcher')).toBe(false)
    expect(caseOf(solid).parts).toMatchObject({ top: top.id, stretchers: null })
    expect(caseOf(solid).choices.top).toBe('solid')
    expect(solid.joints).toHaveLength(16)
    expect(ruleErrors(solid)).toEqual([])

    // Back to stretchers: every part kept has its id, and the cabinet is B18 again.
    const again = change(solid, setCaseTop(solid, caseId, 'stretchers', shop, ids))
    const stretchers = ['Front stretcher', 'Back stretcher']
    for (const b of m.boards.filter((x) => !stretchers.includes(x.name))) expect(part(again, b.name).id).toBe(b.id)
    expect(cuts(again)).toEqual(cuts(m))
    expect(again.boards.map((b) => [b.name, worldAABB(b)]).sort()).toEqual(m.boards.map((b) => [b.name, worldAABB(b)]).sort())
    const [front, back] = stretchers.map((name) => part(again, name).id)
    expect(caseOf(again).parts).toMatchObject({ top: null, stretchers: [front, back] })
    // The nailer under the back stretcher (D4), the interior's opening under the front one.
    expect(anchoredTo(part(again, 'Nailer'), 'y')).toEqual([back])
    expect(interior(again).top).toBe(front)
    expect(again.joints).toHaveLength(18)
    expect(ruleErrors(again)).toEqual([])
  })

  it("a wall cabinet's solid top becomes stretchers, into the sides by the case's joint", () => {
    const { m, ids, caseId } = cabinet(W3030, 'w3030')
    const screwed = change(m, setCaseJoint(m, caseId, 'screws', ids))
    const open = change(screwed, setCaseTop(screwed, caseId, 'stretchers', shop, ids))
    expect(cut(part(open, 'Front stretcher'))).toEqual(['Front stretcher', 28, 3.5, 0.75])
    expect(between(open, 'Right side', 'Back stretcher')).toMatchObject([{ type: 'butt', params: { fastener: 'screw' } }])
    expect(has(open, 'Top')).toBe(false)
    expect(ruleErrors(open)).toEqual([])
  })

  it("what stands against the top follows it: a partition's span and its dado", () => {
    const { m: m0, ids, caseId } = cabinet(B18, 'b18')
    const id = (name: string) => part(m0, name).id
    // A partition by hand (Task 10 makes them): standing from the bottom to the front stretcher,
    // housed in both.
    const housed = (a: string, jnt: string) => ({ op: 'add_joint', joint: { id: jnt, type: 'housing', a: id(a), b: 'brd_part', params: { depth: 0.25 } } })
    const m = change(m0, [
      {
        op: 'add_board',
        board: {
          id: 'brd_part',
          name: 'Partition',
          kind: 'sheet',
          species: 'spc_bb_ply_34',
          dims: { l: 28, w: 20, t: 0.75 },
          transform: { pos: [0, 0, 0], rot: [0, 90, 90] },
          place: {
            kind: 'axes',
            x: { rule: 'at', mine: 'mid', to: { of: caseId, at: 'mid' } },
            y: { rule: 'span', from: { of: id('Bottom'), at: 'max' }, to: { of: id('Front stretcher'), at: 'min' } },
            z: { rule: 'span', from: { of: id('Back'), at: 'max' }, to: { of: caseId, at: 'max' } },
          },
        },
      },
      housed('Bottom', 'jnt_part_1'),
      housed('Front stretcher', 'jnt_part_2'),
    ])
    expect(part(m, 'Partition').dims.l).toBe(28.75)

    const solid = roundTrip(m, setCaseTop(m, caseId, 'solid', shop, ids))
    const top = part(solid, 'Top').id
    expect(anchoredTo(part(solid, 'Partition'), 'y')).toEqual([id('Bottom'), top])
    expect(joints(solid, top, 'brd_part')).toMatchObject([{ id: 'jnt_part_2', type: 'housing', a: top }]) // the same dado, its id kept
    expect(part(solid, 'Partition').dims.l).toBe(28.75)
    expect(ruleErrors(solid)).toEqual([])

    // And back to stretchers: against the front one.
    const again = change(solid, setCaseTop(solid, caseId, 'stretchers', shop, ids))
    const front = part(again, 'Front stretcher').id
    expect(anchoredTo(part(again, 'Partition'), 'y')).toEqual([id('Bottom'), front])
    expect(joints(again, front, 'brd_part')).toHaveLength(1)
    expect(ruleErrors(again)).toEqual([])
  })
})

describe('setCaseBack', () => {
  it('a full back: the sides start in front of it', () => {
    const { m, ids, caseId } = cabinet(B18, 'b18')
    const full = change(m, setCaseBack(m, caseId, 'full', shop, ids))

    // The sides, the bottom, the stretchers and the nailer start at the back's front face.
    for (const side of ['Left side', 'Right side']) expect(cut(part(full, side))).toEqual([side, 30.5, 22.75, 0.75])
    expectBox(part(full, 'Right side'), [17, 17.75], [4, 34.5], [0.5, 23.25])
    expect(cut(part(full, 'Bottom'))).toEqual(['Bottom', 16.5, 22.75, 0.75])
    expectBox(part(full, 'Back stretcher'), [0.75, 17.25], [33.75, 34.5], [0.5, 4])
    // The back across the case box (17 1/2″ wide), the sides' full height (30 1/2″), 1/2″ thick in
    // How I build's full back stock: as an inset back, its length runs up the case.
    const back = part(full, 'Back')
    expectBox(back, [0.25, 17.75], [4, 34.5], [0, 0.5])
    expect(cut(back)).toEqual(['Back', 30.5, 17.5, 0.5])
    expect(back.species).toBe('spc_bb_ply_12')
    expect(number(full, caseId, 'back_t')).toMatchObject({ value: 0.5, source: 'how_i_build' })
    // Screwed to each side; no rabbets.
    for (const side of ['Left side', 'Right side']) {
      expect(between(full, side, 'Back')).toMatchObject([{ type: 'butt', a: part(full, side).id, b: back.id, params: { fastener: 'screw' } }])
    }
    expect(full.joints.filter((j) => j.type === 'rabbet')).toEqual([])
    expect(caseOf(full).choices.back).toBe('full')
    expect(ruleErrors(full)).toEqual([])

    // Inset again: B18's back, in its rabbets.
    const inset = change(full, setCaseBack(full, caseId, 'inset', shop, ids))
    expect(cuts(inset)).toEqual(cuts(m))
    expect(part(inset, 'Back')).toMatchObject({ id: back.id, species: 'spc_ply_14' })
    expectBox(part(inset, 'Back'), [0.625, 17.375], [4, 34.5], [0, 0.25])
    for (const side of ['Left side', 'Right side']) {
      expect(between(inset, side, 'Back')).toMatchObject([{ type: 'rabbet', params: { depth: 0.375, width: 0.25 } }])
    }
    expect(number(inset, caseId, 'back_t')?.value).toBe(0.25)
    expect(ruleErrors(inset)).toEqual([])
  })

  it('each way is one undo step: inset → full → inset, and a full back How I build made → inset', () => {
    const full = { ...shop, cases: { ...shop.cases, back: 'full' as const } }
    for (const spec of [B18, W3030]) {
      const c = cabinet(spec, 'undo')
      const toFull = roundTrip(c.m, setCaseBack(c.m, c.caseId, 'full', shop, c.ids))
      const toInset = roundTrip(toFull, setCaseBack(toFull, c.caseId, 'inset', shop, c.ids))
      expect(cuts(toInset)).toEqual(cuts(c.m))
      expect(ruleErrors(toInset)).toEqual([])

      const made = cabinet(spec, 'undo-full', full)
      expect(cuts(made.m)).toEqual(cuts(toFull))
      const inset = roundTrip(made.m, setCaseBack(made.m, made.caseId, 'inset', shop, made.ids))
      expect(cuts(inset)).toEqual(cuts(c.m))
      expect(ruleErrors(inset)).toEqual([])
    }
  })
})

describe('setCaseBase', () => {
  it('no base: the sides and the face frame run to the floor', () => {
    const { m, ids, caseId, ffId } = cabinet(B18, 'b18')
    const none = change(m, setCaseBase(m, caseId, 'none', shop, ids))
    for (const side of ['Left side', 'Right side']) expect(cut(part(none, side))).toEqual([side, 34.5, 23.25, 0.75])
    for (const stile of ['Left stile', 'Right stile']) expect(cut(part(none, stile))).toEqual([stile, 34.5, 1.5, 0.75])
    expect(part(none, 'Back').dims.l).toBe(34.5)
    expect(blockBoxes(none).get(ffId)).toEqual({ min: [0, 0, 23.25], max: [18, 34.5, 24] })
    // The bottom's top face level with the bottom rail's, 1 1/2″ up.
    expectBox(part(none, 'Bottom'), [0.75, 17.25], [0.75, 1.5], [0.25, 23.25])
    expect(none.boards.some((b) => /^Base|base rail/.test(b.name))).toBe(false)
    expect(caseOf(none)).toMatchObject({ choices: { base: 'none' }, parts: { base: [] } })
    expect(none.joints).toHaveLength(14)
    expect(ruleErrors(none)).toEqual([])

    // A separate base again: B18 as it was.
    const separate = change(none, setCaseBase(none, caseId, 'separate', shop, ids))
    expect(cuts(separate)).toEqual(cuts(m))
    expect(blockBoxes(separate).get(ffId)).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })
    expectBox(part(separate, 'Base front'), [0.25, 17.75], [0, 4], [20.25, 21])
    expect(ruleErrors(separate)).toEqual([])
  })

  it('notched sides', () => {
    const { m, ids, caseId, ffId } = cabinet(B18, 'b18')
    const notched = change(m, setCaseBase(m, caseId, 'notched', shop, ids))
    const kick = part(notched, 'Toe kick')
    expect(cut(kick)).toEqual(['Toe kick', 16, 4, 0.75])
    expectBox(kick, [1, 17], [0, 4], [20.25, 21]) // its front face 3″ behind the piece's
    for (const side of ['Left side', 'Right side']) {
      expect(cut(part(notched, side))).toEqual([side, 34.5, 23.25, 0.75])
      expect(between(notched, side, 'Toe kick')).toMatchObject([{ type: 'butt', params: { fastener: 'screw' } }])
    }
    // The face frame still starts on top of the toe kick.
    expect(blockBoxes(notched).get(ffId)).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })
    expect(notched.boards.some((b) => /^Base|base rail/.test(b.name))).toBe(false)
    expect(caseOf(notched)).toMatchObject({ choices: { base: 'notched' }, parts: { base: [kick.id] } })
    expect(ruleErrors(notched)).toEqual([])

    // From no base, the face frame rises onto the toe kick again.
    const none = change(m, setCaseBase(m, caseId, 'none', shop, ids))
    const raised = change(none, setCaseBase(none, caseId, 'notched', shop, ids))
    expect(blockBoxes(raised).get(ffId)).toEqual({ min: [0, 4, 23.25], max: [18, 34.5, 24] })
    expect(cut(part(raised, 'Toe kick'))).toEqual(['Toe kick', 16, 4, 0.75])
  })
})

describe('setCaseJoint', () => {
  it('screwed case: the bottom runs between the sides', () => {
    const { m, ids, caseId } = cabinet(B18, 'b18')
    const screwed = change(m, setCaseJoint(m, caseId, 'screws', ids))
    expect(cut(part(screwed, 'Bottom'))).toEqual(['Bottom', 16, 23, 0.75])
    expect(cut(part(screwed, 'Front stretcher'))).toEqual(['Front stretcher', 16, 3.5, 0.75])
    for (const side of ['Left side', 'Right side']) {
      for (const other of ['Bottom', 'Front stretcher', 'Back stretcher']) {
        expect(between(screwed, side, other)).toMatchObject([{ type: 'butt', a: part(screwed, side).id, params: { fastener: 'screw' } }])
      }
    }
    expect(screwed.joints.filter((j) => j.type === 'housing')).toEqual([])
    expect(caseOf(screwed).choices.joint).toBe('screws')
    // Dowels and pocket screws are butt joints too, with their own fastener.
    for (const [choice, fastener] of [['dowels', 'dowel'], ['pocket_screws', 'pocket_screw']] as const) {
      const next = change(screwed, setCaseJoint(screwed, caseId, choice, ids))
      expect(between(next, 'Left side', 'Bottom')).toMatchObject([{ type: 'butt', params: { fastener } }])
      expect(part(next, 'Bottom').dims.l).toBe(16)
    }
    expect(ruleErrors(screwed)).toEqual([])
  })

  it('dovetailed case: the top is dovetailed, the bottom stays in dadoes', () => {
    const { m, ids, caseId } = cabinet(B18, 'b18')
    const solid = change(m, setCaseTop(m, caseId, 'solid', shop, ids))
    const dovetailed = change(solid, setCaseJoint(solid, caseId, 'dovetails', ids))
    // Through dovetails, the sides the pin boards: the top runs to their outer faces.
    expect(cut(part(dovetailed, 'Top'))).toEqual(['Top', 17.5, 23, 0.75])
    for (const side of ['Left side', 'Right side']) {
      expect(between(dovetailed, side, 'Top')).toMatchObject([{ type: 'dovetail', a: part(dovetailed, side).id, params: { variant: 'through' } }])
      expect(between(dovetailed, side, 'Bottom')).toEqual(between(solid, side, 'Bottom')) // the same dado, untouched
    }
    expect(cut(part(dovetailed, 'Bottom'))).toEqual(['Bottom', 16.5, 23, 0.75])
    expect(ruleErrors(dovetailed)).toEqual([])
  })

  it('a rabbeted case: the stretchers sit in rabbets in the sides, the bottom stays in dadoes', () => {
    const { m, ids, caseId } = cabinet(B18, 'b18')
    const rabbeted = change(m, setCaseJoint(m, caseId, 'rabbet', ids))
    // Half the side's thickness into each side.
    for (const name of ['Front stretcher', 'Back stretcher']) expect(cut(part(rabbeted, name))).toEqual([name, 16.75, 3.5, 0.75])
    expect(between(rabbeted, 'Left side', 'Back stretcher')).toMatchObject([{ type: 'rabbet', a: part(rabbeted, 'Left side').id }])
    expect(between(rabbeted, 'Left side', 'Bottom')).toMatchObject([{ type: 'housing' }])
    expect(cut(part(rabbeted, 'Bottom'))).toEqual(['Bottom', 16.5, 23, 0.75])
    expect(ruleErrors(rabbeted)).toEqual([])
  })
})

describe('setFaceFrameJoint', () => {
  it('mortise-and-tenon face frame', () => {
    const { m, ids, ffId, caseId } = cabinet(B18, 'b18')
    const mt = change(m, setFaceFrameJoint(m, ffId, 'mt', shop, ids))
    // How I build's tenon rules, in the face frame's scope: 0.6 × 1 1/2″ down to 1/16 = 7/8″; a
    // third of the face frame's 3/4″ = 1/4″.
    expect(number(mt, ffId, 'tenon_len')).toMatchObject({ value: 0.875, rule: tenonLenRule(shop), label: 'Tenon length', source: 'how_i_build' })
    expect(number(mt, ffId, 'tenon_t')).toMatchObject({ value: 0.25, rule: tenonThickRule(shop), label: 'Tenon thickness' })
    expect(number(mt, caseId, 'tenon_len')).toBeUndefined()
    for (const rail of ['Top rail', 'Bottom rail']) expect(cut(part(mt, rail))).toEqual([rail, 16.75, 1.5, 0.75])
    for (const stile of ['Left stile', 'Right stile']) {
      for (const rail of ['Top rail', 'Bottom rail']) {
        expect(between(mt, stile, rail)).toMatchObject([
          { type: 'mortise_tenon', a: part(mt, stile).id, params: { loose: false, depth: 0.875 }, links: { 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' } },
        ])
      }
    }
    expect(ruleErrors(mt)).toEqual([])

    // Loose tenons: the rails stop at the stiles.
    const loose = change(mt, setFaceFrameJoint(mt, ffId, 'loose', shop, ids))
    for (const rail of ['Top rail', 'Bottom rail']) expect(cut(part(loose, rail))).toEqual([rail, 15, 1.5, 0.75])
    expect(between(loose, 'Left stile', 'Top rail')).toMatchObject([{ type: 'mortise_tenon', params: { loose: true, depth: 0.875 } }])
    expect(ruleErrors(loose)).toEqual([])

    // Dowels: butt joints.
    const dowelled = change(loose, setFaceFrameJoint(loose, ffId, 'dowels', shop, ids))
    expect(between(dowelled, 'Right stile', 'Bottom rail')).toMatchObject([{ type: 'butt', params: { fastener: 'dowel' } }])
    expect(part(dowelled, 'Top rail').dims.l).toBe(15)
  })

  it('loose tenons straight from pocket screws make the tenon numbers too', () => {
    const { m, ids, ffId } = cabinet(B18, 'b18')
    const loose = change(m, setFaceFrameJoint(m, ffId, 'loose', shop, ids))
    expect(number(loose, ffId, 'tenon_len')?.value).toBe(0.875)
    expect(part(loose, 'Top rail').dims.l).toBe(15)
    expect(ruleErrors(loose)).toEqual([])
  })

  it("a mullion's tenons into the rails are its split's divider tenon", () => {
    const { m: m0, ids, ffId } = cabinet(B18, 'b18')
    // The face frame's opening split by one mullion, by hand (Task 10 splits it), pocket-screwed.
    const ff = faceFrameOf(m0)
    const { stile_l, stile_r, rail_top, rail_bottom } = ff.parts
    const f = (of: string, at: 'min' | 'max') => ({ of, at })
    const opening = (id: string, left: string, right: string) => ({
      op: 'add_opening',
      opening: { id, name: 'Opening', kind: 'rect', plane: 'xy', lo: [f(left, 'max'), f(rail_bottom, 'max')], hi: [f(right, 'min'), f(rail_top, 'min')] },
    })
    const split = {
      dir: 'mullions',
      dividers: ['brd_mull'],
      spacing: { kind: 'even' },
      width: 'stile_w',
      tenon: null,
      sections: [
        { id: 'sec_left', split: null, fill: { kind: 'open', opening: 'opn_left' } },
        { id: 'sec_right', split: null, fill: { kind: 'open', opening: 'opn_right' } },
      ],
    }
    const screwed = (a: string, jnt: string) => ({ op: 'add_joint', joint: { id: jnt, type: 'butt', a, b: 'brd_mull', params: { fastener: 'pocket_screw' } } })
    const m = change(m0, [
      {
        op: 'add_board',
        board: {
          id: 'brd_mull',
          name: 'Mullion',
          species: 'spc_black_cherry',
          dims: { l: 27.5, w: 1.5, t: 0.75 },
          transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
          place: {
            kind: 'axes',
            x: { rule: 'divide', index: 0, count: 1, from: f(stile_l, 'max'), to: f(stile_r, 'min'), spacing: { kind: 'even' } },
            y: { rule: 'span', from: f(rail_bottom, 'max'), to: f(rail_top, 'min') },
            z: { rule: 'span', from: f(ffId, 'min'), to: f(ffId, 'max') },
          },
          links: { 'dims.w': 'stile_w' },
        },
      },
      opening('opn_left', stile_l, 'brd_mull'),
      opening('opn_right', 'brd_mull', stile_r),
      { op: 'remove_opening', id: ff.root.fill!.opening },
      { op: 'set_block', block: { ...ff, root: { id: ff.root.id, split, fill: null } } },
      screwed(rail_top, 'jnt_mull_1'),
      screwed(rail_bottom, 'jnt_mull_2'),
    ])
    expect(part(m, 'Mullion').dims.l).toBe(27.5)

    const mt = roundTrip(m, setFaceFrameJoint(m, ffId, 'mt', shop, ids))
    // The tenons of a mullion between two 1 1/2″ rails meet in neither: (1 1/2 − 1/4) / 2 = 5/8″.
    const tenon = faceFrameOf(mt).root.split!.tenon
    expect(tenon).not.toBeNull()
    expect(number(mt, ffId, tenon!)?.value).toBe(0.625)
    for (const rail of ['Top rail', 'Bottom rail']) {
      expect(between(mt, rail, 'Mullion')).toMatchObject([{ type: 'mortise_tenon', links: { 'params.depth': tenon, 'params.thickness': 'tenon_t' } }])
    }
    expect(part(mt, 'Mullion').dims.l).toBe(28.75)
    expect(between(mt, 'Left stile', 'Top rail')).toMatchObject([{ links: { 'params.depth': 'tenon_len' } }])
    expect(ruleErrors(mt)).toEqual([])
  })
})

describe('every choice is one undo step', () => {
  it('roundTrip for each', () => {
    const b18 = cabinet(B18, 'b18')
    const w = cabinet(W3030, 'w3030')
    type Edit = [Cabinet, (c: Cabinet) => Op[]]
    const edits: Edit[] = [
      [b18, (c) => setCaseTop(c.m, c.caseId, 'solid', shop, c.ids)],
      [w, (c) => setCaseTop(c.m, c.caseId, 'stretchers', shop, c.ids)],
      [b18, (c) => setCaseBack(c.m, c.caseId, 'full', shop, c.ids)],
      [w, (c) => setCaseBack(c.m, c.caseId, 'full', shop, c.ids)],
      [b18, (c) => setCaseBase(c.m, c.caseId, 'none', shop, c.ids)],
      [b18, (c) => setCaseBase(c.m, c.caseId, 'notched', shop, c.ids)],
      [w, (c) => setCaseBase(c.m, c.caseId, 'separate', shop, c.ids)],
      [w, (c) => setCaseBase(c.m, c.caseId, 'notched', shop, c.ids)],
      ...(['rabbet', 'screws', 'dowels', 'pocket_screws', 'dovetails'] as const).flatMap((joint): Edit[] => [
        [b18, (c) => setCaseJoint(c.m, c.caseId, joint, c.ids)],
        [w, (c) => setCaseJoint(c.m, c.caseId, joint, c.ids)],
      ]),
      ...(['mt', 'loose', 'dowels'] as const).map((joint): Edit => [b18, (c) => setFaceFrameJoint(c.m, c.ffId, joint, shop, c.ids)]),
    ]
    for (const [c, edit] of edits) {
      const ops = edit(c)
      expect(ops.length).toBeGreaterThan(0)
      const after = roundTrip(c.m, ops)
      expect(ruleErrors(after)).toEqual([])
    }
  })

  it('and the way back: notched → separate or none, solid → stretchers, mt → loose or dowels', () => {
    const c = cabinet(B18, 'b18')
    const notched = change(c.m, setCaseBase(c.m, c.caseId, 'notched', shop, c.ids))
    const solid = change(c.m, setCaseTop(c.m, c.caseId, 'solid', shop, c.ids))
    const mt = change(c.m, setFaceFrameJoint(c.m, c.ffId, 'mt', shop, c.ids))
    const edits: [Model, Op[]][] = [
      [notched, setCaseBase(notched, c.caseId, 'separate', shop, c.ids)],
      [notched, setCaseBase(notched, c.caseId, 'none', shop, c.ids)],
      [solid, setCaseTop(solid, c.caseId, 'stretchers', shop, c.ids)],
      [mt, setFaceFrameJoint(mt, c.ffId, 'loose', shop, c.ids)],
      [mt, setFaceFrameJoint(mt, c.ffId, 'dowels', shop, c.ids)],
    ]
    for (const [m, ops] of edits) {
      expect(ops.length).toBeGreaterThan(0)
      expect(ruleErrors(roundTrip(m, ops))).toEqual([])
    }
  })

  it('the choice a cabinet already has changes nothing', () => {
    const { m, ids, caseId, ffId } = cabinet(B18, 'b18')
    expect(setCaseTop(m, caseId, 'stretchers', shop, ids)).toEqual([])
    expect(setCaseBack(m, caseId, 'inset', shop, ids)).toEqual([])
    expect(setCaseBase(m, caseId, 'separate', shop, ids)).toEqual([])
    expect(setCaseJoint(m, caseId, 'dado', ids)).toEqual([])
    expect(setFaceFrameJoint(m, ffId, 'pocket_screws', shop, ids)).toEqual([])
    // Nor does an edit of a block that isn't a case or a face frame.
    expect(setCaseTop(m, ffId, 'solid', shop, ids)).toEqual([])
    expect(setFaceFrameJoint(m, caseId, 'mt', shop, ids)).toEqual([])
  })
})

describe("makeCabinetOps builds How I build's choices", () => {
  const mine: ShopDefaults = { ...shop, cases: { ...shop.cases, back: 'full', base: 'notched', joint: 'screws', ff_joint: 'mt' } }

  it('a base cabinet: notched sides, a full back, a screwed case and a mortise-and-tenon face frame', () => {
    const { m, caseId, ffId } = cabinet(B18, 'b18', mine)
    expect(caseOf(m).choices).toEqual({ top: 'stretchers', back: 'full', base: 'notched', joint: 'screws' })
    // Notched sides run to the floor and start at the full back's front face.
    for (const side of ['Left side', 'Right side']) expect(cut(part(m, side))).toEqual([side, 34.5, 22.75, 0.75])
    expect(cut(part(m, 'Toe kick'))).toEqual(['Toe kick', 16, 4, 0.75])
    expect(m.boards.some((b) => /^Base|base rail/.test(b.name))).toBe(false)
    const back = part(m, 'Back')
    expectBox(back, [0.25, 17.75], [0, 34.5], [0, 0.5])
    expect(back.species).toBe('spc_bb_ply_12')
    expect(number(m, caseId, 'back_t')?.value).toBe(0.5)
    expect(between(m, 'Left side', 'Back')).toMatchObject([{ type: 'butt', params: { fastener: 'screw' } }])
    // Screwed: the bottom and stretchers run between the sides.
    expect(cut(part(m, 'Bottom'))).toEqual(['Bottom', 16, 22.75, 0.75])
    expect(between(m, 'Right side', 'Front stretcher')).toMatchObject([{ type: 'butt', params: { fastener: 'screw' } }])
    // A mortise-and-tenon face frame, its tenon numbers its own.
    expect(number(m, ffId, 'tenon_len')).toMatchObject({ value: 0.875, rule: tenonLenRule(shop) })
    expect(cut(part(m, 'Top rail'))).toEqual(['Top rail', 16.75, 1.5, 0.75])
    expect(between(m, 'Left stile', 'Bottom rail')).toMatchObject([{ type: 'mortise_tenon', params: { loose: false } }])
    expect(ruleErrors(m)).toEqual([])

    // One batch as validateOps hands it over, each part with the name the layout gives it.
    const ops = makeCabinetOps(B18, mine, seqIds('b18'))
    const checked = validateOps(ops, makeEmptyModel('mdl_test', 'Test'))
    expect(checked.errors).toEqual([])
    expect(checked.ops).toEqual(ops)
    expect(nameOps(makeEmptyModel('mdl_test', 'Test'), ops)).toEqual([])
  })

  it("a wall cabinet keeps no base whatever How I build's base is", () => {
    const { m } = cabinet(W3030, 'w3030', mine)
    expect(caseOf(m).choices).toEqual({ top: 'solid', back: 'full', base: 'none', joint: 'screws' })
    expect(m.boards.some((b) => /^Base|base rail|Toe kick/.test(b.name))).toBe(false)
    expect(cut(part(m, 'Top'))).toEqual(['Top', 28, 10.75, 0.75])
    expect(ruleErrors(m)).toEqual([])
  })
})
