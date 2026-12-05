import { z } from "zod";
import { config, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "./config";
import { ProviderError } from "./errors";
import { postJson } from "./http";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const MAX_BATCH_SIZE = 100; // limit of batchEmbedContents

export interface TextToEmbed {
  text: string;
  /** Document title. Helps the embedding model; only sent for documents. */
  title?: string;
}

const embedResponse = z.object({
  embeddings: z.array(z.object({ values: z.array(z.number()) })),
});

const generateResponse = z.object({
  candidates: z
    .array(z.object({ content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional() }))
    .optional(),
});

function authHeaders() {
  return { "x-goog-api-key": config.geminiApiKey() };
}

/** Embeds a user question for search. */
export async function embedQuery(question: string): Promise<number[]> {
  const [vector] = await embedBatch([{ text: question }], "RETRIEVAL_QUERY", 0);
  if (!vector) throw new ProviderError("Gemini returned no embedding");
  return vector;
}

/** Embeds document chunks for storage. Batches, and waits on rate limits (ingestion only). */
export async function embedDocuments(items: TextToEmbed[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < items.length; start += MAX_BATCH_SIZE) {
    const batch = items.slice(start, start + MAX_BATCH_SIZE);
    vectors.push(...(await embedBatch(batch, "RETRIEVAL_DOCUMENT", 5)));
  }
  return vectors;
}

async function embedBatch(
  items: TextToEmbed[],
  taskType: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT",
  retries: number,
): Promise<number[][]> {
  const model = `models/${EMBEDDING_MODEL}`;
  const body = {
    requests: items.map((item) => ({
      model,
      content: { parts: [{ text: item.text }] },
      taskType,
      title: taskType === "RETRIEVAL_DOCUMENT" ? item.title : undefined,
      outputDimensionality: EMBEDDING_DIMENSIONS,
    })),
  };
  const json = await postJson(`${API_BASE}/${model}:batchEmbedContents`, body, { headers: authHeaders(), retries });
  const { embeddings } = embedResponse.parse(json);
  if (embeddings.length !== items.length) throw new ProviderError("Gemini returned the wrong number of embeddings");
  return embeddings.map((embedding) => normalize(embedding.values));
}

/** Truncated Gemini embeddings are not unit length; normalising keeps similarity scores comparable. */
function normalize(vector: number[]): number[] {
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

/** Asks Gemini for a JSON reply and returns the raw text. */
export async function generateJsonText(system: string, user: string): Promise<string> {
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: { responseMimeType: "application/json" },
  };
  const url = `${API_BASE}/models/${config.geminiChatModel()}:generateContent`;
  const json = generateResponse.parse(await postJson(url, body, { headers: authHeaders(), timeoutMs: 20_000 }));
  const text = json.candidates?.[0]?.content?.parts.map((part) => part.text ?? "").join("");
  if (!text) throw new ProviderError("Gemini returned an empty answer");
  return text;
}
