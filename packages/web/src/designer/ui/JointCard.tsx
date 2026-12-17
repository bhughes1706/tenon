// The card while a joint is up close (digest §3.5, §3.7, §3.8), in place of the picked part's: the
// rail meeting the left stile, its wood and stock, how both ends are joined (a row of the five
// joints), Blind or Through for the door's tenons, the haunch back to a quarter of the rail once
// you have set your own, and "What you see": the joint's facts (jointFacts, from the engine's
// layout). Each choice is one commit that leaves the close-up's view as it is; the one the door
// already has sends nothing. Ported from M:405-472 and the close-up branch of the card (M:2009-2020).
// Read-only (a phone): the title, the wood and "What you see"; no choices, and no hint about steppers.

import type { Model } from '@tenon/core'
import { endWords, sentence } from '../model/cutView.js'
import { closeUpRail, enteredPart, partNoun } from '../model/door.js'
import type { Door, DoorRail, RailWhich } from '../model/door.js'
import { doorThrough, haunchDefault, haunchOps, throughOps } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { jointFacts } from '../model/jointFacts.js'
import { boardEnds } from '../model/joinery.js'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { JOINT_KINDS, jointAdds, jointWaits, useChooseJoint } from './RailCard.js'
import { useBlockEditReady } from './useBlockEdit.js'
import { leaveCloseUp } from './transitions.js'
import { useDoorEdit } from './useCommit.js'
import { woodOf } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

const RAIL_NAMES: Record<RailWhich, string> = { top: 'Top rail', bottom: 'Bottom rail', divider: 'Middle rail' }
const PLACE = 'Step the sizes on the drawing 1/16″ at a time with − and +, or click a number to type it.'
const ENDS: Record<RailWhich, string> = {
  top: 'Both ends of the top rail',
  bottom: 'Both ends of the bottom rail',
  divider: 'Every middle rail, both ends',
}

// "Top rail into the left stile": the card's title, and what the drawing is a close-up of. The part
// it goes into is the board's own name: a rail between mullions says "into the mullion".
export const closeUpTitle = (model: Model, door: Door, rail: DoorRail): string => {
  const into = enteredPart(model, door, rail)
  return `${RAIL_NAMES[rail.which]} into the ${into ? into.name.toLowerCase() : 'part beside it'}`
}

// The close-up shows a rail's left joint; this says its right end, from that end's own joint: the
// same, mirrored (on every middle rail of the split, joined the same way at both ends), or, when the
// right end is cut otherwise (a rail from a stile into a mullion takes the shorter divider tenon at
// the mullion), what goes into what there, in the cut list's words.
export function rightEndLine(model: Model, door: Door, rail: DoorRail): string {
  const ends = boardEnds(model, door, rail, rail.ids[0])
  if (!ends || endWords(ends[0].end) === endWords(ends[1].end)) {
    return rail.which === 'divider' ? 'Every middle rail here is joined the same way at both ends.' : 'The right end is the same, mirrored.'
  }
  return `Its right end goes into the ${partNoun(ends[1].into)}: ${endWords(ends[1].end)}.`
}

// `group`: the key of the joint group up close (door.ts closeUpRail).
export function JointCard({ data, model, door, group, readOnly }: {
  data: DesignerData
  model: Model
  door: Door
  group: string
  readOnly: boolean
}) {
  const choose = useChooseJoint()
  const edit = useDoorEdit()
  const { shop } = useHowIBuild()
  const loading = !useBlockEditReady()
  const rail = closeUpRail(door, group)
  if (!rail) return null

  const { which } = rail
  const tenons = rail.kind === 'mt' || rail.kind === 'twin'
  const through = doorThrough(door)
  const own = which !== 'divider' && tenons && rail.haunchLen !== null ? which : null
  const ends = rightEndLine(model, door, rail)
  const setThrough = (on: boolean) => edit((m, d) => throughOps(m, d, on), { key: 'tenon_len' })

  return (
    <section className="card">
      <div className="cardhead">
        <h2>{closeUpTitle(model, door, rail)}</h2>
        <button className="lnk" onClick={leaveCloseUp}>
          Back to the whole door
        </button>
      </div>
      <p className="sub">{`${sentence(woodOf(data, door.species))}, ${inT(door.size[2])} stock. ${ends}`}</p>
      {!readOnly && (
        <>
          <p className="place">{PLACE}</p>

          <h3 className="ch">{ENDS[which]}</h3>
          <div className="segs wide" role="group" aria-label="Joint">
            {JOINT_KINDS.map(({ key, short }) => (
              <button key={key} aria-pressed={rail.kind === key} title={jointAdds(model, door, key, rail, shop)} disabled={jointWaits(rail, loading)} onClick={() => choose(group, rail.kind, key)}>
                {short}
              </button>
            ))}
          </div>
        </>
      )}

      {!readOnly && tenons && (
        <>
          <h3 className="ch">Tenons on every rail</h3>
          <div className="segs" role="group" aria-label="How far the tenons go">
            <button aria-pressed={!through} onClick={() => setThrough(false)}>
              Blind
            </button>
            <button aria-pressed={through} onClick={() => setThrough(true)}>
              Through, showing on the edge
            </button>
          </div>
        </>
      )}

      {!readOnly && own && (
        <div className="rowbtns">
          <button className="lnk" onClick={() => edit((_m, d) => haunchOps(d, own, null), { key: `haunch:${own}` })}>
            {`Back to a quarter of the rail (${inT(haunchDefault(model, door, own))})`}
          </button>
        </div>
      )}

      <h3 className="ch">What you see</h3>
      <div className="facts">
        {jointFacts(model, door, group, data.species, data.swing).map((f) => (
          <div key={f.k} className={f.bad ? 'fact bad' : 'fact'}>
            <span className="fk">{f.k}</span>
            <span className="fv">{f.v}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
