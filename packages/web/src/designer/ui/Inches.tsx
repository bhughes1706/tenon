// A length as the screen writes it in chips and cut cells (digest §6): the whole number, then the
// fraction to 1/32″ stacked (numerator over a rule, denominator), then ″ when `mark` asks for it
// (the cut list and the story stick leave it off). A number that is not finite reads "?", never NaN.

import { frac } from '../model/inches.js'

export function Inches({ v, mark = false }: { v: number; mark?: boolean }) {
  const f = frac(v)
  return (
    <>
      <span>{f.whole}</span>
      {f.num > 0 && (
        <span className="fr">
          <span className="fn">{f.num}</span>
          <span className="fd">{f.den}</span>
        </span>
      )}
      {mark && <span className="u">″</span>}
    </>
  )
}
