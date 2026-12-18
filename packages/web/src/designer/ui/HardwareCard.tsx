// The card for a picked piece of hardware (digest §4.6), ported from the mockup's hardware card
// (M:552-561, M:2021-2036): its name, the part and face it is on, its distances from the door's
// edges, the engine's warning when it sits over a tenon, and two buttons: "Put one on the other
// face too" (front and back only, until a twin is there) and "Take it off the door". Each button
// is one commit. Its distances are typed on the drawing (useHardwareDistance, for StageLabels).
// Read-only (a phone): where it is, and its warning; nothing to move it with or take it off.

import { useMemo } from 'react'
import { hardwareWarnings, WarningCode } from '@tenon/core'
import type { Model } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { Door } from '../model/door.js'
import { hardwareDistanceOps, hardwareFacing, hardwareWords, otherFaceOps, trayNote } from '../model/hardwarePlace.js'
import { useScreenStore } from '../screenStore.js'
import { BlockLine } from './BlockLine.js'
import { dismissRefusals, pickBlock, unpick } from './transitions.js'
import { useCommit } from './useCommit.js'

const MEASURED = 'Measured from the door’s edges, so it stays put when the door changes size. Click a violet number on the drawing to change one.'
export const DISTANCE_PARSE_ERROR = 'Type a distance in inches, 0 or more, like 36 or 2 1/2.'

type HwAxis = { id: string; axis: 'u' | 'v' }

// Typing a hardware distance on the drawing (digest §2.1, §2.4): starting closes the why popover
// and any refusal; a distance that doesn't read, or is under 0, is refused in the digest's words;
// any other moves the item, one update_hardware.
export function useHardwareDistance() {
  const commit = useCommit()
  return useMemo(() => {
    const screen = () => useScreenStore.getState()
    const refuse = (msg: string) => screen().set({ editing: null, localRefusal: { msg, key: null }, refusalKey: null })
    return {
      start({ id, axis }: HwAxis) {
        dismissRefusals()
        screen().set({ why: null, editing: { hw: id, axis } })
      },
      commit({ id, axis }: HwAxis, v: number) {
        if (!(v >= 0)) return refuse(DISTANCE_PARSE_ERROR)
        screen().set({ editing: null })
        const model = useModelStore.getState().model
        const ops = model ? hardwareDistanceOps(model, id, axis, v) : []
        if (ops.length > 0) void commit(ops)
      },
      refuse: () => refuse(DISTANCE_PARSE_ERROR),
      cancel: () => screen().set({ editing: null }),
    }
  }, [commit])
}

// The engine's over-a-tenon warnings for this one item: asked of the model with only it on.
function overTenon(model: Model, id: string): string[] {
  const hardware = model.hardware.filter((h) => h.id === id)
  return hardwareWarnings({ ...model, hardware })
    .filter((w) => w.code === WarningCode.HARDWARE_OVER_TENON)
    .map((w) => w.msg)
}

// A piece of hardware on a cabinet's part of no door (the case, a drawer box: one Claude placed, say):
// its name and the block it is in, with a step up to it (BlockLine), and the part and face it is on.
// Its distances are measured from a door's edges, and it is on no door, so the card gives none, and
// nothing to move it by; the engine's warnings about it stay.
export function HardwareFacts({ model, id, blockId, words }: { model: Model; id: string; blockId: string; words: string }) {
  const p = model.hardware.find((h) => h.id === id)
  if (!p) return null
  const { name } = trayNote(p.type)
  const { sub } = hardwareWords(model, null, id)
  return (
    <section className="card">
      <BlockLine title={`${name} · ${words}`} up={words} onUp={() => pickBlock(blockId)} />
      {sub && <p className="sub">{sub}</p>}
      {overTenon(model, id).map((msg) => (
        <p key={msg} className="warn">
          {msg}
        </p>
      ))}
    </section>
  )
}

// On a cabinet (build 2a, Task 18) the card's first line names the door it is on and steps up to it
// (BlockLine), and its distances are from that door's edges, as the engine measures them. A hinge an
// opening hung (its `placed_by`) is placed by its door's hinge side and size: the card says so, and
// has nothing to move it by or take it off with (the opening's card changes the door).
export const PLACED_NOTE = "Hung by the opening: its door's hinge side and size place it."

export function HardwareCard({ model, door, id, readOnly, cabinet = false }: { model: Model; door: Door; id: string; readOnly: boolean; cabinet?: boolean }) {
  const commit = useCommit()
  const p = model.hardware.find((h) => h.id === id)
  if (!p) return null

  const { name } = trayNote(p.type)
  const { sub, place } = hardwareWords(model, door, id)
  const twin = otherFaceOps(model, id)
  const other = hardwareFacing(model, p)?.sign === 1 ? 'back' : 'front'
  const mirror = () => {
    if (twin) void commit(twin, { toast: `Put a ${name.toLowerCase()} on the ${other} face too, in the same place.` })
  }
  const placed = (p.placed_by ?? null) !== null

  return (
    <section className="card">
      {cabinet ? (
        <BlockLine title={`${name} · ${door.name}`} up={door.name} onUp={() => pickBlock(door.block.id)} />
      ) : (
        <div className="cardhead">
          <h2>{name}</h2>
          <button className="lnk" onClick={unpick}>
            Show the whole door
          </button>
        </div>
      )}
      <p className="sub">{sub}</p>
      <p className="place">{place}</p>
      {placed && <p className="place">{PLACED_NOTE}</p>}
      {!readOnly && !placed && <p className="place">{MEASURED}</p>}
      {overTenon(model, id).map((msg) => (
        <p key={msg} className="warn">
          {msg}
        </p>
      ))}
      {!readOnly && !placed && (
        <div className="rowbtns">
          {twin && (
            <button className="btn" onClick={mirror}>
              Put one on the other face too
            </button>
          )}
          <button className="btn danger" onClick={() => void commit([{ op: 'remove_hardware', id }])}>
            Take it off the door
          </button>
        </div>
      )}
    </section>
  )
}
