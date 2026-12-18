// How the screen moves between the whole door, a picked part and a joint up close (digest §2.4,
// §3.1, §2.15): each move's state in one place, so every way in and out does the same.
//   - Picking (on the drawing, from the cut list, from the hardware list) and going back to the
//     whole piece close the close-up, the why popover, the note editor and any input.
//   - Opening a joint up close turns it to the corner and closes the why popover, any input, the
//     armed hardware and any refusal. How it is shown (apart, together, cut in half) stays from
//     last time.
//   - Leaving the close-up ("Whole door", the card's link, Escape, reaching for hardware) keeps
//     the pick.
//   - Arming a tray item (a click or Enter on it) leaves the close-up too; arming it again, or
//     Cancel, or Escape, disarms it.
// None of these is an undo step: they change only the screen's own state.

import { useModelStore } from '../../lib/modelStore.js'
import { useScreenStore } from '../screenStore.js'
import type { Armed, ScreenState } from '../screenStore.js'

// How a close-up opens (digest §3.1): turned to the corner, a little from above.
export const CLOSE_UP_VIEW = { yaw: -32, pitch: 22 } as const

const screen = () => useScreenStore.getState()

// OK, and Escape: both refusals go (the screen's and the engine's), and the row loses its mark.
export function dismissRefusals(): void {
  screen().set({ localRefusal: null, refusalKey: null })
  const store = useModelStore.getState()
  if (store.refusal) store.dismissRefusal()
}

// The joint of the group `key` (door.ts railOf) up close, from the corner. The caller knows the
// door has that group.
export function openJoint(key: string): void {
  dismissRefusals()
  screen().set({ joint: { key, ...CLOSE_UP_VIEW }, why: null, editing: null, armed: null })
}

// Back to the whole door, the pick kept. The hardware tray calls this when an item is reached for.
export function leaveCloseUp(): void {
  screen().set({ joint: null, why: null, editing: null })
}

function pick(p: ScreenState['pick']): void {
  screen().set({ pick: p, why: null, noteEdit: false, editing: null, joint: null })
}

export const pickPart = (id: string): void => pick({ part: id })
export const pickHardware = (id: string): void => pick({ hw: id })
// A block of a cabinet (a door, a drawer's front or box, the face frame, the case), and an opening:
// a section of the face frame, or of the case's interior.
export const pickBlock = (id: string): void => pick({ block: id })
export const pickOpening = (block: string, section: string): void => pick({ opening: { block, section } })
// Nothing picked: the whole piece.
export const unpick = (): void => pick(null)

// A tray item to place with a click on a face of the door (digest §2.12), or none when it was the
// one armed already. Arming one item disarms another.
export function arm(item: Armed): void {
  if (screen().joint) leaveCloseUp()
  screen().set({ armed: screen().armed?.key === item.key ? null : item })
}

export const disarm = (): void => screen().set({ armed: null })

// A person who asked for less motion gets no flash and no easing.
export const reducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
