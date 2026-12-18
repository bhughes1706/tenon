// The classic designer's cut list table (§7): the engine's rows in the order it gives them, but the
// glass (a bought pane, no board feet, door design §5.5) in its own "Glass" group under the wood.
//
// A cabinet's cut list is by block, as the new designer's is (cabinets design §5.8): a heading and the
// engine's rows for each of its groups ("Case", "Door, lower", "Door ×2"), then the Glass, then what the
// engine says of each block. A piece of one block (a door on its own) or none is one list, as it always
// was. The hardware the piece takes follows, the engine's: how many, what one costs, what they cost and
// the total. Nothing here works a number out.

import type { CutlistResult } from '@tenon/core'
import { fmtFraction } from '@tenon/core'
import { groupedByBlock, groupTitle, money, splitGlass, stockLabel } from '../lib/cutlist.js'

const cell: React.CSSProperties = { padding: '3px 4px', borderBottom: '1px solid var(--border)', verticalAlign: 'top' }
const num: React.CSSProperties = { ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const heading: React.CSSProperties = { ...cell, paddingTop: 'var(--sp-2)', textAlign: 'left', color: 'var(--text-faint)' }
const faint: React.CSSProperties = { color: 'var(--text-faint)' }

type Row = CutlistResult['rows'][number]

export function CutlistTable({ cut, precision }: { cut: CutlistResult; precision: number }) {
  const fr = (n: number) => fmtFraction(n, precision)
  const byBlock = groupedByBlock(cut)
  const { wood, glass } = splitGlass(cut.rows)
  // By block: the engine's groups, the panes' last; else the rows as they come, the glass apart.
  const groups = byBlock
    ? cut.groups.filter((g) => g.key !== 'glass').map((g) => ({ key: g.key, title: groupTitle(g), rows: g.rows }))
    : [{ key: 'wood', title: '', rows: wood }]
  const panes = byBlock ? (cut.groups.find((g) => g.key === 'glass')?.rows ?? []) : glass
  const notes = (cut.groups ?? []).flatMap((g) => g.notes.map((note, i) => ({ key: `${g.key}:${i}`, title: groupTitle(g), note })))
  const priced = cut.hardware.some((h) => h.unitCost !== null)

  const line = (r: Row, key: string) => (
    <tr key={key}>
      <td style={num}>{r.qty}</td>
      <td style={cell}>
        <div>{fr(r.finished.l)} × {fr(r.finished.w)} × {fr(r.finished.t)}</div>
        <div style={faint}>{r.speciesName}</div>
        {r.notes.length > 0 && <div style={{ color: 'var(--accent)' }}>{r.notes.join('; ')}</div>}
      </td>
      <td style={cell}>{stockLabel(r, precision)}</td>
      <td style={num}>{r.kind === 'sheet' ? `${r.areaFt2} ft²` : r.kind === 'glass' ? '' : r.boardFeet}</td>
    </tr>
  )
  return (
    <>
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr style={{ color: 'var(--text-faint)', textAlign: 'left' }}>
            <th style={num}>Qty</th><th style={cell}>Finished · species · notes</th><th style={cell}>Stock</th><th style={num}>Bd.Ft / ft²</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.key}>
            {byBlock && (
              <tr>
                <th scope="rowgroup" colSpan={4} style={heading}>
                  {g.title}
                </th>
              </tr>
            )}
            {g.rows.map((r, i) => line(r, `${g.key}-${i}`))}
          </tbody>
        ))}
        {panes.length > 0 && (
          <tbody>
            <tr>
              <th scope="rowgroup" colSpan={4} style={heading}>
                Glass
              </th>
            </tr>
            {panes.map((r, i) => line(r, `glass-${i}`))}
          </tbody>
        )}
      </table>
      {notes.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 'var(--sp-3)' }}>
          {notes.map((n) => (
            <li key={n.key}>
              {byBlock ? (
                <>
                  <strong>{n.title}:</strong> {n.note}
                </>
              ) : (
                n.note
              )}
            </li>
          ))}
        </ul>
      )}
      {cut.hardware.length > 0 && (
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr style={{ color: 'var(--text-faint)', textAlign: 'left' }}>
              <th style={num}>Qty</th><th style={cell}>Hardware</th><th style={num}>Each</th><th style={num}>Cost</th>
            </tr>
          </thead>
          <tbody>
            {cut.hardware.map((h) => (
              <tr key={h.key}>
                <td style={num}>{h.count}</td>
                <td style={cell}>
                  <div>{h.name}</div>
                  {h.supplier && <div style={faint}>{h.supplier}</div>}
                  {h.notes.length > 0 && <div style={{ color: 'var(--accent)' }}>{h.notes.join('; ')}</div>}
                </td>
                <td style={num}>{h.unitCost === null ? '' : money(h.unitCost)}</td>
                <td style={num}>{h.cost === null ? '' : money(h.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {priced && <div style={{ fontWeight: 600, textAlign: 'right' }}>{`Hardware ${money(cut.hardwareCost)}`}</div>}
    </>
  )
}
