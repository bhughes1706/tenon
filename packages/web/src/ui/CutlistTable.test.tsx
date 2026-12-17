import { describe, it, expect } from 'vitest'
import { render, within } from '@testing-library/react'
import type { CutlistResult } from '@tenon/core'
import { CutlistTable } from './CutlistTable.js'

type Row = CutlistResult['rows'][number]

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
    const { container } = render(<CutlistTable rows={[PANE, OAK]} precision={16} />)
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
    const { container } = render(<CutlistTable rows={[OAK, PANE]} precision={16} />)
    const rows = rowsOf(container)
    expect(rows[0]).toEqual(['4', '24 × 3 × 3/4Red Oaktenon 1/4 × 2-1/4 × 1-1/2', '4/4', '3'])
    expect(rows[1]).toEqual(['Glass']) // the group's heading
    expect(rows[2]).toEqual(['1', '25-5/8 × 11-1/8 × 1/8GlassThe groove is wider than the glass: bed it in glazing silicone.', '1/8″ glass', ''])
  })

  it('no Glass group, and one body, when there is no glass', () => {
    const { container, queryByText } = render(<CutlistTable rows={[OAK]} precision={16} />)
    expect(container.querySelectorAll('tbody')).toHaveLength(1)
    expect(queryByText('Glass')).toBeNull()
  })
})
