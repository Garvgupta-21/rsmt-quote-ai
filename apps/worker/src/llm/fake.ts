import type { ExtractedLine, ExtractedSpecField } from "@rsmt/shared";
import type {
  LlmAdapter,
  LlmAmbiguityInput,
  LlmExtractInput,
  LlmExtractResult,
} from "./adapter.js";

function spec(
  evidenceQuote: string,
  blockId: string | null,
  reason: string,
  rawValue: string | null,
  status: ExtractedSpecField["status"]
): ExtractedSpecField {
  return {
    evidence_quote: evidenceQuote,
    block_id: blockId,
    reason,
    raw_value: rawValue,
    status,
  };
}

function extractLineFromText(
  text: string,
  blockId: string,
  lineNumber: number
): ExtractedLine[] {
  const results: ExtractedLine[] = [];

  // Scenario: "M20 x 150 hex bolt gr 8.8 HDG - 1200 nos" (T4.2) or "M20 bolt 8.8 SS304" (T5.3)
  const hexMatch = text.match(/(M\d{1,3}(?:\s*[xX×]\s*\d+)?)\s*(?:hex\s+)?bolt([^|\n]*)/i);
  if (hexMatch && !/anchor\s+bolt/i.test(text)) {
    const dimQuote = hexMatch[1]!;
    const hasLength = /[xX×]/.test(dimQuote);
    const specs: Record<string, ExtractedSpecField> = {
      itemType: spec("bolt", blockId, "Explicitly states bolt", "hex_bolt", "explicit"),
      diameter: spec(dimQuote, blockId, "Metric diameter from dimension", dimQuote, "explicit"),
    };
    if (hasLength) {
      specs.length = spec(dimQuote, blockId, "Length in mm from dimension", dimQuote, "explicit");
    }

    const qtyDozen = text.match(/(\d+(?:\.\d+)?\s*(?:dozen|doz))/i);
    const qtyNos = text.match(/(\d[\d,]*\s*(?:nos|pcs|sets))/i);
    if (qtyDozen) {
      specs.quantity = spec(qtyDozen[1]!, blockId, "Quantity in dozens", qtyDozen[1]!, "explicit");
    } else if (qtyNos) {
      specs.quantity = spec(qtyNos[1]!, blockId, "Explicit quantity", qtyNos[1]!, "explicit");
    }

    const gradeMatch = text.match(/((?:gr\.?\s*)?(?:8\.8|10\.9|4\.6|A2-70|SS\s*304|SS\s*316)(?:[\s,]*(?:SS\s*304|SS\s*316|8\.8|10\.9))?)/i);
    if (gradeMatch) {
      specs.grade = spec(gradeMatch[1]!, blockId, "Grade/material written in line", gradeMatch[1]!, "explicit");
    }

    const coatMatch = text.match(/\b(HDG|ZP|Black)\b/i);
    if (coatMatch) {
      specs.coating = spec(coatMatch[1]!, blockId, "Surface coating stated", coatMatch[1]!, "explicit");
    }

    const bareLengthMatch = text.match(/\blength\s+(\d+(?:\.\d+)?)\b/i);
    if (bareLengthMatch) {
      specs.length = spec(bareLengthMatch[0]!, blockId, "Length written without unit", bareLengthMatch[1]!, "explicit");
    }

    results.push({
      line_number: lineNumber,
      product_family: "hex_bolt_nut_washer",
      description: text.slice(0, 120),
      specs,
    });
    return results;
  }

  // Scenario: Customer reply "M24, 600 long, grade 8.8, HDG, J type" (T5.7)
  if (/\bJ[\s-]*type\b/i.test(text) && /\bM\d{1,3}\b/i.test(text)) {
    const specs: Record<string, ExtractedSpecField> = {};
    const dia = text.match(/\b(M\d{1,3})\b/i);
    if (dia) specs.diameter = spec(dia[1]!, blockId, "Diameter in reply", dia[1]!, "explicit");
    const len = text.match(/\b(\d{2,4})\s*long\b/i);
    if (len) specs.totalLength = spec(len[0]!, blockId, "Length in reply", `${len[1]} mm`, "explicit");
    const gr = text.match(/\bgrade\s+(8\.8|10\.9|4\.6)\b/i);
    if (gr) specs.grade = spec(gr[0]!, blockId, "Grade in reply", gr[1]!, "explicit");
    const coat = text.match(/\b(HDG|ZP|Black)\b/i);
    if (coat) specs.coating = spec(coat[1]!, blockId, "Coating in reply", coat[1]!, "explicit");
    const shape = text.match(/\b(J[\s-]*type|L[\s-]*type)\b/i);
    if (shape) specs.anchorShape = spec(shape[1]!, blockId, "Anchor shape in reply", shape[1]!.replace(/\s+/g, "-"), "explicit");

    results.push({
      line_number: lineNumber,
      product_family: "foundation_anchor_bolt",
      description: text.slice(0, 120),
      specs,
    });
    return results;
  }

  // Scenario: "500 anchor bolt and 200 beam forming support" (T4.1)
  const anchorMatch = text.match(/(\d[\d,]*|\d+\s*(?:dozen|doz))\s+anchor\s+bolt/i);
  if (anchorMatch) {
    results.push({
      line_number: results.length + lineNumber,
      product_family: "foundation_anchor_bolt",
      description: `${anchorMatch[1]} anchor bolt`,
      specs: {
        quantity: spec(anchorMatch[1]!, blockId, "Explicit quantity before anchor bolt", anchorMatch[1]!, "explicit"),
      },
    });
  }

  const supportMatch = text.match(/(\d[\d,]*|\d+\s*(?:dozen|doz))\s+beam\s+forming\s+support/i);
  if (supportMatch) {
    results.push({
      line_number: results.length + lineNumber,
      product_family: "unknown",
      description: `${supportMatch[1]} beam forming support`,
      specs: {
        quantity: spec(supportMatch[1]!, blockId, "Explicit quantity before beam forming support", supportMatch[1]!, "explicit"),
      },
    });
  }

  if (results.length > 0) return results;

  // Generic fallback for synthetic 140-row Excel items (T4.4) or "2 dozen ..." (T4.3)
  const dozenQty = text.match(/(\d+(?:\.\d+)?\s*(?:dozen|doz))/i);
  const plainQty = text.match(/Qty:\s*(\d+)/i) ?? text.match(/\b(\d[\d,]*)\s*(?:nos|pcs|sets)\b/i);
  const specs: Record<string, ExtractedSpecField> = {};

  if (dozenQty) {
    specs.quantity = spec(dozenQty[1]!, blockId, "Quantity written in dozens", dozenQty[1]!, "explicit");
  } else if (plainQty) {
    specs.quantity = spec(plainQty[0]!, blockId, "Quantity from row", plainQty[1]!, "explicit");
  }

  // Hook for T4.6: if block contains "FAKE_HALLUCINATION_TEST", intentionally emit a false quote
  if (text.includes("FAKE_HALLUCINATION_TEST")) {
    specs.grade = spec("Grade 10.9 Special", blockId, "Invented grade for test", "10.9", "explicit");
  }

  results.push({
    line_number: lineNumber,
    product_family: text.toLowerCase().includes("rock bolt") ? "rock_bolt" : "hex_bolt_nut_washer",
    description: text.slice(0, 120),
    specs,
  });
  return results;
}

/**
 * Deterministic offline LLM provider (cost = 0 paise in real spend, 1 paise nominal).
 * Lets you build & test Phase 4 without spending API quota or money.
 */
export class FakeLlmAdapter implements LlmAdapter {
  readonly providerName = "fake" as const;

  async extractSpecs(input: LlmExtractInput): Promise<LlmExtractResult> {
    const startMs = Date.now();
    const lines: ExtractedLine[] = [];
    let nextLineNum = 1;

    for (const block of input.blocks) {
      if (block.kind === "table_row" && block.location.isHeader === true) {
        continue;
      }
      const extracted = extractLineFromText(block.text, block.blockId, nextLineNum);
      for (const item of extracted) {
        lines.push(item);
        nextLineNum += 1;
      }
    }

    const payload = JSON.stringify({ lines, warnings: [] });
    return {
      rawJsonText: payload,
      provider: "fake",
      model: "fake-recorded-v1",
      promptTokens: Math.ceil(JSON.stringify(input.blocks).length / 4),
      completionTokens: Math.ceil(payload.length / 4),
      latencyMs: Math.max(1, Date.now() - startMs),
      costPaise: 1,
    };
  }

  async interpretAmbiguity(input: LlmAmbiguityInput): Promise<LlmExtractResult> {
    const startMs = Date.now();
    const isBeamSupport = /beam\s+forming\s+support/i.test(input.description);
    const quote = input.description;

    const payload = JSON.stringify({
      interpretations: isBeamSupport
        ? [
            {
              candidate_family: "formwork_beam_support",
              label: "Adjustable Telescopic Formwork Prop",
              evidence_quote: quote,
              block_id: input.blockId,
              reason: "Customers often say 'beam forming support' when ordering adjustable steel props for concrete beam formwork.",
            },
            {
              candidate_family: "formwork_beam_support",
              label: "Cantilever Beam Support Bracket",
              evidence_quote: quote,
              block_id: input.blockId,
              reason: "Could refer to fabricated steel brackets bolted to tunnel walls to hold formwork beams.",
            },
            {
              candidate_family: "steel_rib",
              label: "Tunnel Steel Rib Arch",
              evidence_quote: quote,
              block_id: input.blockId,
              reason: "In tunnel headings, permanent/temporary steel ribs are sometimes loosely called beam supports.",
            },
          ]
        : [
            {
              candidate_family: "custom_fabricated_part",
              label: "Custom Fabricated Steel Part (Drawing Required)",
              evidence_quote: quote,
              block_id: input.blockId,
              reason: "Description does not match a standard catalog fastener.",
            },
            {
              candidate_family: "formwork_beam_support",
              label: "Standard Formwork / Beam Support",
              evidence_quote: quote,
              block_id: input.blockId,
              reason: "Could be a standard shoring/formwork support item.",
            },
          ],
      clarification_hint: "Ask the buyer which exact product type and load capacity/drawing applies.",
    });

    return {
      rawJsonText: payload,
      provider: "fake",
      model: "fake-recorded-v1",
      promptTokens: Math.ceil(input.description.length / 4),
      completionTokens: Math.ceil(payload.length / 4),
      latencyMs: Math.max(1, Date.now() - startMs),
      costPaise: 1,
    };
  }
}
