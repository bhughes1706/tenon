// Sizes on the drawing (digest §1.3, §2.2, §2.4, §2.5, §3.4, §7.3): each dimension's line in the
// drawing, and its label over it, where drawing/dims.ts placed it. Ported from M:292-294 and
// M:300-320.
//   - A violet label is yours: a click types the size in place (useNumberActions, as the column
//     does), the input standing where the chip was. A picked item's distances from the door's
//     edges are violet too: typed, they move the item (useHardwareDistance).
//   - A white label follows, an orange one is a panel's hold that is short: a click opens where
//     it comes from (the why popover, placed by the label).
//   - In the joint close-up a joint size is a stepper: its name over − chip +, each press 1/16″
//     and one commit (useNumberActions.step). Its chip types or opens its why as any label's
//     does; the haunch's says so in the haunch's words when what is typed doesn't read.
//   - Hovering a label makes its number the hot one; a hot stepper is ringed.
//   - Read-only (a phone), every label is text: its name and size, no click, no − or +.

import { Fragment, useEffect } from 'react'
import type { Dim, LabelKind, PlacedLabel } from '../drawing/dims.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { DISTANCE_PARSE_ERROR, useHardwareDistance } from './HardwareCard.js'
import { Inches } from './Inches.js'
import { HAUNCH_PARSE_ERROR, InlineInch } from './InlineInch.js'
import { useNumberActions } from './NumbersColumn.js'

const LINE: Record<LabelKind, string> = { yours: '#5B3FD1', follows: '#3B434C', short: '#C2410C' }
const LINE_W = 1.2
const LEADER_W = 0.9

// What a label says to a screen reader, and in its tooltip; read-only, only its name and size.
function ariaOf(dim: Dim, readOnly: boolean): string {
  const says =
    dim.kind === 'yours' ? (dim.key || dim.editHw ? '. Click to change.' : '') : dim.why ? '. Click to see where it comes from.' : ''
  return `${dim.title}, ${inT(dim.value)}${readOnly ? '' : says}`
}

// What a stepper's − or + says: "Make the tenon length 1/16″ smaller".
const stepWords = (dim: Dim, dir: 'smaller' | 'bigger'): string =>
  `Make the ${dim.title.charAt(0).toLowerCase()}${dim.title.slice(1)} 1/16″ ${dir}`

// The dimension lines, and a moved label's leader back to its line, in the drawing.
export function DimLines({ placed }: { placed: PlacedLabel[] }) {
  return (
    <>
      {placed.map(({ dim, line, leader }) => (
        <Fragment key={dim.id}>
          <path d={line} fill="none" stroke={LINE[dim.kind]} strokeWidth={LINE_W} strokeLinecap="round" pointerEvents="none" />
          {leader && (
            <path
              d={`M${leader[0].toFixed(1)} ${leader[1].toFixed(1)}L${leader[2]} ${leader[3]}`}
              fill="none"
              stroke={LINE[dim.kind]}
              strokeWidth={LEADER_W}
              strokeLinecap="round"
              pointerEvents="none"
            />
          )}
        </Fragment>
      ))}
    </>
  )
}

// The labels over the drawing.
export function StageLabels({ placed, readOnly }: { placed: PlacedLabel[]; readOnly: boolean }) {
  const editing = useScreenStore((s) => s.editing)
  const hoverNum = useScreenStore((s) => s.hoverNum)
  const act = useNumberActions()
  const hw = useHardwareDistance()
  const typing = editing && 'key' in editing && editing.src === 'draw' ? editing : null
  const typingHw = editing && 'hw' in editing ? editing : null
  const isTypingHw = (dim: Dim) => typingHw !== null && dim.editHw?.id === typingHw.hw && dim.editHw.axis === typingHw.axis

  // A size being typed whose label has left the drawing (unpicked, turned edge on, the piece
  // changed) takes its input with it: nothing is left typing that can't be seen, and the screen's
  // Escape, which waits while something is typed, works again.
  const gone =
    (typing !== null && !placed.some((l) => l.dim.key === typing.key && (typing.lid === undefined || l.dim.id === typing.lid))) ||
    (typingHw !== null && !placed.some((l) => isTypingHw(l.dim)))
  useEffect(() => {
    if (gone) useScreenStore.getState().set({ editing: null })
  }, [gone])

  const screen = () => useScreenStore.getState()
  const hover = (key: string | undefined) => {
    if (key && screen().hoverNum !== key) screen().set({ hoverNum: key })
  }
  const unhover = (key: string | undefined) => {
    if (key && screen().hoverNum === key) screen().set({ hoverNum: null })
  }
  return (
    <>
      {placed.map(({ dim, x, y }) => {
        const { key } = dim
        const aria = ariaOf(dim, readOnly)
        const { editHw } = dim
        let click: (() => void) | undefined
        if (editHw) click = () => hw.start(editHw)
        else if (dim.kind === 'yours' && key) click = () => act.start(key, 'draw', dim.id)
        else if (dim.kind !== 'yours' && dim.why) {
          const why = dim.why
          click = () => screen().set({ why: { x, y, stack: [why] }, editing: null })
        }
        const typingThis = typing !== null && key === typing.key && (typing.lid === undefined || dim.id === typing.lid)
        const hot = key !== undefined && hoverNum === key
        const size = (
          <>
            {dim.under && <span className="pre">under</span>}
            <Inches v={dim.value} mark />
          </>
        )
        const chip = (ring: boolean) => {
          const className = `chip sm ${dim.kind}${ring ? ' hot' : ''}`
          if (readOnly) {
            return (
              <span className={className} role="img" aria-label={aria} title={aria}>
                {size}
              </span>
            )
          }
          return (
            <button className={className} aria-label={aria} title={aria} onClick={click} disabled={!click}>
              {size}
            </button>
          )
        }
        let shown: JSX.Element
        if (!readOnly && editHw && isTypingHw(dim)) {
          shown = (
            <InlineInch
              small
              value={dim.value}
              ariaLabel={aria}
              parseError={DISTANCE_PARSE_ERROR}
              onCommit={(v) => hw.commit(editHw, v)}
              onCancel={hw.cancel}
              onParseError={hw.refuse}
            />
          )
        } else if (!readOnly && typingThis && key) {
          shown = (
            <InlineInch
              small
              value={dim.value}
              ariaLabel={aria}
              parseError={key.startsWith('haunch:') ? HAUNCH_PARSE_ERROR : undefined}
              onCommit={(v) => act.commit(key, v)}
              onCancel={act.cancel}
              onParseError={(msg) => act.refuse(key, msg)}
            />
          )
        } else if (dim.stepper && key) {
          const [less, more] = [stepWords(dim, 'smaller'), stepWords(dim, 'bigger')]
          shown = (
            <div className={hot ? 'lstep hot' : 'lstep'}>
              <span className="lname">{dim.stepper}</span>
              <div className="lrow">
                {!readOnly && (
                  <button className="sb xs" aria-label={less} title={less} onClick={() => act.step(key, -1)}>
                    −
                  </button>
                )}
                {chip(false)}
                {!readOnly && (
                  <button className="sb xs" aria-label={more} title={more} onClick={() => act.step(key, 1)}>
                    +
                  </button>
                )}
              </div>
            </div>
          )
        } else shown = chip(hot)
        return (
          <div
            key={dim.id}
            className="dl"
            style={{ left: x, top: y }}
            onMouseEnter={() => hover(key)}
            onMouseLeave={() => unhover(key)}
          >
            {shown}
          </div>
        )
      })}
    </>
  )
}
