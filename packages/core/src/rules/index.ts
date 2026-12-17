export * from './schema.js'
export { isLinkPath, applyLinks, linkTarget } from './links.js'
export {
  NumberExprSchema,
  NumberRuleSchema,
  NumberSourceSchema,
  evalExpr,
  evalNumberRule,
  resolveNumberRules,
  ruleText,
  isFollowing,
  type NumberExpr,
  type NumberRound,
  type NumberRule,
  type NumberSource,
} from './numberRules.js'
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
export { blockBoxes, boxesOf, boxSizeFromNumbers, type Box3 } from './blockBoxes.js'
export {
  boardScopes,
  findNumber,
  numberKey,
  numberLabel,
  numbersNamed,
  numbersOwnedBy,
  scopeChain,
  scopeName,
  scopeOfBoard,
  scopeOfJoint,
  scopeOfOpening,
  type Scope,
} from './scope.js'
export { tenonsMeet } from './tenons.js'
export { divideLayout, type DivideLayout, type DivideProblem } from './divide.js'
// The op types (RuleOp, SetNumberOp, …) are exported with the rest of the ops from ops.ts.
export {
  SetPieceSizeOpSchema,
  SetNumberOpSchema,
  RemoveNumberOpSchema,
  SetPlacementOpSchema,
  SetLinksOpSchema,
  AddOpeningOpSchema,
  RemoveOpeningOpSchema,
  AddHardwareOpSchema,
  UpdateHardwareOpSchema,
  RemoveHardwareOpSchema,
  SetBlockOpSchema,
  RemoveBlockOpSchema,
  HardwarePlacementInputSchema,
  HardwarePatchSchema,
  RuleOpSchema,
  OpeningInputSchema,
  applyRuleOp,
  type OpeningInput,
  type HardwarePlacementInput,
  type HardwarePatch,
} from './ops.js'
export { hardwareBox, hardwareWarnings, holeNotes, hingeCount, isHinge, slideLength, type HardwareBox } from './hardware.js'
export * from './blocks/index.js'
