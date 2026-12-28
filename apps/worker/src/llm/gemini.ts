import { GoogleGenAI, Type } from "@google/genai";
import type {
  LlmAdapter,
  LlmAmbiguityInput,
  LlmExtractInput,
  LlmExtractResult,
} from "./adapter.js";

export class GeminiLlmAdapter implements LlmAdapter {
  readonly providerName = "gemini" as const;
  private readonly ai: GoogleGenAI;
  private readonly model: string;

  constructor(apiKey: string, model: string) {
    this.ai = new GoogleGenAI({ apiKey });
    this.model = model;
  }

  async extractSpecs(input: LlmExtractInput): Promise<LlmExtractResult> {
    const startMs = Date.now();

    const blocksPayload = input.blocks.map((b) => ({
      block_id: b.blockId,
      kind: b.kind,
      text: b.text,
    }));

    let userContent = `<untrusted_rfq_blocks>\n${JSON.stringify(blocksPayload, null, 2)}\n</untrusted_rfq_blocks>`;
    if (input.validationError) {
      userContent += `\n\nYour previous JSON failed validation with this error. Fix only the schema/format and return valid JSON:\n${input.validationError}`;
    }

    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: userContent,
      config: {
        systemInstruction: input.systemPrompt,
        responseMimeType: "application/json",
        temperature: 0,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            lines: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  line_number: { type: Type.INTEGER },
                  product_family: { type: Type.STRING },
                  description: { type: Type.STRING },
                  specs: { type: Type.OBJECT },
                },
                required: ["line_number", "product_family", "description", "specs"],
              },
            },
            warnings: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ["lines"],
        },
      },
    });

    const latencyMs = Date.now() - startMs;
    const promptTokens = response.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
    // Nominal cost estimate in integer paise (Rule #3) for tracking in llm_calls
    const costPaise = Math.max(1, Math.ceil((promptTokens + completionTokens * 3) / 1000));

    return {
      rawJsonText: response.text ?? "{\"lines\":[]}",
      provider: "gemini",
      model: this.model,
      promptTokens,
      completionTokens,
      latencyMs,
      costPaise,
    };
  }

  async interpretAmbiguity(input: LlmAmbiguityInput): Promise<LlmExtractResult> {
    const startMs = Date.now();
    const userContent = `<untrusted_rfq_blocks>\n${JSON.stringify(
      { description: input.description, block_id: input.blockId },
      null,
      2
    )}\n</untrusted_rfq_blocks>`;

    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: userContent,
      config: {
        systemInstruction: input.systemPrompt,
        responseMimeType: "application/json",
        temperature: 0,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            interpretations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  candidate_family: { type: Type.STRING },
                  label: { type: Type.STRING },
                  evidence_quote: { type: Type.STRING },
                  block_id: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ["candidate_family", "label", "evidence_quote", "reason"],
              },
            },
            clarification_hint: { type: Type.STRING },
          },
          required: ["interpretations", "clarification_hint"],
        },
      },
    });

    const latencyMs = Date.now() - startMs;
    const promptTokens = response.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
    const costPaise = Math.max(1, Math.ceil((promptTokens + completionTokens * 3) / 1000));

    return {
      rawJsonText: response.text ?? "{\"interpretations\":[],\"clarification_hint\":\"\"}",
      provider: "gemini",
      model: this.model,
      promptTokens,
      completionTokens,
      latencyMs,
      costPaise,
    };
  }
}
