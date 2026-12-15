// The "shaped later" note on a picked part (digest §2.16): a line for an arch or curve the drawing
// can't show. Empty, a link to add one; being written, an input and Save note; written, the note
// with Change and Remove. Saving writes the part's source (a middle rail's copy writes the middle
// rail), and one save, change or removal is one undo step.
//
// Enter saves. Escape is the screen's own: the one handler in DesignerScreen closes the editor in
// its turn, so the input leaves the key alone for it.

import { useState } from 'react'
import type { Door } from '../model/door.js'
import { shapeNoteOps } from '../model/doorOps.js'
import { useScreenStore } from '../screenStore.js'
import { useDoorEdit } from './useCommit.js'

const PLACEHOLDER = 'Arched top rail, 1 1/2 in rise'

const setEditing = (noteEdit: boolean): void => useScreenStore.getState().set({ noteEdit })

// The input starts from the note there is. Its text is kept here while it is written.
function NoteInput({ start, onSave }: { start: string; onSave(text: string): void }) {
  const [text, setText] = useState(start)
  return (
    <div className="noteline">
      <input
        className="notein"
        aria-label="Shaped later note"
        placeholder={PLACEHOLDER}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onSave(text)
          }
        }}
      />
      <button className="btn primary" onClick={() => onSave(text)}>
        Save note
      </button>
    </div>
  )
}

export function NoteEditor({ door, partId }: { door: Door; partId: string }) {
  const editing = useScreenStore((s) => s.noteEdit)
  const edit = useDoorEdit()
  const part = door.partById[partId]
  const note = (part && door.partById[part.source]?.board.shape_note?.trim()) || ''

  // Saving what is there, or nothing where there was nothing, sends nothing: it only closes.
  const save = (text: string) => {
    edit((_, d) => shapeNoteOps(d, partId, text))
    setEditing(false)
  }

  if (editing) return <NoteInput key={partId} start={note} onSave={save} />
  if (!note) {
    return (
      <div className="noteline">
        <button className="lnk" onClick={() => setEditing(true)}>
          Add a “shaped later” note, for an arch or curve the drawing can’t show
        </button>
      </div>
    )
  }
  return (
    <div className="noteline">
      <span className="mk" aria-hidden="true" />
      <span>Shaped later: {note}</span>
      <button className="lnk" onClick={() => setEditing(true)}>
        Change
      </button>
      <button className="lnk" onClick={() => edit((_, d) => shapeNoteOps(d, partId, null))}>
        Remove
      </button>
    </div>
  )
}
