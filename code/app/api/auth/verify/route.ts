import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { sessionCookieOptions } from "@/lib/auth/current";
import { verifyLoginCode } from "@/lib/auth/sessions";
import { AUTH } from "@/lib/config";

export const runtime = "nodejs";

/** POST /api/auth/verify { email, code } -> sets the session cookie. */
export async function POST(request: Request) {
  const body = z.object({ email: z.string().max(254), code: z.string().max(20) }).safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { email, code }.", 400);
  try {
    const token = await verifyLoginCode(body.data.email, body.data.code);
    if (!token) return apiError("Wrong or expired code. Check it, or ask for a new one.", 401);
    const response = NextResponse.json({ signedIn: true });
    response.cookies.set(AUTH.sessionCookie, token, sessionCookieOptions(new URL(request.url).protocol === "https:"));
    return response;
  } catch (error) {
    return handleRouteError(error, "POST /api/auth/verify");
  }
}
