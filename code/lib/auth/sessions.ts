/**
 * Email-code sign-in and sessions, backed by the users, login_codes and sessions tables.
 * Those tables are not company data, so they are read without a company scope.
 */
import { AUTH } from "../config";
import { companyScope, getPool, withScope, withUser } from "../db";
import { InvalidInputError, TooManyAttemptsError } from "../errors";
import type { Membership, Role, Scope, Site, User } from "../types";
import { normalizeEmail } from "./access";
import { sendLoginCode } from "./email";
import { cleanCode, generateCode, generateSessionToken, hashCode, hashToken, sameHash } from "./tokens";

/**
 * Creates a code and emails it, if the address belongs to a member of any company.
 * Unknown addresses get the same response and the same rate limit, so the sign-in form
 * never reveals who has an account.
 */
export async function requestLoginCode(emailInput: string): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!email) throw new InvalidInputError("Enter a valid email address.");

  const db = getPool();
  await db.query("DELETE FROM login_codes WHERE email = $1 AND created_at < now() - interval '1 day'", [email]);
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM login_codes WHERE email = $1 AND created_at > now() - interval '1 hour'",
    [email],
  );
  if (rows[0]!.n >= AUTH.maxCodesPerHour) {
    throw new TooManyAttemptsError("Too many codes requested. Please wait an hour and try again.");
  }

  const code = generateCode();
  await db.query(
    `INSERT INTO login_codes (email, code_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [email, hashCode(email, code), AUTH.codeLifetimeMinutes],
  );
  if (await hasMembership(email)) await sendLoginCode(email, code);
}

/** Checks a code and returns a new session token, or null when the code is wrong, used or expired. */
export async function verifyLoginCode(emailInput: string, codeInput: string): Promise<string | null> {
  const email = normalizeEmail(emailInput);
  const code = cleanCode(codeInput);
  if (!email || code.length !== AUTH.codeDigits) return null;

  const db = getPool();
  const { rows } = await db.query<{ id: number; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM login_codes
     WHERE email = $1 AND used_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
  const latest = rows[0];
  if (!latest || latest.attempts >= AUTH.maxAttempts) return null;

  if (!sameHash(latest.code_hash, hashCode(email, code))) {
    await db.query("UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1", [latest.id]);
    return null;
  }

  // Mark used first: a code works once, even if two requests race.
  const used = await db.query("UPDATE login_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL", [latest.id]);
  if (used.rowCount !== 1) return null;

  const user = await db.query<{ id: number }>("SELECT id FROM users WHERE email = $1", [email]);
  const userId = user.rows[0]?.id;
  if (userId === undefined || !(await hasMembership(email))) return null;
  return createSession(userId);
}

export async function createSession(userId: number): Promise<string> {
  const token = generateSessionToken();
  const db = getPool();
  await db.query("DELETE FROM sessions WHERE user_id = $1 AND expires_at < now()", [userId]);
  await db.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))",
    [hashToken(token), userId, AUTH.sessionDays],
  );
  return token;
}

export async function getSessionUser(token: string): Promise<User | null> {
  const { rows } = await getPool().query<User>(
    `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function deleteSession(token: string): Promise<void> {
  await getPool().query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

/** Every company the user belongs to, with the branches they may see in each. */
export async function loadMemberships(userId: number): Promise<Membership[]> {
  const rows = await withUser(userId, async (db) => {
    const result = await db.query<{ tenant_id: string; tenant_name: string; role: Role; site_ids: string[] }>(
      `SELECT m.tenant_id, t.name AS tenant_name, m.role,
              coalesce(array_agg(ms.site_id) FILTER (WHERE ms.site_id IS NOT NULL), '{}') AS site_ids
       FROM memberships m
       JOIN tenants t ON t.id = m.tenant_id
       LEFT JOIN membership_sites ms ON ms.tenant_id = m.tenant_id AND ms.user_id = m.user_id
       WHERE m.user_id = $1
       GROUP BY m.tenant_id, t.name, m.role
       ORDER BY t.name`,
      [userId],
    );
    return result.rows;
  });

  return Promise.all(
    rows.map(async (row) => {
      const scope: Scope =
        row.role === "owner"
          ? companyScope(row.tenant_id)
          : { tenantId: row.tenant_id, allSites: false, siteIds: row.site_ids };
      return { tenantId: row.tenant_id, tenantName: row.tenant_name, role: row.role, sites: await listSites(scope) };
    }),
  );
}

/** Branches visible in a scope, by name. */
export function listSites(scope: Scope): Promise<Site[]> {
  return withScope(scope, async (db) => {
    const { rows } = await db.query<Site>(
      `SELECT id, name FROM sites
       WHERE tenant_id = $1 AND ($2::boolean OR id = ANY($3::text[]))
       ORDER BY name`,
      [scope.tenantId, scope.allSites, scope.siteIds],
    );
    return rows;
  });
}

/** True when the email belongs to a user with at least one company. Reads only ids, no company data. */
async function hasMembership(email: string): Promise<boolean> {
  const { rows } = await getPool().query<{ id: number }>("SELECT id FROM users WHERE email = $1", [email]);
  const userId = rows[0]?.id;
  if (userId === undefined) return false;
  return withUser(userId, async (db) => {
    const result = await db.query("SELECT 1 FROM memberships WHERE user_id = $1 LIMIT 1", [userId]);
    return result.rowCount === 1;
  });
}
