import { z } from "zod";
import { PRODUCT_FAMILIES } from "./families.js";

export const SPEC_STATUSES = ["explicit", "inferred", "missing", "conflict"] as const;
export type SpecStatus = (typeof SPEC_STATUSES)[number];

/**
 * Evidence-first schema: asking for `evidence_quote` -> `block_id` -> `reason`
 * BEFORE `raw_value` grounds the LLM on real customer text and reduces hallucinations.
 */
export const extractedSpecFieldSchema = z.object({
  evidence_quote: z.string(),
  block_id: z.string().nullable(),
  reason: z.string(),
  raw_value: z.string().nullable(),
  status: z.enum(SPEC_STATUSES),
  note: z.string().optional(),
});

export type ExtractedSpecField = z.infer<typeof extractedSpecFieldSchema>;

export const extractedLineSchema = z.object({
  line_number: z.number().int().positive(),
  product_family: z.enum([...PRODUCT_FAMILIES, "unknown"]),
  description: z.string().min(1),
  specs: z.record(z.string(), extractedSpecFieldSchema),
});

export type ExtractedLine = z.infer<typeof extractedLineSchema>;

export const extractionResponseSchema = z.object({
  lines: z.array(extractedLineSchema),
  warnings: z.array(z.string()).default([]),
});

export type ExtractionResponse = z.infer<typeof extractionResponseSchema>;
