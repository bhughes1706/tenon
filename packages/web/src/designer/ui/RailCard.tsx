// What a picked top or bottom rail's card holds (digest §4.3): how both ends are joined, as five
// buttons that say what each adds to the rail, and "See this joint up close". A middle rail or a
// mullion a split made has the divider card (DividerCard), which shares these buttons
// (JointChoices). Choosing a joint is one commit, on both ends of every board of its group (the
// top rail, the bottom rail, or the dividers of one split), and then the joint opens up close for
// a rail running across the door (useChooseJoint, which the close-up's card shares). The sizes
// shown are the door's own numbers; the engine works out every length. A rail of a cabinet's face frame
// has the face frame's joint instead (build 2a, Task 18: FaceFrameJoint), the same at every end.

import { SHOP_DEFAULTS, applyOps, isFaceFrame, validateOps } from '@tenon/core'
import type { Model, ShopDefaults } from '@tenon/core'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { boardEnds, endNames, grooveOf } from '../model/joinery.js'
import type { RailEnd } from '../model/joinery.js'
import { closeUpRail, railOf, readDoor } from '../model/door.js'
import type { Door, DoorRail, JointKind } from '../model/door.js'
import { doorThrough, jointKindOps, tenonLen } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { FaceFrameJoint } from './FaceFrameCard.js'
import { stileWidth } from './NumbersColumn.js'
import { openJoint } from './transitions.js'
import { useBlockEditReady } from './useBlockEdit.js'
import { useDoorEdit } from './useCommit.js'
import { useDesignerData } from './useDesignerData.js'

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

// What choosing a joint adds to the rail (digest §4.3). For a tenon or double tenons, given the group
// (`rail`), each end says what the engine lays out there once the choice is made, from that end's own
// joint: "Adds 3″ at each end" when the two ends are alike, else each end in turn, named as the cut
// list names it ("At the stile end, adds 3″; at the mullion end, adds 2 3/8″"), since a rail from a
// stile into a mullion takes the door's tenon at the stile and the shorter divider tenon at the
// mullion, and only the stile end goes through. Without a group, or when the engine would refuse the
// choice, the door's tenon length (or, through, the stile's width) at each end. `shop` is How I build,
// whose divider tenon clearance a stub-tenon door's dividers take when a tenon is chosen (R68).
export function jointAdds(model: Model, door: Door, kind: JointKind, rail?: DoorRail, shop: ShopDefaults = SHOP_DEFAULTS): string {
  switch (kind) {
    case 'mt':
    case 'twin':
      return (
        (rail && tenonAdds(model, door, rail, kind, shop)) ??
        (doorThrough(door) ? `Through: adds ${inT(stileWidth(door))} at each end` : `Adds ${inT(tenonLen(model, door))} at each end`)
      )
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

// What one end adds, lower-case: "adds 3″", "through: adds 5″".
const endAdds = (end: RailEnd): string => `${end.lay.through ? 'through: ' : ''}adds ${inT(end.lay.depth)}`

// The group's first board's two ends once `kind` is chosen (the model as the engine would leave it;
// the model itself when it already has that kind), in words; null when the engine would refuse the
// choice or an end has no tenon. Kept per model, which never changes once made, and per door: a
// cabinet's doors each have a "top" rail, and each its own tenon.
const tenonAddsSeen = new WeakMap<Model, Map<string, string | null>>()
function tenonAdds(model: Model, door: Door, rail: DoorRail, kind: JointKind, shop: ShopDefaults): string | null {
  const seen = tenonAddsSeen.get(model) ?? new Map<string, string | null>()
  tenonAddsSeen.set(model, seen)
  const key = `${door.block.id}|${rail.key}|${kind}|${shop.joints.divider_tenon_clear}`
  if (!seen.has(key)) seen.set(key, endsAdded(model, door, rail, kind, shop))
  return seen.get(key) ?? null
}

function endsAdded(model: Model, door: Door, rail: DoorRail, kind: JointKind, shop: ShopDefaults): string | null {
  const ops = jointKindOps(model, door, rail.key, kind, shop)
  let after = model
  if (ops.length > 0) {
    const checked = validateOps(ops, model)
    if (!checked.ok) return null
    after = applyOps(model, checked.ops).model
  }
  const d = readDoor(after, door.block.id) // the same door, as the choice would leave it
  const group = d && railOf(d, rail.key)
  const ends = d && group && boardEnds(after, d, group, group.ids[0])
  if (!group || !ends || !ends[0].end || !ends[1].end) return null
  const [lo, hi] = [endAdds(ends[0].end), endAdds(ends[1].end)]
  if (lo === hi) return `${lo.charAt(0).toUpperCase()}${lo.slice(1)} at each end`
  const [loName, hiName] = endNames(group, ends)
  return `At the ${loName} end, ${lo}; at the ${hiName} end, ${hi}`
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

// Choosing a joint (digest §2.17, §3.1): the kind it has sends nothing; another is one commit, its
// refusal about the tenon length for a tenon kind. Then the joint opens up close, if the engine took
// it, no close-up is open, and the group is of rails running across the door (a mullion has no
// close-up yet): a choice made in the close-up leaves its view as you turned it. A tenon on a stub-tenon
// door's dividers takes How I build's divider tenon (R68), so their buttons wait for it to load
// (jointWaits).
export function useChooseJoint(): (group: string, current: JointKind, kind: JointKind) => void {
  const edit = useDoorEdit()
  const { door } = useDesignerData()
  const { shop } = useHowIBuild()
  return (group, current, kind) => {
    const key = TENON_KINDS.includes(kind) ? 'tenon_len' : undefined
    const took = current === kind || edit((m, d) => jointKindOps(m, d, group, kind, shop), { key })
    if (took && door && closeUpRail(door, group) && !useScreenStore.getState().joint) openJoint(group)
  }
}

// Whether a group's joint buttons wait for How I build: a divider group's do while it loads (R46, R68).
export const jointWaits = (rail: DoorRail, loading: boolean): boolean => loading && rail.which === 'divider'

// The five joints a group can have, as buttons that say what each adds, the one it has pressed,
// and "See this joint up close" when its close-up exists (rails running across the door).
export function JointChoices({ model, door, rail }: { model: Model; door: Door; rail: DoorRail }) {
  const choose = useChooseJoint()
  const { shop } = useHowIBuild()
  const waits = jointWaits(rail, !useBlockEditReady())
  return (
    <>
      <div className="joints">
        {JOINT_KINDS.map(({ key, label }) => (
          <button key={key} className="jb" aria-pressed={rail.kind === key} disabled={waits} onClick={() => choose(rail.key, rail.kind, key)}>
            <JointIcon kind={key} />
            <span>
              <span className="jl">{label}</span> <span className="ja">{jointAdds(model, door, key, rail, shop)}</span>
            </span>
          </button>
        ))}
      </div>
      {closeUpRail(door, rail.key) && (
        <div className="rowbtns">
          <button className="btn" onClick={() => openJoint(rail.key)}>
            See this joint up close
          </button>
        </div>
      )}
    </>
  )
}

// `group`: the key of the rail's joint group (door.ts railOf): the top rail or the bottom rail.
export function RailCard({ model, door, group }: { model: Model; door: Door; group: string }) {
  if (isFaceFrame(door.block)) return <FaceFrameJoint model={model} door={door} readOnly={false} />
  const rail = railOf(door, group)
  if (!rail) return null
  return (
    <>
      <h3 className="ch">Both ends</h3>
      <JointChoices model={model} door={door} rail={rail} />
    </>
  )
}
