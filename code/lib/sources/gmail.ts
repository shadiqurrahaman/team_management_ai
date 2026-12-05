/**
 * Gmail API messages -> documents (one per email). Pure functions; the HTTP calls live in
 * lib/google.ts and the sync loop in lib/gmail-sync.ts.
 */
import { z } from "zod";
import { toIsoDate } from "../dates";
import { senderName } from "../text";
import type { SourceDocument } from "../types";

const MAX_BODY_CHARS = 20_000;

export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: GmailPart[];
}

const gmailPart: z.ZodType<GmailPart> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
    body: z.object({ data: z.string().optional() }).optional(),
    parts: z.array(gmailPart).optional(),
  }),
);

export const gmailMessage = z.object({
  id: z.string(),
  internalDate: z.string(),
  snippet: z.string().optional(),
  payload: gmailPart,
});

export type GmailMessage = z.infer<typeof gmailMessage>;

/** Gmail search that skips noise. First sync looks back `firstSyncDays`; later syncs since the last one. */
export function buildSyncQuery(userQuery: string, lastSyncedAt: Date | null, firstSyncDays: number): string {
  const window = lastSyncedAt
    ? `after:${Math.floor(lastSyncedAt.getTime() / 1000) - 3600}` // one hour overlap; duplicates are skipped by hash
    : `newer_than:${firstSyncDays}d`;
  return ["-in:spam -in:trash -category:promotions -category:social", userQuery.trim(), window].filter(Boolean).join(" ");
}

export function gmailMessageToDocument(account: string, message: GmailMessage): SourceDocument | null {
  const header = (name: string) =>
    message.payload.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

  const body = stripQuotedReply(extractBody(message.payload)) || message.snippet?.trim() || "";
  if (!body) return null;

  return {
    sourceKey: `gmail/${account}/${message.id}`,
    title: header("Subject").trim() || "(no subject)",
    sourceType: "email",
    author: header("From") ? senderName(header("From")) : null,
    date: toIsoDate(new Date(Number(message.internalDate))),
    text: body.slice(0, MAX_BODY_CHARS),
  };
}

/** Finds the readable body: plain text if present, otherwise HTML turned into text. Skips attachments. */
export function extractBody(part: GmailPart): string {
  return findBody(part, "text/plain") || htmlToText(findBody(part, "text/html"));
}

function findBody(part: GmailPart, mimeType: string): string {
  if (part.filename) return ""; // attachment
  if (part.mimeType === mimeType && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  for (const child of part.parts ?? []) {
    const found = findBody(child, mimeType);
    if (found) return found;
  }
  return "";
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Keeps only the new part of a reply: drops quoted history ("On … wrote:", "> …"). */
export function stripQuotedReply(text: string): string {
  const kept: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^On .{5,300} wrote:\s*$/.test(line.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break;
    if (line.trimStart().startsWith(">")) continue;
    kept.push(line.trimEnd());
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
