import { z } from "zod";
import { PRODUCT_FAMILIES } from "./families.js";

export const ISSUE_CODES = [
  "MISSING_FIELD",
  "VAGUE_PRODUCT",
  "CONFLICT",
  "UNIT_UNCLEAR",
  "OUT_OF_RANGE",
  "ASSUMPTION",
] as const;
export type IssueCode = (typeof ISSUE_CODES)[number];

export const ISSUE_SEVERITIES = ["BLOCKER", "WARNING"] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

export const LINE_STATUSES = [
  "READY",
  "NEEDS_CLARIFICATION",
  "NEEDS_ENGINEER",
] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];

export const SPEC_ISSUE_STATUSES = ["OPEN", "RESOLVED"] as const;
export type SpecIssueStatus = (typeof SPEC_ISSUE_STATUSES)[number];

export const CLARIFICATION_STATUSES = ["DRAFT", "SENT"] as const;
export type ClarificationStatus = (typeof CLARIFICATION_STATUSES)[number];

export const interpretationOptionSchema = z.object({
  candidate_family: z.enum([...PRODUCT_FAMILIES, "unknown"]),
  label: z.string().min(1),
  evidence_quote: z.string(),
  block_id: z.string().nullable(),
  reason: z.string().min(1),
});

export type InterpretationOption = z.infer<typeof interpretationOptionSchema>;

export const ambiguityResponseSchema = z.object({
  interpretations: z.array(interpretationOptionSchema).min(2),
  clarification_hint: z.string().min(1),
});

export type AmbiguityResponse = z.infer<typeof ambiguityResponseSchema>;
