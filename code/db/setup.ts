/**
 * Applies db/schema.sql. Usage: npm run db:setup
 * `npm run db:reset` first deletes every table of this app (all data), then applies the schema.
 *
 * Runs as DATABASE_ADMIN_URL when set (the database owner), otherwise as DATABASE_URL.
 * Then checks that DATABASE_URL, the role the app runs as, cannot bypass row-level security.
 */
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { config } from "../lib/config";
import { closePool, getPool } from "../lib/db";

const APP_TABLES = [
  "chunks", "documents", "connections", "membership_sites", "memberships",
  "sessions", "login_codes", "users", "sites", "bookings", "tenants",
];

const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
const reset = process.argv.includes("--reset");
const admin = new Pool({ connectionString: process.env.DATABASE_ADMIN_URL || config.databaseUrl(), max: 1 });

try {
  if (reset) {
    await admin.query(`DROP TABLE IF EXISTS ${APP_TABLES.join(", ")} CASCADE`);
    console.log("Deleted all app tables.");
  }
  await admin.query(schema);
  console.log("Schema applied.");

  const { rows } = await getPool().query<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
    "SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );
  const role = rows[0];
  if (role?.rolsuper || role?.rolbypassrls) {
    console.warn(
      `\nWARNING: DATABASE_URL connects as "${role.rolname}", which bypasses row-level security, so one lock of ` +
        "company and branch isolation is off. Create the app_user role (docs/guide.md, step 2), point DATABASE_URL " +
        "at it, and keep this role in DATABASE_ADMIN_URL for setup only.\n",
    );
    process.exitCode = 1;
  } else {
    console.log(`The app connects as "${role?.rolname}", which is subject to row-level security. Good.`);
  }
} finally {
  await admin.end();
  await closePool();
}
