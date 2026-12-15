// The joint bar over the close-up, in place of the stage bar (digest §3.2, §3.10, §2.6): "Whole
// door", how the joint is shown (Apart, Together, Cut in half), the close-up's own views (its
// Corner is the view it opens at) and "Next joint": top, bottom, then the middle rail if the door
// has one, and round, keeping the mode and the view. Each closes the why popover; none is an undo
// step. A view refits the drawing; the stage refits itself for a new mode or rail. Ported from
// M:340-356 and the close-up's view handlers.

import type { JointMode } from '../drawing/jointScene.js'
import type { Door, RailWhich } from '../model/door.js'
import { useScreenStore } from '../screenStore.js'
import { VIEWS } from './StageBar.js'
import { CLOSE_UP_VIEW, leaveCloseUp } from './transitions.js'

const MODES: readonly { mode: JointMode; name: string }[] = [
  { mode: 'apart', name: 'Apart' },
  { mode: 'together', name: 'Together' },
  { mode: 'cut', name: 'Cut in half' },
]
const JOINT_VIEWS = VIEWS.map((v) => (v.name === 'Corner' ? { ...v, ...CLOSE_UP_VIEW } : v))
const RAIL_WORDS: Record<RailWhich, string> = { top: 'top rail', bottom: 'bottom rail', mid: 'middle rail' }

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01

export function JointBar({ door, which, onRefit }: { door: Door; which: RailWhich; onRefit(): void }) {
  const joint = useScreenStore((s) => s.joint)
  const mode = useScreenStore((s) => s.jointMode)
  const set = useScreenStore((s) => s.set)
  if (!joint) return null

  const order = door.rails.map((r) => r.which) // top, bottom, then the middle rail
  const next = order[(order.indexOf(which) + 1) % order.length]
  const nextWords = next !== which ? `Next: ${RAIL_WORDS[next]}` : 'Next joint'

  return (
    <div className="jbar">
      <button className="btn" onClick={leaveCloseUp}>
        Whole door
      </button>
      <div className="seg" role="group" aria-label="How the joint is shown">
        {MODES.map((m) => (
          <button key={m.mode} aria-pressed={mode === m.mode} onClick={() => mode !== m.mode && set({ jointMode: m.mode, why: null })}>
            {m.name}
          </button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="View">
        {JOINT_VIEWS.map((v) => (
          <button
            key={v.name}
            aria-pressed={near(joint.yaw, v.yaw) && near(joint.pitch, v.pitch)}
            onClick={() => {
              onRefit()
              set({ joint: { which, yaw: v.yaw, pitch: v.pitch }, why: null })
            }}
          >
            {v.name}
          </button>
        ))}
      </div>
      <span className="grow" />
      <button
        className="btn"
        aria-label={nextWords}
        title={nextWords}
        onClick={() => next !== which && set({ joint: { ...joint, which: next }, why: null, editing: null })}
      >
        Next joint
      </button>
    </div>
  )
}
