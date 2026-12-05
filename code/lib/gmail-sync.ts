/** Pulls recent email from the Gmail accounts a user may sync into the knowledge base. */
import { IMPORT_LIMITS } from "./config";
import { deleteGmailConnection, listGmailConnections, markGmailSynced, type GmailConnection } from "./connections";
import { ConnectionExpiredError } from "./errors";
import { getMessage, listMessageIds, refreshAccessToken } from "./google";
import { ingestDocuments } from "./ingestion/pipeline";
import { buildSyncQuery, gmailMessageToDocument } from "./sources/gmail";
import type { GmailSyncResult, Scope, SourceDocument } from "./types";

const PARALLEL_FETCHES = 10;

/** Syncs every connection the scope may write: its branches, plus whole-company ones for owners. */
export async function syncGmail(scope: Scope): Promise<GmailSyncResult> {
  const total: GmailSyncResult = { imported: 0, unchanged: 0, removed: 0, chunks: 0, expired: [] };

  for (const connection of await listGmailConnections(scope)) {
    // The narrowest scope that can write this connection's branch.
    const target = {
      siteId: connection.siteId,
      scope: connection.siteId ? { tenantId: scope.tenantId, allSites: false, siteIds: [connection.siteId] } : scope,
    };
    const startedAt = new Date();
    let documents: SourceDocument[];
    try {
      documents = await fetchDocuments(connection);
    } catch (error) {
      if (!(error instanceof ConnectionExpiredError)) throw error;
      await deleteGmailConnection(target, connection.account);
      total.expired.push(connection.account);
      continue;
    }

    // Additive: emails deleted in Gmail stay in the knowledge base (they are part of the team's history).
    const result = await ingestDocuments(target.scope, documents, { maxNewChunks: IMPORT_LIMITS.maxChunksPerRequest });
    await markGmailSynced(target.scope, connection.id, startedAt);

    total.imported += result.imported;
    total.unchanged += result.unchanged;
    total.chunks += result.chunks;
  }
  return total;
}

async function fetchDocuments(connection: GmailConnection): Promise<SourceDocument[]> {
  const accessToken = await refreshAccessToken(connection.refreshToken);
  const query = buildSyncQuery(connection.query, connection.lastSyncedAt, IMPORT_LIMITS.gmailFirstSyncDays);
  const ids = await listMessageIds(accessToken, query, IMPORT_LIMITS.gmailMessagesPerSync);

  const documents: SourceDocument[] = [];
  for (let start = 0; start < ids.length; start += PARALLEL_FETCHES) {
    const batch = ids.slice(start, start + PARALLEL_FETCHES);
    const messages = await Promise.all(batch.map((id) => getMessage(accessToken, id)));
    for (const message of messages) {
      const doc = gmailMessageToDocument(connection.account, message);
      if (doc) documents.push({ ...doc, siteId: connection.siteId });
    }
  }
  return documents;
}
