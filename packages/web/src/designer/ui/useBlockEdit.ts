// A layout edit (core's rules/blocks: split a section, change a split's count, set a divider, take
// a split away; on a cabinet, fill an opening, fit a front, change a drawer or the case) on the piece
// as it is when it is made, as one commit. The shop's "How I build" defaults (useHowIBuild) are what
// the parts it makes start from, a cabinet's new door, hinge and slide come from How I build's library
// entries (useCabinetSources), and new parts take random ids. The first reads of them are waited for:
// until they have landed an edit does nothing, and the controls that make one are disabled
// (useBlockEditReady). How I build that can't be read gives the standard defaults; the library
// entries it names wait on a cabinet until they are read (a read that fails leaves the edits waiting
// until a reader mounts and reads them again), and never wait on a piece that isn't a cabinet, whose
// edits use none of them.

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

// Whether a layout edit can be made yet: false while How I build is on its first read, and on a
// cabinet while the library entries it names have not been read.
export function useBlockEditReady(): boolean {
  const shop = useHowIBuild()
  const sources = useCabinetSources() // every hook read every render: none is ever skipped
  const cabinet = useModelStore((s) => s.model !== null && isCabinet(s.model))
  return !shop.loading && !(cabinet && sources.loading)
}

// `build` is given the latest evaluated model, so one click after another each see the one before,
// and the batch goes out through useSendBatch: true when the engine on this side took it; false
// when there was nothing to change (no undo step), no piece, the engine refused, How I build has
// not arrived, or (on a cabinet) the library entries it names have not been read.
export function useBlockEdit(): BlockEdit {
  const send = useSendBatch()
  const cutOpts = useCutlistOpts()
  const { shop, loading } = useHowIBuild()
  const { sources, loading: reading } = useCabinetSources()
  return useCallback(
    (build, opts) => {
      if (loading) return false
      const { model } = designerData(useModelStore.getState().model, cutOpts)
      if (!model || (reading && isCabinet(model))) return false
      return send(build(model, shop, randomIds, sources), opts)
    },
    [send, cutOpts, shop, loading, sources, reading],
  )
}

// A cabinet edit that has words for when it gives nothing (build 2a): `build` gives the batch, or a
// refusal in shop words. A core edit gives [] both for a choice the cabinet already has and for one it
// can't make; the caller knows which (`same`), and a choice it can't make is never silent: `why` says
// so on screen, as a refusal ("Not changed." and the words), and nothing is sent. `key`: the number
// the refusal is about, if any.
export type CabinetBuild = (model: Model, shop: ShopDefaults, ids: IdMaker, sources: Sources) => Op[] | { refusal: string }

export function useCabinetEdit(): (build: CabinetBuild, why: string | ((model: Model) => string), opts?: DoorEditOpts) => boolean {
  const edit = useBlockEdit()
  return useCallback(
    (build, why, opts) => {
      let said: string | null = null
      const took = edit((m, shop, ids, sources) => {
        const made = build(m, shop, ids, sources)
        if (!Array.isArray(made)) said = made.refusal
        else if (made.length === 0) said = typeof why === 'string' ? why : why(m)
        return Array.isArray(made) ? made : []
      }, opts)
      if (said !== null) refuse(said, opts?.key ?? null)
      return took
    },
    [edit],
  )
}

// A refusal of the screen's own, in shop words (Refusal shows it).
export function refuse(msg: string, key: string | null = null): void {
  useScreenStore.getState().set({ editing: null, localRefusal: { msg, key }, refusalKey: null })
}
