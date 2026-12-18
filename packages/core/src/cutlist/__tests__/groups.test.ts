import { describe, it, expect } from 'vitest'
import {
  HardwareTypeSchema,
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  blockById,
  buildStarterPieces,
  builtInSources,
  evaluateRules,
  frameBlock,
  generateCutlist,
  isFaceFrame,
  makeCabinetOps,
  makeFrameDoorOps,
  seqIds,
  setDrawerSlide,
  setOpeningFill,
  setShelves,
  setSplitSpacing,
  splitSection,
  woodenRunners,
} from '../../index.js'
import type {
  CabinetSpec,
  CutlistOpts,
  CutlistResult,
  CutlistRow,
  FrameBlock,
  IdMaker,
  Model,
  Op,
} from '../../index.js'
import { shakerSpec } from '../../rules/starters/shakerCabinetDoor.js'
import { blockBoards } from '../../rules/blocks/tree.js'
import { OPTS as DOOR_OPTS, build, change, storedByBuild1 } from '../../rules/blocks/__tests__/helpers.js'

// The cut list grouped by block (build 2a, Task 13; cabinets design §7.3; plan D4). Every size is the
// plan's table: the 18″ base cabinet (B18) with a drawer over a door, the 30″ wall cabinet (W3030)
// with a pair and two adjustable shelves, the 36″ base cabinet (B36) with two drawers over a pair.
//
// The plan names B18's drawer "Drawer, top"; the engine says where a section is in a split of two as
// "lower" and "upper" (tree.ts placeWord), so B18's groups read "Door, lower" and "Drawer, upper".

const shop = SHOP_DEFAULTS
const sources = builtInSources(shop)

const OPTS: CutlistOpts = {
  ...DOOR_OPTS,
  species: {
    ...DOOR_OPTS.species,
    spc_bb_ply_34: { kind: 'sheet', cost_bf: 70, common_name: 'Baltic birch 3/4' },
    spc_ply_14: { kind: 'sheet', cost_bf: 30, common_name: 'Plywood 1/4' },
    spc_hard_maple: { kind: 'solid', cost_bf: 7, common_name: 'Hard Maple' },
  },
}

const B18: CabinetSpec = { name: 'Case', size: [18, 34.5, 24], wood: 'spc_black_cherry', top: 'stretchers', base: true, nailer: true }
const B36: CabinetSpec = { ...B18, size: [36, 34.5, 24] }
const W3030: CabinetSpec = { name: 'Case', size: [30, 30, 12], wood: 'spc_black_cherry', top: 'solid', base: false, nailer: true }

const faceFrameOf = (m: Model): FrameBlock => {
  const b = (m.blocks ?? []).find((x): x is FrameBlock => x.type === 'frame' && isFaceFrame(x))
  if (!b) throw new Error('no face frame block')
  return b
}
const caseIdOf = (m: Model): string => {
  const b = (m.blocks ?? []).find((x) => x.type === 'case')
  if (!b) throw new Error('no case block')
  return b.id
}

type Cabinet = { m: Model; ids: IdMaker; ffId: string }
function cabinet(spec: CabinetSpec, tag: string): Cabinet {
  const ids = seqIds(tag)
  const m = build(makeCabinetOps(spec, shop, ids))
  return { m, ids, ffId: faceFrameOf(m).id }
}
const fill = (c: Cabinet, m: Model, section: string, kind: 'door' | 'pair' | 'drawer' | 'fixed'): Model =>
  change(m, setOpeningFill(m, c.ffId, section, { kind }, sources, shop, c.ids))

// B18's face frame split into a drawer opening (upper, 15 × 5) over a door opening (lower, 15 × 21).
function b18Split(): Cabinet & { lower: string; upper: string } {
  const c = cabinet(B18, 'b18')
  const root = faceFrameOf(c.m).root.id
  const split = change(c.m, splitSection(c.m, c.ffId, root, 'rails', 1, shop, c.ids))
  const m = change(split, setSplitSpacing(split, c.ffId, root, { kind: 'openings', sizes: [5], from: 'max' }))
  const [lower, upper] = faceFrameOf(m).root.split!.sections.map((s) => s.id)
  return { ...c, m, lower, upper }
}
// B18 with the built-in door in its lower opening and a drawer in its upper one.
function b18() {
  const c = b18Split()
  return { ...c, m: fill(c, fill(c, c.m, c.lower, 'door'), c.upper, 'drawer') }
}
// B36: two drawers side by side over a pair.
function b36() {
  const c = cabinet(B36, 'b36')
  const root = faceFrameOf(c.m).root.id
  const split = change(c.m, splitSection(c.m, c.ffId, root, 'rails', 1, shop, c.ids))
  const spaced = change(split, setSplitSpacing(split, c.ffId, root, { kind: 'openings', sizes: [5], from: 'max' }))
  const [lower, upper] = faceFrameOf(spaced).root.split!.sections.map((s) => s.id)
  const sided = change(spaced, splitSection(spaced, c.ffId, upper, 'mullions', 1, shop, c.ids))
  const [left, right] = faceFrameOf(sided).root.split!.sections[1].split!.sections.map((s) => s.id)
  const m = fill(c, fill(c, fill(c, sided, left, 'drawer'), right, 'drawer'), lower, 'pair')
  return { ...c, m, lower, left, right }
}
// W3030: a pair in its one opening, and two adjustable shelves.
function w3030() {
  const c = cabinet(W3030, 'w3030')
  const paired = fill(c, c.m, faceFrameOf(c.m).root.id, 'pair')
  const caseId = caseIdOf(paired)
  const root = (blockById(paired, caseId) as unknown as { root: { id: string } }).root.id
  return { ...c, m: change(paired, setShelves(paired, caseId, root, 2, shop, c.ids)) }
}

const cutOf = (m: Model): CutlistResult => generateCutlist(evaluateRules(m).model, OPTS)
const r4 = (n: number): number => Math.round(n * 10000) / 10000
// A row as [qty, length, width, thickness, species], to compare against the plan's table.
const cuts = (rows: CutlistRow[]) =>
  rows.map((r) => [r.qty, r4(r.finished.l), r4(r.finished.w), r4(r.finished.t), r.species]).sort((p, q) => JSON.stringify(p).localeCompare(JSON.stringify(q)))
const sorted = (rows: [number, number, number, number, string][]) => [...rows].sort((p, q) => JSON.stringify(p).localeCompare(JSON.stringify(q)))
const group = (cut: CutlistResult, name: string) => {
  const g = cut.groups.find((x) => x.name === name)
  if (!g) throw new Error(`no group "${name}" among ${cut.groups.map((x) => x.name).join(', ')}`)
  return g
}
// Rows to compare between two doors, whatever boards they are made of.
const bare = (rows: CutlistRow[]) => rows.map(({ boardIds: _ids, ...row }) => row)
// The Shaker cabinet door made fresh on its own at w × h × 3/4.
const shaker = (w: number, h: number): Model => build(makeFrameDoorOps(shakerSpec('Shaker cabinet door', [w, h, 0.75]), shop, seqIds('alone')))

const PLY = 'spc_bb_ply_34'
const CHERRY = 'spc_black_cherry'
const MAPLE = 'spc_hard_maple'
// The starter doors: the cabinets of the Cases shelf have their own cut lists, below.
const starterDoors = () => buildStarterPieces().filter((p) => p.shelf === 'doors')

describe('the cut list of a door is as it was', () => {
  it('rows, materials, totals and warnings of every starter door are unchanged', () => {
    for (const { name, doc } of starterDoors()) {
      const { rows, materials, totalCost, warnings } = generateCutlist(evaluateRules(doc).model, DOOR_OPTS)
      expect({ rows, materials, totalCost, warnings }, name).toMatchSnapshot(name)
    }
  })

  it('a door on its own is one group with today\'s rows', () => {
    const shakerDoc = buildStarterPieces().find((s) => s.key === 'shaker')!.doc
    const cut = generateCutlist(evaluateRules(shakerDoc).model, DOOR_OPTS)
    const id = frameBlock(shakerDoc)!.id
    expect(cut.groups).toEqual([
      { key: id, name: 'Shaker cabinet door', count: 1, blocks: [id], rows: cut.rows, notes: [] },
    ])
    expect(cut.hardware).toEqual([])
    expect(cut.hardwareCost).toBe(0)
    // Every starter door: its groups hold the rows the cut list has, the door in one group, its glass in another.
    for (const { name, doc } of starterDoors()) {
      const r = generateCutlist(evaluateRules(doc).model, DOOR_OPTS)
      const glass = r.rows.filter((x) => x.kind === 'glass')
      expect(r.groups.map((g) => g.name), name).toEqual(glass.length > 0 ? [name, 'Glass'] : [name])
      expect(r.groups.flatMap((g) => g.rows).length, name).toBe(r.rows.length)
      expect(cuts(r.groups.flatMap((g) => g.rows)), name).toEqual(cuts(r.rows))
    }
  })

  it('a stored build 1 door gives the same group as the parsed one', () => {
    for (const { name, doc } of starterDoors()) {
      const raw = storedByBuild1(doc)
      const parsed = generateCutlist(evaluateRules(doc).model, DOOR_OPTS)
      // As the screen reads it: unparsed, with none of the fields build 2a added.
      expect(generateCutlist(raw, DOOR_OPTS), name).toEqual(generateCutlist(doc, DOOR_OPTS))
      expect(generateCutlist(evaluateRules(raw).model, DOOR_OPTS), name).toEqual(parsed)
      expect(parsed.groups.length, name).toBeGreaterThan(0)
    }
  })
})

describe('a cabinet by block', () => {
  it("B18's groups", () => {
    const { m, ffId } = b18()
    const cut = cutOf(m)
    expect(cut.groups.map((g) => g.name)).toEqual(['Case', 'Base', 'Face frame', 'Door, lower', 'Drawer, upper'])
    expect(cut.groups.map((g) => g.count)).toEqual([1, 1, 1, 1, 1])
    expect(new Set(cut.groups.map((g) => g.key)).size).toBe(5)

    const [caseG, baseG, ffG, doorG, drawerG] = cut.groups
    const caseId = caseIdOf(m)
    expect(caseG.blocks).toEqual([caseId])
    expect(baseG.blocks).toEqual([caseId])
    expect(ffG.blocks).toEqual([ffId])

    // The case: sides, bottom, back, front and back stretchers, nailer.
    expect(cuts(caseG.rows)).toEqual(
      sorted([
        [2, 30.5, 23.25, 0.75, PLY],
        [1, 16.5, 23, 0.75, PLY],
        [1, 30.5, 16.75, 0.25, 'spc_ply_14'],
        [2, 16.5, 3.5, 0.75, PLY],
        [1, 16, 3.5, 0.75, PLY],
      ]),
    )
    // The base: its front and back, and its two end rails.
    expect(cuts(baseG.rows)).toEqual(
      sorted([
        [2, 17.5, 4, 0.75, PLY],
        [2, 19.5, 4, 0.75, PLY],
      ]),
    )
    // The face frame: two stiles, and three rails (top, middle, bottom).
    expect(cuts(ffG.rows)).toEqual(
      sorted([
        [2, 30.5, 1.5, 0.75, CHERRY],
        [3, 15, 1.5, 0.75, CHERRY],
      ]),
    )

    // The door, as a fresh Shaker door that size; the drawer: its front, its box, its two slide spacers.
    const door = (blockById(m, doorG.blocks[0]) as { id: string }).id
    expect(doorG.blocks).toEqual([door])
    expect(bare(doorG.rows)).toEqual(bare(generateCutlist(shaker(16, 22), OPTS).rows))
    expect(drawerG.blocks).toHaveLength(2)
    expect(cuts(drawerG.rows)).toEqual(
      sorted([
        [2, 16, 3, 0.75, CHERRY], // the 16 × 6 front, glued from two strips as a 6″ panel is
        [1, 14, 4, 0.5, MAPLE],
        [2, 21.875, 4, 0.5, MAPLE],
        [1, 13.5, 3.25, 0.5, MAPLE],
        [1, 21.25, 13.5, 0.25, 'spc_ply_14'],
        [2, 21.25, 2, 0.5, CHERRY],
      ]),
    )

    // Every board is in exactly one group: the groups hold what the cut list does.
    expect(cut.groups.reduce((n, g) => n + g.count * g.rows.reduce((s, r) => s + r.qty, 0), 0)).toBe(cut.rows.reduce((s, r) => s + r.qty, 0))
  })

  it("W3030's pair is one group, Door ×2", () => {
    const { m } = w3030()
    const cut = cutOf(m)
    expect(cut.groups.map((g) => g.name)).toEqual(['Case', 'Face frame', 'Door'])
    const doors = group(cut, 'Door')
    expect(doors.count).toBe(2)
    expect(doors.blocks).toHaveLength(2)
    // Each 13 15/16 × 28, as a fresh Shaker door that size; the rows are one door's.
    expect(bare(doors.rows)).toEqual(bare(generateCutlist(shaker(13.9375, 28), OPTS).rows))
    // One door's hinges: two cups.
    expect(doors.notes).toEqual(['Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2'])
    // Two adjustable shelves in the case's group: 27 7/8 × 10 × 3/4.
    expect(cuts(group(cut, 'Case').rows)).toContainEqual([2, 27.875, 10, 0.75, PLY])
    expect(cut.groups.reduce((n, g) => n + g.count * g.rows.reduce((s, r) => s + r.qty, 0), 0)).toBe(cut.rows.reduce((s, r) => s + r.qty, 0))
  })

  it("B36's two drawers are Drawer ×2", () => {
    const { m } = b36()
    const cut = cutOf(m)
    expect(cut.groups.map((g) => g.name)).toEqual(['Case', 'Base', 'Face frame', 'Door', 'Drawer'])
    expect(cut.groups.map((g) => g.count)).toEqual([1, 1, 1, 2, 2])
    const drawer = group(cut, 'Drawer')
    expect(drawer.blocks).toHaveLength(4) // each drawer's front and box
    // One drawer: a 16 3/4 × 6 front (two strips of 3) over the 15 3/4″ opening, its box 14 3/4 wide.
    expect(cuts(drawer.rows)).toContainEqual([2, 16.75, 3, 0.75, CHERRY])
    expect(cuts(drawer.rows)).toContainEqual([1, 14.75, 4, 0.5, MAPLE])
    // Both drawers' slides screw to one support behind the mullion, in the case's group: 22 1/4 × 3 × 1 1/2,
    // as it starts at the nailer's front face.
    expect(cuts(group(cut, 'Case').rows)).toContainEqual([1, 22.25, 3, 1.5, CHERRY])
    // Doors 16 15/16 × 22.
    expect(bare(group(cut, 'Door').rows)).toEqual(bare(generateCutlist(shaker(16.9375, 22), OPTS).rows))
    expect(cut.groups.reduce((n, g) => n + g.count * g.rows.reduce((s, r) => s + r.qty, 0), 0)).toBe(cut.rows.reduce((s, r) => s + r.qty, 0))
  })

  it("a merged group's rows hold the boards of every block in it, the first block's first", () => {
    // W3030's pair, B36's pair and B36's two drawers: a row is one block's size and count, and holds
    // that row's boards from each block alike (matched as the engine compared them), so a part of
    // any of them finds its row.
    for (const { m: stored } of [w3030(), b36()]) {
      const m = evaluateRules(stored).model
      const cut = generateCutlist(m, OPTS)
      const merged = cut.groups.filter((g) => g.count > 1)
      expect(merged.length).toBeGreaterThan(0)
      const byId = new Map(m.boards.map((b) => [b.id, b]))
      for (const g of merged) {
        // Each unit's boards: its blocks' own, and a copy a rule made of one of them.
        const per = g.blocks.length / g.count
        const named = Array.from({ length: g.count }, (_, k) =>
          new Set(g.blocks.slice(k * per, (k + 1) * per).flatMap((id) => blockBoards(blockById(m, id)!))),
        )
        const unitOf = (id: string): number => {
          for (let at = byId.get(id); at; at = at.generated ? byId.get(at.generated.from) : undefined) {
            const k = named.findIndex((s) => s.has(at!.id))
            if (k >= 0) return k
          }
          return -1
        }
        for (const row of g.rows) {
          // row by row: as many of the row's boards from each block, the first block's first
          const n = row.boardIds.length / g.count
          expect(n, `${g.name}: ${row.boardIds.join(', ')}`).toBeGreaterThan(0)
          expect(Number.isInteger(n)).toBe(true)
          expect(row.boardIds.map(unitOf)).toEqual(Array.from({ length: row.boardIds.length }, (_, j) => Math.floor(j / n)))
        }
        // Every wood board of every block in the group is in one of its rows, once.
        const all = g.rows.flatMap((r) => r.boardIds)
        expect(new Set(all).size).toBe(all.length)
        expect(new Set(all)).toEqual(new Set(m.boards.filter((b) => b.kind !== 'glass' && unitOf(b.id) >= 0).map((b) => b.id)))
      }
    }
  })

  it('blocks that differ are groups of their own', () => {
    // A middle rail in the right door only: not the left door's rows, so two groups, each told by where it is.
    const { m, ids, ffId } = w3030()
    const fill = (blockById(m, ffId) as FrameBlock).root.fill
    if (fill?.kind !== 'pair') throw new Error('not a pair')
    const right = blockById(m, fill.blocks[1]) as FrameBlock
    const railed = change(m, splitSection(m, right.id, right.root.id, 'rails', 1, shop, ids))
    const cut = cutOf(railed)
    expect(cut.groups.map((g) => g.name)).toEqual(['Case', 'Face frame', 'Left door', 'Right door'])
    expect(cut.groups.map((g) => g.count)).toEqual([1, 1, 1, 1])
    expect(cut.groups[2].blocks).toEqual([fill.blocks[0]])
    expect(cut.groups[3].blocks).toEqual([fill.blocks[1]])
    // The left door is still the Shaker door; the right has the middle rail and its second panel.
    expect(bare(cut.groups[2].rows)).toEqual(bare(generateCutlist(shaker(13.9375, 28), OPTS).rows))
    expect(bare(cut.groups[3].rows)).not.toEqual(bare(cut.groups[2].rows))
    expect(cut.groups.reduce((n, g) => n + g.count * g.rows.reduce((sum, r) => sum + r.qty, 0), 0)).toBe(cut.rows.reduce((sum, r) => sum + r.qty, 0))
  })

  it('boards in no block are Other parts; glass is its own group', () => {
    const { m } = b18()
    const free = change(m, [
      {
        op: 'add_board',
        board: {
          id: 'brd_free',
          name: 'Spice rack',
          kind: 'board',
          species: CHERRY,
          dims: { l: 10, w: 3, t: 0.5 },
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
    ])
    const cut = cutOf(free)
    expect(cut.groups.map((g) => g.name)).toEqual(['Case', 'Base', 'Face frame', 'Door, lower', 'Drawer, upper', 'Other parts'])
    const other = group(cut, 'Other parts')
    expect(other).toMatchObject({ count: 1, blocks: [] })
    expect(cuts(other.rows)).toEqual([[1, 10, 3, 0.5, CHERRY]])

    const glassDoor = buildStarterPieces().find((s) => s.key === 'glass_over_panel')!.doc
    const glassCut = generateCutlist(evaluateRules(glassDoor).model, DOOR_OPTS)
    const panes = glassCut.rows.filter((r) => r.kind === 'glass')
    expect(panes.length).toBeGreaterThan(0)
    expect(glassCut.groups.map((g) => g.name)).toEqual(['Glass over panel', 'Glass'])
    expect(glassCut.groups[1]).toMatchObject({ key: 'glass', count: 1, blocks: [], rows: panes })
    expect(glassCut.groups[0].rows.some((r) => r.kind === 'glass')).toBe(false)
  })
})

describe('hardware', () => {
  it('hardware is counted and costed', () => {
    const { m } = b18()
    const cut = cutOf(m)
    expect(cut.hardware).toEqual([
      {
        key: 'hinge_ff_half',
        name: 'Concealed hinge, face frame, 1/2″ overlay',
        what: 'hinge',
        count: 2,
        unitCost: 6,
        cost: 12,
        supplier: null,
        notes: ['Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2'],
      },
      {
        key: 'slide_side_full',
        name: 'Side-mount slide, full extension',
        what: 'slide',
        count: 1,
        unitCost: 18,
        cost: 18,
        supplier: null,
        notes: ["Slide screws: 5/32″ hole, 1/2″ deep (per the maker's sheet)"],
      },
    ])
    expect(cut.hardwareCost).toBe(30)
    // Hardware is its own total: the materials' cost is wood and sheet only.
    expect(cut.totalCost).toBe(cut.materials.reduce((s, x) => s + x.cost, 0))
  })

  it('a drawer on wooden runners has no slide to buy: its runners are boards in the drawer\'s group', () => {
    const { m, ids, ffId, upper } = b18()
    const before = cutOf(m)
    const runnered = change(m, setDrawerSlide(m, ffId, upper, woodenRunners(shop), shop, ids))
    const cut = cutOf(runnered)
    expect(before.hardware.map((h) => h.what)).toEqual(['hinge', 'slide'])
    expect(cut.hardware.map((h) => [h.what, h.count, h.cost])).toEqual([['hinge', 2, 12]])
    expect(cut.hardwareCost).toBe(12)
    // Two runners, 3/4″ square, in the cabinet's wood: boards in the drawer's group, as the box's own.
    expect(cuts(group(cut, 'Drawer, upper').rows)).toContainEqual([2, expect.any(Number), 0.75, 0.75, CHERRY])
    expect(cut.groups.reduce((n, g) => n + g.count * g.rows.reduce((s, r) => s + r.qty, 0), 0)).toBe(cut.rows.reduce((s, r) => s + r.qty, 0))
  })

  it('a cost nobody gave is null and counts nothing', () => {
    const { m, ids } = b18()
    const knob = STARTER_HARDWARE.find((h) => h.key === 'knob')!
    const doorFront = doorStile(m)
    const knobAt = (id: string, dist: number): Op => ({
      op: 'add_hardware',
      placement: { id, type: HardwareTypeSchema.parse(knob), on: doorFront, face: 'front', u: { from: 'min', dist }, v: { from: 'min', dist: 3 }, placed_by: null },
    })
    const knobbed = change(m, [knobAt(ids('hwp_'), 4), knobAt(ids('hwp_'), 9)])
    const cut = cutOf(knobbed)
    expect(cut.hardware.map((h) => [h.key, h.count, h.unitCost, h.cost])).toEqual([
      ['hinge_ff_half', 2, 6, 12],
      ['knob', 2, null, null],
      ['slide_side_full', 1, 18, 18],
    ])
    expect(cut.hardware[1]).toMatchObject({ what: 'knob', supplier: null, notes: [] })
    expect(cut.hardwareCost).toBe(30)
  })

  it('the same entry at two costs is two rows, each with a key of its own', () => {
    const { m, ids } = b18()
    const knob = STARTER_HARDWARE.find((h) => h.key === 'knob')!
    const doorFront = doorStile(m)
    const knobAt = (cost: number, dist: number): Op => ({
      op: 'add_hardware',
      placement: {
        id: ids('hwp_'),
        type: HardwareTypeSchema.parse({ ...knob, unit_cost: cost }),
        on: doorFront,
        face: 'front',
        u: { from: 'min', dist },
        v: { from: 'min', dist: 3 },
        placed_by: null,
      },
    })
    const cut = cutOf(change(m, [knobAt(2, 4), knobAt(3, 9), knobAt(3, 11)]))
    const knobs = cut.hardware.filter((h) => h.what === 'knob')
    expect(knobs.map((h) => [h.count, h.unitCost, h.cost])).toEqual([
      [1, 2, 2],
      [2, 3, 6],
    ])
    expect(new Set(cut.hardware.map((h) => h.key)).size).toBe(cut.hardware.length)
    expect(cut.hardwareCost).toBe(38)
  })

  it('a pair\'s four hinges are one row; a stored build 1 hinge has a row too', () => {
    const { m } = w3030()
    const cut = cutOf(m)
    expect(cut.hardware.map((h) => [h.key, h.count, h.cost])).toEqual([['hinge_ff_half', 4, 24]])
    expect(cut.hardwareCost).toBe(24)
    expect(cut.hardware[0].notes).toEqual(['Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×4'])

    // A door as build 1 stored it: a butt hinge with no what, key, holes or cost.
    const shakerDoc = buildStarterPieces().find((s) => s.key === 'shaker')!.doc
    const door = frameBlock(shakerDoc)!
    const hinge = {
      op: 'add_hardware',
      placement: {
        id: 'hwp_h1',
        type: HardwareTypeSchema.parse({ name: 'Butt hinge, 3″', kind: 'butt_hinge', size: [3, 1, 0.125], unit_cost: null, supplier: null }),
        on: door.parts.stile_l,
        face: 'front',
        u: { from: 'min', dist: 1 },
        v: { from: 'min', dist: 7 },
        placed_by: null,
      },
    } as unknown as Op
    const hinged = change(shakerDoc, [hinge])
    const raw = storedByBuild1(hinged)
    const parsedCut = generateCutlist(evaluateRules(hinged).model, DOOR_OPTS)
    expect(generateCutlist(raw, DOOR_OPTS)).toEqual(parsedCut)
    expect(parsedCut.hardware).toEqual([
      { key: 'butt_hinge~Butt hinge, 3″', name: 'Butt hinge, 3″', what: 'hinge', count: 1, unitCost: null, cost: null, supplier: null, notes: [] },
    ])
    expect(parsedCut.hardwareCost).toBe(0)
  })
})

// A stile of the cabinet's door: a part hardware can go on.
function doorStile(m: Model): string {
  const door = (m.blocks ?? []).find((b): b is FrameBlock => b.type === 'frame' && !isFaceFrame(b))
  if (!door) throw new Error('no door')
  return door.parts.stile_l
}

describe('boards a rule copied', () => {
  it('a copy is counted where the board it was made from is', () => {
    const { m } = b18()
    const evaluated = evaluateRules(m).model
    const side = evaluated.boards.find((b) => b.name === 'Left side')!
    const copy = { ...side, id: 'brd_side_copy', generated: { from: side.id, index: 0 } }
    const cut = generateCutlist({ ...evaluated, boards: [...evaluated.boards, copy] }, OPTS)
    expect(cut.groups.map((g) => g.name)).toEqual(['Case', 'Base', 'Face frame', 'Door, lower', 'Drawer, upper'])
    // Three sides, in the case's group (the copy has no joints, so its row is its own).
    const sides = group(cut, 'Case').rows.filter((r) => r.finished.l === 30.5 && r.finished.w === 23.25)
    expect(sides.reduce((n, r) => n + r.qty, 0)).toBe(3)
    expect(cut.groups.some((g) => g.name === 'Other parts')).toBe(false)
  })
})

describe('the notes', () => {
  it('the notes', () => {
    // B18: its inset back is nailed on; its face frame is fixed to the case; the door's hinges bore cups.
    const { m, ffId, upper } = b18()
    const cut = cutOf(m)
    expect(group(cut, 'Case').notes).toEqual(['Back: nail it to the bottom, the stretchers and the nailer.'])
    expect(group(cut, 'Base').notes).toEqual([])
    expect(group(cut, 'Face frame').notes).toEqual(['Fix to the case with glue and pocket screws from inside the case.'])
    expect(group(cut, 'Door, lower').notes).toEqual(['Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2'])
    expect(group(cut, 'Drawer, upper').notes).toEqual([])

    // A fixed front is held by clips, with no box behind it.
    const fixed = fill({ m, ids: seqIds('fx'), ffId }, m, upper, 'fixed')
    expect(group(cutOf(fixed), 'Fixed front, upper').notes).toEqual(['Held by clips: no box behind it.'])

    // W3030: the shelf-pin holes for its two shelves; a solid top, so the back is nailed to it.
    const w = w3030().m
    expect(group(cutOf(w), 'Case').notes).toEqual([
      'Shelf-pin holes: 1/4″, two rows on each side, 1 1/2″ from the front and the back, for 2 adjustable shelves.',
      'Back: nail it to the bottom, the top and the nailer.',
    ])

    // Notched sides: the toe-kick notch to cut, from the case's own base height and setback.
    const notchedShop = { ...shop, cases: { ...shop.cases, base: 'notched' as const } }
    const notched = build(makeCabinetOps(B18, notchedShop, seqIds('notch')))
    const notes = group(cutOf(notched), 'Case').notes
    expect(notes).toContain('Notched sides: cut a 4″ × 3″ toe-kick notch at the front of each side (not drawn).')
    // The case's own numbers: a taller base reads taller.
    const taller = change(notched, [{ op: 'set_number', name: 'base_h', block: caseIdOf(notched), value: 4.5 }])
    expect(group(cutOf(taller), 'Case').notes).toContain('Notched sides: cut a 4 1/2″ × 3″ toe-kick notch at the front of each side (not drawn).')
    expect(group(cutOf(taller), 'Base').rows.length).toBeGreaterThan(0)
  })

  it('one adjustable shelf, a case with no back to nail, and no nailer', () => {
    const w = cabinet({ ...W3030, nailer: false }, 'plain')
    const caseId = caseIdOf(w.m)
    const root = (blockById(w.m, caseId) as unknown as { root: { id: string } }).root.id
    const one = change(w.m, setShelves(w.m, caseId, root, 1, shop, w.ids))
    expect(group(cutOf(one), 'Case').notes).toEqual([
      'Shelf-pin holes: 1/4″, two rows on each side, 1 1/2″ from the front and the back, for 1 adjustable shelf.',
      'Back: nail it to the bottom and the top.',
    ])
  })
})
