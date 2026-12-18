import { describe, it, expect } from 'vitest'
import { fitPanel, frameBlock, generateCutlist, jointLayout, removeSplit, rowOf, seqIds, setDividerPosition, SHOP_DEFAULTS, splitSection, validateOps, worldAABB } from '@tenon/core'
import type { Board, CutlistOpts, CutlistSpecies, FrameBlock, Joint, Model, Op } from '@tenon/core'
import { invertOps } from '../../lib/clientOps.js'
import { railOf, readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import {
  doorMullionCount,
  doorMullionsOps,
  doorThrough,
  haunchDefault,
  haunchOps,
  haunchRefusal,
  jointKindOps,
  MAX_STRIPS,
  midRailCount,
  midRailsOps,
  numberOps,
  panelGrain,
  panelOps,
  shapeNoteOps,
  speciesOps,
  stepStripsOps,
  tenonLen,
  throughOps,
} from '../model/doorOps.js'
import { change, starter } from './fixtures.js'

// The op builders: each edit is built on a starter door, then sent through the engine the way
// the server takes it (change: validateOps must accept it), and the engine's result is checked.

const OAK: CutlistSpecies = { kind: 'solid', cost_bf: 6.5, common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 }
const CHERRY: CutlistSpecies = { kind: 'solid', cost_bf: 8, common_name: 'Black Cherry', shrink_tan_pct: 7.1, shrink_rad_pct: 3.7 }
const OPTS: CutlistOpts = {
  species: { spc_white_oak: OAK, spc_black_cherry: CHERRY },
  wasteFactorSolid: 0.2,
  wasteFactorSheet: 0.1,
  mcSwing: 4,
}

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const board = (m: Model, id: string): Board => must(m.boards.find((b) => b.id === id))
const joint = (m: Model, id: string): Joint => must(m.joints.find((j) => j.id === id))
const num = (m: Model, name: string) => must(m.piece?.numbers.find((n) => n.name === name))
// What a number made by set_number has besides the fields the op gave: no rule, no block or source.
const PLAIN = { rule: null, follows: true, block: null, source: null }
// The rail's own joints (not the rules' copies), whatever their ids now.
const railJoints = (m: Model, railId: string): Joint[] => m.joints.filter((j) => !j.generated && j.b === railId)
const panelsOf = (m: Model): Board[] => doorOf(m).panels.map((id) => board(m, id))
const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails

const layout = (m: Model, jointId: string) => {
  const j = joint(m, jointId)
  if (j.type !== 'mortise_tenon') throw new Error(`${jointId} is not a mortise and tenon`)
  return must(jointLayout(board(m, j.a), board(m, j.b), j.params))
}

// Every create op names what it creates, so undo can find it again.
const createIds = (ops: Op[]): (string | undefined)[] =>
  ops.flatMap((op) =>
    op.op === 'add_board' ? [op.board.id] : op.op === 'add_joint' ? [op.joint.id] : op.op === 'add_opening' ? [op.opening.id] : [],
  )

// What undo does: the batch's inverse, worked out against the model before it, applied to the
// result. Boards, joints, openings and numbers come back (in any order).
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
function expectUndoRestores(before: Model, ops: Op[]): void {
  const after = change(before, ops)
  const inverse = invertOps(ops, before)
  expect(inverse.length).toBeGreaterThan(0)
  const back = change(after, inverse)
  expect(byId(back.boards)).toEqual(byId(before.boards))
  expect(byId(back.joints)).toEqual(byId(before.joints))
  expect(byId(back.openings)).toEqual(byId(before.openings))
  const numbers = (m: Model) => [...(m.piece?.numbers ?? [])].sort((p, q) => p.name.localeCompare(q.name))
  expect(numbers(back)).toEqual(numbers(before))
}

describe('numberOps', () => {
  it('sets one of the piece size three, keeping the other two', () => {
    const m = starter('Three-panel door')
    const ops = numberOps(m, 'size.0', 36)
    expect(ops).toEqual([{ op: 'set_piece_size', size: [36, 80, 1.75] }])
    expect(board(change(m, ops), 'brd_three_panel_3').dims.l).toBe(32)
    expect(numberOps(m, 'size.1', 84)).toEqual([{ op: 'set_piece_size', size: [42, 84, 1.75] }])
    expect(numberOps(m, 'size.2', 2)).toEqual([{ op: 'set_piece_size', size: [42, 80, 2] }])
  })

  it('sets a named number', () => {
    const m = starter('Three-panel door')
    const ops = numberOps(m, 'stile_w', 4.5)
    expect(ops).toEqual([{ op: 'set_number', name: 'stile_w', value: 4.5 }])
    // 42 − 2 × 4 1/2, and the tenon length follows the stile (0.6 of it, down to 1/16″): 2 11/16″ an
    // end. Its How I build rule, by design (R41a).
    expect(board(change(m, ops), 'brd_three_panel_3').dims.l).toBe(38.375)
  })
})

describe('jointKindOps: the three-panel door top rail', () => {
  const m = starter('Three-panel door')
  const door = doorOf(m)

  it('stub: the rail reaches only the groove depth into each stile', () => {
    const ops = jointKindOps(m, door, 'top', 'stub')
    expect(ops.map((o) => o.op)).toEqual(['set_links', 'set_links', 'update_joint', 'update_joint'])
    const after = change(m, ops)
    expect(board(after, 'brd_three_panel_3').dims.l).toBe(33)
    expect(railOf(doorOf(after), 'top')?.kind).toBe('stub')
    // The tenon length link stays (a stub ignores it); the thickness is the groove's.
    expect(joint(after, 'jnt_three_panel_1').links).toEqual({ 'params.depth': 'tenon_len' })
    expect(joint(after, 'jnt_three_panel_1').params).toMatchObject({ stub: true, twin: false, loose: false, haunch: 'none' })
    expect(joint(after, 'jnt_three_panel_1').params).not.toHaveProperty('thickness')
  })

  it('loose: the rail stops at the stiles and the cut list gains the loose tenons', () => {
    const after = change(m, jointKindOps(m, door, 'top', 'loose'))
    expect(board(after, 'brd_three_panel_3').dims.l).toBe(32)
    expect(railOf(doorOf(after), 'top')?.kind).toBe('loose')
    const rows = generateCutlist(after, OPTS).rows.filter(
      (r) => r.boardIds.includes('brd_three_panel_3') && r.notes.some((n) => n.startsWith('loose tenon')),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].finished).toEqual({ l: 5.9375, w: 3.375, t: 0.5 })
    expect(rows[0].qty).toBe(2)
    // The tenon sits where the haunched tenon was (run.cjs #26), with no haunch cut.
    const lay = layout(after, 'jnt_three_panel_1')
    expect(lay.tenonBands).toEqual([[75.5, 78.875]])
    expect(lay.haunchBand).toBeNull()
  })

  it('butt: new joints of type butt, with fresh ids, and the rail stops at the stiles', () => {
    const ops = jointKindOps(m, door, 'top', 'butt')
    expect(ops.map((o) => o.op)).toEqual(['remove_joint', 'remove_joint', 'add_joint', 'add_joint'])
    const ids = createIds(ops)
    expect(ids).toHaveLength(2)
    for (const id of ids) expect(id).toMatch(/^jnt_/)
    expect(ids).not.toContain('jnt_three_panel_1')
    const after = change(m, ops)
    expect(board(after, 'brd_three_panel_3').dims.l).toBe(32)
    const js = railJoints(after, 'brd_three_panel_3')
    expect(js.map((j) => j.type)).toEqual(['butt', 'butt'])
    expect(js.map((j) => j.a).sort()).toEqual(['brd_three_panel_1', 'brd_three_panel_2'])
    expect(railOf(doorOf(after), 'top')?.kind).toBe('butt')
    expectUndoRestores(m, ops)
  })

  it('mt from butt: back to 38, linked to the tenon numbers, haunched', () => {
    const butt = change(m, jointKindOps(m, door, 'top', 'butt'))
    const ops = jointKindOps(butt, doorOf(butt), 'top', 'mt')
    expect(ops.map((o) => o.op)).toEqual(['remove_joint', 'remove_joint', 'add_joint', 'add_joint'])
    const after = change(butt, ops)
    expect(board(after, 'brd_three_panel_3').dims.l).toBe(38)
    const js = railJoints(after, 'brd_three_panel_3')
    expect(js).toHaveLength(2)
    for (const j of js) {
      expect(j.type).toBe('mortise_tenon')
      expect(j.links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
      if (j.type === 'mortise_tenon') expect(j.params).toMatchObject({ haunch: 'square', depth: 3, thickness: 0.5, twin: false, stub: false, loose: false })
    }
    expect(railOf(doorOf(after), 'top')?.kind).toBe('mt')
  })

  it('twin: double tenons, haunched', () => {
    const after = change(m, jointKindOps(m, door, 'top', 'twin'))
    for (const id of ['jnt_three_panel_1', 'jnt_three_panel_2']) {
      expect(joint(after, id).params).toMatchObject({ twin: true, stub: false, loose: false, haunch: 'square' })
    }
    expect(railOf(doorOf(after), 'top')?.kind).toBe('twin')
  })

  it('the middle rails change at both ends of each, and have no haunch', () => {
    const after = change(m, jointKindOps(m, door, MID, 'twin'))
    for (const n of [5, 6, 7, 8]) expect(joint(after, `jnt_three_panel_${n}`).params).toMatchObject({ twin: true, haunch: 'none' })
    expect(railOf(doorOf(after), MID)?.kind).toBe('twin')
    expect(railOf(doorOf(after), 'top')?.kind).toBe('mt')
  })

  it('the kind it already has: nothing to send', () => {
    expect(jointKindOps(m, door, 'top', 'mt')).toEqual([])
    expect(jointKindOps(m, door, 'bottom', 'twin')).toEqual([])
  })
})

describe('jointKindOps: a stub is as thick as the groove is wide', () => {
  // A 3/8″ tenon in the door's 1/2″ groove, so the stub's thickness and the tenon's differ.
  const m = change(starter('Three-panel door'), numberOps(starter('Three-panel door'), 'tenon_t', 0.375))
  const tops = ['jnt_three_panel_1', 'jnt_three_panel_2']
  const topJoints = (after: Model) => railJoints(after, 'brd_three_panel_3')

  it('mt → stub → mt: the groove width, then the tenon thickness and its link again', () => {
    for (const id of tops) expect(layout(m, id).tenonThk).toBe(0.375)

    const toStub = jointKindOps(m, doorOf(m), 'top', 'stub')
    const stub = change(m, toStub)
    for (const id of tops) {
      expect(layout(stub, id).tenonThk).toBe(0.5)
      expect(joint(stub, id).links).not.toHaveProperty(['params.thickness'])
      expect(joint(stub, id).params).not.toHaveProperty('thickness')
    }
    expectUndoRestores(m, toStub)

    const toMt = jointKindOps(stub, doorOf(stub), 'top', 'mt')
    const mt = change(stub, toMt)
    for (const id of tops) {
      expect(layout(mt, id).tenonThk).toBe(0.375)
      expect(joint(mt, id).links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
    }
    expectUndoRestores(stub, toMt)
  })

  it('butt → stub → mt: the same', () => {
    const butt = change(m, jointKindOps(m, doorOf(m), 'top', 'butt'))

    const toStub = jointKindOps(butt, doorOf(butt), 'top', 'stub')
    const stub = change(butt, toStub)
    const stubs = topJoints(stub)
    expect(stubs).toHaveLength(2)
    for (const j of stubs) {
      expect(layout(stub, j.id).tenonThk).toBe(0.5)
      expect(j.links).toEqual({ 'params.depth': 'tenon_len' })
      expect(j.params).not.toHaveProperty('thickness')
    }
    expect(railOf(doorOf(stub), 'top')?.kind).toBe('stub')
    expectUndoRestores(butt, toStub)

    const toMt = jointKindOps(stub, doorOf(stub), 'top', 'mt')
    const mt = change(stub, toMt)
    for (const j of topJoints(mt)) {
      expect(layout(mt, j.id).tenonThk).toBe(0.375)
      expect(j.links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
    }
    expectUndoRestores(stub, toMt)
  })
})

// Final review R64 and R67: a divider's ends are not all alike. Core makes a split with the door's
// tenon at an end into a stile and the split's shorter, blind divider tenon (div_tenon_<k>) at an end
// into anything else; a tenon chosen again after a butt joint goes back to the same two. Layout A on
// the pocket door (its middle rails taken out, one mullion), then a rail in each column.
describe('jointKindOps: each end of a divider takes its own tenon (R67)', () => {
  const BLOCK = 'blk_three_panel_1'
  const ids = seqIds('r67')
  const columns = (x: Model): string[] => must(must(frameBlock(x)).root.split).sections.map((s) => s.id)
  const one = change(starter('Three-panel door'), removeSplit(starter('Three-panel door'), BLOCK, MID))
  const mulled = change(one, splitSection(one, BLOCK, MID, 'mullions', 1, SHOP_DEFAULTS, ids))
  const left = change(mulled, splitSection(mulled, BLOCK, columns(mulled)[0], 'rails', 1, SHOP_DEFAULTS, ids))
  const m = change(left, splitSection(left, BLOCK, columns(left)[1], 'rails', 1, SHOP_DEFAULTS, ids))
  const [leftKey] = columns(m)
  const split = must(must(must(frameBlock(m)).root.split).sections[0].split)
  const [rail] = split.dividers
  const ends = (x: Model) => {
    const door = doorOf(x)
    const into = (j: Joint) => door.partById[j.a].role
    return railJoints(x, rail).map((j) => ({ into: into(j), depth: layout(x, j.id).depth, link: j.links?.['params.depth'] }))
  }

  it('a rail between a stile and the mullion: butt, then a tenon again: 3″ at the stile, the divider tenon at the mullion', () => {
    expect(split.tenon).not.toBeNull()
    const made = ends(m)
    expect(made).toEqual([
      { into: 'stile', depth: 3, link: 'tenon_len' },
      { into: 'mullion', depth: 2.375, link: split.tenon },
    ])
    const butt = change(m, jointKindOps(m, doorOf(m), leftKey, 'butt'))
    const ops = jointKindOps(butt, doorOf(butt), leftKey, 'mt')
    const checked = validateOps(ops, butt)
    expect(checked.ok ? [] : checked.errors).toEqual([])
    expect(ends(change(butt, ops))).toEqual(made)
    expectUndoRestores(butt, ops)
  })
})

// R68: the cabinet doors are made with stub tenons, so their splits have no divider tenon (there was
// no tenon length to shorten). Choosing a tenon on rails either side of a mullion used to give each
// mullion end the door's whole tenon length, and the engine refused the second: the tenons would meet
// inside the mullion. Now choosing a tenon on a split's dividers gives the split its divider tenon
// first (core's splitTenonOps), in the same batch: one undo step.
describe('jointKindOps: a tenon on a stub-tenon door\'s dividers gives their split a divider tenon (R68)', () => {
  const ids = seqIds('r68')
  const m0 = starter('Two panels side by side')
  const BLOCK = must(frameBlock(m0)).id
  const columns = (x: Model): string[] => must(must(frameBlock(x)).root.split).sections.map((s) => s.id)
  const left = change(m0, splitSection(m0, BLOCK, columns(m0)[0], 'rails', 1, SHOP_DEFAULTS, ids))
  const m = change(left, splitSection(left, BLOCK, columns(left)[1], 'rails', 1, SHOP_DEFAULTS, ids))
  const [leftKey, rightKey] = columns(m)
  const splitAt = (x: Model, i: number) => must(must(must(frameBlock(x)).root.split).sections[i].split)
  const railOfSplit = (x: Model, i: number) => splitAt(x, i).dividers[0]
  const ends = (x: Model, rail: string) => {
    const door = doorOf(x)
    return railJoints(x, rail).map((j) => ({ into: door.partById[j.a].role, depth: layout(x, j.id).depth, link: j.links?.['params.depth'] }))
  }
  const accepted = (x: Model, ops: Op[]): Model => {
    const checked = validateOps(ops, x)
    expect(checked.ok ? [] : checked.errors).toEqual([])
    return change(x, ops)
  }

  it('a tenon on the rails either side of the mullion: each rail 1″ into the mullion, the door\'s tenon into the stile', () => {
    expect([splitAt(m, 0).tenon, splitAt(m, 1).tenon]).toEqual([null, null])
    const once = accepted(m, jointKindOps(m, doorOf(m), leftKey, 'mt', SHOP_DEFAULTS))
    const both = accepted(once, jointKindOps(once, doorOf(once), rightKey, 'mt', SHOP_DEFAULTS))
    const [a, b] = [splitAt(both, 0).tenon, splitAt(both, 1).tenon]
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(a).not.toBe(b)
    // The left rail's ends run stile then mullion; the right rail's, mullion then stile.
    const sorted = (xs: ReturnType<typeof ends>) => [...xs].sort((p, q) => p.into.localeCompare(q.into))
    for (const [i, tenon] of [[0, a], [1, b]] as const) {
      expect(sorted(ends(both, railOfSplit(both, i)))).toEqual([
        { into: 'mullion', depth: 1, link: tenon },
        { into: 'stile', depth: 1.3125, link: 'tenon_len' },
      ])
    }
  })

  it('each choice is one undo step, and undo takes the divider tenon away with it', () => {
    const ops = jointKindOps(m, doorOf(m), leftKey, 'mt', SHOP_DEFAULTS)
    expect(ops.filter((op) => op.op === 'set_block')).toHaveLength(1)
    expectUndoRestores(m, ops)
    expect(must(frameBlock(change(change(m, ops), invertOps(ops, m)))).root.split!.sections[0].split!.tenon).toBeNull()
  })

  it('butt, then a tenon: the same divider tenon at the mullion end', () => {
    const butt = accepted(m, jointKindOps(m, doorOf(m), leftKey, 'butt', SHOP_DEFAULTS))
    const after = accepted(butt, jointKindOps(butt, doorOf(butt), leftKey, 'mt', SHOP_DEFAULTS))
    const tenon = splitAt(after, 0).tenon
    expect(tenon).not.toBeNull()
    expect(ends(after, railOfSplit(after, 0))).toEqual(expect.arrayContaining([{ into: 'mullion', depth: 1, link: tenon }]))
    expectUndoRestores(butt, jointKindOps(butt, doorOf(butt), leftKey, 'mt', SHOP_DEFAULTS))
  })

  it('a tenon on the mullion: its ends into the top and bottom rails take the divider tenon', () => {
    const mullion = must(frameBlock(m)).root.id
    const after = accepted(m, jointKindOps(m, doorOf(m), mullion, 'mt', SHOP_DEFAULTS))
    const tenon = must(frameBlock(after)).root.split!.tenon
    expect(tenon).not.toBeNull()
    const mid = must(frameBlock(after)).root.split!.dividers[0]
    expect(ends(after, mid).map((e) => e.link)).toEqual([tenon, tenon])
  })
})

describe('jointKindOps: the Shaker door (stub tenons, no tenon numbers)', () => {
  const m = starter('Shaker cabinet door')
  const door = doorOf(m)

  it('mt adds the tenon numbers, then links the joints to them', () => {
    expect(door.nums.tenon_len).toBeUndefined()
    const ops = jointKindOps(m, door, 'top', 'mt')
    expect(ops.map((o) => o.op)).toEqual(['set_number', 'set_number', 'update_joint', 'update_joint', 'set_links', 'set_links'])
    const after = change(m, ops)
    // 0.6 × 2 1/4″ = 1.35, down to 1 5/16″; 3/4″ ÷ 3 = 1/4″.
    expect(num(after, 'tenon_len')).toEqual({ name: 'tenon_len', label: 'Tenon length', value: 1.3125, group: 'Joints', ...PLAIN })
    expect(num(after, 'tenon_t')).toEqual({ name: 'tenon_t', label: 'Tenon thickness', value: 0.25, group: 'Joints', ...PLAIN })
    for (const id of ['jnt_shaker_1', 'jnt_shaker_2']) {
      const j = joint(after, id)
      expect(j.links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
      expect(j.params).toMatchObject({ depth: 1.3125, thickness: 0.25, stub: false, haunch: 'square' })
    }
    expect(railOf(doorOf(after), 'top')?.kind).toBe('mt')
    expect(board(after, 'brd_shaker_3').dims.l).toBe(10.5 + 2 * 1.3125)
    expectUndoRestores(m, ops)
  })

  it('a second rail to mt reuses the numbers', () => {
    const first = change(m, jointKindOps(m, door, 'top', 'mt'))
    const ops = jointKindOps(first, doorOf(first), 'bottom', 'loose')
    expect(ops.map((o) => o.op)).toEqual(['update_joint', 'update_joint', 'set_links', 'set_links'])
    const after = change(first, ops)
    expect(railOf(doorOf(after), 'bottom')?.kind).toBe('loose')
    expect(joint(after, 'jnt_shaker_3').links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
  })
})

describe('throughOps', () => {
  const m = starter('Three-panel door')
  const door = doorOf(m)

  it('through: every tenon and double tenon goes through the stile', () => {
    const ops = throughOps(m, door, true)
    const after = change(m, ops)
    expect(board(after, 'brd_three_panel_3').dims.l).toBe(42)
    for (const j of after.joints) {
      if (j.type === 'mortise_tenon') expect(j.params.through).toBe(true)
    }
    expect(doorOf(after).groups.every((r) => r.through)).toBe(true)
  })

  it('back to blind', () => {
    const through = change(m, throughOps(m, door, true))
    const after = change(through, throughOps(through, doorOf(through), false))
    expect(board(after, 'brd_three_panel_3').dims.l).toBe(38)
    expect(doorOf(after).groups.some((r) => r.through)).toBe(false)
  })

  it('patches only tenons and double tenons', () => {
    const stub = change(m, jointKindOps(m, door, 'top', 'stub'))
    const ops = throughOps(stub, doorOf(stub), true)
    const ids = ops.map((o) => (o.op === 'update_joint' ? o.id : ''))
    expect(ids).toEqual(['jnt_three_panel_3', 'jnt_three_panel_4', 'jnt_three_panel_5', 'jnt_three_panel_6', 'jnt_three_panel_7', 'jnt_three_panel_8'])
    expect(board(change(stub, ops), 'brd_three_panel_3').dims.l).toBe(33)
  })
})

describe('through is the whole door’s', () => {
  const m = starter('Three-panel door')
  const lengths = (after: Model) => ['brd_three_panel_3', 'brd_three_panel_4', 'brd_three_panel_6'].map((id) => board(after, id).dims.l)
  // Each step accepted, and its undo giving back the door before it.
  const step = (before: Model, ops: Op[]): Model => {
    expectUndoRestores(before, ops)
    return change(before, ops)
  }

  it('through, top rail to stub, blind, top rail back to a tenon: blind like the rest', () => {
    const through = step(m, throughOps(m, doorOf(m), true))
    expect(lengths(through)).toEqual([42, 42, 42])

    const stub = step(through, jointKindOps(through, doorOf(through), 'top', 'stub'))
    // A stub has no through form: it doesn't read as through, whatever its joints still say.
    expect(railOf(doorOf(stub), 'top')?.through).toBe(false)
    expect(doorThrough(doorOf(stub))).toBe(true)

    const blindOps = throughOps(stub, doorOf(stub), false)
    // The stub's leftover flag is cleared too, so it can't come back with the tenon.
    expect(blindOps.map((o) => (o.op === 'update_joint' ? o.id : ''))).toEqual([
      'jnt_three_panel_1',
      'jnt_three_panel_2',
      'jnt_three_panel_3',
      'jnt_three_panel_4',
      'jnt_three_panel_5',
      'jnt_three_panel_6',
      'jnt_three_panel_7',
      'jnt_three_panel_8',
    ])
    const blind = step(stub, blindOps)
    expect(doorThrough(doorOf(blind))).toBe(false)

    const mt = step(blind, jointKindOps(blind, doorOf(blind), 'top', 'mt'))
    expect(lengths(mt)).toEqual([38, 38, 38])
    expect(doorOf(mt).groups.map((r) => r.through)).toEqual([false, false, false])
    for (const j of mt.joints) if (j.type === 'mortise_tenon') expect(j.params.through).not.toBe(true)
    for (const id of ['jnt_three_panel_1', 'jnt_three_panel_2']) expect(layout(mt, id).through).toBe(false)
  })

  it('a rail made a tenon on a through door goes through like the rest', () => {
    const through = step(m, throughOps(m, doorOf(m), true))
    const butt = step(through, jointKindOps(through, doorOf(through), 'top', 'butt'))
    expect(board(butt, 'brd_three_panel_3').dims.l).toBe(32)
    expect(doorThrough(doorOf(butt))).toBe(true)

    const mt = step(butt, jointKindOps(butt, doorOf(butt), 'top', 'mt'))
    expect(lengths(mt)).toEqual([42, 42, 42])
    expect(railOf(doorOf(mt), 'top')?.through).toBe(true)
    for (const j of railJoints(mt, 'brd_three_panel_3')) {
      if (j.type === 'mortise_tenon') expect(j.params.through).toBe(true)
    }

    // And from a stub, the same.
    const stub = step(through, jointKindOps(through, doorOf(through), 'top', 'stub'))
    const twin = step(stub, jointKindOps(stub, doorOf(stub), 'top', 'twin'))
    expect(lengths(twin)).toEqual([42, 42, 42])
    expect(railOf(doorOf(twin), 'top')?.through).toBe(true)
  })

  it('blind until a tenon rail goes through; a door with no tenon rail is blind', () => {
    expect(doorThrough(doorOf(starter('Shaker cabinet door')))).toBe(false)
    expect(doorThrough(doorOf(m))).toBe(false)
  })
})

describe('haunches', () => {
  const m = starter('Three-panel door')
  const door = doorOf(m)

  it('haunchOps sets the haunch on both ends of the rail, and null puts it back', () => {
    const ops = haunchOps(door, 'top', 1.25)
    expect(ops).toEqual([
      { op: 'update_joint', id: 'jnt_three_panel_1', patch: { params: { haunch_len: 1.25 } } },
      { op: 'update_joint', id: 'jnt_three_panel_2', patch: { params: { haunch_len: 1.25 } } },
    ])
    const after = change(m, ops)
    for (const id of ['jnt_three_panel_1', 'jnt_three_panel_2']) expect(layout(after, id).haunchBand?.[0]).toBeCloseTo(78.75, 9)
    expect(railOf(doorOf(after), 'top')?.haunchLen).toBe(1.25)
    const reset = change(after, haunchOps(doorOf(after), 'top', null))
    for (const id of ['jnt_three_panel_1', 'jnt_three_panel_2']) expect(layout(reset, id).haunchBand?.[0]).toBeCloseTo(78.875, 9)
    expect(railOf(doorOf(reset), 'top')?.haunchLen).toBeNull()
  })

  it('haunchDefault is a quarter of the rail inside its groove, from the joint layout', () => {
    expect(haunchDefault(m, door, 'top')).toBeCloseTo(1.125, 9)
    expect(haunchDefault(m, door, 'bottom')).toBeCloseTo(2.375, 9)
    // Your own haunch doesn't move the default.
    const yours = change(m, haunchOps(door, 'top', 1.25))
    expect(haunchDefault(yours, doorOf(yours), 'top')).toBeCloseTo(1.125, 9)
  })

  it('haunchRefusal', () => {
    expect(haunchRefusal(m, door, 'top', 0.1)).toBe(
      'A haunch under 1/8″ won’t fill the groove. For no haunch, pick a stub tenon or a loose tenon.',
    )
    expect(haunchRefusal(m, door, 'bottom', 9)).toBe(
      'A 9″ haunch leaves only 1/2″ for the two tenons and the stub between them. Keep the haunch 8 3/8″ or less.',
    )
    expect(haunchRefusal(m, door, 'top', 4.25)).toBe('A 4 1/4″ haunch leaves only 1/4″ for the tenon. Keep the haunch 4″ or less.')
    expect(haunchRefusal(m, door, 'top', 1.25)).toBeNull()
    expect(haunchRefusal(m, door, 'top', 4)).toBeNull()
    expect(haunchRefusal(m, door, 'top', Number.NaN)).toMatch(/^A haunch under 1\/8″/)
  })
})

describe('speciesOps', () => {
  it('changes every board but the mirror, which follows', () => {
    const m = starter('Three-panel door')
    const ops = speciesOps(m, 'spc_black_cherry')
    const targets = ops.map((o) => (o.op === 'update_board' ? o.id : ''))
    expect(targets).toEqual(['brd_three_panel_1', 'brd_three_panel_3', 'brd_three_panel_4', 'brd_three_panel_6', 'brd_three_panel_7', 'brd_three_panel_8', 'brd_three_panel_9', 'brd_three_panel_10'])
    for (const o of ops) expect(o).toMatchObject({ op: 'update_board', patch: { species: 'spc_black_cherry' } })
    const after = change(m, ops)
    for (const b of after.boards) expect(b.species).toBe('spc_black_cherry')
    expect(board(after, 'brd_three_panel_2').species).toBe('spc_black_cherry')
    expect(doorOf(after).species).toBe('spc_black_cherry')
  })

  it('the wood it already is: nothing to send', () => {
    expect(speciesOps(starter('Three-panel door'), 'spc_white_oak')).toEqual([])
  })
})

describe('panelOps', () => {
  const m = starter('Three-panel door')
  const door = doorOf(m)
  const fit = (after: Model) => fitPanel(board(after, 'brd_three_panel_8'), OAK, 4)

  it('cut humid: the blank keeps all of the movement, on every panel', () => {
    const ops = panelOps(m, door, { cut_at: 'humid' })
    expect(ops).toEqual(
      [8, 9, 10].map((n) => ({
        op: 'update_board',
        id: `brd_three_panel_${n}`,
        patch: { panel_fit: { groove_depth: 0.5, groove_width: 0.5, cut_at: 'humid' } },
      })),
    )
    const after = change(m, ops)
    expect(fit(after).w).toBe(19 + 11 / 32)
    for (const p of panelsOf(after)) expect(p.panel_fit?.cut_at).toBe('humid')
  })

  it('grain up and down: a quarter turn of every panel, without its sizes', () => {
    const ops = panelOps(m, door, { grain: 'updown' })
    expect(ops).toEqual(
      [8, 9, 10].map((n) => {
        const id = `brd_three_panel_${n}`
        return { op: 'update_board', id, patch: { transform: { pos: board(m, id).transform.pos, rot: [0, 0, 90] } } }
      }),
    )
    const after = change(m, ops)
    expect(board(after, 'brd_three_panel_8').transform.rot).toEqual([0, 0, 90])
    // Still the same opening: 32 across, 18 1/3 up, now along its length.
    expect(board(after, 'brd_three_panel_8').dims.l).toBeCloseTo(55 / 3, 9)
    expect(board(after, 'brd_three_panel_8').dims.w).toBe(32)
    // And back across.
    const back = change(after, panelOps(after, doorOf(after), { grain: 'across' }))
    expect(board(back, 'brd_three_panel_8').transform.rot).toEqual([0, 0, 0])
    expect(panelOps(m, door, { grain: 'across' })).toEqual([])
  })

  it('strips: one strip is no glue-up', () => {
    const one = change(m, panelOps(m, door, { strips: 1 }))
    expect(board(one, 'brd_three_panel_8').glue_up).toBeNull()
    const five = change(m, panelOps(m, door, { strips: 5 }))
    expect(board(five, 'brd_three_panel_8').glue_up?.strips).toBe(5)
    // From one board back to strips.
    const two = change(one, panelOps(one, doorOf(one), { strips: 2 }))
    expect(board(two, 'brd_three_panel_8').glue_up?.strips).toBe(2)
  })

  it('quartersawn stock moves less', () => {
    const after = change(m, panelOps(m, door, { sawn: 'quarter' }))
    expect(board(after, 'brd_three_panel_8').sawn).toBe('quarter')
    expect(fit(after).movement).toBe(3 / 16)
  })

  it('several choices in one batch: the sizes for every panel, then the turns', () => {
    const ops = panelOps(m, door, { sawn: 'quarter', cut_at: 'mid', grain: 'updown' })
    const fields = ['panel_fit', 'sawn']
    expect(ops.map((o) => (o.op === 'update_board' ? Object.keys(o.patch).sort() : []))).toEqual([fields, fields, fields, ['transform'], ['transform'], ['transform']])
    const after = change(m, ops)
    const p = board(after, 'brd_three_panel_8')
    expect([p.sawn, p.panel_fit?.cut_at, p.transform.rot]).toEqual(['quarter', 'mid', [0, 0, 90]])
  })
})

describe('shapeNoteOps', () => {
  const m = starter('Three-panel door')
  const door = doorOf(m)

  it("each panel's note is its own (they are separate boards, not copies)", () => {
    const ops = shapeNoteOps(door, 'brd_three_panel_9', 'Arched top, 2″ rise')
    expect(ops).toEqual([{ op: 'update_board', id: 'brd_three_panel_9', patch: { shape_note: 'Arched top, 2″ rise' } }])
    const after = change(m, ops)
    expect(board(after, 'brd_three_panel_9').shape_note).toBe('Arched top, 2″ rise')
    expect(board(after, 'brd_three_panel_8').shape_note).toBeNull()
  })

  it("a mirror's note goes on what it mirrors", () => {
    const ops = shapeNoteOps(door, 'brd_three_panel_2', 'Curved outer edge')
    expect(ops).toEqual([{ op: 'update_board', id: 'brd_three_panel_1', patch: { shape_note: 'Curved outer edge' } }])
    const after = change(m, ops)
    expect(board(after, 'brd_three_panel_1').shape_note).toBe('Curved outer edge')
    expect(board(after, 'brd_three_panel_2').shape_note).toBe('Curved outer edge')
  })

  it('null clears it', () => {
    const noted = change(m, shapeNoteOps(door, 'brd_three_panel_3', 'Arched'))
    const ops = shapeNoteOps(doorOf(noted), 'brd_three_panel_3', null)
    expect(ops).toEqual([{ op: 'update_board', id: 'brd_three_panel_3', patch: { shape_note: null } }])
    expect(board(change(noted, ops), 'brd_three_panel_3').shape_note).toBeNull()
  })

  it('a part the door does not have: nothing to send', () => {
    expect(shapeNoteOps(door, 'brd_nope', 'x')).toEqual([])
  })
})

describe('middle rails: the rails the root section is split by', () => {
  const m = starter('Three-panel door')
  const ids = () => seqIds('t')

  it('midRailCount counts them; none on a filled root or a root split by mullions', () => {
    expect(midRailCount(m)).toBe(2)
    expect(midRailCount(starter('Shaker cabinet door'))).toBeNull()
    expect(midRailCount(starter('Two panels side by side'))).toBeNull()
    expect(midRailCount(starter('Slab door'))).toBeNull()
  })

  it('midRailsOps: one more, one fewer, none takes the split away, one splits a filled root', () => {
    const three = change(m, midRailsOps(m, 3, SHOP_DEFAULTS, ids()))
    expect(midRailCount(three)).toBe(3)
    expect(doorOf(three).panels).toHaveLength(4)
    const none = change(m, midRailsOps(m, 0, SHOP_DEFAULTS, ids()))
    expect(midRailCount(none)).toBeNull()
    expect(doorOf(none).panels).toHaveLength(1)
    expect(midRailsOps(none, 0, SHOP_DEFAULTS, ids())).toEqual([])
    const one = change(none, midRailsOps(none, 1, SHOP_DEFAULTS, ids()))
    expect(midRailCount(one)).toBe(1)
    expect(midRailsOps(m, 2, SHOP_DEFAULTS, ids())).toEqual([]) // the count it has
    expect(midRailsOps(m, 1.5, SHOP_DEFAULTS, ids())).toEqual([])
    expect(midRailsOps(m, -1, SHOP_DEFAULTS, ids())).toEqual([])
    expectUndoRestores(m, midRailsOps(m, 0, SHOP_DEFAULTS, ids()))
  })
})

// The numbers column's "Mullions": mullions across the whole door (Brian, 2026-12-18: "you add
// mullions for the entire door"). With middle rails, the rails run through and every panel between
// them takes the same mullions, lined up; with none, they run from the top rail to the bottom rail.
describe('mullions across the whole door', () => {
  let made = 0
  const ids = () => seqIds(`w${made++}`) // each edit its own ids, as the screen's are
  const blockOf = (m: Model): FrameBlock => must(frameBlock(m))
  // The door's rows: the panels between its middle rails, low first; the root when it has none.
  const rows = (m: Model) => {
    const root = blockOf(m).root
    return root.split?.dir === 'rails' ? rowOf(root) : [root]
  }
  // Each row's mullions' centres across the door, in inches from its left edge.
  const centres = (m: Model): number[][] =>
    rows(m).map((r) =>
      (r.split?.dir === 'mullions' ? r.split.dividers : []).map((id) => {
        const box = worldAABB(board(m, id))
        return (box.min[0] + box.max[0]) / 2
      }),
    )
  const widths = (m: Model) => new Set(rows(m).flatMap((r) => (r.split ? [r.split.width] : [])))
  const step = (m: Model, count: number) => {
    const ops = doorMullionsOps(m, count, SHOP_DEFAULTS, ids())
    expectUndoRestores(m, ops)
    return change(m, ops)
  }

  it('counts the mullions every panel has; none when they differ, or on a slab', () => {
    expect(doorMullionCount(starter('Three-panel door'))).toBe(0)
    expect(doorMullionCount(starter('Shaker cabinet door'))).toBe(0)
    expect(doorMullionCount(starter('Two panels side by side'))).toBe(1)
    expect(doorMullionCount(starter('Four-panel door'))).toBe(1)
    expect(doorMullionCount(starter('Six-panel door'))).toBe(1)
    expect(doorMullionCount(starter('Two over one'))).toBeNull() // a mullion in the top panel only
    expect(doorMullionCount(starter('Slab door'))).toBeNull()
  })

  it('one on the three-panel door: a mullion in each panel, all at the door’s centre, sharing one width', () => {
    const m = starter('Three-panel door')
    const one = step(m, 1)
    expect(doorMullionCount(one)).toBe(1)
    expect(doorOf(one).panels).toHaveLength(6)
    expect(centres(one)).toEqual([[21], [21], [21]])
    expect(widths(one).size).toBe(1)
    expect(midRailCount(one)).toBe(2) // the rails run through
  })

  it('two, then one, then none: the rows stay lined up, and none is the three panels again', () => {
    const m = starter('Three-panel door')
    const two = step(step(m, 1), 2)
    expect(doorMullionCount(two)).toBe(2)
    expect(doorOf(two).panels).toHaveLength(9)
    const [low, ...others] = centres(two)
    expect(low).toHaveLength(2)
    for (const row of others) row.forEach((x, i) => expect(x).toBeCloseTo(low[i], 9))
    const one = step(two, 1)
    expect(centres(one)).toEqual([[21], [21], [21]])
    const none = step(one, 0)
    expect(doorMullionCount(none)).toBe(0)
    expect(doorOf(none).panels).toHaveLength(3)
    expect(none.piece?.numbers.map((n) => n.name).sort()).toEqual(m.piece?.numbers.map((n) => n.name).sort())
  })

  it('one on a one-panel door: a mullion from the top rail to the bottom rail', () => {
    const m = starter('Shaker cabinet door')
    const one = step(m, 1)
    expect(blockOf(one).root.split?.dir).toBe('mullions')
    expect(doorOf(one).panels).toHaveLength(2)
    expect(centres(one)).toEqual([[7.5]])
    expect(doorMullionCount(step(one, 0))).toBe(0)
  })

  it('the six-panel door’s rows, its rails set at 36″ and 60″: two in every row', () => {
    const two = step(starter('Six-panel door'), 2)
    expect(doorMullionCount(two)).toBe(2)
    expect(doorOf(two).panels).toHaveLength(9)
  })

  it('nothing to change: the count it has, not a whole number, panels that differ, a mullion set at a place', () => {
    const m = starter('Four-panel door')
    expect(doorMullionsOps(m, 1, SHOP_DEFAULTS, ids())).toEqual([])
    expect(doorMullionsOps(m, 1.5, SHOP_DEFAULTS, ids())).toEqual([])
    expect(doorMullionsOps(m, -1, SHOP_DEFAULTS, ids())).toEqual([])
    expect(doorMullionsOps(starter('Two over one'), 2, SHOP_DEFAULTS, ids())).toEqual([])
    expect(doorMullionsOps(starter('Slab door'), 1, SHOP_DEFAULTS, ids())).toEqual([])
    const blk = blockOf(m)
    const [lower] = rows(m)
    const set = change(m, setDividerPosition(m, blk.id, lower.split!.dividers[0], 10, SHOP_DEFAULTS, ids()))
    expect(doorMullionCount(set)).toBeNull()
    expect(doorMullionsOps(set, 2, SHOP_DEFAULTS, ids())).toEqual([])
  })

  it('the middle rails keep the door’s mullions: a new panel gets them, and no rails leaves them full height', () => {
    const m = starter('Four-panel door') // one middle rail, a mullion in each panel
    const more = change(m, midRailsOps(m, 2, SHOP_DEFAULTS, ids()))
    expect(midRailCount(more)).toBe(2)
    expect(doorMullionCount(more)).toBe(1)
    expect(doorOf(more).panels).toHaveLength(6)
    expect(widths(more).size).toBe(1)
    expectUndoRestores(m, midRailsOps(m, 2, SHOP_DEFAULTS, ids()))

    const none = change(m, midRailsOps(m, 0, SHOP_DEFAULTS, ids()))
    expect(midRailCount(none)).toBeNull()
    expect(blockOf(none).root.split?.dir).toBe('mullions')
    expect(doorMullionCount(none)).toBe(1)
    expect(doorOf(none).panels).toHaveLength(2)
    expectUndoRestores(m, midRailsOps(m, 0, SHOP_DEFAULTS, ids()))
  })

  it('a middle rail on a door whose mullions run full height: the rail runs through, a mullion above and below', () => {
    const m = starter('Two panels side by side')
    const one = change(m, midRailsOps(m, 1, SHOP_DEFAULTS, ids()))
    expect(midRailCount(one)).toBe(1)
    expect(doorMullionCount(one)).toBe(1)
    expect(doorOf(one).panels).toHaveLength(4)
    expect(centres(one)).toEqual([[12], [12]])
    expectUndoRestores(m, midRailsOps(m, 1, SHOP_DEFAULTS, ids()))
  })
})

describe('the slab door’s strips', () => {
  it('panelOps glues the slab from strips like a panel: one strip is no glue-up', () => {
    const slab = starter('Slab door')
    const d = doorOf(slab)
    expect(board(slab, 'brd_slab_1').glue_up?.strips).toBe(3)
    const five = change(slab, panelOps(slab, d, { strips: 5 }))
    expect(board(five, 'brd_slab_1').glue_up?.strips).toBe(5)
    const one = change(slab, panelOps(slab, d, { strips: 1 }))
    expect(board(one, 'brd_slab_1').glue_up).toBeNull()
    expect(panelOps(slab, d, { strips: 3 })).toEqual([])
    // the slab is not a frame's panel: its stock has no grooves to fit
    expect(panelOps(slab, d, { cut_at: 'humid' })).toEqual([])
  })
})

describe('tenonLen', () => {
  it('is the door’s tenon length, or the one choosing a tenon would make (0.6 of the stile, down to 1/16″)', () => {
    const pocket = starter('Three-panel door')
    expect(tenonLen(pocket, doorOf(pocket))).toBe(3)
    const shaker = starter('Shaker cabinet door')
    expect(tenonLen(shaker, doorOf(shaker))).toBe(1 + 5 / 16)
    // and it is what the batch that makes one sets
    const made = change(shaker, jointKindOps(shaker, doorOf(shaker), 'top', 'mt'))
    expect(num(made, 'tenon_len').value).toBe(1 + 5 / 16)
    expect(tenonLen(slabOf(), doorOf(slabOf()))).toBe(0)
  })
})

const slabOf = (): Model => starter('Slab door')

describe('panelGrain and stepStripsOps', () => {
  it('panelGrain says which way the grain runs, and follows a turn', () => {
    const m = starter('Three-panel door')
    expect(panelGrain(board(m, 'brd_three_panel_8'))).toBe('across')
    const turned = change(m, panelOps(m, doorOf(m), { grain: 'updown' }))
    expect(panelGrain(board(turned, 'brd_three_panel_8'))).toBe('updown')
    expect(panelGrain({ ...board(m, 'brd_three_panel_8'), transform: { pos: [0, 0, 0], rot: [0, 90, 0] } })).toBeNull()
  })

  it('stepStripsOps: one more or fewer on the panel or the slab, and nothing past 1 or 12', () => {
    const m = starter('Three-panel door')
    const d = doorOf(m)
    expect(change(m, stepStripsOps(m, d, 1)).boards.find((b) => b.id === 'brd_three_panel_8')?.glue_up?.strips).toBe(5)
    expect(change(m, stepStripsOps(m, d, -1)).boards.find((b) => b.id === 'brd_three_panel_8')?.glue_up?.strips).toBe(3)
    const slab = starter('Slab door')
    const down = (x: Model, n: number): Model => (n === 0 ? x : down(change(x, stepStripsOps(x, doorOf(x), -1)), n - 1))
    const one = down(slab, 2)
    expect(board(one, 'brd_slab_1').glue_up).toBeNull()
    expect(stepStripsOps(one, doorOf(one), -1)).toEqual([])
    const up = (x: Model, n: number): Model => (n === 0 ? x : up(change(x, stepStripsOps(x, doorOf(x), 1)), n - 1))
    const twelve = up(slab, 9)
    expect(board(twelve, 'brd_slab_1').glue_up?.strips).toBe(MAX_STRIPS)
    expect(stepStripsOps(twelve, doorOf(twelve), 1)).toEqual([])
  })
})
