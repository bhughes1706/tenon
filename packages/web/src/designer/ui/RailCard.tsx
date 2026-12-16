// What a picked rail's card holds (digest §4.3): how both ends are joined, as five buttons that say
// what each adds to the rail, "See this joint up close", and for a middle rail how many there are.
// Choosing a joint is one commit, on both ends of every rail of its group (the top rail, the
// bottom rail, or the rails of one split), and then the joint opens up close (useChooseJoint,
// which the close-up's card shares). The sizes shown are the door's own numbers; the engine works
// out every length.

import type { Model } from '@tenon/core'
import { grooveOf } from '../model/joinery.js'
import { railOf } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { doorThrough, jointKindOps, tenonLen } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { stileWidth, useNumberActions, useStepMiddleRails } from './NumbersColumn.js'
import { openJoint } from './transitions.js'
import { useDoorEdit } from './useCommit.js'

// The joints a rail can have: the rail card's labels, and the close-up's short ones.
export const JOINT_KINDS: readonly { key: JointKind; label: string; short: string }[] = [
  { key: 'mt', label: 'Tenon', short: 'Tenon' },
  { key: 'twin', label: 'Double tenons', short: 'Double' },
  { key: 'stub', label: 'Stub tenon', short: 'Stub' },
  { key: 'loose', label: 'Loose tenon', short: 'Loose' },
  { key: 'butt', label: 'Butt joint', short: 'Butt' },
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

// Choosing a rail's joint (digest §2.17, §3.1): the kind it has sends nothing; another is one
// commit, its refusal about the tenon length for a tenon kind. Then the joint opens up close, if
// the engine took it and no close-up is open: a choice made in the close-up leaves its view as
// you turned it.
export function useChooseJoint(): (group: string, current: JointKind, kind: JointKind) => void {
  const edit = useDoorEdit()
  return (group, current, kind) => {
    const key = TENON_KINDS.includes(kind) ? 'tenon_len' : undefined
    const took = current === kind || edit((m, d) => jointKindOps(m, d, group, kind), { key })
    if (took && !useScreenStore.getState().joint) openJoint(group)
  }
}

function MiddleRails({ count }: { count: number }) {
  const act = useNumberActions()
  const step = useStepMiddleRails()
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

// `group`: the key of the rail's joint group (door.ts railOf).
export function RailCard({ model, door, group }: { model: Model; door: Door; group: string }) {
  const choose = useChooseJoint()
  const rail = railOf(door, group)
  if (!rail) return null
  const mids = rail.key === (door.block.type === 'frame' ? door.block.root.id : null) // the root's rails: the door's middle rails

  return (
    <>
      <h3 className="ch">{rail.which === 'divider' ? 'Both ends of every middle rail' : 'Both ends'}</h3>
      <div className="joints">
        {JOINT_KINDS.map(({ key, label }) => (
          <button key={key} className="jb" aria-pressed={rail.kind === key} onClick={() => choose(group, rail.kind, key)}>
            <JointIcon kind={key} />
            <span>
              <span className="jl">{label}</span> <span className="ja">{jointAdds(model, door, key)}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="rowbtns">
        <button className="btn" onClick={() => openJoint(group)}>
          See this joint up close
        </button>
      </div>
      {mids && <MiddleRails count={rail.ids.length} />}
    </>
  )
}
