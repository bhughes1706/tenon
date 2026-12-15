// "What changed in the cut list" (digest §2.13): the strip pinned to the bottom of the side column
// after an edit that moved a cut row. It only shows what useCommit put in the screen store, and
// useCommit clears it (seven seconds on, undo, redo, another piece). The first three changes, then
// how many more.

import { useScreenStore } from '../screenStore.js'

const SHOWN = 3

export function ChangeStrip() {
  const changed = useScreenStore((s) => s.changed)
  if (!changed) return null
  const more = changed.items.length - SHOWN
  return (
    <div className="changed" role="status">
      <strong>What changed in the cut list</strong>
      {changed.items.slice(0, SHOWN).map((item, i) => (
        <span key={i}>{item}</span>
      ))}
      {more > 0 && <span>and {more} more</span>}
    </div>
  )
}
