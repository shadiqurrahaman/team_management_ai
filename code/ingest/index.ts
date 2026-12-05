/**
 * Loads data/{tenant}/ (tenant.json, notes, emails) into the database. Usage: npm run ingest
 *
 * Creates or updates each company, its branches and its demo users, then imports the files.
 * Idempotent: unchanged documents are skipped (no embedding calls), changed ones are
 * replaced, and documents whose files were deleted are removed. Documents imported from
 * the web app (Gmail, WhatsApp, spreadsheets) use other key prefixes and are never touched.
 */
import path from "node:path";
import { closePool, companyScope } from "../lib/db";
import { ingestDocuments } from "../lib/ingestion/pipeline";
import { upsertTenant } from "../lib/ingestion/store";
import { saveMember, upsertSites } from "../lib/team";
import { loadTenants } from "./load";

const DATA_DIR = path.resolve("data");
/** Source-key prefixes owned by the files in data/{tenant}/, in every branch. */
const FILE_PREFIXES = ["notes/", "emails/"];

async function main() {
  for (const { tenant, sites, users, documents } of await loadTenants(DATA_DIR)) {
    await upsertTenant(tenant);
    await upsertSites(tenant.id, sites);
    for (const user of users) {
      await saveMember(tenant.id, { email: user.email, name: user.name, role: user.role, siteIds: user.sites });
    }

    const result = await ingestDocuments(companyScope(tenant.id), documents, { replacePrefixes: FILE_PREFIXES });
    console.log(
      `${tenant.id}: ${sites.length} branches, ${users.length} demo users; ` +
        `${result.imported} new or changed (${result.chunks} chunks embedded), ` +
        `${result.unchanged} unchanged, ${result.removed} removed`,
    );
  }
}

try {
  await main();
} finally {
  await closePool();
}
