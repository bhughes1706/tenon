// The door's story sticks (digest §5; build 1, Task 18): the stile layout, every rail with the edges
// it spans and the mortises it needs, in inches up from the bottom of each stile; and, for each rail
// the mullions go into, the mullions along it, in inches along from the left edge of the door.
// Written with frac and no ″, and "None" for a part that is not mortised. The numbers are
// model/storyStick's, from the engine's joint layout. Only a frame door has one.

import { useMemo } from 'react'
import type { Model } from '@tenon/core'
import type { Door } from '../model/door.js'
import { frac } from '../model/inches.js'
import { storyStick } from '../model/storyStick.js'
import type { StickRow } from '../model/storyStick.js'

const span = (a: readonly [number, number]): string => `${frac(a[0]).s} to ${frac(a[1]).s}`

// One stick: a heading, how it is measured, and a row for each part on it.
function Stick({ heading, note, columns, rows }: { heading: string; note: string; columns: readonly [string, string, string]; rows: StickRow[] }) {
  const widths = ['30%', '30%', '40%']
  return (
    <>
      <h3 className="ch">{heading}</h3>
      <p className="layn">{note}</p>
      <div className="tablebox">
        <table className="t lay" aria-label={heading}>
          <thead>
            <tr>
              {columns.map((name, i) => (
                <th key={name} scope="col" style={{ width: widths[i] }}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th scope="row">{r.name}</th>
                <td>{span(r.edges)}</td>
                <td>{r.mortises.length > 0 ? r.mortises.map(span).join(', ') : 'None'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function StoryStick({ model, door }: { model: Model; door: Door }) {
  const stick = useMemo(() => storyStick(model, door), [model, door])
  if (stick.rows.length === 0 && stick.rails.length === 0) return null
  return (
    <>
      {stick.rows.length > 0 && (
        <Stick heading="Stile layout (story stick)" note={stick.note} columns={['Rail', 'Rail edges', 'Mortises']} rows={stick.rows} />
      )}
      {stick.rails.map((r, i) => (
        <Stick key={i} heading={`${r.rail} layout (story stick)`} note={r.note} columns={['Mullion', 'Mullion edges', 'Mortises']} rows={r.rows} />
      ))}
    </>
  )
}
