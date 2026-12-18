// The drawing-first designer screen at /designer/:modelId (digest §1): the top bar over three
// columns (your numbers, the drawing, the picked part and the cut list) over the hardware tray.
// One column at 1100px and below, the drawing first. On a phone (useIsMobile) the screen only
// reads the piece: no numbers column, tray, save popover or shelves, and the rest is told
// `readOnly`, so it offers nothing that changes the piece (spec §5.5). Later parts of the build
// fill the slots.
// The screen's one Escape handler is here (§2.14); the rest of the screen only sets state. The
// tray asks the stage where on a face a dragged item was let go (`hitAt`).
// ⌘K opens the app's command palette, here as in the classic designer. The palette closes on
// Escape itself, and first: its dialog takes the key on the way down (capture) and marks it
// handled, which the screen's handler leaves alone.

import '@fontsource-variable/instrument-sans/wdth.css' // bundled, so the PWA has it offline
import '../designer.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { findNumber, SPLIT_OWNED } from '@tenon/core'
import type { NamedNumber } from '@tenon/core'
import { useAppCtx } from '../../lib/AppContext.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useCabinetSources } from '../../lib/useCabinetSources.js'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { useIsMobile } from '../../lib/useIsMobile.js'
import { CommandPalette } from '../../ui/CommandPalette.js'
import { boardDimKey } from '../drawing/dims.js'
import { isCabinet } from '../model/cabinet.js'
import type { HitAt } from '../model/hardwarePlace.js'
import { useScreenStore } from '../screenStore.js'
import { Card } from './Card.js'
import { ChangeStrip } from './ChangeStrip.js'
import { CutPanel } from './CutPanel.js'
import { HardwareTray } from './HardwareTray.js'
import { NumbersColumn, rowKeys } from './NumbersColumn.js'
import { SaveStyle } from './SaveStyle.js'
import { OpenShelf } from './Shelf.js'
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
  const readOnly = useIsMobile()
  const ctx = useAppCtx()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), [])
  usePieceChanges()
  useRemoteRefusals()
  useHowIBuild({ revalidate: true }) // new parts start from How I build, which may have been changed in another tab
  const cabinet = useModelStore((s) => s.model !== null && isCabinet(s.model))
  useCabinetSources({ revalidate: true, skip: !cabinet }) // and a cabinet's new door, hinge and slide from the library, read again too

  // A piece opened (or another tab): nothing on screen points into it yet.
  useEffect(() => {
    if (!modelId) return
    useScreenStore.getState().reset()
    void useModelStore.getState().load(modelId)
  }, [modelId])

  // Live updates from Claude and other windows (§3.3).
  useEffect(() => useModelStore.getState().connectEvents(), [])

  useEscape()
  useKeys(readOnly, togglePalette)

  // A screen that turns read-only (a phone turned from landscape to portrait) drops what was
  // being changed: an input, armed hardware, the note editor, a refusal and its fix, the save
  // popover and the open shelf.
  useEffect(() => {
    if (!readOnly) return
    dismissRefusals()
    useScreenStore.getState().set({ editing: null, armed: null, noteEdit: false, saveOpen: false, shelfOpen: false })
  }, [readOnly])

  return (
    <div className="dz">
      <TopBar readOnly={readOnly} />
      <div className="main">
        {!readOnly && <NumbersColumn />}
        <Stage hitAt={hitAt} readOnly={readOnly} />
        <aside className="side" aria-label="The picked part and the cut list">
          {!readOnly && cabinet && <LibraryUnread />}
          <Card readOnly={readOnly} />
          <CutPanel readOnly={readOnly} />
          <ChangeStrip />
        </aside>
      </div>
      {!readOnly && <HardwareTray hitAt={hitAt} />}
      {!readOnly && <SaveStyle />}
      {!readOnly && <OpenShelf />}
      <Toast />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} ctx={ctx} />
    </div>
  )
}

// The library couldn't be read on a cabinet (final review M8): said over the card, with Try again, so
// the controls never wait with no words. An edit that takes a door, a hinge or a slide from it is
// refused in words until it answers, and the others go ahead (useBlockEdit); the window taking the
// focus reads again too (useCabinetSources).
function LibraryUnread() {
  const { failed, retry } = useCabinetSources()
  if (!failed) return null
  return (
    <p className="warn unread" role="status">
      {"The library couldn't be read, so changes that take a door, a hinge or a slide from it are waiting. "}
      <button className="lnk" onClick={retry}>
        Try again
      </button>
    </p>
  )
}

// Escape closes one thing, the first of these that is open (digest §2.14): the why popover, the
// refusal, the save popover, the open shelf, the hardware armed to place, the note editor, the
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

// The screen's other keys. ⌘K / Ctrl+K opens and shuts the command palette, from anywhere and on a
// phone too (it goes places; it changes nothing on the piece). ⌘Z / Ctrl+Z and ⇧⌘Z / Ctrl+Shift+Z
// are the top bar's Undo and Redo: the same store calls, so usePieceChanges clears the same things.
// Not on a phone, and not while a field has the focus, where the browser undoes the typing; the
// key is taken from the browser only when there is a step to undo or redo.
function useKeys(readOnly: boolean, togglePalette: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 'k' && !e.shiftKey) {
        e.preventDefault()
        togglePalette()
        return
      }
      if (key !== 'z' || readOnly || typing(e.target)) return
      const s = useModelStore.getState()
      if ((e.shiftKey ? s.redoStack : s.undoStack).length === 0) return
      e.preventDefault()
      void (e.shiftKey ? s.redo() : s.undo())
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [readOnly, togglePalette])
}

// Whether the key went to a field that takes typing.
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

// Every number a refusal can be about: the column's rows, the numbers a split owns (on its divider's
// card), each board's own sizes and the haunches of a frame door's top and bottom rails.
function refusalTargets(d: DesignerData): Set<string> {
  const keys = rowKeys(d.model, d.door, d.scope)
  // In a cabinet, those the picked block reads (a name several blocks have is the picked one's).
  const model = d.model
  const reads = (n: NamedNumber): boolean => !model || !d.scope || findNumber(model, d.scope.block, n.name) === n
  for (const n of model?.piece?.numbers ?? []) if (SPLIT_OWNED.test(n.name) && reads(n)) keys.add(n.name)
  for (const b of d.model?.boards ?? []) for (const dim of ['l', 'w', 't'] as const) keys.add(boardDimKey(b.id, dim))
  for (const r of d.door?.kind === 'frame' ? d.door.groups : []) if (r.which !== 'divider') keys.add(`haunch:${r.which}`)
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
        const before = refusalTargets(designerData(prev.model, optsRef.current, screen.pick))
        const after = refusalTargets(designerData(s.model, optsRef.current, screen.pick))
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
