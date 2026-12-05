import { DONT_KNOW } from "./config";
import { isOutdated, toIsoDate } from "./dates";
import type { RetrievedChunk } from "./types";

export function buildSystemPrompt(today: Date): string {
  return `You are an internal knowledge assistant for the staff of a business with several branches. Today is ${toIsoDate(today)}.

Rules:
1. Answer only from the numbered sources in the user message. Never use outside knowledge.
2. Cite every factual sentence with its source number in square brackets, for example [2] or [1][3].
3. If sources conflict, mention both with their dates and prefer the newer source.
4. Sources marked "may be outdated" are more than 12 months old. If you rely on one, say it may be outdated.
5. Each source says which branch it is about, or "all branches". When the branch matters, say it.
6. If the sources do not answer the question, the answer must be exactly: "${DONT_KNOW}"
7. Keep the answer concise (at most about 120 words) and practical for staff.

Reply with JSON only, in this shape:
{"answer": "text with [n] citations", "citations": [source numbers used], "confidence": "low" | "medium" | "high"}`;
}

export function buildUserPrompt(question: string, sources: RetrievedChunk[], today: Date): string {
  const formatted = sources.map((source, index) => {
    const outdated = isOutdated(source.date, today) ? " (may be outdated)" : "";
    const author = source.author ? ` | Author: ${source.author}` : "";
    const branch = ` | Branch: ${source.branch ?? "all branches"}`;
    return `[${index + 1}] ${source.title} | Type: ${source.sourceType}${branch}${author} | Date: ${source.date}${outdated}\n${source.content}`;
  });
  return `Sources:\n\n${formatted.join("\n\n")}\n\nQuestion: ${question}`;
}
