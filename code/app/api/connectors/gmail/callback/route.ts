import { NextResponse, type NextRequest } from "next/server";
import { exactTarget } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { saveGmailConnection } from "@/lib/connections";
import { AccessDeniedError, UnauthorizedError } from "@/lib/errors";
import { exchangeCode, getAccountEmail } from "@/lib/google";
import { decodePending, OAUTH_COOKIE, OAUTH_COOKIE_PATH, redirectUri, sourcesUrl } from "../oauth";

export const runtime = "nodejs";

/** GET /api/connectors/gmail/callback?code=…&state=… — Google sends the user back here after sign-in. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const pending = decodePending(request.cookies.get(OAUTH_COOKIE)?.value);
  const tenantId = pending?.tenantId ?? "";
  const siteId = pending?.siteId ?? null;

  const finish = (result: Record<string, string>) => {
    const response = NextResponse.redirect(sourcesUrl(request, tenantId, siteId, result));
    response.cookies.set(OAUTH_COOKIE, "", { path: OAUTH_COOKIE_PATH, maxAge: 0 });
    return response;
  };

  if (params.get("error")) return finish({ error: "Gmail was not connected (access was not granted)." });
  const code = params.get("code");
  if (!pending || !code || params.get("state") !== pending.nonce) {
    return finish({ error: "The sign-in link expired or was already used. Please try again." });
  }

  try {
    // Check access again: the user must still be signed in, be the same person, and may write there.
    const { user, membership } = await requireMembership(tenantId);
    if (user.id !== pending.userId) throw new AccessDeniedError("Gmail sign-in was started by another user.");
    const target = exactTarget(membership, siteId);

    const { accessToken, refreshToken } = await exchangeCode(code, redirectUri(request));
    const account = await getAccountEmail(accessToken);
    await saveGmailConnection(target, account, pending.query, refreshToken);
    return finish({ connected: account });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.redirect(new URL("/login", request.url));
    if (error instanceof AccessDeniedError) return finish({ error: error.message });
    console.error("Gmail callback failed:", error);
    return finish({ error: "Could not connect Gmail. Please try again." });
  }
}
