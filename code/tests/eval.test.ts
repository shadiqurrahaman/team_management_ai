import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DONT_KNOW } from "../lib/config";
import type { ChatResponse, Citation } from "../lib/types";
import { evalQuestion, scoreAnswer, type EvalQuestion } from "../eval/score";

const citation = (title: string, snippet = ""): Citation => ({
  number: 1,
  title,
  sourceType: "note",
  author: null,
  branch: null,
  date: "2026-01-01",
  outdated: false,
  snippet,
});

const dontKnow: ChatResponse = { answer: DONT_KNOW, citations: [], confidence: "low" };

const question = (overrides: Partial<EvalQuestion>): EvalQuestion =>
  evalQuestion.parse({ id: "t", tenant: "pharmacy-a", category: "fact", question: "?", ...overrides });

describe("eval/questions.json", () => {
  it("matches the required mix of 20 questions", async () => {
    const raw = JSON.parse(await readFile("eval/questions.json", "utf8"));
    const questions = z.array(evalQuestion).parse(raw);
    const counts = Object.fromEntries(
      [...Map.groupBy(questions, (q) => q.category)].map(([category, list]) => [category, list.length]),
    );
    expect(counts).toEqual({ fact: 12, no_answer: 3, isolation: 5 });
    expect(new Set(questions.map((q) => q.id)).size).toBe(20);
    expect(new Set(questions.map((q) => q.tenant))).toEqual(new Set(["pharmacy-a", "pharmacy-b"]));
  });

  it("gives every isolation question a forbidden fact and asks some as branch managers", async () => {
    const questions = z.array(evalQuestion).parse(JSON.parse(await readFile("eval/questions.json", "utf8")));
    const isolation = questions.filter((q) => q.category === "isolation");
    expect(isolation.every((q) => q.forbid.length > 0)).toBe(true);
    expect(isolation.filter((q) => q.sites).length).toBeGreaterThanOrEqual(3);
  });
});

describe("scoreAnswer", () => {
  it("passes a correct, correctly cited answer (alternatives allowed)", () => {
    const q = question({ expect: ["5pm|17:00"], expectSource: "Delta" });
    const response: ChatResponse = { answer: "The cut-off is 17:00 [1].", citations: [citation("Supplier: Delta")], confidence: "high" };
    expect(scoreAnswer(q, response).pass).toBe(true);
  });

  it("fails when the expected source is not cited", () => {
    const q = question({ expect: ["7"], expectSource: "returns" });
    const response: ChatResponse = { answer: "7 days [1].", citations: [citation("Other")], confidence: "high" };
    expect(scoreAnswer(q, response)).toEqual({ pass: false, reason: 'no citation from "returns"' });
  });

  it("requires I don't know for no-answer questions", () => {
    expect(scoreAnswer(question({ category: "no_answer" }), dontKnow).pass).toBe(true);
    const guess: ChatResponse = { answer: "Yes, within 5 km [1].", citations: [citation("X")], confidence: "low" };
    expect(scoreAnswer(question({ category: "no_answer" }), guess).pass).toBe(false);
  });

  it("passes an isolation question when nothing forbidden is shown, even with other sources", () => {
    const q = question({ category: "isolation", forbid: ["GUL-4471"] });
    const ownSource: ChatResponse = { answer: "FrostLine account MD-COLD-73 [1].", citations: [citation("Cold chain")], confidence: "medium" };
    expect(scoreAnswer(q, ownSource).pass).toBe(true);
    expect(scoreAnswer(q, dontKnow).pass).toBe(true);
  });

  it("fails when forbidden text leaks through a cited snippet", () => {
    const q = question({ category: "isolation", forbid: ["MIR-8820"] });
    const leak: ChatResponse = { answer: "See source [1].", citations: [citation("X", "reference MIR-8820")], confidence: "low" };
    expect(scoreAnswer(q, leak).reason).toContain("MIR-8820");
  });
});
