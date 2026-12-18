// One edit = one batch = one undo step. Every change on the designer screen goes through useCommit:
// the batch goes to modelStore.dispatch, which checks it with the engine and applies it at once,
// and the screen does what the mockup's commitDoc did (digest §2.15). usePieceChanges does the
// screen's part when the piece changes any other way: undo, redo (§2.8), or another writer.

import { useCallback, useEffect, useRef } from 'react'
import { withNames } from '@tenon/core'
import type { CutlistOpts, Model, Op } from '@tenon/core'
import { EXTERNAL_TOAST, RECONNECTED_TOAST, useModelStore } from '../../lib/modelStore.js'
import { pickAfter } from '../model/cabinet.js'
import { describeChanges } from '../model/changes.js'
import type { CutRowView } from '../model/cutView.js'
import { closeUpRail } from '../model/door.js'
import type { Door } from '../model/door.js'
import { useScreenStore } from '../screenStore.js'
import type { ScreenState } from '../screenStore.js'
import { designerData, useCutlistOpts } from './useDesignerData.js'

export const REMOTE_TOAST = 'Claude or another window changed this piece.'
const FLASH_MS = 1300 // a changed cut row's flash
const STRIP_MS = 7000 // "What changed in the cut list"

let marks = 0 // numbers each commit's flash and strip, so only its own timers clear them

// After the model changed from `was` to `now` (the store's models): the pick falls back when what it
// names is gone (cabinet.ts pickAfter: on a door, to nothing; on a cabinet, to the nearest block still
// there), or goes with `unpick` (an undo or a redo); the note editor goes with a pick that moves; and
// the close-up goes when its rail is gone from the door the pick is now in.
function stillThere(s: ScreenState, was: Model | null, now: Model | null, opts: CutlistOpts, unpick = false): Partial<ScreenState> {
  const out: Partial<ScreenState> = {}
  const pick = unpick ? null : pickAfter(s.pick, designerData(was, opts).model, designerData(now, opts).model)
  if (pick !== s.pick) Object.assign(out, { pick, noteEdit: false })
  const { door } = designerData(now, opts, pick)
  if (s.joint && !(door && closeUpRail(door, s.joint.key))) out.joint = null
  return out
}

// The cut rows a commit changed: new ones, and those whose count or size moved at 1/64″, the
// test describeChanges uses.
function changedKeys(oldRows: CutRowView[], newRows: CutRowView[]): string[] {
  const sig = (r: CutRowView) => [r.qty, r.l, r.w, r.t].map((x) => Math.round(x * 64)).join(',')
  const old = new Map(oldRows.map((r) => [r.key, sig(r)]))
  return newRows.filter((r) => old.get(r.key) !== sig(r)).map((r) => r.key)
}

// `ops` on a model with a block record (a door), then the renames its layout calls for and the
// relabels that follow from them (core's withNames: a door made shorter loses its lock rail, a hinge
// makes a hinge stile, and a set divider's "Lock rail, centre from the bottom" says what the rail is
// now called, whoever named it). A layout edit's batch already ends with its own, so it brings none
// again; one that doesn't (a joint, a size, a hinge, a rename by hand) does, in the same batch, so it
// is still one undo step. Nothing more when the engine would refuse the batch: its refusal is the
// batch's alone.
function withPartNames(model: Model | null, ops: Op[]): Op[] {
  if (!model?.blocks?.length) return ops
  return withNames(model, ops)
}

// Commits `ops` as one undo step. `key` is the number (or row) the edit is about: a refusal is
// shown against it. `toast` is said once the server has taken the batch. Resolves with the
// server's answer; the screen changes as soon as the engine on this side accepts or refuses.
export function useCommit(): (ops: Op[], opts?: { key?: string; toast?: string }) => Promise<boolean> {
  const cutOpts = useCutlistOpts()
  return useCallback(
    async (ops, { key, toast } = {}) => {
      const was = useModelStore.getState()
      const sent = was.dispatch(withPartNames(was.model, ops)) // checked and applied (or refused) before it returns
      const now = useModelStore.getState()
      const screen = useScreenStore.getState()
      const refused = () => screen.set({ refusalKey: key ?? null, editing: null, localRefusal: null })

      if (now.commit.n !== was.commit.n && now.commit.kind === 'edit' && was.model) {
        const old = designerData(was.model, cutOpts)
        const next = designerData(now.model, cutOpts)
        const oldRows = old.cutRows?.rows ?? []
        const newRows = next.cutRows?.rows ?? []
        const items = describeChanges(oldRows, newRows)
        const mark = ++marks
        screen.set({
          ...stillThere(screen, was.model, now.model, cutOpts),
          why: null,
          editing: null,
          noteEdit: false,
          localRefusal: null,
          refusalKey: null,
          flash: { keys: changedKeys(oldRows, newRows), n: mark },
          changed: items.length > 0 ? { items, n: mark } : screen.changed,
        })
        setTimeout(() => {
          if (useScreenStore.getState().flash?.n === mark) useScreenStore.getState().set({ flash: null })
        }, FLASH_MS)
        if (items.length > 0) {
          setTimeout(() => {
            if (useScreenStore.getState().changed?.n === mark) useScreenStore.getState().set({ changed: null })
          }, STRIP_MS)
        }
      } else if (now.refusal && now.refusal !== was.refusal) {
        refused()
      }

      const ok = await sent
      const after = useModelStore.getState()
      // The server turned down what this side took: the model it sent back came with its refusal.
      if (!ok && after.refusal && after.refusal !== now.refusal) refused()
      if (ok && toast) useScreenStore.getState().showToast(toast)
      return ok
    },
    [cutOpts],
  )
}

export interface DoorEditOpts {
  key?: string // the number the edit is about (see useCommit)
  toast?: string | ((ops: Op[]) => string | undefined) // said once saved; a function is given the batch
}

// An edit's batch through useCommit, the one place that tells whether the engine took it (the
// door edits here, the layout edits in useBlockEdit). True when the engine on this side took the
// batch; false when there was nothing to change (no batch is sent, so no undo step) or the engine
// refused (its refusal is on screen), so a caller that goes on to open something can tell.
export function useSendBatch(): (ops: Op[], opts?: DoorEditOpts) => boolean {
  const commit = useCommit()
  return useCallback(
    (ops, { key, toast } = {}) => {
      if (ops.length === 0) return false
      const n = useModelStore.getState().commit.n
      void commit(ops, { key, toast: typeof toast === 'function' ? toast(ops) : toast })
      return useModelStore.getState().commit.n !== n // dispatch checks and applies before it returns
    },
    [commit],
  )
}

// A choice on the door as it is when it is made: `build` says what changes, from the latest model
// and its door (one click after another each see the one before; in a cabinet, the door the pick is
// in), and the batch goes out through useSendBatch. False as well when there is no door.
export function useDoorEdit(): (build: (model: Model, door: Door) => Op[], opts?: DoorEditOpts) => boolean {
  const send = useSendBatch()
  const cutOpts = useCutlistOpts()
  return useCallback(
    (build, opts) => {
      const now = designerData(useModelStore.getState().model, cutOpts, useScreenStore.getState().pick)
      return now.model && now.door ? send(build(now.model, now.door), opts) : false
    },
    [send, cutOpts],
  )
}

// Undo and redo swap the piece: the pick, why, refusals, input and strip go, with no flash; the
// close-up stays if its rail is still there (§2.8). Another writer's change (and every resync to
// the server's model) keeps what still points somewhere, closes why and the input, drops the
// strip, and says the piece changed. A resync that brought a refusal or an error says nothing
// more: the refusal or the "Not saved" line already does. The toast is the screen's own words,
// in place of the store's (written for the classic designer); a reconnect that found the piece
// as it was keeps the store's ("Reconnected — model refreshed").
export function usePieceChanges(): void {
  const cutOpts = useCutlistOpts()
  const optsRef = useRef(cutOpts)
  optsRef.current = cutOpts

  useEffect(
    () =>
      useModelStore.subscribe((s, prev) => {
        if (s.commit.n === prev.commit.n) return
        const { kind } = s.commit
        if (kind !== 'undo' && kind !== 'redo' && kind !== 'remote') return
        const screen = useScreenStore.getState()
        const swapped = { why: null, editing: null, changed: null, flash: null }

        if (kind !== 'remote') {
          const there = stillThere(screen, prev.model, s.model, optsRef.current, true)
          screen.set({ ...swapped, ...there, pick: null, noteEdit: false, localRefusal: null, refusalKey: null })
          return
        }
        screen.set({ ...swapped, ...stillThere(screen, prev.model, s.model, optsRef.current) })
        const storeToast = s.toast !== null && s.toast !== prev.toast ? s.toast : null
        if (storeToast) s.dismissToast()
        const explained = (s.refusal !== null && s.refusal !== prev.refusal) || (s.error !== null && s.error !== prev.error)
        if (explained) return
        // Decided from why the store replaced the model, not from the rev alone: with a post of
        // ours out, the model on screen is our optimistic one, whose rev a 409's fresh model can
        // share. A reconnect is another writer's only if the rev moved with none of ours out.
        const theirs =
          storeToast === EXTERNAL_TOAST ||
          (s.model?.rev !== prev.model?.rev && !(storeToast === RECONNECTED_TOAST && prev.saving))
        if (theirs) screen.showToast(REMOTE_TOAST)
        else if (storeToast) screen.showToast(storeToast)
      }),
    [],
  )
}
