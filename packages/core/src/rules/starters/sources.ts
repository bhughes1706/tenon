// The built-in sources of a new cabinet (build 2a, Task 7): the door, the hinge and the slide it
// uses when How I build names no library entry for them (doors.cabinet_door, doors.hinge,
// drawers.slide), and the wooden-runners slide. The server and the screen swap a source for the
// library entry when How I build names one by id, and a hinge or slide setting that names none for
// the Hardware shelf's starter entry for the role (starterHingeKey, STARTER_SLIDE_KEY: the one he
// can edit on the Hardware page, spec §5.5–5.6); these are the copies in code, used only when that
// entry is gone or can't be used.
//
// The door is built through starters/build.ts, as the Doors shelf builds it, and not through
// starters/index.ts: that file will default to these sources, and importing it would make a cycle.

import type { Model } from '../../model.js'
import type { ShopDefaults } from '../../shop.js'
import type { HardwareType } from '../schema.js'
import { runStarter } from './build.js'
import { STARTER_HARDWARE } from './hardware.js'
import { shakerStarter } from './shakerCabinetDoor.js'

export type Sources = { door: Model; hinge: HardwareType; slide: HardwareType }

// A copy of the starter hardware type with this key, so nothing a caller does to it reaches the starter.
function starter(key: string): HardwareType {
  const found = STARTER_HARDWARE.find((h) => h.key === key)
  if (!found) throw new Error(`There is no starter hardware "${key}". Fix core/src/rules/starters/sources.ts.`)
  return structuredClone(found)
}

// The starter hardware a hinge or slide setting of null stands for: the face-frame hinge for the fit
// (the inset one when doors.cabinet_fit is 'inset'), and the side-mount slide.
export const starterHingeKey = (shop: ShopDefaults): string => (shop.doors.cabinet_fit === 'inset' ? 'hinge_inset' : 'hinge_ff_half')
export const STARTER_SLIDE_KEY = 'slide_side_full'

// The Shaker cabinet door (made fresh from How I build: the Doors shelf's own document), the
// face-frame hinge for the fit, and the side-mount slide, or wooden runners when How I build's slide
// is 'runners' (no library entry: they are made from its runner clearances).
export function builtInSources(shop: ShopDefaults): Sources {
  return {
    door: runStarter(shakerStarter, shop),
    hinge: starter(starterHingeKey(shop)),
    slide: shop.drawers.slide === 'runners' ? woodenRunners(shop) : starter(STARTER_SLIDE_KEY),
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
