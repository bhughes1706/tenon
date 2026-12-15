// The stile layout, or story stick (digest §5): every rail with the edges it spans and the
// mortises it needs, in inches up from the bottom of each stile. Written with frac and no ″, and
// "None" for a rail that is not mortised. The numbers are model/storyStick's, from the engine's
// joint layout. Only a frame door has one.

import { useMemo } from 'react'
import type { Model } from '@tenon/core'
import type { Door } from '../model/door.js'
import { frac } from '../model/inches.js'
import { storyStick } from '../model/storyStick.js'

const COLUMNS = [
  ['Rail', '30%'],
  ['Rail edges', '30%'],
  ['Mortises', '40%'],
] as const

const span = (a: readonly [number, number]): string => `${frac(a[0]).s} to ${frac(a[1]).s}`

export function StoryStick({ model, door }: { model: Model; door: Door }) {
  const stick = useMemo(() => storyStick(model, door), [model, door])
  if (stick.rows.length === 0) return null
  return (
    <>
      <h3 className="ch">Stile layout (story stick)</h3>
      <p className="layn">{stick.note}</p>
      <div className="tablebox">
        <table className="t lay">
          <thead>
            <tr>
              {COLUMNS.map(([name, width]) => (
                <th key={name} scope="col" style={{ width }}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stick.rows.map((r, i) => (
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
