/**
 * Helpers shared by the Gmail start and callback routes.
 *
 * CSRF protection: the start route puts a random nonce in Google's `state` parameter and in
 * an httpOnly cookie. The callback only continues when both match.
 */
import { z } from "zod";

export const OAUTH_COOKIE = "gmail_oauth";
export const OAUTH_COOKIE_PATH = "/api/connectors/gmail";

const pendingConnect = z.object({
  nonce: z.string(),
  /** Who started the sign-in: the callback must be completed by the same signed-in user. */
  userId: z.number(),
  tenantId: z.string(),
  /** Branch the emails go to (already checked at start); null means the whole company. */
  siteId: z.string().nullable(),
  query: z.string(),
});
export type PendingConnect = z.infer<typeof pendingConnect>;

export function encodePending(pending: PendingConnect): string {
  return Buffer.from(JSON.stringify(pending)).toString("base64url");
}

export function decodePending(cookie: string | undefined): PendingConnect | null {
  if (!cookie) return null;
  try {
    return pendingConnect.parse(JSON.parse(Buffer.from(cookie, "base64url").toString("utf8")));
  } catch {
    return null;
  }
}

/** Must be registered exactly as an "Authorized redirect URI" in Google Cloud. */
export function redirectUri(request: Request): string {
  return new URL("/api/connectors/gmail/callback", request.url).toString();
}

/** Back to the Sources page (same company and branch) with a message in the URL. */
export function sourcesUrl(
  request: Request,
  tenantId: string,
  siteId: string | null,
  params: Record<string, string>,
): URL {
  const url = new URL("/sources", request.url);
  if (tenantId) url.searchParams.set("tenant", tenantId);
  if (siteId) url.searchParams.set("site", siteId);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}
