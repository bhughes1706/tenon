// Where a white size comes from (digest §1.7, §2.5): the why on top of screenStore.why's stack, as
// "[result] = tokens…" with captions. A white number with a why of its own opens it on top ("Back"
// goes down one); a violet one closes the popover and types that number in the column. The whys
// are model/why.ts's, from the engine's explain; nothing here works a number out. What the tokens
// can't add up to (a drawer box's depth: the longest slide that fits) the engine says in words, under
// the equation.
//
// A violet number that has a rule says so under the equation (furniture design §5.5): "Follows: the
// rule." while it does; "Yours. Its rule would give 3″: the rule." once typed over, with a link to
// follow the rule again; and, from its source, where it started. The words are model/why.ts's.
//
// Placed by the label that opened it, inside the stage: x = clamp(label x − 40, 10, stage width −
// 450). Below the label when the popover's own height, as measured, fits under it; else above it; and
// when it fits neither way, as low as it will go inside the stage, scrolling if it is taller than the
// stage, so nothing in it (a note, "Follow the rule again", the footer) is ever cut off.

import { useLayoutEffect, useRef, useState } from 'react'
import { findNumber } from '@tenon/core'
import type { Op } from '@tenon/core'
import { useIsMobile } from '../../lib/useIsMobile.js'
import { inT } from '../model/inches.js'
import { ruleNotes, sourceLine } from '../model/why.js'
import type { RuleNote } from '../model/why.js'
import { useScreenStore } from '../screenStore.js'
import { useNumberActions } from './NumbersColumn.js'
import { NumToken, Tokens } from './Tokens.js'
import { useCommit } from './useCommit.js'
import { useDesignerData } from './useDesignerData.js'

// What the stage is taken to measure when it measures nothing (jsdom, before layout), and a popover
// without a note, when it measures nothing.
const STAGE = { w: 772, h: 756 }
const UNMEASURED = 178
const EDGE = 10 // the room kept below the popover, inside the stage
const TOP = 60 // the least top: under the stage's own bar
const BELOW = 22 // below the label
const ABOVE = 12 // between the popover and the label above which it opens

// The popover's top for a label at `y` on a stage `stageH` tall, the popover `h` tall.
function placeY(y: number, h: number, stageH: number): number {
  const below = y + BELOW
  if (below + h <= stageH - EDGE) return below
  const above = y - h - ABOVE
  if (above >= TOP) return above
  return Math.max(TOP, stageH - h - EDGE)
}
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
  const { model, scope } = useDesignerData()
  const commit = useCommit()
  const phone = useIsMobile()
  const ref = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState({ ...STAGE, pop: 0 })

  // The stage and the popover as drawn: before paint, so the popover is placed from its real height. A
  // popover scrolling in a stage shorter than it still measures what it would be whole (scrollHeight).
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.parentElement?.getBoundingClientRect()
    const size = box && box.width > 0 && box.height > 0 ? { w: box.width, h: box.height } : STAGE
    const next = { ...size, pop: el ? Math.max(el.offsetHeight, el.scrollHeight) : 0 }
    setStage((s) => (s.w === next.w && s.h === next.h && s.pop === next.pop ? s : next))
  }, [why, model, phone])

  const top = why?.stack[why.stack.length - 1]
  if (!why || !top) return null
  const set = useScreenStore.getState().set
  const x = Math.round(Math.max(10, Math.min(stage.w - 450, why.x - 40)))
  const notes = ruleNotes(model, top, scope?.block)
  // In a cabinet, the number the picked block reads, named by its owner (a name several blocks have).
  const owner = (key: string) => (model && scope ? findNumber(model, scope.block, key)?.block : undefined)
  const followAgain = (key: string): Op => {
    const block = owner(key)
    return { op: 'set_number', name: key, follows: true, ...(block ? { block } : {}) }
  }
  const y = Math.round(placeY(why.y, stage.pop > 0 ? stage.pop : UNMEASURED, stage.h))

  return (
    <div ref={ref} className="why" style={{ left: x, top: y, maxHeight: stage.h - y - EDGE, overflowY: 'auto' }} role="dialog" aria-label={top.title}>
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
      {top.says && <p className="whysays">{top.says}</p>}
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
              <button className="lnk" onClick={() => void commit([followAgain(n.key)], { key: n.key })}>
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
