// A layout edit (core's rules/blocks: split a section, change a split's count, set a divider, take
// a split away; on a cabinet, fill an opening, fit a front, change a drawer or the case) on the piece
// as it is when it is made, as one commit. The shop's "How I build" defaults (useHowIBuild) are what
// the parts it makes start from, a cabinet's new door, hinge and slide come from the library entries
// How I build names, or the Hardware shelf's starters (useCabinetSources), and new parts take random
// ids. The first reads of them are waited for: until they have landed an edit does nothing, and the
// controls that make one are disabled (useBlockEditReady). How I build that can't be read gives the
// standard defaults; the library entries wait on a cabinet until they are read, and never wait on a
// piece that isn't a cabinet, whose edits use none of them. A library read that fails (final review
// M8) leaves the controls on: an edit that takes none of the entries goes ahead, and one that takes
// one is refused, in words (UNREAD), while the screen says so with Try again (LibraryUnread).

import { useCallback } from 'react'
import { randomIds } from '@tenon/core'
import type { IdMaker, Model, Op, ShopDefaults, Sources } from '@tenon/core'
import { useCabinetSources } from '../../lib/useCabinetSources.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { isCabinet } from '../model/cabinet.js'
import { useScreenStore } from '../screenStore.js'
import { useSendBatch } from './useCommit.js'
import type { DoorEditOpts } from './useCommit.js'
import { designerData, useCutlistOpts } from './useDesignerData.js'

export type BlockEdit = (build: (model: Model, shop: ShopDefaults, ids: IdMaker, sources: Sources) => Op[], opts?: DoorEditOpts) => boolean

// What an edit that takes a door, hinge or slide from the library says while the library can't be read.
export const UNREAD =
  "The library couldn't be read, and this takes a door, a hinge or a slide from it. Try again once it answers."

// Whether a layout edit can be made yet: false while How I build is on its first read, and on a
// cabinet while the library entries it names are on their first read (not once that read has failed).
export function useBlockEditReady(): boolean {
  const shop = useHowIBuild()
  const cabinet = useModelStore((s) => s.model !== null && isCabinet(s.model))
  const sources = useCabinetSources({ skip: !cabinet }) // every hook read every render: none is ever skipped
  return !shop.loading && !(cabinet && sources.loading)
}

// What an edit came to: sent (true), not sent (false), or not sent because it takes a library entry
// that couldn't be read ('unread': the caller refuses it in UNREAD's words).
type Ran = boolean | 'unread'
type RunEdit = (build: Parameters<BlockEdit>[0], opts?: DoorEditOpts) => Ran

// `build` is given the latest evaluated model, so one click after another each see the one before,
// and the batch goes out through useSendBatch: true when the engine on this side took it; false
// when there was nothing to change (no undo step), no piece, the engine refused, How I build has
// not arrived, or (on a cabinet) the library entries are on their first read. When that read failed,
// `build` is run with sources that note what it takes: it is sent if it took none of them, and is
// 'unread' if it took one (it would have had the built-in one, not the shelf's).
function useRunEdit(): RunEdit {
  const send = useSendBatch()
  const cutOpts = useCutlistOpts()
  const { shop, loading } = useHowIBuild()
  const cabinet = useModelStore((s) => s.model !== null && isCabinet(s.model))
  const { sources, loading: reading, failed, fromLibrary } = useCabinetSources({ skip: !cabinet })
  return useCallback(
    (build, opts) => {
      if (loading) return false
      const { model } = designerData(useModelStore.getState().model, cutOpts)
      if (!model) return false
      if (!isCabinet(model) || !(reading || failed)) return send(build(model, shop, randomIds, sources), opts)
      if (reading) return false
      // Only a source that is a library entry counts: the built-in door and the wooden runners are How I build's own.
      let took = false
      const noted: Sources = {
        get door() {
          took ||= fromLibrary.door
          return sources.door
        },
        get hinge() {
          took ||= fromLibrary.hinge
          return sources.hinge
        },
        get slide() {
          took ||= fromLibrary.slide
          return sources.slide
        },
      }
      const ops = build(model, shop, randomIds, noted)
      return took ? 'unread' : send(ops, opts)
    },
    [send, cutOpts, shop, loading, sources, reading, failed, fromLibrary.door, fromLibrary.hinge, fromLibrary.slide],
  )
}

export function useBlockEdit(): BlockEdit {
  const run = useRunEdit()
  return useCallback(
    (build, opts) => {
      const ran = run(build, opts)
      if (ran !== 'unread') return ran
      refuse(UNREAD, opts?.key ?? null)
      return false
    },
    [run],
  )
}

// A cabinet edit that has words for when it gives nothing (build 2a): `build` gives the batch, or a
// refusal in shop words. A core edit gives [] both for a choice the cabinet already has and for one it
// can't make, and this can't tell them apart: every [] is said, `why` on screen as a refusal ("Not
// changed." and the words), and nothing is sent. So a caller doesn't call it for a choice the cabinet
// already has (a pressed button, the size the opening has). `key`: the number the refusal is about,
// if any.
export type CabinetBuild = (model: Model, shop: ShopDefaults, ids: IdMaker, sources: Sources) => Op[] | { refusal: string }

export function useCabinetEdit(): (build: CabinetBuild, why: string | ((model: Model) => string), opts?: DoorEditOpts) => boolean {
  const run = useRunEdit()
  return useCallback(
    (build, why, opts) => {
      let said: string | null = null
      const ran = run((m, shop, ids, sources) => {
        const made = build(m, shop, ids, sources)
        if (!Array.isArray(made)) said = made.refusal
        else if (made.length === 0) said = typeof why === 'string' ? why : why(m)
        return Array.isArray(made) ? made : []
      }, opts)
      if (ran === 'unread') said = UNREAD // what it would have said with the built-in one doesn't count
      if (said !== null) refuse(said, opts?.key ?? null)
      return ran === true
    },
    [run],
  )
}

// A refusal of the screen's own, in shop words (Refusal shows it).
export function refuse(msg: string, key: string | null = null): void {
  useScreenStore.getState().set({ editing: null, localRefusal: { msg, key }, refusalKey: null })
}
