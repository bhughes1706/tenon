// "Save as a new style" (digest §2.10), ported from the approved mockup (M:671-681): a popover
// under the top bar that saves the open door to the Doors shelf under a name, and a cabinet (a piece
// with a case: build 2a, Task 19) to the Cases shelf.
//   - It is not an edit: saveToLibrary is a plain request, so there is no undo step and nothing
//     goes through useCommit.
//   - The server saves its own copy of the piece, so the save waits for the edits still on their
//     way (a piece that says it is saving), and the style is the door as it is now.
//   - It has no Escape of its own: the key goes through the input to DesignerScreen's handler,
//     which closes the popover (§2.14).
//   - A refused save leaves the popover and the name as they were and says why in the toast. A
//     save whose popover was closed, or whose piece was left, while it waited is dropped.

import { useRef, useState } from 'react'
import { saveToLibrary } from '../../lib/libraryApi.js'
import { useModelStore } from '../../lib/modelStore.js'
import { frac } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { pieceDoor, useDesignerData } from './useDesignerData.js'

// The shelf a piece is saved to, in its words: a door to the Doors shelf, a cabinet to the Cases shelf.
const DOORS = {
  shelf: 'doors',
  title: 'Doors shelf',
  fine: 'Saves this door as it is now: its numbers, joints and hardware. Doors already made from a style never change when the style does.',
} as const
const CASES = {
  shelf: 'cases',
  title: 'Cases shelf',
  fine: 'Saves this cabinet as it is now: its numbers, joints and hardware. Cabinets already made from a style never change when the style does.',
} as const

// Resolves once no edit is waiting to be posted.
export function posted(): Promise<void> {
  return new Promise((resolve) => {
    if (!useModelStore.getState().saving) return resolve()
    const off = useModelStore.subscribe((s) => {
      if (s.saving) return
      off()
      resolve()
    })
  })
}

// Keyed by the loaded piece's id, so the name is made again for each piece: a piece change keeps
// the popover open (§2.11), and the name in it is the name of the door it saves. The id is the
// loaded model's, not the store's modelId, which moves on while the next piece is still loading.
export function SaveStyle() {
  const open = useScreenStore((s) => s.saveOpen)
  const modelId = useModelStore((s) => s.model?.id)
  return open && modelId ? <SaveForm key={modelId} modelId={modelId} /> : null
}

function SaveForm({ modelId }: { modelId: string }) {
  const data = useDesignerData()
  const { model } = data
  const door = pieceDoor(data) // the piece saved is the whole piece: a cabinet's door picked is not it
  const words = data.cabinet ? CASES : DOORS
  // "Pocket door, 42 × 80": the piece's name and its width and height.
  const [name, setName] = useState(() => {
    const size = door?.size ?? model?.piece?.size
    return model ? model.name + (size ? `, ${frac(size[0]).s} × ${frac(size[1]).s}` : '') : ''
  })
  const saving = useRef(false)

  async function save() {
    const trimmed = name.trim()
    if (!trimmed || saving.current) return
    saving.current = true
    const screen = useScreenStore.getState()
    try {
      await posted()
      // Closed, or another piece opened, while the edits were posted: nothing is saved.
      if (!useScreenStore.getState().saveOpen || useModelStore.getState().model?.id !== modelId) return
      await saveToLibrary({ shelf: words.shelf, name: trimmed, model_id: modelId })
      screen.set({ saveOpen: false })
      screen.showToast(`Saved “${trimmed}” to the ${words.title}.`)
    } catch (e) {
      screen.showToast(e instanceof Error ? e.message : String(e))
    } finally {
      saving.current = false
    }
  }

  return (
    <div className="savepop" role="dialog" aria-label="Save as a new style">
      <label htmlFor="savename">Name on the {words.title}</label>
      <input
        id="savename"
        className="sin"
        value={name}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          void save()
        }}
      />
      <p className="fine">{words.fine}</p>
      <div className="rowbtns">
        <button className="btn primary" onClick={() => void save()}>
          Save to the {words.title}
        </button>
        <button className="btn" onClick={() => useScreenStore.getState().set({ saveOpen: false })}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// A door of a cabinet saved as a door style of its own (build 2a, Task 18), from its card: a name
// field and "Save this door as a new style". The server takes the door out of the cabinet (its block,
// `block_id`) and saves it on the Doors shelf. Like the popover it is not an edit, and waits for the
// edits still on their way; a refused save says why in the toast and keeps the name.
export function SaveCabinetDoor({ modelId, blockId, start }: { modelId: string; blockId: string; start: string }) {
  const [name, setName] = useState(start)
  const saving = useRef(false)

  async function save() {
    const trimmed = name.trim()
    if (!trimmed || saving.current) return
    saving.current = true
    const screen = useScreenStore.getState()
    try {
      await posted()
      if (useModelStore.getState().model?.id !== modelId) return // another piece opened while it waited
      await saveToLibrary({ shelf: 'doors', name: trimmed, model_id: modelId, block_id: blockId })
      screen.showToast('Saved to the Doors shelf.')
    } catch (e) {
      screen.showToast(e instanceof Error ? e.message : String(e))
    } finally {
      saving.current = false
    }
  }

  return (
    <>
      <label className="ch" htmlFor={`save-${blockId}`}>
        Name on the Doors shelf
      </label>
      <input
        id={`save-${blockId}`}
        className="sin"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          void save()
        }}
      />
      <div className="rowbtns">
        <button className="btn" disabled={!name.trim()} onClick={() => void save()}>
          Save this door as a new style
        </button>
      </div>
    </>
  )
}
