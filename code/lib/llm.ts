import { config } from "./config";
import { ProviderError } from "./errors";
import * as gemini from "./gemini";
import * as groq from "./groq";

/**
 * The one entry point for answer generation. Uses Gemini, and falls back to Groq when
 * Gemini fails (for example on a free-tier rate limit) and GROQ_API_KEY is set.
 */
export async function generateJson(system: string, user: string): Promise<unknown> {
  let text: string;
  try {
    text = await gemini.generateJsonText(system, user);
  } catch (error) {
    const groqApiKey = config.groqApiKey();
    if (!(error instanceof ProviderError) || !groqApiKey) throw error;
    console.warn(`Gemini failed, falling back to Groq: ${error.message}`);
    text = await groq.generateJsonText(system, user, groqApiKey);
  }
  return parseJson(text);
}

function parseJson(text: string): unknown {
  const withoutFence = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(withoutFence);
  } catch {
    throw new ProviderError("The model did not return valid JSON");
  }
}
