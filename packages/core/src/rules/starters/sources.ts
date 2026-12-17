// The built-in sources of a new cabinet (build 2a, Task 7): the door, the hinge and the slide it
// uses when How I build names no library entry for them (doors.cabinet_door, doors.hinge,
// drawers.slide), and the wooden-runners slide. The server and the screen swap a source for the
// library entry when How I build names one by id.
//
// The door is built here, from its own module, and not through starters/index.ts: that file will
// default to these sources, and importing it would make a cycle.

import type { Model } from '../../model.js'
import { makeEmptyModel } from '../../model.js'
import type { ShopDefaults } from '../../shop.js'
import { validateOps } from '../../validators.js'
import { applyOps } from '../../apply.js'
import { frameBlock, seqIds } from '../blocks/frame.js'
import type { HardwareType } from '../schema.js'
import { STARTER_HARDWARE } from './hardware.js'
import { shakerCabinetDoor } from './shakerCabinetDoor.js'

export type Sources = { door: Model; hinge: HardwareType; slide: HardwareType }

// The Shaker cabinet door made fresh from How I build: the same document the Doors shelf's starter
// is (same ids, same edits), by the same path a batch from the screen takes: validate, then apply.
function shakerDoor(shop: ShopDefaults): Model {
  const name = 'Shaker cabinet door'
  let model = makeEmptyModel('mdl_shaker_cabinet_door', name)
  const refuse = (why: string): never => {
    throw new Error(`The built-in cabinet door can't be built: ${why}. Fix that step in core/src/rules/starters/shakerCabinetDoor.ts.`)
  }
  shakerCabinetDoor({
    shop,
    ids: seqIds('shaker'),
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

// A copy of the starter hardware type with this key, so nothing a caller does to it reaches the starter.
function starter(key: string): HardwareType {
  const found = STARTER_HARDWARE.find((h) => h.key === key)
  if (!found) throw new Error(`There is no starter hardware "${key}". Fix core/src/rules/starters/sources.ts.`)
  return structuredClone(found)
}

// The Shaker cabinet door, the face-frame hinge for the fit (the inset one when doors.cabinet_fit is
// 'inset'), and the side-mount slide.
export function builtInSources(shop: ShopDefaults): Sources {
  return {
    door: shakerDoor(shop),
    hinge: starter(shop.doors.cabinet_fit === 'inset' ? 'hinge_inset' : 'hinge_ff_half'),
    slide: starter('slide_side_full'),
  }
}

// A drawer that rides on wooden runners: the room each side and above comes from How I build
// (drawers.runner_side, runner_top), and the length is the case's depth, so it has no lengths.
// The size is the runner's own ¾″ section.
export function woodenRunners(shop: ShopDefaults): HardwareType {
  return {
    key: 'runners',
    name: 'Wooden runners',
    kind: 'runners',
    what: 'runners',
    mount: 'between',
    size: [0.75, 0.75, 0.75],
    unit_cost: 0,
    supplier: null,
    slide: {
      side_clear: shop.drawers.runner_side,
      top_clear: shop.drawers.runner_top,
      bottom_clear: 0,
      back_clear: 0,
      lengths: [],
      bottom_recess: null,
    },
    hinge: null,
    holes: [],
  }
}
