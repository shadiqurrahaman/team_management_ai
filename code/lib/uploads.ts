/** Turns an uploaded file into documents, for the WhatsApp and spreadsheet connectors. */
import { unzipSync } from "fflate";
import { InvalidUploadError } from "./errors";
import { parseSpreadsheet, spreadsheetPrefix } from "./sources/spreadsheet";
import { chatNameFromFileName, parseWhatsAppExport, whatsAppPrefix } from "./sources/whatsapp";
import type { SourceDocument } from "./types";

export const UPLOAD_KINDS = ["whatsapp", "spreadsheet"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export interface ParsedUpload {
  documents: SourceDocument[];
  /** Source-key prefix this file owns; re-uploading the same file replaces its documents. */
  prefix: string;
}

const MAX_UNZIPPED_BYTES = 20 * 1024 * 1024;

export async function readUpload(kind: UploadKind, fileName: string, data: Uint8Array, fileDate: string): Promise<ParsedUpload> {
  if (kind === "whatsapp") {
    const chatName = chatNameFromFileName(fileName);
    const documents = parseWhatsAppExport(whatsAppText(fileName, data), chatName);
    if (documents.length === 0) throw new InvalidUploadError("No messages found. Is this a WhatsApp chat export (.txt or .zip)?");
    return { documents, prefix: whatsAppPrefix(chatName) };
  }

  let documents: SourceDocument[];
  try {
    documents = await parseSpreadsheet(fileName, data, fileDate);
  } catch (error) {
    throw new InvalidUploadError(`Could not read this spreadsheet: ${(error as Error).message}`);
  }
  if (documents.length === 0) throw new InvalidUploadError("No rows found. The first row should hold the column names.");
  return { documents, prefix: spreadsheetPrefix(fileName) };
}

/** A .txt export is the chat itself; a .zip export (with media) contains it as a .txt file. */
function whatsAppText(fileName: string, data: Uint8Array): string {
  if (!fileName.toLowerCase().endsWith(".zip")) return new TextDecoder().decode(data);

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (file) => file.name.toLowerCase().endsWith(".txt") && file.originalSize <= MAX_UNZIPPED_BYTES,
    });
  } catch {
    throw new InvalidUploadError("This .zip file could not be opened.");
  }
  const chat = Object.values(files)[0];
  if (!chat) throw new InvalidUploadError("No chat .txt file found inside the .zip.");
  return new TextDecoder().decode(chat);
}
