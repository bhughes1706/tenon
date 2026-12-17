// How one starter door is built (designer part A, Task 10; build 1, Task 11; build 2a, Task 7): the
// layout edits run on an empty model, one edit after another, each through the engine's own
// validateOps + applyOps, the path a batch from the screen or the connector takes. The Doors shelf
// (starters/index.ts) and the built-in sources (starters/sources.ts) both build through here, so a
// door made either way is the same document.
//
// A leaf module: it must not import starters/index.ts or starters/sources.ts, which import it.

import type { Model } from '../../model.js'
import { makeEmptyModel } from '../../model.js'
import type { Op } from '../../ops.js'
import type { ShopDefaults } from '../../shop.js'
import { validateOps } from '../../validators.js'
import { applyOps } from '../../apply.js'
import { frameBlock, seqIds, type IdMaker } from '../blocks/frame.js'
import type { FrameBlock } from '../blocks/schema.js'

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

// A starter: its key (which seeds its ids), its document's id and name, the file its edits are in
// (named when one is refused), and the builder that makes it.
export type StarterSpec = { key: string; id: string; name: string; file: string; build: (b: Build) => void }

// The starter as a model document (at the current doc_version, evaluated, with its block), made fresh
// from `shop`. Throws, naming the starter and what refused it, if any edit is refused: the tests
// (rules/__tests__/starters.test.ts) prove none is.
export function buildStarter({ key, id, name, file, build }: StarterSpec, shop: ShopDefaults): Model {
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
  return model
}
