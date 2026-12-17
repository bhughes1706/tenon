// Where a white size comes from (digest §1.7, §2.5): the why on top of screenStore.why's stack, as
// "[result] = tokens…" with captions. A white number with a why of its own opens it on top ("Back"
// goes down one); a violet one closes the popover and types that number in the column. The whys
// are model/why.ts's, from the engine's explain; nothing here works a number out.
//
// A violet number that has a rule says so under the equation (furniture design §5.5): "Follows: the
// rule." while it does; "Yours. Its rule would give 3″: the rule." once typed over, with a link to
// follow the rule again; and, from its source, where it started. The words are model/why.ts's.
//
// Placed by the label that opened it, inside the stage: x = clamp(label x − 40, 10, stage width −
// 450); below the label, or above it when the label is near the bottom.

import { useLayoutEffect, useRef, useState } from 'react'
import { useIsMobile } from '../../lib/useIsMobile.js'
import { inT } from '../model/inches.js'
import { ruleNotes, sourceLine } from '../model/why.js'
import type { RuleNote } from '../model/why.js'
import { useScreenStore } from '../screenStore.js'
import { useNumberActions } from './NumbersColumn.js'
import { NumToken, Tokens } from './Tokens.js'
import { useCommit } from './useCommit.js'
import { useDesignerData } from './useDesignerData.js'

// What the stage is taken to measure when it measures nothing (jsdom, before layout).
const STAGE = { w: 772, h: 756 }
const FOOT = 'Violet numbers are yours: click one to change it. Click a white one to see where it comes from.'

// What a number with a rule says of itself: where it stands, and its rule.
const ruleLine = (n: RuleNote): string =>
  n.following
    ? `Follows: ${n.rule}.`
    : n.wouldGive === null
      ? `Yours. Its rule is ${n.rule}.`
      : `Yours. Its rule would give ${inT(n.wouldGive)}: ${n.rule}.`

export function WhyPopover() {
  const why = useScreenStore((s) => s.why)
  const { start } = useNumberActions()
  const { model } = useDesignerData()
  const commit = useCommit()
  const phone = useIsMobile()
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
  const notes = ruleNotes(model, top)
  // Above the label when it is near the bottom, by the popover's height: a note under the equation is ~90px more.
  const y = Math.round(why.y + 22 > stage.h - 200 ? Math.max(60, why.y - 190 - notes.length * 90) : why.y + 22)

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
      {notes.map((n) => {
        const from = sourceLine(n.source)
        return (
          <div key={n.key} className="rulenote" role="group" aria-label={`${n.label}: its rule`}>
            <p className="rulehead">
              {n.label}, {inT(n.value)}
            </p>
            <p>{ruleLine(n)}</p>
            {from && <p className="rulefrom">{from}</p>}
            {!n.following && !phone && (
              <button className="lnk" onClick={() => void commit([{ op: 'set_number', name: n.key, follows: true }], { key: n.key })}>
                Follow the rule again
              </button>
            )}
          </div>
        )
      })}
      <p className="whyfoot">{FOOT}</p>
    </div>
  )
}
