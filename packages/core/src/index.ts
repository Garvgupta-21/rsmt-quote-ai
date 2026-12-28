export { canApprove, type ApproverActor, type ApprovableQuote } from "./rbac.js";
export {
  normalizeSpecValue,
  parseCombinedDimension,
  type NormalizedValue,
} from "./normalizer.js";
export {
  normalizeWhitespace,
  verifyEvidenceQuote,
  verifyAndEvaluateLine,
  type VerifiedSpecField,
  type VerifiedLineResult,
} from "./evidence.js";
export {
  chunkBlocksForExtraction,
  reconcileRowCount,
  type ExtractionBlockInput,
  type ExtractionChunk,
} from "./reconcile.js";
export {
  SPEC_DICTIONARY,
  type FieldRuleDef,
  type FamilyRuleDef,
} from "./specDictionary.js";
export {
  evaluateLineRules,
  type RuleSpecInput,
  type DetectedIssue,
  type LineRuleEvaluation,
} from "./ruleEngine.js";
export {
  buildClarificationDraft,
  type ClarificationIssueInput,
  type ClarificationLineInput,
  type ClarificationDraftResult,
} from "./clarificationDraft.js";
