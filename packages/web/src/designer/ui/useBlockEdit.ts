// A layout edit (core's rules/blocks: split a section, change a split's count, take a split away)
// on the door as it is when it is made, as one commit. Minimal for now: the shop's defaults are
// core's SHOP_DEFAULTS (How I build comes later), and new parts take random ids.

import { useCallback } from 'react'
import { randomIds, SHOP_DEFAULTS } from '@tenon/core'
import type { IdMaker, Model, Op, ShopDefaults } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { useCommit } from './useCommit.js'
import type { DoorEditOpts } from './useCommit.js'
import { designerData, useCutlistOpts } from './useDesignerData.js'

export type BlockEdit = (build: (model: Model, shop: ShopDefaults, ids: IdMaker) => Op[], opts?: DoorEditOpts) => boolean

// `build` is given the latest evaluated model, so one click after another each see the one before.
// True when the engine on this side took the batch; false when there was nothing to change (no
// batch is sent, so no undo step), no piece, or the engine refused (its refusal is on screen).
export function useBlockEdit(): BlockEdit {
  const commit = useCommit()
  const cutOpts = useCutlistOpts()
  return useCallback(
    (build, { key, toast } = {}) => {
      const { model } = designerData(useModelStore.getState().model, cutOpts)
      if (!model) return false
      const ops = build(model, SHOP_DEFAULTS, randomIds)
      if (ops.length === 0) return false
      const n = useModelStore.getState().commit.n
      void commit(ops, { key, toast: typeof toast === 'function' ? toast(ops) : toast })
      return useModelStore.getState().commit.n !== n // dispatch checks and applies before it returns
    },
    [commit, cutOpts],
  )
}
