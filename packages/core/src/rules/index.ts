export * from './schema.js'
export { isLinkPath, applyLinks } from './links.js'
export { spanEndEngagement } from './hidden.js'
export {
  evaluateRules,
  type RuleErrorCode,
  type RuleError,
  type ExplainTerm,
  type AxisExplain,
  type Explain,
  type RuleResult,
} from './evaluate.js'
export { resolveOpenings, type ResolvedOpening } from './openings.js'
// The op types (RuleOp, SetNumberOp, …) are exported with the rest of the ops from ops.ts.
export {
  SetPieceSizeOpSchema,
  SetNumberOpSchema,
  RemoveNumberOpSchema,
  SetPlacementOpSchema,
  SetLinksOpSchema,
  AddOpeningOpSchema,
  RemoveOpeningOpSchema,
  RuleOpSchema,
  OpeningInputSchema,
  applyRuleOp,
  type OpeningInput,
} from './ops.js'
