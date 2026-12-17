import { describe, it, expect } from 'vitest'
import {
  CURRENT_DOC_VERSION,
  HardwareTypeSchema,
  SHOP_DEFAULTS,
  blockRefusals,
  evaluateRules,
  frameBlock,
  generateCutlist,
  invertOps,
  removeSplit,
  seqIds,
  setSplitCount,
  splitSection,
  upgradeDoc,
  validateOps,
} from '../../../index.js'
import type { Board, FrameBlock, HardwarePlacement, HardwareType, Model, Op, Section } from '../../../index.js'
import { THREE_PANEL_DOOR_OPS } from '../legacy/threePanelDoor.js'
import { SHAKER_CABINET_DOOR_OPS } from '../legacy/shakerCabinetDoor.js'
import { SLAB_DOOR_OPS } from '../legacy/slabDoor.js'
import { OPTS, build, change, roundTrip } from './helpers.js'

// Converting existing doors (build 1, Task 10; door design §5.8): a door saved before the block
// records, its middle rails one repeated board and its panels one repeated panel, comes back in the
// block form, every old id kept, and with the same cut list.

const shop = SHOP_DEFAULTS

// An old door as the server stored it: the old starter's ops, then any batches Brian or Claude
// sent, at document version 2 (before the block records).
function old(ops: unknown[], ...batches: unknown[][]): Model {
  let m = build(ops)
  for (const batch of batches) m = change(m, batch)
  return { ...m, doc_version: 2 }
}

// As the library keeps it: the rules' copies left out (evaluation makes them again).
const shelved = (m: Model): Model => ({
  ...m,
  boards: m.boards.filter((b) => !b.generated),
  joints: m.joints.filter((j) => !j.generated),
})

const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const blockOf = (m: Model): FrameBlock => {
  const b = frameBlock(m)
  if (!b) throw new Error('no frame block')
  return b
}
const names = (m: Model): string[] => m.boards.map((b) => b.name)
const rows = (m: Model) => generateCutlist(m, OPTS).rows
const face = (of: string, at: 'min' | 'max') => ({ of, at })

// A converted door is sound: the rules refuse nothing in it and its block names what is there.
function sound(m: Model): void {
  expect(evaluateRules(m).errors).toEqual([])
  expect(blockRefusals({ ...m, blocks: [] }, m)).toEqual([])
}

// What the old fix for "no middle rail" sent (web doorOps removeMiddleRailOps): one rect opening
// inside the frame, the panel moved into it, then the gaps opening and the middle rail taken away.
const REMOVE_MIDDLE_RAIL = [
  {
    op: 'add_opening',
    opening: {
      id: 'opn_one',
      name: 'Panel',
      kind: 'rect',
      plane: 'xy',
      lo: [face('brd_stile_l', 'max'), face('brd_rail_bottom', 'max')],
      hi: [face('brd_stile_r', 'min'), face('brd_rail_top', 'min')],
    },
  },
  { op: 'set_placement', id: 'brd_panel', place: { kind: 'fills', opening: 'opn_one', fit: 'groove' } },
  { op: 'remove_opening', id: 'opn_gaps' },
  { op: 'remove_board', id: 'brd_rail_mid' },
]

// Hardware measured from the door's left and bottom edges: u across, v up.
const HINGE: HardwareType = HardwareTypeSchema.parse({ name: 'Butt hinge, 4″', kind: 'butt_hinge', size: [1, 4, 0.125], unit_cost: null, supplier: null })
const PULL: HardwareType = HardwareTypeSchema.parse({ name: 'Flush pull', kind: 'flush_pull', size: [2, 2, 0.125], unit_cost: null, supplier: null })
const hardware = (id: string, on: string, type: HardwareType, [u, v]: [number, number]): HardwarePlacement => ({
  id,
  type,
  on,
  face: 'front',
  u: { from: 'min', dist: u },
  v: { from: 'min', dist: v },
  placed_by: null,
})

describe('upgradeDoc', () => {
  it('the old three-panel starter converts with the same cut list and every old id', () => {
    const was = old(THREE_PANEL_DOOR_OPS)
    const r = upgradeDoc(was)
    expect(r).toMatchObject({ converted: 'frame', changed: true })
    const d = r.doc
    expect(d.doc_version).toBe(CURRENT_DOC_VERSION)
    sound(d)

    // The same cut list, row for row, every row on the same boards.
    expect(rows(d)).toEqual(rows(was))
    // Every board and joint the old door had, by id and in order; none of them a copy now.
    expect(d.boards.map((b) => b.id)).toEqual(was.boards.map((b) => b.id))
    expect(d.joints.map((j) => j.id)).toEqual(was.joints.map((j) => j.id))
    expect(d.boards.filter((b) => b.generated)).toEqual([])
    expect(d.joints.filter((j) => j.generated)).toEqual([])
    expect(was.boards.filter((b) => b.generated).map((b) => b.id)).toEqual(['brd_rail_mid__1', 'brd_panel__1', 'brd_panel__2'])
    expect(was.joints.filter((j) => j.generated).map((j) => j.id)).toEqual(['jnt_mid_l__1', 'jnt_mid_r__1'])
    // Each part where it was.
    for (const b of was.boards) {
      const now = board(d, b.id)
      for (const k of ['l', 'w', 't'] as const) expect(now.dims[k]).toBeCloseTo(b.dims[k], 9)
      now.transform.pos.forEach((v, i) => expect(v).toBeCloseTo(b.transform.pos[i], 9))
      expect(now.transform.rot).toEqual(b.transform.rot)
    }

    // Each middle rail its own board, part k of 2 between the same anchors, its count no number's.
    const between = { from: face('brd_rail_bottom', 'max'), to: face('brd_rail_top', 'min'), spacing: { kind: 'even' } }
    for (const [k, id] of ['brd_rail_mid', 'brd_rail_mid__1'].entries()) {
      const rail = board(d, id)
      expect(rail.generated).toBeNull()
      expect(rail.place).toMatchObject({ kind: 'axes', y: { rule: 'divide', index: k, count: 2, ...between } })
      expect(rail.links).toEqual({
        'dims.w': 'mid_rail_w',
        'edge_grooves.0.depth': 'groove_d',
        'edge_grooves.0.width': 'groove_w',
        'edge_grooves.1.depth': 'groove_d',
        'edge_grooves.1.width': 'groove_w',
      })
    }
    // Their joints into the stiles are ordinary joints, the copies' with the same ids.
    expect(d.joints.filter((j) => j.b === 'brd_rail_mid__1').map((j) => [j.id, j.a])).toEqual([
      ['jnt_mid_l__1', 'brd_stile_l'],
      ['jnt_mid_r__1', 'brd_stile_r'],
    ])

    // The gaps become three rect openings, the first keeping the old one's id; a panel fills each.
    const sides = [
      ['brd_rail_bottom', 'brd_rail_mid'],
      ['brd_rail_mid', 'brd_rail_mid__1'],
      ['brd_rail_mid__1', 'brd_rail_top'],
    ]
    expect(d.openings).toEqual(
      ['opn_gaps', 'opn_gaps_1', 'opn_gaps_2'].map((id, k) => ({
        id,
        name: 'Panel',
        kind: 'rect',
        plane: 'xy',
        lo: [face('brd_stile_l', 'max'), face(sides[k][0], 'max')],
        hi: [face('brd_stile_r', 'min'), face(sides[k][1], 'min')],
        rabbet: null,
      })),
    )
    const panels = ['brd_panel', 'brd_panel__1', 'brd_panel__2']
    panels.forEach((id, k) => {
      expect(board(d, id).generated).toBeNull()
      expect(board(d, id).place).toEqual({ kind: 'fills', opening: d.openings[k].id, fit: 'groove' })
    })

    // The block: the frame's parts, and a root rails split of 2 using the door's middle rail width.
    const sections: Section[] = panels.map((id, k) => ({
      id: `sec_root_${k}`,
      split: null,
      fill: { kind: 'panel', board: id, opening: d.openings[k].id },
    }))
    expect(d.blocks).toEqual([
      {
        id: 'blk_door',
        type: 'frame',
        use: 'door',
        name: was.name,
        box: { kind: 'piece' },
        parent: null,
        shares: null,
        parts: { stile_l: 'brd_stile_l', stile_r: 'brd_stile_r', rail_top: 'brd_rail_top', rail_bottom: 'brd_rail_bottom' },
        root: {
          id: 'sec_root',
          split: { dir: 'rails', dividers: ['brd_rail_mid', 'brd_rail_mid__1'], spacing: { kind: 'even' }, width: 'mid_rail_w', tenon: null, sections },
          fill: null,
        },
        renamed: [],
      },
    ])

    // The middle rail count is the split's now; every other number is the door's own, as it was.
    const numbers = (m: Model) => m.piece!.numbers.map((n) => [n.name, n.value, n.label, n.group, n.rule, n.follows])
    expect(numbers(d)).toEqual(numbers(was).filter(([name]) => name !== 'mid_rails'))
    for (const n of d.piece!.numbers) expect(n).toMatchObject({ block: 'blk_door', source: 'piece' })

    // The names a door made by the layout edits has (none was given by hand).
    expect(names(d)).toEqual([
      'Left stile',
      'Right stile',
      'Top rail',
      'Bottom rail',
      'Lock rail',
      'Intermediate rail',
      'Panel, bottom section',
      'Panel, middle section',
      'Panel, top section',
    ])
    // Brian's own piece: what the library item says it came from, its notes and its times.
    expect(d.piece!.from).toEqual(was.piece!.from)
    expect(d.meta).toEqual(was.meta)
    expect(d.id).toBe(was.id)
    expect(d.rev).toBe(was.rev)
  })

  it('a door kept without its copies (a library item) converts the same', () => {
    const was = old(THREE_PANEL_DOOR_OPS)
    expect(upgradeDoc(shelved(was))).toEqual(upgradeDoc(was))
    expect(upgradeDoc(JSON.parse(JSON.stringify(shelved(was))))).toEqual(upgradeDoc(was))
  })

  it('hardware on a former copy rail stays on it', () => {
    // Hinges on the left stile; a pull on the second middle rail, as the stored document has it.
    const hinged = old(THREE_PANEL_DOOR_OPS, [
      { op: 'add_hardware', placement: hardware('hwp_hinge_1', 'brd_stile_l', HINGE, [1.5, 8]) },
      { op: 'add_hardware', placement: hardware('hwp_hinge_2', 'brd_stile_l', HINGE, [1.5, 68]) },
    ])
    const was: Model = { ...hinged, hardware: [...hinged.hardware, hardware('hwp_pull', 'brd_rail_mid__1', PULL, [20, 53])] }
    const r = upgradeDoc(was)
    expect(r.converted).toBe('frame')
    const d = r.doc
    sound(d)
    expect(d.hardware).toEqual(was.hardware)
    expect(board(d, 'brd_rail_mid__1').generated).toBeNull()
    // The hinges make the stiles the hinge and lock stiles.
    expect([board(d, 'brd_stile_l').name, board(d, 'brd_stile_r').name]).toEqual(['Hinge stile', 'Lock stile'])

    // The rail is an ordinary part now: its pull moves like any other, and more go on it.
    change(d, [{ op: 'update_hardware', id: 'hwp_pull', patch: { v: { from: 'min', dist: 52.5 } } }])
    change(d, [{ op: 'add_hardware', placement: hardware('hwp_pull_2', 'brd_rail_mid__1', PULL, [24, 53]) }])
    // A third rail, and undone: the pull stays on the rail it was on.
    const ids = seqIds('h')
    const three = roundTrip(d, setSplitCount(d, 'blk_door', 'sec_root', 3, shop, ids))
    expect(three.hardware.find((h) => h.id === 'hwp_pull')!.on).toBe('brd_rail_mid__1')
    expect(blockOf(three).root.split!.dividers.slice(0, 2)).toEqual(['brd_rail_mid', 'brd_rail_mid__1'])
  })

  it('a pocket door whose middle rail was removed converts to one panel', () => {
    const was = old(THREE_PANEL_DOOR_OPS, REMOVE_MIDDLE_RAIL)
    expect(was.boards.some((b) => b.id.startsWith('brd_rail_mid'))).toBe(false)
    const r = upgradeDoc(was)
    expect(r).toMatchObject({ converted: 'frame', changed: true })
    const d = r.doc
    sound(d)
    expect(rows(d)).toEqual(rows(was))
    expect(blockOf(d).root).toEqual({ id: 'sec_root', split: null, fill: { kind: 'panel', board: 'brd_panel', opening: 'opn_one' } })
    expect(d.openings).toEqual(was.openings)
    // The count goes; the door's middle rail width stays (R17), and a new middle rail uses it.
    const nums = d.piece!.numbers.map((n) => n.name)
    expect(nums).not.toContain('mid_rails')
    expect(nums).toContain('mid_rail_w')
    const ids = seqIds('p')
    const railed = roundTrip(d, splitSection(d, 'blk_door', 'sec_root', 'rails', 1, shop, ids))
    expect(blockOf(railed).root.split!.width).toBe('mid_rail_w')
  })

  it('the old Shaker and slab starters convert', () => {
    const shaker = old(SHAKER_CABINET_DOOR_OPS)
    const s = upgradeDoc(shaker)
    expect(s).toMatchObject({ converted: 'frame', changed: true })
    sound(s.doc)
    expect(rows(s.doc)).toEqual(rows(shaker))
    expect(s.doc.boards.map((b) => b.id)).toEqual(shaker.boards.map((b) => b.id))
    expect(s.doc.joints).toEqual(shaker.joints)
    expect(s.doc.openings).toEqual(shaker.openings)
    expect(blockOf(s.doc)).toEqual({
      id: 'blk_door',
      type: 'frame',
      use: 'door',
      name: shaker.name,
      box: { kind: 'piece' },
      parent: null,
      shares: null,
      parts: { stile_l: 'brd_stile_l', stile_r: 'brd_stile_r', rail_top: 'brd_rail_top', rail_bottom: 'brd_rail_bottom' },
      root: { id: 'sec_root', split: null, fill: { kind: 'panel', board: 'brd_panel', opening: 'opn_panel' } },
      renamed: [],
    })
    expect(names(s.doc)).toEqual(names(shaker))
    for (const n of s.doc.piece!.numbers) expect(n).toMatchObject({ block: 'blk_door', source: 'piece' })

    const slab = old(SLAB_DOOR_OPS)
    const l = upgradeDoc(slab)
    expect(l).toMatchObject({ converted: 'slab', changed: true })
    sound(l.doc)
    expect(rows(l.doc)).toEqual(rows(slab))
    expect(l.doc.boards).toEqual(slab.boards)
    expect(l.doc.blocks).toEqual([
      { id: 'blk_door', type: 'slab', name: slab.name, box: { kind: 'piece' }, parent: null, shares: null, parts: { slab: 'brd_slab' }, renamed: [] },
    ])
  })

  it('free boards and a v1 doc come back unconverted, version bumped', () => {
    // Boards Claude built, with no door in them.
    const at = (x: number) => ({ pos: [x, 0, 0], rot: [0, 0, 0] })
    const free = old([
      { op: 'add_board', board: { id: 'brd_top', name: 'Top', species: 'spc_white_oak', dims: { l: 30, w: 12, t: 0.75 }, transform: at(0) } },
      { op: 'add_board', board: { id: 'brd_leg', name: 'Leg', species: 'spc_white_oak', dims: { l: 28, w: 1.5, t: 1.5 }, transform: at(40) } },
    ])
    expect(upgradeDoc(free)).toEqual({ doc: { ...free, doc_version: 3 }, converted: 'none', changed: true })

    // A version 1 document, as it was stored: no piece, openings, hardware or blocks.
    const v1 = {
      id: 'mdl_v1',
      rev: 4,
      name: 'Bench',
      units: 'in',
      boards: [free.boards[0]],
      joints: [],
      groups: [],
      meta: { notes: 'from 2025', created_at: '2025-01-01T00:00:00Z', updated_at: '2025-02-01T00:00:00Z' },
    }
    const r = upgradeDoc(v1)
    expect(r).toEqual({
      doc: { ...v1, doc_version: 3, piece: null, openings: [], hardware: [], blocks: [] },
      converted: 'none',
      changed: true,
    })

    // A document at version 3 comes back as it is.
    const v3 = build(THREE_PANEL_DOOR_OPS)
    expect(upgradeDoc(v3)).toEqual({ doc: v3, converted: 'none', changed: false })
  })

  it('a door the block form can not hold stays as it was, to open as plain boards', () => {
    // Its panel taken out: a section is split or filled.
    const bare = old(SHAKER_CABINET_DOOR_OPS, [{ op: 'remove_board', id: 'brd_panel' }])
    expect(upgradeDoc(bare)).toEqual({ doc: { ...bare, doc_version: 3 }, converted: 'none', changed: true })
    // Its middle rails repeated up to the piece's top edge, not the top rail's: as dividers they
    // wouldn't be fixed to the section they sit in.
    const rail = board(old(THREE_PANEL_DOOR_OPS), 'brd_rail_mid')
    const place = rail.place as Extract<NonNullable<Board['place']>, { kind: 'axes' }>
    const y = { rule: 'repeat', count: 2, from: face('brd_rail_bottom', 'max'), to: face('piece', 'max') }
    const high = old(THREE_PANEL_DOOR_OPS, [{ op: 'set_placement', id: 'brd_rail_mid', place: { ...place, y } }])
    expect(evaluateRules(high).errors).toEqual([])
    expect(upgradeDoc(high)).toEqual({ doc: { ...high, doc_version: 3 }, converted: 'none', changed: true })
  })

  it('converting twice changes nothing', () => {
    const was = old(THREE_PANEL_DOOR_OPS)
    const kept = JSON.parse(JSON.stringify(was))
    const once = upgradeDoc(was)
    expect(was).toEqual(kept) // the document handed in is not touched
    expect(upgradeDoc(was)).toEqual(once)
    expect(upgradeDoc(once.doc)).toEqual({ doc: once.doc, converted: 'none', changed: false })
  })

  it('a renamed rail keeps its name', () => {
    // Claude named the middle rails (the old screen showed one name for all of them) and a panel.
    const was = old(THREE_PANEL_DOOR_OPS, [{ op: 'update_board', id: 'brd_rail_mid', patch: { name: 'Belt rail' } }])
    expect(board(was, 'brd_rail_mid__1').name).toBe('Belt rail 2')
    const d = upgradeDoc(was).doc
    sound(d)
    expect(blockOf(d).renamed).toEqual(['brd_rail_mid', 'brd_rail_mid__1'])
    expect([board(d, 'brd_rail_mid').name, board(d, 'brd_rail_mid__1').name]).toEqual(['Belt rail', 'Belt rail 2'])
    // Parts still named as the old door named them take the new names.
    expect(board(d, 'brd_panel__1').name).toBe('Panel, middle section')

    // A layout edit later (and undone): his names stay, the new rail takes its own.
    const ids = seqIds('n')
    const three = roundTrip(d, setSplitCount(d, 'blk_door', 'sec_root', 3, shop, ids))
    const [low, mid, high] = blockOf(three).root.split!.dividers
    expect([low, mid]).toEqual(['brd_rail_mid', 'brd_rail_mid__1'])
    expect([board(three, low).name, board(three, mid).name, board(three, high).name]).toEqual([
      'Belt rail',
      'Belt rail 2',
      'Intermediate rail',
    ])
    expect(blockOf(three).renamed).toEqual(['brd_rail_mid', 'brd_rail_mid__1'])
  })
})

// A converted door keeps its former copies' ids, `<id>__<k>`, as ordinary parts (R26): undo sends
// them back with add_board and add_joint, and nothing in the door repeats to clash with them.
describe('undo on a converted door', () => {
  const door = (): Model => upgradeDoc(old(THREE_PANEL_DOOR_OPS)).doc

  it('one middle rail fewer, then undo, restores the door exactly', () => {
    const d = door()
    const ops = setSplitCount(d, 'blk_door', 'sec_root', 1, shop, seqIds('u'))
    expect(ops).toContainEqual({ op: 'remove_board', id: 'brd_rail_mid__1' })
    const v = validateOps(ops, d)
    expect(v.errors).toEqual([])
    const inverse: Op[] = invertOps(v.ops, d)
    expect(inverse).toContainEqual(expect.objectContaining({ op: 'add_board', board: expect.objectContaining({ id: 'brd_rail_mid__1' }) }))
    expect(inverse).toContainEqual(expect.objectContaining({ op: 'add_joint', joint: expect.objectContaining({ id: 'jnt_mid_l__1' }) }))
    roundTrip(d, ops)
  })

  it('taking the middle rails out, then undo, restores the door exactly', () => {
    const d = door()
    const ops = removeSplit(d, 'blk_door', 'sec_root', shop, seqIds('u'))
    const after = roundTrip(d, ops)
    expect(after.boards.map((b) => b.id)).not.toContain('brd_rail_mid__1')
  })

  it('a middle rail can not go back to repeating while its former copies are parts', () => {
    const d = door()
    const rail = board(d, 'brd_rail_mid')
    const place = rail.place as Extract<NonNullable<Board['place']>, { kind: 'axes' }>
    const repeat = { rule: 'repeat', count: 2, from: face('brd_rail_bottom', 'max'), to: face('brd_rail_top', 'min') }
    const v = validateOps([{ op: 'set_placement', id: 'brd_rail_mid', place: { ...place, y: repeat } }], d)
    expect(v.ok).toBe(false)
    expect(v.errors.join('\n')).toMatch(
      /Lock rail \(brd_rail_mid\) repeats, and the rules would name its copies brd_rail_mid__1, brd_rail_mid__2 and so on, but Intermediate rail already has the id brd_rail_mid__1/,
    )
  })
})
