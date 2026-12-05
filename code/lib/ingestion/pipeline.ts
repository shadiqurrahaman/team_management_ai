/**
 * The one ingestion pipeline every source uses:
 * SourceDocument[] -> skip unchanged -> chunk -> embed -> store (within a scope).
 */
import { ImportTooLargeError } from "../errors";
import { embedDocuments } from "../gemini";
import type { ImportResult, Scope, SourceDocument } from "../types";
import { chunkText } from "./chunk";
import { documentKey, hashDocument, saveDocuments, storedHashes, type PreparedDocument, type Removal } from "./store";

export interface IngestOptions {
  /**
   * Source-key prefixes this import fully owns. Stored documents under these prefixes that
   * are missing from this import are deleted (e.g. a re-uploaded spreadsheet lost a sheet).
   * Leave empty for additive imports such as Gmail sync.
   */
  replacePrefixes?: string[];
  /** Limit those deletions to one branch (null: whole-company documents). Omit for every branch. */
  replaceInSite?: string | null;
  /** Refuse imports that would embed more chunks than this (keeps web requests short). */
  maxNewChunks?: number;
}

/**
 * Stores documents for one company. Each document goes to its own `siteId` (null: whole
 * company), and `scope` must be allowed to write there: row-level security refuses otherwise.
 */
export async function ingestDocuments(
  scope: Scope,
  documents: SourceDocument[],
  options: IngestOptions = {},
): Promise<ImportResult> {
  const unique = [...new Map(documents.map((doc) => [documentKey(doc.siteId, doc.sourceKey), doc])).values()];
  const stored = await storedHashes(scope);
  const changed = unique.filter((doc) => stored.get(documentKey(doc.siteId, doc.sourceKey)) !== hashDocument(doc));

  const prepared = await prepare(changed, options.maxNewChunks);
  const removal: Removal = {
    prefixes: options.replacePrefixes ?? [],
    keep: unique.map((doc) => ({ siteId: doc.siteId ?? null, sourceKey: doc.sourceKey })),
    ...("replaceInSite" in options ? { inSite: options.replaceInSite ?? null } : {}),
  };
  const removed = await saveDocuments(scope, prepared, removal);

  return {
    imported: changed.length,
    unchanged: unique.length - changed.length,
    removed,
    chunks: prepared.reduce((sum, doc) => sum + doc.chunks.length, 0),
  };
}

async function prepare(documents: SourceDocument[], maxNewChunks = Infinity): Promise<PreparedDocument[]> {
  const pieces = documents.flatMap((doc, docIndex) =>
    chunkText(doc.text).map((content) => ({ docIndex, content, title: doc.title })),
  );
  if (pieces.length > maxNewChunks) {
    throw new ImportTooLargeError(
      `This import has ${pieces.length} new text chunks; the limit per upload is ${maxNewChunks}. ` +
        "Split the file, or load it with `npm run ingest`.",
    );
  }

  const embeddings = pieces.length > 0 ? await embedDocuments(pieces.map((p) => ({ text: p.content, title: p.title }))) : [];

  return documents.map((doc, docIndex) => ({
    ...doc,
    contentHash: hashDocument(doc),
    chunks: pieces.flatMap((piece, i) =>
      piece.docIndex === docIndex ? [{ content: piece.content, embedding: embeddings[i]! }] : [],
    ),
  }));
}
