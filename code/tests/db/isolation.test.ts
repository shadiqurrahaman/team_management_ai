/**
 * Company and branch isolation against a real database. Needs DATABASE_URL and the demo data
 * (npm run db:setup && npm run ingest). Usage: npm run test:db   (skipped without DATABASE_URL)
 *
 * Each company and some branches have one planted fact (see data/*). For every kind of user
 * the matrix below says which facts they must see; every other fact must stay hidden, both
 * through row-level security alone (lock 2) and through the app's own search (lock 1).
 */
import { afterAll, describe, expect, it } from "vitest";
import { closePool, companyScope, getPool, withScope, withUser } from "../../lib/db";
import { keywordSearch } from "../../lib/retrieval";
import type { Scope } from "../../lib/types";

const A = "pharmacy-a";
const B = "pharmacy-b";

const FACTS = ["MD-COLD-73", "GUL-4471", "MIR-8820", "CT-RX-58", "AGR-3310", "ZIN-5127"] as const;

const branches = (tenantId: string, ...siteIds: string[]): Scope => ({ tenantId, allSites: false, siteIds });

/** Who is asking, and the only planted facts they may see. */
const MATRIX: { who: string; scope: Scope; sees: string[] }[] = [
  { who: "A owner", scope: companyScope(A), sees: ["MD-COLD-73", "GUL-4471", "MIR-8820"] },
  { who: "A area manager (Gulshan, Dhanmondi)", scope: branches(A, "gulshan", "dhanmondi"), sees: ["MD-COLD-73", "GUL-4471"] },
  { who: "A Mirpur manager", scope: branches(A, "mirpur"), sees: ["MD-COLD-73", "MIR-8820"] },
  { who: "A Uttara manager", scope: branches(A, "uttara"), sees: ["MD-COLD-73"] },
  { who: "A with no branches", scope: branches(A), sees: ["MD-COLD-73"] },
  { who: "B owner", scope: companyScope(B), sees: ["CT-RX-58", "AGR-3310", "ZIN-5127"] },
  { who: "B Zindabazar manager", scope: branches(B, "zindabazar"), sees: ["CT-RX-58", "ZIN-5127"] },
  // A forged scope: company A with branch ids that belong to company B.
  { who: "A scope naming B's branches", scope: branches(A, "agrabad", "zindabazar"), sees: ["MD-COLD-73"] },
  { who: "unknown company", scope: companyScope("no-such-company"), sees: [] },
];

/** Deliberately has NO tenant or branch filter: only row-level security can hide rows. */
function rawCount(scope: Scope, table: "documents" | "chunks", fact: string): Promise<number> {
  const column = table === "documents" ? "raw_text" : "content";
  return withScope(scope, async (db) => {
    const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE ${column} LIKE $1`, [`%${fact}%`]);
    return rows[0]!.n;
  });
}

/** The app's search, searching for every fact by name. Returns the text of the chunks found. */
function searchText(scope: Scope): Promise<string> {
  return withScope(scope, async (db) => {
    const ids = await keywordSearch(db, scope, FACTS.join(" "), 100);
    const { rows } = await db.query<{ content: string }>("SELECT content FROM chunks WHERE id = ANY($1::int[])", [ids]);
    return rows.map((row) => row.content).join("\n");
  });
}

describe.skipIf(!process.env.DATABASE_URL)("company and branch isolation (database)", () => {
  afterAll(closePool);

  it("is not connected as a superuser or a role that bypasses row-level security", async () => {
    const { rows } = await getPool().query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("shows no company rows at all without a scope", async () => {
    for (const table of ["documents", "chunks", "connections", "sites", "memberships", "membership_sites"]) {
      const { rows } = await getPool().query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
      expect(rows[0]!.n, table).toBe(0);
    }
  });

  describe.each(MATRIX)("$who", ({ scope, sees }) => {
    it.each(FACTS)("row-level security alone: %s", async (fact) => {
      const visible = sees.includes(fact);
      for (const table of ["documents", "chunks"] as const) {
        const n = await rawCount(scope, table, fact);
        if (visible) expect(n, `${table} should show ${fact}`).toBeGreaterThan(0);
        else expect(n, `${table} should hide ${fact}`).toBe(0);
      }
    });

    it("the app's search finds only the allowed facts", async () => {
      const text = await searchText(scope);
      for (const fact of FACTS) {
        if (sees.includes(fact)) expect(text).toContain(fact);
        else expect(text).not.toContain(fact);
      }
    });
  });

  it("shows a manager only their own branches in the sites table", async () => {
    const names = await withScope(branches(A, "mirpur"), async (db) => {
      const { rows } = await db.query<{ id: string }>("SELECT id FROM sites ORDER BY id");
      return rows.map((row) => row.id);
    });
    expect(names).toEqual(["mirpur"]);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("write rules (database)", () => {
  afterAll(closePool);

  const insertDocument = (scope: Scope, tenantId: string, siteId: string | null) =>
    withScope(scope, (db) =>
      db.query(
        `INSERT INTO documents (tenant_id, site_id, source_key, title, source_type, source_date, raw_text, content_hash)
         VALUES ($1, $2, 'test/should-fail', 'Should fail', 'note', '2026-12-05', 'x', 'x')`,
        [tenantId, siteId],
      ),
    );

  it("a branch manager cannot add documents to another branch or to the whole company", async () => {
    const mirpur = branches(A, "mirpur");
    await expect(insertDocument(mirpur, A, "gulshan")).rejects.toThrow(/row-level security/);
    await expect(insertDocument(mirpur, A, null)).rejects.toThrow(/row-level security/);
  });

  it("nobody can add documents to another company", async () => {
    await expect(insertDocument(companyScope(A), B, null)).rejects.toThrow(/row-level security/);
    await expect(insertDocument(companyScope(A), B, "agrabad")).rejects.toThrow();
  });

  it("a branch manager can read but not change or delete whole-company documents", async () => {
    const mirpur = branches(A, "mirpur");
    const counts = await withScope(mirpur, async (db) => {
      const read = await db.query("SELECT id FROM documents WHERE tenant_id = $1 AND site_id IS NULL", [A]);
      const updated = await db.query("UPDATE documents SET title = 'changed' WHERE site_id IS NULL");
      const deletedDocs = await db.query("DELETE FROM documents WHERE site_id IS NULL");
      const deletedChunks = await db.query(
        "DELETE FROM chunks c USING documents d WHERE d.id = c.document_id AND d.site_id IS NULL",
      );
      return [read.rowCount, updated.rowCount, deletedDocs.rowCount, deletedChunks.rowCount];
    });
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts.slice(1)).toEqual([0, 0, 0]);
  });

  it("a branch manager cannot change another branch's documents", async () => {
    const changed = await withScope(branches(A, "mirpur"), async (db) => {
      const result = await db.query("UPDATE documents SET title = 'changed' WHERE site_id = 'gulshan'");
      return result.rowCount;
    });
    expect(changed).toBe(0);
  });

  it("only an all-branches scope can add branches or members", async () => {
    await expect(
      withScope(branches(A, "mirpur"), (db) => db.query("INSERT INTO sites (tenant_id, id, name) VALUES ($1, 'x', 'X')", [A])),
    ).rejects.toThrow(/row-level security/);
    const memberships = await withScope(branches(A, "mirpur"), async (db) => {
      const { rows } = await db.query("SELECT 1 FROM memberships");
      return rows.length;
    });
    expect(memberships).toBe(0);
  });

  it("a signed-in user reads only their own memberships", async () => {
    const { rows } = await getPool().query<{ id: number }>("SELECT id FROM users WHERE email = 'mirpur@medidemo.example'");
    const userId = rows[0]!.id;
    const mine = await withUser(userId, async (db) => {
      const result = await db.query<{ tenant_id: string; user_id: number }>("SELECT tenant_id, user_id FROM memberships");
      return result.rows;
    });
    expect(mine).toEqual([{ tenant_id: A, user_id: userId }]);
  });
});
