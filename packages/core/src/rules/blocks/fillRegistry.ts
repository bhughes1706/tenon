// The fill hooks each fill kind is made, cleared and moved by (kits.ts FillHooks), by kind. A module
// of its own that imports only types, so it is ready before any module registers a kind: kits.ts
// registers a panel's, glass's, an open opening's and shelves', and openingFill.ts (Task 11) a door's,
// a pair's and a fixed front's, each as it loads, whichever of the modules that read each other
// (kits, split, arrange, case, names, openingFill) loads first.

import type { FillHooks } from './kits.js'
import type { Fill } from './schema.js'

const FILLS = new Map<Fill['kind'], FillHooks>()

// Fill kind `kind` is made, cleared and moved by `hooks`.
export function registerFill(kind: Fill['kind'], hooks: FillHooks): void {
  FILLS.set(kind, hooks)
}

// The hooks registered for `kind`, if any (kits.ts hooksOf says what an unregistered kind does).
export const registeredFill = (kind: Fill['kind']): FillHooks | undefined => FILLS.get(kind)
