import type { ExtractedLine, ExtractedSpecField, SpecStatus } from "@rsmt/shared";
import { normalizeSpecValue, type NormalizedValue } from "./normalizer.js";

const REQUIRED_FIELDS_BY_FAMILY: Record<string, readonly string[]> = {
  foundation_anchor_bolt: ["quantity", "anchorShape", "diameter", "totalLength", "grade", "coating"],
  mechanical_anchor: ["quantity", "anchorType", "diameter", "length", "materialOrGrade", "coating"],
  chemical_anchor_stud: ["quantity", "diameter", "length", "grade", "coating"],
  rock_bolt: ["quantity", "rockBoltType", "outerDiameter", "length", "gradeOrLoad", "coating"],
  hex_bolt_nut_washer: ["quantity", "itemType", "diameter", "grade", "coating"],
  bearing_plate: ["quantity", "plateType", "width", "length", "thickness", "centerHoleDiameter", "steelGrade", "coating"],
  lattice_girder: ["quantity", "girderType", "height", "chordBarDiameter", "archRadiusOrDrawingRef", "segmentLength", "steelGrade"],
  steel_rib: ["quantity", "sectionProfile", "archRadiusOrDrawingRef", "segmentArcLength", "steelGrade", "coating"],
  formwork_beam_support: ["quantity", "supportSubType", "loadCapacity", "spanOrHeightRange", "materialGrade", "coating"],
  custom_fabricated_part: ["quantity", "drawingReference", "materialGrade", "dimensionsSummary", "coating"],
};

export interface VerifiedSpecField {
  fieldName: string;
  evidenceQuote: string;
  blockId: string | null;
  reason: string;
  rawValue: string | null;
  normalized: NormalizedValue | null;
  status: SpecStatus;
  note?: string;
  evidenceVerified: boolean;
}

export interface VerifiedLineResult {
  lineNumber: number;
  productFamily: string;
  description: string;
  specs: VerifiedSpecField[];
  needsReview: boolean;
  reviewReasons: string[];
}

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Deterministic evidence check (Rule #1, T4.6):
 * Verifies that `evidenceQuote` literally appears in the claimed `blockId`
 * after whitespace normalization.
 */
export function verifyEvidenceQuote(
  evidenceQuote: string,
  blockId: string | null,
  blockTextById: Map<string, string>
): boolean {
  if (!blockId) return false;
  const normQuote = normalizeWhitespace(evidenceQuote);
  if (normQuote.length === 0) return false;

  const blockText = blockTextById.get(blockId);
  if (!blockText) return false;

  return normalizeWhitespace(blockText).includes(normQuote);
}

function hasCarbonStainlessConflict(raw: string): boolean {
  const hasCarbonClass = /\b(4\.6|5\.6|5\.8|8\.8|10\.9|12\.9)\b/i.test(raw);
  const hasStainless = /\b(ss\s*304|ss\s*316|a2-70|a2-80|a4-70|a4-80)\b/i.test(raw);
  return hasCarbonClass && hasStainless;
}

export function verifyAndEvaluateLine(
  line: ExtractedLine,
  blockTextById: Map<string, string>
): VerifiedLineResult {
  const reviewReasons: string[] = [];
  const verifiedSpecs: VerifiedSpecField[] = [];
  let needsReview = false;

  if (line.product_family === "unknown") {
    needsReview = true;
    reviewReasons.push("Ambiguous or unknown product family — clarification required");
  }

  for (const [fieldName, spec] of Object.entries(line.specs) as Array<[string, ExtractedSpecField]>) {
    let status: SpecStatus = spec.status;
    let rawValue = spec.raw_value;
    let note = spec.note;
    let evidenceVerified = false;

    if (status === "explicit") {
      evidenceVerified = verifyEvidenceQuote(spec.evidence_quote, spec.block_id, blockTextById);
      if (!evidenceVerified) {
        // Drop invented/ungrounded value (T4.6)
        rawValue = null;
        status = "missing";
        note = "Dropped by evidence check: quote not found in claimed block";
        needsReview = true;
        reviewReasons.push(`Unverified evidence for '${fieldName}'`);
      }
    }

    if (rawValue && (fieldName === "grade" || fieldName === "materialOrGrade")) {
      if (hasCarbonStainlessConflict(rawValue)) {
        status = "conflict";
        needsReview = true;
        reviewReasons.push(`Conflicting grade/material in '${fieldName}': ${rawValue}`);
      }
    }

    if (status === "inferred" || status === "conflict" || status === "missing") {
      needsReview = true;
      if (status === "inferred") reviewReasons.push(`'${fieldName}' is inferred — confirm with human`);
      if (status === "conflict") reviewReasons.push(`'${fieldName}' has conflicting values`);
    }

    const normalized = rawValue ? normalizeSpecValue(fieldName, rawValue) : null;

    verifiedSpecs.push({
      fieldName,
      evidenceQuote: spec.evidence_quote,
      blockId: spec.block_id,
      reason: spec.reason,
      rawValue,
      normalized,
      status,
      ...(note ? { note } : {}),
      evidenceVerified,
    });
  }

  // Ensure missing required fields for known product families are flagged
  const required = REQUIRED_FIELDS_BY_FAMILY[line.product_family] ?? [];
  const presentMap = new Map(verifiedSpecs.map((s) => [s.fieldName, s]));
  for (const reqField of required) {
    const existing = presentMap.get(reqField);
    if (!existing) {
      needsReview = true;
      reviewReasons.push(`Missing required spec '${reqField}'`);
      verifiedSpecs.push({
        fieldName: reqField,
        evidenceQuote: "",
        blockId: null,
        reason: "Not present in customer text",
        rawValue: null,
        normalized: null,
        status: "missing",
        evidenceVerified: false,
      });
    } else if (existing.status === "missing") {
      needsReview = true;
      reviewReasons.push(`Missing required spec '${reqField}'`);
    }
  }

  return {
    lineNumber: line.line_number,
    productFamily: line.product_family,
    description: line.description,
    specs: verifiedSpecs,
    needsReview,
    reviewReasons: [...new Set(reviewReasons)],
  };
}
