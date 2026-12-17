import { describe, it, expect } from 'vitest'
import {
  fitPanel,
  fmtFraction,
  frameBlock,
  jointLayout,
  machiningNotes,
  makeEmptyModel,
  removeSplit,
  seqIds,
  setSectionFill,
  shoulderNote,
  shoulderSpans,
  SHOP_DEFAULTS,
  splitSection,
} from '@tenon/core'
import type { Model } from '@tenon/core'
import { cutView, rowNameOf, shallowText } from '../model/cutView.js'
import type { CutRowView, CutView } from '../model/cutView.js'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { inT } from '../model/inches.js'
import { jointKindOps, midRailsOps, numberOps, panelOps, shapeNoteOps, speciesOps, throughOps } from '../model/doorOps.js'
import { cutOf, change, SPECIES, SWING, starter } from './fixtures.js'

const MID = 'sec_three_panel_1' // the pocket door's root section: its split is the middle rails
const MIDS = `split:${MID}` // the row of the middle rails
const PANELS = 'Panel' // the panels' row: the name their names share

// What the cut list shows for a door (digest §5): the engine's rows, in the screen's order and
// words. The three-panel door is 42 × 80 × 1 3/4, white oak, stiles 5, top rail 5, bottom rail 10,
// two 5″ middle rails, tenons 3″ × 1/2″, groove 1/2″, panels 1/2″.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const viewOf = (m: Model): CutView => cutView(m, readDoor(m), cutOf(m), SPECIES, SWING)
const rowOf = (v: CutView, key: string): CutRowView => must(v.rows.find((r) => r.key === key))

// The door with some of its numbers set, or its joints made another kind.
const withNumber = (m: Model, key: string, value: number): Model => change(m, numberOps(m, key, value))
const withKind = (m: Model, which: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), which, kind))
const withKinds = (m: Model, kinds: Record<string, JointKind>): Model =>
  ['top', 'bottom', MID].reduce((acc, w) => (kinds[w] ? withKind(acc, w, kinds[w]!) : acc), m)
const withPanel = (m: Model, patch: Parameters<typeof panelOps>[2]): Model => change(m, panelOps(m, doorOf(m), patch))

const SHALLOW = 'At its driest it sits 7/32″ into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels.'

describe('cutView: the three-panel door', () => {
  const model = starter('Three-panel door')
  const view = viewOf(model)

  it('has the five rows, in the screen’s order', () => {
    expect(view.rows.map((r) => r.key)).toEqual(['stiles', 'railTop', 'railBottom', MIDS, 'panels'])
    expect(view.rows.map((r) => r.name)).toEqual(['Left stile / Right stile', 'Top rail', 'Bottom rail', 'Lock rail / Intermediate rail', PANELS])
  })

  it('takes every size from the engine', () => {
    const sizes = view.rows.map((r) => [r.qty, r.l, r.w, r.t])
    expect(sizes).toEqual([
      [2, 80, 5, 1.75],
      [1, 38, 5, 1.75],
      [1, 38, 10, 1.75],
      [2, 38, 5, 1.75],
      [3, 32.875, 19 + 1 / 32, 0.5], // the whole fitted blank, not a strip of it
    ])
  })

  it('picks the first part of a row, and lights every board in it', () => {
    expect(view.rows.map((r) => r.partId)).toEqual(['brd_three_panel_1', 'brd_three_panel_3', 'brd_three_panel_4', 'brd_three_panel_6', 'brd_three_panel_8'])
    expect(rowOf(view, 'stiles').boardIds).toEqual(['brd_three_panel_1', 'brd_three_panel_2'])
    expect(rowOf(view, MIDS).boardIds).toEqual(['brd_three_panel_6', 'brd_three_panel_7'])
    expect(rowOf(view, 'panels').boardIds).toEqual(['brd_three_panel_8', 'brd_three_panel_9', 'brd_three_panel_10'])
    expect(rowOf(view, 'railTop').boardIds).toEqual(['brd_three_panel_3'])
  })

  it('writes the top rail’s notes', () => {
    expect(rowOf(view, 'railTop').notes).toEqual([
      '32″ between shoulders',
      'Tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long, at each end',
      'Groove 1/2″ wide, 1/2″ deep along the bottom edge',
    ])
  })

  it('writes the bottom rail’s end note for double tenons', () => {
    expect(rowOf(view, 'railBottom').notes).toEqual([
      '32″ between shoulders',
      'Two tenons each 2 3/8″ wide, 3″ long, 1/2″ thick; haunch 2 3/8″ wide; 2 3/8″ stub between, 1/2″ long, at each end',
      'Groove 1/2″ wide, 1/2″ deep along the top edge',
    ])
  })

  it('writes the middle rails’ notes: no haunch, grooved both edges', () => {
    expect(rowOf(view, MIDS).notes).toEqual([
      '32″ between shoulders',
      'Tenon 4″ wide, 3″ long, 1/2″ thick, at each end',
      'Groove 1/2″ wide, 1/2″ deep along both edges',
    ])
  })

  it('writes the stiles’ notes', () => {
    expect(rowOf(view, 'stiles').notes).toEqual([
      'Groove 1/2″ wide, 1/2″ deep on the inside edge',
      'Mortises 1/2″ wide, 3″ deep; see the stile layout below',
    ])
  })

  it('writes the panels’ notes and shows no warning at a 1/2″ groove', () => {
    const panels = rowOf(view, 'panels')
    expect(panels.notes).toEqual([
      'Glued from 4 strips, grain along the length',
      'Sized for stock cut dry, as in a heated shop in winter; allows 5/16″ for movement, flat-sawn',
      'Pin each panel at mid-height through each stile, so it stays centred and keeps 11/32″ in every groove',
    ])
    expect(view.rows.map((r) => r.warn)).toEqual([null, null, null, null, null])
  })

  it('says what the wood is and what it comes to', () => {
    expect(view.sub).toBe('White oak. Frame from 1 3/4″ stock, panels 1/2″ thick.')
    const oak = must(cutOf(model).materials.find((m) => m.species === 'spc_white_oak'))
    expect(oak.netBoardFeet).toBe(42) // the engine counts whole board feet a row
    expect(view.bfLine).toBe('About 42 board feet of white oak, before waste.')
    expect(view.swingLine).toBe("Panels allow for a 4% seasonal swing in the wood's moisture. Change it in Settings.")
  })

  it('writes a fractional board-foot figure to one decimal, and drops a trailing .0', () => {
    const cut = cutOf(model)
    const feet = (netBoardFeet: number): string =>
      cutView(model, readDoor(model), { ...cut, materials: cut.materials.map((m) => ({ ...m, netBoardFeet })) }, SPECIES, SWING).bfLine
    expect(feet(27.84)).toBe('About 27.8 board feet of white oak, before waste.')
    expect(feet(27.8)).toBe('About 27.8 board feet of white oak, before waste.')
    expect(feet(27.96)).toBe('About 28 board feet of white oak, before waste.')
    expect(feet(27.04)).toBe('About 27 board feet of white oak, before waste.')
    expect(feet(42)).toBe('About 42 board feet of white oak, before waste.')
  })

  it('follows the settings’ swing', () => {
    const v = cutView(model, readDoor(model), cutOf(model), SPECIES, 6)
    expect(v.swingLine).toBe("Panels allow for a 6% seasonal swing in the wood's moisture. Change it in Settings.")
  })
})

describe('cutView: panels near their grooves', () => {
  it('warns in the digest’s words when the groove is 3/8″ and the stock flat-sawn', () => {
    const shallow = withNumber(starter('Three-panel door'), 'groove_d', 0.375)
    expect(cutOf(shallow).warnings.map((w) => w.code)).toContain('PANEL_SHALLOW_IN_GROOVE')
    const view = viewOf(shallow)
    expect(rowOf(view, 'panels').warn).toBe(SHALLOW)
    expect(rowOf(view, 'panels').warn).not.toMatch(/sawn:|\d\.\d/)
    // …and it is the panels' row alone
    expect(view.rows.filter((r) => r.warn !== null).map((r) => r.key)).toEqual(['panels'])
  })

  it('a panel that would leave its grooves at its driest says so as the engine does, with no minus sign', () => {
    const out = withNumber(starter('Three-panel door'), 'groove_d', 0.125)
    const panel = must(out.boards.find((b) => b.id === 'brd_three_panel_8'))
    expect(fitPanel(panel, SPECIES[panel.species], SWING).bearing).toBeLessThan(0)
    const warning = cutOf(out).warnings.find((w) => w.code === 'PANEL_SHALLOW_IN_GROOVE')
    expect(warning?.msg).toMatch(/would leave its grooves by 1\/32 at its driest/)

    const warn = rowOf(viewOf(out), 'panels').warn
    expect(warn).toBe(
      'At its driest it would leave its grooves by 1/32″; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels.',
    )
    expect(warn).not.toMatch(/[−-]\s*\d/)
  })

  it('shallowText: how far the panel sits into its grooves from 0 up, how far it leaves them below 0', () => {
    expect(shallowText(7 / 32)).toBe(SHALLOW)
    expect(shallowText(0)).toBe(
      'At its driest it sits 0″ into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels.',
    )
    expect(shallowText(-1 / 16)).toBe(
      'At its driest it would leave its grooves by 1/16″; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels.',
    )
  })

  it('shows no warning when the stock is quartersawn', () => {
    const shallow = withNumber(starter('Three-panel door'), 'groove_d', 0.375)
    const quarter = withPanel(shallow, { sawn: 'quarter' })
    expect(cutOf(quarter).warnings.map((w) => w.code)).not.toContain('PANEL_SHALLOW_IN_GROOVE')
    expect(rowOf(viewOf(quarter), 'panels').warn).toBeNull()
    expect(rowOf(viewOf(quarter), 'panels').notes).toContain(
      'Sized for stock cut dry, as in a heated shop in winter; allows 3/16″ for movement, quartersawn',
    )
  })

  it('says how the stock is cut, in each of the three ways', () => {
    const says = (cut_at: 'dry' | 'mid' | 'humid'): string =>
      rowOf(viewOf(withPanel(starter('Three-panel door'), { cut_at })), 'panels').notes[1]
    expect(says('dry')).toBe('Sized for stock cut dry, as in a heated shop in winter; allows 5/16″ for movement, flat-sawn')
    expect(says('mid')).toBe('Sized for stock cut in between dry and humid; allows 5/16″ for movement, flat-sawn')
    expect(says('humid')).toBe('Sized for stock cut humid, as in a summer shop; allows 5/16″ for movement, flat-sawn')
  })

  it('asks for a rabbet when the panel is thicker than the groove', () => {
    const view = viewOf(withNumber(starter('Three-panel door'), 'panel_t', 0.75))
    expect(rowOf(view, 'panels').notes).toContain('Rabbet the front edges to a 1/2″ tongue, 5/8″ wide')
    expect(view.sub).toBe('White oak. Frame from 1 3/4″ stock, panels 3/4″ thick.')
  })

  it('asks no pin when the grain runs up and down', () => {
    const view = viewOf(starter('Shaker cabinet door'))
    expect(rowOf(view, 'panels').notes.some((n) => n.startsWith('Pin each panel'))).toBe(false)
  })
})

describe('cutView: joints other than a tenon', () => {
  it('a stub tenon adds the groove depth and says so', () => {
    const view = viewOf(withKind(starter('Three-panel door'), 'top', 'stub'))
    expect(rowOf(view, 'railTop').l).toBe(33)
    expect(rowOf(view, 'railTop').notes).toEqual([
      '32″ between shoulders',
      'Stub tenon 1/2″ long and 1/2″ thick at each end',
      'Groove 1/2″ wide, 1/2″ deep along the bottom edge',
    ])
  })

  it('a butt joint adds nothing and says it needs screws or dowels', () => {
    const view = viewOf(withKind(starter('Three-panel door'), 'top', 'butt'))
    expect(rowOf(view, 'railTop').l).toBe(32)
    expect(rowOf(view, 'railTop').notes).toEqual([
      '32″ between shoulders',
      'Square ends; a butt joint needs screws or dowels to hold',
      'Groove 1/2″ wide, 1/2″ deep along the bottom edge',
    ])
  })

  it('a loose tenon makes its own row, after the middle rails', () => {
    const model = withKind(starter('Three-panel door'), 'top', 'loose')
    const view = viewOf(model)
    expect(view.rows.map((r) => r.key)).toEqual(['stiles', 'railTop', 'railBottom', MIDS, 'loose-top', 'panels'])
    const loose = rowOf(view, 'loose-top')
    expect(loose.name).toBe('Loose tenons for the top rail')
    expect([loose.qty, loose.l, loose.w, loose.t]).toEqual([2, 5 + 15 / 16, 3.375, 0.5])
    expect(loose.partId).toBe('brd_three_panel_3')
    expect(loose.boardIds).toEqual(['brd_three_panel_3'])
    expect(loose.notes).toEqual([
      'Glued into mortises 3″ deep in the stile and the rail end',
      '1/16″ shorter than the two mortises, so it can’t bottom out',
    ])
    expect(rowOf(view, 'railTop').l).toBe(32)
    expect(rowOf(view, 'railTop').notes).toEqual([
      '32″ between shoulders',
      'Mortise each end 3″ deep for a loose tenon 3 3/8″ wide, 1/2″ thick',
      'Groove 1/2″ wide, 1/2″ deep along the bottom edge',
    ])
    expect(rowOf(view, 'stiles').notes).toContain('Mortises 1/2″ wide, 3″ deep; see the stile layout below')
  })

  it('loose tenons on rails of the same size stay one row each', () => {
    // A 5″ bottom rail makes its loose tenon the same size as the top rail's: the engine
    // counts them as one row, the screen still names each rail's.
    let model = withNumber(starter('Three-panel door'), 'bottom_rail_w', 5)
    model = withKinds(model, { top: 'loose', bottom: 'loose' })
    const rows = cutOf(model).rows.filter((r) => r.notes[0]?.startsWith('loose tenon:'))
    expect(rows).toHaveLength(1) // the case this test is about
    const view = viewOf(model)
    expect(view.rows.map((r) => r.key)).toEqual(['stiles', 'railTop', 'railBottom', MIDS, 'loose-top', 'loose-bottom', 'panels'])
    expect(rowOf(view, 'loose-top').qty).toBe(2)
    expect(rowOf(view, 'loose-bottom').qty).toBe(2)
    expect(rowOf(view, 'loose-top').boardIds).toEqual(['brd_three_panel_3'])
    expect(rowOf(view, 'loose-bottom').boardIds).toEqual(['brd_three_panel_4'])
    expect(rowOf(view, 'loose-bottom').name).toBe('Loose tenons for the bottom rail')
  })

  it('a through tenon runs the stile’s width, and its mortises go through', () => {
    const base = starter('Three-panel door')
    const model = change(base, throughOps(base, doorOf(base), true))
    const view = viewOf(model)
    expect(rowOf(view, 'railTop').l).toBe(42)
    expect(rowOf(view, 'railTop').notes).toEqual([
      '32″ between shoulders',
      'Tenon 3 3/8″ wide, 5″ long (through), 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long, at each end',
      'Groove 1/2″ wide, 1/2″ deep along the bottom edge',
    ])
    expect(rowOf(view, 'stiles').notes).toContain('Mortises 1/2″ wide, through; see the stile layout below')
  })

  it('no mortises are noted when every rail is a stub tenon or butt joint', () => {
    const model = withKinds(starter('Three-panel door'), { top: 'stub', bottom: 'butt', [MID]: 'stub' })
    expect(rowOf(viewOf(model), 'stiles').notes).toEqual(['Groove 1/2″ wide, 1/2″ deep on the inside edge'])
  })
})

describe('cutView: a haunch with no groove to say how long it is', () => {
  // The stiles lose their groove, so the haunch has no depth the model gives: the notes leave
  // its length out rather than make one up. Both stiles: each end of a rail is said from its own
  // joint, so a groove left in one stile would give that end its length (R64).
  const base = starter('Three-panel door')
  const STILES = ['brd_three_panel_1', 'brd_three_panel_2']
  const bare: Model = { ...base, boards: base.boards.map((b) => (STILES.includes(b.id) ? { ...b, edge_grooves: [] } : b)) }
  const view = viewOf(bare)

  it('says the haunch is there but not how long', () => {
    expect(rowOf(view, 'railTop').notes[1]).toBe('Tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, at each end')
    expect(rowOf(view, 'railBottom').notes[1]).toBe(
      'Two tenons each 2 3/8″ wide, 3″ long, 1/2″ thick; haunch 2 3/8″ wide; 2 3/8″ stub between, at each end',
    )
  })

  it('the joint’s own haunch depth is still used', () => {
    const joints = bare.joints.map((j) =>
      j.type === 'mortise_tenon' && ['jnt_three_panel_1', 'jnt_three_panel_2'].includes(j.id) ? { ...j, params: { ...j.params, haunch_depth: 3 / 8 } } : j,
    )
    const deep = viewOf({ ...bare, joints })
    expect(rowOf(deep, 'railTop').notes[1]).toBe('Tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, 3/8″ long, at each end')
  })
})

describe('cutView: shaped later', () => {
  it('writes a part’s note last, on the row that holds the part', () => {
    const base = starter('Three-panel door')
    const door = doorOf(base)
    let model = change(base, shapeNoteOps(door, 'brd_three_panel_3', 'Arch the top edge'))
    model = change(model, shapeNoteOps(door, 'brd_three_panel_2', 'Ogee the foot')) // an edit of the mirror goes to the left stile
    model = change(model, shapeNoteOps(door, 'brd_three_panel_10', 'Raise the field')) // one panel of the three
    const view = viewOf(model)
    expect(rowOf(view, 'railTop').notes.at(-1)).toBe('Shaped later: Arch the top edge')
    expect(rowOf(view, 'stiles').notes.at(-1)).toBe('Shaped later: Ogee the foot')
    expect(rowOf(view, 'panels').notes.at(-1)).toBe('Shaped later: Raise the field')
    expect(rowOf(view, 'railBottom').notes.some((n) => n.startsWith('Shaped later'))).toBe(false)
  })
})

describe('cutView: the Shaker door and the wood', () => {
  it('reads the Shaker cabinet door', () => {
    const view = viewOf(starter('Shaker cabinet door'))
    expect(view.rows.map((r) => r.key)).toEqual(['stiles', 'railTop', 'railBottom', 'panels'])
    expect(view.rows.map((r) => r.name)).toEqual(['Left stile / Right stile', 'Top rail', 'Bottom rail', 'Panel']) // one panel, glued from 2 strips
    expect(rowOf(view, 'railTop').l).toBe(11.25)
    expect(rowOf(view, 'panels').qty).toBe(1)
    expect([rowOf(view, 'panels').l, rowOf(view, 'panels').w]).toEqual([25.625, 11.125])
    expect(view.sub).toBe('Black cherry. Frame from 3/4″ stock, panels 1/4″ thick.')
    expect(rowOf(view, 'railTop').notes[1]).toBe('Stub tenon 3/8″ long and 1/4″ thick at each end')
    expect(rowOf(view, 'stiles').notes).toEqual(['Groove 1/4″ wide, 3/8″ deep on the inside edge'])
  })

  it('names the wood from the species table, in the case the line needs', () => {
    const base = starter('Three-panel door')
    const cherry = change(base, speciesOps(base, 'spc_black_cherry'))
    const view = viewOf(cherry)
    expect(view.sub).toBe('Black cherry. Frame from 1 3/4″ stock, panels 1/2″ thick.')
    expect(view.bfLine).toMatch(/board feet of black cherry, before waste\.$/)
  })

  it('with one middle rail the row is that rail, and two panels', () => {
    const three = starter('Three-panel door')
    const base = change(three, midRailsOps(three, 1, SHOP_DEFAULTS, seqIds('t')))
    expect(rowOf(viewOf(base), MIDS).name).toBe('Intermediate rail')
    expect(rowOf(viewOf(base), MIDS).qty).toBe(1)
    expect(rowOf(viewOf(base), 'panels').qty).toBe(2)
    expect(rowOf(viewOf(base), 'panels').name).toBe('Panel')
  })
})

describe('cutView: row names, from the parts’ names', () => {
  it('identical names: the name once, the count says how many', () => {
    expect(rowNameOf(['Mullion', 'Mullion', 'Mullion'])).toBe('Mullion')
    const shaker = starter('Shaker cabinet door')
    const block = must(frameBlock(shaker))
    const model = change(shaker, splitSection(shaker, block.id, block.root.id, 'mullions', 3, SHOP_DEFAULTS, seqIds('t')))
    const row = must(viewOf(model).rows.find((r) => r.boardIds.includes('brd_t_1')))
    expect([row.name, row.qty]).toEqual(['Mullion', 3])
  })

  it('names that differ only in their section words: the name they share', () => {
    expect(rowNameOf(['Panel, bottom section', 'Panel, middle section', 'Panel, top section'])).toBe('Panel')
    expect(rowNameOf(['Panel', 'Panel, top section'])).toBe('Panel')
    expect(rowOf(viewOf(starter('Three-panel door')), 'panels').name).toBe('Panel')
  })

  it('different names: each once, joined with " / "', () => {
    expect(rowNameOf(['Left stile', 'Right stile', 'Left stile'])).toBe('Left stile / Right stile')
    expect(rowNameOf(['Middle rail 1, left section', 'Middle rail 2, left section'])).toBe('Middle rail 1, left section / Middle rail 2, left section')
    const view = viewOf(starter('Three-panel door'))
    expect(rowOf(view, 'stiles').name).toBe('Left stile / Right stile')
    expect(rowOf(view, MIDS).name).toBe('Lock rail / Intermediate rail')
  })

  it('numbered names read in number order, whatever order the boards are in (R56e)', () => {
    expect(rowNameOf(['Intermediate rail 3', 'Intermediate rail 2', 'Intermediate rail 1'])).toBe(
      'Intermediate rail 1 / Intermediate rail 2 / Intermediate rail 3',
    )
    expect(rowNameOf(['Middle rail 2, left section', 'Middle rail 1, left section'])).toBe('Middle rail 1, left section / Middle rail 2, left section')
    expect(rowNameOf(['Lock rail', 'Intermediate rail 2', 'Intermediate rail 10', 'Intermediate rail 1'])).toBe(
      'Lock rail / Intermediate rail 1 / Intermediate rail 2 / Intermediate rail 10', // by number, not by letter; the other names keep their place
    )
    expect(rowNameOf(['Right stile', 'Left stile'])).toBe('Right stile / Left stile') // nothing numbered: the order it came in
  })
})

describe('cutView: the slab door', () => {
  const model = starter('Slab door')
  const view = viewOf(model)

  it('is one row, the whole door', () => {
    expect(view.rows.map((r) => r.key)).toEqual(['slab'])
    const door = view.rows[0]
    expect(door.name).toBe('Door')
    expect([door.qty, door.l, door.w, door.t]).toEqual([1, 30, 15, 0.75])
    expect(door.notes).toEqual(['Glued from 3 strips'])
    expect(door.partId).toBe('brd_slab_1')
    expect(door.boardIds).toEqual(['brd_slab_1'])
    expect(door.warn).toBeNull()
  })

  it('says the wood and the thickness', () => {
    expect(view.sub).toBe('Black cherry, 3/4″ thick.')
    expect(view.bfLine).toBe('About 4 board feet of black cherry, before waste.')
  })
})

describe('cutView: a model that is not a door', () => {
  it('shows the engine’s rows in the engine’s order, named after their first board, with its notes', () => {
    const model = starter('Three-panel door')
    const cut = cutOf(model)
    const view = cutView(model, null, cut, SPECIES, SWING)
    expect(view.rows).toHaveLength(cut.rows.length)
    const names = (ids: string[]): string => must(model.boards.find((b) => b.id === ids[0])).name
    expect(view.rows.map((r) => r.name)).toEqual(cut.rows.map((r) => names(r.boardIds)))
    expect(view.rows.map((r) => r.notes)).toEqual(cut.rows.map((r) => r.notes))
    expect(view.rows.map((r) => [r.qty, r.l, r.w, r.t])).toEqual(cut.rows.map((r) => [r.qty, r.finished.l, r.finished.w, r.finished.t]))
    expect(view.rows.map((r) => r.boardIds)).toEqual(cut.rows.map((r) => r.boardIds))
    expect(view.rows.map((r) => r.partId)).toEqual(cut.rows.map((r) => r.boardIds[0]))
    expect(new Set(view.rows.map((r) => r.key)).size).toBe(view.rows.length)
  })

  it('names the wood without a frame', () => {
    const model = starter('Three-panel door')
    const view = cutView(model, null, cutOf(model), SPECIES, SWING)
    expect(view.sub).toBe('White oak.')
    expect(view.bfLine).toBe('About 42 board feet of white oak, before waste.')
  })

  it('shows the panel warning in the digest’s words here too', () => {
    const model = withNumber(starter('Three-panel door'), 'groove_d', 0.375)
    const view = cutView(model, null, cutOf(model), SPECIES, SWING)
    expect(view.rows.filter((r) => r.warn !== null).map((r) => r.warn)).toEqual([SHALLOW])
  })

  it('an empty model has no rows and no board feet', () => {
    const model = makeEmptyModel('mdl_empty', 'Nothing yet')
    const view = cutView(model, null, cutOf(model), SPECIES, SWING)
    expect(view.rows).toEqual([])
    expect(view.sub).toBe('')
    expect(view.bfLine).toBe('')
  })

  it('a loose tenon row is named after the board it joins', () => {
    const model = withKind(starter('Three-panel door'), 'top', 'loose')
    const view = cutView(model, null, cutOf(model), SPECIES, SWING)
    const loose = must(view.rows.find((r) => r.name.startsWith('Loose tenons')))
    expect(loose.name).toBe('Loose tenons for the top rail')
    expect(new Set(view.rows.map((r) => r.key)).size).toBe(view.rows.length)
  })
})

// Glass (build 1, door layouts, Task 17; door design §5.5): a pane is bought, not milled. Its rows are
// their own group, after the wood, and add no board feet; its stops are wood like any other part.
describe('cutView: glass', () => {
  const shaker = starter('Shaker cabinet door')
  const glassed = (held: 'rout_after' | 'rabbet_first' | 'in_groove') =>
    change(shaker, setSectionFill(shaker, 'blk_shaker_1', 'sec_shaker_1', { kind: 'glass', held }, SHOP_DEFAULTS, seqIds('g')))
  const rowsIn = (v: CutView, group: CutRowView['group']) => v.rows.filter((r) => r.group === group)

  it('puts the pane in the Glass group, last, at the size the engine gives, with its thickness in words', () => {
    const model = glassed('rout_after')
    const view = viewOf(model)
    const [pane] = rowsIn(view, 'glass')
    expect(rowsIn(view, 'glass')).toHaveLength(1)
    expect(view.rows[view.rows.length - 1]).toBe(pane)
    expect([pane.name, pane.qty, pane.l, pane.w, pane.t]).toEqual(['Glass', 1, 25.625, 11.125, 0.125])
    expect(pane.notes[0]).toBe('1/8″ glass')
    expect(pane.boardIds).toEqual([pane.partId])
    expect(model.boards.find((b) => b.id === pane.partId)?.kind).toBe('glass')
    expect(rowsIn(view, 'wood').some((r) => r.boardIds.includes(pane.partId))).toBe(false)
    expect(new Set(view.rows.map((r) => r.key)).size).toBe(view.rows.length)
  })

  it('lists the four stops as wood, two rows of two, with the engine’s mitre note', () => {
    const view = viewOf(glassed('rout_after'))
    const stops = rowsIn(view, 'wood').filter((r) => r.name === 'Glass stop')
    expect(stops.map((r) => r.qty)).toEqual([2, 2])
    expect(stops.every((r) => r.notes.includes('Mitre the corners to fit.'))).toBe(true)
  })

  it('adds no board feet, and names no wood of its own', () => {
    const plain = viewOf(shaker)
    const view = viewOf(glassed('in_groove')) // no stops: the wood is the same but for the panel
    const cut = cutOf(glassed('in_groove'))
    expect(cut.rows.filter((r) => r.kind === 'glass').every((r) => r.boardFeet === 0)).toBe(true)
    const solid = cut.materials.filter((m) => m.kind === 'solid').reduce((n, m) => n + m.netBoardFeet, 0)
    expect(view.bfLine).toBe(`About ${Number(solid.toFixed(1))} board feet of black cherry, before waste.`)
    expect(view.sub).toBe('Black cherry. Frame from 3/4″ stock.')
    expect(plain.sub).toContain('Black cherry.')
  })

  it('rabbet first: the rails say their length on the back too, and every part round the glass says the rabbet', () => {
    const view = viewOf(glassed('rabbet_first'))
    const top = rowOf(view, 'railTop')
    expect(top.notes).toContain('10 1/2″ between shoulders, 11 1/4″ on the back')
    expect(top.notes).toContain('Rabbet 3/8″ × 1/2″ on the back before glue-up; long-and-short shoulders.')
    expect(rowOf(view, 'railBottom').notes).toContain('10 1/2″ between shoulders, 11 1/4″ on the back')
    expect(rowOf(view, 'stiles').notes).toContain('Rabbet 3/8″ × 1/2″ on the back before glue-up; long-and-short shoulders.')
  })

  it('rails whose ends differ say the two lengths core has, not a doubled end (R53)', () => {
    const base = glassed('rabbet_first')
    const top = must(frameBlock(base)).parts.rail_top
    // One end of the top rail is a 3/8 stub stepping 3/8 on the back (as built); make the other a 1/2 tenon stepping
    // 1/8 on the front: different depths, different faces.
    const [, other] = base.joints.filter((j) => j.b === top)
    const model: Model = {
      ...base,
      joints: base.joints.map((j) => (j.id === other.id ? ({ ...j, params: { ...j.params, stub: false, depth: 0.5, step: 0.125, step_face: 'front' } } as typeof j) : j)),
    }
    const span = must(shoulderSpans(model).get(top))
    expect(span.back - span.front).toBeCloseTo(0.25, 9) // 3/8 on the back less 1/8 on the front
    // The screen's row says core's two numbers in its own units...
    const notes = rowOf(viewOf(model), 'railTop').notes
    expect(notes).toContain(shoulderNote(span, inT))
    expect(notes).toContain('10 1/2″ between shoulders, 10 3/4″ on the back')
    // ...and they are the numbers of the cut list's note, whatever the units.
    expect(machiningNotes(model).get(top)).toContain(shoulderNote(span, (n) => fmtFraction(n, 16)))
    expect(machiningNotes(model).get(top)).toContain('10-1/2 between shoulders, 10-3/4 on the back')
  })

  it('every rabbet note reads in the screen’s units: inches with the ″ mark, none of the engine’s bare fractions', () => {
    for (const held of ['rabbet_first', 'rout_after'] as const) {
      const view = viewOf(glassed(held))
      const rabbets = view.rows.flatMap((r) => r.notes).filter((n) => n.startsWith('Rabbet'))
      expect(rabbets.length).toBeGreaterThan(0)
      for (const n of rabbets) expect(n).toMatch(/^Rabbet 3\/8″ × 1\/2″ on the back/)
    }
  })

  it('a middle rail between two panes carries the rabbet twice, as the cut list counts a repeat', () => {
    const one = change(shaker, splitSection(shaker, 'blk_shaker_1', 'sec_shaker_1', 'rails', 1, SHOP_DEFAULTS, seqIds('m')))
    const block = must(frameBlock(one))
    const [lower, upper] = must(block.root.split).sections
    const both = [lower, upper].reduce(
      (m, s) => change(m, setSectionFill(m, block.id, s.id, { kind: 'glass', held: 'rout_after' }, SHOP_DEFAULTS, seqIds(`p${s.id}`))),
      one,
    )
    const mid = must(viewOf(both).rows.find((r) => r.key.startsWith('split:')))
    expect(mid.notes.filter((n) => n.startsWith('Rabbet'))).toEqual([
      'Rabbet 3/8″ × 1/2″ on the back, routed after glue-up inside the glass opening; square the corners by hand. ×2',
    ])
    // The engine's cut list counts it the same way, in its own fractions.
    const engine = cutOf(both).rows.find((r) => r.boardIds.includes(mid.partId))!
    expect(engine.notes.filter((n) => n.startsWith('Rabbet'))).toEqual([
      'Rabbet 3/8 × 1/2 on the back, routed after glue-up inside the glass opening; square the corners by hand. ×2',
    ])
  })

  it('groove then rout: square shoulders, and the rabbet is routed after glue-up', () => {
    const top = rowOf(viewOf(glassed('rout_after')), 'railTop')
    expect(top.notes).toContain('10 1/2″ between shoulders')
    expect(top.notes.some((n) => n.includes('between shoulders,'))).toBe(false) // square shoulders: the one length
    expect(top.notes).toContain('Rabbet 3/8″ × 1/2″ on the back, routed after glue-up inside the glass opening; square the corners by hand.')
  })

  it('in the groove: no rabbet note, no stops', () => {
    const view = viewOf(glassed('in_groove'))
    expect(view.rows.flatMap((r) => r.notes).some((n) => n.startsWith('Rabbet'))).toBe(false)
    expect(view.rows.some((r) => r.name === 'Glass stop')).toBe(false)
    expect(rowsIn(view, 'glass')).toHaveLength(1)
  })

  it('rails of one split that don’t all touch the glass stay in rows of their own', () => {
    // Three stacked sections: panel, panel, glass (rabbet first). Only the upper rail steps.
    const one = change(shaker, splitSection(shaker, 'blk_shaker_1', 'sec_shaker_1', 'rails', 2, SHOP_DEFAULTS, seqIds('r')))
    const block = must(frameBlock(one))
    const top = must(block.root.split).sections[2]
    const model = change(one, setSectionFill(one, block.id, top.id, { kind: 'glass', held: 'rabbet_first' }, SHOP_DEFAULTS, seqIds('t')))
    const view = viewOf(model)
    const rails = view.rows.filter((r) => r.key.startsWith('split:'))
    expect(rails.map((r) => r.qty)).toEqual([1, 1])
    expect(rails.map((r) => r.notes.some((n) => n.endsWith('on the back')))).toEqual([false, true])
  })

  it('any model: a glass board is in the Glass group too, last, and the wood line names only the wood', () => {
    const plank = (kind: 'board' | 'glass', id: string, species: string) => ({
      op: 'add_board',
      board: { id, name: id, kind, dims: { l: 24, w: 5.5, t: kind === 'glass' ? 0.125 : 0.75 }, species, transform: { pos: [0, 0, 0], rot: [0, 0, 0] } },
    })
    const model: Model = {
      ...change(makeEmptyModel('mdl_pane', 'A pane'), [plank('glass', 'brd_pane', 'spc_black_cherry'), plank('board', 'brd_plank', 'spc_white_oak')]),
      doc_version: 1,
    }
    const view = cutView(model, null, cutOf(model), SPECIES, SWING)
    expect(view.rows.map((r) => [r.name, r.group])).toEqual([['brd_plank', 'wood'], ['brd_pane', 'glass']])
    expect(view.rows[1].notes[0]).toBe('1/8″ glass')
    expect(view.sub).toBe('White oak.')
    expect(view.bfLine).toBe('About 1 board feet of white oak, before waste.')
  })

  it('a door with no glass has only wood rows', () => {
    expect(viewOf(shaker).rows.every((r) => r.group === 'wood')).toBe(true)
    expect(viewOf(starter('Three-panel door')).rows.every((r) => r.group === 'wood')).toBe(true)
  })
})

// Final review C1 (R64): every end of a rail or a mullion is laid out from its own joint, and a part
// that tenons go into is mortised for them. Layout A on the pocket door (its middle rails taken out,
// one mullion), then a rail in each column: each rail goes from a stile (the door's 3″ tenon) into
// the mullion (the split's 2 3/8″ divider tenon). The numbers are core's: jointLayout's, which the
// engine's own cut-list notes say in its fractions.
describe('cutView: each end of a rail from its own joint, and the mortises a part takes (C1, R64)', () => {
  const BLOCK = 'blk_three_panel_1'
  const pocket = starter('Three-panel door')
  const ids = seqIds('c1')
  const one = change(pocket, removeSplit(pocket, BLOCK, MID))
  const mulled = change(one, splitSection(one, BLOCK, MID, 'mullions', 1, SHOP_DEFAULTS, ids)) // layout A
  const columns = (m: Model): string[] => must(must(frameBlock(m)).root.split).sections.map((s) => s.id)
  const railIn = (m: Model, k: number, shop = SHOP_DEFAULTS): Model => change(m, splitSection(m, BLOCK, columns(m)[k], 'rails', 1, shop, ids))
  const both = railIn(railIn(mulled, 0), 1)
  const door = doorOf(both)
  const [leftKey, rightKey] = columns(both)
  const idsOf = (m: Model, key: string): string[] => must(doorOf(m).groups.find((g) => g.key === key)).ids
  const [leftRail] = idsOf(both, leftKey)
  const [rightRail] = idsOf(both, rightKey)
  const [mullion] = idsOf(both, MID)
  const view = viewOf(both)
  const rowWith = (v: CutView, id: string): CutRowView => must(v.rows.find((r) => r.boardIds.includes(id) && !r.key.startsWith('loose')))
  // Core's layout of the joint where `b`'s end goes into `a`.
  const layOf = (m: Model, a: string, b: string) => {
    const board = (id: string) => must(m.boards.find((x) => x.id === id))
    const joint = must(m.joints.find((j) => j.a === a && j.b === b))
    if (joint.type !== 'mortise_tenon') throw new Error('not a mortise and tenon')
    return must(jointLayout(board(a), board(b), joint.params))
  }

  it('a rail from a stile into the mullion says each end, named by the part it goes into, at core’s two lengths', () => {
    expect([layOf(both, must(door.stileL), leftRail).depth, layOf(both, mullion, leftRail).depth]).toEqual([3, 2.375])
    expect(rowWith(view, leftRail).notes).toEqual([
      '13 1/2″ between shoulders',
      'At the stile end, tenon 4″ wide, 3″ long, 1/2″ thick; at the mullion end, tenon 4″ wide, 2 3/8″ long, 1/2″ thick',
      'Groove 1/2″ wide, 1/2″ deep along both edges',
    ])
    // the right column's rail goes into the mullion at its left end, and the stile at its right
    expect(rowWith(view, rightRail).notes[1]).toBe(
      'At the mullion end, tenon 4″ wide, 2 3/8″ long, 1/2″ thick; at the stile end, tenon 4″ wide, 3″ long, 1/2″ thick',
    )
    // the engine's cut list has the same two tenons and the same length between them
    expect(machiningNotes(both).get(leftRail)).toEqual(expect.arrayContaining(['tenon 1/2 × 4 × 3', 'tenon 1/2 × 4 × 2-3/8', '13-1/2 between shoulders']))
  })

  it('the mullion is mortised for the two rails, and the top and bottom rails for the mullion, at core’s depth', () => {
    expect(rowWith(view, mullion).notes).toEqual([
      '65″ between shoulders',
      'Tenon 4″ wide, 2 3/8″ long, 1/2″ thick, at each end',
      'Groove 1/2″ wide, 1/2″ deep along both edges',
      'Mortises 1/2″ wide, 2 3/8″ deep; see the mullion layout below',
    ])
    expect(machiningNotes(both).get(mullion)).toContain('mortise 1/2 × 4, 2-3/8 deep ×2')
    for (const key of ['railTop', 'railBottom']) {
      expect(rowOf(view, key).notes).toContain('Mortise 1/2″ wide, 2 3/8″ deep; see the rail layout below')
      expect(machiningNotes(both).get(rowOf(view, key).partId)).toContain('mortise 1/2 × 4, 2-3/8 deep')
    }
    // the stiles take only the door's tenons
    expect(rowOf(view, 'stiles').notes).toEqual([
      'Groove 1/2″ wide, 1/2″ deep on the inside edge',
      'Mortises 1/2″ wide, 3″ deep; see the stile layout below',
    ])
  })

  it('each stile is mortised for the tenons that go into it: one with a shorter tenon is a row of its own (R67)', () => {
    // the left column's rail goes 2 1/2″ into the left stile, its own length, not the door's
    const joint = must(both.joints.find((j) => j.a === door.stileL && j.b === leftRail))
    const short = change(both, [
      { op: 'set_links', target: joint.id, links: { 'params.depth': null } },
      { op: 'update_joint', id: joint.id, patch: { params: { depth: 2.5 } } },
    ])
    expect(layOf(short, must(door.stileL), leftRail).depth).toBe(2.5)
    const v = viewOf(short)
    const stileRows = v.rows.filter((r) => r.boardIds.some((id) => id === door.stileL || id === door.stileR))
    expect(stileRows.map((r) => [r.boardIds, r.qty])).toEqual([[[door.stileL], 1], [[door.stileR], 1]])
    expect(stileRows[0].notes).toContain('Mortises 1/2″ wide, 3″ deep and 1/2″ wide, 2 1/2″ deep; see the stile layout below')
    expect(stileRows[1].notes).toContain('Mortises 1/2″ wide, 3″ deep; see the stile layout below')
  })

  it('a middle rail a mullion goes into is mortised for it, and leaves the row of the one that is not', () => {
    const top = change(pocket, splitSection(pocket, BLOCK, 'sec_three_panel_4', 'mullions', 1, SHOP_DEFAULTS, seqIds('m')))
    const v = viewOf(top)
    const lock = rowWith(v, 'brd_three_panel_6')
    const inter = rowWith(v, 'brd_three_panel_7')
    expect([lock.name, lock.qty, inter.name, inter.qty]).toEqual(['Lock rail', 1, 'Intermediate rail', 1])
    expect(lock.notes.some((n) => n.startsWith('Mortise'))).toBe(false)
    expect(inter.notes).toContain('Mortise 1/2″ wide, 2 3/8″ deep; see the rail layout below')
    expect(machiningNotes(top).get('brd_three_panel_7')).toContain('mortise 1/2 × 4, 2-3/8 deep')
  })

  it('a wide rail is doubled only into the stile: two tenons at the stile end, one at the mullion end', () => {
    const shop = { ...SHOP_DEFAULTS, joints: { ...SHOP_DEFAULTS.joints, double_tenon_over: 4 } } // the 5″ rail is wide
    const wide = railIn(mulled, 0, shop)
    const [rail] = idsOf(wide, columns(wide)[0])
    const [post] = idsOf(wide, MID)
    const atStile = layOf(wide, must(doorOf(wide).stileL), rail)
    const atMullion = layOf(wide, post, rail)
    expect([atStile.tenonBands.length, atMullion.tenonBands.length]).toEqual([2, 1])
    expect(inT(atStile.tenonBands[0][1] - atStile.tenonBands[0][0])).toBe('1 11/32″')
    expect(rowWith(viewOf(wide), rail).notes[1]).toBe(
      'At the stile end, two tenons each 1 11/32″ wide, 3″ long, 1/2″ thick; at the mullion end, tenon 4″ wide, 2 3/8″ long, 1/2″ thick',
    )
    expect(machiningNotes(wide).get(rail)).toEqual(expect.arrayContaining(['tenon 1/2 × 1-5/16 × 3 ×2', 'tenon 1/2 × 4 × 2-3/8']))
  })

  it('loose tenons: a row for each length, each glued into what its ends go into, counted end by end', () => {
    const loose = withKind(both, leftKey, 'loose')
    const v = viewOf(loose)
    expect(
      v.rows.filter((r) => r.key.startsWith(`loose-${leftKey}`)).map((r) => [r.name, r.qty, r.l, r.notes[0]]),
    ).toEqual([
      ['Loose tenons for the intermediate rail, left section', 1, 5.9375, 'Glued into mortises 3″ deep in the stile and the rail end'],
      ['Loose tenons for the intermediate rail, left section', 1, 4.6875, 'Glued into mortises 2 3/8″ deep in the mullion and the rail end'],
    ])
    expect(rowWith(v, leftRail).notes[1]).toBe(
      'At the stile end, mortise 3″ deep for a loose tenon 4″ wide, 1/2″ thick; at the mullion end, mortise 2 3/8″ deep for a loose tenon 4″ wide, 1/2″ thick',
    )
    // the engine's own rows: one tenon of each length
    const engine = cutOf(loose).rows.filter((r) => r.notes[0]?.startsWith('loose tenon:') && r.boardIds.includes(leftRail))
    expect(engine.map((r) => [r.qty, r.finished.l])).toEqual([
      [1, 5.9375],
      [1, 4.6875],
    ])
  })

  it('loose tenons of one length from two splits are counted by the ends each has, not shared out by boards', () => {
    // The left column's rail and the mullion both loose: the mullion's two ends and the rail's mullion end
    // are all 2 3/8″ deep, so the engine has them in one row of three.
    const loose = withKind(withKind(both, leftKey, 'loose'), MID, 'loose')
    const short = must(cutOf(loose).rows.find((r) => r.notes[0]?.startsWith('loose tenon:') && r.finished.l === 4.6875))
    expect(short.qty).toBe(3)
    const v = viewOf(loose)
    expect(must(v.rows.find((r) => r.key === `loose-${MID}`)).qty).toBe(2)
    expect(v.rows.filter((r) => r.key.startsWith(`loose-${leftKey}`)).map((r) => r.qty)).toEqual([1, 1])
  })

  it('a loose mullion’s tenons are glued into the rails and the mullion’s ends, not a stile (R66 minor 2)', () => {
    const loose = withKind(mulled, MID, 'loose')
    expect(must(viewOf(loose).rows.find((r) => r.key === `loose-${MID}`)).notes).toEqual([
      'Glued into mortises 2 3/8″ deep in the rail and the mullion end',
      '1/16″ shorter than the two mortises, so it can’t bottom out',
    ])
  })

  it('a rail whose two ends go into stiles but differ is said end by end, by its sides', () => {
    const top = 'brd_three_panel_3'
    const right = must(doorOf(pocket).stileR)
    const model: Model = {
      ...pocket,
      joints: pocket.joints.map((j) => (j.b === top && j.a === right ? ({ ...j, params: { ...j.params, depth: 2 } } as typeof j) : j)),
    }
    expect(rowOf(viewOf(model), 'railTop').notes[1]).toBe(
      'At the left end, tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long; ' +
        'at the right end, tenon 3 3/8″ wide, 2″ long, 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long',
    )
  })
})
