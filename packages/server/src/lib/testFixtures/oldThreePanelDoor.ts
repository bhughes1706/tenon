// The pocket door as the server stored it before the block records (document version 2): core's
// oldStarters() builds it from the frozen op lists (core rules/blocks/legacy). Test input only: Task
// 12's tests put it in the models, model_snapshots and library_items tables as an old database
// held it, then check the server converts it at start.

import { evaluateRules, oldStarters } from '@tenon/core'
import type { Model } from '@tenon/core'

const pocketDoor = (): Model => {
  const found = oldStarters().find((s) => s.name === 'Three-panel door')
  if (!found) throw new Error('core has no old three-panel door')
  return found.doc
}

// As a models row held it at document version 2: evaluated (so with its rules' copies), at
// revision `rev`.
export function oldThreePanelDoor(id: string, rev = 0): Model {
  return { ...evaluateRules(pocketDoor()).model, id, name: 'Pocket door', rev, doc_version: 2 }
}

// As a library item kept it: the rules' copies left out (evaluation makes them again).
export function oldShelvedDoor(id: string): Model {
  return { ...pocketDoor(), id }
}
