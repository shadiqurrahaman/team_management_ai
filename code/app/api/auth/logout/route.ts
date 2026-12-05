import { NextResponse, type NextRequest } from "next/server";
import { handleRouteError } from "@/lib/api";
import { deleteSession } from "@/lib/auth/sessions";
import { AUTH } from "@/lib/config";

export const runtime = "nodejs";

/** POST /api/auth/logout -> ends the session in the database and clears the cookie. */
export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get(AUTH.sessionCookie)?.value;
    if (token) await deleteSession(token);
    const response = NextResponse.json({ signedOut: true });
    response.cookies.set(AUTH.sessionCookie, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    return handleRouteError(error, "POST /api/auth/logout");
  }
}
