// The hardware tray along the bottom of the screen (digest §1.6, §2.12): the library's hardware
// shelf as items to place on the door, or the starter hardware when the library can't be read.
// Ported from the tray markup (M:658-670) and the tray block (M:2136-2318).
//   - A click on an item (no drag), Enter or Space arms it: the next click on a face of the
//     door places it (Stage). Pressed again, Cancel or Escape disarms it; arming one disarms
//     another; reaching for an item leaves the close-up.
//   - A drag (more than 5px) takes a ghost along, "Place: flush cup pull", lights the face under
//     the pointer (found with elementFromPoint; hardware faces don't count) and places the item on
//     the face it is let go over; let go anywhere else, nothing happens.
// Placing is one commit; the new item is picked, so its card shows. A drop the engine refuses (on
// a panel, on a copy) shows its refusal and disarms. The tray is for doors: a piece that isn't one
// gets an empty tray. It offers what is placed by hand only: slides and concealed hinges are placed by
// a cabinet's fills (hardwarePlace fillPlaces), so they are left off it.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { STARTER_HARDWARE } from '@tenon/core'
import type { HardwareType } from '@tenon/core'
import { listLibrary } from '../../lib/libraryApi.js'
import { useModelStore } from '../../lib/modelStore.js'
import { faceOf, fillPlaces, placeFromHit, trayNote } from '../model/hardwarePlace.js'
import type { FaceHit, HitAt } from '../model/hardwarePlace.js'
import { useScreenStore } from '../screenStore.js'
import type { Armed } from '../screenStore.js'
import { arm, leaveCloseUp, pickHardware } from './transitions.js'
import { useCommit } from './useCommit.js'
import { designerData, pieceDoor, useCutlistOpts, useDesignerData } from './useDesignerData.js'

const HINT = 'Drag hardware onto a face of the door, or click one and then click a face.'
const DRAG_PX = 5 // a press that moves less than this is a click

// The tray's icons, drawn in a 40 × 40 box (M:745-752). `kind` is an open word (a slide, a concealed
// hinge): one with no icon of its own is drawn as the knob.
const ICONS: Record<string, string> = {
  pocket_hanger: 'M8 25h24v6H8z M12 11h4v14h-4z M24 11h4v14h-4z M9 7h22v5H9z',
  flush_pull: 'M8 20a12 12 0 1 0 24 0a12 12 0 1 0 -24 0z M13 20a7 7 0 1 0 14 0a7 7 0 1 0 -14 0z',
  edge_pull: 'M15 4h10v32H15z M18 8h4v24h-4z',
  butt_hinge: 'M5 9h13v22H5z M22 9h13v22H22z M18 8h4v24h-4z',
  knob: 'M9 20a11 11 0 1 0 22 0a11 11 0 1 0 -22 0z M15 20a5 5 0 1 0 10 0a5 5 0 1 0 -10 0z',
  bar_pull: 'M3 15h34v6H3z M8 21h5v9H8z M27 21h5v9h-5z',
}
const iconOf = (kind: string): string => (Object.hasOwn(ICONS, kind) ? ICONS[kind] : ICONS.knob)

// What the stage's hint says while an item is armed (digest §1.3).
export const armedHint = (t: HardwareType): string =>
  `Click a face of the door to place the ${trayNote(t).name.toLowerCase()}. It snaps to the middle of a stile and to 36″ up.`

// The library's hardware shelf, in its order; the starter hardware if it can't be read. Either way
// without what a fill places (fillPlaces).
function useTrayItems(): Armed[] {
  const [items, setItems] = useState<Armed[]>([])
  useEffect(() => {
    let gone = false
    const starters = (): Armed[] => STARTER_HARDWARE.map((type, i) => ({ key: `starter:${i}`, type }))
    listLibrary('hardware')
      .then((shelf) => shelf.flatMap((s): Armed[] => (s.hardware_type ? [{ key: s.id, type: s.hardware_type }] : [])))
      .catch(starters)
      .then((found) => {
        if (!gone) setItems(found.filter((item) => !fillPlaces(item.type)))
      })
    return () => {
      gone = true
    }
  }, [])
  return items
}

// Places `type` where the pointer hit a face of the door, as one commit, and picks it; a place
// the engine refuses shows its refusal. Either way the tray is disarmed. The stage's armed click
// and the tray's drop both come here.
export function usePlaceHardware(): (type: HardwareType, hit: FaceHit) => void {
  const commit = useCommit()
  const opts = useCutlistOpts()
  return useCallback(
    (type, hit) => {
      const data = designerData(useModelStore.getState().model, opts)
      const { model } = data
      const door = pieceDoor(data) // the tray places on a door on its own, not on a cabinet's doors
      const screen = useScreenStore.getState()
      if (!model) return
      const out = placeFromHit(model, door, hit, type)
      if ('refusal' in out) {
        screen.set({ armed: null, editing: null, localRefusal: { msg: out.refusal, key: null }, refusalKey: null })
        return
      }
      screen.set({ armed: null })
      const n = useModelStore.getState().commit.n
      void commit(out.ops)
      const [op] = out.ops
      // dispatch checks and applies before it returns: picked once it is on the door
      if (useModelStore.getState().commit.n !== n && op.op === 'add_hardware' && op.placement.id) pickHardware(op.placement.id)
    },
    [commit, opts],
  )
}

type Drag = { item: Armed; x0: number; y0: number; moved: boolean }

// The face of the door under a point of the screen, if any.
const faceAt = (x: number, y: number) => (typeof document.elementFromPoint === 'function' ? faceOf(document.elementFromPoint(x, y)) : null)

// `hitAt`: the stage's, for where on a face an item is let go.
export function HardwareTray({ hitAt }: { hitAt: RefObject<HitAt | null> }) {
  const door = pieceDoor(useDesignerData()) // a door on its own: the tray is for doors, not yet for a cabinet
  const items = useTrayItems()
  const armed = useScreenStore((s) => s.armed)
  const place = usePlaceHardware()
  const drag = useRef<Drag | null>(null)
  const [ghost, setGhost] = useState<{ name: string; x: number; y: number } | null>(null)
  const screen = () => useScreenStore.getState()

  const drop = (face: ReturnType<typeof faceAt>) => {
    const was = screen().dropFace
    const same = was && face && was.part === face.part && was.axis === face.axis && was.sign === face.sign
    if (!same && (was || face)) screen().set({ dropFace: face })
  }
  const onDown = (item: Armed) => (ev: ReactPointerEvent<HTMLButtonElement>) => {
    if (ev.button !== 0) return
    try {
      ev.currentTarget.setPointerCapture?.(ev.pointerId)
    } catch {
      // a pointer that is already gone
    }
    if (screen().joint) leaveCloseUp()
    drag.current = { item, x0: ev.clientX, y0: ev.clientY, moved: false }
  }
  const onMove = (ev: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < DRAG_PX)) return
    if (!d.moved && screen().armed) screen().set({ armed: null })
    d.moved = true
    setGhost({ name: trayNote(d.item.type).name, x: ev.clientX, y: ev.clientY })
    drop(faceAt(ev.clientX, ev.clientY))
  }
  const onUp = (ev: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) {
      arm(d.item)
      return
    }
    const face = faceAt(ev.clientX, ev.clientY)
    setGhost(null)
    drop(null)
    const hit = face && hitAt.current?.(face, ev.clientX, ev.clientY)
    if (hit) place(d.item.type, hit)
  }
  const onCancel = () => {
    drag.current = null
    setGhost(null)
    drop(null)
  }
  const onKey = (item: Armed) => (ev: KeyboardEvent<HTMLButtonElement>) => {
    if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return
    ev.preventDefault()
    arm(item)
  }

  return (
    <footer className="tray" aria-label="Hardware to place">
      {door && items.length > 0 && (
        <>
          <p className="trayhint">{HINT}</p>
          <div className="hwlist">
            {items.map((item) => {
              const { name, note } = trayNote(item.type)
              return (
                <button
                  key={item.key}
                  className="hwb"
                  aria-pressed={armed?.key === item.key}
                  onKeyDown={onKey(item)}
                  onPointerDown={onDown(item)}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={onCancel}
                >
                  <svg viewBox="0 0 40 40" aria-hidden="true">
                    <path d={iconOf(item.type.kind)} />
                  </svg>
                  <span>
                    <span className="hwn">{name}</span>
                    <span className="hws">{note}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
      {ghost && (
        <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>
          {`Place: ${ghost.name.toLowerCase()}`}
        </div>
      )}
    </footer>
  )
}
