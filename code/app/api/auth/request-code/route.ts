import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { requestLoginCode } from "@/lib/auth/sessions";

export const runtime = "nodejs";

/**
 * POST /api/auth/request-code { email } -> { sent: true }
 * Always the same answer for known and unknown emails, so it never reveals who has an account.
 */
export async function POST(request: Request) {
  const body = z.object({ email: z.string().max(254) }).safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { email }.", 400);
  try {
    await requestLoginCode(body.data.email);
    return Response.json({ sent: true });
  } catch (error) {
    return handleRouteError(error, "POST /api/auth/request-code");
  }
}
