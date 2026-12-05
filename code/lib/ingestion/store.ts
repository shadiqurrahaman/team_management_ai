/** Database reads and writes for documents and chunks. Every query runs inside withScope(). */
import { createHash } from "node:crypto";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "../config";
import { getPool, scopeParams, scopeSql, toVectorLiteral, withScope, type Queryable } from "../db";
import { SOURCE_TYPES, type Scope, type SourceDocument, type SourceType, type Tenant } from "../types";

export interface EmbeddedChunk {
  content: string;
  embedding: number[];
}

export interface PreparedDocument extends SourceDocument {
  contentHash: string;
  chunks: EmbeddedChunk[];
}

/** Changes when the document or the embedding setup changes, so either triggers a re-embed. */
export function hashDocument(doc: SourceDocument): string {
  const parts = [EMBEDDING_MODEL, EMBEDDING_DIMENSIONS, doc.title, doc.sourceType, doc.author, doc.date, doc.text];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/** A document's identity: its branch (or whole company) plus its source key. */
export function documentKey(siteId: string | null | undefined, sourceKey: string): string {
  return JSON.stringify([siteId ?? null, sourceKey]);
}

export async function upsertTenant(tenant: Tenant): Promise<void> {
  await getPool().query(
    "INSERT INTO tenants (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name",
    [tenant.id, tenant.name],
  );
}

/** documentKey -> content_hash for the documents visible in the scope. */
export async function storedHashes(scope: Scope): Promise<Map<string, string>> {
  return withScope(scope, async (db) => {
    const { rows } = await db.query<{ site_id: string | null; source_key: string; content_hash: string }>(
      `SELECT d.site_id, d.source_key, d.content_hash FROM documents d WHERE ${scopeSql("d", 1)}`,
      scopeParams(scope),
    );
    return new Map(rows.map((row) => [documentKey(row.site_id, row.source_key), row.content_hash]));
  });
}

/** Number of documents per source type visible in the scope. */
export async function countDocuments(scope: Scope): Promise<Record<SourceType, number>> {
  return withScope(scope, async (db) => {
    const { rows } = await db.query<{ source_type: SourceType; n: number }>(
      `SELECT d.source_type, count(*)::int AS n FROM documents d WHERE ${scopeSql("d", 1)} GROUP BY d.source_type`,
      scopeParams(scope),
    );
    const counts = Object.fromEntries(SOURCE_TYPES.map((type) => [type, 0])) as Record<SourceType, number>;
    for (const row of rows) counts[row.source_type] = row.n;
    return counts;
  });
}

export interface Removal {
  /** Source-key prefixes owned by this import, e.g. "notes/" or "whatsapp/delta-supplier/". */
  prefixes: string[];
  /** Documents present in this import; everything else under the prefixes is deleted. */
  keep: { siteId: string | null; sourceKey: string }[];
  /**
   * Only delete documents of this branch (null: whole-company documents).
   * Undefined: every branch, for imports that own the prefixes everywhere (the CLI).
   */
  inSite?: string | null;
}

/**
 * Writes changed documents (replacing their chunks) and deletes documents that vanished
 * from the source, in one transaction. Returns the number of removed documents.
 */
export async function saveDocuments(scope: Scope, changed: PreparedDocument[], removal?: Removal): Promise<number> {
  return withScope(scope, async (db) => {
    for (const doc of changed) await saveDocument(db, scope.tenantId, doc);
    if (!removal || removal.prefixes.length === 0) return 0;

    const result = await db.query(
      `DELETE FROM documents d
       WHERE d.tenant_id = $1 AND ($2::boolean OR d.site_id = ANY($3::text[]))
         AND d.source_key LIKE ANY($4::text[])
         AND ($5::boolean OR d.site_id IS NOT DISTINCT FROM $6::text)
         AND NOT EXISTS (
           SELECT 1 FROM unnest($7::text[], $8::text[]) AS k(site_id, source_key)
           WHERE k.source_key = d.source_key AND k.site_id IS NOT DISTINCT FROM d.site_id)`,
      [
        ...scopeParams(scope),
        removal.prefixes.map((prefix) => `${escapeLike(prefix)}%`),
        removal.inSite === undefined,
        removal.inSite ?? null,
        removal.keep.map((k) => k.siteId),
        removal.keep.map((k) => k.sourceKey),
      ],
    );
    return result.rowCount ?? 0;
  });
}

async function saveDocument(db: Queryable, tenantId: string, doc: PreparedDocument): Promise<void> {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO documents (tenant_id, site_id, source_key, title, source_type, author, source_date, raw_text, content_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (tenant_id, site_id, source_key) DO UPDATE SET
       title = EXCLUDED.title, source_type = EXCLUDED.source_type, author = EXCLUDED.author,
       source_date = EXCLUDED.source_date, raw_text = EXCLUDED.raw_text, content_hash = EXCLUDED.content_hash
     RETURNING id`,
    [tenantId, doc.siteId ?? null, doc.sourceKey, doc.title, doc.sourceType, doc.author, doc.date, doc.text, doc.contentHash],
  );
  const documentId = rows[0]!.id;

  await db.query("DELETE FROM chunks WHERE tenant_id = $1 AND document_id = $2", [tenantId, documentId]);
  await db.query(
    `INSERT INTO chunks (document_id, tenant_id, chunk_index, content, embedding, source_date)
     SELECT $1, $2, t.chunk_index - 1, t.content, t.embedding::vector, $3
     FROM unnest($4::text[], $5::text[]) WITH ORDINALITY AS t(content, embedding, chunk_index)`,
    [
      documentId,
      tenantId,
      doc.date,
      doc.chunks.map((chunk) => chunk.content),
      doc.chunks.map((chunk) => toVectorLiteral(chunk.embedding)),
    ],
  );
}

/** Escapes LIKE wildcards so a prefix matches literally. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}
