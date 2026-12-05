import { describe, expect, it } from "vitest";
import { toChatResponse } from "../lib/citations";
import { DONT_KNOW } from "../lib/config";
import { isOutdated } from "../lib/dates";
import { buildUserPrompt } from "../lib/prompt";
import { reciprocalRankFusion, toOrTsQuery } from "../lib/retrieval";
import type { RetrievedChunk } from "../lib/types";

const today = new Date("2026-12-02T00:00:00Z");

const source = (chunkId: number, date = "2026-06-01", branch: string | null = null): RetrievedChunk => ({
  chunkId,
  title: `Source ${chunkId}`,
  sourceType: "note",
  author: "Ann",
  branch,
  date,
  content: `Content ${chunkId}`,
});

describe("reciprocalRankFusion", () => {
  it("ranks items found by both methods first", () => {
    expect(reciprocalRankFusion([[1, 2, 3], [3, 4]])).toEqual([3, 1, 2, 4]);
  });

  it("handles an empty keyword list", () => {
    expect(reciprocalRankFusion([[5, 6], []])).toEqual([5, 6]);
  });
});

describe("toOrTsQuery", () => {
  it("builds a safe OR query from a question", () => {
    expect(toOrTsQuery("Is the fridge at Gulshan open? (it's 'new' Café)")).toBe("is | the | fridge | at | gulshan | open | it | new | café");
  });

  it("returns null when there are no words", () => {
    expect(toOrTsQuery("?! &|")).toBeNull();
  });
});

describe("isOutdated", () => {
  it("flags sources older than 12 months", () => {
    expect(isOutdated("2025-06-03", today)).toBe(true);
    expect(isOutdated("2026-01-15", today)).toBe(false);
  });
});

describe("buildUserPrompt", () => {
  it("numbers sources, names their branch and marks old ones", () => {
    const prompt = buildUserPrompt("Q?", [source(7), source(8, "2025-01-01", "Mirpur")], today);
    expect(prompt).toContain("[1] Source 7 | Type: note | Branch: all branches | Author: Ann | Date: 2026-06-01\nContent 7");
    expect(prompt).toContain("[2] Source 8 | Type: note | Branch: Mirpur | Author: Ann | Date: 2025-01-01 (may be outdated)");
    expect(prompt.endsWith("Question: Q?")).toBe(true);
  });
});

describe("toChatResponse", () => {
  const sources = [source(10), source(11), source(12, "2025-01-01")];

  it("renumbers citations in order of use and builds them from retrieved chunks", () => {
    const raw = { answer: "Fact A [3]. Fact B [1, 3].", citations: [3, 1], confidence: "high" };
    const response = toChatResponse(raw, sources, today);
    expect(response.answer).toBe("Fact A [1]. Fact B [2][1].");
    expect(response.citations.map((c) => [c.number, c.title, c.outdated, c.branch])).toEqual([
      [1, "Source 12", true, null],
      [2, "Source 10", false, null],
    ]);
    expect(response.confidence).toBe("high");
  });

  it("takes the branch from the retrieved chunk, never from the model", () => {
    const withBranch = [source(20, "2026-06-01", "Gulshan")];
    const response = toChatResponse({ answer: "Fact [1].", branch: "Mirpur" }, withBranch, today);
    expect(response.citations[0]!.branch).toBe("Gulshan");
  });

  it("drops citation numbers that do not exist", () => {
    const response = toChatResponse({ answer: "Fact [2][9].", confidence: "medium" }, sources, today);
    expect(response.answer).toBe("Fact [1].");
    expect(response.citations).toHaveLength(1);
  });

  it("attaches listed citations when the model forgot inline markers", () => {
    const response = toChatResponse({ answer: "Fact.", citations: [2] }, sources, today);
    expect(response.answer).toBe("Fact. [1]");
    expect(response.citations[0]!.title).toBe("Source 11");
  });

  it("turns an answer without valid citations into I don't know", () => {
    expect(toChatResponse({ answer: "Made-up fact.", confidence: "high" }, sources, today)).toEqual({
      answer: DONT_KNOW,
      citations: [],
      confidence: "low",
    });
    expect(toChatResponse({ answer: "Fact [7]." }, sources, today).answer).toBe(DONT_KNOW);
  });

  it("treats malformed model output as I don't know", () => {
    expect(toChatResponse("not json", sources, today).answer).toBe(DONT_KNOW);
    expect(toChatResponse({ text: "Fact [1]" }, sources, today).answer).toBe(DONT_KNOW);
  });

  it("defaults an unknown confidence to low", () => {
    expect(toChatResponse({ answer: "Fact [1].", confidence: "very" }, sources, today).confidence).toBe("low");
  });
});
