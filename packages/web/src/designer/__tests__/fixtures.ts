// Test helpers for the designer: the three starter doors as models, and the engine's own path
// for changing one. Not a test file.

import { applyOps, buildStarterPieces, validateOps } from '@tenon/core'
import type { Model, ValidationResult } from '@tenon/core'

// A starter door as an evaluated model (the doc part A's library holds). `name` renames the
// model; `fromLibraryId` records where it came from, as a piece made from the shelf has it.
export function starter(
  name: 'Three-panel door' | 'Shaker cabinet door' | 'Slab door',
  opts: { name?: string; fromLibraryId?: string } = {},
): Model {
  const found = buildStarterPieces().find((p) => p.name === name)
  if (!found) throw new Error(`no starter named "${name}"`)
  const model = found.doc
  if (opts.name !== undefined) model.name = opts.name
  if (opts.fromLibraryId !== undefined && model.piece) model.piece.from = { library_id: opts.fromLibraryId, name }
  return model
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
