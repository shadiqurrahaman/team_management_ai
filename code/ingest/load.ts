/** Reads /data/{tenant}/ folders from disk. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ROLES, type Site, type SourceDocument, type Tenant } from "../lib/types";
import { parseEmail, parseNote } from "./parse";

export interface DemoUser {
  email: string;
  name: string;
  role: (typeof ROLES)[number];
  sites: string[];
}

export interface TenantData {
  tenant: Tenant;
  sites: Site[];
  users: DemoUser[];
  documents: SourceDocument[];
}

const tenantFile = z.object({
  name: z.string().min(1),
  sites: z.array(z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/), name: z.string().min(1) })).default([]),
  users: z
    .array(
      z.object({
        email: z.email(),
        name: z.string().default(""),
        role: z.enum(ROLES),
        sites: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});

/** Every sub-folder of dataDir with a tenant.json is a company; the folder name is its id. */
export async function loadTenants(dataDir: string): Promise<TenantData[]> {
  const entries = await readdir(dataDir, { withFileTypes: true });
  const tenants: TenantData[] = [];
  for (const entry of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    tenants.push(await loadTenant(path.join(dataDir, entry.name)));
  }
  return tenants;
}

async function loadTenant(dir: string): Promise<TenantData> {
  const id = path.basename(dir);
  const { name, sites, users } = tenantFile.parse(JSON.parse(await readFile(path.join(dir, "tenant.json"), "utf8")));

  const notes = await readFolder(dir, "notes", ".md", parseNote);
  const emails = await readFolder(dir, "emails", ".txt", parseEmail);
  const documents = [...notes, ...emails];

  // A typo in a "Branch:" line would make a document visible only to owners: refuse it instead.
  const known = new Set(sites.map((site) => site.id));
  for (const doc of documents) {
    if (doc.siteId && !known.has(doc.siteId)) {
      throw new Error(`${id}/${doc.sourceKey}: unknown branch "${doc.siteId}" (not in tenant.json sites)`);
    }
  }
  for (const user of users) {
    const unknown = user.sites.find((site) => !known.has(site));
    if (unknown) throw new Error(`${id}/tenant.json: user ${user.email} has unknown branch "${unknown}"`);
  }

  return { tenant: { id, name }, sites, users, documents };
}

async function readFolder(
  tenantDir: string,
  folder: string,
  extension: string,
  parseFile: (sourceKey: string, raw: string) => SourceDocument,
): Promise<SourceDocument[]> {
  const dir = path.join(tenantDir, folder);
  const files = await readdir(dir).catch(() => [] as string[]);
  const documents: SourceDocument[] = [];
  for (const file of files.filter((f) => f.endsWith(extension)).sort()) {
    documents.push(parseFile(`${folder}/${file}`, await readFile(path.join(dir, file), "utf8")));
  }
  return documents;
}
