import { Pool, type PoolClient } from "pg";
import { config } from "./config";
import type { Scope } from "./types";

/** Anything that can run a query: a pool or a client inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

let pool: Pool | undefined;

/** One shared pool per server instance (reused across warm serverless invocations). */
export function getPool(): Pool {
  pool ??= new Pool({ connectionString: config.databaseUrl(), max: 3 });
  return pool;
}

export async function closePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

/** Every branch of one company. For owners, and for scripts such as `npm run ingest`. */
export function companyScope(tenantId: string): Scope {
  return { tenantId, allSites: true, siteIds: [] };
}

/**
 * Runs `work` in a transaction limited to one company and some of its branches.
 *
 * Sets app.tenant_id, app.all_sites and app.site_ids for this transaction only; the
 * row-level security policies in db/schema.sql check them. Queries must still filter on
 * tenant and branch themselves (see scopeSql below): two independent locks.
 */
export function withScope<T>(scope: Scope, work: (db: PoolClient) => Promise<T>): Promise<T> {
  return inTransaction(work, [
    ["app.tenant_id", scope.tenantId],
    ["app.all_sites", scope.allSites ? "on" : "off"],
    ["app.site_ids", scope.siteIds.join(",")],
  ]);
}

/** Runs `work` as a signed-in user with no company scope: they can read only their own memberships. */
export function withUser<T>(userId: number, work: (db: PoolClient) => Promise<T>): Promise<T> {
  return inTransaction(work, [["app.user_id", String(userId)]]);
}

async function inTransaction<T>(work: (db: PoolClient) => Promise<T>, settings: [string, string][]): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    for (const [name, value] of settings) {
      // `true`: the setting lasts for this transaction only, so a pooled connection never
      // carries one user's scope into the next request.
      await client.query("SELECT set_config($1, $2, true)", [name, value]);
    }
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Lock 1 for a documents (or connections) alias: the row's company matches and its branch is
 * the whole company or one the scope may see. Uses three parameters starting at `$first`;
 * pass `scopeParams(scope)` in that position.
 */
export function scopeSql(alias: string, first: number): string {
  const [tenant, all, sites] = [first, first + 1, first + 2];
  return `${alias}.tenant_id = $${tenant} AND (${alias}.site_id IS NULL OR $${all}::boolean OR ${alias}.site_id = ANY($${sites}::text[]))`;
}

export function scopeParams(scope: Scope): [string, boolean, string[]] {
  return [scope.tenantId, scope.allSites, scope.siteIds];
}

/** pgvector accepts vectors as text like "[0.1,0.2]"; cast with ::vector in SQL. */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}
