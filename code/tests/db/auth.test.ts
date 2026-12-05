/**
 * Email-code sign-in against a real database. Needs DATABASE_URL and the demo data.
 * Uses a throwaway member of the demo company (removed afterwards) and captures the code
 * instead of emailing it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as { email: string; code: string }[]);
vi.mock("../../lib/auth/email", () => ({
  isEmailConfigured: () => false,
  sendLoginCode: async (email: string, code: string) => {
    sent.push({ email, code });
  },
}));

import { AUTH } from "../../lib/config";
import { closePool, getPool } from "../../lib/db";
import { TooManyAttemptsError } from "../../lib/errors";
import {
  deleteSession,
  getSessionUser,
  loadMemberships,
  requestLoginCode,
  verifyLoginCode,
} from "../../lib/auth/sessions";
import { removeMember, saveMember } from "../../lib/team";

const TENANT = "pharmacy-a";
const runId = Date.now().toString(36);
const email = `test-${runId}@medidemo.example`;
const stranger = `stranger-${runId}@nowhere.example`;

const lastCode = () => sent.filter((s) => s.email === email).at(-1)!.code;
const wrong = (code: string) => String((Number(code) + 1) % 10 ** AUTH.codeDigits).padStart(AUTH.codeDigits, "0");

async function userId(address: string): Promise<number> {
  const { rows } = await getPool().query<{ id: number }>("SELECT id FROM users WHERE email = $1", [address]);
  return rows[0]!.id;
}

describe.skipIf(!process.env.DATABASE_URL)("email-code sign-in (database)", () => {
  beforeAll(async () => {
    await saveMember(TENANT, { email, name: "Test Manager", role: "branch_manager", siteIds: ["mirpur"] });
  });

  afterAll(async () => {
    const owner = await userId("owner@medidemo.example");
    await removeMember(TENANT, await userId(email), owner).catch(() => undefined);
    await getPool().query("DELETE FROM login_codes WHERE email = ANY($1)", [[email, stranger]]);
    await closePool();
  });

  it("signs in a member with the emailed code, once", async () => {
    await requestLoginCode(` ${email.toUpperCase()} `);
    const code = lastCode();
    expect(code).toMatch(/^\d{6}$/);

    const token = await verifyLoginCode(email, code);
    expect(token).toBeTruthy();
    expect(await getSessionUser(token!)).toMatchObject({ email, name: "Test Manager" });
    expect(await verifyLoginCode(email, code)).toBeNull(); // a code works only once

    const memberships = await loadMemberships((await getSessionUser(token!))!.id);
    expect(memberships).toEqual([
      { tenantId: TENANT, tenantName: "MediDemo Pharmacy", role: "branch_manager", sites: [{ id: "mirpur", name: "Mirpur" }] },
    ]);

    await deleteSession(token!);
    expect(await getSessionUser(token!)).toBeNull();
  });

  it("locks a code after too many wrong attempts", async () => {
    await requestLoginCode(email);
    const code = lastCode();
    for (let i = 0; i < AUTH.maxAttempts; i++) expect(await verifyLoginCode(email, wrong(code))).toBeNull();
    expect(await verifyLoginCode(email, code)).toBeNull();
  });

  it("never emails an unknown address, but answers the same way", async () => {
    await expect(requestLoginCode(stranger)).resolves.toBeUndefined();
    expect(sent.some((s) => s.email === stranger)).toBe(false);
  });

  it("limits how many codes one address can request per hour", async () => {
    for (let i = 0; i < AUTH.maxCodesPerHour; i++) await requestLoginCode(stranger).catch(() => undefined);
    await expect(requestLoginCode(stranger)).rejects.toThrow(TooManyAttemptsError);
  });

  it("refuses a removed member, even with a valid code", async () => {
    const owner = await userId("owner@medidemo.example");
    await getPool().query("DELETE FROM login_codes WHERE email = $1", [email]);
    await requestLoginCode(email);
    const code = lastCode();
    await removeMember(TENANT, await userId(email), owner);
    expect(await verifyLoginCode(email, code)).toBeNull();
  });
});
