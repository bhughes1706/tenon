// Where a white size comes from (digest §1.7, §2.5): the why on top of screenStore.why's stack, as
// "[result] = tokens…" with captions. A white number with a why of its own opens it on top ("Back"
// goes down one); a violet one closes the popover and types that number in the column. The whys
// are model/why.ts's, from the engine's explain; nothing here works a number out.
//
// Placed by the label that opened it, inside the stage: x = clamp(label x − 40, 10, stage width −
// 450); below the label, or above it when the label is near the bottom.

import { useLayoutEffect, useRef, useState } from 'react'
import { useScreenStore } from '../screenStore.js'
import { useNumberActions } from './NumbersColumn.js'
import { NumToken, Tokens } from './Tokens.js'

// What the stage is taken to measure when it measures nothing (jsdom, before layout).
const STAGE = { w: 772, h: 756 }
const FOOT = 'Violet numbers are yours: click one to change it. Click a white one to see where it comes from.'

export function WhyPopover() {
  const why = useScreenStore((s) => s.why)
  const { start } = useNumberActions()
  const ref = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState(STAGE)

  useLayoutEffect(() => {
    const box = ref.current?.parentElement?.getBoundingClientRect()
    const next = box && box.width > 0 && box.height > 0 ? { w: box.width, h: box.height } : STAGE
    setStage((s) => (s.w === next.w && s.h === next.h ? s : next))
  }, [why])

  const top = why?.stack[why.stack.length - 1]
  if (!why || !top) return null
  const set = useScreenStore.getState().set
  const x = Math.round(Math.max(10, Math.min(stage.w - 450, why.x - 40)))
  const y = Math.round(why.y + 22 > stage.h - 200 ? Math.max(60, why.y - 190) : why.y + 22)

  return (
    <div ref={ref} className="why" style={{ left: x, top: y }} role="dialog" aria-label={top.title}>
      <div className="whyhead">
        {why.stack.length > 1 && (
          <button className="lnk" onClick={() => set({ why: { ...why, stack: why.stack.slice(0, -1) } })}>
            Back
          </button>
        )}
        <strong>{top.title}</strong>
        <button className="xb" aria-label="Close" onClick={() => set({ why: null })}>
          ×
        </button>
      </div>
      <div className="eq">
        <NumToken tok={{ t: 'num', v: top.result, label: '', kind: 'result', unit: top.unit }} />
        <span className="op">=</span>
        <Tokens
          why={top}
          onYours={(key) => start(key, 'col')}
          onDrill={(w) => set({ why: { ...why, stack: [...why.stack, w] } })}
        />
      </div>
      <p className="whyfoot">{FOOT}</p>
    </div>
  )
}
