import { describe, it, expect } from 'vitest'
import { render, within } from '@testing-library/react'
import type { CutlistResult } from '@tenon/core'
import { cabinet, cutOf } from '../designer/__tests__/fixtures.js'
import { CutlistTable } from './CutlistTable.js'

type Row = CutlistResult['rows'][number]

// A cut list of these rows alone, as the engine gives one for a piece of one block or none: no
// groups by block to show, no hardware.
const resultOf = (rows: Row[]): CutlistResult => ({ rows, materials: [], totalCost: 0, warnings: [], groups: [], hardware: [], hardwareCost: 0 })

const OAK: Row = {
  qty: 4,
  finished: { l: 24, w: 3, t: 0.75 },
  rough: { l: 25, w: 3.25, t: 1 },
  thicknessLabel: '4/4',
  species: 'spc_red_oak',
  speciesName: 'Red Oak',
  kind: 'solid',
  boardFeet: 3,
  areaFt2: 0,
  notes: ['tenon 1/4 × 2-1/4 × 1-1/2'],
  boardIds: ['brd_1'],
}
const PANE: Row = {
  qty: 1,
  finished: { l: 25.625, w: 11.125, t: 0.125 },
  rough: { l: 25.625, w: 11.125, t: 0.125 },
  thicknessLabel: '1/8 glass', // the engine's; the table says it with the inch mark
  species: 'spc_red_oak',
  speciesName: 'Glass',
  kind: 'glass',
  boardFeet: 0,
  areaFt2: 0,
  notes: ['The groove is wider than the glass: bed it in glazing silicone.'],
  boardIds: ['brd_pane'],
}

// The classic designer's cut list table (R52): the glass is its own group under the wood.
describe('CutlistTable', () => {
  const rowsOf = (container: HTMLElement) => [...container.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent))

  it('puts the glass under its own "Glass" heading after the wood, whatever order the rows come in', () => {
    const { container } = render(<CutlistTable cut={resultOf([PANE, OAK])} precision={16} />)
    const bodies = container.querySelectorAll('tbody')
    expect(bodies).toHaveLength(2) // the wood, then the glass group
    expect(within(bodies[0] as HTMLElement).queryByText('Glass')).toBeNull()
    expect(within(bodies[0] as HTMLElement).getByText('Red Oak')).toBeTruthy()
    const heading = within(bodies[1] as HTMLElement).getByRole('rowheader', { name: 'Glass' })
    expect(heading.getAttribute('scope')).toBe('rowgroup')
    expect(heading.getAttribute('colspan')).toBe('4') // across the table's four columns
    // The heading is the glass group's first row; the pane follows it.
    expect(bodies[1].querySelector('tr')?.contains(heading)).toBe(true)
    expect(bodies[1].querySelectorAll('tr')).toHaveLength(2)
  })

  it('the pane has its size and "1/8″ glass", no board feet, and the wood keeps them', () => {
    const { container } = render(<CutlistTable cut={resultOf([OAK, PANE])} precision={16} />)
    const rows = rowsOf(container)
    expect(rows[0]).toEqual(['4', '24 × 3 × 3/4Red Oaktenon 1/4 × 2-1/4 × 1-1/2', '4/4', '3'])
    expect(rows[1]).toEqual(['Glass']) // the group's heading
    expect(rows[2]).toEqual(['1', '25-5/8 × 11-1/8 × 1/8GlassThe groove is wider than the glass: bed it in glazing silicone.', '1/8″ glass', ''])
  })

  it('no Glass group, and one body, when there is no glass', () => {
    const { container, queryByText } = render(<CutlistTable cut={resultOf([OAK])} precision={16} />)
    expect(container.querySelectorAll('tbody')).toHaveLength(1)
    expect(queryByText('Glass')).toBeNull()
  })

  // The classic designer's cut list shows the same groups as the new one (cabinets design §5.8): the
  // 18″ base cabinet (a drawer over a door) by block, then what each block needs said, then the
  // hardware with its count and cost, all the engine's.
  it('the classic cut list groups a cabinet by block, with Hardware', () => {
    const { container } = render(<CutlistTable cut={cutOf(cabinet('base_drawer_door'))} precision={16} />)
    const [table, hardware] = [...container.querySelectorAll('table')]
    const heads = [...table.querySelectorAll('th[scope="rowgroup"]')]
    expect(heads.map((h) => h.textContent)).toEqual(['Case', 'Base', 'Face frame', 'Door, lower', 'Drawer, upper'])
    expect(heads.every((h) => h.getAttribute('colspan') === '4')).toBe(true)
    // each group is a body of its own, its heading first, then its rows as the engine gives them
    const bodies = [...table.querySelectorAll('tbody')]
    expect(bodies).toHaveLength(5)
    expect(rowsOf(bodies[0] as HTMLElement)).toEqual([
      ['Case'],
      ['2', '30-1/2 × 23-1/4 × 3/4spc_bb_ply_34dado 3/4 × 1/4 ×3; rabbet 1/4 × 3/8; screw ×2', 'sheet', '9.85 ft²'],
      ['1', '16-1/2 × 23 × 3/4spc_bb_ply_34', 'sheet', '2.64 ft²'],
      ['2', '16-1/2 × 3-1/2 × 3/4spc_bb_ply_34', 'sheet', '0.8 ft²'],
      ['1', '16 × 3-1/2 × 3/4spc_bb_ply_34screw ×2 ×2', 'sheet', '0.39 ft²'],
      ['1', '30-1/2 × 16-3/4 × 1/4spc_ply_14', 'sheet', '3.55 ft²'],
    ])
    expect(within(container).getByText('Back: nail it to the bottom, the stretchers and the nailer.')).toBeTruthy()
    expect(within(container).getByText('Fix to the case with glue and pocket screws from inside the case.')).toBeTruthy()
    // the hardware: how many, what, what one costs and what they cost, and the total
    expect([...hardware.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['Qty', 'Hardware', 'Each', 'Cost'])
    expect(rowsOf(hardware as HTMLElement)).toEqual([
      ['2', 'Concealed hinge, face frame, 1/2″ overlayHinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2', '$6.00', '$12.00'],
      ['1', "Side-mount slide, full extensionSlide screws: 5/32″ hole, 1/2″ deep (per the maker's sheet)", '$18.00', '$18.00'],
    ])
    expect(within(container).getByText('Hardware $30.00')).toBeTruthy()
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })
})
