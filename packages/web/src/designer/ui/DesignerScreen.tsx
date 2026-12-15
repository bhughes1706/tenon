// The drawing-first designer screen at /designer/:modelId (digest §1): the top bar over three
// columns (your numbers, the drawing, the picked part and the cut list) over the hardware tray.
// One column at 1100px and below, the drawing first. Later parts of the build fill the slots.

import '@fontsource-variable/instrument-sans/wdth.css' // bundled, so the PWA has it offline
import '../designer.css'
import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { useModelStore } from '../../lib/modelStore.js'
import { useScreenStore } from '../screenStore.js'
import { Toast } from './Toast.js'
import { TopBar } from './TopBar.js'
import { usePieceChanges } from './useCommit.js'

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

  return (
    <div className="dz">
      <TopBar />
      <div className="main">
        <aside className="nums" aria-label="Your numbers" />
        <StageSlot />
        <aside className="side" aria-label="The picked part and the cut list" />
      </div>
      <footer className="tray" aria-label="Hardware to place" />
      <Toast />
    </div>
  )
}

// The drawing's place, until the stage is built: what to do with an empty piece, or why there
// is no piece.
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
    </section>
  )
}
