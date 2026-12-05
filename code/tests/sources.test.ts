import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { InvalidUploadError } from "../lib/errors";
import {
  buildSyncQuery,
  extractBody,
  gmailMessageToDocument,
  stripQuotedReply,
  type GmailMessage,
} from "../lib/sources/gmail";
import { parseSpreadsheet, tableToDocuments } from "../lib/sources/spreadsheet";
import { chatNameFromFileName, parseWhatsAppExport } from "../lib/sources/whatsapp";
import { readUpload } from "../lib/uploads";

const b64 = (text: string) => Buffer.from(text).toString("base64url");

describe("WhatsApp export", () => {
  it("reads Android US exports (month first, 12-hour clock) and groups by day", () => {
    const text = [
      "12/31/25, 9:15 PM - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.",
      "12/31/25, 9:15 PM - Ann Lee: Villa Kirana confirmed late checkout",
      "until 4pm for the Smith family",
      "12/31/25, 9:20 PM - Ravi: <Media omitted>",
      "1/2/26, 8:05 AM - Ravi: Thanks!",
    ].join("\n");
    const docs = parseWhatsAppExport(text, "Bali Supplier");
    expect(docs.map((d) => [d.sourceKey, d.date, d.author])).toEqual([
      ["whatsapp/bali-supplier/2025-12-31", "2025-12-31", "Ann Lee"],
      ["whatsapp/bali-supplier/2026-01-02", "2026-01-02", "Ravi"],
    ]);
    expect(docs[0]!.text).toBe("21:15 Ann Lee: Villa Kirana confirmed late checkout\nuntil 4pm for the Smith family");
    expect(docs[0]).toMatchObject({ sourceType: "chat", title: "WhatsApp: Bali Supplier — 2025-12-31" });
  });

  it("reads iPhone exports (day first, brackets, 24-hour clock, invisible marks)", () => {
    const text = "‎[03/04/2026, 14:02:11] Elena: Ashcombe 4th floor closed in January\n[25/04/2026, 09:00:00] Ann: ok";
    const docs = parseWhatsAppExport(text, "Ops");
    expect(docs.map((d) => d.date)).toEqual(["2026-04-03", "2026-04-25"]);
    expect(docs[0]!.text).toBe("14:02 Elena: Ashcombe 4th floor closed in January");
  });

  it("names the chat from the export file name", () => {
    expect(chatNameFromFileName("WhatsApp Chat with Bali Supplier.txt")).toBe("Bali Supplier");
    expect(chatNameFromFileName("WhatsApp Chat - Ops Team.zip")).toBe("Ops Team");
    expect(chatNameFromFileName("_chat.txt")).toBe("WhatsApp chat");
  });

  it("reads the chat inside a .zip export", async () => {
    const zip = zipSync({ "_chat.txt": new TextEncoder().encode("[01/02/2026, 10:00:00] Ann: Hello"), "IMG.jpg": new Uint8Array(3) });
    const { documents, prefix } = await readUpload("whatsapp", "WhatsApp Chat - Ops.zip", zip, "2026-02-01");
    expect(prefix).toBe("whatsapp/ops/");
    expect(documents).toHaveLength(1);
  });

  it("rejects files that are not chat exports", async () => {
    await expect(readUpload("whatsapp", "notes.txt", new TextEncoder().encode("just text"), "2026-01-01")).rejects.toThrow(
      InvalidUploadError,
    );
  });
});

describe("spreadsheets", () => {
  it("turns rows into labelled lines, keeping spreadsheet row numbers", () => {
    const rows = [["Hotel", "City", ""], undefined, ["Maison Lumière", "Paris", "x"], ["", "", ""], ["Kumo Tower", "", "y"]];
    const [doc] = tableToDocuments("Contacts.xlsx", "Sheet 1", rows, "2026-05-01");
    expect(doc).toMatchObject({
      sourceKey: "spreadsheet/contacts-xlsx/sheet-1/rows-3-5",
      title: "Contacts.xlsx — Sheet 1 (rows 3–5)",
      sourceType: "spreadsheet",
      date: "2026-05-01",
    });
    expect(doc!.text).toBe(
      'Spreadsheet "Contacts.xlsx", sheet "Sheet 1".\nRow 3: Hotel: Maison Lumière; City: Paris; Column 3: x\nRow 5: Hotel: Kumo Tower; Column 3: y',
    );
  });

  it("splits long sheets into blocks of 40 rows", () => {
    const rows = [["Name"], ...Array.from({ length: 85 }, (_, i) => [`Row ${i}`])];
    expect(tableToDocuments("a.csv", "CSV", rows, "2026-01-01").map((d) => d.sourceKey)).toEqual([
      "spreadsheet/a-csv/csv/rows-2-41",
      "spreadsheet/a-csv/csv/rows-42-81",
      "spreadsheet/a-csv/csv/rows-82-86",
    ]);
  });

  it("reads every sheet of a real .xlsx file, including dates and formulas", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Rates");
    sheet.addRow(["Hotel", "Valid from", "Nightly", "Total (3 nights)"]);
    sheet.addRow(["Maison Lumière", new Date(Date.UTC(2027, 5, 1)), 1450, { formula: "C2*3", result: 4350 }]);
    workbook.addWorksheet("Empty");
    const buffer = new Uint8Array(await workbook.xlsx.writeBuffer());

    const docs = await parseSpreadsheet("rates.xlsx", buffer, "2026-10-02");
    expect(docs).toHaveLength(1);
    expect(docs[0]!.text).toContain("Row 2: Hotel: Maison Lumière; Valid from: 2027-06-01; Nightly: 1450; Total (3 nights): 4350");
  });

  it("reads CSV files", async () => {
    const docs = await parseSpreadsheet("list.csv", new TextEncoder().encode("Hotel,City\nKumo Tower,Tokyo\n"), "2026-01-01");
    expect(docs[0]!.text).toContain("Row 2: Hotel: Kumo Tower; City: Tokyo");
  });

  it("rejects other file types with a clear message", async () => {
    await expect(readUpload("spreadsheet", "old.xls", new Uint8Array(4), "2026-01-01")).rejects.toThrow(/\.xlsx or \.csv/);
  });
});

describe("Gmail", () => {
  const message = (payload: GmailMessage["payload"]): GmailMessage => ({
    id: "18c2f",
    internalDate: String(Date.UTC(2026, 10, 3, 9)),
    snippet: "snippet text",
    payload,
  });
  const headers = [
    { name: "From", value: '"Aminath Shareef" <res@coralveil.example>' },
    { name: "Subject", value: "Seaplane prices 2027" },
  ];

  it("turns a message into a document, preferring the plain-text part and skipping quoted history", () => {
    const doc = gmailMessageToDocument(
      "team@agency.example",
      message({
        mimeType: "multipart/alternative",
        headers,
        parts: [
          { mimeType: "text/plain", body: { data: b64("USD 980 per adult.\n\nOn Mon, 2 Nov 2026 Ann wrote:\n> old text") } },
          { mimeType: "text/html", body: { data: b64("<p>HTML version</p>") } },
        ],
      }),
    );
    expect(doc).toEqual({
      sourceKey: "gmail/team@agency.example/18c2f",
      title: "Seaplane prices 2027",
      sourceType: "email",
      author: "Aminath Shareef",
      date: "2026-11-03",
      text: "USD 980 per adult.",
    });
  });

  it("falls back to HTML, ignores attachments, then to the snippet", () => {
    const html = { mimeType: "text/html", body: { data: b64("<style>x{}</style><p>Line one</p><p>Line &amp; two</p>") } };
    const attachment = { mimeType: "text/plain", filename: "rates.txt", body: { data: b64("attachment") } };
    expect(extractBody({ mimeType: "multipart/mixed", parts: [attachment, html] }).trim()).toBe("Line one\nLine & two");
    expect(gmailMessageToDocument("a@b.c", message({ headers }))!.text).toBe("snippet text");
  });

  it("keeps only new text in replies", () => {
    expect(stripQuotedReply("Yes, confirmed.\n> Can you confirm?\n>> older")).toBe("Yes, confirmed.");
    expect(stripQuotedReply("Thanks\n-----Original Message-----\nFrom: x")).toBe("Thanks");
  });

  it("builds the sync query: 30 days first, then since the last sync", () => {
    expect(buildSyncQuery("label:suppliers", null, 30)).toBe(
      "-in:spam -in:trash -category:promotions -category:social label:suppliers newer_than:30d",
    );
    expect(buildSyncQuery("", new Date(1_800_000_000_000), 30)).toMatch(/social after:1799996400$/);
  });
});

describe("token encryption", () => {
  it("round-trips and never stores the plain token", () => {
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const sealed = encryptSecret("1//refresh-token");
    expect(sealed).not.toContain("refresh");
    expect(sealed.startsWith("v1:")).toBe(true);
    expect(decryptSecret(sealed)).toBe("1//refresh-token");
    expect(encryptSecret("same")).not.toBe(encryptSecret("same")); // random IV
  });

  it("rejects a wrong-length key", () => {
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(16).toString("base64");
    expect(() => encryptSecret("x")).toThrow(/32 random bytes/);
  });
});

describe("sample files in samples/", () => {
  it("the WhatsApp sample becomes one document per day, without media placeholders", async () => {
    const fileName = "WhatsApp Chat with Delta Demo Distributors.txt";
    const docs = parseWhatsAppExport(await readFile(`samples/${fileName}`, "utf8"), chatNameFromFileName(fileName));
    expect(docs.map((d) => d.date)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(docs[0]!.title).toBe("WhatsApp: Delta Demo Distributors — 2026-12-02");
    expect(docs.map((d) => d.text).join("\n")).not.toMatch(/omitted/i);
  });

  it("the Excel sample has its two sheets", async () => {
    const data = new Uint8Array(await readFile("samples/MediDemo supplier contacts.xlsx"));
    const docs = await parseSpreadsheet("MediDemo supplier contacts.xlsx", data, "2026-12-05");
    const text = docs.map((d) => `${d.title}\n${d.text}`).join("\n");
    expect(text).toContain("Suppliers");
    expect(text).toContain("Minimum stock");
    expect(text).toContain("Shirin Akter");
  });
});
