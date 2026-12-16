// The starter library (designer part A, Task 10): three doors for the Doors shelf, each built
// from its plain op list with the app's own validateOps + applyOps — the same path a batch from
// the screen or the connector takes — and the starter hardware types. The server seeds the
// library from these (Task 11).

import type { Model } from '../../model.js'
import { makeEmptyModel } from '../../model.js'
import { validateOps } from '../../validators.js'
import { applyOps } from '../../apply.js'
import { THREE_PANEL_DOOR_OPS } from './threePanelDoor.js'
import { SHAKER_CABINET_DOOR_OPS } from './shakerCabinetDoor.js'
import { SLAB_DOOR_OPS } from './slabDoor.js'

export { THREE_PANEL_DOOR_OPS, SHAKER_CABINET_DOOR_OPS, SLAB_DOOR_OPS }
export { STARTER_HARDWARE } from './hardware.js'

export type StarterPiece = { shelf: 'doors'; name: string; doc: Model }

const STARTERS: { id: string; name: string; file: string; ops: unknown[] }[] = [
  { id: 'mdl_three_panel_door', name: 'Three-panel door', file: 'threePanelDoor.ts', ops: THREE_PANEL_DOOR_OPS },
  { id: 'mdl_shaker_cabinet_door', name: 'Shaker cabinet door', file: 'shakerCabinetDoor.ts', ops: SHAKER_CABINET_DOOR_OPS },
  { id: 'mdl_slab_door', name: 'Slab door', file: 'slabDoor.ts', ops: SLAB_DOOR_OPS },
]

// Each starter as a model document (at the current doc_version, evaluated, with no block record yet:
// the starters get theirs when they are rebuilt with the layout edits, Task 11). Its piece's `from` stays null: a
// starter IS the library item. Throws, naming the starter and what refused it, if any op list
// is refused — the golden test (rules/__tests__/door.golden.test.ts) proves none is.
export function buildStarterPieces(): StarterPiece[] {
  return STARTERS.map(({ id, name, file, ops }) => {
    const empty = makeEmptyModel(id, name)
    const checked = validateOps(ops, empty)
    if (!checked.ok) {
      throw new Error(
        `The starter "${name}" can't be built: its op list was refused — ${checked.errors.join('; ')}. ` +
          `Fix that op in core/src/rules/starters/${file}.`,
      )
    }
    return { shelf: 'doors', name, doc: applyOps(empty, checked.ops).model }
  })
}
