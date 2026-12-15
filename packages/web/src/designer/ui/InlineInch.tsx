// Typing a number where its chip was (digest §2.1). It starts from the number as the screen writes
// it ("1 3/4", a count as "2"), all selected. Enter or leaving the input commits; Escape cancels
// and keeps the key to itself, so the screen's own Escape (DesignerScreen) doesn't also close the
// next thing. Text that doesn't read as inches (or a count) is a parse error, in the digest's
// words (`parseError`: the words for what is typed, where they differ, as a haunch's do); the
// same number as before just closes the input.

import { useRef, useState } from 'react'
import { frac, parseIn, parseNum } from '../model/inches.js'

export const INCHES_PARSE_ERROR = 'Tenon reads inches, like 41 1/2, 41-1/2 or 41.5.'
export const COUNT_PARSE_ERROR = 'Type a whole number, like 2.'
export const HAUNCH_PARSE_ERROR = 'Tenon reads inches, like 1 1/8, 1-1/8 or 1.125.'

export function InlineInch(p: {
  value: number
  ariaLabel?: string
  labelledBy?: string
  count?: boolean
  small?: boolean
  parseError?: string
  onCommit(v: number): void
  onCancel(): void
  onParseError(msg: string): void
}) {
  const draft = p.count ? String(p.value) : frac(p.value).s
  const [text, setText] = useState(draft)
  const done = useRef(false) // Enter, then the blur as the input goes: one answer

  const finish = () => {
    if (done.current) return
    done.current = true
    const v = p.count ? parseNum(text) : parseIn(text)
    if (Number.isNaN(v)) p.onParseError(p.parseError ?? (p.count ? COUNT_PARSE_ERROR : INCHES_PARSE_ERROR))
    else if (text.trim() === draft || v === p.value) p.onCancel()
    else p.onCommit(v)
  }

  return (
    <input
      className={p.small ? 'nin sm' : 'nin'}
      aria-label={p.ariaLabel}
      aria-labelledby={p.labelledBy}
      value={text}
      inputMode="decimal"
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (done.current) return
          done.current = true
          p.onCancel()
        }
      }}
    />
  )
}
