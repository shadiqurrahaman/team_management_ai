import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { answerQuestion } from "@/lib/answer";
import { viewScope } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import type { ChatResponse } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 30;

const chatRequest = z.object({
  tenantId: z.string().min(1).max(64),
  siteId: z.string().max(64).optional(),
  question: z.string().trim().min(1).max(500),
});

/** POST /api/chat { tenantId, siteId?, question } -> { answer, citations, confidence } */
export async function POST(request: Request) {
  const body = chatRequest.safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId, question } with a question of 1-500 characters.", 400);

  const { tenantId, siteId, question } = body.data;
  try {
    const { membership } = await requireMembership(tenantId);
    const response: ChatResponse = await answerQuestion(viewScope(membership, siteId), question);
    return Response.json(response);
  } catch (error) {
    return handleRouteError(error, "POST /api/chat");
  }
}
