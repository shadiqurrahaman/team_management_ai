import { z } from "zod";
import { config } from "./config";
import { ProviderError } from "./errors";
import { postJson } from "./http";

const CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

const chatResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })),
});

/** Asks Groq (OpenAI-compatible API) for a JSON reply and returns the raw text. */
export async function generateJsonText(system: string, user: string, apiKey: string): Promise<string> {
  const body = {
    model: config.groqChatModel(),
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.1,
    response_format: { type: "json_object" },
  };
  const json = await postJson(CHAT_URL, body, { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 20_000 });
  const text = chatResponse.parse(json).choices[0]?.message.content;
  if (!text) throw new ProviderError("Groq returned an empty answer");
  return text;
}
