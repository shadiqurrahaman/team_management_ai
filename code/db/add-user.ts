/**
 * Gives a person access to a company, for example the first real owner.
 * Usage: npm run user:add -- <email> <company-id> <role> [branch-id,branch-id] [name]
 *   role: owner | area_manager | branch_manager
 * Example: npm run user:add -- you@gmail.com pharmacy-a owner
 * Running it again for the same email updates the role and branches.
 */
import { closePool, getPool } from "../lib/db";
import { saveMember } from "../lib/team";
import { ROLES, type Role } from "../lib/types";

const [email, tenantId, role, branches = "", name = ""] = process.argv.slice(2);

if (!email || !tenantId || !ROLES.includes(role as Role)) {
  console.error("Usage: npm run user:add -- <email> <company-id> <owner|area_manager|branch_manager> [branch-id,branch-id] [name]");
  process.exit(1);
}

try {
  const { rowCount } = await getPool().query("SELECT 1 FROM tenants WHERE id = $1", [tenantId]);
  if (rowCount !== 1) throw new Error(`Unknown company "${tenantId}". Run npm run ingest first, or check the id.`);
  const siteIds = branches.split(",").map((s) => s.trim()).filter(Boolean);
  await saveMember(tenantId, { email, name, role: role as Role, siteIds });
  console.log(`${email} is now ${role} of ${tenantId}${siteIds.length ? ` (branches: ${siteIds.join(", ")})` : ""}.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await closePool();
}
