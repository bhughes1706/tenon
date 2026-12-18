import { describe, it, expect, vi } from 'vitest'
import {
  SHOP_DEFAULTS,
  blockBoards,
  blockById,
  blockWords,
  boxesOf,
  ModelSchema,
  buildStarterPieces,
  builtInSources,
  doorEntryRefusal,
  evaluateRules,
  fillBlocks,
  frameBlock,
  generateCutlist,
  hardwareBox,
  hingeNote,
  hingeOps,
  makeCabinetOps,
  makeFrameDoorOps,
  numbersOwnedBy,
  removeSplit,
  seqIds,
  setDoorStyle,
  setFit,
  setHinged,
  setOpeningFill,
  setSectionFill,
  setSplitCount,
  setSplitSpacing,
  splitSection,
  validateOps,
  withNames,
} from '../../../index.js'
import type { Board, CabinetSpec, Fill, FrameBlock, HardwarePlacement, IdMaker, Model, Op, Section } from '../../../index.js'
import { shakerSpec } from '../../starters/shakerCabinetDoor.js'
import { OPTS, build, change, roundTrip, settled, storedByBuild1 } from './helpers.js'

// Doors, pairs and fixed fronts in a face frame's openings (build 2a, Task 11; cabinets design §5.4,
// plan D4 and D5): a Doors shelf entry placed into a box the opening and the fit give, hinged on one
// side with hinges the fill places, a pair sharing its left door's numbers, and a slab fixed front.
// Every size is the plan's D4 table: the 18″ base cabinet (B18) split into a drawer opening over a
// door opening (Task 10's first test), and the 30″ wall cabinet (W3030) with one opening.

const shop = SHOP_DEFAULTS
const sources = builtInSources(shop)
const B18: CabinetSpec = { name: 'Case', size: [18, 34.5, 24], wood: 'spc_black_cherry', top: 'stretchers', base: true, nailer: true }
const W3030: CabinetSpec = { name: 'Case', size: [30, 30, 12], wood: 'spc_black_cherry', top: 'solid', base: false, nailer: true }
const TWO_SIDE = buildStarterPieces(shop).find((s) => s.key === 'two_side')!.doc

// A cabinet, with the ids its edits go on taking (so no id is made twice), and its face frame.
type Cabinet = { m: Model; ids: IdMaker; ffId: string }
function cabinet(spec: CabinetSpec, tag: string): Cabinet {
  const ids = seqIds(tag)
  const m = build(makeCabinetOps(spec, shop, ids))
  return { m, ids, ffId: faceFrameOf(m).id }
}
const faceFrameOf = (m: Model): FrameBlock => {
  const b = (m.blocks ?? []).find((x): x is FrameBlock => x.type === 'frame' && x.use === 'face_frame')
  if (!b) throw new Error('no face frame block')
  return b
}
const sectionAt = (block: FrameBlock, ...path: number[]): Section => path.reduce<Section>((s, k) => s.split!.sections[k], block.root)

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

// B18 with the built-in door (the Shaker cabinet door) in its lower opening.
function doorInLower(): B18Cabinet & { door: string } {
  const c = b18()
  const m = edit(c.m, setOpeningFill(c.m, c.ffId, c.lower, { kind: 'door' }, sources, shop, c.ids))
  return { ...c, m, door: blockOf(fillOf(m, c.ffId, c.lower)) }
}

const fillOf = (m: Model, ffId: string, sectionId: string): Fill => {
  const block = blockById(m, ffId) as FrameBlock
  const find = (s: Section): Section | undefined => (s.id === sectionId ? s : s.split?.sections.map(find).find(Boolean))
  const fill = find(block.root)?.fill
  if (!fill) throw new Error(`no fill in ${sectionId}`)
  return fill
}
const blockOf = (fill: Fill): string => {
  if (fill.kind !== 'door' && fill.kind !== 'fixed') throw new Error(`not a door or a fixed front: ${fill.kind}`)
  return fill.block
}
const frameOf = (m: Model, id: string): FrameBlock => {
  const b = blockById(m, id)
  if (b?.type !== 'frame') throw new Error(`no frame ${id}`)
  return b
}
const board = (m: Model, id: string): Board => {
  const b = m.boards.find((x) => x.id === id)
  if (!b) throw new Error(`no board ${id}`)
  return b
}
const number = (m: Model, block: string, name: string) => m.piece?.numbers.find((n) => n.block === block && n.name === name)
const hingesOf = (m: Model, block: string): HardwarePlacement[] => m.hardware.filter((h) => h.placed_by === block)
const ruleErrors = (m: Model) => validateOps([], m).rule_errors

// A block's box, to within rounding: [x min, x max], [y min, y max], [z min, z max].
function expectBox(m: Model, blockId: string, x: [number, number], y: [number, number], z: [number, number]): void {
  const box = boxesOf(m)(blockId)
  if (!box) throw new Error(`no box for ${blockId}`)
  ;[x, y, z].forEach(([lo, hi], i) => {
    expect(box.min[i], `min ${'xyz'[i]}`).toBeCloseTo(lo, 9)
    expect(box.max[i], `max ${'xyz'[i]}`).toBeCloseTo(hi, 9)
  })
}

// The cut list as rows to compare between two doors (rows/blockRows: place.test.ts): a door's
// boards and joints, less the hinges (a hinge cup is a note on the stile it bores).
const rows = (m: Model) => generateCutlist(m, OPTS).rows.map(({ boardIds: _ids, ...row }) => row)
function blockRows(m: Model, blockId: string) {
  const mine = new Set(blockBoards(blockById(m, blockId)!))
  return rows({
    ...m,
    boards: m.boards.filter((b) => mine.has(b.generated?.from ?? b.id)),
    joints: m.joints.filter((j) => mine.has(j.a) && mine.has(j.b)),
    hardware: [],
  })
}
// The Shaker cabinet door (the built-in door's numbers and wood) made fresh on its own at w × h × 3/4:
// its panel glued up for that size, from as few strips as keep each within 5 1/2″.
const shaker = (w: number, h: number): Model => build(makeFrameDoorOps(shakerSpec('Shaker cabinet door', [w, h, 0.75]), shop, seqIds('alone')))
// The panel of a door with one (its root section's).
const panelOf = (m: Model, blockId: string): Board => {
  const fill = frameOf(m, blockId).root.fill
  if (fill?.kind !== 'panel') throw new Error(`no panel in ${blockId}`)
  return board(m, fill.board)
}
const namesIn = (m: Model, blockId: string): string[] => blockBoards(blockById(m, blockId)!).map((id) => board(m, id).name).sort()

describe('a door in an opening', () => {
  it('a door in the lower opening', () => {
    const { m, ffId, lower, door } = doorInLower()
    expect(fillOf(m, ffId, lower)).toMatchObject({ kind: 'door', fit: 'overlay', hinged: 'left', hinge: sources.hinge })
    expect(fillBlocks(fillOf(m, ffId, lower))).toEqual([door])

    // Over the 15 × 21 opening by 1/2″ each side, in front of the face frame, 3/4″ thick.
    expectBox(m, door, [1, 17], [5, 27], [24, 24.75])
    expect(blockById(m, door)).toMatchObject({ type: 'frame', use: 'door', parent: ffId, shares: null })
    // The Shaker cabinet door at 16 × 22 × 3/4, in the cabinet's wood (cherry, as the door is).
    expect(blockRows(m, door)).toEqual(rows(shaker(16, 22)))
    // Its numbers are its own: the door's, its thickness and its overlay.
    expect(numbersOwnedBy(m, door).map((n) => n.name).sort()).toEqual([
      'bottom_rail_w',
      'door_t',
      'groove_d',
      'groove_w',
      'overlay',
      'panel_t',
      'stile_w',
      'top_rail_w',
    ])
    expect(number(m, door, 'overlay')).toMatchObject({ value: 0.5, label: 'Overlay', source: 'how_i_build' })
    expect(blockWords(m, door)).toBe('Door, lower')
    expect(blockById(m, door)!.name).toBe('Door, lower')

    // Two hinges on the left stile's back, 7/8″ in from the door's edge, 3″ from its ends.
    const { stile_l, stile_r } = frameOf(m, door).parts
    const hinges = hingesOf(m, door)
    expect(hinges.map((h) => [h.on, h.face, h.u, h.v])).toEqual([
      [stile_l, 'back', { from: 'min', dist: 0.875 }, { from: 'min', dist: 3 }],
      [stile_l, 'back', { from: 'min', dist: 0.875 }, { from: 'max', dist: 3 }],
    ])
    expect(hinges.map((h) => h.type)).toEqual([sources.hinge, sources.hinge])
    const centres = hinges.map((h) => hardwareBox(m, h).center)
    expect(centres.map((c) => c[1])).toEqual([8, 24])
    expect(centres.map((c) => c[0])).toEqual([1.875, 1.875])
    expect([board(m, stile_l).name, board(m, stile_r).name]).toEqual(['Hinge stile', 'Lock stile'])
    // Nothing more for them to do, and nothing to say.
    expect(hingeOps(m)).toEqual([])
    expect(withNames(m, [{ op: 'set_number', name: 'panel_t', block: door, value: 0.25 }])).toHaveLength(1)
    expect(hingeNote(m, ffId, lower)).toBeNull()
    expect(ruleErrors(m)).toEqual([])
  })

  it('widen to 21″ and the door follows', () => {
    const { m, ids, door } = doorInLower()
    const wide = edit(m, withNames(m, [{ op: 'set_piece_size', size: [21, 34.5, 24] }], ids))
    expectBox(wide, door, [1, 20], [5, 27], [24, 24.75])
    expect(blockRows(wide, door)).toEqual(rows(shaker(19, 22)))
    expect(panelOf(wide, door).glue_up).toEqual(panelOf(shaker(19, 22), frameBlock(shaker(19, 22))!.id).glue_up)
    expect(hingesOf(wide, door)).toEqual(hingesOf(m, door))
  })

  it('its panel is glued from the strips its size calls for, as the cabinet changes size', () => {
    // Placed at 16 × 22: 3 strips (its 11 1/2″ wide panel), where the built-in door at 15 × 30 has 2.
    const { m, ids, door } = doorInLower()
    expect(panelOf(sources.door, frameBlock(sources.door)!.id).glue_up).toEqual({ max_strip_width: 5.5, strips: 2 })
    expect(panelOf(m, door).glue_up).toEqual({ max_strip_width: 5.5, strips: 3 })

    // A 15″ cabinet: the door 13 × 22, its panel 8 1/2″ wide, 2 strips as a fresh door that size has.
    const narrow = edit(m, withNames(m, [{ op: 'set_piece_size', size: [15, 34.5, 24] }], ids))
    expectBox(narrow, door, [1, 14], [5, 27], [24, 24.75])
    expect(panelOf(narrow, door).glue_up).toEqual({ max_strip_width: 5.5, strips: 2 })
    expect(blockRows(narrow, door)).toEqual(rows(shaker(13, 22)))
    // Nothing more to do: the strips are kept once they match.
    expect(withNames(narrow, [], ids)).toEqual([])

    // Back to 18″, 3 strips again; the edit undone exactly (edit: a round trip) and done again the same.
    const back = withNames(narrow, [{ op: 'set_piece_size', size: [18, 34.5, 24] }], ids)
    expect(back).toContainEqual({ op: 'update_board', id: panelOf(m, door).id, patch: { glue_up: { max_strip_width: 5.5, strips: 3 } } })
    const again = edit(narrow, back)
    expect(settled(roundTrip(narrow, back))).toEqual(settled(again))
    expect(blockRows(again, door)).toEqual(blockRows(m, door))
  })

  it('a strip count he sets on a placed panel survives other edits; resizing the door resets it', () => {
    // Placed at 16 × 22 the panel is glued from 3 strips. He sets 4 on its card: one update_board,
    // which the screen sends through withNames, as it sends every edit.
    const { m, ids, door, ffId, lower } = doorInLower()
    const panel = panelOf(m, door).id
    const four = { max_strip_width: 5.5, strips: 4 }
    const hand = edit(m, withNames(m, [{ op: 'update_board', id: panel, patch: { glue_up: four } }], ids))
    expect(panelOf(hand, door).glue_up).toEqual(four)

    // Edits that leave the panel's size alone keep his 4: its thickness, the door's side, and nothing.
    const thinner = edit(hand, withNames(hand, [{ op: 'set_number', name: 'panel_t', block: door, value: 0.5 }], ids))
    expect(panelOf(thinner, door).glue_up).toEqual(four)
    const right = edit(thinner, setHinged(thinner, ffId, lower, 'right'))
    expect(panelOf(right, door).glue_up).toEqual(four)
    expect(withNames(right, [], ids)).toEqual([])

    // The cabinet 15″ wide: the door 13 × 22, its panel 8 1/2″, the 2 strips its size calls for.
    const narrow = edit(right, withNames(right, [{ op: 'set_piece_size', size: [15, 34.5, 24] }], ids))
    expect(panelOf(narrow, door).glue_up).toEqual({ max_strip_width: 5.5, strips: 2 })
  })

  it('each door of a pair is glued for its own width', () => {
    // A pair in B18's 15″ opening: each door 7 15/16″ wide, its panel 3 7/16″, one board.
    const { m, ids, ffId, lower } = doorInLower()
    const pair = edit(m, setOpeningFill(m, ffId, lower, { kind: 'pair' }, sources, shop, ids))
    const fill = fillOf(pair, ffId, lower)
    if (fill.kind !== 'pair') throw new Error('not a pair')
    for (const d of fill.blocks) expect(panelOf(pair, d).glue_up).toBeNull()
    expect(blockRows(pair, fill.blocks[0])).toEqual(rows(shaker(7.9375, 22)))
  })

  it('a door on its own, stored by build 1, keeps the strips it was made with when resized', () => {
    // The built-in door (15 × 30, 2 strips) as build 1 stored it, opened as the server opens it and
    // resized as the screen resizes it. A door in no cabinet is build 1's: its strips are his.
    const opened = evaluateRules(ModelSchema.parse(storedByBuild1(sources.door))).model
    const door = frameBlock(opened)!.id
    const resize = withNames(opened, [{ op: 'set_piece_size', size: [16, 22, 0.75] }], seqIds('own'))
    expect(resize.filter((o) => o.op === 'update_board')).toEqual([])
    const m = edit(opened, resize)
    expect(panelOf(m, door).glue_up).toEqual({ max_strip_width: 5.5, strips: 2 })
    expect(withNames(m, [], seqIds('own'))).toEqual([])
  })

  it("the door's own stile width changes that door only", () => {
    const { m, ffId, door } = doorInLower()
    const wider = edit(m, withNames(m, [{ op: 'set_number', name: 'stile_w', block: door, value: 3 }]))
    expect(board(wider, frameOf(wider, door).parts.stile_l).dims.w).toBe(3)
    expect(board(wider, frameOf(wider, ffId).parts.stile_l).dims.w).toBe(1.5)
    expect(number(wider, ffId, 'stile_w')?.value).toBe(1.5)
  })

  it('inset: flush with the face frame, with its gap, and the hinge note', () => {
    const { m, ids, ffId, lower, door } = doorInLower()
    const inset = edit(m, setFit(m, ffId, lower, 'inset', shop, ids))
    // In the opening by 1/16″ each side, flush with the face frame's front.
    expectBox(inset, door, [1.5625, 16.4375], [5.5625, 26.4375], [23.25, 24])
    expect(fillOf(inset, ffId, lower)).toMatchObject({ kind: 'door', block: door, fit: 'inset', hinged: 'left', hinge: sources.hinge })
    expect(number(inset, door, 'overlay')).toBeUndefined()
    expect(number(inset, door, 'inset_gap')).toMatchObject({ value: 0.0625, label: 'Gap', source: 'how_i_build' })
    expect(hingesOf(inset, door).map((h) => h.id)).toEqual(hingesOf(m, door).map((h) => h.id))
    // The overlay hinge stays, and the card says so quietly.
    expect(hingeNote(inset, ffId, lower)).toBe('This hinge is for an overlay door; this door is inset.')
    expect(setFit(inset, ffId, lower, 'inset', shop, ids)).toEqual([])

    // Overlay again, lapping 3/4″: the 1/2″ hinge doesn't give that.
    const over = edit(inset, setFit(inset, ffId, lower, 'overlay', shop, ids))
    expectBox(over, door, [1, 17], [5, 27], [24, 24.75])
    const lapped = edit(over, withNames(over, [{ op: 'set_number', name: 'overlay', block: door, value: 0.75 }]))
    expect(hingeNote(lapped, ffId, lower)).toBe('This hinge gives a 1/2″ overlay; the door laps 3/4″.')

    // A hinge entry that lists no overlay has nothing to check against: no note, and its two hinges.
    const c = b18()
    const blank = { ...sources, hinge: { ...sources.hinge, hinge: { ...sources.hinge.hinge!, overlays: [] } } }
    const none = edit(c.m, setOpeningFill(c.m, c.ffId, c.lower, { kind: 'door' }, blank, shop, c.ids))
    expect(hingeNote(none, c.ffId, c.lower)).toBeNull()
    expect(hingeNote(edit(none, setFit(none, c.ffId, c.lower, 'inset', shop, c.ids)), c.ffId, c.lower)).toBeNull()
    expect(none.hardware).toHaveLength(2)
    expect(hingeNote(none, c.ffId, c.upper)).toBeNull()
  })

  it('a door over 40″ gets a third hinge, and loses it when shorter', () => {
    const { m, ids, door } = doorInLower()
    // 20″ taller: the door opening is 41″, the door 42″.
    const tall = edit(m, withNames(m, [{ op: 'set_piece_size', size: [18, 54.5, 24] }], ids))
    expectBox(tall, door, [1, 17], [5, 47], [24, 24.75])
    const three = hingesOf(tall, door)
    expect(three.map((h) => h.v)).toEqual([
      { from: 'min', dist: 3 },
      { from: 'min', dist: 21 },
      { from: 'max', dist: 3 },
    ])
    expect(three.map((h) => hardwareBox(tall, h).center[1])).toEqual([8, 26, 44])
    // Back to 34 1/2″: two again, the first two keeping their ids.
    const short = edit(tall, withNames(tall, [{ op: 'set_piece_size', size: [18, 34.5, 24] }], ids))
    const two = hingesOf(short, door)
    expect(two.map((h) => h.id)).toEqual(three.slice(0, 2).map((h) => h.id))
    expect(two.map((h) => h.v)).toEqual([
      { from: 'min', dist: 3 },
      { from: 'max', dist: 3 },
    ])
  })

  it('hinged on the right: the hinges move and the names follow', () => {
    const { m, ffId, lower, door } = doorInLower()
    const right = edit(m, setHinged(m, ffId, lower, 'right'))
    const { stile_l, stile_r } = frameOf(right, door).parts
    expect(fillOf(right, ffId, lower)).toMatchObject({ hinged: 'right' })
    const hinges = hingesOf(right, door)
    expect(hinges.map((h) => h.id)).toEqual(hingesOf(m, door).map((h) => h.id))
    expect(hinges.map((h) => [h.on, h.u])).toEqual([
      [stile_r, { from: 'max', dist: 0.875 }],
      [stile_r, { from: 'max', dist: 0.875 }],
    ])
    expect([board(right, stile_l).name, board(right, stile_r).name]).toEqual(['Lock stile', 'Hinge stile'])
    expect(setHinged(right, ffId, lower, 'right')).toEqual([])
  })

  it('another door style keeps the fit and the side', () => {
    const c = doorInLower()
    const right = edit(c.m, setHinged(c.m, c.ffId, c.lower, 'right'))
    const inset = edit(right, setFit(right, c.ffId, c.lower, 'inset', shop, c.ids))
    const gapped = edit(inset, withNames(inset, [{ op: 'set_number', name: 'inset_gap', block: c.door, value: 0.09375 }]))
    const m = edit(gapped, setDoorStyle(gapped, c.ffId, c.lower, TWO_SIDE, c.ids))

    const fill = fillOf(m, c.ffId, c.lower)
    expect(fill).toMatchObject({ kind: 'door', fit: 'inset', hinged: 'right', hinge: sources.hinge })
    const door = blockOf(fill)
    expect(door).not.toBe(c.door)
    expect(blockById(m, c.door)).toBeUndefined()
    expect(numbersOwnedBy(m, c.door)).toEqual([])
    expect(blockById(m, door)).toMatchObject({ name: 'Door, lower', parent: c.ffId })
    // Two panels side by side, in the same place, its gap kept.
    expect(namesIn(m, door)).toEqual(['Bottom rail', 'Hinge stile', 'Lock stile', 'Mullion', 'Panel, left section', 'Panel, right section', 'Top rail'])
    expect(number(m, door, 'inset_gap')?.value).toBe(0.09375)
    expectBox(m, door, [1.59375, 16.40625], [5.59375, 26.40625], [23.25, 24])
    expect(hingesOf(m, door).map((h) => h.on)).toEqual(Array(2).fill(frameOf(m, door).parts.stile_r))
    expect(m.hardware).toHaveLength(2)

    // A cabinet is no door: nothing to change, and placing one says why.
    expect(setDoorStyle(m, c.ffId, c.lower, c.m, c.ids)).toEqual([])
    expect(doorEntryRefusal(c.m)).toBe('That library entry is a cabinet, not a door: pick a door from the Doors shelf.')
    expect(doorEntryRefusal(TWO_SIDE)).toBeNull()
  })
})

describe('a pair, a fixed front and nothing', () => {
  it('a pair shares one set of numbers', () => {
    const w = cabinet(W3030, 'w3030')
    const root = faceFrameOf(w.m).root.id
    const m = edit(w.m, setOpeningFill(w.m, w.ffId, root, { kind: 'pair' }, sources, shop, w.ids))
    const fill = fillOf(m, w.ffId, root)
    if (fill.kind !== 'pair') throw new Error('not a pair')
    const [left, right] = fill.blocks
    expect(fill).toMatchObject({ fit: 'overlay', hinge: sources.hinge })

    // Each 13 15/16 × 28: the 27″ opening and 1/2″ each side, less 1/16″ each at the gap.
    expectBox(m, left, [1, 14.9375], [1, 29], [12, 12.75])
    expectBox(m, right, [15.0625, 29], [1, 29], [12, 12.75])
    expect(blockById(m, left)).toMatchObject({ name: 'Left door', parent: w.ffId, shares: null })
    expect(blockById(m, right)).toMatchObject({ name: 'Right door', parent: w.ffId, shares: left })
    // The right door owns no numbers: it reads the left door's.
    expect(numbersOwnedBy(m, right)).toEqual([])
    expect(number(m, left, 'pair_gap')).toMatchObject({ value: 0.125, label: 'Gap between the doors', source: 'how_i_build' })
    expect(blockRows(m, right)).toEqual(blockRows(m, left))

    // The hinges on the outer stiles.
    const l = frameOf(m, left).parts
    const r = frameOf(m, right).parts
    expect(hingesOf(m, left).map((h) => [h.on, h.u])).toEqual(Array(2).fill([l.stile_l, { from: 'min', dist: 0.875 }]))
    expect(hingesOf(m, right).map((h) => [h.on, h.u])).toEqual(Array(2).fill([r.stile_r, { from: 'max', dist: 0.875 }]))
    expect([l.stile_l, l.stile_r, r.stile_l, r.stile_r].map((id) => board(m, id).name)).toEqual(['Hinge stile', 'Lock stile', 'Lock stile', 'Hinge stile'])

    // The left door's stile width is both doors'.
    const wider = edit(m, withNames(m, [{ op: 'set_number', name: 'stile_w', block: left, value: 3 }]))
    for (const id of [l.stile_l, l.stile_r, r.stile_l, r.stile_r]) expect(board(wider, id).dims.w).toBe(3)
    expect(ruleErrors(m)).toEqual([])
  })

  it("splitting the right door of a pair makes its numbers the left door's, which both doors read", () => {
    const w = cabinet(W3030, 'w3030')
    const root = faceFrameOf(w.m).root.id
    const m = edit(w.m, setOpeningFill(w.m, w.ffId, root, { kind: 'pair' }, sources, shop, w.ids))
    const fill = fillOf(m, w.ffId, root)
    if (fill.kind !== 'pair') throw new Error('not a pair')
    const [left, right] = fill.blocks
    const ownedByLeft = numbersOwnedBy(m, left).length

    // A middle rail in the right door: its width is the left door's, following the left door's stile.
    const railed = edit(m, splitSection(m, right, frameOf(m, right).root.id, 'rails', 1, shop, w.ids))
    expect(numbersOwnedBy(railed, right)).toEqual([])
    expect(number(railed, left, 'mid_rail_w')).toMatchObject({ value: 2.25, rule: { expr: { n: 'stile_w' } } })
    expect(number(railed, w.ffId, 'mid_rail_w')).toBeUndefined()
    // A mullion in its lower panel: the mullion width is the left door's too.
    const lower = sectionAt(frameOf(railed, right), 0).id
    const both = edit(railed, splitSection(railed, right, lower, 'mullions', 1, shop, w.ids))
    expect(numbersOwnedBy(both, right)).toEqual([])
    expect(numbersOwnedBy(both, left).map((n) => n.name)).toEqual(expect.arrayContaining(['mid_rail_w', 'div_w_1']))
    expect(numbersOwnedBy(both, left)).toHaveLength(ownedByLeft + 2)

    // The left door's rails split with that same width; changing it changes both doors' middle rails.
    const pair = edit(both, splitSection(both, left, frameOf(both, left).root.id, 'rails', 1, shop, w.ids))
    expect(numbersOwnedBy(pair, left)).toHaveLength(ownedByLeft + 2)
    const rails = [left, right].map((d) => frameOf(pair, d).root.split!.dividers[0])
    const wider = edit(pair, withNames(pair, [{ op: 'set_number', name: 'mid_rail_w', block: left, value: 3 }], w.ids))
    expect(rails.map((id) => board(wider, id).dims.w)).toEqual([3, 3])
    expect(numbersOwnedBy(wider, right)).toEqual([])
    expect(ruleErrors(wider)).toEqual([])
  })

  it('a fixed front', () => {
    const c = b18()
    const m = edit(c.m, setOpeningFill(c.m, c.ffId, c.upper, { kind: 'fixed' }, sources, shop, c.ids))
    const fill = fillOf(m, c.ffId, c.upper)
    expect(fill).toMatchObject({ kind: 'fixed', fit: 'overlay' })
    const front = blockOf(fill)
    expect(blockById(m, front)).toMatchObject({ type: 'slab', name: 'Fixed front, upper', parent: c.ffId })
    expectBox(m, front, [1, 17], [27.5, 33.5], [24, 24.75])
    const slab = board(m, blockBoards(blockById(m, front)!)[0])
    expect([slab.name, slab.dims.l, slab.dims.w, slab.dims.t, slab.species]).toEqual(['Fixed front', 16, 6, 0.75, 'spc_black_cherry'])
    expect(slab.glue_up).toEqual({ max_strip_width: 5.5, strips: 2 })
    expect(m.hardware).toEqual([])
    expect(hingeNote(m, c.ffId, c.upper)).toBeNull()

    // Its opening 4″ tall: the front 16 × 5, one board.
    const root = faceFrameOf(m).root.id
    const lower4 = edit(m, setSplitSpacing(m, c.ffId, root, { kind: 'openings', sizes: [4], from: 'max' }))
    expectBox(lower4, front, [1, 17], [28.5, 33.5], [24, 24.75])
    expect(board(lower4, slab.id).glue_up).toBeNull()
  })

  it('nothing: the door and everything it brought are gone', () => {
    const c = b18()
    const door = edit(c.m, setOpeningFill(c.m, c.ffId, c.lower, { kind: 'door' }, sources, shop, c.ids))
    // A pull Brian put on the door goes with it.
    const stile = frameOf(door, blockOf(fillOf(door, c.ffId, c.lower))).parts.stile_r
    const pulled = change(door, [
      {
        op: 'add_hardware',
        placement: {
          id: 'hwp_pull',
          type: { name: 'Knob', kind: 'knob', size: [1.25, 1.25, 1] },
          on: stile,
          face: 'front',
          u: { from: 'max', dist: 1.125 },
          v: { from: 'max', dist: 3 },
        },
      },
    ])
    const open = edit(pulled, setOpeningFill(pulled, c.ffId, c.lower, { kind: 'open' }, sources, shop, c.ids))
    expect(settled(open)).toEqual(settled(c.m))
    expect(setOpeningFill(open, c.ffId, c.lower, { kind: 'open' }, sources, shop, c.ids)).toEqual([])
  })

  it('undo of a fill brings back the exact cabinet', () => {
    const { m, ids, ffId, lower, door } = doorInLower()
    const ops = setOpeningFill(m, ffId, lower, { kind: 'pair' }, sources, shop, ids)
    // edit: undone exactly (roundTrip, a deep compare of the model before and after).
    const pair = edit(m, ops)
    const fill = fillOf(pair, ffId, lower)
    expect(fill.kind).toBe('pair')
    expect(blockById(pair, door)).toBeUndefined()
    expect(pair.hardware).toHaveLength(4)
    // Redo is the same edit again.
    expect(settled(change(m, ops))).toEqual(settled(pair))
  })

  it('a library entry that is a cabinet is no door', () => {
    const c = b18()
    const cabinetEntry = cabinet(B18, 'other').m
    expect(setOpeningFill(c.m, c.ffId, c.lower, { kind: 'door' }, { ...sources, door: cabinetEntry }, shop, c.ids)).toEqual([])
    expect(setOpeningFill(c.m, c.ffId, c.lower, { kind: 'pair' }, { ...sources, door: cabinetEntry }, shop, c.ids)).toEqual([])
  })
})

describe('an opening that holds a door, split', () => {
  it('splitting an opening that holds a door gives each new opening a door of that style', () => {
    const c = doorInLower()
    const styled = edit(c.m, setDoorStyle(c.m, c.ffId, c.lower, TWO_SIDE, c.ids))
    const right = edit(styled, setHinged(styled, c.ffId, c.lower, 'right'))
    const old = blockOf(fillOf(right, c.ffId, c.lower))
    const m = edit(right, splitSection(right, c.ffId, c.lower, 'rails', 1, shop, c.ids))

    // Two openings 15 × 9 3/4, each with its own door of two panels, over it by 1/2″, hinged right.
    const sections = sectionAt(faceFrameOf(m), 0).split!.sections
    const doors = sections.map((s) => blockOf(s.fill!))
    expect(sections.map((s) => s.fill)).toMatchObject([
      { kind: 'door', fit: 'overlay', hinged: 'right', hinge: sources.hinge },
      { kind: 'door', fit: 'overlay', hinged: 'right', hinge: sources.hinge },
    ])
    expect(blockById(m, old)).toBeUndefined()
    expect(doors.map((d) => blockById(m, d)!.name)).toEqual(['Door, lower, lower', 'Door, lower, upper'])
    expectBox(m, doors[0], [1, 17], [5, 15.75], [24, 24.75])
    expectBox(m, doors[1], [1, 17], [16.25, 27], [24, 24.75])
    for (const d of doors) {
      expect(blockById(m, d)).toMatchObject({ parent: c.ffId, box: { kind: 'axes' } })
      expect(namesIn(m, d)).toContain('Mullion')
      expect(number(m, d, 'overlay')?.value).toBe(0.5)
      expect(hingesOf(m, d).map((h) => h.on)).toEqual(Array(2).fill(frameOf(m, d).parts.stile_r))
    }
    expect(m.hardware).toHaveLength(4)
    expect(ruleErrors(m)).toEqual([])
  })

  it('a rail more keeps the door in its section, set against the opening the section moves to', () => {
    // B18 split evenly, a door in the upper opening: a rail more comes in at the top, and the upper
    // section, door and all, moves up to it.
    const { m: plain, ids, ffId } = cabinet(B18, 'even')
    const root = faceFrameOf(plain).root.id
    const split = edit(plain, splitSection(plain, ffId, root, 'rails', 1, shop, ids))
    const upper = sectionAt(faceFrameOf(split), 1).id
    const m = edit(split, setOpeningFill(split, ffId, upper, { kind: 'door' }, sources, shop, ids))
    const door = blockOf(fillOf(m, ffId, upper))
    const was = fillOf(m, ffId, upper).opening
    const more = edit(m, setSplitCount(m, ffId, root, 2, shop, ids))
    const fill = fillOf(more, ffId, upper)
    expect(sectionAt(faceFrameOf(more), 2).id).toBe(upper)
    expect(fill).toMatchObject({ kind: 'door', block: door, hinged: 'left' })
    expect(fill.opening).not.toBe(was)
    const box = JSON.stringify(blockById(more, door)!.box)
    expect(box).toContain(fill.opening)
    expect(box).not.toContain(was)
    expect(hingesOf(more, door).map((h) => h.id)).toEqual(hingesOf(m, door).map((h) => h.id))
    expect(ruleErrors(more)).toEqual([])
  })

  it("a door's rails split with its own middle rail width, not the face frame's", () => {
    const { m, ids, ffId, door } = doorInLower()
    const ffRail = number(m, ffId, 'mid_rail_w')
    expect(ffRail).toMatchObject({ value: 1.5 })
    const split = edit(m, splitSection(m, door, frameOf(m, door).root.id, 'rails', 1, shop, ids))

    // The door's middle rail follows the door's own stile width, 2 1/4″.
    expect(number(split, door, 'mid_rail_w')).toMatchObject({ value: 2.25, rule: { expr: { n: 'stile_w' } }, label: 'Middle rail width' })
    expect(number(split, ffId, 'mid_rail_w')).toEqual(ffRail)
    const rail = board(split, frameOf(split, door).root.split!.dividers[0])
    expect([rail.name, rail.dims.w, rail.links['dims.w']]).toEqual(['Middle rail', 2.25, 'mid_rail_w'])
    expect(ruleErrors(split)).toEqual([])
  })
})

describe("a stored door whose numbers are the piece's", () => {
  it('splits and takes glass with his numbers, and makes none of its own that would shadow them', () => {
    // Glass over panel as build 1 stored it, its numbers the piece's (no block); his middle rail 3″
    // (not the stile's 2 1/4″) and his glass 3/16″. Opened as the server opens it: parsed, evaluated.
    const raw = storedByBuild1(buildStarterPieces(shop).find((x) => x.key === 'glass_over_panel')!.doc) as unknown as {
      piece: { numbers: Record<string, unknown>[] }
    }
    for (const n of raw.piece.numbers) delete n.block
    const opened = evaluateRules(ModelSchema.parse(raw)).model
    const door = frameBlock(opened)!
    const ids = seqIds('stored')
    const m = change(opened, [
      { op: 'set_number', name: 'mid_rail_w', value: 3, follows: false },
      { op: 'set_number', name: 'glass_t', value: 0.1875 },
    ])
    const named = (x: Model, name: string) => x.piece!.numbers.filter((n) => n.name === name)
    const width = (x: Model, id: string) => board(x, id).dims.w
    const rail = door.root.split!.dividers[0]
    expect(width(m, rail)).toBe(3)

    // A rail in the lower panel: it follows his middle rail width, and the one he has stays his.
    const lower = sectionAt(frameOf(m, door.id), 0).id
    const split = edit(m, splitSection(m, door.id, lower, 'rails', 1, shop, ids))
    expect(named(split, 'mid_rail_w')).toEqual(named(m, 'mid_rail_w'))
    expect(width(split, rail)).toBe(3)
    expect(width(split, sectionAt(frameOf(split, door.id), 0).split!.dividers[0])).toBe(3)

    // Glass in the new bottom section: his glass thickness, and no glass number of the door's own.
    const bottom = sectionAt(frameOf(split, door.id), 0, 0).id
    const glazed = edit(split, setSectionFill(split, door.id, bottom, { kind: 'glass', held: 'rout_after' }, shop, ids))
    for (const name of ['glass_t', 'glass_clear', 'glass_seat']) expect(named(glazed, name), name).toHaveLength(1)
    const pane = sectionAt(frameOf(glazed, door.id), 0, 0).fill
    if (pane?.kind !== 'glass') throw new Error('no glass')
    expect(board(glazed, pane.board).dims.t).toBe(0.1875)

    // With its rails gone and split again, the root rail takes his middle rail width once more.
    const bare = edit(m, removeSplit(m, door.id, door.root.id, shop, ids))
    const again = edit(bare, splitSection(bare, door.id, door.root.id, 'rails', 1, shop, ids))
    expect(named(again, 'mid_rail_w')).toEqual(named(m, 'mid_rail_w'))
    expect(width(again, frameOf(again, door.id).root.split!.dividers[0])).toBe(3)
  })
})

describe('a locked part of a placed front', () => {
  // A part locked in the Inspector (update_board {locked: true}) refuses every edit of it, so what
  // withNames brings in (its strips, its name) leaves it as it is rather than refuse the edit.
  const lock = (m: Model, id: string): Model => edit(m, [{ op: 'update_board', id, patch: { locked: true } }])

  it("a locked door panel keeps its strips through a resize, and the resize goes through", () => {
    const c = doorInLower()
    const panel = panelOf(c.m, c.door).id
    const m = lock(c.m, panel)
    const ops = withNames(m, [{ op: 'set_piece_size', size: [15, 34.5, 24] }], c.ids)
    expect(validateOps(ops, m).errors).toEqual([])
    expect(ops.filter((o) => o.op === 'update_board' && o.id === panel)).toEqual([])
    // edit: accepted as sent, and undone exactly (roundTrip).
    const narrow = edit(m, ops)
    expectBox(narrow, c.door, [1, 14], [5, 27], [24, 24.75])
    expect(board(narrow, panel)).toMatchObject({ locked: true, glue_up: { max_strip_width: 5.5, strips: 3 } })
    expect(withNames(narrow, [], c.ids)).toEqual([])
    // Unlocked, it takes the strips its size calls for.
    const free = edit(narrow, withNames(narrow, [{ op: 'update_board', id: panel, patch: { locked: false } }], c.ids))
    expect(board(free, panel).glue_up).toEqual({ max_strip_width: 5.5, strips: 2 })
  })

  it('a locked fixed front keeps its strips when its opening changes size', () => {
    const c = b18()
    const fixed = edit(c.m, setOpeningFill(c.m, c.ffId, c.upper, { kind: 'fixed' }, sources, shop, c.ids))
    const front = blockOf(fillOf(fixed, c.ffId, c.upper))
    const slab = blockBoards(blockById(fixed, front)!)[0]
    const m = lock(fixed, slab)
    const root = faceFrameOf(m).root.id
    const ops = setSplitSpacing(m, c.ffId, root, { kind: 'openings', sizes: [4], from: 'max' })
    expect(validateOps(ops, m).errors).toEqual([])
    const lower4 = edit(m, ops)
    expectBox(lower4, front, [1, 17], [28.5, 33.5], [24, 24.75])
    expect(board(lower4, slab)).toMatchObject({ locked: true, glue_up: { max_strip_width: 5.5, strips: 2 } })
    expect(roundTrip(m, ops).boards).toEqual(lower4.boards)
  })

  it("hinges follow a door whose stiles are locked: hardware isn't the board's own edit", () => {
    // validateOps refuses no hardware op for a locked board (validators.ts add_hardware,
    // update_hardware, remove_hardware), so the hinges move, come and go as they do on any door.
    const c = doorInLower()
    const { stile_l, stile_r } = frameOf(c.m, c.door).parts
    const m = lock(lock(c.m, stile_l), stile_r)
    const tall = edit(m, withNames(m, [{ op: 'set_piece_size', size: [18, 54.5, 24] }], c.ids))
    expect(hingesOf(tall, c.door).map((h) => [h.on, h.v])).toEqual([
      [stile_l, { from: 'min', dist: 3 }],
      [stile_l, { from: 'min', dist: 21 }],
      [stile_l, { from: 'max', dist: 3 }],
    ])
    const right = edit(tall, setHinged(tall, c.ffId, c.lower, 'right'))
    expect(hingesOf(right, c.door).map((h) => h.on)).toEqual(Array(3).fill(stile_r))
    // A locked stile keeps its name: the left one stays "Hinge stile" (nameOps leaves a locked part).
    expect([board(right, stile_l).name, board(right, stile_r).name]).toEqual(['Hinge stile', 'Lock stile'])
  })
})

describe('the fill hooks', () => {
  it('door, pair, fixed and drawer are registered however core is loaded', async () => {
    const kinds = ['door', 'pair', 'fixed', 'drawer'] as const
    // As the web and the server load it: from the package's index.
    vi.resetModules()
    const core = await import('../../../index.js')
    for (const kind of kinds) expect(() => core.hooksOf(kind)).not.toThrow()
    // From the kits first, the module the registry was in; from the drawers first (Task 12).
    for (const first of ['../kits.js', '../drawer.js']) {
      vi.resetModules()
      await import(first)
      const again = await import('../../../index.js')
      for (const kind of kinds) expect(() => again.hooksOf(kind), `${first}: ${kind}`).not.toThrow()
    }

    const c = b18()
    expect(setOpeningFill(c.m, c.ffId, c.upper, { kind: 'drawer' }, sources, shop, c.ids).length).toBeGreaterThan(0)
  })
})
