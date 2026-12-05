import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { importTarget } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { AccessDeniedError, UnauthorizedError } from "@/lib/errors";
import { buildAuthUrl, isGoogleConfigured } from "@/lib/google";
import { encodePending, OAUTH_COOKIE, OAUTH_COOKIE_PATH, redirectUri, sourcesUrl } from "../oauth";

export const runtime = "nodejs";

/** GET /api/connectors/gmail/start?tenantId=…&siteId=…&query=… -> redirects to Google's sign-in page. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tenantId = params.get("tenantId") ?? "";
  const chosenSite = params.get("siteId") || null;
  const query = (params.get("query") ?? "").trim().slice(0, 300);
  const back = (message: string) => NextResponse.redirect(sourcesUrl(request, tenantId, chosenSite, { error: message }));

  if (!isGoogleConfigured()) return back("Gmail is not set up yet. See docs/connectors.md.");

  let userId: number;
  let siteId: string | null;
  try {
    const { user, membership } = await requireMembership(tenantId);
    userId = user.id;
    siteId = importTarget(membership, chosenSite).siteId;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.redirect(new URL("/login", request.url));
    if (error instanceof AccessDeniedError) return back(error.message);
    throw error;
  }

  const nonce = randomBytes(16).toString("hex");
  const response = NextResponse.redirect(buildAuthUrl(redirectUri(request), nonce));
  response.cookies.set(OAUTH_COOKIE, encodePending({ nonce, userId, tenantId, siteId, query }), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: OAUTH_COOKIE_PATH,
    maxAge: 600,
  });
  return response;
}
