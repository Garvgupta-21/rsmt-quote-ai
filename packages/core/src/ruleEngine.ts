import type { IssueCode, IssueSeverity, LineStatus, ProductFamily } from "@rsmt/shared";
import { SPEC_DICTIONARY } from "./specDictionary.js";

export interface RuleSpecInput {
  fieldName: string;
  rawValue: string | null;
  normalizedValue: string | null;
  normalizedUnit: string | null;
  engineerValue: string | null;
  status: string;
  evidenceQuote: string | null;
  blockId: string | null;
}

export interface DetectedIssue {
  fieldName: string | null;
  code: IssueCode;
  severity: IssueSeverity;
  message: string;
  evidence: Array<Record<string, unknown>>;
  allowedOptions?: readonly string[];
  whyMatters?: string;
}

export interface LineRuleEvaluation {
  lineStatus: LineStatus;
  issues: DetectedIssue[];
  needsLlmAmbiguityCheck: boolean;
}

const DIMENSIONAL_FIELDS = new Set([
  "length",
  "totallength",
  "threadlength",
  "bendlength",
  "segmentlength",
  "segmentarclength",
  "outerdiameter",
  "height",
  "width",
  "thickness",
  "centerholediameter",
  "weight",
]);

function hasBareNumberWithoutUnit(raw: string): boolean {
  // e.g. "3000" or "length 3000" without mm/cm/m/mtr/kg/MT
  const trimmed = raw.trim();
  if (/^M\d+\s*[xX×]\s*\d+/i.test(trimmed)) return false; // M20x150 is standard metric mm
  if (/\b(mm|cm|m|mtr|meters?|metres?|kg|kgs|mt|ton|tonnes?|kn|pcs|nos|dozen|doz)\b/i.test(trimmed)) {
    return false;
  }
  return /\d/.test(trimmed);
}

function detectConflictPieces(raw: string): string[] | null {
  const carbon = raw.match(/\b(4\.6|5\.6|5\.8|8\.8|10\.9|12\.9)\b/i);
  const stainless = raw.match(/\b(ss\s*304|ss\s*316|a2-70|a2-80|a4-70|a4-80)\b/i);
  if (carbon && stainless) {
    return [carbon[1]!, stainless[1]!];
  }
  return null;
}

/**
 * Deterministic rule engine reading SPEC_DICTIONARY as data (Phase 5).
 * Runs BEFORE any LLM ambiguity call (T5.1-T5.5).
 */
export function evaluateLineRules(input: {
  productFamily: string;
  description: string;
  specs: RuleSpecInput[];
}): LineRuleEvaluation {
  const issues: DetectedIssue[] = [];
  let needsLlmAmbiguityCheck = false;

  const specByField = new Map(input.specs.map((s) => [s.fieldName, s]));

  // 1. VAGUE_PRODUCT (T5.2)
  const isVagueText = /beam\s+forming\s+support/i.test(input.description);
  const subTypeSpec = specByField.get("supportSubType");
  const hasResolvedSubType = Boolean(subTypeSpec?.engineerValue || subTypeSpec?.rawValue);

  if (input.productFamily === "unknown" || (isVagueText && !hasResolvedSubType)) {
    needsLlmAmbiguityCheck = true;
    issues.push({
      fieldName: "supportSubType",
      code: "VAGUE_PRODUCT",
      severity: "BLOCKER",
      message: `Product description "${input.description}" is ambiguous and could match multiple product families.`,
      evidence: [{ quote: input.description }],
      allowedOptions: ["telescopic_prop", "beam_support_bracket", "tunnel_steel_rib"],
      whyMatters: "Formwork props, brackets, and steel ribs have completely different designs and 5x-10x price differences.",
    });
  }

  // 2. Check existing specs for CONFLICT, UNIT_UNCLEAR, OUT_OF_RANGE, ASSUMPTION
  for (const spec of input.specs) {
    const effectiveRaw = spec.engineerValue ?? spec.rawValue;
    const fieldLower = spec.fieldName.toLowerCase();

    // Conflict check (T5.3)
    if (spec.status === "conflict" || (effectiveRaw && (fieldLower === "grade" || fieldLower === "materialorgrade"))) {
      const pieces = effectiveRaw ? detectConflictPieces(effectiveRaw) : null;
      if (spec.status === "conflict" || pieces) {
        issues.push({
          fieldName: spec.fieldName,
          code: "CONFLICT",
          severity: "BLOCKER",
          message: pieces
            ? `Conflicting values in '${spec.fieldName}': '${pieces[0]}' (carbon/alloy steel) vs '${pieces[1]}' (stainless steel).`
            : `Conflicting values in '${spec.fieldName}': ${effectiveRaw ?? ""}`,
          evidence: [
            { quote: spec.evidenceQuote ?? effectiveRaw ?? "", blockId: spec.blockId },
            ...(pieces ? [{ conflictingTokens: pieces }] : []),
          ],
          whyMatters: "Carbon steel property class 8.8 and stainless steel SS304 cannot coexist on one bolt.",
        });
      }
    }

    // UNIT_UNCLEAR check (T5.5: e.g. "length 3000" with no unit)
    if (
      !spec.engineerValue &&
      spec.rawValue &&
      DIMENSIONAL_FIELDS.has(fieldLower) &&
      hasBareNumberWithoutUnit(spec.rawValue)
    ) {
      issues.push({
        fieldName: spec.fieldName,
        code: "UNIT_UNCLEAR",
        severity: "BLOCKER",
        message: `Value "${spec.rawValue}" for '${spec.fieldName}' has no unit (mm, cm, or meters?).`,
        evidence: [{ quote: spec.evidenceQuote ?? spec.rawValue, blockId: spec.blockId }],
        allowedOptions: ["mm", "cm", "meters"],
        whyMatters: "3000 mm (3m) vs 3000 cm (30m) changes steel cost by 10x.",
      });
    }
  }

  // 3. Dictionary-driven MISSING_FIELD & OUT_OF_RANGE (T5.1, T5.4)
  const familyDef = SPEC_DICTIONARY[input.productFamily as ProductFamily];
  if (familyDef) {
    for (const rule of familyDef.fields) {
      const spec = specByField.get(rule.fieldName);
      const effectiveVal = spec?.engineerValue ?? spec?.normalizedValue ?? spec?.rawValue ?? null;

      // Special rule: hex_bolt_nut_washer requires `length` when itemType is hex_bolt or set
      const itemTypeVal = specByField.get("itemType")?.engineerValue ?? specByField.get("itemType")?.rawValue;
      const isRequired =
        rule.required ||
        (familyDef.family === "hex_bolt_nut_washer" &&
          rule.fieldName === "length" &&
          (!itemTypeVal || itemTypeVal === "hex_bolt" || itemTypeVal === "bolt_nut_washer_set"));

      if (isRequired && (!effectiveVal || spec?.status === "missing")) {
        issues.push({
          fieldName: rule.fieldName,
          code: "MISSING_FIELD",
          severity: "BLOCKER",
          message: `Missing required spec '${rule.fieldName}' for ${familyDef.displayName}.`,
          evidence: [],
          ...(rule.allowedOptions ? { allowedOptions: rule.allowedOptions } : {}),
          whyMatters: rule.whyMatters,
        });
        continue;
      }

      if (effectiveVal && (rule.min !== undefined || rule.max !== undefined)) {
        const numeric = Number(effectiveVal);
        if (!Number.isNaN(numeric)) {
          if ((rule.min !== undefined && numeric < rule.min) || (rule.max !== undefined && numeric > rule.max)) {
            issues.push({
              fieldName: rule.fieldName,
              code: "OUT_OF_RANGE",
              severity: "BLOCKER",
              message: `'${rule.fieldName}' value ${numeric}${rule.unit ? ` ${rule.unit}` : ""} is outside allowed range [${rule.min ?? "-inf"}, ${rule.max ?? "+inf"}].`,
              evidence: [{ quote: spec?.evidenceQuote ?? effectiveVal, blockId: spec?.blockId }],
              whyMatters: rule.whyMatters,
            });
          }
        }
      }
    }
  }

  // 4. Compute LineStatus: READY | NEEDS_CLARIFICATION | NEEDS_ENGINEER
  const hasClarificationBlocker = issues.some(
    (i) =>
      i.severity === "BLOCKER" &&
      (i.code === "MISSING_FIELD" || i.code === "VAGUE_PRODUCT" || i.code === "UNIT_UNCLEAR")
  );
  const hasEngineerBlocker = issues.some(
    (i) => i.severity === "BLOCKER" && (i.code === "CONFLICT" || i.code === "OUT_OF_RANGE")
  );

  let lineStatus: LineStatus = "READY";
  if (hasClarificationBlocker) {
    lineStatus = "NEEDS_CLARIFICATION";
  } else if (hasEngineerBlocker) {
    lineStatus = "NEEDS_ENGINEER";
  }

  return { lineStatus, issues, needsLlmAmbiguityCheck };
}
