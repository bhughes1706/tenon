// The drawing-first designer screen at /designer/:modelId (digest §1): the top bar over three
// columns (your numbers, the drawing, the picked part and the cut list) over the hardware tray.
// One column at 1100px and below, the drawing first. Later parts of the build fill the slots.
// The screen's one Escape handler is here (§2.14); the rest of the screen only sets state. The
// tray asks the stage where on a face a dragged item was let go (`hitAt`).

import '@fontsource-variable/instrument-sans/wdth.css' // bundled, so the PWA has it offline
import '../designer.css'
import { useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { useModelStore } from '../../lib/modelStore.js'
import { boardDimKey } from '../drawing/dims.js'
import type { HitAt } from '../model/hardwarePlace.js'
import { useScreenStore } from '../screenStore.js'
import { Card } from './Card.js'
import { ChangeStrip } from './ChangeStrip.js'
import { CutPanel } from './CutPanel.js'
import { DoorsShelf } from './DoorsShelf.js'
import { HardwareTray } from './HardwareTray.js'
import { NumbersColumn, rowKeys } from './NumbersColumn.js'
import { SaveStyle } from './SaveStyle.js'
import { Stage } from './Stage.js'
import { Toast } from './Toast.js'
import { TopBar } from './TopBar.js'
import { disarm, dismissRefusals, leaveCloseUp } from './transitions.js'
import { usePieceChanges } from './useCommit.js'
import { designerData, useCutlistOpts } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

export function DesignerScreen() {
  const { modelId } = useParams()
  const hitAt = useRef<HitAt | null>(null)
  usePieceChanges()
  useRemoteRefusals()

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
        <Stage hitAt={hitAt} />
        <aside className="side" aria-label="The picked part and the cut list">
          <Card />
          <CutPanel />
          <ChangeStrip />
        </aside>
      </div>
      <HardwareTray hitAt={hitAt} />
      <SaveStyle />
      <DoorsShelf />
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
  else if (s.armed) disarm()
  else if (s.noteEdit) s.set({ noteEdit: false })
  else if (s.joint) leaveCloseUp()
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

// Every number a refusal can be about: the column's rows, each board's own sizes and the
// haunches of a frame door's top and bottom rails.
function refusalTargets(d: DesignerData): Set<string> {
  const keys = rowKeys(d.model, d.door)
  for (const b of d.model?.boards ?? []) for (const dim of ['l', 'w', 't'] as const) keys.add(boardDimKey(b.id, dim))
  for (const r of d.door?.kind === 'frame' ? d.door.rails : []) if (r.which !== 'mid') keys.add(`haunch:${r.which}`)
  return keys
}

// Another writer's change can take away the number a refusal is about (a middle rail removed):
// the refusal goes with it, and one about a number still there stays (Review Focus 2). A resync
// that brought its own refusal keeps it. usePieceChanges does the rest of the clean-up.
function useRemoteRefusals(): void {
  const cutOpts = useCutlistOpts()
  const optsRef = useRef(cutOpts)
  optsRef.current = cutOpts

  useEffect(
    () =>
      useModelStore.subscribe((s, prev) => {
        if (s.commit.n === prev.commit.n || s.commit.kind !== 'remote') return
        const screen = useScreenStore.getState()
        const before = refusalTargets(designerData(prev.model, optsRef.current))
        const after = refusalTargets(designerData(s.model, optsRef.current))
        const gone = (key: string | null | undefined): boolean => !!key && before.has(key) && !after.has(key)
        if (screen.localRefusal && gone(screen.localRefusal.key)) screen.set({ localRefusal: null })
        if (s.refusal && s.refusal === prev.refusal && gone(screen.refusalKey)) {
          screen.set({ refusalKey: null })
          s.dismissRefusal()
        }
      }),
    [],
  )
}
