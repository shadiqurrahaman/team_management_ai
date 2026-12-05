import { RETRIEVAL } from "./config";
import { scopeParams, scopeSql, toVectorLiteral, withScope, type Queryable } from "./db";
import type { RetrievedChunk, Scope } from "./types";

/**
 * Hybrid search within one scope (a company and some of its branches): semantic (pgvector)
 * + keyword (Postgres full-text), merged with Reciprocal Rank Fusion. Returns the best chunks, best first.
 */
export async function hybridSearch(scope: Scope, question: string, questionEmbedding: number[]): Promise<RetrievedChunk[]> {
  return withScope(scope, async (db) => {
    const semanticIds = await semanticSearch(db, scope, questionEmbedding);
    const keywordIds = await keywordSearch(db, scope, question);
    const bestIds = reciprocalRankFusion([semanticIds, keywordIds]).slice(0, RETRIEVAL.finalSources);
    return loadChunks(db, scope, bestIds);
  });
}

/** Chunk ids ordered by cosine distance to the question. */
export async function semanticSearch(
  db: Queryable,
  scope: Scope,
  embedding: number[],
  limit: number = RETRIEVAL.candidatesPerMethod,
): Promise<number[]> {
  const { rows } = await db.query<{ id: number }>(
    `SELECT c.id FROM chunks c
     JOIN documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id
     WHERE c.tenant_id = $1 AND ${scopeSql("d", 1)}
     ORDER BY c.embedding <=> $4::vector
     LIMIT $5`,
    [...scopeParams(scope), toVectorLiteral(embedding), limit],
  );
  return rows.map((row) => row.id);
}

/** Chunk ids that share words with the question, ordered by full-text rank. */
export async function keywordSearch(
  db: Queryable,
  scope: Scope,
  text: string,
  limit: number = RETRIEVAL.candidatesPerMethod,
): Promise<number[]> {
  const query = toOrTsQuery(text);
  if (!query) return [];
  const { rows } = await db.query<{ id: number }>(
    `SELECT c.id FROM chunks c
     JOIN documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id,
     to_tsquery('english', $4) q
     WHERE c.tenant_id = $1 AND ${scopeSql("d", 1)} AND c.tsv @@ q
     ORDER BY ts_rank_cd(c.tsv, q) DESC
     LIMIT $5`,
    [...scopeParams(scope), query, limit],
  );
  return rows.map((row) => row.id);
}

/**
 * Turns a question into an OR full-text query ("spa | rive | celeste").
 * Questions are full sentences, so requiring every word (AND) would match almost nothing.
 * Only letters and digits survive, so the result is always valid to_tsquery syntax.
 */
export function toOrTsQuery(text: string): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const unique = [...new Set(words.filter((word) => word.length > 1))];
  return unique.length > 0 ? unique.join(" | ") : null;
}

/**
 * Reciprocal Rank Fusion: each list adds 1 / (k + rank) to an item's score.
 * Items found by both methods rise to the top. Returns ids, best first.
 */
export function reciprocalRankFusion(rankings: number[][], k: number = RETRIEVAL.rrfK): number[] {
  const scores = new Map<number, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

async function loadChunks(db: Queryable, scope: Scope, ids: number[]): Promise<RetrievedChunk[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<RetrievedChunk>(
    `SELECT c.id AS "chunkId", d.title, d.source_type AS "sourceType", d.author, s.name AS branch,
            to_char(c.source_date, 'YYYY-MM-DD') AS date, c.content
     FROM chunks c
     JOIN documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id
     LEFT JOIN sites s ON s.tenant_id = d.tenant_id AND s.id = d.site_id
     WHERE c.tenant_id = $1 AND ${scopeSql("d", 1)} AND c.id = ANY($4::int[])`,
    [...scopeParams(scope), ids],
  );
  const byId = new Map(rows.map((row) => [row.chunkId, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
