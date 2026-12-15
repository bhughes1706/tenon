// What a picked rail's card holds (digest §4.3): how both ends are joined, as five buttons that say
// what each adds to the rail, "See this joint up close", and for a middle rail how many there are.
// Choosing a joint is one commit (the rules copy it to every rail of the kind), and then the joint
// opens up close. The sizes shown are the door's own numbers; the engine works out every length.

import type { Model } from '@tenon/core'
import { grooveOf } from '../model/joinery.js'
import { railOf } from '../model/door.js'
import type { Door, JointKind, RailWhich } from '../model/door.js'
import { doorThrough, jointKindOps, stepMiddleRailsOps, tenonLen } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { CLOSE_UP_VIEW, MID_RAILS_EDIT, stileWidth, useNumberActions } from './NumbersColumn.js'
import { dismissRefusals } from './Refusal.js'
import { useDoorEdit } from './useCommit.js'

export const JOINT_KINDS: readonly { key: JointKind; label: string }[] = [
  { key: 'mt', label: 'Tenon' },
  { key: 'twin', label: 'Double tenons' },
  { key: 'stub', label: 'Stub tenon' },
  { key: 'loose', label: 'Loose tenon' },
  { key: 'butt', label: 'Butt joint' },
]

// A refusal of a tenon kind is about the tenon length; the other kinds have no number to blame.
const TENON_KINDS: readonly JointKind[] = ['mt', 'twin', 'loose']

// What choosing a joint adds to the rail at each end (digest §4.3).
export function jointAdds(model: Model, door: Door, kind: JointKind): string {
  switch (kind) {
    case 'mt':
    case 'twin':
      return doorThrough(door) ? `Through: adds ${inT(stileWidth(door))} at each end` : `Adds ${inT(tenonLen(model, door))} at each end`
    case 'stub': {
      const stile = door.stileL ? door.partById[door.stileL]?.board : undefined
      return `Adds ${inT(door.nums.groove_d ?? grooveOf(stile)?.depth ?? 0)}, the groove depth`
    }
    case 'loose':
      return 'Adds nothing; a separate tenon'
    case 'butt':
      return 'Adds nothing; needs screws or dowels'
  }
}

const WOOD = '#E9D2A6'
const INK = '#20252B'
const body = <rect x="24" y="7" width="38" height="26" fill={WOOD} stroke={INK} strokeWidth="1.3" />
const tenon = (x: number, y: number, w: number, h: number, fill = WOOD) => (
  <rect x={x} y={y} width={w} height={h} fill={fill} stroke={INK} strokeWidth="1.3" />
)

// The rail's end and what it is joined with, drawn: 44 × 30.
export function JointIcon({ kind }: { kind: JointKind }) {
  return (
    <svg viewBox="0 0 64 40" aria-hidden="true">
      {body}
      {kind === 'mt' && tenon(8, 14, 16, 12)}
      {kind === 'twin' && (
        <>
          {tenon(8, 10, 16, 7)}
          {tenon(8, 23, 16, 7)}
        </>
      )}
      {kind === 'stub' && tenon(17, 7, 7, 26)}
      {kind === 'loose' && tenon(8, 14, 30, 12, '#F6EEDB')}
      {kind === 'butt' && <path d="M6 20h26" fill="none" stroke={INK} strokeWidth="1.3" strokeDasharray="3 3" />}
    </svg>
  )
}

// The joint up close, from the corner (digest §3.1): anything typed, any refusal and the why go.
export function openJoint(which: RailWhich): void {
  dismissRefusals()
  useScreenStore.getState().set({ joint: { which, ...CLOSE_UP_VIEW }, why: null, editing: null, armed: null })
}

function MiddleRails({ count }: { count: number }) {
  const edit = useDoorEdit()
  const act = useNumberActions()
  const step = (dir: -1 | 1) => edit((m, d) => stepMiddleRailsOps(m, d, dir), MID_RAILS_EDIT)
  return (
    <>
      <h3 className="ch">How many</h3>
      <div className="step">
        <button className="sb" aria-label="One fewer middle rail" onClick={() => step(-1)}>
          −
        </button>
        <button className="chip yours" aria-label="Middle rails, change" onClick={() => act.start('mid_rails', 'col')}>
          {count}
        </button>
        <button className="sb" aria-label="One more middle rail" onClick={() => step(1)}>
          +
        </button>
      </div>
    </>
  )
}

export function RailCard({ model, door, which }: { model: Model; door: Door; which: RailWhich }) {
  const edit = useDoorEdit()
  const rail = railOf(door, which)
  if (!rail) return null

  // A joint the door already has only opens it; a new one opens it if the engine took it.
  const choose = (kind: JointKind) => {
    const key = TENON_KINDS.includes(kind) ? 'tenon_len' : undefined
    if (rail.kind === kind || edit((m, d) => jointKindOps(m, d, which, kind), { key })) openJoint(which)
  }

  return (
    <>
      <h3 className="ch">{which === 'mid' ? 'Both ends of every middle rail' : 'Both ends'}</h3>
      <div className="joints">
        {JOINT_KINDS.map(({ key, label }) => (
          <button key={key} className="jb" aria-pressed={rail.kind === key} onClick={() => choose(key)}>
            <JointIcon kind={key} />
            <span>
              <span className="jl">{label}</span> <span className="ja">{jointAdds(model, door, key)}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="rowbtns">
        <button className="btn" onClick={() => openJoint(which)}>
          See this joint up close
        </button>
      </div>
      {which === 'mid' && <MiddleRails count={door.nums.mid_rails ?? rail.ids.length} />}
    </>
  )
}
