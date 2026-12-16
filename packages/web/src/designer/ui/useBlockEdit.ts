// A layout edit (core's rules/blocks: split a section, change a split's count, take a split away)
// on the door as it is when it is made, as one commit. Minimal for now: the shop's defaults are
// core's SHOP_DEFAULTS (How I build comes later), and new parts take random ids.

import { useCallback } from 'react'
import { randomIds, SHOP_DEFAULTS } from '@tenon/core'
import type { IdMaker, Model, Op, ShopDefaults } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { useSendBatch } from './useCommit.js'
import type { DoorEditOpts } from './useCommit.js'
import { designerData, useCutlistOpts } from './useDesignerData.js'

export type BlockEdit = (build: (model: Model, shop: ShopDefaults, ids: IdMaker) => Op[], opts?: DoorEditOpts) => boolean

// `build` is given the latest evaluated model, so one click after another each see the one before,
// and the batch goes out through useSendBatch: true when the engine on this side took it; false
// when there was nothing to change (no undo step), no piece, or the engine refused.
export function useBlockEdit(): BlockEdit {
  const send = useSendBatch()
  const cutOpts = useCutlistOpts()
  return useCallback(
    (build, opts) => {
      const { model } = designerData(useModelStore.getState().model, cutOpts)
      return model ? send(build(model, SHOP_DEFAULTS, randomIds), opts) : false
    },
    [send, cutOpts],
  )
}
