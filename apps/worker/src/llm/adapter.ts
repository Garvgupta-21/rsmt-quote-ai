import type { ExtractionBlockInput } from "@rsmt/core";

export interface LlmExtractInput {
  promptVersion: string;
  systemPrompt: string;
  blocks: ExtractionBlockInput[];
  validationError?: string;
}

export interface LlmExtractResult {
  rawJsonText: string;
  provider: "fake" | "gemini";
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  costPaise: number;
}

export interface LlmAmbiguityInput {
  promptVersion: string;
  systemPrompt: string;
  description: string;
  blockId: string | null;
}

export interface LlmAdapter {
  readonly providerName: "fake" | "gemini";
  extractSpecs(input: LlmExtractInput): Promise<LlmExtractResult>;
  interpretAmbiguity(input: LlmAmbiguityInput): Promise<LlmExtractResult>;
}
