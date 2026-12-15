// The drawing-first designer screen at /designer/:modelId (digest §1): the top bar over three
// columns (your numbers, the drawing, the picked part and the cut list) over the hardware tray.
// One column at 1100px and below, the drawing first. Later parts of the build fill the slots.
// The screen's one Escape handler is here (§2.14); the rest of the screen only sets state.

import '@fontsource-variable/instrument-sans/wdth.css' // bundled, so the PWA has it offline
import '../designer.css'
import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { useModelStore } from '../../lib/modelStore.js'
import { useScreenStore } from '../screenStore.js'
import { NumbersColumn } from './NumbersColumn.js'
import { dismissRefusals, Refusal } from './Refusal.js'
import { Toast } from './Toast.js'
import { TopBar } from './TopBar.js'
import { usePieceChanges } from './useCommit.js'
import { WhyPopover } from './WhyPopover.js'

export function DesignerScreen() {
  const { modelId } = useParams()
  usePieceChanges()

  // A piece opened (or another tab): nothing on screen points into it yet.
  useEffect(() => {
    if (!modelId) return
    useScreenStore.getState().reset()
    void useModelStore.getState().load(modelId)
  }, [modelId])

  // Live updates from Claude and other windows (§3.3).
  useEffect(() => useModelStore.getState().connectEvents(), [])

  useEscape()

  return (
    <div className="dz">
      <TopBar />
      <div className="main">
        <NumbersColumn />
        <StageSlot />
        <aside className="side" aria-label="The picked part and the cut list" />
      </div>
      <footer className="tray" aria-label="Hardware to place" />
      <Toast />
    </div>
  )
}

// Escape closes one thing, the first of these that is open (digest §2.14): the why popover, the
// refusal, the save popover, the Doors shelf, the hardware armed to place, the note editor, the
// close-up. With nothing open the key is left alone. An input being typed in cancels itself and
// keeps the key (InlineInch); so does anything that took it first (a menu closing).
function escapeOne(): boolean {
  const s = useScreenStore.getState()
  if (s.editing) return false
  if (s.why) s.set({ why: null })
  else if (s.localRefusal || useModelStore.getState().refusal) dismissRefusals()
  else if (s.saveOpen) s.set({ saveOpen: false })
  else if (s.shelfOpen) s.set({ shelfOpen: false })
  else if (s.armed) s.set({ armed: null })
  else if (s.noteEdit) s.set({ noteEdit: false })
  else if (s.joint) s.set({ joint: null })
  else return false
  return true
}

function useEscape(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (escapeOne()) e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}

// The drawing's place, until the stage is built: what to do with an empty piece, or why there
// is no piece; the refusal and the why popover over it.
function StageSlot() {
  const model = useModelStore((s) => s.model)
  const loading = useModelStore((s) => s.loading)
  const error = useModelStore((s) => s.error)
  const empty = !loading && model !== null && model.boards.length === 0
  return (
    <section className="stage" aria-label="The door">
      {empty && (
        <div className="stagenote">
          <p>This piece is empty. Start from a door on the Doors shelf.</p>
          <button className="btn" onClick={() => useScreenStore.getState().set({ shelfOpen: true, saveOpen: false, why: null })}>
            Doors shelf
          </button>
        </div>
      )}
      {!loading && !model && error && (
        <div className="stagenote">
          <p>{error}</p>
        </div>
      )}
      <Refusal />
      <WhyPopover />
    </section>
  )
}
