// The door's story sticks (digest §5; build 1, Task 18 and the final review's I1): each stile's layout,
// every rail into it with the edges it spans and the mortises it needs, in inches up from the bottom of
// the stile; each mullion's that rails go into, in inches up from the bottom of the door; and, for each
// rail the mullions go into, the mullions along it, in inches along from the left edge of the door.
// Written with frac and no ″, and "None" for a part that is not mortised. The numbers are
// model/storyStick's, from the engine's joint layout. Only a frame door has one.

import { useMemo } from 'react'
import type { Model } from '@tenon/core'
import type { Door } from '../model/door.js'
import { frac } from '../model/inches.js'
import { storyStick } from '../model/storyStick.js'
import type { Stick as StickOf, StickRow } from '../model/storyStick.js'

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

const RAILS = ['Rail', 'Rail edges', 'Mortises'] as const
const MULLIONS = ['Mullion', 'Mullion edges', 'Mortises'] as const

export function StoryStick({ model, door }: { model: Model; door: Door }) {
  const stick = useMemo(() => storyStick(model, door), [model, door])
  // The stiles', then the mullions' (rails go into both), then the rails' (mullions go into them).
  const all: [StickOf, readonly [string, string, string]][] = [
    ...stick.stiles.map((s): [StickOf, typeof RAILS] => [s, RAILS]),
    ...stick.mullions.map((s): [StickOf, typeof RAILS] => [s, RAILS]),
    ...stick.rails.map((s): [StickOf, typeof MULLIONS] => [s, MULLIONS]),
  ]
  if (all.length === 0) return null
  return (
    <>
      {all.map(([s, columns], i) => (
        <Stick key={i} heading={`${s.part} layout (story stick)`} note={s.note} columns={columns} rows={s.rows} />
      ))}
    </>
  )
}
