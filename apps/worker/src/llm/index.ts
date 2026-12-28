import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Env } from "@rsmt/shared";
import type { LlmAdapter } from "./adapter.js";
import { FakeLlmAdapter } from "./fake.js";
import { GeminiLlmAdapter } from "./gemini.js";

export function createLlmAdapter(env: Env): LlmAdapter {
  if (env.LLM_PROVIDER === "gemini") {
    if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY === "your_gemini_api_key_here") {
      throw new Error("LLM_PROVIDER=gemini requires a real GEMINI_API_KEY in .env");
    }
    return new GeminiLlmAdapter(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  }
  return new FakeLlmAdapter();
}

export async function loadPromptTemplate(
  versionOrName = "v1",
  promptName = "extract-specs"
): Promise<string> {
  // Supports both loadPromptTemplate("v1") and loadPromptTemplate("v1", "clarify-ambiguity")
  const fileName = `${promptName}.${versionOrName}.md`;
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, `prompts/${fileName}`);
    if (existsSync(candidate)) {
      return readFile(candidate, "utf8");
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Prompt file prompts/${fileName} not found`);
}

export type { LlmAdapter, LlmAmbiguityInput, LlmExtractInput, LlmExtractResult } from "./adapter.js";
export { FakeLlmAdapter } from "./fake.js";
export { GeminiLlmAdapter } from "./gemini.js";
