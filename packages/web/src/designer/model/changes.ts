// "What changed in the cut list" (digest §2.13): the sentences between two cut lists, for the
// strip that stays in view after an edit. Rows are matched by key, and a length, width or
// thickness counts as changed when it differs at 1/64″. Pure: no React.

import type { CutRowView } from './cutView.js'
import { inT } from './inches.js'

const SIZES = [
  ['l', 'long'],
  ['w', 'wide'],
  ['t', 'thick'],
] as const

// A line for every row that is new or changed, in the new list's order, then one for every row
// that went, in the old list's. The same list twice gives nothing.
export function describeChanges(oldRows: CutRowView[], newRows: CutRowView[]): string[] {
  const out: string[] = []
  const old = new Map(oldRows.map((r) => [r.key, r]))
  for (const r of newRows) {
    const was = old.get(r.key)
    if (!was) {
      out.push(`${r.name}: added`)
      continue
    }
    old.delete(r.key)
    const bits: string[] = []
    if (r.qty !== was.qty) bits.push(`${r.qty} now (was ${was.qty})`)
    for (const [f, word] of SIZES) {
      if (Math.round(r[f] * 64) !== Math.round(was[f] * 64)) bits.push(`${inT(r[f])} ${word} (was ${inT(was[f])})`)
    }
    if (bits.length > 0) out.push(`${r.name}: ${bits.join(', ')}`)
  }
  for (const gone of old.values()) out.push(`${gone.name}: gone`)
  return out
}
