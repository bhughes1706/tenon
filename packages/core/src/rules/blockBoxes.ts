// The boxes of a model's blocks (build 2a, Task 1; cabinets design §7.1), for everything outside the
// evaluator: the screen, the cut list's notes, the solids and the edit functions.
//   blockBoxes         — each block's box as the evaluator (rules/evaluate.ts) works it out
//                        (rules/boxRules.ts), by evaluating the model: one source of truth, so a block
//                        the evaluator refuses, or leaves waiting on a board or block it refuses (a
//                        cycle, a failed link, a failed box), has no box here either;
//   boxesOf            — the same as a BoxOf (rules/anchors.ts) for rules/openings.ts, worked out only
//                        when a block with a box of its own is asked for;
//   boxSizeFromNumbers — a block's size on one axis from the piece's size and numbers alone.

import type { Model } from '../model.js'
import type { Axis, BoxOf } from './anchors.js'
import { evaluateRules } from './evaluate.js'
import { sizeFromNumbers } from './scope.js'
import type { Box3 } from './boxRules.js'

export type { Box3 }

// ── Every block ──────────────────────────────────────────────────────────────

// Every block's box, by id, in the model's order: evaluateRules' `boxes` (a block whose box couldn't
// be worked out is left out). The evaluator strips and remakes what it generates, so an evaluated
// model evaluates the same again. A caller already holding evaluateRules' result reads its `boxes`.
export function blockBoxes(model: Model): Map<string, Box3> {
  return new Map(Object.entries(evaluateRules(model).boxes))
}

// The boxes of a model's blocks as a BoxOf, for an opening bounded by a block outside the evaluator
// (rules/openings.ts resolveOpenings, openingDetails): blockBoxes, worked out the first time a block
// with a box of its own is asked for (a block whose box is the piece's is read from the piece).
export function boxesOf(model: Model): BoxOf {
  let boxes: Map<string, Box3> | undefined
  return (id) => (boxes ??= blockBoxes(model)).get(id)
}

// ── From the numbers alone ───────────────────────────────────────────────────

// A block's size on one axis from the piece's size and numbers alone, before any board is placed:
// an `at` box's size, or a span or a longest between two anchors on one box (the piece's, or a
// block's worked out the same way), its expressions read in the block's scope (rules/scope.ts). NaN
// when it needs a board's place (an anchor on a board or an opening, or anchors on two different
// boxes), or can't be worked out.
export function boxSizeFromNumbers(model: Model, blockId: string, axis: Axis): number {
  return sizeFromNumbers(model, blockId, axis)
}
