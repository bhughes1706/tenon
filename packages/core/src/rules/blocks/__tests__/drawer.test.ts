import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  blockBoards,
  blockById,
  boxesOf,
  builtInSources,
  drawerBoxWhy,
  evaluateRules,
  makeCabinetOps,
  numbersOwnedBy,
  recomputeWarnings,
  removeSplit,
  seqIds,
  setCaseBack,
  setCaseTop,
  setDrawerFront,
  setDrawerJoint,
  setDrawerSlide,
  setOpeningFill,
  setOpeningSize,
  setSplitCount,
  setSplitSpacing,
  slideSupportOps,
  splitSection,
  validateOps,
  withNames,
  woodenRunners,
  worldAABB,
} from '../../../index.js'
import type { Block, Board, CabinetSpec, CaseBlock, Fill, FrameBlock, IdMaker, Joint, Model, Op, Section } from '../../../index.js'
import { build, change, roundTrip, settled } from './helpers.js'

// Drawers in a face frame's openings (build 2a, Task 12; cabinets design §5.4, plan D4 and D5): a
// slab front fitted like a door, and a drawer box of its own sized from the opening and the slide,
// its depth the longest slide that fits; slide spacers where the face frame narrows the opening, and
// a slide support behind a mullion with nothing behind it. Every size is the plan's D4 table: the 18″
// base cabinet (B18) with the Task 11 door under its drawer, the 36″ one (B36) with two drawers side
// by side, and the drawer bank (DB18).
//
// The plan names B18's drawer "Drawer front, top" and "Drawer box, top"; the engine says where a
// section is in a split of two as "lower" and "upper" (tree.ts placeWord, Task 11's "Door, lower"),
// so they read "Drawer front, upper" and "Drawer box, upper" here.

const shop = SHOP_DEFAULTS
const sources = builtInSources(shop)
const UNDER = STARTER_HARDWARE.find((h) => h.key === 'slide_under')!
const B18: CabinetSpec = { name: 'Case', size: [18, 34.5, 24], wood: 'spc_black_cherry', top: 'stretchers', base: true, nailer: true }
const B36: CabinetSpec = { ...B18, size: [36, 34.5, 24] }

type DrawerFill = Extract<Fill, { kind: 'drawer' }>
type DrawerBox = Extract<Block, { type: 'drawer_box' }>

// A cabinet, with the ids its edits go on taking (so no id is made twice), and its two blocks.
type Cabinet = { m: Model; ids: IdMaker; caseId: string; ffId: string }
function cabinet(spec: CabinetSpec, tag: string): Cabinet {
  const ids = seqIds(tag)
  const m = build(makeCabinetOps(spec, shop, ids))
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
const sectionAt = (block: FrameBlock | CaseBlock, ...path: number[]): Section => path.reduce<Section>((s, k) => s.split!.sections[k], block.root)

// An edit as the screen sends it: accepted with no refusal and no rule error, written as validateOps
// hands it over (so undo inverts exactly what was sent), and undone exactly.
function edit(m: Model, ops: Op[]): Model {
  expect(ops.length).toBeGreaterThan(0)
  const v = validateOps(ops, m)
  expect(v.errors).toEqual([])
  expect(v.rule_errors).toEqual([])
  expect(v.ops).toEqual(ops)
  return roundTrip(m, ops)
}
const ruleErrors = (m: Model) => validateOps([], m).rule_errors

// B18's face frame split into its drawer opening (upper, 15 × 5) over its door opening (lower, 15 × 21).
type B18Cabinet = Cabinet & { lower: string; upper: string }
function b18(tag = 'b18'): B18Cabinet {
  const c = cabinet(B18, tag)
  const root = faceFrameOf(c.m).root.id
  const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 1, shop, c.ids))
  const m = edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'openings', sizes: [5], from: 'max' }))
  const [lower, upper] = faceFrameOf(m).root.split!.sections.map((s) => s.id)
  return { ...c, m, lower, upper }
}

// B18 with the built-in door in its lower opening (Task 11) and a drawer in its upper one.
function drawerOverDoor(): B18Cabinet {
  const c = b18()
  const door = edit(c.m, setOpeningFill(c.m, c.ffId, c.lower, { kind: 'door' }, sources, shop, c.ids))
  return { ...c, m: edit(door, setOpeningFill(door, c.ffId, c.upper, { kind: 'drawer' }, sources, shop, c.ids)) }
}

// B36: its face frame split into two drawer openings over a door opening, a mullion between the two.
type B36Cabinet = Cabinet & { lower: string; left: string; right: string; mullion: string }
function b36(tag = 'b36', partition = false): B36Cabinet {
  let c = cabinet(B36, tag)
  if (partition) c = { ...c, m: edit(c.m, splitSection(c.m, c.caseId, caseOf(c.m).root.id, 'mullions', 1, shop, c.ids)) }
  const root = faceFrameOf(c.m).root.id
  const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 1, shop, c.ids))
  const spaced = edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'openings', sizes: [5], from: 'max' }))
  const upper = sectionAt(faceFrameOf(spaced), 1).id
  const m = edit(spaced, splitSection(spaced, c.ffId, upper, 'mullions', 1, shop, c.ids))
  const top = sectionAt(faceFrameOf(m), 1).split!
  return { ...c, m, lower: sectionAt(faceFrameOf(m), 0).id, left: top.sections[0].id, right: top.sections[1].id, mullion: top.dividers[0] }
}
const withDrawer = (c: Cabinet, m: Model, section: string): Model => edit(m, setOpeningFill(m, c.ffId, section, { kind: 'drawer' }, sources, shop, c.ids))

const fillOf = (m: Model, ffId: string, sectionId: string): Fill => {
  const block = blockById(m, ffId) as FrameBlock
  const find = (s: Section): Section | undefined => (s.id === sectionId ? s : s.split?.sections.map(find).find(Boolean))
  const fill = find(block.root)?.fill
  if (!fill) throw new Error(`no fill in ${sectionId}`)
  return fill
}
const drawerOf = (m: Model, ffId: string, sectionId: string): DrawerFill => {
  const fill = fillOf(m, ffId, sectionId)
  if (fill.kind !== 'drawer') throw new Error(`not a drawer: ${fill.kind}`)
  return fill
}
const boxOf = (m: Model, id: string): DrawerBox => {
  const b = blockById(m, id)
  if (b?.type !== 'drawer_box') throw new Error(`no drawer box ${id}`)
  return b
}
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const number = (m: Model, block: string, name: string) => m.piece?.numbers.find((n) => n.block === block && n.name === name)
const cut = (b: Board): [string, number, number, number] => [b.name, b.dims.l, b.dims.w, b.dims.t]
const supportsOf = (m: Model) => caseOf(m).parts.supports

// B36's two drawers beside a centred partition behind the mullion: no support; each drawer has a
// spacer at its case side and one at the partition, 3/8″ thick there; nothing more to do.
function expectWallSpacers(m: Model, c: { ffId: string; left: string; right: string; ids: IdMaker }): void {
  expect(supportsOf(m)).toEqual([])
  const left = boxOf(m, drawerOf(m, c.ffId, c.left).box).parts.spacers.map((id) => board(m, id))
  const right = boxOf(m, drawerOf(m, c.ffId, c.right).box).parts.spacers.map((id) => board(m, id))
  expect(left.map((b) => b.dims.t)).toEqual([0.5, 0.375])
  expect(right.map((b) => b.dims.t)).toEqual([0.375, 0.5])
  for (const s of [left[1], right[0]]) cutClose(s, ['Slide spacer', 21.25, 2, 0.375])
  expectAt(left[0], [1, 1.5], [29.5, 31.5], [2, 23.25])
  expectAt(left[1], [17.25, 17.625], [29.5, 31.5], [2, 23.25])
  expectAt(right[0], [18.375, 18.75], [29.5, 31.5], [2, 23.25])
  expectAt(right[1], [34.5, 35], [29.5, 31.5], [2, 23.25])
  expect(withNames(m, [], c.ids)).toEqual([])
  expect(ruleErrors(m)).toEqual([])
}

// A block's box, to within rounding: [x min, x max], [y min, y max], [z min, z max].
function expectBox(m: Model, blockId: string, x: [number, number], y: [number, number], z: [number, number]): void {
  const box = boxesOf(m)(blockId)
  if (!box) throw new Error(`no box for ${blockId}`)
  ;[x, y, z].forEach(([lo, hi], i) => {
    expect(box.min[i], `min ${'xyz'[i]}`).toBeCloseTo(lo, 9)
    expect(box.max[i], `max ${'xyz'[i]}`).toBeCloseTo(hi, 9)
  })
}
// A board's world box, the same way.
function expectAt(b: Board, x: [number, number], y: [number, number], z: [number, number]): void {
  const { min, max } = worldAABB(b)
  ;[x, y, z].forEach(([lo, hi], i) => {
    expect(min[i], `${b.name} min ${'xyz'[i]}`).toBeCloseTo(lo, 9)
    expect(max[i], `${b.name} max ${'xyz'[i]}`).toBeCloseTo(hi, 9)
  })
}
const cutClose = (b: Board, want: [string, number, number, number]): void => {
  expect(b.name).toBe(want[0])
  ;[b.dims.l, b.dims.w, b.dims.t].forEach((v, i) => expect(v, `${b.name} ${'lwt'[i]}`).toBeCloseTo(want[i + 1] as number, 9))
}
// The joints between two of the box's boards, or a box board and the front's board.
const jointsAmong = (m: Model, ids: string[]): Joint[] => m.joints.filter((j) => ids.includes(j.a) && ids.includes(j.b))
const frontBoard = (m: Model, fill: DrawerFill): string => blockBoards(blockById(m, fill.front)!)[0]

describe('a drawer in an opening', () => {
  it('a drawer in the top opening', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const fill = drawerOf(m, ffId, upper)
    expect(fill).toMatchObject({ kind: 'drawer', fit: 'overlay', attached: 'applied', slide: sources.slide })

    // The front: a 16 × 6 slab over the 15 × 5 opening by 1/2″ each side, in the cabinet's wood.
    expect(blockById(m, fill.front)).toMatchObject({ type: 'slab', name: 'Drawer front, upper', parent: ffId })
    expectBox(m, fill.front, [1, 17], [27.5, 33.5], [24, 24.75])
    const slab = board(m, frontBoard(m, fill))
    expect([...cut(slab), slab.species]).toEqual(['Drawer front', 16, 6, 0.75, 'spc_black_cherry'])
    expect(numbersOwnedBy(m, fill.front).map((n) => n.name).sort()).toEqual(['door_t', 'overlay'])

    // The box: the opening less the slide's 1/2″ each side and top and bottom; as deep as the 22″ slide.
    const box = boxOf(m, fill.box)
    expect(box).toMatchObject({ name: 'Drawer box, upper', parent: ffId, choices: { front_joint: 'half_blind', back_joint: 'dado' } })
    expectBox(m, box.id, [2, 16], [28.5, 32.5], [2, 24])
    const p = box.parts
    if (!p.front) throw new Error('no box front')
    cutClose(board(m, p.front), ['Box front', 14, 4, 0.5])
    cutClose(board(m, p.side_l), ['Left side', 21.875, 4, 0.5])
    cutClose(board(m, p.side_r), ['Right side', 21.875, 4, 0.5])
    cutClose(board(m, p.back), ['Back', 13.5, 3.25, 0.5])
    cutClose(board(m, p.bottom), ['Bottom', 21.25, 13.5, 0.25])
    for (const id of [p.front, p.side_l, p.side_r, p.back]) expect(board(m, id).species).toBe('spc_hard_maple')
    expect(board(m, p.bottom)).toMatchObject({ species: 'spc_ply_14', kind: 'sheet' })
    expectAt(board(m, p.side_l), [2, 2.5], [28.5, 32.5], [2, 23.875])
    expectAt(board(m, p.side_r), [15.5, 16], [28.5, 32.5], [2, 23.875])
    expectAt(board(m, p.back), [2.25, 15.75], [29.25, 32.5], [2.5, 3])
    expectAt(board(m, p.bottom), [2.25, 15.75], [29, 29.25], [2.5, 23.75])

    // Two slide spacers, 1/2″ between each case side and the stile in front of it, 2″ tall on the box's middle.
    expect(p.spacers).toHaveLength(2)
    expect(p.runners).toEqual([])
    const [l, r] = p.spacers.map((id) => board(m, id))
    for (const s of [l, r]) {
      cutClose(s, ['Slide spacer', 21.25, 2, 0.5])
      expect(s.species).toBe('spc_black_cherry')
    }
    expectAt(l, [1, 1.5], [29.5, 31.5], [2, 23.25])
    expectAt(r, [16.5, 17], [29.5, 31.5], [2, 23.25])

    // Its numbers are its own: How I build's box, and the slide's clearances.
    expect(numbersOwnedBy(m, box.id).map((n) => n.name).sort()).toEqual([
      'back_clear',
      'back_in',
      'bottom_clear',
      'bottom_t',
      'bottom_up',
      'box_dado_d',
      'box_t',
      'side_clear',
      'top_clear',
    ])
    expect(number(m, box.id, 'box_t')).toMatchObject({ value: 0.5, label: 'Box stock', source: 'how_i_build' })
    expect(number(m, box.id, 'side_clear')).toMatchObject({ value: 0.5, label: 'Slide side clearance', source: 'block' })
    expect(number(m, box.id, 'back_clear')).toMatchObject({ value: 1, label: 'Slide back clearance', source: 'block' })

    // Half-blind dovetails at the front, the back in dadoes, the bottom in grooves in both sides and the front.
    const joints = jointsAmong(m, [p.front, p.side_l, p.side_r, p.back, p.bottom])
    expect(joints).toHaveLength(7)
    const sides = [p.side_l, p.side_r]
    expect(joints.filter((j) => j.type === 'dovetail').map((j) => [j.a, j.b, j.params])).toEqual(
      sides.map((s) => [p.front, s, expect.objectContaining({ variant: 'half_blind' })]),
    )
    const housings = joints.filter((j) => j.type === 'housing')
    expect(housings.filter((j) => j.b === p.back).map((j) => [j.a, j.params.depth, j.links['params.depth']])).toEqual(
      sides.map((s) => [s, 0.25, 'box_dado_d']),
    )
    expect(housings.filter((j) => j.b === p.bottom).map((j) => j.a)).toEqual([p.side_l, p.side_r, p.front])

    // Nothing behind a mullion, so no slide support; nothing more to do, and no rule error.
    expect(supportsOf(m)).toEqual([])
    expect(withNames(m, [], ids)).toEqual([])
    expect(slideSupportOps(m, ids)).toEqual([])
    expect(ruleErrors(m)).toEqual([])
  })

  it('widen to 21″: the box is the opening less 1″', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const wide = edit(m, withNames(m, [{ op: 'set_piece_size', size: [21, 34.5, 24] }], ids))
    const fill = drawerOf(wide, ffId, upper)
    expectBox(wide, fill.front, [1, 20], [27.5, 33.5], [24, 24.75])
    expectBox(wide, fill.box, [2, 19], [28.5, 32.5], [2, 24])
    const p = boxOf(wide, fill.box).parts
    expect(board(wide, p.front!).dims.l).toBeCloseTo(17, 9)
    expect(board(wide, p.back).dims.l).toBeCloseTo(16.5, 9)
    expect(board(wide, p.bottom).dims.w).toBeCloseTo(16.5, 9)
    expectAt(board(wide, p.spacers[1]), [19.5, 20], [29.5, 31.5], [2, 23.25])
    expect(withNames(wide, [], ids)).toEqual([])
  })

  it('the box is as deep as the longest slide that fits', () => {
    const { m, ffId, upper } = drawerOverDoor()
    const fill = drawerOf(m, ffId, upper)
    const { explain } = evaluateRules(m)
    expect(explain[fill.box].z).toMatchObject({ rule: 'longest', value: 22 })
    expect(drawerBoxWhy(m, explain, fill.box)).toEqual({
      w: "14: the opening's 15 less 1/2″ each side for the slide",
      h: "4: the opening's 5 less 1/2″ at the top and 1/2″ at the bottom",
      d: '22: the longest slide that fits 22 3/4″ (23 3/4″ less 1″ kept clear at the back), in 2″ steps',
    })
    // Not a drawer box: nothing to say.
    expect(drawerBoxWhy(m, explain, fill.front)).toEqual({ w: '', h: '', d: '' })

    // A cabinet 3″ deeper takes the 24″ slide, the longest there is.
    const deep = edit(m, withNames(m, [{ op: 'set_piece_size', size: [18, 34.5, 27] }]))
    expectBox(deep, fill.box, [2, 16], [28.5, 32.5], [3, 27])
  })

  it('an undermount slide resizes the box', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const box = drawerOf(m, ffId, upper).box
    const under = edit(m, setDrawerSlide(m, ffId, upper, UNDER, shop, ids))
    expect(drawerOf(under, ffId, upper)).toMatchObject({ box, slide: UNDER })
    // 14 3/8 wide (5/16″ each side), 1/2″ off the bottom and 1/4″ off the top, on the 21″ slide.
    expectBox(under, box, [1.8125, 16.1875], [28.5, 32.75], [3, 24])
    expect(number(under, box, 'side_clear')).toMatchObject({ value: 0.3125, label: 'Slide side clearance', source: 'block' })
    expect(number(under, box, 'top_clear')?.value).toBe(0.25)
    expect(number(under, box, 'back_clear')?.value).toBe(0.25)
    expect(boxOf(under, box).box).toMatchObject({ z: { rule: 'longest', lengths: [9, 12, 15, 18, 21] } })
    expect(boxOf(under, box).parts.spacers).toHaveLength(2)
    const { explain } = evaluateRules(under)
    expect(drawerBoxWhy(under, explain, box).d).toBe('21: the longest slide that fits 23 1/2″ (23 3/4″ less 1/4″ kept clear at the back), in 3″ steps')
    expect(setDrawerSlide(under, ffId, upper, UNDER, shop, ids)).toEqual([])
    expect(withNames(under, [], ids)).toEqual([])

    // Back to the side-mount slide: the box as it was.
    const back = edit(under, setDrawerSlide(under, ffId, upper, sources.slide, shop, ids))
    expectBox(back, box, [2, 16], [28.5, 32.5], [2, 24])
  })

  it('a 9″ deep cabinet has no slide that fits', () => {
    const { m, ids } = drawerOverDoor()
    const before = structuredClone(m)
    const ops = withNames(m, [{ op: 'set_piece_size', size: [18, 34.5, 9] }], ids)
    const v = validateOps(ops, m)
    expect(v.ok).toBe(false)
    const fits = v.rule_errors.filter((e) => e.code === 'RULE_NO_LENGTH_FITS')
    expect(fits).toHaveLength(1)
    expect(fits[0].msg).toMatch(/^Drawer box, upper has no length that fits/)
    expect(fits[0].msg).toBe(
      'Drawer box, upper has no length that fits: 7 3/4″ of room once 1″ is kept clear, and the shortest is 10″. Make the cabinet deeper or pick a shorter slide.',
    )
    expect(v.errors).toContain(`RULE_NO_LENGTH_FITS: ${fits[0].msg}`)
    expect(m).toEqual(before)
  })
})

describe('slide spacers and slide supports', () => {
  it('two drawers side by side share one slide support', () => {
    const c = b36()
    const one = withDrawer(c, c.m, c.left)
    const m = withDrawer(c, one, c.right)
    const [left, right] = [drawerOf(m, c.ffId, c.left), drawerOf(m, c.ffId, c.right)]
    expectBox(m, left.box, [2, 16.75], [28.5, 32.5], [2, 24])
    expectBox(m, right.box, [19.25, 34], [28.5, 32.5], [2, 24])

    // One support behind the mullion, as wide as it is, 3″ tall on the boxes' middle, from the nailer's front face to the face frame.
    const supports = supportsOf(m)
    expect(supports).toEqual(supportsOf(one))
    expect(supports).toHaveLength(1)
    expect(supports[0].mullion).toBe(c.mullion)
    const support = board(m, supports[0].board)
    cutClose(support, ['Slide support', 22.25, 3, 1.5])
    expect(support.species).toBe('spc_black_cherry')
    expectAt(support, [17.25, 18.75], [29, 32], [1, 23.25])

    // Spacers only at the case's sides.
    const [leftSpacers, rightSpacers] = [left, right].map((f) => boxOf(m, f.box).parts.spacers.map((id) => board(m, id)))
    expect(leftSpacers).toHaveLength(1)
    expectAt(leftSpacers[0], [1, 1.5], [29.5, 31.5], [2, 23.25])
    expect(rightSpacers).toHaveLength(1)
    expectAt(rightSpacers[0], [34.5, 35], [29.5, 31.5], [2, 23.25])
    expect(slideSupportOps(m, c.ids)).toEqual([])
    expect(withNames(m, [], c.ids)).toEqual([])
    expect(ruleErrors(m)).toEqual([])

    // One drawer out: the support stays for the other, the same board. Both out: it goes.
    const open = edit(m, setOpeningFill(m, c.ffId, c.left, { kind: 'open' }, sources, shop, c.ids))
    expect(supportsOf(open)).toEqual(supports)
    expectAt(board(open, support.id), [17.25, 18.75], [29, 32], [1, 23.25])
    const none = edit(open, setOpeningFill(open, c.ffId, c.right, { kind: 'open' }, sources, shop, c.ids))
    expect(supportsOf(none)).toEqual([])
    expect(none.boards.some((b) => b.id === support.id)).toBe(false)
    expect(settled(none)).toEqual(settled(c.m))
  })

  it('drawers at different heights by one mullion each get a support', () => {
    // A face frame split by one full-height mullion, each side by one rail, a drawer in each opening.
    const c = cabinet(B36, 'mixed')
    const root = faceFrameOf(c.m).root.id
    let m = edit(c.m, splitSection(c.m, c.ffId, root, 'mullions', 1, shop, c.ids))
    for (const k of [0, 1]) m = edit(m, splitSection(m, c.ffId, sectionAt(faceFrameOf(m), k).id, 'rails', 1, shop, c.ids))
    const sections = [0, 1].flatMap((k) => sectionAt(faceFrameOf(m), k).split!.sections.map((s) => s.id))
    for (const s of sections) m = withDrawer(c, m, s)
    // Even both sides: the drawers either side of the mullion are level, two supports between four drawers.
    expect(supportsOf(m)).toHaveLength(2)

    // The right side's top opening set to 5″: its drawers no longer level with the left's.
    const rightTop = sectionAt(faceFrameOf(m), 1, 1).id
    m = edit(m, setOpeningSize(m, c.ffId, rightTop, 5, shop, c.ids))
    const supports = supportsOf(m).map((s) => worldAABB(board(m, s.board)))
    expect(supports).toHaveLength(4)
    const boxes = sections.map((s) => boxesOf(m)(drawerOf(m, c.ffId, s).box)!)
    for (const b of boxes) {
      const middle = (b.min[1] + b.max[1]) / 2
      expect(supports.some((s) => s.min[1] <= middle + 1e-9 && s.max[1] >= middle - 1e-9), `a support at ${middle}`).toBe(true)
    }
    const byHeight = [...supports].sort((p, q) => p.min[1] - q.min[1])
    byHeight.slice(1).forEach((s, k) => expect(s.min[1]).toBeGreaterThanOrEqual(byHeight[k].max[1] - 1e-9))
    for (const s of supports) expect(s.max[1] - s.min[1]).toBeCloseTo(3, 9)
    expect(withNames(m, [], c.ids)).toEqual([])
    expect(ruleErrors(m)).toEqual([])
  })

  it('a partition behind the mullion takes the slide instead', () => {
    const c = b36('wall', true)
    const m = withDrawer(c, withDrawer(c, c.m, c.left), c.right)
    expectWallSpacers(m, c)
  })

  it('a partition put in behind the mullion later takes the slide, and taken out gives it back', () => {
    const c = b36('later')
    const m = withDrawer(c, withDrawer(c, c.m, c.left), c.right)
    const support = supportsOf(m)[0].board
    const [leftSide] = boxOf(m, drawerOf(m, c.ffId, c.left).box).parts.spacers
    const [rightSide] = boxOf(m, drawerOf(m, c.ffId, c.right).box).parts.spacers

    // A centred partition: the support goes, and each drawer has its spacer at the partition, as if
    // the partition had been there first. The spacers at the case's sides keep their ids.
    const wall = edit(m, splitSection(m, c.caseId, caseOf(m).root.id, 'mullions', 1, shop, c.ids))
    expect(wall.boards.some((b) => b.id === support)).toBe(false)
    expectWallSpacers(wall, c)
    expect(boxOf(wall, drawerOf(wall, c.ffId, c.left).box).parts.spacers[0]).toBe(leftSide)
    expect(boxOf(wall, drawerOf(wall, c.ffId, c.right).box).parts.spacers[1]).toBe(rightSide)
    expect(slideSupportOps(wall, c.ids)).toEqual([])

    // Taken out again: accepted, the spacers against it go, and a support comes back.
    const ops = removeSplit(wall, c.caseId, caseOf(wall).root.id, shop, c.ids)
    const open = edit(wall, ops)
    for (const [section, kept] of [
      [c.left, leftSide],
      [c.right, rightSide],
    ]) {
      expect(boxOf(open, drawerOf(open, c.ffId, section).box).parts.spacers).toEqual([kept])
    }
    expect(supportsOf(open)).toHaveLength(1)
    const back = board(open, supportsOf(open)[0].board)
    cutClose(back, ['Slide support', 22.25, 3, 1.5])
    expectAt(back, [17.25, 18.75], [29, 32], [1, 23.25])
    expect(withNames(open, [], c.ids)).toEqual([])
    expect(ruleErrors(open)).toEqual([])
  })

  it('a drawer opening split by a mullion with a partition behind it gets spacers, not a support', () => {
    const c = b36('splitwall', true)
    const ff = faceFrameOf(c.m)
    // The upper openings made one again: one drawer across the cabinet, then split down the middle.
    const upper = sectionAt(ff, 1).id
    const whole = edit(c.m, removeSplit(c.m, c.ffId, upper, shop, c.ids))
    const one = withDrawer(c, whole, upper)
    expect(boxOf(one, drawerOf(one, c.ffId, upper).box).parts.spacers).toHaveLength(2)
    const split = edit(one, splitSection(one, c.ffId, upper, 'mullions', 1, shop, c.ids))
    const [left, right] = sectionAt(faceFrameOf(split), 1).split!.sections.map((s) => s.id)
    expectWallSpacers(split, { ...c, left, right })
  })

  it('a locked spacer stays as it is while the cabinet changes, and the edit goes through', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const [, id] = boxOf(m, drawerOf(m, ffId, upper).box).parts.spacers
    const locked = edit(m, [{ op: 'update_board', id, patch: { locked: true } }])
    for (const size of [
      [21, 34.5, 24],
      [18, 36.5, 24],
    ] as [number, number, number][]) {
      const ops = withNames(locked, [{ op: 'set_piece_size', size }], ids)
      expect(ops.filter((o) => ('id' in o && o.id === id) || ('target' in o && o.target === id))).toEqual([])
      const after = edit(locked, ops)
      expect(board(after, id)).toMatchObject({ locked: true, place: board(locked, id).place, dims: board(locked, id).dims })
      expect(boxOf(after, drawerOf(after, ffId, upper).box).parts.spacers).toContain(id)
      expect(withNames(after, [], ids)).toEqual([])
    }
  })

  it('a locked spacer at a partition taken out stays, and the edit goes through', () => {
    const c = b36('lockwall', true)
    const m = withDrawer(c, withDrawer(c, c.m, c.left), c.right)
    const box = drawerOf(m, c.ffId, c.left).box
    const [, id] = boxOf(m, box).parts.spacers
    const locked = edit(m, [{ op: 'update_board', id, patch: { locked: true } }])
    const ops = removeSplit(locked, c.caseId, caseOf(locked).root.id, shop, c.ids)
    expect(ops.filter((o) => ('id' in o && o.id === id) || ('target' in o && o.target === id))).toEqual([])
    const open = edit(locked, ops)
    expect(boxOf(open, box).parts.spacers).toContain(id)
    expect(board(open, id)).toMatchObject({ locked: true, dims: board(locked, id).dims })
    expect(supportsOf(open)).toHaveLength(1)
    expect(withNames(open, [], c.ids)).toEqual([])
  })

  it('a locked slide support stays as it is while the cabinet changes, and the edit goes through', () => {
    const c = b36('lock')
    const m = withDrawer(c, withDrawer(c, c.m, c.left), c.right)
    const id = supportsOf(m)[0].board

    // Unlocked, it follows the drawers up 2″.
    const taller = edit(m, withNames(m, [{ op: 'set_piece_size', size: [36, 36.5, 24] }], c.ids))
    expectAt(board(taller, id), [17.25, 18.75], [31, 34], [1, 23.25])

    // Locked, nothing touches it: the edit is accepted and the support keeps its place.
    const locked = edit(m, [{ op: 'update_board', id, patch: { locked: true } }])
    const ops = withNames(locked, [{ op: 'set_piece_size', size: [36, 36.5, 24] }], c.ids)
    expect(ops.filter((o) => 'id' in o && o.id === id)).toEqual([])
    const after = edit(locked, ops)
    expect(board(after, id)).toMatchObject({ locked: true, place: board(locked, id).place })
    expect(supportsOf(after)).toEqual(supportsOf(locked))
    expect(withNames(after, [], c.ids)).toEqual([])
    expect(slideSupportOps(after, c.ids)).toEqual([])
  })
})

describe('the drawer edits', () => {
  it('an integral front', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const was = drawerOf(m, ffId, upper)
    const { front: boxFront, ...kept } = boxOf(m, was.box).parts
    const integral = edit(m, setDrawerFront(m, ffId, upper, { attached: 'integral' }, shop, ids))
    const fill = drawerOf(integral, ffId, upper)
    expect(fill).toMatchObject({ attached: 'integral', fit: 'overlay', slide: sources.slide })
    // The same box, front block and parts; only the box front goes.
    expect([fill.box, fill.front]).toEqual([was.box, was.front])
    const box = boxOf(integral, fill.box)
    expect(box.parts).toEqual({ ...kept, front: null })
    expect(integral.boards.some((b) => b.id === boxFront)).toBe(false)
    const front = frontBoard(integral, fill)
    expect(board(integral, front).name).toBe('Drawer front')
    // The sides are dovetailed into the front's board; the bottom is in its groove.
    const sides = [box.parts.side_l, box.parts.side_r]
    expect(jointsAmong(integral, [front, ...sides]).map((j) => [j.type, j.a, j.b, j.params])).toEqual(
      sides.map((s) => ['dovetail', front, s, expect.objectContaining({ variant: 'half_blind' })]),
    )
    expect(jointsAmong(integral, [front, box.parts.bottom]).map((j) => [j.type, j.a])).toEqual([['housing', front]])
    // The slide is measured from the front's face: 23 1/2″ of room once 1″ is kept clear, the 22″ slide.
    expectBox(integral, fill.box, [2, 16], [28.5, 32.5], [2.75, 24.75])
    expect(ruleErrors(integral)).toEqual([])
    expect(setDrawerFront(integral, ffId, upper, { attached: 'integral' }, shop, ids)).toEqual([])
    expect(withNames(integral, [], ids)).toEqual([])

    // Applied again: a box front of its own, in the same box.
    const applied = edit(integral, setDrawerFront(integral, ffId, upper, { attached: 'applied' }, shop, ids))
    expect(drawerOf(applied, ffId, upper)).toMatchObject({ box: was.box, front: was.front, attached: 'applied' })
    const again = boxOf(applied, was.box)
    expect(again.parts).toMatchObject(kept)
    cutClose(board(applied, again.parts.front!), ['Box front', 14, 4, 0.5])
    expectBox(applied, again.id, [2, 16], [28.5, 32.5], [2, 24])
    expectAt(board(applied, again.parts.side_l), [2, 2.5], [28.5, 32.5], [2, 23.875])
    const ofBoxFront = jointsAmong(applied, [again.parts.front!, kept.side_l, kept.side_r, kept.bottom]).filter((j) => j.a === again.parts.front)
    expect(ofBoxFront.map((j) => [j.type, j.a, j.links['params.depth'] ?? null])).toEqual([
      ['dovetail', again.parts.front, null],
      ['dovetail', again.parts.front, null],
      ['housing', again.parts.front, 'box_dado_d'],
    ])
    expect(ruleErrors(applied)).toEqual([])
    expect(withNames(applied, [], ids)).toEqual([])
  })

  it("a new front style keeps the box and its parts as they are: Brian's names, his wood, his locks", () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const was = drawerOf(m, ffId, upper)
    const box = boxOf(m, was.box)
    const p = box.parts
    // A cherry back he renamed, and a locked left side.
    const touched = edit(m, [
      { op: 'update_board', id: p.back, patch: { species: 'spc_black_cherry', name: 'Cherry back' } },
      { op: 'set_block', block: { ...box, renamed: [p.back] } },
      { op: 'update_board', id: p.side_l, patch: { locked: true } },
    ])
    const styled = edit(touched, setDrawerFront(touched, ffId, upper, { style: sources.door }, shop, ids))
    const fill = drawerOf(styled, ffId, upper)
    expect(fill.box).toBe(was.box)
    expect(fill.front).not.toBe(was.front)
    expect(blockById(styled, was.front)).toBeUndefined()
    expect(boxOf(styled, was.box).parts).toEqual(p)
    expect(board(styled, p.back)).toMatchObject({ species: 'spc_black_cherry', name: 'Cherry back' })
    expect(board(styled, p.side_l)).toMatchObject({ locked: true, dims: board(touched, p.side_l).dims })
    // The box measured from the new front's back face, as it was from the slab's.
    expect(boxOf(styled, was.box).box).toMatchObject({ z: { to: { of: fill.front, at: 'min' } } })
    expectBox(styled, was.box, [2, 16], [28.5, 32.5], [2, 24])
    expect(withNames(styled, [], ids)).toEqual([])

    // A slab again: still the same box.
    const slab = edit(styled, setDrawerFront(styled, ffId, upper, { style: 'slab' }, shop, ids))
    expect(drawerOf(slab, ffId, upper).box).toBe(was.box)
    expect(boxOf(slab, was.box).parts).toEqual(p)
    expect(board(slab, p.back)).toMatchObject({ species: 'spc_black_cherry', name: 'Cherry back' })
    expect(withNames(slab, [], ids)).toEqual([])
  })

  it('a door style as the front: a five-piece drawer front, which is never integral', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const styled = edit(m, setDrawerFront(m, ffId, upper, { style: sources.door }, shop, ids))
    const fill = drawerOf(styled, ffId, upper)
    expect(blockById(styled, fill.front)).toMatchObject({ type: 'frame', name: 'Drawer front, upper', parent: ffId })
    expectBox(styled, fill.front, [1, 17], [27.5, 33.5], [24, 24.75])
    expect(setDrawerFront(styled, ffId, upper, { attached: 'integral' }, shop, ids)).toEqual([])
    // A slab again.
    const slab = edit(styled, setDrawerFront(styled, ffId, upper, { style: 'slab' }, shop, ids))
    expect(blockById(slab, drawerOf(slab, ffId, upper).front)).toMatchObject({ type: 'slab', name: 'Drawer front, upper' })
  })

  it("each end's joint changes on its own", () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const box = drawerOf(m, ffId, upper).box
    const through = edit(m, setDrawerJoint(m, ffId, upper, 'front', 'through', ids))
    const p = boxOf(through, box).parts
    expect(boxOf(through, box).choices).toEqual({ front_joint: 'through', back_joint: 'dado' })
    expect(jointsAmong(through, [p.front!, p.side_l, p.side_r]).map((j) => [j.type, j.params])).toEqual(
      Array(2).fill(['dovetail', expect.objectContaining({ variant: 'through' })]),
    )
    // Through dovetails: the sides run to the box's front, 22″.
    expect(board(through, p.side_l).dims.l).toBeCloseTo(22, 9)

    // Box joints at the back: the back the box's full height across its back end, the sides into it
    // (still 22″), and the bottom in a groove in it too.
    const boxed = edit(through, setDrawerJoint(through, ffId, upper, 'back', 'box', ids))
    expect(jointsAmong(boxed, [p.back, p.side_l, p.side_r]).map((j) => [j.type, j.a])).toEqual(Array(2).fill(['box_joint', p.back]))
    cutClose(board(boxed, p.back), ['Back', 14, 4, 0.5])
    expectAt(board(boxed, p.back), [2, 16], [28.5, 32.5], [2, 2.5])
    expectAt(board(boxed, p.side_l), [2, 2.5], [28.5, 32.5], [2, 24])
    expectAt(board(boxed, p.bottom), [2.25, 15.75], [29, 29.25], [2.25, 23.75])
    expect(jointsAmong(boxed, [p.back, p.bottom]).map((j) => [j.type, j.a, j.links['params.depth']])).toEqual([['housing', p.back, 'box_dado_d']])
    expect(board(boxed, p.back).links['place.z.offset']).toBeUndefined()
    expect(board(boxed, p.bottom).links['place.z.extend.0']).toBeUndefined()
    expect(withNames(boxed, [], ids)).toEqual([])
    expect(setDrawerJoint(boxed, ffId, upper, 'back', 'box', ids)).toEqual([])
    expect(setDrawerJoint(boxed, ffId, upper, 'back', 'half_blind', ids)).toEqual([]) // not a back joint
    expect(ruleErrors(boxed)).toEqual([])

    // A dado again: in 1/2″ from the back end, on the bottom, which slides in under it.
    const dado = edit(boxed, setDrawerJoint(boxed, ffId, upper, 'back', 'dado', ids))
    expectAt(board(dado, p.back), [2.25, 15.75], [29.25, 32.5], [2.5, 3])
    expectAt(board(dado, p.side_l), [2, 2.5], [28.5, 32.5], [2, 24])
    expectAt(board(dado, p.bottom), [2.25, 15.75], [29, 29.25], [2.5, 23.75])
    expect(jointsAmong(dado, [p.back, p.bottom])).toEqual([])
    expect(board(dado, p.back).links['place.z.offset']).toBe('back_in')
    expect(board(dado, p.bottom).links['place.z.extend.0']).toBe('-back_in')
    expect(withNames(dado, [], ids)).toEqual([])
  })

  it('the rabbet and dowel joints give the sides their lengths', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const p = boxOf(m, drawerOf(m, ffId, upper).box).parts

    // A back rabbeted at its ends: the sides go into it only the rabbet's depth, 1/4″: 21 5/8 long.
    const rabbet = edit(m, setDrawerJoint(m, ffId, upper, 'back', 'rabbet', ids))
    cutClose(board(rabbet, p.side_l), ['Left side', 21.625, 4, 0.5])
    expectAt(board(rabbet, p.side_l), [2, 2.5], [28.5, 32.5], [2.25, 23.875])
    expectAt(board(rabbet, p.side_r), [15.5, 16], [28.5, 32.5], [2.25, 23.875])
    cutClose(board(rabbet, p.back), ['Back', 14, 4, 0.5])
    expectAt(board(rabbet, p.back), [2, 16], [28.5, 32.5], [2, 2.5])
    expectAt(board(rabbet, p.bottom), [2.25, 15.75], [29, 29.25], [2.25, 23.75])
    expect(ruleErrors(rabbet)).toEqual([])
    expect(withNames(rabbet, [], ids)).toEqual([])

    // A front rabbeted at its ends: the sides go into it 1/4″: 21 3/4.
    const front = edit(m, setDrawerJoint(m, ffId, upper, 'front', 'rabbet', ids))
    expect(jointsAmong(front, [p.front!, p.side_l]).map((j) => [j.type, j.a])).toEqual([['rabbet', p.front]])
    cutClose(board(front, p.side_l), ['Left side', 21.75, 4, 0.5])
    expectAt(board(front, p.side_l), [2, 2.5], [28.5, 32.5], [2, 23.75])
    expect(ruleErrors(front)).toEqual([])

    // Dowels: the sides stop at the box front's back face: 21 1/2.
    const dowels = edit(m, setDrawerJoint(m, ffId, upper, 'front', 'dowels', ids))
    expect(jointsAmong(dowels, [p.front!, p.side_l]).map((j) => [j.type, j.params])).toEqual([['butt', expect.objectContaining({ fastener: 'dowel' })]])
    cutClose(board(dowels, p.side_l), ['Left side', 21.5, 4, 0.5])
    expectAt(board(dowels, p.side_l), [2, 2.5], [28.5, 32.5], [2, 23.5])
    expect(ruleErrors(dowels)).toEqual([])
  })

  it('wooden runners', () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const box = drawerOf(m, ffId, upper).box
    const runners = woodenRunners(shop)
    const wood = edit(m, setDrawerSlide(m, ffId, upper, runners, shop, ids))
    // The box 1/32″ in each side and 1/16″ under the top, the whole room deep: 23 3/4″.
    expect(number(wood, box, 'side_clear')?.value).toBe(0.03125)
    expect(number(wood, box, 'top_clear')?.value).toBe(0.0625)
    expectBox(wood, box, [1.53125, 16.46875], [28, 32.9375], [0.25, 24])
    expect(drawerBoxWhy(wood, evaluateRules(wood).explain, box).d).toBe('23 3/4: the room behind the front')
    // Two Runners, 3/4 × 3/4, under the box's sides, from the back to the face frame, their tops level with the opening's bottom.
    const parts = boxOf(wood, box).parts
    expect(parts.runners).toHaveLength(2)
    const [l, r] = parts.runners.map((id) => board(wood, id))
    for (const b of [l, r]) cutClose(b, ['Runner', 23, 0.75, 0.75])
    expectAt(l, [1.53125, 2.28125], [27.25, 28], [0.25, 23.25])
    expectAt(r, [15.71875, 16.46875], [27.25, 28], [0.25, 23.25])
    expect(withNames(wood, [], ids)).toEqual([])
    expect(ruleErrors(wood)).toEqual([])

    // Back on slides: the runners go.
    const slid = edit(wood, setDrawerSlide(wood, ffId, upper, sources.slide, shop, ids))
    expect(boxOf(slid, box).parts.runners).toEqual([])
    expect(slid.boards.some((b) => b.id === l.id || b.id === r.id)).toBe(false)
  })

  it("wooden runners: the spacers back the runners, not the box's middle", () => {
    const { m, ids, ffId, upper } = drawerOverDoor()
    const box = drawerOf(m, ffId, upper).box
    const spacers = boxOf(m, box).parts.spacers
    const wood = edit(m, setDrawerSlide(m, ffId, upper, woodenRunners(shop), shop, ids))
    const p = boxOf(wood, box).parts
    expect(p.spacers).toEqual(spacers) // the same spacers, moved down
    const runners = p.runners.map((id) => worldAABB(board(wood, id)))
    for (const id of p.spacers) {
      const s = worldAABB(board(wood, id))
      // 2″ tall on the runners' middle, 27 5/8″.
      expect(s.min[1]).toBeCloseTo(26.625, 9)
      expect(s.max[1]).toBeCloseTo(28.625, 9)
      for (const r of runners) expect(s.min[1] <= r.min[1] + 1e-9 && s.max[1] >= r.max[1] - 1e-9).toBe(true)
    }
    expect(withNames(wood, [], ids)).toEqual([])
    expect(ruleErrors(wood)).toEqual([])

    // Back on slides: on the box's middle again.
    const slid = edit(wood, setDrawerSlide(wood, ffId, upper, sources.slide, shop, ids))
    expectAt(board(slid, spacers[0]), [1, 1.5], [29.5, 31.5], [2, 23.25])
    expect(withNames(slid, [], ids)).toEqual([])
  })

  it('wooden runners: two drawers by a mullion share one support, behind both runners', () => {
    const c = b36('runners')
    let m = withDrawer(c, withDrawer(c, c.m, c.left), c.right)
    const support = supportsOf(m)[0].board
    for (const s of [c.left, c.right]) m = edit(m, setDrawerSlide(m, c.ffId, s, woodenRunners(shop), shop, c.ids))
    expect(supportsOf(m).map((s) => s.board)).toEqual([support])
    const at = worldAABB(board(m, support))
    expect([at.min[1], at.max[1]]).toEqual([expect.closeTo(26.125, 9), expect.closeTo(29.125, 9)])
    const runners = [c.left, c.right].flatMap((s) => boxOf(m, drawerOf(m, c.ffId, s).box).parts.runners).map((id) => worldAABB(board(m, id)))
    expect(runners).toHaveLength(4)
    for (const r of runners) expect(at.min[1] <= r.min[1] + 1e-9 && at.max[1] >= r.max[1] - 1e-9).toBe(true)
    expect(withNames(m, [], c.ids)).toEqual([])
    expect(slideSupportOps(m, c.ids)).toEqual([])
    expect(ruleErrors(m)).toEqual([])
  })
})

describe('drawers as the face frame changes', () => {
  it('four drawers to five: the new opening gets a drawer like the rest', () => {
    // DB18: three rails split B18's face frame, graduated 1″ a step from the top, a drawer in each opening.
    const c = cabinet(B18, 'db18')
    const root = faceFrameOf(c.m).root.id
    const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 3, shop, c.ids))
    let m = edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'graduated', step: 1, from: 'max' }))
    for (const s of faceFrameOf(m).root.split!.sections) m = withDrawer(c, m, s.id)
    const was = faceFrameOf(m).root.split!.sections.map((s) => drawerOf(m, c.ffId, s.id))

    const five = edit(m, setSplitCount(m, c.ffId, root, 4, shop, c.ids))
    const sections = faceFrameOf(five).root.split!.sections
    expect(sections).toHaveLength(5)
    const fills = sections.map((s) => drawerOf(five, c.ffId, s.id))
    for (const f of fills) {
      expect(f).toMatchObject({ kind: 'drawer', fit: 'overlay', attached: 'applied', slide: sources.slide })
      expect(blockById(five, f.front)).toMatchObject({ type: 'slab', parent: c.ffId })
      const box = boxOf(five, f.box)
      expect(box.choices).toEqual({ front_joint: 'half_blind', back_joint: 'dado' })
      expect(box.parts.spacers).toHaveLength(2)
      expect(number(five, box.id, 'side_clear')?.value).toBe(0.5)
      expect(number(five, box.id, 'box_t')?.value).toBe(0.5)
    }
    // The four drawers there were keep their blocks; one more is new.
    const kept = new Set(was.map((f) => f.box))
    expect(fills.filter((f) => kept.has(f.box))).toHaveLength(4)
    expect(fills.map((f) => blockById(five, f.box)!.name)).toEqual([5, 4, 3, 2, 1].map((k) => `Drawer box, row ${k} from the top`))
    expect(supportsOf(five)).toEqual([])
    expect(withNames(five, [], c.ids)).toEqual([])
    expect(ruleErrors(five)).toEqual([])
  })

  it('splitting a drawer opening gives each new opening a drawer on the same slide', () => {
    const { m: plain, ids, ffId, upper } = drawerOverDoor()
    const m = edit(plain, setDrawerSlide(plain, ffId, upper, UNDER, shop, ids))
    const split = edit(m, splitSection(m, ffId, upper, 'mullions', 1, shop, ids))
    const top = sectionAt(faceFrameOf(split), 1).split!
    const fills = top.sections.map((s) => drawerOf(split, ffId, s.id))
    for (const f of fills) {
      expect(f).toMatchObject({ kind: 'drawer', slide: UNDER, attached: 'applied', fit: 'overlay' })
      expect(number(split, f.box, 'side_clear')?.value).toBe(0.3125)
      // A spacer at the stile only: the mullion has nothing behind it, so a support instead.
      expect(boxOf(split, f.box).parts.spacers).toHaveLength(1)
    }
    // Two openings 6 3/4″ wide, each box 1/2″ ... 5/16″ in each side.
    expectBox(split, fills[0].box, [1.8125, 7.9375], [28.5, 32.75], [3, 24])
    const supports = supportsOf(split)
    expect(supports).toHaveLength(1)
    expect(supports[0].mullion).toBe(top.dividers[0])
    expect(withNames(split, [], ids)).toEqual([])
    expect(ruleErrors(split)).toEqual([])
  })

  it('undo of a drawer fill brings back the exact cabinet, supports too', () => {
    const c = b36('undo')
    const pair = edit(c.m, setOpeningFill(c.m, c.ffId, c.lower, { kind: 'pair' }, sources, shop, c.ids))
    const m = withDrawer(c, withDrawer(c, pair, c.left), c.right)
    const support = supportsOf(m)[0]

    // A drawer replaced by a pair of doors: the other drawer keeps the support. (edit: undone exactly.)
    const ops = setOpeningFill(m, c.ffId, c.left, { kind: 'pair' }, sources, shop, c.ids)
    const doors = edit(m, ops)
    expect(fillOf(doors, c.ffId, c.left).kind).toBe('pair')
    expect(supportsOf(doors)).toEqual([support])
    expect(settled(change(m, ops))).toEqual(settled(doors))

    // The other drawer gone too: so is the support, and undo brings both back.
    const both = setOpeningFill(doors, c.ffId, c.right, { kind: 'open' }, sources, shop, c.ids)
    const open = edit(doors, both)
    expect(supportsOf(open)).toEqual([])
    expect(open.boards.some((b) => b.id === support.board)).toBe(false)
  })
})

describe('a slide support meets the nailer', () => {
  // A support whose height meets the nailer starts at the nailer's front face, screwed to it, so it
  // never passes through it; a lower one runs from the Back, as D4 says.
  const nailerOf = (m: Model): Board => board(m, caseOf(m).parts.nailer!)
  const jointsOf = (m: Model, id: string): Joint[] => m.joints.filter((j) => j.a === id || j.b === id)
  const zOf = (b: Board): [number, number] => [worldAABB(b).min[2], worldAABB(b).max[2]]
  const screwed = (nailer: Board, support: string) => [{ type: 'butt', a: nailer.id, b: support, params: { fastener: 'screw' } }]
  function twoDrawers(tag: string) {
    const c = b36(tag)
    return { c, m: withDrawer(c, withDrawer(c, c.m, c.left), c.right) }
  }

  it("B36's support is 22 1/4 long from the nailer's front face, with one screwed joint to it", () => {
    const { c, m } = twoDrawers('nailer')
    const [{ board: id }] = supportsOf(m)
    const support = board(m, id)
    const nailer = nailerOf(m)
    cutClose(support, ['Slide support', 22.25, 3, 1.5])
    expectAt(support, [17.25, 18.75], [29, 32], [1, 23.25])
    expect(zOf(support)[0]).toBeCloseTo(zOf(nailer)[1], 9) // its back end on the nailer's front face
    expect(jointsOf(m, id)).toMatchObject(screwed(nailer, id))
    expect(jointsOf(m, id)).toHaveLength(1)
    // The nailer overlaps nothing: no warning of any kind on the cabinet.
    expect(recomputeWarnings(m)).toEqual([])
    expect(withNames(m, [], c.ids)).toEqual([])
    expect(slideSupportOps(m, c.ids)).toEqual([])
    expect(ruleErrors(m)).toEqual([])
  })

  it('the support, its joint and their undo: one drawer makes them, the other drawer out keeps them, both out takes them away', () => {
    const c = b36('undo-nailer')
    const one = withDrawer(c, c.m, c.left) // edit(): accepted, written as validateOps hands it over, undone exactly
    const [{ board: id }] = supportsOf(one)
    expect(jointsOf(one, id)).toHaveLength(1)
    const both = withDrawer(c, one, c.right)
    expect(supportsOf(both).map((s) => s.board)).toEqual([id])
    expect(jointsOf(both, id)).toEqual(jointsOf(one, id))
    // roundTrip: the forward edit, then its inverse, back to the same model; the support and its joint
    // come back with the same ids.
    const out = setOpeningFill(both, c.ffId, c.left, { kind: 'open' }, sources, shop, c.ids)
    const kept = roundTrip(both, out)
    expect(jointsOf(kept, id)).toEqual(jointsOf(one, id))
    const none = roundTrip(
      kept,
      setOpeningFill(kept, c.ffId, c.right, { kind: 'open' }, sources, shop, c.ids),
    )
    expect(none.boards.some((b) => b.id === id)).toBe(false)
    expect(none.joints.some((j) => j.a === id || j.b === id)).toBe(false)
    expect(settled(none)).toEqual(settled(c.m))
  })

  it('a support lower than the nailer still runs from the Back', () => {
    // The face frame split by one full-height mullion, each side by a rail, a drawer in each opening;
    // the right side's top opening set to 5″, so its drawers reach the nailer and the others don't.
    const c = cabinet(B36, 'mixed-nailer')
    const root = faceFrameOf(c.m).root.id
    let m = edit(c.m, splitSection(c.m, c.ffId, root, 'mullions', 1, shop, c.ids))
    for (const k of [0, 1]) m = edit(m, splitSection(m, c.ffId, sectionAt(faceFrameOf(m), k).id, 'rails', 1, shop, c.ids))
    for (const k of [0, 1]) for (const s of sectionAt(faceFrameOf(m), k).split!.sections) m = withDrawer(c, m, s.id)
    m = edit(m, setOpeningSize(m, c.ffId, sectionAt(faceFrameOf(m), 1, 1).id, 5, shop, c.ids))
    expect(supportsOf(m)).toHaveLength(4)
    const nailer = nailerOf(m)
    const [top, ...below] = supportsOf(m)
      .map((s) => board(m, s.board))
      .sort((p, q) => worldAABB(q).max[1] - worldAABB(p).max[1])
    // The one at the top meets the nailer: screwed to it, from its front face.
    expect(worldAABB(top).max[1]).toBeGreaterThan(worldAABB(nailer).min[1])
    cutClose(top, ['Slide support', 22.25, 3, 1.5])
    expect(jointsOf(m, top.id)).toMatchObject(screwed(nailer, top.id))
    // The three below it stand on the Back, as D4 says, with no joint.
    expect(below).toHaveLength(3)
    for (const b of below) {
      expect(worldAABB(b).max[1], b.id).toBeLessThanOrEqual(worldAABB(nailer).min[1])
      cutClose(b, ['Slide support', 23, 3, 1.5])
      expect(zOf(b)).toEqual([expect.closeTo(0.25, 9), expect.closeTo(23.25, 9)])
      expect(jointsOf(m, b.id)).toEqual([])
    }
    expect(recomputeWarnings(m)).toEqual([])
    expect(withNames(m, [], c.ids)).toEqual([])
  })

  it('follows the nailer through a solid top, a full back, an inset one and stretchers again', () => {
    const { c, m } = twoDrawers('follow')
    const [{ board: id }] = supportsOf(m)
    const checkAt = (at: Model, from: number): void => {
      expect(supportsOf(at).map((s) => s.board)).toEqual([id])
      const support = board(at, id)
      const nailer = nailerOf(at)
      expect(zOf(support)[0]).toBeCloseTo(zOf(nailer)[1], 9)
      expect(zOf(support)[0]).toBeCloseTo(from, 9)
      expect(zOf(support)[1]).toBeCloseTo(23.25, 9)
      expect(jointsOf(at, id)).toMatchObject(screwed(nailer, id))
      expect(jointsOf(at, id)).toHaveLength(1)
      expect(recomputeWarnings(at)).toEqual([])
      expect(withNames(at, [], c.ids)).toEqual([])
      expect(ruleErrors(at)).toEqual([])
    }
    // A solid top: the nailer under it, the same place.
    const solid = edit(m, setCaseTop(m, c.caseId, 'solid', shop, c.ids))
    checkAt(solid, 1)
    // A full back: thicker, the nailer and the support move with it.
    const full = edit(solid, setCaseBack(solid, c.caseId, 'full', shop, c.ids))
    expect(zOf(nailerOf(full))[1]).toBeGreaterThan(zOf(nailerOf(solid))[1])
    checkAt(full, zOf(nailerOf(full))[1])
    // (Not through edit(): the inverse of full → inset is refused today, drawers or none.)
    const inset = change(full, setCaseBack(full, c.caseId, 'inset', shop, c.ids))
    checkAt(inset, 1)
    const stretchers = edit(inset, setCaseTop(inset, c.caseId, 'stretchers', shop, c.ids))
    checkAt(stretchers, 1)
  })

  it('a drawer opening that grows out of the nailer\'s height gives the support back to the Back, and back again', () => {
    const { c, m } = twoDrawers('grow')
    const [{ board: id }] = supportsOf(m)
    const upper = sectionAt(faceFrameOf(m), 1).id
    // The upper openings 9″ tall: the support, 3″ on the boxes' middle, ends below the nailer.
    const tall = edit(m, setOpeningSize(m, c.ffId, upper, 9, shop, c.ids))
    expect(supportsOf(tall).map((s) => s.board)).toEqual([id]) // the same board
    cutClose(board(tall, id), ['Slide support', 23, 3, 1.5])
    expect(zOf(board(tall, id))).toEqual([expect.closeTo(0.25, 9), expect.closeTo(23.25, 9)])
    expect(jointsOf(tall, id)).toEqual([])
    expect(recomputeWarnings(tall)).toEqual([])
    expect(withNames(tall, [], c.ids)).toEqual([])
    // And 5″ again: back to the nailer, screwed.
    const back = edit(tall, setOpeningSize(tall, c.ffId, upper, 5, shop, c.ids))
    expect(supportsOf(back).map((s) => s.board)).toEqual([id])
    cutClose(board(back, id), ['Slide support', 22.25, 3, 1.5])
    expect(jointsOf(back, id)).toMatchObject(screwed(nailerOf(back), id))
    expect(withNames(back, [], c.ids)).toEqual([])
  })

  it('a locked support is left as it is, joint and all, while the nailer moves', () => {
    const { c, m } = twoDrawers('lock-nailer')
    const [{ board: id }] = supportsOf(m)
    const locked = edit(m, [{ op: 'update_board', id, patch: { locked: true } }])
    const ops = withNames(locked, [{ op: 'set_piece_size', size: [36, 36.5, 24] }], c.ids)
    expect(ops.filter((o) => ('id' in o && o.id === id) || ('target' in o && o.target === id))).toEqual([])
    expect(ops.filter((o) => o.op === 'add_joint' || o.op === 'remove_joint').filter((o) => JSON.stringify(o).includes(id))).toEqual([])
    const after = edit(locked, ops)
    expect(board(after, id)).toMatchObject({ locked: true, place: board(locked, id).place })
    expect(jointsOf(after, id)).toEqual(jointsOf(locked, id))
    expect(withNames(after, [], c.ids)).toEqual([])
  })
})
