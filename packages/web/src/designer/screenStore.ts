// What the designer screen shows that is not the piece itself (digest §8.2): the pick, hovers, the
// input being typed, the why popover, refusals the screen makes, the view, a cabinet's fronts shown or
// hidden, the close-up, the tray's armed item and the face a dragged one would drop on, the shelf (which
// one) and save popovers, the toast and the cut list's change marks. The piece, its history and the
// engine's refusals live in modelStore; nothing here is an op.

import { create } from 'zustand'
import type { HardwareType } from '@tenon/core'
import type { Why } from './model/why.js'
import type { JointMode } from './drawing/jointScene.js'

// What is picked (plan D7): a part (a board), a piece of hardware, a block (a door, a drawer's front or
// box, the face frame, the case), or an opening (a section of the face frame or of the case's interior,
// in its block). Null: nothing, the whole piece.
export type Pick = { part: string } | { hw: string } | { block: string } | { opening: { block: string; section: string } } | null

export interface ScreenState {
  pick: Pick
  hoverNum: string | null
  hoverPart: string | null
  hoverRow: string | null
  editing: { key: string; src: 'col' | 'draw' | 'card'; lid?: string } | { hw: string; axis: 'u' | 'v' } | null
  why: { x: number; y: number; stack: Why[] } | null
  localRefusal: { msg: string; key: string | null } | null // a refusal the screen makes (parse errors, haunch checks)
  refusalKey: string | null // the row a store refusal belongs to
  view: { yaw: number; pitch: number }
  apart: boolean
  fronts: boolean // a cabinet's doors and drawer fronts drawn (build 2a): hidden, its inside shows
  joint: { key: string; yaw: number; pitch: number } | null // the joint group up close (door.ts railOf)
  jointMode: JointMode
  armed: Armed | null // the tray item a click on a face places
  dropFace: { part: string; axis: number; sign: number } | null // the face a dragged item is over
  shelfOpen: boolean
  shelf: ShelfName // the shelf the shelf dialog shows
  saveOpen: boolean
  noteEdit: boolean
  toast: { msg: string; n: number } | null
  flash: { keys: string[]; n: number } | null // cut rows that just changed
  changed: { items: string[]; n: number } | null // "What changed in the cut list"
  set(p: Partial<ScreenState>): void
  reset(): void // on piece change
  showToast(msg: string): void
}

// A tray item armed to place: which item (the tray's key for it) and what it places.
export interface Armed {
  key: string
  type: HardwareType
}

// The shelves a piece starts from: doors, and cabinets (the Cases shelf).
export type ShelfName = 'doors' | 'cases'

export const TOAST_MS = 2800

// What a piece change clears (digest §2.11): everything that points into the piece. The view, the
// close-up's mode, apart, the fronts, the open popovers and the toast stay.
const PIECE_STATE = {
  pick: null,
  hoverNum: null,
  hoverPart: null,
  hoverRow: null,
  editing: null,
  why: null,
  localRefusal: null,
  refusalKey: null,
  joint: null,
  armed: null,
  dropFace: null,
  noteEdit: false,
  flash: null,
  changed: null,
} satisfies Partial<ScreenState>

let toasts = 0

export const useScreenStore = create<ScreenState>((set, get) => ({
  ...PIECE_STATE,
  view: { yaw: 30, pitch: 14 },
  apart: false,
  fronts: true,
  jointMode: 'apart',
  shelfOpen: false,
  shelf: 'doors',
  saveOpen: false,
  toast: null,
  set: (p) => set(p),
  reset: () => set(PIECE_STATE),
  // Shown for TOAST_MS; a newer toast replaces it, and only the newest one's timer clears it.
  showToast(msg) {
    const n = ++toasts
    set({ toast: { msg, n } })
    setTimeout(() => {
      if (get().toast?.n === n) set({ toast: null })
    }, TOAST_MS)
  },
}))
