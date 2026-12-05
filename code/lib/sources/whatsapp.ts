/**
 * WhatsApp "Export chat" files -> one document per chat per day.
 *
 * WhatsApp has no official API for reading personal chats, so users export the chat on their
 * phone (chat -> More -> Export chat) and upload the .txt or .zip. Supported line formats:
 *   Android: "12/31/23, 9:15 PM - Ann: Hello"     or "31/12/2023, 21:15 - Ann: Hello"
 *   iPhone:  "[31/12/2023, 21:15:03] Ann: Hello"
 * Lines without a timestamp continue the previous message.
 */
import { slugify, withoutExtension } from "../text";
import type { SourceDocument } from "../types";

const TIMESTAMP =
  /^\[?(\d{1,4})[./-](\d{1,2})[./-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([AaPp]\.?\s?[Mm]\.?)?\]?\s*(?:[-–]\s+)?(.*)$/;

/** Placeholders WhatsApp writes instead of media or deleted content. */
const SKIPPED_TEXT = [/^<media omitted>$/i, /omitted>?$/i, /^<attached: .*>$/i, /^this message was deleted$/i, /^null$/];

interface RawMessage {
  numbers: [number, number, number];
  hour: number;
  minute: number;
  meridiem: string | undefined;
  sender: string;
  text: string;
}

/** "WhatsApp Chat with Bali Supplier.txt" -> "Bali Supplier" */
export function chatNameFromFileName(fileName: string): string {
  const name = withoutExtension(fileName.split(/[\\/]/).pop() ?? fileName)
    .replace(/^WhatsApp Chat\s*(with|-)?\s*/i, "")
    .trim();
  return name && name !== "_chat" ? name : "WhatsApp chat";
}

/** Source-key prefix owned by one chat; re-uploading the chat replaces it. */
export function whatsAppPrefix(chatName: string): string {
  return `whatsapp/${slugify(chatName)}/`;
}

export function parseWhatsAppExport(text: string, chatName: string): SourceDocument[] {
  const messages = parseMessages(text);
  const order = dateOrder(messages);

  const byDay = new Map<string, string[]>();
  const senders = new Map<string, Set<string>>();
  for (const message of messages) {
    if (SKIPPED_TEXT.some((pattern) => pattern.test(message.text.trim()))) continue;
    const day = toIsoDay(message.numbers, order);
    if (!day) continue;
    const line = `${clock(message)} ${message.sender}: ${message.text}`;
    byDay.set(day, [...(byDay.get(day) ?? []), line]);
    senders.set(day, (senders.get(day) ?? new Set()).add(message.sender));
  }

  return [...byDay].map(([day, lines]) => ({
    sourceKey: `${whatsAppPrefix(chatName)}${day}`,
    title: `WhatsApp: ${chatName} — ${day}`,
    sourceType: "chat" as const,
    author: [...senders.get(day)!].join(", "),
    date: day,
    text: lines.join("\n"),
  }));
}

function parseMessages(text: string): RawMessage[] {
  const messages: RawMessage[] = [];
  for (const rawLine of text.replace(/[‎‏﻿]/g, "").split(/\r?\n/)) {
    const match = rawLine.match(TIMESTAMP);
    if (!match) {
      // A line without a timestamp continues the previous message.
      const last = messages.at(-1);
      if (last && rawLine.trim()) last.text += `\n${rawLine.trim()}`;
      continue;
    }
    const [, a, b, c, hour, minute, meridiem, rest = ""] = match;
    const separator = rest.indexOf(": ");
    // No "Sender: " part means a system line ("Messages are end-to-end encrypted", "Ann joined").
    if (separator <= 0 || separator > 60) continue;
    messages.push({
      numbers: [Number(a), Number(b), Number(c)],
      hour: Number(hour),
      minute: Number(minute),
      meridiem: meridiem?.replace(/[.\s]/g, "").toUpperCase(),
      sender: rest.slice(0, separator).trim(),
      text: rest.slice(separator + 2).trim(),
    });
  }
  return messages;
}

type DateOrder = "dmy" | "mdy" | "ymd";

/** Exports don't say whether 03/04 is 3 April or March 4, so look at all dates in the file. */
function dateOrder(messages: RawMessage[]): DateOrder {
  if (messages.some((m) => m.numbers[0] > 31)) return "ymd";
  if (messages.some((m) => m.numbers[0] > 12)) return "dmy";
  if (messages.some((m) => m.numbers[1] > 12)) return "mdy";
  return messages.some((m) => m.meridiem) ? "mdy" : "dmy"; // 12-hour clocks are mostly US exports
}

function toIsoDay([a, b, c]: [number, number, number], order: DateOrder): string | null {
  const [year, month, day] = order === "ymd" ? [a, b, c] : order === "dmy" ? [c, b, a] : [c, a, b];
  const fullYear = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${fullYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function clock({ hour, minute, meridiem }: RawMessage): string {
  let h = hour % 12;
  if (meridiem === "PM") h += 12;
  else if (!meridiem) h = hour;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
