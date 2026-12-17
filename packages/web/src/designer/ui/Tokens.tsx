// The arithmetic behind a size, as chips (digest §2.5, §6): the tokens of a why that model/why.ts
// built from the engine's explain. A violet number is yours: clicking it types it. A white one
// with a why of its own drills into that why. A white one without (or every white one, with
// `inertFollows`), a constant and the result are inert. Each chip has its caption under it;
// operators are plain grey text. Inches to 1/32″ with ″, and "≈" in front of one that is not on
// that grid (a third of an inch), so the arithmetic that is shown never claims to add up better than
// it does; other numbers to 3 decimals, a percent with %.

import { inT, onGrid32 } from '../model/inches.js'
import type { NumTok, Why } from '../model/why.js'
import { Inches } from './Inches.js'

// A count, a constant or a percent as it reads in a chip. Never NaN.
function plain(tok: NumTok): string {
  if (!Number.isFinite(tok.v)) return '?'
  return String(Math.round(tok.v * 1000) / 1000) + (tok.unit === 'pct' ? '%' : '')
}

// One number and its caption. Inert without `onClick`.
export function NumToken({ tok, onClick }: { tok: NumTok; onClick?: () => void }) {
  const inches = tok.unit === 'in'
  const about = inches && !onGrid32(tok.v)
  const shown = (about ? 'about ' : '') + (inches ? inT(tok.v) : plain(tok))
  const says = !onClick ? '' : tok.kind === 'yours' ? '. Click to change.' : '. Click to see where it comes from.'
  return (
    <div className="tok">
      <button
        className={`chip sm ${tok.kind}`}
        onClick={onClick}
        disabled={!onClick}
        aria-label={`${tok.label || 'value'}, ${shown}${says}`}
      >
        {about && <span className="approx">≈</span>}
        {inches ? <Inches v={tok.v} mark /> : <span>{shown}</span>}
      </button>
      <small>{tok.label}</small>
    </div>
  )
}

// The why's tokens, in order. The result is the caller's to place: first in the why popover
// ("38″ = …"), last in an equation that ends "= blank".
export function Tokens({
  why,
  onYours,
  onDrill,
  inertFollows = false,
}: {
  why: Why
  onYours(key: string): void
  onDrill(w: Why): void
  inertFollows?: boolean
}) {
  return (
    <>
      {why.tokens.map((tok, i) => {
        if (tok.t === 'op') {
          return (
            <span key={i} className="op">
              {tok.s}
            </span>
          )
        }
        const { key, why: drill } = tok
        let click: (() => void) | undefined
        if (tok.kind === 'yours' && key) click = () => onYours(key)
        else if (tok.kind === 'follows' && drill && !inertFollows) click = () => onDrill(drill)
        return <NumToken key={i} tok={tok} onClick={click} />
      })}
    </>
  )
}
