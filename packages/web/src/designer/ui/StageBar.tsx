// The stage bar over the whole door (digest §1.3, §2.6, §2.7): the views (Corner, Front, Side,
// Top; the one within 0.01° of the view is pressed) and "Pull the parts apart". Each refits the
// drawing and closes the why popover; neither is an undo step. Ported from M:326-338.

import { useScreenStore } from '../screenStore.js'

export const VIEWS = [
  { name: 'Corner', yaw: 30, pitch: 14 },
  { name: 'Front', yaw: 0, pitch: 0 },
  { name: 'Side', yaw: 90, pitch: 0 },
  { name: 'Top', yaw: 0, pitch: 88 },
] as const

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01

export function StageBar({ onRefit }: { onRefit(): void }) {
  const view = useScreenStore((s) => s.view)
  const apart = useScreenStore((s) => s.apart)
  const set = useScreenStore((s) => s.set)
  return (
    <div className="stagebar">
      <div className="seg" role="group" aria-label="View">
        {VIEWS.map((v) => (
          <button
            key={v.name}
            aria-pressed={near(view.yaw, v.yaw) && near(view.pitch, v.pitch)}
            onClick={() => {
              onRefit()
              set({ view: { yaw: v.yaw, pitch: v.pitch }, why: null })
            }}
          >
            {v.name}
          </button>
        ))}
      </div>
      <div className="seg">
        <button
          aria-pressed={apart}
          onClick={() => {
            onRefit()
            set({ apart: !apart, why: null })
          }}
        >
          Pull the parts apart
        </button>
      </div>
    </div>
  )
}
