// Test helpers for the designer: the starter doors and cabinets as models, and the engine's own path
// for changing one. Not a test file.

import { applyOps, buildStarter, buildStarterPieces, builtInSources, generateCutlist, oldStarters, SHOP_DEFAULTS, upgradeDoc, validateOps } from '@tenon/core'
import type { CutlistResult, CutlistSpecies, Model, ValidationResult } from '@tenon/core'
import { buildCutlistOpts } from '../../lib/cutlist.js'

export type StarterName =
  | 'Three-panel door'
  | 'Shaker cabinet door'
  | 'Two panels side by side'
  | 'Four-panel door'
  | 'Five-panel door'
  | 'Six-panel door'
  | 'Two over one'
  | 'Glass over panel'
  | 'Slab door'

// A starter door as an evaluated model with its block record, at rev 1 as the first starters were
// (the doc the library holds, however many batches built it). `name` renames the model;
// `fromLibraryId` records where it came from, as a piece made from the shelf has it.
export function starter(name: StarterName, opts: { name?: string; fromLibraryId?: string } = {}): Model {
  const found = buildStarterPieces().find((p) => p.name === name)
  if (!found) throw new Error(`no starter named "${name}"`)
  const model: Model = { ...found.doc, rev: 1 }
  if (opts.name !== undefined) model.name = opts.name
  if (opts.fromLibraryId !== undefined && model.piece) model.piece.from = { library_id: opts.fromLibraryId, name }
  return model
}

// The five starter cabinets on the Cases shelf, by key (core's rules/starters/cabinets.ts).
export type CabinetKey = 'base_drawer_door' | 'base_drawers_pair' | 'drawer_bank' | 'sink_base' | 'wall_pair'

// A starter cabinet as an evaluated model with its blocks, made fresh from How I build's defaults and
// the built-in door, hinge and slide, as the server makes one when it is started from the shelf.
// 'base_drawer_door' is the 18″ base cabinet, a drawer over a door (18 × 34 1/2 × 24).
export function cabinet(key: CabinetKey): Model {
  return buildStarter(key, SHOP_DEFAULTS, builtInSources(SHOP_DEFAULTS)).doc
}

// One of the three doors the first seeding stored, converted to the block form the way the server
// converts a stored document at start: its old ids, a block record.
export function converted(name: 'Three-panel door' | 'Shaker cabinet door' | 'Slab door'): Model {
  const old = oldStarters().find((s) => s.name === name)
  if (!old) throw new Error(`no old starter named "${name}"`)
  return upgradeDoc(old.doc).doc
}

// A model as build 1 stored it (doc_version 3), and as GET /api/models/:id hands it to the screen,
// unparsed: without the fields build 2a added with a parse-time default. A block's `use`, `parent`
// and `shares`; a mirror's `about`; a hardware placement's `placed_by`, and its type's `what`,
// `mount`, `slide`, `hinge`, `holes` and `key`. (Core's tests have the same helper.)
export function storedByBuild1(m: Model): Model {
  const raw = JSON.parse(JSON.stringify(m)) as Record<string, any>
  for (const b of raw.blocks ?? []) {
    delete b.use
    delete b.parent
    delete b.shares
  }
  for (const b of raw.boards) if (b.place?.kind === 'mirror') delete b.place.about
  for (const h of raw.hardware ?? []) {
    delete h.placed_by
    for (const k of ['what', 'mount', 'slide', 'hinge', 'holes', 'key']) delete h.type[k]
  }
  return raw as Model
}

// What a batch does to a model, the way the server takes it: validated against the model,
// then applied as validated. Throws, with the engine's words, when the batch is refused.
export function change(model: Model, ops: unknown[]): Model {
  const checked = validateOps(ops, model)
  if (!checked.ok) throw new Error(`the batch was refused: ${checked.errors.join('; ')}`)
  return applyOps(model, checked.ops).model
}

// What the engine says about a batch it may refuse (`.ok`, `.errors`, `.rule_errors`).
export function refused(model: Model, ops: unknown[]): ValidationResult {
  return validateOps(ops, model)
}

// The two woods the starter doors use, built the way the screen builds them from the species table
// (white oak tan 10.5 / rad 5.6, black cherry tan 7.1 / rad 3.7; both solid, $6.50 a board foot).
const WOODS = [
  { id: 'spc_white_oak', common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 },
  { id: 'spc_black_cherry', common_name: 'Black Cherry', shrink_tan_pct: 7.1, shrink_rad_pct: 3.7 },
]
const OPTS = buildCutlistOpts(
  WOODS.map((w) => ({ ...w, botanical: null, kind: 'solid' as const, cost_bf: 6.5, thicknesses: [] })),
  null,
)
export const CUT_OPTS = OPTS // the cut list's options, as the screen builds them (designerData takes them)
export const SPECIES: Record<string, CutlistSpecies> = OPTS.species
export const SWING = OPTS.mcSwing ?? 4 // moisture points a panel swings a year (the settings default)

// The engine's cut list for a model, as the screen asks for it.
export function cutOf(model: Model): CutlistResult {
  return generateCutlist(model, OPTS)
}
