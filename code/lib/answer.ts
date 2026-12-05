import { dontKnowResponse, toChatResponse } from "./citations";
import { embedQuery } from "./gemini";
import { generateJson } from "./llm";
import { buildSystemPrompt, buildUserPrompt } from "./prompt";
import { hybridSearch } from "./retrieval";
import type { ChatResponse, Scope } from "./types";

/** The full question-answering pipeline: embed, search (within the user's scope), generate, cite. */
export async function answerQuestion(scope: Scope, question: string, today = new Date()): Promise<ChatResponse> {
  const questionEmbedding = await embedQuery(question);
  const sources = await hybridSearch(scope, question, questionEmbedding);
  if (sources.length === 0) return dontKnowResponse();

  const raw = await generateJson(buildSystemPrompt(today), buildUserPrompt(question, sources, today));
  return toChatResponse(raw, sources, today);
}
