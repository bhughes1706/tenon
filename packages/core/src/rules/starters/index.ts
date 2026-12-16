// The starter library (designer part A, Task 10; rebuilt in build 1, Task 11): nine doors for the
// Doors shelf, each made by running the layout edits (rules/blocks) on an empty model, one edit
// after another, so every starter carries a block record and has been through the engine's own
// validateOps + applyOps, the path a batch from the screen or the connector takes. Their ids come
// from seqIds(key): the same every build. The starter hardware types are here too. The server
// seeds the library from these.

import type { Model } from '../../model.js'
import { makeEmptyModel } from '../../model.js'
import type { Op } from '../../ops.js'
import { SHOP_DEFAULTS, type ShopDefaults } from '../../shop.js'
import { validateOps } from '../../validators.js'
import { applyOps } from '../../apply.js'
import { frameBlock, seqIds, type IdMaker } from '../blocks/frame.js'
import type { FrameBlock } from '../blocks/schema.js'
import { threePanelDoor } from './threePanelDoor.js'
import { shakerCabinetDoor } from './shakerCabinetDoor.js'
import { slabDoor } from './slabDoor.js'
import { twoSide, fourPanel, fivePanel, sixPanel, twoOverOne, glassOverPanel } from './layouts.js'

export { STARTER_HARDWARE } from './hardware.js'

export type StarterPiece = { shelf: 'doors'; key: string; name: string; doc: Model }

// What each starter's builder is given: the shop's defaults, the starter's stable ids, the model so
// far (and its frame block, for a starter that has one), and `apply`, which takes the ops one edit
// gave. An edit that gives none did nothing, which in a starter is a mistake: apply refuses it.
export type Build = {
  readonly shop: ShopDefaults
  readonly ids: IdMaker
  readonly model: Model
  readonly frame: FrameBlock
  apply(ops: Op[]): void
}

// In the order of the shelf. The first three keep the ids their documents had and the names the
// server and the screen find them by.
const STARTERS: { key: string; id: string; name: string; file: string; build: (b: Build) => void }[] = [
  { key: 'three_panel', id: 'mdl_three_panel_door', name: 'Three-panel door', file: 'threePanelDoor.ts', build: threePanelDoor },
  { key: 'shaker', id: 'mdl_shaker_cabinet_door', name: 'Shaker cabinet door', file: 'shakerCabinetDoor.ts', build: shakerCabinetDoor },
  { key: 'two_side', id: 'mdl_two_side_door', name: 'Two panels side by side', file: 'layouts.ts', build: twoSide },
  { key: 'four_panel', id: 'mdl_four_panel_door', name: 'Four-panel door', file: 'layouts.ts', build: fourPanel },
  { key: 'five_panel', id: 'mdl_five_panel_door', name: 'Five-panel door', file: 'layouts.ts', build: fivePanel },
  { key: 'six_panel', id: 'mdl_six_panel_door', name: 'Six-panel door', file: 'layouts.ts', build: sixPanel },
  { key: 'two_over_one', id: 'mdl_two_over_one_door', name: 'Two over one', file: 'layouts.ts', build: twoOverOne },
  { key: 'glass_over_panel', id: 'mdl_glass_over_panel_door', name: 'Glass over panel', file: 'layouts.ts', build: glassOverPanel },
  { key: 'slab', id: 'mdl_slab_door', name: 'Slab door', file: 'slabDoor.ts', build: slabDoor },
]

// Each starter as a model document (at the current doc_version, evaluated, with its block). Its
// piece's `from` stays null: a starter IS the library item. `shop` is How I build, which the
// edits start every new part from; the defaults when left out. Throws, naming the starter and what
// refused it, if any edit is refused: the tests (rules/__tests__/starters.test.ts) prove none is.
export function buildStarterPieces(shop: ShopDefaults = SHOP_DEFAULTS): StarterPiece[] {
  return STARTERS.map(({ key, id, name, file, build }) => {
    let model = makeEmptyModel(id, name)
    const refuse = (why: string): never => {
      throw new Error(`The starter "${name}" can't be built: ${why}. Fix that step in core/src/rules/starters/${file}.`)
    }
    build({
      shop,
      ids: seqIds(key),
      get model() {
        return model
      },
      get frame() {
        return frameBlock(model) ?? refuse('it has no frame to edit yet')
      },
      apply(ops) {
        if (ops.length === 0) refuse('an edit gave no ops, so it did nothing')
        const checked = validateOps(ops, model)
        if (!checked.ok) refuse(`an edit was refused — ${checked.errors.join('; ')}`)
        model = applyOps(model, checked.ops).model
      },
    })
    return { shelf: 'doors', key, name, doc: model }
  })
}
