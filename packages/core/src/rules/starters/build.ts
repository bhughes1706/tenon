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
import { OpSchema } from '../../ops.js'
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

// A starter that can't be built: the name of the starter, and `reason`, what refused it in the engine's own
// words (a sentence, with no code and no hint). The message adds the hint to a developer, which the person
// who started a piece from the starter is never shown: the server tells them `starter` and `reason`.
export class StarterRefused extends Error {
  constructor(
    readonly starter: string,
    readonly reason: string,
    file: string,
  ) {
    super(`The starter "${starter}" can't be built: ${reason} Fix that step in core/src/rules/starters/${file}.`)
    this.name = 'StarterRefused'
  }
}

// How many refusals are told when there are more than a few (a cabinet whose every joint is too short has one
// for each). One more than this is told in full: "and 1 more like it" says no less than the refusal itself.
const TOLD = 3

// The engine's refusals as sentences, for someone who is not a developer: what names where the refusal came
// from is taken off each message (a rule's code, `RULE_NO_LENGTH_FITS: `, or the place in the batch,
// `ops[51] (add_joint): `), a refusal said twice is said once, and the first few are told, with how many
// more there are. The starters' index passes it on for the connector, which tells a refused cabinet edit
// the same way (server mcp/cabinetTools.ts).
export const inWords = (errors: string[]): string => {
  const told = [
    ...new Set(
      errors
        .map((e) => e.replace(/^ops\[\d+\](?: \(\w+\))?: /, '').replace(/^RULE_[A-Z_]+: /, ''))
        .map((e) => (/[.!?]$/.test(e) ? e : `${e}.`)),
    ),
  ]
  if (told.length <= TOLD + 1) return told.join(' ')
  const more = told.length - TOLD
  return [...told.slice(0, TOLD), `And ${more} more like them.`].join(' ')
}

// The starter as a model document (at the current doc_version, evaluated, with its block), made fresh
// from `shop`. Throws a StarterRefused, naming the starter and what refused it, if any edit is refused: the
// tests (rules/__tests__/starters.test.ts) prove none is under the defaults, but How I build can make one
// impossible (a figure no cabinet can be made with).
export function runStarter({ key, id, name, file, build }: StarterSpec, shop: ShopDefaults): Model {
  let model = makeEmptyModel(id, name)
  const refuse = (reason: string): never => {
    throw new StarterRefused(name, reason, file)
  }
  build({
    shop,
    ids: seqIds(key),
    get model() {
      return model
    },
    get frame() {
      return frameBlock(model) ?? refuse('it has no frame to edit yet.')
    },
    apply(ops) {
      if (ops.length === 0) refuse('one of its steps changed nothing.')
      const checked = validateOps(ops, model)
      if (!checked.ok) {
        // An op the engine can't read is the starter's own mistake: How I build is checked before a starter
        // is built from it, so no setting of the shop's can make one. It is a fault, for whoever fixes the
        // starter, not a refusal to tell to the person who started from it.
        if (ops.some((op) => !OpSchema.safeParse(op).success)) {
          throw new Error(`The starter "${name}" has a step the engine can't read: ${checked.errors.join(' ')} Fix that step in core/src/rules/starters/${file}.`)
        }
        refuse(inWords(checked.errors))
      }
      model = applyOps(model, checked.ops).model
    },
  })
  return model
}
