import { z } from "zod";
import { DONT_KNOW } from "./config";
import { isOutdated } from "./dates";
import type { ChatResponse, Citation, RetrievedChunk } from "./types";

const modelAnswer = z.object({
  answer: z.string(),
  citations: z.array(z.number()).catch([]),
  confidence: z.enum(["low", "medium", "high"]).catch("low"),
});

/** Matches "[2]" and also "[1, 3]". */
const MARKER = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

export function dontKnowResponse(): ChatResponse {
  return { answer: DONT_KNOW, citations: [], confidence: "low" };
}

/**
 * Turns the model's JSON into the API response.
 *
 * Citations are built only from the retrieved chunks: the model gives source numbers,
 * never titles or dates, so it cannot invent a citation. Markers are renumbered 1..n in
 * order of first use, and unknown numbers are dropped. An answer with no valid citation
 * is treated as "I don't know": the assistant never shows an unsupported claim.
 */
export function toChatResponse(raw: unknown, sources: RetrievedChunk[], today: Date): ChatResponse {
  const parsed = modelAnswer.safeParse(raw);
  if (!parsed.success) return dontKnowResponse();

  let text = parsed.data.answer.trim();
  if (!text.match(MARKER) && parsed.data.citations.length > 0) {
    // The model listed its sources but forgot the inline markers: attach them at the end.
    text += ` ${parsed.data.citations.map((n) => `[${n}]`).join("")}`;
  }

  const numberBySource = new Map<number, number>();
  const answer = text
    .replace(MARKER, (_match, list: string) =>
      list
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((sourceNumber) => sources[sourceNumber - 1] !== undefined)
        .map((sourceNumber) => {
          if (!numberBySource.has(sourceNumber)) numberBySource.set(sourceNumber, numberBySource.size + 1);
          return `[${numberBySource.get(sourceNumber)}]`;
        })
        .join(""),
    )
    .replace(/ {2,}/g, " ")
    .trim();

  if (numberBySource.size === 0) return dontKnowResponse();

  const citations = [...numberBySource].map(([sourceNumber, number]) =>
    toCitation(number, sources[sourceNumber - 1]!, today),
  );
  return { answer, citations, confidence: parsed.data.confidence };
}

function toCitation(number: number, source: RetrievedChunk, today: Date): Citation {
  return {
    number,
    title: source.title,
    sourceType: source.sourceType,
    author: source.author,
    branch: source.branch,
    date: source.date,
    outdated: isOutdated(source.date, today),
    snippet: source.content,
  };
}
