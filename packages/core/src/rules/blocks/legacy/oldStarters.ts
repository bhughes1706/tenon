// The three starter doors the first seeding put on the Doors shelf (designer part A, Task 10), built
// again from the frozen op lists beside this file, as the library stored them: document version 2,
// no copies of what the rules repeat, rev 0. Build 1 replaces them with nine new starters; the server
// (seedStarterLibrary) deletes an old-named row only when its created_at equals its updated_at AND
// its whole stored document matches the one built here and converted with upgradeDoc (its
// fingerprint: everything but meta, rev, id, blocks and the copies the rules make), so a door
// Brian saved under the same name and changed in any way is never lost (Task 12, rulings R33 and
// R33b). Convert one with upgradeDoc to get what its stored row holds after the conversion at start.

import type { Model } from '../../../model.js'
import { makeEmptyModel } from '../../../model.js'
import { validateOps } from '../../../validators.js'
import { applyOps } from '../../../apply.js'
import { THREE_PANEL_DOOR_OPS } from './threePanelDoor.js'
import { SHAKER_CABINET_DOOR_OPS } from './shakerCabinetDoor.js'
import { SLAB_DOOR_OPS } from './slabDoor.js'

export type OldStarter = { name: string; doc: Model }

// In the order of the old shelf. The ids and names are the ones the first seeding gave.
const OLD_STARTERS: { id: string; name: string; ops: unknown[] }[] = [
  { id: 'mdl_three_panel_door', name: 'Three-panel door', ops: THREE_PANEL_DOOR_OPS },
  { id: 'mdl_shaker_cabinet_door', name: 'Shaker cabinet door', ops: SHAKER_CABINET_DOOR_OPS },
  { id: 'mdl_slab_door', name: 'Slab door', ops: SLAB_DOOR_OPS },
]

// Throws, naming the starter and what refused it, if an op list is refused: the tests prove none is.
export function oldStarters(): OldStarter[] {
  return OLD_STARTERS.map(({ id, name, ops }) => {
    const empty = makeEmptyModel(id, name)
    const checked = validateOps(ops, empty)
    if (!checked.ok) throw new Error(`The old starter "${name}" can't be built: ${checked.errors.join('; ')}`)
    const built = applyOps(empty, checked.ops).model
    const doc: Model = {
      ...built,
      rev: 0,
      doc_version: 2,
      boards: built.boards.filter((b) => !b.generated),
      joints: built.joints.filter((j) => !j.generated),
    }
    return { name, doc }
  })
}
