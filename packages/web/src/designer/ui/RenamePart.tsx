// "Rename", under a picked part's title (build 1, door layouts, Task 18; door design §5.2): the
// name is Brian's to give. A link opens a line with the name in an input, Save and Cancel. Saving
// sends the board's new name and the block's note that he named it, in one batch (renameOps), so
// it is one undo step and the layout edits then leave the name alone. A name with nothing in it is
// refused here, in the screen's way, before anything is sent; the same name, or none changed,
// sends nothing. Enter saves; Escape cancels and keeps the key to itself (the screen's own Escape
// would otherwise close the next thing too).

import { useState } from 'react'
import type { DoorPart } from '../model/door.js'
import { renameOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { dismissRefusals } from './transitions.js'
import { useDoorEdit } from './useCommit.js'

export const NEEDS_NAME = 'A part needs a name.'

// The input starts from the name the part has, selected. Its text is kept here while it is written.
function NameInput({ start, onSave, onCancel }: { start: string; onSave(text: string): void; onCancel(): void }) {
  const [text, setText] = useState(start)
  return (
    <div className="renameline">
      <input
        className="notein"
        aria-label="Part name"
        value={text}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onSave(text)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          }
        }}
      />
      <button className="btn primary" onClick={() => onSave(text)}>
        Save
      </button>
      <button className="btn" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

// Keyed by the part by its caller, so picking another part closes it.
export function RenamePart({ part }: { part: DoorPart }) {
  const [open, setOpen] = useState(false)
  const edit = useDoorEdit()

  const close = () => {
    setOpen(false)
    if (useScreenStore.getState().localRefusal?.msg === NEEDS_NAME) dismissRefusals()
  }
  const save = (text: string) => {
    if (text.trim() === '') {
      useScreenStore.getState().set({ editing: null, localRefusal: { msg: NEEDS_NAME, key: null }, refusalKey: null })
      return
    }
    edit((model, door) => renameOps(model, door, part.id, text))
    setOpen(false)
  }

  if (open) return <NameInput start={part.name} onSave={save} onCancel={close} />
  return (
    <div className="renameline">
      <button className="lnk" onClick={() => setOpen(true)}>
        Rename
      </button>
    </div>
  )
}
