import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  findSection,
  fitPanel,
  frameBlock,
  generateCutlist,
  makeEmptyModel,
  makeFrameDoorOps,
  makeSlabDoorOps,
  partRoles,
  randomIds,
  sectionBounds,
  seqIds,
  validateOps,
} from '../../../index.js'
import type { Board, FrameBlock, FrameDoorSpec, Model, Op } from '../../../index.js'
import { SHAKER_CABINET_DOOR_OPS } from '../legacy/shakerCabinetDoor.js'
import { SLAB_DOOR_OPS } from '../legacy/slabDoor.js'
import { OPTS, build, change, fillBoard, handSplit, roundTrip } from './helpers.js'

// The Frame block (build 1, Task 6): makeFrameDoorOps makes a whole frame-and-panel door from an
// empty piece as one batch, the block record naming its parts; the section helpers read the
// record; blockRefusals holds every divider to the section it sits in.

const SHAKER: FrameDoorSpec = {
  name: 'Shaker cabinet door',
  size: [15, 30, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}

// Brian's pocket door, as one panel: 42 × 80 white oak, mortise and tenon.
const POCKET: FrameDoorSpec = {
  name: 'Three-panel door',
  size: [42, 80, 1.75],
  species: 'spc_white_oak',
  numbers: { stile_w: 5, top_rail_w: 5, bottom_rail_w: 10, panel_t: 0.5, groove_d: 0.5, groove_w: 0.5 },
  joint: 'mt',
}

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
// The cut list as rows to compare between two doors: everything but the ids of the boards in each.
const rows = (m: Model) => generateCutlist(m, OPTS).rows.map(({ boardIds: _ids, ...row }) => row)
const number = (m: Model, name: string) => m.piece?.numbers.find((n) => n.name === name)

describe('makeFrameDoorOps', () => {
  it('makeFrameDoorOps builds the Shaker cabinet door exactly', () => {
    const ops = makeFrameDoorOps(SHAKER, SHOP_DEFAULTS, seqIds('shaker'))
    // The ops are already as validateOps hands them over, so undo inverts what was sent.
    const checked = validateOps(ops, makeEmptyModel('mdl_test', 'Test'))
    expect(checked.errors).toEqual([])
    expect(checked.ops).toEqual(ops)
    expect(checked.rule_errors).toEqual([])

    const m = build(ops)
    const legacy = build(SHAKER_CABINET_DOOR_OPS)
    expect(m.piece?.size).toEqual([15, 30, 0.75])

    // The cut list, row for row, and what it costs.
    expect(rows(m)).toEqual(rows(legacy))
    const cut = generateCutlist(m, OPTS)
    const was = generateCutlist(legacy, OPTS)
    expect(cut.materials).toEqual(was.materials)
    expect(cut.totalCost).toBe(was.totalCost)
    expect(cut.warnings.map((w) => w.code)).toEqual(was.warnings.map((w) => w.code))

    // The panel's blank.
    const panel = (x: Model) => x.boards.find((b) => b.kind === 'panel')!
    const cherry = OPTS.species.spc_black_cherry
    expect(fitPanel(panel(m), cherry, 4)).toEqual(fitPanel(panel(legacy), cherry, 4))

    // Every part where the old door had it, by name: its kind, size, turn, grain, glue-up and grooves.
    const part = (b: Board) => ({
      name: b.name,
      kind: b.kind,
      dims: b.dims,
      transform: b.transform,
      grain: b.grain,
      glue_up: b.glue_up,
      panel_fit: b.panel_fit,
      grooves: b.edge_grooves.map(({ id: _id, ...g }) => g),
    })
    expect(m.boards.map(part)).toEqual(legacy.boards.map(part))
    expect(m.joints.map((j) => [j.type, j.params])).toEqual(legacy.joints.map((j) => [j.type, j.params]))

    // The numbers, each the piece's own and owned by the new block; a stub door has no tenon numbers.
    expect(m.piece?.numbers.map((n) => [n.name, n.value, n.label, n.group, n.block, n.source, n.rule])).toEqual([
      ['stile_w', 2.25, 'Stile width', 'Frame', 'blk_shaker_1', 'piece', null],
      ['top_rail_w', 2.25, 'Top rail width', 'Frame', 'blk_shaker_1', 'piece', null],
      ['bottom_rail_w', 2.75, 'Bottom rail width', 'Frame', 'blk_shaker_1', 'piece', null],
      ['panel_t', 0.25, 'Panel thickness', 'Panels', 'blk_shaker_1', 'piece', null],
      ['groove_d', 0.375, 'Groove depth', 'Panels', 'blk_shaker_1', 'piece', null],
      ['groove_w', 0.25, 'Groove width', 'Panels', 'blk_shaker_1', 'piece', null],
    ])
  })

  it('writes the piece size, the block, the numbers, the parts, the opening, the panel, then the joints', () => {
    const ops = makeFrameDoorOps(SHAKER, SHOP_DEFAULTS, seqIds('shaker'))
    expect(ops.map((o) => o.op)).toEqual([
      'set_piece_size',
      'set_block', // before the parts set against it
      ...Array(6).fill('set_number'),
      'add_board', // left stile
      'add_board', // right stile, its mirror
      'add_board', // top rail
      'add_board', // bottom rail
      'add_opening',
      'add_board', // panel
      ...Array(4).fill('add_joint'),
    ])
    const added = ops.flatMap((o) => (o.op === 'add_board' ? [o.board] : []))
    expect(added.map((b) => b.name)).toEqual(['Left stile', 'Right stile', 'Top rail', 'Bottom rail', 'Panel'])
    // Set against the door's own block, not the piece; the right stile mirrored about it.
    expect(added[1].place).toEqual({ kind: 'mirror', of: added[0].id, axis: 'x', about: 'blk_shaker_1' })
    expect(added[0].place).toMatchObject({ kind: 'axes', x: { rule: 'at', mine: 'min', to: { of: 'blk_shaker_1', at: 'min' } } })
    // The rails are grooved on their inner edge, the stile on the edge that faces in.
    expect(added.slice(0, 4).map((b) => b.edge_grooves.map((g) => g.edge))).toEqual([['bottom'], [], ['bottom'], ['top']])
    // The panel's grain runs along its longer side (up this door), its cut-at from How I build.
    expect(added[4].transform.rot).toEqual([0, 0, 90])
    expect(added[4].panel_fit?.cut_at).toBe('dry')
    const humid = makeFrameDoorOps(SHAKER, { ...SHOP_DEFAULTS, doors: { ...SHOP_DEFAULTS.doors, panel_cut_at: 'humid' } }, seqIds('h'))
    expect(humid.flatMap((o) => (o.op === 'add_board' && o.board.kind === 'panel' ? [o.board.panel_fit?.cut_at] : []))).toEqual(['humid'])

    // A door wider than it is tall: the panel lies across it, grain along x.
    const wide = build(makeFrameDoorOps({ ...SHAKER, size: [30, 15, 0.75] }, SHOP_DEFAULTS, seqIds('wide')))
    const panel = wide.boards.find((b) => b.kind === 'panel')!
    expect(panel.transform.rot).toEqual([0, 0, 0])
    expect(panel.dims.l).toBeGreaterThan(panel.dims.w)
  })

  it('its block record names every part and the opening', () => {
    const m = build(makeFrameDoorOps(SHAKER, SHOP_DEFAULTS, seqIds('shaker')))
    const block = blockOf(m)
    expect(m.blocks).toEqual([block])
    expect(block).toEqual({
      id: 'blk_shaker_1',
      type: 'frame',
      use: 'door',
      name: 'Shaker cabinet door',
      box: { kind: 'piece' },
      parent: null,
      shares: null,
      parts: { stile_l: 'brd_shaker_1', stile_r: 'brd_shaker_2', rail_top: 'brd_shaker_3', rail_bottom: 'brd_shaker_4' },
      root: { id: 'sec_shaker_1', split: null, fill: { kind: 'panel', board: 'brd_shaker_5', opening: 'opn_shaker_1' } },
      renamed: [],
    })
    expect(board(m, block.parts.stile_l).name).toBe('Left stile')
    expect(board(m, block.parts.stile_r).name).toBe('Right stile')
    expect(board(m, block.parts.rail_top).name).toBe('Top rail')
    expect(board(m, block.parts.rail_bottom).name).toBe('Bottom rail')
    expect(board(m, 'brd_shaker_5').kind).toBe('panel')
    expect(m.openings.map((o) => [o.id, o.name])).toEqual([['opn_shaker_1', 'Panel']])
    expect(m.joints.map((j) => j.id)).toEqual(['jnt_shaker_1', 'jnt_shaker_2', 'jnt_shaker_3', 'jnt_shaker_4'])

    // Its roles.
    expect([...partRoles(block)]).toEqual([
      ['brd_shaker_1', { role: 'stile', side: 'left' }],
      ['brd_shaker_2', { role: 'stile', side: 'right' }],
      ['brd_shaker_3', { role: 'rail', which: 'top' }],
      ['brd_shaker_4', { role: 'rail', which: 'bottom' }],
      ['brd_shaker_5', { role: 'panel', section: 'sec_shaker_1' }],
    ])
    expect(findSection(block, 'sec_shaker_1')).toEqual({ section: block.root, parent: null, index: 0 })
    expect(findSection(block, 'sec_none')).toBeNull()
    // A model without a frame has none.
    expect(frameBlock(makeEmptyModel('mdl_e', 'Empty'))).toBeNull()
  })

  it('a slab door is one board and a slab block, as the old starter', () => {
    const ops = makeSlabDoorOps({ name: 'Slab door', size: [15, 30, 0.75], species: 'spc_black_cherry' }, seqIds('slab'))
    expect(validateOps(ops, makeEmptyModel('mdl_test', 'Test')).ops).toEqual(ops)
    const m = build(ops)
    const legacy = build(SLAB_DOOR_OPS)
    expect(rows(m)).toEqual(rows(legacy))
    expect(m.boards.map((b) => [b.name, b.dims, b.transform, b.glue_up])).toEqual(legacy.boards.map((b) => [b.name, b.dims, b.transform, b.glue_up]))
    expect(m.blocks).toEqual([
      { id: 'blk_slab_1', type: 'slab', name: 'Slab door', box: { kind: 'piece' }, parent: null, shares: null, parts: { slab: 'brd_slab_1' }, renamed: [] },
    ])
    expect(frameBlock(m)).toBeNull()
    expect(partRoles(m.blocks[0]).size).toBe(0)
    // Strips as asked; one strip is no glue-up.
    const strips = (n: number) => build(makeSlabDoorOps({ name: 'S', size: [15, 30, 0.75], species: 'spc_black_cherry', strips: n }, seqIds('s'))).boards[0].glue_up
    expect(strips(5)?.strips).toBe(5)
    expect(strips(1)).toBeNull()
  })

  it('a wide bottom rail starts with double tenons', () => {
    const m = build(makeFrameDoorOps(POCKET, SHOP_DEFAULTS, seqIds('pocket')))
    const block = blockOf(m)
    const joints = (rail: string) => m.joints.filter((j) => j.b === rail)
    const params = (rail: string) => joints(rail).map((j) => (j.type === 'mortise_tenon' ? j.params : null))
    // 10″ is wider than How I build's 6″: double tenons at the bottom, single at the 5″ top rail.
    expect(params(block.parts.rail_bottom).map((p) => p?.twin)).toEqual([true, true])
    expect(params(block.parts.rail_top).map((p) => p?.twin)).toEqual([false, false])
    // Haunched, each end into its stile, following the door's tenon numbers.
    for (const rail of [block.parts.rail_top, block.parts.rail_bottom]) {
      expect(joints(rail).map((j) => j.a)).toEqual([block.parts.stile_l, block.parts.stile_r])
      for (const j of joints(rail)) {
        expect(j.type).toBe('mortise_tenon')
        expect(j.links).toEqual({ 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' })
        if (j.type === 'mortise_tenon') {
          expect(j.params.haunch).toBe('square')
          expect(j.params.depth).toBe(3)
          expect(j.params.thickness).toBe(0.5625)
          expect(j.params.through).toBeUndefined()
        }
      }
    }
    // The tenon numbers follow How I build's rules: 0.6 × 5 = 3, and 1/3 × 1 3/4 to the nearest 1/16 = 9/16.
    expect(number(m, 'tenon_len')).toMatchObject({ value: 3, follows: true, source: 'how_i_build', block: block.id, group: 'Joints', label: 'Tenon length' })
    expect(number(m, 'tenon_len')?.rule).toEqual({ expr: { op: 'mul', a: 0.6, b: { n: 'stile_w' } }, round: 'down16' })
    expect(number(m, 'tenon_t')).toMatchObject({ value: 0.5625, follows: true, source: 'how_i_build', block: block.id, label: 'Tenon thickness' })
    // A shop whose threshold is wider gives single tenons throughout.
    const shop = { ...SHOP_DEFAULTS, joints: { ...SHOP_DEFAULTS.joints, double_tenon_over: 12 } }
    const single = build(makeFrameDoorOps(POCKET, shop, seqIds('p')))
    expect(single.joints.map((j) => j.type === 'mortise_tenon' && j.params.twin)).toEqual([false, false, false, false])
  })

  it('a number the spec gives is the piece’s own value; a through door says so on every joint', () => {
    const spec: FrameDoorSpec = { ...POCKET, numbers: { ...POCKET.numbers, tenon_t: 0.5, mid_rail_w: 5 }, through: true }
    const m = build(makeFrameDoorOps(spec, SHOP_DEFAULTS, seqIds('pocket')))
    // tenon_t as given (the golden pocket door's 1/2″, where the rule gives 9/16″); tenon_len from its rule.
    expect(number(m, 'tenon_t')).toMatchObject({ value: 0.5, rule: null, source: 'piece' })
    expect(number(m, 'tenon_len')).toMatchObject({ value: 3, source: 'how_i_build' })
    expect(number(m, 'mid_rail_w')).toMatchObject({ value: 5, label: 'Middle rail width', group: 'Frame', source: 'piece', block: 'blk_pocket_1' })
    expect(m.piece?.numbers.map((n) => n.name)).toEqual([
      'stile_w', 'top_rail_w', 'bottom_rail_w', 'mid_rail_w', 'panel_t', 'groove_d', 'groove_w', 'tenon_len', 'tenon_t',
    ])
    for (const j of m.joints) expect(j.type === 'mortise_tenon' && j.params.through).toBe(true)
    // A stub door writes the tenon numbers only when given.
    const stub = build(makeFrameDoorOps({ ...SHAKER, numbers: { ...SHAKER.numbers, tenon_len: 1 } }, SHOP_DEFAULTS, seqIds('stub')))
    expect(stub.piece?.numbers.filter((n) => n.name.startsWith('tenon')).map((n) => [n.name, n.value, n.source])).toEqual([
      ['tenon_len', 1, 'piece'],
    ])
    expect(stub.joints.map((j) => j.type === 'mortise_tenon' && j.params.stub)).toEqual([true, true, true, true])
  })

  it('making the door on a sized empty piece is one batch that undoes to the empty piece', () => {
    const empty = build([{ op: 'set_piece_size', size: [10, 10, 1] }])
    const door = roundTrip(empty, makeFrameDoorOps(POCKET, SHOP_DEFAULTS, seqIds('pocket')))
    expect(door.boards).toHaveLength(5)
    expect(door.blocks).toHaveLength(1)
  })

  it('a door too small for its frame is refused in words, not thrown', () => {
    const tiny = makeFrameDoorOps({ ...SHAKER, size: [4, 30, 0.75] }, SHOP_DEFAULTS, seqIds('tiny'))
    const v = validateOps(tiny, makeEmptyModel('mdl_t', 'T'))
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual(
      ['Top rail', 'Bottom rail'].map(
        (rail) =>
          `RULE_SPAN_TOO_SHORT: ${rail} has no room between Left stile's right edge (2 1/4″) and Right stile's left edge ` +
          `(1 3/4″). Make Left stile and Right stile narrower, or make the piece wider.`,
      ),
    )
  })
})

describe('ids', () => {
  it('seqIds counts each prefix on its own, and never makes a copy mark', () => {
    const ids = seqIds('door')
    expect([ids('brd_'), ids('brd_'), ids('jnt_'), ids('brd_'), ids('sec_'), ids('blk_'), ids('opn_'), ids('egv_')]).toEqual([
      'brd_door_1', 'brd_door_2', 'jnt_door_1', 'brd_door_3', 'sec_door_1', 'blk_door_1', 'opn_door_1', 'egv_door_1',
    ])
    // Two makers with one tag give the same ids: starters are stable between builds.
    expect(seqIds('door')('brd_')).toBe('brd_door_1')
    expect(seqIds('three_panel')('brd_')).toBe('brd_three_panel_1')
    for (const bad of ['a__b', '_a', 'a_', '', 'a b']) expect(() => seqIds(bad)).toThrow()
  })

  it('randomIds makes each kind of id with its prefix', () => {
    for (const prefix of ['brd_', 'jnt_', 'opn_', 'egv_', 'blk_', 'sec_'] as const) {
      const id = randomIds(prefix)
      expect(id.startsWith(prefix)).toBe(true)
      expect(id).not.toContain('__')
      expect(id).not.toBe(randomIds(prefix))
    }
  })
})

describe('sections', () => {
  // The Shaker door with one middle rail, then a mullion in its upper section.
  const layered = () => {
    const ids = seqIds('t')
    const door = build(makeFrameDoorOps(SHAKER, SHOP_DEFAULTS, ids))
    const railed = change(door, handSplit(door, 'sec_t_1', 'rails', 1, ids))
    const upper = blockOf(railed).root.split!.sections[1].id
    return { ids, door, railed, upper }
  }

  it('sectionBounds of the root is the stiles and rails', () => {
    const { door, railed, upper, ids } = layered()
    const { parts } = blockOf(door)
    expect(sectionBounds(blockOf(door), 'sec_t_1')).toEqual({
      left: parts.stile_l,
      right: parts.stile_r,
      bottom: parts.rail_bottom,
      top: parts.rail_top,
    })

    // Below and above a middle rail: the stiles still, and the rail between.
    const block = blockOf(railed)
    const rail = block.root.split!.dividers[0]
    const [lower] = block.root.split!.sections
    expect(sectionBounds(block, lower.id)).toEqual({ left: parts.stile_l, right: parts.stile_r, bottom: parts.rail_bottom, top: rail })
    expect(sectionBounds(block, upper)).toEqual({ left: parts.stile_l, right: parts.stile_r, bottom: rail, top: parts.rail_top })

    // Either side of a mullion in the upper section: the mullion between, the rail and the top rail above and below.
    const mullioned = change(railed, handSplit(railed, upper, 'mullions', 1, ids))
    const b2 = blockOf(mullioned)
    const split = findSection(b2, upper)!.section.split!
    const mullion = split.dividers[0]
    const [left, right] = split.sections
    expect(sectionBounds(b2, left.id)).toEqual({ left: parts.stile_l, right: mullion, bottom: rail, top: parts.rail_top })
    expect(sectionBounds(b2, right.id)).toEqual({ left: mullion, right: parts.stile_r, bottom: rail, top: parts.rail_top })
    expect(findSection(b2, right.id)).toEqual({ section: right, parent: findSection(b2, upper)!.section, index: 1 })
    expect(() => sectionBounds(b2, 'sec_none')).toThrow(/sec_none/)

    // Their roles: each divider by its split, each panel by its section.
    const roles = partRoles(b2)
    expect(roles.get(rail)).toEqual({ role: 'divider', dir: 'rails', section: 'sec_t_1', index: 0 })
    expect(roles.get(mullion)).toEqual({ role: 'divider', dir: 'mullions', section: upper, index: 0 })
    expect(roles.get(fillBoard(right.fill))).toEqual({ role: 'panel', section: right.id })
    expect(roles.size).toBe(4 + 2 + 3) // the frame, two dividers, three panels
  })

  it('a divider anchored outside its section is refused', () => {
    const { railed, upper, ids } = layered()
    const { parts } = blockOf(railed)
    const ops = handSplit(railed, upper, 'mullions', 1, ids)
    const mullion = (ops.find((o) => o.op === 'set_block') as Extract<Op, { op: 'set_block' }>).block
    const mullionId = findSection(mullion as FrameBlock, upper)!.section.split!.dividers[0]
    // The ops with the mullion placed some other way.
    const placed = (place: Board['place']): Op[] =>
      ops.map((o) => (o.op === 'add_board' && o.board.id === mullionId ? { ...o, board: { ...o.board, place } } : o))
    const good = ops.find((o): o is Extract<Op, { op: 'add_board' }> => o.op === 'add_board' && o.board.id === mullionId)!.board.place
    if (good?.kind !== 'axes' || good.y.rule !== 'span') throw new Error('the mullion spans its section')

    // Fixed to its own section: fine.
    expect(validateOps(ops, railed).errors).toEqual([])

    // Its span runs from the bottom rail, below the middle rail its section stands on: it sits in the
    // upper section but is fixed to the whole door.
    const low = validateOps(placed({ ...good, y: { ...good.y, from: { of: parts.rail_bottom, at: 'max' } } }), railed)
    expect(low.ok).toBe(false)
    expect(low.errors).toEqual(["The door's layout puts Mullion in a section it isn't fixed to."])
    expect(low.errors[0]).toContain("in a section it isn't fixed to")

    // Spaced between other parts than its section's two sides, or not one of a divide, or set free.
    const wrongSides = placed({ ...good, x: { rule: 'divide', index: 0, count: 1, from: { of: parts.stile_l, at: 'max' }, to: { of: parts.rail_top, at: 'min' }, spacing: { kind: 'even' } } })
    expect(validateOps(wrongSides, railed).errors).toEqual(["The door's layout puts Mullion in a section it isn't fixed to."])
    const atStile = placed({ ...good, x: { rule: 'at', mine: 'mid', to: { of: parts.stile_l, at: 'max' }, offset: 3 } })
    expect(validateOps(atStile, railed).errors).toEqual(["The door's layout puts Mullion in a section it isn't fixed to."])
    expect(validateOps(placed(null), railed).errors).toEqual(["The door's layout puts Mullion in a section it isn't fixed to."])

    // A set position is `at` the block's box, as Task 8 writes it: fine, written by hand.
    const set = handSplit(railed, upper, 'mullions', 1, seqIds('s'), { set: { at: 'mullion_at', value: 7.5 } })
    expect(validateOps(set, railed).errors).toEqual([])
    const setDoor = change(railed, set)
    const setMullion = findSection(blockOf(setDoor), upper)!.section.split!.dividers[0]
    expect(board(setDoor, setMullion).transform.pos[0]).toBe(7.5)
    // A set split whose divider is still spaced by a divide is not fixed by its set position.
    const setButDivided = set.map((o) => {
      if (o.op !== 'add_board' || o.board.id !== setMullion) return o
      const { 'place.x.offset': _offset, ...links } = o.board.links
      return { ...o, board: { ...o.board, place: good, links } }
    })
    expect(validateOps(setButDivided, railed).errors).toContain("The door's layout puts Mullion in a section it isn't fixed to.")
  })
})
