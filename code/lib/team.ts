/**
 * Branches and team members of one company. Called only after requireOwner(); every query
 * also runs in the company's all-branches scope, which row-level security requires for changes.
 */
import { siteIdFromName, validateMember, type MemberInput } from "./auth/access";
import { companyScope, withScope, type Queryable } from "./db";
import { InvalidInputError } from "./errors";
import type { Role, Site, Team, TeamMember } from "./types";

export async function getTeam(tenantId: string): Promise<Team> {
  return withScope(companyScope(tenantId), async (db) => {
    const sites = await selectSites(db, tenantId);
    const { rows } = await db.query<{ user_id: number; email: string; name: string; role: Role; site_ids: string[] }>(
      `SELECT m.user_id, u.email, u.name, m.role,
              coalesce(array_agg(ms.site_id ORDER BY ms.site_id) FILTER (WHERE ms.site_id IS NOT NULL), '{}') AS site_ids
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN membership_sites ms ON ms.tenant_id = m.tenant_id AND ms.user_id = m.user_id
       WHERE m.tenant_id = $1
       GROUP BY m.user_id, u.email, u.name, m.role
       ORDER BY u.email`,
      [tenantId],
    );
    const members: TeamMember[] = rows.map((row) => ({
      userId: row.user_id,
      email: row.email,
      name: row.name,
      role: row.role,
      siteIds: row.site_ids,
    }));
    return { sites, members };
  });
}

/** Adds a member, or updates the role and branches of an existing one (matched by email). */
export async function saveMember(tenantId: string, input: MemberInput): Promise<void> {
  await withScope(companyScope(tenantId), async (db) => {
    const member = validateMember(input, await selectSites(db, tenantId));

    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO users (email, name) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE users.name END
       RETURNING id`,
      [member.email, member.name],
    );
    const userId = rows[0]!.id;

    if (member.role !== "owner") await keepAnOwner(db, tenantId, userId);
    await db.query(
      `INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [tenantId, userId, member.role],
    );
    await db.query("DELETE FROM membership_sites WHERE tenant_id = $1 AND user_id = $2", [tenantId, userId]);
    await db.query(
      `INSERT INTO membership_sites (tenant_id, user_id, site_id)
       SELECT $1, $2, unnest($3::text[])`,
      [tenantId, userId, member.siteIds],
    );
  });
}

/** Removes a member from this company (their account and other companies stay). */
export async function removeMember(tenantId: string, userId: number, actingUserId: number): Promise<void> {
  if (userId === actingUserId) throw new InvalidInputError("You cannot remove yourself.");
  await withScope(companyScope(tenantId), async (db) => {
    await keepAnOwner(db, tenantId, userId);
    const result = await db.query("DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2", [tenantId, userId]);
    if (result.rowCount !== 1) throw new InvalidInputError("This person is not a member of the company.");
  });
}

export async function addSite(tenantId: string, nameInput: string): Promise<Site> {
  const name = checkSiteName(nameInput);
  return withScope(companyScope(tenantId), async (db) => {
    const sites = await selectSites(db, tenantId);
    refuseDuplicateName(sites, name);
    const taken = new Set(sites.map((site) => site.id));
    const base = siteIdFromName(name) || "branch";
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    await db.query("INSERT INTO sites (tenant_id, id, name) VALUES ($1, $2, $3)", [tenantId, id, name]);
    return { id, name };
  });
}

/** Creates or renames branches with fixed ids (used by `npm run ingest` for demo data). */
export async function upsertSites(tenantId: string, sites: Site[]): Promise<void> {
  await withScope(companyScope(tenantId), async (db) => {
    for (const site of sites) {
      await db.query(
        "INSERT INTO sites (tenant_id, id, name) VALUES ($1, $2, $3) ON CONFLICT (tenant_id, id) DO UPDATE SET name = EXCLUDED.name",
        [tenantId, site.id, site.name],
      );
    }
  });
}

export async function renameSite(tenantId: string, siteId: string, nameInput: string): Promise<void> {
  const name = checkSiteName(nameInput);
  await withScope(companyScope(tenantId), async (db) => {
    refuseDuplicateName((await selectSites(db, tenantId)).filter((site) => site.id !== siteId), name);
    const result = await db.query("UPDATE sites SET name = $3 WHERE tenant_id = $1 AND id = $2", [tenantId, siteId, name]);
    if (result.rowCount !== 1) throw new InvalidInputError("Unknown branch.");
  });
}

/** Two branches with the same name would be impossible to tell apart in menus and citations. */
function refuseDuplicateName(sites: Site[], name: string): void {
  if (sites.some((site) => site.name.toLowerCase() === name.toLowerCase())) {
    throw new InvalidInputError(`There is already a branch called ${name}.`);
  }
}

function selectSites(db: Queryable, tenantId: string): Promise<Site[]> {
  return db.query<Site>("SELECT id, name FROM sites WHERE tenant_id = $1 ORDER BY name", [tenantId]).then((r) => r.rows);
}

function checkSiteName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) throw new InvalidInputError("Enter a branch name (up to 80 characters).");
  return trimmed;
}

/** Refuses a change that would leave the company without an owner. */
async function keepAnOwner(db: Queryable, tenantId: string, changingUserId: number): Promise<void> {
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM memberships WHERE tenant_id = $1 AND role = 'owner' AND user_id <> $2",
    [tenantId, changingUserId],
  );
  const { rows: current } = await db.query<{ role: Role }>(
    "SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2",
    [tenantId, changingUserId],
  );
  if (current[0]?.role === "owner" && rows[0]!.n === 0) {
    throw new InvalidInputError("A company needs at least one owner. Make someone else an owner first.");
  }
}
