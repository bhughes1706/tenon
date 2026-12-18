// Core package — shared types, op definitions, validators, geometry evaluator, joint library.
// No DOM APIs, no Node-only APIs. Runs identically in browser worker and in Node.
// Chunk 9 adds: geometry evaluator + Manifold worker plumbing

export const CORE_VERSION = '0.0.1'

export * from './ids.js'
export * from './common.js'
export * from './board.js'
export * from './joint.js'
export * from './model.js'
export * from './ops.js'
export * from './rules/index.js'
export * from './geometry/index.js'
export { jointLayout, type MTLayoutSummary } from './geometry/jointLayout.js'
export * from './hardware.js'
export * from './settings.js'
export * from './cutlist/index.js'
export * from './command.js'
export * from './validators.js'
export * from './apply.js'
export { invertOps } from './invert.js'
export * from './shop.js'
// The starter doors and hardware (rules/starters): last, as they build with validators + apply.
export * from './rules/starters/index.js'
// The built-in door, hinge and slide a new cabinet uses when How I build names no library entry (build 2a).
export { STARTER_SLIDE_KEY, builtInSources, starterHingeKey, woodenRunners, type Sources } from './rules/starters/sources.js'
// The three starters the first seeding made, for the server to tell them from a door Brian saved (Task 12).
export { oldStarters, type OldStarter } from './rules/blocks/legacy/oldStarters.js'
