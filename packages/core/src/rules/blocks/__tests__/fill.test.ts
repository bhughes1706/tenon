import { describe, it, expect } from 'vitest'
import {
  BoardSchema,
  SHOP_DEFAULTS,
  checkJointPrecondition,
  fmtFraction,
  frameBlock,
  generateCutlist,
  glassRabbetNote,
  glassRabbets,
  jointLayout,
  machiningNotes,
  makeFrameDoorOps,
  recomputeWarnings,
  removeSplit,
  seqIds,
  setDividerPosition,
  setSectionFill,
  shoulderNote,
  shoulderSpans,
  splitSection,
  validateOps,
  worldAABB,
} from '../../../index.js'
import type { AABB, Board, CutlistRow, FrameBlock, FrameDoorSpec, IdMaker, Joint, Model, Op, Opening, Section } from '../../../index.js'
import { evaluate, openingRabbets } from '../../../eval/index.js'
import { board as plainBoard, jointModel, meshVolume } from '../../../eval/__tests__/fixtures.js'
import { OPTS, build, change, roundTrip } from './helpers.js'

// Glass in a door section, held three ways (build 1, Task 9; door design §5.5): groove then rout,
// rabbet first with stepped (long-and-short) shoulders, or in the groove. One edit switches a
// section between panel and glass and between the ways, one batch and one undo step.

const shop = SHOP_DEFAULTS

// A cherry cabinet door with stub tenons, 15 × 36 × 3/4.
const CABINET: FrameDoorSpec = {
  name: 'Glass over panel',
  size: [15, 36, 0.75],
  species: 'spc_black_cherry',
  numbers: { stile_w: 2.25, top_rail_w: 2.25, bottom_rail_w: 2.75, panel_t: 0.25, groove_d: 0.375, groove_w: 0.25 },
  joint: 'stub',
}

// The cabinet door with one middle rail, centred 10″ from the bottom: the upper section's opening
// is 10 1/2 × 22 5/8 (x 2 1/4 to 12 3/4, y 11 1/8 to 33 3/4).
function cabinet(tag: string, spec: FrameDoorSpec = CABINET): { m: Model; ids: IdMaker; blk: string; rail: string; lower: string; upper: string } {
  const ids = seqIds(tag)
  let m = build(makeFrameDoorOps(spec, shop, ids))
  const blk = blockOf(m).id
  m = change(m, splitSection(m, blk, blockOf(m).root.id, 'rails', 1, shop, ids))
  const rail = blockOf(m).root.split!.dividers[0]
  m = change(m, setDividerPosition(m, blk, rail, 10, shop, ids))
  const [lower, upper] = blockOf(m).root.split!.sections.map((s) => s.id)
  return { m, ids, blk, rail, lower, upper }
}
const OPENING = { x: [2.25, 12.75], y: [11.125, 33.75] }

const ROUT = { kind: 'glass', held: 'rout_after' } as const
const FIRST = { kind: 'glass', held: 'rabbet_first' } as const
const GROOVE = { kind: 'glass', held: 'in_groove' } as const
const PANEL = { kind: 'panel' } as const

const blockOf = (m: Model): FrameBlock => {
  const b = frameBlock(m)
  if (!b) throw new Error('no frame block')
  return b
}
const sectionsIn = (s: Section): Section[] => [s, ...(s.split?.sections ?? []).flatMap(sectionsIn)]
const sectionOf = (m: Model, id: string): Section => {
  const s = sectionsIn(blockOf(m).root).find((x) => x.id === id)
  if (!s) throw new Error(`no section ${id}`)
  return s
}
const glassFill = (m: Model, id: string) => {
  const fill = sectionOf(m, id).fill
  if (fill?.kind !== 'glass') throw new Error(`section ${id} holds no glass`)
  return fill
}
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const opening = (m: Model, id: string): Opening => {
  const o = m.openings.find((x) => x.id === id)
  if (!o) throw new Error(`no opening ${id}`)
  return o
}
const number = (m: Model, name: string) => m.piece?.numbers.find((n) => n.name === name)
const numberNames = (m: Model): string[] => (m.piece?.numbers ?? []).map((n) => n.name)
const GLASS_NUMBERS = ['glass_t', 'glass_clear', 'glass_rabbet_w', 'glass_seat', 'stop_t']
const glassNumbers = (m: Model): string[] => numberNames(m).filter((n) => GLASS_NUMBERS.includes(n))
const mt = (j: Joint) => {
  if (j.type !== 'mortise_tenon') throw new Error(`${j.id} is a ${j.type}`)
  return j.params
}
// The joints whose tenons are on board `b` (it is their `b`).
const jointsOf = (m: Model, b: string): Joint[] => m.joints.filter((j) => j.b === b)
const box = (b: Board): AABB => worldAABB(b)
// The cut list as rows to compare between two doors: everything but the ids of the boards in each.
const rows = (m: Model) => generateCutlist(m, OPTS).rows.map(({ boardIds: _ids, ...row }) => row)
const rowsOf = (m: Model, ids: string[]): CutlistRow[] =>
  generateCutlist(m, OPTS).rows.filter((r) => r.boardIds.some((id) => ids.includes(id)))
const near = (a: AABB, min: number[], max: number[]) => {
  min.forEach((v, i) => expect(a.min[i]).toBeCloseTo(v, 9))
  max.forEach((v, i) => expect(a.max[i]).toBeCloseTo(v, 9))
}

// An edit, as the screen sends it: accepted with no refusal, written as validateOps hands it over
// (so undo inverts exactly what was sent), and undone exactly.
function edit(m: Model, ops: Op[]): Model {
  expect(ops.length).toBeGreaterThan(0)
  const v = validateOps(ops, m)
  expect(v.errors).toEqual([])
  expect(v.rule_errors).toEqual([])
  expect(v.ops).toEqual(ops)
  return roundTrip(m, ops)
}

const ROUT_NOTE = 'Rabbet 3/8 × 1/2 on the back, routed after glue-up inside the glass opening; square the corners by hand.'
const FIRST_NOTE = 'Rabbet 3/8 × 1/2 on the back before glue-up; long-and-short shoulders.'
const STOP_NOTE = 'Mitre the corners to fit.'
const SILICONE_NOTE = 'The groove is wider than the glass: bed it in glazing silicone.'

describe('setSectionFill: glass', () => {
  it('glass over panel, routed after', () => {
    const { m, ids, blk, rail, upper } = cabinet('r')
    const { parts } = blockOf(m)
    const g = edit(m, setSectionFill(m, blk, upper, ROUT, shop, ids))

    // The section keeps its id and holds glass and four stops.
    const fill = glassFill(g, upper)
    expect(fill.held).toBe('rout_after')
    expect(fill.stops).toHaveLength(4)
    const glass = board(g, fill.board)
    expect(glass).toMatchObject({ name: 'Glass', kind: 'glass', species: 'spc_black_cherry' })
    for (const id of fill.stops) expect(board(g, id)).toMatchObject({ name: 'Glass stop', kind: 'board', species: 'spc_black_cherry' })
    // The opening is the glass's, its rabbet routed after glue-up.
    expect(opening(g, fill.opening)).toMatchObject({
      name: 'Glass',
      rabbet: { way: 'after', depth: 'groove_d', width: 'glass_rabbet_w' },
    })

    // The pane reaches into the rabbet all round, 3/8 less 1/16 clearance: no movement allowance.
    const seat = 0.375 - 0.0625
    near(box(glass), [OPENING.x[0] - seat, OPENING.y[0] - seat, 0.375], [OPENING.x[1] + seat, OPENING.y[1] + seat, 0.5])
    // The stops fill the rabbet behind it: 3/8 wide, from the back face to the glass.
    for (const id of fill.stops) {
      const b = box(board(g, id))
      expect(b.min[2]).toBeCloseTo(0, 9)
      expect(b.max[2]).toBeCloseTo(0.375, 9)
    }

    // The cut list: one pane in the Glass group, the four stops, the rabbet on the four parts round it.
    const cut = generateCutlist(g, OPTS)
    const panes = cut.rows.filter((r) => r.kind === 'glass')
    expect(panes).toHaveLength(1)
    const size = { l: 22.625 + 2 * seat, w: 10.5 + 2 * seat, t: 0.125 }
    expect(panes[0]).toMatchObject({ qty: 1, finished: size, rough: size, thicknessLabel: '1/8 glass', speciesName: 'Glass', boardFeet: 0 })
    expect(panes[0].boardIds).toEqual([glass.id])
    const stops = rowsOf(g, fill.stops)
    expect(stops.reduce((n, r) => n + r.qty, 0)).toBe(4)
    expect(stops.map((r) => r.finished).sort((p, q) => p.l - q.l)).toEqual([
      { l: 10.5 + 2 * 0.375, w: 0.375, t: 0.375 }, // top and bottom, running into the rabbet each end
      { l: 22.625, w: 0.375, t: 0.375 }, // the sides, between them
    ])
    for (const r of stops) expect(r.notes).toContain(STOP_NOTE)
    const rabbeted = cut.rows.filter((r) => r.notes.includes(ROUT_NOTE)).flatMap((r) => r.boardIds)
    expect(rabbeted.sort()).toEqual([parts.stile_l, parts.stile_r, parts.rail_top, rail].sort())
    // Glass is bought, not wood: no board feet, no cost, no stray species.
    expect(cut.materials.map((x) => x.speciesName)).toEqual(['Black Cherry'])
    expect(cut.warnings).toEqual([])

    // The joints are as they were: routed after glue-up, nothing steps.
    for (const j of g.joints) {
      expect(mt(j).step).toBe(0)
      expect(j.links['params.step']).toBeUndefined()
    }

    // Its numbers, made for the first glass: the shop's thickness and clearance, and three that follow.
    expect(number(g, 'glass_t')).toMatchObject({ value: 0.125, rule: null, label: 'Glass thickness', block: blk, source: 'how_i_build' })
    expect(number(g, 'glass_clear')).toMatchObject({ value: 0.0625, rule: null, label: 'Glass clearance', block: blk, source: 'how_i_build' })
    expect(number(g, 'glass_rabbet_w')).toMatchObject({
      value: 0.5,
      rule: { expr: { op: 'add', a: { op: 'div', a: { size: 2 }, b: 2 }, b: { op: 'div', a: { n: 'groove_w' }, b: 2 } }, round: 'none' },
      label: 'Glass rabbet width',
      block: blk,
      source: 'block',
    })
    expect(number(g, 'glass_seat')).toMatchObject({
      value: seat,
      rule: { expr: { op: 'sub', a: { n: 'groove_d' }, b: { n: 'glass_clear' } }, round: 'none' },
      label: 'Glass seat',
      source: 'block',
    })
    expect(number(g, 'stop_t')).toMatchObject({
      value: 0.375,
      rule: { expr: { op: 'sub', a: { n: 'glass_rabbet_w' }, b: { n: 'glass_t' } }, round: 'none' },
      label: 'Glass stop thickness',
      source: 'block',
    })

    // Wider: the pane and its stops follow the opening.
    const wide = change(g, [{ op: 'set_piece_size', size: [18, 36, 0.75] }])
    expect(generateCutlist(wide, OPTS).rows.find((r) => r.kind === 'glass')!.finished.w).toBeCloseTo(13.5 + 2 * seat, 9)
  })

  it('rabbet first: stepped shoulders at the glass corners only', () => {
    const { m, ids, blk, rail, upper } = cabinet('f')
    const { parts } = blockOf(m)
    const g = edit(m, setSectionFill(m, blk, upper, FIRST, shop, ids))

    const fill = glassFill(g, upper)
    expect(fill.stops).toHaveLength(4)
    expect(opening(g, fill.opening)).toMatchObject({ rabbet: { way: 'first', depth: 'groove_d', width: 'glass_rabbet_w' } })
    // The top rail's and the middle rail's tenons step 3/8 on the back, following the groove depth;
    // the bottom rail's, away from the glass, don't.
    for (const id of [parts.rail_top, rail]) {
      expect(jointsOf(g, id)).toHaveLength(2)
      for (const j of jointsOf(g, id)) {
        expect(mt(j)).toMatchObject({ step: 0.375, step_face: 'back', stub: true })
        expect(j.links['params.step']).toBe('groove_d')
      }
    }
    for (const j of jointsOf(g, parts.rail_bottom)) {
      expect(mt(j).step).toBe(0)
      expect(j.links['params.step']).toBeUndefined()
    }

    const cut = generateCutlist(g, OPTS)
    const rabbeted = cut.rows.filter((r) => r.notes.includes(FIRST_NOTE)).flatMap((r) => r.boardIds)
    expect(rabbeted.sort()).toEqual([parts.stile_l, parts.stile_r, parts.rail_top, rail].sort())
    expect(cut.rows.some((r) => r.notes.includes(ROUT_NOTE))).toBe(false)
    expect(cut.rows.filter((r) => r.kind === 'glass')).toHaveLength(1)

    // A deeper groove deepens the rabbet and the steps with it.
    const deep = change(g, [{ op: 'set_number', name: 'groove_d', value: 0.5 }])
    for (const id of [parts.rail_top, rail]) for (const j of jointsOf(deep, id)) expect(mt(j).step).toBe(0.5)
  })

  it('in the groove: no stops, no rabbet', () => {
    const { m, ids, blk, upper } = cabinet('n')
    const g = edit(m, setSectionFill(m, blk, upper, GROOVE, shop, ids))

    const fill = glassFill(g, upper)
    expect(fill).toMatchObject({ held: 'in_groove', stops: [] })
    expect(opening(g, fill.opening)).toMatchObject({ name: 'Glass', rabbet: null })
    // In the groove with the same 5/16″ seat, centred in the door's thickness.
    const glass = board(g, fill.board)
    const seat = 0.3125
    near(box(glass), [OPENING.x[0] - seat, OPENING.y[0] - seat, 0.3125], [OPENING.x[1] + seat, OPENING.y[1] + seat, 0.4375])
    // Only the numbers it reads: no rabbet width or stop thickness.
    expect(glassNumbers(g).sort()).toEqual(['glass_clear', 'glass_seat', 'glass_t'])
    for (const j of g.joints) expect(mt(j).step).toBe(0)

    // The 1/4″ groove is wider than the 1/8″ glass by more than 1/16″: bed it in silicone.
    const pane = generateCutlist(g, OPTS).rows.filter((r) => r.kind === 'glass')
    expect(pane).toHaveLength(1)
    expect(pane[0].finished).toEqual({ l: 22.625 + 2 * seat, w: 10.5 + 2 * seat, t: 0.125 })
    expect(pane[0].notes).toEqual([SILICONE_NOTE])
    expect(generateCutlist(g, OPTS).rows.some((r) => r.notes.some((n) => n.startsWith('Rabbet')))).toBe(false)
    // 3/16″ glass fits the 1/4″ groove: no note.
    const thick = change(g, [{ op: 'set_number', name: 'glass_t', value: 0.1875 }])
    expect(generateCutlist(thick, OPTS).rows.find((r) => r.kind === 'glass')!.notes).toEqual([])
  })

  it('switching panel → glass → each way → panel round-trips exactly', () => {
    const { m, ids, blk, upper } = cabinet('s')
    let d = m
    for (const fill of [ROUT, FIRST, GROOVE, FIRST, ROUT, GROOVE, PANEL]) {
      d = edit(d, setSectionFill(d, blk, upper, fill, shop, ids))
      expect(sectionOf(d, upper).fill?.kind).toBe(fill.kind)
    }
    // Back to a panel: the cut list, the numbers and the joints the door had before the glass.
    expect(rows(d)).toEqual(rows(m))
    expect(d.piece!.numbers).toEqual(m.piece!.numbers)
    expect(d.joints).toEqual(m.joints)
    expect(d.boards.filter((b) => b.kind === 'glass')).toEqual([])
  })

  it('a fill it already has, or a section that is split, is no edit', () => {
    const { m, ids, blk, upper } = cabinet('x')
    expect(setSectionFill(m, blk, upper, PANEL, shop, ids)).toEqual([])
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    expect(setSectionFill(g, blk, upper, FIRST, shop, ids)).toEqual([])
    expect(setSectionFill(g, blk, blockOf(g).root.id, PANEL, shop, ids)).toEqual([])
    expect(setSectionFill(g, blk, 'sec_none', ROUT, shop, ids)).toEqual([])
    expect(setSectionFill(g, 'blk_none', upper, ROUT, shop, ids)).toEqual([])
  })

  it('writes the old fill out, the numbers it lacks, the opening, the glass and stops, the block, then what follows', () => {
    const { m, ids, blk, upper } = cabinet('o')
    const ops = setSectionFill(m, blk, upper, FIRST, shop, ids)
    expect(ops.map((o) => o.op)).toEqual([
      'remove_board', // the panel
      'remove_opening',
      ...Array(5).fill('set_number'), // glass_t, glass_clear, glass_rabbet_w, glass_seat, stop_t
      'add_opening',
      ...Array(5).fill('add_board'), // the glass and its four stops
      'set_block',
      'update_board', // the lower panel loses its section words
      ...Array(4).fill('set_links'), // the four corner joints step
    ])
  })
})

describe('glass numbers (R19)', () => {
  it('come with the first glass section and go with the last', () => {
    const { m, ids, blk, lower, upper } = cabinet('q')
    const a = edit(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    expect(glassNumbers(a)).toEqual(GLASS_NUMBERS)
    // A second glass section reuses them.
    const ops = setSectionFill(a, blk, lower, GROOVE, shop, ids)
    expect(ops.filter((o) => o.op === 'set_number' || o.op === 'remove_number')).toEqual([])
    const b = edit(a, ops)
    expect([board(b, glassFill(b, lower).board).name, board(b, glassFill(b, upper).board).name]).toEqual([
      'Glass, lower section',
      'Glass, upper section',
    ])
    // The rabbet ones go with the rabbeted glass; the rest stay for the glass in the groove.
    const c = edit(b, setSectionFill(b, blk, upper, PANEL, shop, ids))
    expect(glassNumbers(c)).toEqual(['glass_t', 'glass_clear', 'glass_seat'])
    // The last glass takes them all; the door's middle rail width stays (R17).
    const d = edit(c, setSectionFill(c, blk, lower, PANEL, shop, ids))
    expect(glassNumbers(d)).toEqual([])
    expect(numberNames(d)).toEqual(numberNames(m))
    expect(number(d, 'mid_rail_w')).toBeDefined()
  })

  it('a typed glass thickness stays while glass reads it', () => {
    const { m, ids, blk, lower, upper } = cabinet('t')
    let d = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    d = change(d, [{ op: 'set_number', name: 'glass_t', value: 0.1875 }])
    d = edit(d, setSectionFill(d, blk, lower, ROUT, shop, ids))
    d = edit(d, setSectionFill(d, blk, upper, FIRST, shop, ids))
    expect(number(d, 'glass_t')?.value).toBe(0.1875)
    expect(board(d, glassFill(d, upper).board).dims.t).toBe(0.1875)
  })

  it('a split takes the glass, its numbers and its stepped shoulders with it', () => {
    const { m, ids, blk, rail, upper } = cabinet('p')
    const { parts } = blockOf(m)
    const g = edit(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const s = edit(g, splitSection(g, blk, upper, 'mullions', 1, shop, ids))
    expect(s.boards.filter((b) => b.kind === 'glass')).toEqual([])
    expect(glassNumbers(s)).toEqual([])
    for (const j of s.joints) {
      expect(mt(j).step).toBe(0)
      expect(j.links['params.step']).toBeUndefined()
    }
    expect(number(s, 'mid_rail_w')).toBeDefined()

    // Glass rabbeted first in the left of the two: its corners are the stile's and the mullion's.
    const [left] = sectionOf(s, upper).split!.sections.map((x) => x.id)
    const mullion = sectionOf(s, upper).split!.dividers[0]
    const t = edit(s, setSectionFill(s, blk, left, FIRST, shop, ids))
    const stepped = t.joints.filter((j) => mt(j).step > 0).map((j) => [j.a, j.b])
    expect(stepped.sort()).toEqual(
      [
        [parts.stile_l, rail],
        [parts.stile_l, parts.rail_top],
        [rail, mullion],
        [parts.rail_top, mullion],
      ].sort(),
    )
    // The split comes out again: the glass, its numbers and its steps go, the split's own numbers too.
    const r = edit(t, removeSplit(t, blk, upper, shop, ids))
    expect(r.boards.filter((b) => b.kind === 'glass')).toEqual([])
    expect(numberNames(r)).toEqual(numberNames(m))
    for (const j of r.joints) expect(mt(j).step).toBe(0)
  })
})

describe('glass sits in the parts around it (R18)', () => {
  it('no overlap warnings for the glass or its stops, held any way', () => {
    const { m, ids, blk, upper } = cabinet('c')
    for (const held of [ROUT, FIRST, GROOVE]) {
      const g = change(m, setSectionFill(m, blk, upper, held, shop, ids))
      expect(recomputeWarnings(g).filter((w) => w.code === 'UNRESOLVED_COLLISION')).toEqual([])
    }
  })

  it('a board that is not round it still overlaps the glass', () => {
    const { m, ids, blk, upper } = cabinet('v')
    const g = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    const glass = glassFill(g, upper).board
    const probe = BoardSchema.parse({
      id: 'brd_probe',
      name: 'Probe',
      species: 'spc_black_cherry',
      dims: { l: 2, w: 2, t: 0.75 },
      transform: { pos: [7.5, 20, 0.375], rot: [0, 0, 0] },
    })
    const p = change(g, [{ op: 'add_board', board: probe }])
    const overlaps = recomputeWarnings(p).filter((w) => w.code === 'UNRESOLVED_COLLISION')
    expect(overlaps.map((w) => [...w.boards!].sort())).toEqual([[glass, 'brd_probe'].sort()])
  })
})

describe('the rabbet', () => {
  it('routed after glue-up: the opening grown by its depth, cut in every part it meets', () => {
    const { m, ids, blk, rail, upper } = cabinet('a')
    const { parts } = blockOf(m)
    const g = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    const cuts = openingRabbets(g)
    // Not the glass or its stops: they go in after.
    expect([...cuts.keys()].sort()).toEqual([parts.stile_l, parts.stile_r, parts.rail_top, rail].sort())
    const d = 0.375
    const w = 0.5
    near(cuts.get(parts.stile_l)![0], [2.25 - d, 11.125 - d, 0], [2.25, 33.75 + d, w])
    near(cuts.get(parts.stile_r)![0], [12.75, 11.125 - d, 0], [12.75 + d, 33.75 + d, w])
    near(cuts.get(parts.rail_top)![0], [2.25 - d, 33.75, 0], [12.75 + d, 33.75 + d, w])
    near(cuts.get(rail)![0], [2.25 - d, 11.125 - d, 0], [12.75 + d, 11.125, w])
  })

  it('rabbeted first: each part along its edge, past the corners to the far face of the parts beside it', () => {
    const { m, ids, blk, rail, upper } = cabinet('b')
    const { parts } = blockOf(m)
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const cuts = openingRabbets(g)
    expect([...cuts.keys()].sort()).toEqual([parts.stile_l, parts.stile_r, parts.rail_top, rail].sort())
    const d = 0.375
    const w = 0.5
    // A stile from the middle rail's lower edge to the top rail's top edge (the stile's top).
    near(cuts.get(parts.stile_l)![0], [2.25 - d, 8.875, 0], [2.25, 36, w])
    near(cuts.get(parts.stile_r)![0], [12.75, 8.875, 0], [12.75 + d, 36, w])
    // A rail its whole length, its stub tenons and all.
    near(cuts.get(parts.rail_top)![0], [2.25 - d, 33.75, 0], [12.75 + d, 33.75 + d, w])
    near(cuts.get(rail)![0], [2.25 - d, 11.125 - d, 0], [12.75 + d, 11.125, w])
  })

  it('in the groove: none', () => {
    const { m, ids, blk, upper } = cabinet('e')
    const g = change(m, setSectionFill(m, blk, upper, GROOVE, shop, ids))
    expect(openingRabbets(g).size).toBe(0)
  })

  it('carved into the parts round the glass, and nowhere else', async () => {
    const { m, ids, blk, rail, upper } = cabinet('k')
    const { parts } = blockOf(m)
    const g = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    const { boards } = await evaluate(g)
    const rabbeted = boards.filter((b) => b.mesh.features.some((f) => f.kind === 'rabbet')).map((b) => b.id)
    expect(rabbeted.sort()).toEqual([parts.stile_l, parts.stile_r, parts.rail_top, rail].sort())
  })
})

describe('stepped shoulders', () => {
  it('stepped shoulder geometry', () => {
    const { m, ids, blk, upper } = cabinet('h')
    const { parts } = blockOf(m)
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const at = (a: string, b: string) => {
      const j = g.joints.find((x) => x.a === a && x.b === b)!
      return jointLayout(board(g, a), board(g, b), mt(j))!
    }
    // The top rail's back shoulder sits 3/8 further into each stile than its front one.
    const left = at(parts.stile_l, parts.rail_top)
    expect(left.step).toBe(0.375)
    expect(left.shoulderLines.front).toBeCloseTo(2.25, 9)
    expect(left.shoulderLines.back).toBeCloseTo(2.25 - 0.375, 9)
    const right = at(parts.stile_r, parts.rail_top)
    expect(right.shoulderLines.front).toBeCloseTo(12.75, 9)
    expect(right.shoulderLines.back).toBeCloseTo(12.75 + 0.375, 9)
    // The bottom rail's shoulders are square.
    const bottom = at(parts.stile_l, parts.rail_bottom)
    expect(bottom.step).toBe(0)
    expect(bottom.shoulderLines.back).toBeCloseTo(bottom.shoulderLines.front, 9)
  })

  it('the rail keeps a lip as long as the step on its back, its full width', async () => {
    // A 3″ rail tenoned 1 1/4″ into a grooved stile, its tenon 1/4″ thick in the middle of 3/4″.
    const stile = plainBoard({
      id: 'brd_a', l: 24, w: 2.5, t: 0.75, pos: [0, 0, 0],
      edge_grooves: [{ id: 'egv_panel', edge: 'top', depth: 0.375, width: 0.25, offset: 0 }],
    })
    const rail = plainBoard({ id: 'brd_b', l: 6, w: 3, t: 0.75, pos: [10.5, 3, 0], rot: [0, 0, 90] })
    const volume = async (params: Record<string, unknown>) => {
      const { boards } = await evaluate(jointModel(stile, rail, 'mortise_tenon', params))
      return Object.fromEntries(boards.map((b) => [b.id, meshVolume(b.mesh.positions)]))
    }
    const square = await volume({ haunch: 'square' })
    const stepped = await volume({ haunch: 'square', step: 0.375 })
    // 3/8 long, from the back face to the tenon's back cheek (1/4″), across the rail's 3″.
    expect(stepped.brd_b - square.brd_b).toBeCloseTo(0.375 * 0.25 * 3, 4)
    expect(stepped.brd_a).toBeCloseTo(square.brd_a, 6)
    // On the front instead: the same lip, on the other face.
    const front = await volume({ haunch: 'square', step: 0.375, step_face: 'front' })
    expect(front.brd_b).toBeCloseTo(stepped.brd_b, 4)
  })

  it('a step longer than the tenon, or on a loose tenon, is refused', () => {
    const stile = plainBoard({ id: 'brd_a', l: 24, w: 2.5, t: 0.75, pos: [0, 0, 0] })
    const into = plainBoard({ id: 'brd_b', l: 6, w: 3, t: 0.75, pos: [10.5, 3, 0], rot: [0, 0, 90] })
    expect(checkJointPrecondition('mortise_tenon', stile, into, { step: 1.25 }).ok).toBe(true)
    const long = checkJointPrecondition('mortise_tenon', stile, into, { step: 1.5 })
    expect(long.ok).toBe(false)
    expect(long.reason).toContain('step')
    // A loose tenon's rail only touches the stile: no shoulder to step.
    const touching = plainBoard({ id: 'brd_b', l: 6, w: 3, t: 0.75, pos: [10.5, 4.25, 0], rot: [0, 0, 90] })
    const loose = checkJointPrecondition('mortise_tenon', stile, touching, { loose: true, depth: 1, step: 0.25 })
    expect(loose.ok).toBe(false)
    expect(loose.reason).toContain('step')
    expect(checkJointPrecondition('mortise_tenon', stile, touching, { loose: true, depth: 1 }).ok).toBe(true)
  })
})

describe("the rabbet's numbers", () => {
  it('a number the rabbet reads cannot be removed while it does', () => {
    const { m, ids, blk, upper } = cabinet('r')
    const g = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    const v = validateOps([{ op: 'remove_number', name: 'glass_rabbet_w' }], g)
    expect(v.errors.join(' ')).toContain('the opening “Glass” (rabbet.width)')
  })

  it('a rabbet that names a number the piece lacks is refused', () => {
    const { m, ids, blk, upper } = cabinet('s')
    const g = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    const o = opening(g, glassFill(g, upper).opening)
    if (o.kind !== 'rect') throw new Error('not a rect opening')
    const ops: Op[] = [{ op: 'add_opening', opening: { ...o, id: 'opn_spare', rabbet: { way: 'after', depth: 'lip_d', width: 'glass_rabbet_w' } } }]
    expect(validateOps(ops, g).errors.join(' ')).toContain('no number named lip_d')
  })
})

describe('rabbet first needs shoulders that step (R23)', () => {
  // The cabinet door with through mortise and tenon joints instead of stub tenons.
  const MT: FrameDoorSpec = { ...CABINET, joint: 'mt' }
  const refusal = (meets: string, into: string, why: string) =>
    `Rabbet first needs long-and-short shoulders where ${meets} meets ${into}, and ${why}. ` +
    `Hold the glass by routing after glue-up, or in the groove.`
  // The joint where the middle rail meets the left stile, and the edit that makes it a loose tenon.
  const corner = (m: Model, rail: string): Joint => m.joints.find((j) => j.a === blockOf(m).parts.stile_l && j.b === rail)!
  const loosen = (j: Joint): Op[] => [{ op: 'update_joint', id: j.id, patch: { params: { loose: true } } }]

  it('glass held rabbet first is refused where a corner joint is a loose tenon', () => {
    const { m, ids, blk, rail, upper } = cabinet('t', MT)
    const loose = change(m, loosen(corner(m, rail)))
    const ops = setSectionFill(loose, blk, upper, FIRST, shop, ids)
    expect(ops.length).toBeGreaterThan(0)
    const v = validateOps(ops, loose)
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual([refusal(board(loose, rail).name, board(loose, blockOf(loose).parts.stile_l).name, "a loose tenon can't take them")])
    // The other two ways are offered, and taken.
    expect(validateOps(setSectionFill(loose, blk, upper, ROUT, shop, ids), loose).errors).toEqual([])
    expect(validateOps(setSectionFill(loose, blk, upper, GROOVE, shop, ids), loose).errors).toEqual([])
  })

  it('a later edit that leaves rabbet-first glass a loose corner is refused', () => {
    const { m, ids, blk, rail, upper } = cabinet('u', MT)
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const v = validateOps(loosen(corner(g, rail)), g)
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual([refusal(board(g, rail).name, board(g, blockOf(g).parts.stile_l).name, "a loose tenon can't take them")])
    // Held the other ways, the same joint may be loose.
    for (const way of [ROUT, GROOVE]) {
      const other = change(g, setSectionFill(g, blk, upper, way, shop, ids))
      expect(validateOps(loosen(corner(other, rail)), other).errors).toEqual([])
    }
    // So may a joint at no corner of the glass: the bottom rail's.
    const bottom = g.joints.find((j) => j.a === blockOf(g).parts.stile_l && j.b === blockOf(g).parts.rail_bottom)!
    expect(validateOps(loosen(bottom), g).errors).toEqual([])
  })

  it('a corner whose tenon is shorter than the step is refused', () => {
    const { m, ids, blk, upper } = cabinet('v', MT)
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const { parts } = blockOf(g)
    // A 1/2″ tenon, and a 5/8″ groove: the rabbet, and so the step, is as deep as the groove.
    const shorter: Op[] = [
      { op: 'set_number', name: 'tenon_len', value: 0.5 },
      { op: 'set_number', name: 'groove_d', value: 0.625 },
    ]
    const v = validateOps(shorter, g)
    expect(v.ok).toBe(false)
    expect(v.errors).toContain(
      refusal(board(g, parts.rail_top).name, board(g, parts.stile_l).name, 'its tenon is shorter than the 5/8″ step'),
    )
    // Either alone is fine: the step fits the tenon.
    expect(validateOps([shorter[0]], g).errors).toEqual([])
    expect(validateOps([shorter[1]], g).errors).toEqual([])
  })
})

// The numbers behind the cut list's rabbet and shoulder notes (R53): what a screen that says them in
// its own units reads, so that it never works them out again.
describe('the rabbet and shoulder numbers behind the notes (R53)', () => {
  it('glassRabbets: the way, depth and width on each part round the glass, said in the note as the cut list says it', () => {
    const { m, ids, blk, upper } = cabinet('w')
    const parts = blockOf(m).parts
    const f = (n: number) => fmtFraction(n, 16)

    const first = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const rabbets = glassRabbets(first)
    expect([...rabbets.keys()].sort()).toEqual([parts.stile_l, parts.stile_r, parts.rail_top, blockOf(first).root.split!.dividers[0]].sort())
    for (const list of rabbets.values()) expect(list).toEqual([{ way: 'first', depth: 0.375, width: 0.5 }])
    // The same words the machining notes carry, through the same function.
    expect(glassRabbetNote({ way: 'first', depth: 0.375, width: 0.5 }, f)).toBe(FIRST_NOTE)
    for (const [id, list] of rabbets) expect(machiningNotes(first).get(id)).toContain(glassRabbetNote(list[0], f))

    const rout = change(m, setSectionFill(m, blk, upper, ROUT, shop, ids))
    expect([...glassRabbets(rout).values()].every((l) => l.length === 1 && l[0].way === 'after')).toBe(true)
    expect(glassRabbetNote({ way: 'after', depth: 0.375, width: 0.5 }, f)).toBe(ROUT_NOTE)
    // Another unit says it in its own: only the numbers change.
    expect(glassRabbetNote({ way: 'first', depth: 0.375, width: 0.5 }, (n) => `${n * 16} sixteenths`)).toBe(
      'Rabbet 6 sixteenths × 8 sixteenths on the back before glue-up; long-and-short shoulders.',
    )

    // No glass, no rabbet; in the groove, none either.
    expect(glassRabbets(m).size).toBe(0)
    expect(glassRabbets(change(m, setSectionFill(m, blk, upper, GROOVE, shop, ids))).size).toBe(0)
  })

  it("shoulderSpans: a stepped rail's two lengths, the note and the numbers from one place", () => {
    const { m, ids, blk, upper } = cabinet('v')
    const parts = blockOf(m).parts
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const f = (n: number) => fmtFraction(n, 16)
    // The top rail: 15 wide, 3/8 steps at each end on the back (stub tenons; the stub's depth is the groove's).
    const top = board(g, parts.rail_top)
    const spans = shoulderSpans(g)
    const span = spans.get(parts.rail_top)!
    expect(span.back - span.front).toBeCloseTo(0.75, 9)
    expect(span.front).toBeCloseTo(top.dims.l - 2 * 0.375, 9)
    expect(machiningNotes(g).get(parts.rail_top)).toContain(shoulderNote(span, f))
    // The bottom rail doesn't step: one length.
    const bottom = spans.get(parts.rail_bottom)!
    expect(bottom.front).toBe(bottom.back)
    // A stile is nobody's tenon.
    expect(spans.has(parts.stile_l)).toBe(false)
  })

  it('shoulderSpans: ends that differ (a step on a different face, a different depth) add up end by end', () => {
    const { m, ids, blk, upper } = cabinet('u')
    const parts = blockOf(m).parts
    const g = change(m, setSectionFill(m, blk, upper, FIRST, shop, ids))
    const f = (n: number) => fmtFraction(n, 16)
    const [first, second] = jointsOf(g, parts.rail_top)
    // One end is a stub 3/8 deep stepping 3/8 on the back (as built); the other is a 1/2 tenon stepping 1/8 on the front.
    const joints = g.joints.map((j) =>
      j.id === second.id ? ({ ...j, params: { ...j.params, stub: false, depth: 0.5, step: 0.125, step_face: 'front' } } as Joint) : j,
    )
    const asym = { ...g, joints }
    const rail = board(g, parts.rail_top)
    const layFirst = jointLayout(board(g, first.a), rail, mt(first))!
    const second2 = joints.find((j) => j.id === second.id)!
    const laySecond = jointLayout(board(g, second2.a), rail, mt(second2))!
    expect(layFirst.step).toBeCloseTo(0.375, 9)
    expect(laySecond.step).toBeCloseTo(0.125, 9)
    expect(layFirst.depth).not.toBeCloseTo(laySecond.depth, 9)

    const between = rail.dims.l - layFirst.depth - laySecond.depth
    const span = shoulderSpans(asym).get(parts.rail_top)!
    expect(span.front).toBeCloseTo(between + 0.125, 9)
    expect(span.back).toBeCloseTo(between + 0.375, 9)
    expect(span.front).not.toBeCloseTo(span.back, 9)
    // The cut list says exactly these two numbers.
    expect(machiningNotes(asym).get(parts.rail_top)).toContain(shoulderNote(span, f))
    expect(shoulderNote(span, f)).toMatch(/^\d+(-\d+\/\d+)? between shoulders, \d+(-\d+\/\d+)? on the back$/)
  })

  it('shoulderNote says one length when the faces agree, and takes any unit', () => {
    expect(shoulderNote({ front: 32, back: 32 }, (n) => `${n}″`)).toBe('32″ between shoulders')
    expect(shoulderNote({ front: 32, back: 33 }, (n) => `${n}″`)).toBe('32″ between shoulders, 33″ on the back')
    expect(shoulderNote({ front: 33, back: 32 }, (n) => `${n}″`)).toBe('33″ between shoulders, 32″ on the back')
  })
})
