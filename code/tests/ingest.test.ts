import path from "node:path";
import { describe, expect, it } from "vitest";
import { chunkText } from "../lib/ingestion/chunk";
import { loadTenants } from "../ingest/load";
import { parseEmail, parseNote } from "../ingest/parse";

describe("chunkText", () => {
  it("keeps short text as one chunk, line breaks included", () => {
    expect(chunkText("Line one.\n\nLine two.")).toEqual(["Line one.\n\nLine two."]);
  });

  it("returns nothing for empty text", () => {
    expect(chunkText("  \n ")).toEqual([]);
  });

  it("splits long text into overlapping windows", () => {
    const text = Array.from({ length: 25 }, (_, i) => `w${i}`).join(" ");
    const chunks = chunkText(text, 10, 2);
    expect(chunks[0]).toBe("w0 w1 w2 w3 w4 w5 w6 w7 w8 w9");
    expect(chunks[1]!.startsWith("w8 w9")).toBe(true); // 2-word overlap
    expect(chunks.at(-1)!.endsWith("w24")).toBe(true);
    expect(chunks).toHaveLength(3);
  });
});

describe("parsers", () => {
  it("parses a note with front matter", () => {
    const doc = parseNote("notes/x.md", "---\ntitle: Cold chain\nauthor: Ann\ndate: 2026-01-02\n---\nBody text.\n");
    expect(doc).toEqual({
      sourceKey: "notes/x.md",
      sourceType: "note",
      title: "Cold chain",
      author: "Ann",
      date: "2026-01-02",
      text: "Body text.",
      siteId: null,
    });
  });

  it("reads the branch of a note", () => {
    const doc = parseNote("notes/x.md", "---\ntitle: X\ndate: 2026-01-02\nbranch: mirpur\n---\nBody");
    expect(doc.siteId).toBe("mirpur");
  });

  it("rejects a note without a valid date", () => {
    expect(() => parseNote("notes/x.md", "---\ntitle: X\ndate: soon\n---\nBody")).toThrow(/YYYY-MM-DD/);
  });

  it("parses an email, takes the sender name as author and reads the branch", () => {
    const raw = "From: Rafiq Hasan <rafiq@x.example>\nDate: 2026-05-28\nSubject: Fridge service\nBranch: gulshan\n\nHello.\n\nBye.";
    const doc = parseEmail("emails/a.txt", raw);
    expect(doc).toMatchObject({
      title: "Fridge service",
      author: "Rafiq Hasan",
      date: "2026-05-28",
      text: "Hello.\n\nBye.",
      siteId: "gulshan",
    });
    expect(parseEmail("emails/b.txt", "From: A\nDate: 2026-05-28\nSubject: S\n\nBody").siteId).toBeNull();
  });
});

describe("fake data matches the spec", async () => {
  const tenants = await loadTenants(path.resolve("data"));
  const byId = Object.fromEntries(tenants.map((t) => [t.tenant.id, t]));
  const count = (id: string, type: string) => byId[id]!.documents.filter((d) => d.sourceType === type).length;
  /** Text of the documents someone with these branches can read (whole-company documents included). */
  const visibleText = (id: string, sites: string[]) =>
    byId[id]!.documents
      .filter((d) => !d.siteId || sites.includes(d.siteId))
      .map((d) => d.text)
      .join("\n");

  it("has two pharmacy chains with branches, demo users and documents", () => {
    expect(Object.keys(byId)).toEqual(["pharmacy-a", "pharmacy-b"]);
    expect(byId["pharmacy-a"]!.sites.map((s) => s.id)).toEqual(["gulshan", "dhanmondi", "mirpur", "uttara"]);
    expect(byId["pharmacy-b"]!.sites.map((s) => s.id)).toEqual(["agrabad", "zindabazar"]);
    expect([count("pharmacy-a", "note"), count("pharmacy-a", "email")]).toEqual([12, 5]);
    expect([count("pharmacy-b", "note"), count("pharmacy-b", "email")]).toEqual([5, 2]);
    expect(byId["pharmacy-a"]!.users.map((u) => u.role)).toEqual(["owner", "area_manager", "branch_manager", "branch_manager"]);
    expect(byId["pharmacy-b"]!.users.map((u) => u.role)).toEqual(["owner", "branch_manager"]);
  });

  it("uses only fake .example email addresses", () => {
    const emails = tenants.flatMap((t) => t.users.map((u) => u.email));
    expect(emails.every((email) => email.endsWith(".example"))).toBe(true);
  });

  it("keeps each company's planted fact inside that company", () => {
    const all = (id: string) => byId[id]!.documents.map((d) => d.text).join("\n");
    expect(all("pharmacy-a")).toContain("MD-COLD-73");
    expect(all("pharmacy-b")).not.toContain("MD-COLD-73");
    expect(all("pharmacy-b")).toContain("CT-RX-58");
    expect(all("pharmacy-a")).not.toContain("CT-RX-58");
  });

  it("keeps each branch's planted fact inside that branch", () => {
    const branchFacts: [string, string, string][] = [
      ["pharmacy-a", "gulshan", "GUL-4471"],
      ["pharmacy-a", "mirpur", "MIR-8820"],
      ["pharmacy-b", "agrabad", "AGR-3310"],
      ["pharmacy-b", "zindabazar", "ZIN-5127"],
    ];
    for (const [tenant, site, fact] of branchFacts) {
      expect(visibleText(tenant, [site])).toContain(fact);
      expect(visibleText(tenant, [])).not.toContain(fact);
      const others = byId[tenant]!.sites.map((s) => s.id).filter((id) => id !== site);
      expect(visibleText(tenant, others)).not.toContain(fact);
    }
  });
});
