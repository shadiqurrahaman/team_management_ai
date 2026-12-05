/** Parsers for the files in data/{tenant}/: notes and emails. Pure, so easy to test. */
import { z } from "zod";
import { senderName } from "../lib/text";
import type { SourceDocument } from "../lib/types";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected a YYYY-MM-DD date");

/** Markdown note with front matter: --- title / author / date / branch (optional) --- then the body. */
export function parseNote(sourceKey: string, raw: string): SourceDocument {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) throw new Error(`${sourceKey}: missing front matter (--- title, author, date ---)`);
  const fields = parseFields(match[1]!);
  return {
    sourceKey,
    sourceType: "note",
    title: requireField(sourceKey, fields, "title"),
    author: fields.author ?? null,
    date: requireDate(sourceKey, fields, "date"),
    text: match[2]!.trim(),
    siteId: fields.branch ?? null,
  };
}

/** Plain-text email: From / Date / Subject / Branch (optional) headers, a blank line, then the body. */
export function parseEmail(sourceKey: string, raw: string): SourceDocument {
  const [head = "", ...body] = raw.trim().split(/\r?\n\r?\n/);
  const fields = parseFields(head);
  return {
    sourceKey,
    sourceType: "email",
    title: requireField(sourceKey, fields, "subject"),
    author: fields.from ? senderName(fields.from) : null,
    date: requireDate(sourceKey, fields, "date"),
    text: body.join("\n\n").trim(),
    siteId: fields.branch ?? null,
  };
}

/** Parses "Key: value" lines into lower-case keys. */
function parseFields(block: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator > 0) fields[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim();
  }
  return fields;
}

function requireField(sourceKey: string, fields: Record<string, string>, name: string): string {
  const value = fields[name];
  if (!value) throw new Error(`${sourceKey}: missing "${name}"`);
  return value;
}

function requireDate(sourceKey: string, fields: Record<string, string>, name: string): string {
  const value = requireField(sourceKey, fields, name);
  if (!isoDate.safeParse(value).success) throw new Error(`${sourceKey}: "${name}" must be YYYY-MM-DD`);
  return value;
}
