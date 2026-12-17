// The classic designer's cut list table (§7): the engine's rows in the order it gives them, but the
// glass (a bought pane, no board feet, door design §5.5) in its own "Glass" group under the wood.

import type { CutlistResult } from '@tenon/core'
import { fmtFraction } from '@tenon/core'
import { splitGlass, stockLabel } from '../lib/cutlist.js'

const cell: React.CSSProperties = { padding: '3px 4px', borderBottom: '1px solid var(--border)', verticalAlign: 'top' }
const num: React.CSSProperties = { ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }

export function CutlistTable({ rows, precision }: { rows: CutlistResult['rows']; precision: number }) {
  const fr = (n: number) => fmtFraction(n, precision)
  const { wood, glass } = splitGlass(rows)
  const line = (r: CutlistResult['rows'][number], key: string) => (
    <tr key={key}>
      <td style={num}>{r.qty}</td>
      <td style={cell}>
        <div>{fr(r.finished.l)} × {fr(r.finished.w)} × {fr(r.finished.t)}</div>
        <div style={{ color: 'var(--text-faint)' }}>{r.speciesName}</div>
        {r.notes.length > 0 && <div style={{ color: 'var(--accent)' }}>{r.notes.join('; ')}</div>}
      </td>
      <td style={cell}>{stockLabel(r, precision)}</td>
      <td style={num}>{r.kind === 'sheet' ? `${r.areaFt2} ft²` : r.kind === 'glass' ? '' : r.boardFeet}</td>
    </tr>
  )
  return (
    <table style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead>
        <tr style={{ color: 'var(--text-faint)', textAlign: 'left' }}>
          <th style={num}>Qty</th><th style={cell}>Finished · species · notes</th><th style={cell}>Stock</th><th style={num}>Bd.Ft / ft²</th>
        </tr>
      </thead>
      <tbody>{wood.map((r, i) => line(r, `wood-${i}`))}</tbody>
      {glass.length > 0 && (
        <tbody>
          <tr>
            <th scope="rowgroup" colSpan={4} style={{ ...cell, paddingTop: 'var(--sp-2)', textAlign: 'left', color: 'var(--text-faint)' }}>
              Glass
            </th>
          </tr>
          {glass.map((r, i) => line(r, `glass-${i}`))}
        </tbody>
      )}
    </table>
  )
}
