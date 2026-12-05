import type { ImportResult, Role, SourceType } from "@/lib/types";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  area_manager: "Area manager",
  branch_manager: "Branch manager",
};

export const SOURCE_LABEL: Record<SourceType, string> = {
  note: "Note",
  email: "Email",
  chat: "WhatsApp chat",
  spreadsheet: "Spreadsheet",
};

/** "Imported 12 new or changed documents (15 chunks). 3 unchanged." */
export function describeImport(result: ImportResult): string {
  const parts = [`Imported ${result.imported} new or changed document${result.imported === 1 ? "" : "s"} (${result.chunks} chunks).`];
  if (result.unchanged) parts.push(`${result.unchanged} unchanged.`);
  if (result.removed) parts.push(`${result.removed} removed.`);
  return parts.join(" ");
}
