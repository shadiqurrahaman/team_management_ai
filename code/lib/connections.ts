/**
 * Connected Gmail accounts. Each connection belongs to one branch (or the whole company) and
 * its emails are imported there. Refresh tokens are stored encrypted (lib/crypto.ts).
 */
import type { ImportTarget } from "./auth/access";
import { decryptSecret, encryptSecret } from "./crypto";
import { scopeParams, scopeSql, withScope } from "./db";
import type { GmailAccount, Scope } from "./types";

export interface GmailConnection {
  id: number;
  siteId: string | null;
  account: string;
  query: string;
  refreshToken: string;
  lastSyncedAt: Date | null;
}

interface ConnectionRow {
  id: number;
  site_id: string | null;
  account: string;
  query: string;
  refresh_token_encrypted: string;
  last_synced_at: Date | null;
}

/** SQL condition for connections the scope may change (whole-company ones need an all-branches scope). */
const WRITABLE = "c.tenant_id = $1 AND ($2::boolean OR c.site_id = ANY($3::text[]))";

/** Adds or replaces the connection for this account and branch (connecting again just refreshes it). */
export async function saveGmailConnection(target: ImportTarget, account: string, query: string, refreshToken: string) {
  await withScope(target.scope, (db) =>
    db.query(
      `INSERT INTO connections (tenant_id, site_id, provider, account, query, refresh_token_encrypted)
       VALUES ($1, $2, 'gmail', $3, $4, $5)
       ON CONFLICT (tenant_id, site_id, provider, account) DO UPDATE SET
         query = EXCLUDED.query, refresh_token_encrypted = EXCLUDED.refresh_token_encrypted`,
      [target.scope.tenantId, target.siteId, account, query, encryptSecret(refreshToken)],
    ),
  );
}

/** Connections this scope may sync: its own branches, plus whole-company ones for owners. */
export async function listGmailConnections(scope: Scope): Promise<GmailConnection[]> {
  const rows = await withScope(scope, async (db) => {
    const result = await db.query<ConnectionRow>(
      `SELECT c.id, c.site_id, c.account, c.query, c.refresh_token_encrypted, c.last_synced_at
       FROM connections c WHERE ${WRITABLE} AND c.provider = 'gmail' ORDER BY c.account`,
      scopeParams(scope),
    );
    return result.rows;
  });
  return rows.map((row) => ({
    id: row.id,
    siteId: row.site_id,
    account: row.account,
    query: row.query,
    refreshToken: decryptSecret(row.refresh_token_encrypted),
    lastSyncedAt: row.last_synced_at,
  }));
}

/** Connections visible in the scope, safe for the UI: no tokens. */
export async function listGmailAccounts(scope: Scope): Promise<GmailAccount[]> {
  return withScope(scope, async (db) => {
    const { rows } = await db.query<ConnectionRow>(
      `SELECT c.site_id, c.account, c.query, c.last_synced_at
       FROM connections c WHERE ${scopeSql("c", 1)} AND c.provider = 'gmail' ORDER BY c.account`,
      scopeParams(scope),
    );
    return rows.map((row) => ({
      account: row.account,
      siteId: row.site_id,
      query: row.query,
      lastSyncedAt: row.last_synced_at?.toISOString() ?? null,
    }));
  });
}

export async function markGmailSynced(scope: Scope, connectionId: number, at: Date): Promise<void> {
  await withScope(scope, (db) =>
    db.query(`UPDATE connections c SET last_synced_at = $5 WHERE ${WRITABLE} AND c.id = $4`, [
      ...scopeParams(scope),
      connectionId,
      at,
    ]),
  );
}

/** Removes the connection and returns its refresh token (so the caller can revoke it), or null. */
export async function deleteGmailConnection(target: ImportTarget, account: string): Promise<string | null> {
  return withScope(target.scope, async (db) => {
    const { rows } = await db.query<{ refresh_token_encrypted: string }>(
      `DELETE FROM connections c
       WHERE ${WRITABLE} AND c.provider = 'gmail' AND c.account = $4 AND c.site_id IS NOT DISTINCT FROM $5::text
       RETURNING c.refresh_token_encrypted`,
      [...scopeParams(target.scope), account, target.siteId],
    );
    return rows[0] ? decryptSecret(rows[0].refresh_token_encrypted) : null;
  });
}
