/**
 * Google OAuth 2.0 and the Gmail API, with plain fetch (no SDK).
 * Scope: gmail.readonly. We can read mail; we can never send, change or delete it.
 */
import { z } from "zod";
import { config } from "./config";
import { ConnectionExpiredError, ProviderError } from "./errors";
import { requestJson } from "./http";
import { gmailMessage, type GmailMessage } from "./sources/gmail";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

const tokenResponse = z.object({ access_token: z.string(), refresh_token: z.string().optional() });

export function isGoogleConfigured(): boolean {
  return Boolean(config.googleClientId() && config.googleClientSecret() && process.env.TOKEN_ENCRYPTION_KEY);
}

function client() {
  const id = config.googleClientId();
  const secret = config.googleClientSecret();
  if (!id || !secret) throw new Error("Gmail is not set up: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing.");
  return { id, secret };
}

/** The Google sign-in page. `prompt=consent` makes Google return a refresh token every time. */
export function buildAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: client().id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

/** Trades the one-time code from the callback for tokens. */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string }> {
  const { id, secret } = client();
  const body = new URLSearchParams({
    code,
    client_id: id,
    client_secret: secret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const tokens = tokenResponse.parse(await requestJson(TOKEN_URL, { method: "POST", body }));
  if (!tokens.refresh_token) throw new ProviderError("Google did not return a refresh token. Please try connecting again.");
  return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
}

/** Gets a fresh access token (they last one hour). Throws ConnectionExpiredError when access was revoked. */
export async function refreshAccessToken(refreshToken: string): Promise<string> {
  const { id, secret } = client();
  const body = new URLSearchParams({ refresh_token: refreshToken, client_id: id, client_secret: secret, grant_type: "refresh_token" });
  try {
    return tokenResponse.parse(await requestJson(TOKEN_URL, { method: "POST", body })).access_token;
  } catch (error) {
    if (error instanceof ProviderError && (error.status === 400 || error.status === 401)) {
      throw new ConnectionExpiredError("Google access expired or was revoked.");
    }
    throw error;
  }
}

/** Best effort: tells Google to forget the grant. */
export async function revokeToken(token: string): Promise<void> {
  await requestJson(REVOKE_URL, { method: "POST", body: new URLSearchParams({ token }) }).catch(() => undefined);
}

export async function getAccountEmail(accessToken: string): Promise<string> {
  const json = await requestJson(`${GMAIL_API}/profile`, { headers: bearer(accessToken) });
  return z.object({ emailAddress: z.string() }).parse(json).emailAddress;
}

export async function listMessageIds(accessToken: string, query: string, max: number): Promise<string[]> {
  const params = new URLSearchParams({ q: query, maxResults: String(max) });
  const json = await requestJson(`${GMAIL_API}/messages?${params}`, { headers: bearer(accessToken) });
  const { messages = [] } = z.object({ messages: z.array(z.object({ id: z.string() })).optional() }).parse(json);
  return messages.map((message) => message.id);
}

export async function getMessage(accessToken: string, id: string): Promise<GmailMessage> {
  const json = await requestJson(`${GMAIL_API}/messages/${id}?format=full`, { headers: bearer(accessToken) });
  return gmailMessage.parse(json);
}

function bearer(accessToken: string) {
  return { Authorization: `Bearer ${accessToken}` };
}
