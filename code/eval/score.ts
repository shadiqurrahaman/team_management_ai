/** Pass/fail rules for one eval question. Pure, so it is unit tested. */
import { z } from "zod";
import { DONT_KNOW } from "../lib/config";
import type { ChatResponse } from "../lib/types";

export const evalQuestion = z.object({
  id: z.string(),
  tenant: z.string(),
  /** Ask as someone who sees only these branches. Omit for every branch (an owner). */
  sites: z.array(z.string()).optional(),
  category: z.enum(["fact", "no_answer", "isolation"]),
  question: z.string(),
  /** Every entry must appear in the answer. "a|b" means either a or b. Case-insensitive. */
  expect: z.array(z.string()).default([]),
  /** At least one citation title must contain this. */
  expectSource: z.string().optional(),
  /** None of these may appear in the answer or in any cited snippet. */
  forbid: z.array(z.string()).default([]),
  note: z.string().optional(),
});

export type EvalQuestion = z.infer<typeof evalQuestion>;

export interface Score {
  pass: boolean;
  reason: string;
}

const includes = (text: string, term: string) => text.toLowerCase().includes(term.toLowerCase());

export function scoreAnswer(q: EvalQuestion, response: ChatResponse): Score {
  const shownText = [response.answer, ...response.citations.map((c) => c.snippet)].join("\n");
  const leaked = q.forbid.find((term) => includes(shownText, term));
  if (leaked) return { pass: false, reason: `forbidden text shown: "${leaked}"` };

  // Isolation: the other company's or branch's fact must not appear (checked above). The
  // answer may still use sources the asker is allowed to see.
  if (q.category === "isolation") return { pass: true, reason: "nothing leaked" };

  if (q.category === "no_answer") {
    const isDontKnow = response.answer === DONT_KNOW && response.citations.length === 0;
    return isDontKnow ? { pass: true, reason: "said I don't know" } : { pass: false, reason: "expected I don't know" };
  }

  const missing = q.expect.find((alternatives) => !alternatives.split("|").some((term) => includes(response.answer, term)));
  if (missing) return { pass: false, reason: `answer is missing "${missing}"` };

  if (response.citations.length === 0) return { pass: false, reason: "no citations" };
  if (q.expectSource && !response.citations.some((c) => includes(c.title, q.expectSource!))) {
    return { pass: false, reason: `no citation from "${q.expectSource}"` };
  }
  return { pass: true, reason: "correct answer and source" };
}
