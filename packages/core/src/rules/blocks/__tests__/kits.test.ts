import { describe, it, expect } from 'vitest'
import {
  SHOP_DEFAULTS,
  boxesOf,
  makeCabinetOps,
  removeSplit,
  resolveOpenings,
  sameInSiblings,
  seqIds,
  setCaseJoint,
  setCaseTop,
  setDividerPosition,
  setFaceFrameJoint,
  setOpeningSize,
  setShelves,
  setSplitCount,
  setSplitSpacing,
  siblingsToMatch,
  splitSection,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { Board, CabinetSpec, CaseBlock, FrameBlock, IdMaker, Joint, Model, Op, Section } from '../../../index.js'
import { build, roundTrip } from './helpers.js'

// Splitting any block's sections (build 2a, Task 10; cabinets design §5.2–5.4, plan D4): a face frame's
// openings and a case's interior split as a door's panels do, each through its block's kit: a face
// frame takes middle rails and mullions, a case fixed shelves and partitions. A case's section takes
// adjustable shelves, and an opening's size is set by setting one divider beside it. Every size is the
// plan's D4 table: the 18″ base cabinet (B18, its face frame split here), the 36″ one (B36), the 18″
// drawer bank (DB18) and the 30″ wall cabinet (W3030), every opening open.

const shop = SHOP_DEFAULTS
const B18: CabinetSpec = { name: 'Case', size: [18, 34.5, 24], wood: 'spc_black_cherry', top: 'stretchers', base: true, nailer: true }
const B36: CabinetSpec = { ...B18, size: [36, 34.5, 24] }
const W3030: CabinetSpec = { name: 'Case', size: [30, 30, 12], wood: 'spc_black_cherry', top: 'solid', base: false, nailer: true }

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
// The section at a path of child indexes from a block's root.
const sectionAt = (block: FrameBlock | CaseBlock, ...path: number[]): Section => path.reduce<Section>((s, k) => s.split!.sections[k], block.root)

// The boards with that name, and the one board with it.
const named = (m: Model, name: string): Board[] => m.boards.filter((b) => b.name === name)
const part = (m: Model, name: string): Board => {
  const found = named(m, name)
  if (found.length !== 1) throw new Error(`${found.length} boards named ${name}`)
  return found[0]
}
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const cut = (b: Board): [string, number, number, number] => [b.name, b.dims.l, b.dims.w, b.dims.t]
// A board's world box, to within rounding: [x min, x max], [y min, y max], [z min, z max].
function expectBox(b: Board, x: [number, number], y: [number, number], z: [number, number]): void {
  const { min, max } = worldAABB(b)
  ;[x, y, z].forEach(([lo, hi], i) => {
    expect(min[i], `${b.name} min ${'xyz'[i]}`).toBeCloseTo(lo, 9)
    expect(max[i], `${b.name} max ${'xyz'[i]}`).toBeCloseTo(hi, 9)
  })
}
const joints = (m: Model, a: string, b: string): Joint[] => m.joints.filter((j) => (j.a === a && j.b === b) || (j.a === b && j.b === a))
const number = (m: Model, block: string, name: string) => m.piece?.numbers.find((n) => n.block === block && n.name === name)
const ruleErrors = (m: Model) => validateOps([], m).rule_errors
// What an axes placement's rule on one axis is set against.
function anchoredTo(b: Board, axis: 'x' | 'y' | 'z'): string[] {
  const p = b.place
  if (p?.kind !== 'axes') throw new Error(`${b.name} is not placed on axes`)
  const r = p[axis]
  return r.rule === 'at' ? [r.to.of] : [r.from.of, r.to.of]
}

// Every opening a block's sections hold, as the rules resolve it, with what fills it and its name,
// from the bottom, then from the left: x and y are its rectangle's extent.
type Seen = { kind: string; name: string; x: [number, number]; y: [number, number] }
function openings(m: Model, blockId: string): Seen[] {
  const block = (m.blocks ?? []).find((b) => b.id === blockId) as FrameBlock | CaseBlock
  const leaves = (s: Section): Section[] => (s.split ? s.split.sections.flatMap(leaves) : [s])
  const resolved = resolveOpenings(m, boxesOf(m)).openings
  return leaves(block.root)
    .map((s): Seen => {
      const r = resolved.find((o) => o.id === s.fill!.opening)
      const o = m.openings.find((x) => x.id === s.fill!.opening)
      if (!r || !o) throw new Error(`no opening ${s.fill!.opening}`)
      return { kind: s.fill!.kind, name: o.name, x: [r.min[0], r.max[0]], y: [r.min[1], r.max[1]] }
    })
    .sort((p, q) => p.y[0] - q.y[0] || p.x[0] - q.x[0])
}
const round = (v: number): number => Math.round(v * 1e6) / 1e6
const sizes = (seen: Seen[]): [number, number][] => seen.map((o) => [round(o.x[1] - o.x[0]), round(o.y[1] - o.y[0])])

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

// B18's face frame split into its drawer opening over its door opening: one rail, the opening above
// it 5″ tall (D4: drawer 15 × 5, door 15 × 21).
function drawerOverDoor(c: Cabinet): Model {
  const root = faceFrameOf(c.m).root.id
  const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 1, shop, c.ids))
  return edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'openings', sizes: [5], from: 'max' }))
}

describe('the face frame', () => {
  it('a rail splits the face frame', () => {
    const c = cabinet(B18, 'b18')
    const m = drawerOverDoor(c)
    const rail = part(m, 'Middle rail')

    // Between the stiles, in the cabinet's wood, as thick as the face frame; no groove.
    expect(cut(rail)).toEqual(['Middle rail', 15, 1.5, 0.75])
    expect(rail.species).toBe('spc_black_cherry')
    expect(rail.edge_grooves).toEqual([])
    expectBox(rail, [1.5, 16.5], [26.5, 28], [23.25, 24])
    // Pocket screwed to each stile, as the face frame's rails are.
    for (const stile of ['Left stile', 'Right stile']) {
      expect(joints(m, part(m, stile).id, rail.id)).toMatchObject([{ type: 'butt', a: part(m, stile).id, params: { fastener: 'pocket_screw' } }])
    }
    // Its width the face frame's middle rail width, made following the stile width.
    expect(faceFrameOf(m).root.split).toMatchObject({ dir: 'rails', width: 'mid_rail_w', tenon: null, spacing: { kind: 'openings', sizes: [5], from: 'max' } })
    expect(number(m, c.ffId, 'mid_rail_w')).toMatchObject({ value: 1.5, rule: { expr: { n: 'stile_w' }, round: 'none' }, label: 'Middle rail width', source: 'block' })
    expect(number(m, c.caseId, 'mid_rail_w')).toBeUndefined()

    // The door opening 15 × 21, the drawer opening 15 × 5 above it, both open.
    expect(openings(m, c.ffId)).toEqual([
      { kind: 'open', name: 'Opening', x: [1.5, 16.5], y: [5.5, 26.5] },
      { kind: 'open', name: 'Opening', x: [1.5, 16.5], y: [28, 33] },
    ])
    expect(ruleErrors(m)).toEqual([])
  })

  it('a mullion splits a face frame opening', () => {
    const c = cabinet(B36, 'b36')
    const m0 = drawerOverDoor(c)
    const upper = sectionAt(faceFrameOf(m0), 1).id
    const m = edit(m0, splitSection(m0, c.ffId, upper, 'mullions', 1, shop, c.ids))

    // Centred between the stiles, from the middle rail up to the top rail.
    const mullion = part(m, 'Mullion')
    expectBox(mullion, [17.25, 18.75], [28, 33], [23.25, 24])
    expect(cut(mullion)).toEqual(['Mullion', 5, 1.5, 0.75])
    for (const rail of ['Middle rail', 'Top rail']) {
      expect(joints(m, part(m, rail).id, mullion.id)).toMatchObject([{ type: 'butt', a: part(m, rail).id, params: { fastener: 'pocket_screw' } }])
    }
    expect(number(m, c.ffId, 'div_w_1')).toMatchObject({ value: 1.5, rule: { expr: { n: 'stile_w' } }, label: 'Mullion width, upper section' })
    // Two drawer openings 15 3/4″ wide over the door opening.
    expect(sizes(openings(m, c.ffId))).toEqual([
      [33, 21],
      [15.75, 5],
      [15.75, 5],
    ])
    expect(ruleErrors(m)).toEqual([])
  })

  it('splitting an open opening gives open openings', () => {
    const c = cabinet(B18, 'b18')
    const root = faceFrameOf(c.m).root.id
    const m = edit(c.m, splitSection(c.m, c.ffId, root, 'mullions', 2, shop, c.ids))
    // Three openings, each its own, open and named as the opening it split: (15 − 2 × 1 1/2) ÷ 3 = 4.
    const seen = openings(m, c.ffId)
    expect(seen.map((o) => [o.kind, o.name])).toEqual(Array(3).fill(['open', 'Opening']))
    expect(sizes(seen)).toEqual(Array(3).fill([4, 27.5]))
    expect(new Set(faceFrameOf(m).root.split!.sections.map((s) => s.fill!.opening)).size).toBe(3)
    expect(named(m, 'Mullion')).toHaveLength(2)

    // Back to one opening: open again.
    const again = edit(m, removeSplit(m, c.ffId, root, shop, c.ids))
    expect(openings(again, c.ffId)).toEqual([{ kind: 'open', name: 'Opening', x: [1.5, 16.5], y: [5.5, 33] }])
    expect(named(again, 'Mullion')).toEqual([])
    expect(number(again, c.ffId, 'div_w_1')).toBeUndefined()

    // A case's interior: its new sections are open interiors.
    const w = cabinet(W3030, 'w3030')
    const split = edit(w.m, splitSection(w.m, w.caseId, caseOf(w.m).root.id, 'rails', 1, shop, w.ids))
    expect(openings(split, w.caseId).map((o) => [o.kind, o.name])).toEqual([
      ['open', 'Interior'],
      ['open', 'Interior'],
    ])
  })

  it('do the same in the other openings', () => {
    const c = cabinet(B18, 'b18')
    const m0 = drawerOverDoor(c)
    const [lower, upper] = faceFrameOf(m0).root.split!.sections.map((s) => s.id)
    const m1 = edit(m0, splitSection(m0, c.ffId, upper, 'mullions', 1, shop, c.ids))
    expect(siblingsToMatch(m1, c.ffId, upper)).toEqual([lower])
    const m = edit(m1, sameInSiblings(m1, c.ffId, upper, shop, c.ids))

    // The door opening takes a mullion too, sharing the drawer opening's width number: four openings
    // (15 − 1 1/2) ÷ 2 = 6 3/4″ wide.
    const ff = faceFrameOf(m)
    expect(sectionAt(ff, 0).split).toMatchObject({ dir: 'mullions', width: sectionAt(ff, 1).split!.width })
    expect(sizes(openings(m, c.ffId)).map(([x]) => x)).toEqual([6.75, 6.75, 6.75, 6.75])
    expect(openings(m, c.ffId).every((o) => o.kind === 'open')).toBe(true)
    expect(named(m, 'Mullion, lower section')).toHaveLength(1)
    expect(siblingsToMatch(m, c.ffId, upper)).toEqual([])
    expect(ruleErrors(m)).toEqual([])
  })

  it("a mortise-and-tenon face frame's new divider is tenoned, its short tenons its split's own", () => {
    const c = cabinet(B18, 'b18')
    const mt = edit(c.m, setFaceFrameJoint(c.m, c.ffId, 'mt', shop, c.ids))
    const root = faceFrameOf(mt).root.id
    const m0 = edit(mt, splitSection(mt, c.ffId, root, 'rails', 1, shop, c.ids))
    const m = edit(m0, splitSection(m0, c.ffId, sectionAt(faceFrameOf(m0), 1).id, 'mullions', 1, shop, c.ids))
    const rail = part(m, 'Middle rail')
    const mullion = part(m, 'Mullion')

    // The rail into the stiles: the face frame's tenon numbers.
    expect(joints(m, part(m, 'Left stile').id, rail.id)).toMatchObject([
      { type: 'mortise_tenon', params: { loose: false }, links: { 'params.depth': 'tenon_len', 'params.thickness': 'tenon_t' } },
    ])
    // The mullion into the rails: its split's divider tenon, (1 1/2 − 1/4) ÷ 2 = 5/8″.
    const tenon = sectionAt(faceFrameOf(m), 1).split!.tenon
    expect(tenon).not.toBeNull()
    expect(number(m, c.ffId, tenon!)?.value).toBe(0.625)
    for (const into of [rail.id, part(m, 'Top rail').id]) {
      expect(joints(m, into, mullion.id)).toMatchObject([{ type: 'mortise_tenon', links: { 'params.depth': tenon, 'params.thickness': 'tenon_t' } }])
    }
    expect(ruleErrors(m)).toEqual([])
  })
})

describe('the case', () => {
  it('a fixed shelf and a partition in the case', () => {
    const w = cabinet(W3030, 'w3030')
    const m0 = edit(w.m, splitSection(w.m, w.caseId, caseOf(w.m).root.id, 'rails', 1, shop, w.ids))
    const shelf = part(m0, 'Shelf')

    // Laid flat between the sides in their dadoes (28 1/2″), from the Back's front face to the case's
    // front (11″), in the case stock; halfway up the interior.
    expect(cut(shelf)).toEqual(['Shelf', 28.5, 11, 0.75])
    expect(shelf).toMatchObject({ kind: 'sheet', species: 'spc_bb_ply_34', links: { 'dims.t': 'div_w_1' } })
    expectBox(shelf, [0.75, 29.25], [15, 15.75], [0.25, 11.25])
    for (const side of ['Left side', 'Right side']) {
      expect(joints(m0, part(m0, side).id, shelf.id)).toMatchObject([{ type: 'housing', a: part(m0, side).id, links: { 'params.depth': 'dado_d' } }])
    }
    expect(number(m0, w.caseId, 'div_w_1')).toMatchObject({ value: 0.75, rule: { expr: { n: 'case_t' } }, label: 'Shelf thickness', source: 'block' })

    // A partition in the lower section: standing on the bottom, under the shelf, housed in both.
    const lower = sectionAt(caseOf(m0), 0).id
    const m = edit(m0, splitSection(m0, w.caseId, lower, 'mullions', 1, shop, w.ids))
    const partition = part(m, 'Partition')
    expect(cut(partition)).toEqual(['Partition', 14, 11, 0.75])
    expectBox(partition, [14.625, 15.375], [1.25, 15.25], [0.25, 11.25])
    expect(anchoredTo(partition, 'y')).toEqual([part(m, 'Bottom').id, shelf.id])
    for (const into of ['Bottom', 'Shelf']) {
      expect(joints(m, part(m, into).id, partition.id)).toMatchObject([{ type: 'housing', a: part(m, into).id }])
    }
    expect(number(m, w.caseId, 'div_w_2')).toMatchObject({ value: 0.75, label: 'Partition thickness, lower section' })
    expect(sizes(openings(m, w.caseId))).toEqual([
      [13.625, 13.5],
      [13.625, 13.5],
      [28, 13.5],
    ])
    expect(ruleErrors(m)).toEqual([])
  })

  it('two adjustable shelves', () => {
    const w = cabinet(W3030, 'w3030')
    const root = caseOf(w.m).root
    const m = edit(w.m, setShelves(w.m, w.caseId, root.id, 2, shop, w.ids))

    // Spaced evenly up the interior, short of each side by 1/16″ and of the case's front by 1″.
    const shelves = named(m, 'Adjustable shelf').sort((p, q) => worldAABB(p).min[1] - worldAABB(q).min[1])
    expect(shelves.map(cut)).toEqual(Array(2).fill(['Adjustable shelf', 27.875, 10, 0.75]))
    expectBox(shelves[0], [1.0625, 28.9375], [10.25, 11], [0.25, 10.25])
    expectBox(shelves[1], [1.0625, 28.9375], [19.75, 20.5], [0.25, 10.25])
    expect(shelves[0]).toMatchObject({
      kind: 'sheet',
      species: 'spc_bb_ply_34',
      links: { 'dims.t': 'case_t', 'place.x.extend.0': '-shelf_clear', 'place.x.extend.1': '-shelf_clear', 'place.z.extend.1': '-shelf_setback' },
    })
    expect(m.joints.filter((j) => shelves.some((s) => s.id === j.a || s.id === j.b))).toEqual([])
    // The interior holds them, in its own opening.
    expect(caseOf(m).root.fill).toEqual({ kind: 'shelves', opening: root.fill!.opening, boards: shelves.map((s) => s.id) })
    expect(ruleErrors(m)).toEqual([])

    // Three: the two keep their ids, spaced again with a third.
    const three = edit(m, setShelves(m, w.caseId, root.id, 3, shop, w.ids))
    const fill = caseOf(three).root.fill
    expect(fill?.kind === 'shelves' && fill.boards.slice(0, 2)).toEqual(shelves.map((s) => s.id))
    expect(named(three, 'Adjustable shelf').map((b) => worldAABB(b).min[1]).sort((p, q) => p - q)).toEqual([7.875, 15, 22.125])
    // None: the interior open again.
    const none = edit(three, setShelves(three, w.caseId, root.id, 0, shop, w.ids))
    expect(caseOf(none).root.fill).toEqual({ kind: 'open', opening: root.fill!.opening })
    expect(named(none, 'Adjustable shelf')).toEqual([])
    // The count it has, a face frame or a section that isn't there: nothing to change.
    expect(setShelves(m, w.caseId, root.id, 2, shop, w.ids)).toEqual([])
    expect(setShelves(w.m, w.caseId, root.id, 0, shop, w.ids)).toEqual([])
    expect(setShelves(w.m, w.ffId, faceFrameOf(w.m).root.id, 2, shop, w.ids)).toEqual([])
    expect(setShelves(w.m, w.caseId, 'sec_none', 2, shop, w.ids)).toEqual([])
  })

  it('a split copies the fill it splits: adjustable shelves in each new section', () => {
    const w = cabinet(W3030, 'w3030')
    const root = caseOf(w.m).root.id
    const shelved = edit(w.m, setShelves(w.m, w.caseId, root, 2, shop, w.ids))
    const m = edit(shelved, splitSection(shelved, w.caseId, root, 'mullions', 1, shop, w.ids))

    // Each side of the partition holds two shelves of its own, in its own opening.
    const [left, right] = caseOf(m).root.split!.sections
    for (const s of [left, right]) expect(s.fill).toMatchObject({ kind: 'shelves', boards: [expect.any(String), expect.any(String)] })
    expect(named(m, 'Adjustable shelf')).toHaveLength(4)
    const lefts = left.fill?.kind === 'shelves' ? left.fill.boards.map((id) => board(m, id)) : []
    for (const s of lefts) expect(anchoredTo(s, 'x')).toEqual([left.fill!.opening, left.fill!.opening])
    expectBox(lefts[0], [1.0625, 14.5625], [10.25, 11], [0.25, 10.25])
    expect(ruleErrors(m)).toEqual([])

    // A second partition: the right section moves beside it, its shelves set in its new opening.
    const two = edit(m, setSplitCount(m, w.caseId, root, 2, shop, w.ids))
    const sections = caseOf(two).root.split!.sections
    expect(sections.map((s) => s.fill?.kind)).toEqual(['shelves', 'shelves', 'shelves'])
    const moved = sections[2].fill?.kind === 'shelves' ? sections[2].fill : null
    expect(moved?.boards).toEqual(right.fill?.kind === 'shelves' ? right.fill.boards : null)
    expect(moved?.opening).not.toBe(right.fill!.opening)
    for (const id of moved!.boards) expect(anchoredTo(board(two, id), 'y')).toEqual([moved!.opening, moved!.opening])
    expect(named(two, 'Adjustable shelf')).toHaveLength(6)
    expect(ruleErrors(two)).toEqual([])

    // No partition: one section with two shelves.
    const one = edit(two, removeSplit(two, w.caseId, root, shop, w.ids))
    expect(caseOf(one).root.fill).toMatchObject({ kind: 'shelves', boards: [expect.any(String), expect.any(String)] })
    expect(named(one, 'Adjustable shelf')).toHaveLength(2)
    expect(named(one, 'Partition')).toEqual([])
  })
})

describe("a divider not fixed to its section is refused in its block's words", () => {
  // The divider a split makes, placed some other way: none at all (its add_board's place null).
  const unfixed = (ops: Op[], name: string): Op[] =>
    ops.map((o) => (o.op === 'add_board' && o.board.name === name ? { ...o, board: { ...o.board, place: null } } : o))

  it("a face frame's mullion: \"The face frame's layout…\"", () => {
    const c = cabinet(B18, 'ffword')
    const ops = splitSection(c.m, c.ffId, faceFrameOf(c.m).root.id, 'mullions', 1, shop, c.ids)
    expect(validateOps(ops, c.m).errors).toEqual([])
    const errors = validateOps(unfixed(ops, 'Mullion'), c.m).errors
    expect(errors).toContain("The face frame's layout puts Mullion in a section it isn't fixed to.")
    expect(errors.join(' ')).not.toMatch(/door/)
  })

  it("a case's fixed shelf: \"The case's layout…\"", () => {
    const w = cabinet(W3030, 'caseword')
    const ops = splitSection(w.m, w.caseId, caseOf(w.m).root.id, 'rails', 1, shop, w.ids)
    expect(validateOps(ops, w.m).errors).toEqual([])
    const errors = validateOps(unfixed(ops, 'Shelf'), w.m).errors
    expect(errors).toContain("The case's layout puts Shelf in a section it isn't fixed to.")
    expect(errors.join(' ')).not.toMatch(/door/)
  })
})

describe('setOpeningSize', () => {
  // DB18: three rails split B18's face frame, graduated 1″ a step from the top: 4 1/4, 5 1/4, 6 1/4
  // and 7 1/4 from the top (D4).
  function drawerBank(): Cabinet {
    const c = cabinet(B18, 'db18')
    const root = faceFrameOf(c.m).root.id
    const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 3, shop, c.ids))
    const m = edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'graduated', step: 1, from: 'max' }))
    return { ...c, m }
  }
  const fromTop = (m: Model, ffId: string): number[] => sizes(openings(m, ffId)).map(([, y]) => y).reverse()

  it("the drawer bank's top opening set to 5″", () => {
    const db = drawerBank()
    expect(fromTop(db.m, db.ffId)).toEqual([4.25, 5.25, 6.25, 7.25])
    const top = sectionAt(faceFrameOf(db.m), 3).id
    const m = edit(db.m, setOpeningSize(db.m, db.ffId, top, 5, shop, db.ids))

    // The rail under it set 5″ below the top rail; the rails below keep their graduated spacing.
    expect(fromTop(m, db.ffId)).toEqual([5, 5, 6, 7])
    const split = faceFrameOf(m).root.split!
    expect(split.spacing).toMatchObject({ kind: 'set' })
    expect(split.sections[0].split).toMatchObject({ dividers: expect.any(Array), spacing: { kind: 'graduated', step: 1, from: 'max' } })
    expect(ruleErrors(m)).toEqual([])

    // Again: the set rail moves, nothing else changes shape.
    const again = edit(m, setOpeningSize(m, db.ffId, sectionAt(faceFrameOf(m), 1).id, 6.5, shop, db.ids))
    expect(faceFrameOf(again).root.split!.dividers).toEqual(split.dividers)
    expect(fromTop(again, db.ffId)).toEqual([6.5, 4.5, 5.5, 6.5])

    // The bottom opening: the rail above it is set, and the rest keep their spacing above it.
    const bottom = sectionAt(faceFrameOf(db.m), 0).id
    const low = edit(db.m, setOpeningSize(db.m, db.ffId, bottom, 8, shop, db.ids))
    expect(fromTop(low, db.ffId)).toEqual([4, 5, 6, 8])
  })

  it('a refused size keeps the cabinet as it was', () => {
    const db = drawerBank()
    const top = sectionAt(faceFrameOf(db.m), 3).id
    // No room left below for three openings and two rails.
    const v = validateOps(setOpeningSize(db.m, db.ffId, top, 25, shop, db.ids), db.m)
    expect(v.ok).toBe(false)
    expect(v.errors.join(' ')).toMatch(/room|spaced/)
    // Nothing to set: no size, a section that isn't in a split, or one the block lacks.
    expect(setOpeningSize(db.m, db.ffId, top, 0, shop, db.ids)).toEqual([])
    expect(setOpeningSize(db.m, db.ffId, faceFrameOf(db.m).root.id, 5, shop, db.ids)).toEqual([])
    expect(setOpeningSize(db.m, db.ffId, 'sec_none', 5, shop, db.ids)).toEqual([])
  })

  it('a set of openings keeps the sizes either side', () => {
    const c = cabinet(B18, 'b18')
    const root = faceFrameOf(c.m).root.id
    const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 2, shop, c.ids))
    const m0 = edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'openings', sizes: [5, 6], from: 'max' }))
    expect(fromTop(m0, c.ffId)).toEqual([5, 6, 13.5])
    const m = edit(m0, setOpeningSize(m0, c.ffId, sectionAt(faceFrameOf(m0), 0).id, 12, shop, c.ids))
    expect(fromTop(m, c.ffId)).toEqual([5, 7.5, 12])
  })

  // A middle opening (fix round 1): B18's face frame with two rails spaced each way, its middle
  // opening set to 10″. The openings come to 24 1/2″ between the top and bottom rails.
  type Spacing = Parameters<typeof setSplitSpacing>[3]
  function twoRails(spacing: Spacing | null): Cabinet {
    const c = cabinet(B18, 'mid')
    const root = faceFrameOf(c.m).root.id
    const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 2, shop, c.ids))
    return { ...c, m: spacing ? edit(split, setSplitSpacing(split, c.ffId, root, spacing)) : split }
  }
  const middle = (m: Model): string => sectionAt(faceFrameOf(m), 1).id

  it('a middle opening set to 10″, even: the rail above it set, the opening below it the same', () => {
    const c = twoRails(null)
    const m = edit(c.m, setOpeningSize(c.m, c.ffId, middle(c.m), 10, shop, c.ids))
    expect(fromTop(m, c.ffId)).toEqual([4.5, 10, 10])
    expect(ruleErrors(m)).toEqual([])
  })

  it('a middle opening set to 10″, graduated: the opening below it a step bigger', () => {
    const c = twoRails({ kind: 'graduated', step: 1, from: 'max' })
    expect(fromTop(c.m, c.ffId)).toEqual([7.166667, 8.166667, 9.166667])
    const m = edit(c.m, setOpeningSize(c.m, c.ffId, middle(c.m), 10, shop, c.ids))
    expect(fromTop(m, c.ffId)).toEqual([3.5, 10, 11])
    expect(ruleErrors(m)).toEqual([])
  })

  it('a middle opening set to 10″, set opening sizes: its size typed in its place, the top kept', () => {
    const c = twoRails({ kind: 'openings', sizes: [5, 6], from: 'max' })
    const m = edit(c.m, setOpeningSize(c.m, c.ffId, middle(c.m), 10, shop, c.ids))
    expect(fromTop(m, c.ffId)).toEqual([5, 10, 9.5])
    expect(faceFrameOf(m).root.split!.spacing).toEqual({ kind: 'openings', sizes: [5, 10], from: 'max' })
    expect(ruleErrors(m)).toEqual([])
  })

  it("a middle opening whose rail above is set already: the drawer bank's second drawer", () => {
    const c = cabinet(B18, 'db18')
    const root = faceFrameOf(c.m).root.id
    const split = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 3, shop, c.ids))
    const db = edit(split, setSplitSpacing(split, c.ffId, root, { kind: 'graduated', step: 1, from: 'max' }))
    const m0 = edit(db, setOpeningSize(db, c.ffId, sectionAt(faceFrameOf(db), 3).id, 5, shop, c.ids))
    expect(fromTop(m0, c.ffId)).toEqual([5, 5, 6, 7])
    // The second from the top: the last of the graduated openings under the set rail.
    const second = sectionAt(faceFrameOf(m0), 0, 2).id
    const m = edit(m0, setOpeningSize(m0, c.ffId, second, 5.5, shop, c.ids))
    expect(fromTop(m, c.ffId)).toEqual([3.5, 5.5, 6.5, 7.5])
    expect(faceFrameOf(m).root.split!.dividers).toEqual(faceFrameOf(m0).root.split!.dividers)
  })

  it('a middle opening too big for the row is refused, each spacing, and nothing changes', () => {
    const spacings: (Spacing | null)[] = [null, { kind: 'graduated', step: 1, from: 'max' }, { kind: 'openings', sizes: [5, 6], from: 'max' }]
    for (const spacing of spacings) {
      const c = twoRails(spacing)
      const ops = setOpeningSize(c.m, c.ffId, middle(c.m), 20, shop, c.ids)
      const v = validateOps(ops, c.m)
      expect(v.ok, JSON.stringify(spacing)).toBe(false)
      expect(v.errors.join(' ')).toMatch(/room|spaced/)
    }
  })
})

describe("the case's choices see the parts its interior holds", () => {
  // W3030 with a fixed shelf, a partition above it, and two adjustable shelves right of the
  // partition: everything the case's top meets.
  function fitted(): Cabinet & { right: string } {
    const w = cabinet(W3030, 'w3030')
    const root = caseOf(w.m).root.id
    const m0 = edit(w.m, splitSection(w.m, w.caseId, root, 'rails', 1, shop, w.ids))
    const upper = sectionAt(caseOf(m0), 1).id
    const m1 = edit(m0, splitSection(m0, w.caseId, upper, 'mullions', 1, shop, w.ids))
    const right = sectionAt(caseOf(m1), 1, 1).id
    const m = edit(m1, setShelves(m1, w.caseId, right, 2, shop, w.ids))
    return { ...w, m, right }
  }

  it('the parts as made', () => {
    const { m } = fitted()
    expectBox(part(m, 'Partition'), [14.625, 15.375], [15.5, 29.5], [0.25, 11.25])
    const shelves = named(m, 'Adjustable shelf').map((b) => worldAABB(b))
    expect(shelves.map((b) => [b.min[0], b.max[0], b.min[1]]).sort((p, q) => p[2] - q[2])).toEqual([
      [15.4375, 28.9375, 19.75],
      [15.4375, 28.9375, 24.5],
    ])
    expect(ruleErrors(m)).toEqual([])
  })

  it('stretchers instead of a solid top: the partition, its dado and the openings follow', () => {
    const { m, ids, caseId, right } = fitted()
    const ops = setCaseTop(m, caseId, 'stretchers', shop, ids)
    expect(validateOps(ops, m)).toMatchObject({ errors: [], rule_errors: [] })
    const open = roundTrip(m, ops)
    const front = part(open, 'Front stretcher').id
    const partition = part(open, 'Partition')
    expect(anchoredTo(partition, 'y')).toEqual([part(open, 'Shelf').id, front])
    expect(joints(open, front, partition.id)).toMatchObject([{ type: 'housing', a: front }])
    const opening = open.openings.find((o) => o.id === sectionAt(caseOf(open), 1, 1).fill!.opening)
    expect(opening?.kind === 'rect' && opening.hi[1].of).toBe(front)
    // The shelves stay where they were: the stretcher's underside is where the top's was.
    expect(sectionAt(caseOf(open), 1, 1)).toMatchObject({ id: right, fill: { kind: 'shelves' } })
    expect(named(open, 'Adjustable shelf').map((b) => worldAABB(b).min[1]).sort((p, q) => p - q)).toEqual([19.75, 24.5])
    expect(ruleErrors(open)).toEqual([])
  })

  it('a screwed case: the fixed shelf and the partition are screwed, between their neighbours', () => {
    const { m, ids, caseId } = fitted()
    const ops = setCaseJoint(m, caseId, 'screws', ids)
    expect(validateOps(ops, m)).toMatchObject({ errors: [], rule_errors: [] })
    const screwed = roundTrip(m, ops)
    const shelf = part(screwed, 'Shelf')
    const partition = part(screwed, 'Partition')
    for (const [a, b] of [
      ['Left side', shelf],
      ['Right side', shelf],
      ['Shelf', partition],
      ['Top', partition],
    ] as const) {
      expect(joints(screwed, part(screwed, a).id, b.id)).toMatchObject([{ type: 'butt', params: { fastener: 'screw' } }])
    }
    expect(cut(shelf)).toEqual(['Shelf', 28, 11, 0.75])
    expect(cut(partition)).toEqual(['Partition', 13.5, 11, 0.75])
    expect(screwed.joints.filter((j) => j.type === 'housing')).toEqual([])
    expect(ruleErrors(screwed)).toEqual([])
  })
})

describe('each edit is one undo step', () => {
  it('roundTrip for each', () => {
    const c = cabinet(B18, 'b18')
    const root = faceFrameOf(c.m).root.id
    const w = cabinet(W3030, 'w3030')
    const caseRoot = caseOf(w.m).root.id
    const m1 = drawerOverDoor(c)
    const upper = sectionAt(faceFrameOf(m1), 1).id
    const m2 = edit(m1, splitSection(m1, c.ffId, upper, 'mullions', 1, shop, c.ids))
    const r2 = edit(c.m, splitSection(c.m, c.ffId, root, 'rails', 2, shop, c.ids))
    const s1 = edit(w.m, splitSection(w.m, w.caseId, caseRoot, 'rails', 2, shop, w.ids))
    const edits: [Model, Op[]][] = [
      [c.m, splitSection(c.m, c.ffId, root, 'mullions', 3, shop, c.ids)],
      [r2, setSplitCount(r2, c.ffId, root, 3, shop, c.ids)],
      [r2, setSplitCount(r2, c.ffId, root, 1, shop, c.ids)],
      [m1, removeSplit(m1, c.ffId, root, shop, c.ids)],
      [m2, sameInSiblings(m2, c.ffId, upper, shop, c.ids)],
      [m2, setSplitCount(m2, c.ffId, upper, 3, shop, c.ids)],
      [m2, setDividerPosition(m2, c.ffId, faceFrameOf(m2).root.split!.dividers[0], 18, shop, c.ids)],
      [m2, setOpeningSize(m2, c.ffId, sectionAt(faceFrameOf(m2), 0).id, 20, shop, c.ids)],
      [s1, setSplitCount(s1, w.caseId, caseRoot, 1, shop, w.ids)],
      [s1, setShelves(s1, w.caseId, sectionAt(caseOf(s1), 2).id, 1, shop, w.ids)],
      [s1, setOpeningSize(s1, w.caseId, sectionAt(caseOf(s1), 2).id, 10, shop, w.ids)],
      [w.m, setShelves(w.m, w.caseId, caseRoot, 4, shop, w.ids)],
    ]
    for (const [m, ops] of edits) {
      const after = edit(m, ops)
      expect(ruleErrors(after)).toEqual([])
    }
  })
})
