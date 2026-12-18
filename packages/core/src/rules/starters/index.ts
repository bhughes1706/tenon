// The starter library (designer part A, Task 10; rebuilt in build 1, Task 11; build 2a, Task 14): nine
// doors for the Doors shelf and five cabinets for the Cases shelf, each made by running the layout
// edits (rules/blocks) on an empty model, one edit after another, so every starter carries its block
// records and has been through the engine's own validateOps + applyOps, the path a batch from the
// screen or the connector takes (starters/build.ts runs one). Their ids come from seqIds(key): the
// same every build. The starter hardware types are here too. The server seeds the library from these.

import type { Model } from '../../model.js'
import { SHOP_DEFAULTS, type ShopDefaults } from '../../shop.js'
import { runStarter, type StarterSpec } from './build.js'
import { cabinetStarters } from './cabinets.js'
import { builtInSources, type Sources } from './sources.js'
import { threePanelDoor } from './threePanelDoor.js'
import { shakerStarter } from './shakerCabinetDoor.js'
import { slabDoor } from './slabDoor.js'
import { twoSide, fourPanel, fivePanel, sixPanel, twoOverOne, glassOverPanel } from './layouts.js'

export { STARTER_HARDWARE } from './hardware.js'
export type { Build } from './build.js'
export { StarterRefused, inWords } from './build.js'

export type StarterPiece = { shelf: 'doors' | 'cases'; key: string; name: string; doc: Model }

// In the order of the shelf. The first three keep the ids their documents had and the names the
// server and the screen find them by.
const STARTERS: StarterSpec[] = [
  { key: 'three_panel', id: 'mdl_three_panel_door', name: 'Three-panel door', file: 'threePanelDoor.ts', build: threePanelDoor },
  shakerStarter,
  { key: 'two_side', id: 'mdl_two_side_door', name: 'Two panels side by side', file: 'layouts.ts', build: twoSide },
  { key: 'four_panel', id: 'mdl_four_panel_door', name: 'Four-panel door', file: 'layouts.ts', build: fourPanel },
  { key: 'five_panel', id: 'mdl_five_panel_door', name: 'Five-panel door', file: 'layouts.ts', build: fivePanel },
  { key: 'six_panel', id: 'mdl_six_panel_door', name: 'Six-panel door', file: 'layouts.ts', build: sixPanel },
  { key: 'two_over_one', id: 'mdl_two_over_one_door', name: 'Two over one', file: 'layouts.ts', build: twoOverOne },
  { key: 'glass_over_panel', id: 'mdl_glass_over_panel_door', name: 'Glass over panel', file: 'layouts.ts', build: glassOverPanel },
  { key: 'slab', id: 'mdl_slab_door', name: 'Slab door', file: 'slabDoor.ts', build: slabDoor },
]

const piece = (shelf: StarterPiece['shelf'], starter: StarterSpec, shop: ShopDefaults): StarterPiece => ({
  shelf,
  key: starter.key,
  name: starter.name,
  doc: runStarter(starter, shop),
})

// Each starter as a model document (at the current doc_version, evaluated, with its blocks): the nine
// doors, then the five cabinets. Its piece's `from` stays null: a starter IS the library item. `shop`
// is How I build, which the edits start every new part from; the defaults when left out. `sources` is
// the door, the hinge and the slide a cabinet is built from (How I build's, or the built-in ones when
// left out). Throws, naming the starter and what refused it, if any edit is refused: the tests
// (rules/__tests__/starters.test.ts) prove none is.
export function buildStarterPieces(shop: ShopDefaults = SHOP_DEFAULTS, sources: Sources = builtInSources(shop)): StarterPiece[] {
  return [
    ...STARTERS.map((starter) => piece('doors', starter, shop)),
    ...cabinetStarters(sources).map((starter) => piece('cases', starter, shop)),
  ]
}

// The one starter with this key, made fresh from `shop` and `sources` as buildStarterPieces makes it.
// Throws for a key no starter has.
export function buildStarter(key: string, shop: ShopDefaults, sources: Sources): StarterPiece {
  const door = STARTERS.find((starter) => starter.key === key)
  if (door) return piece('doors', door, shop)
  const cabinet = cabinetStarters(sources).find((starter) => starter.key === key)
  if (cabinet) return piece('cases', cabinet, shop)
  throw new Error(`There is no starter "${key}". The starters are in core/src/rules/starters/index.ts and cabinets.ts.`)
}
