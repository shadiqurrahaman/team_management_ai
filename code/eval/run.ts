/**
 * Runs eval/questions.json through the real pipeline and prints a scorecard.
 * Usage: npm run eval   (needs DATABASE_URL, GEMINI_API_KEY and ingested data)
 *
 * EVAL_DELAY_MS (default 6000) spaces out questions to stay inside free-tier rate limits.
 * Writes full answers to eval/results.json (gitignored) for inspection.
 */
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { answerQuestion } from "../lib/answer";
import { closePool, companyScope } from "../lib/db";
import type { ChatResponse, Scope } from "../lib/types";
import { evalQuestion, scoreAnswer, type Score } from "./score";

const PASS_MARK = 16;
const delayMs = Number(process.env.EVAL_DELAY_MS ?? 6000);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<boolean> {
  const raw = JSON.parse(await readFile(new URL("./questions.json", import.meta.url), "utf8"));
  const questions = z.array(evalQuestion).parse(raw);
  const results: { id: string; score: Score; response?: ChatResponse; seconds: number }[] = [];

  for (const [index, q] of questions.entries()) {
    if (index > 0) await sleep(delayMs);
    const started = performance.now();
    let response: ChatResponse | undefined;
    let score: Score;
    try {
      const scope: Scope = q.sites ? { tenantId: q.tenant, allSites: false, siteIds: q.sites } : companyScope(q.tenant);
      response = await answerQuestion(scope, q.question);
      score = scoreAnswer(q, response);
    } catch (error) {
      score = { pass: false, reason: `error: ${(error as Error).message}` };
    }
    const seconds = (performance.now() - started) / 1000;
    results.push({ id: q.id, score, response, seconds });
    console.log(`${score.pass ? "PASS" : "FAIL"}  ${q.id.padEnd(13)} ${seconds.toFixed(1).padStart(5)}s  ${score.reason}`);
  }

  const passed = results.filter((r) => r.score.pass).length;
  const slow = results.filter((r) => r.seconds > 10).length;
  console.log(`\n${passed}/${questions.length} passed (target ${PASS_MARK}). ${slow} answers took over 10 s.`);
  await writeFile(new URL("./results.json", import.meta.url), JSON.stringify(results, null, 2));
  return passed >= PASS_MARK;
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} finally {
  await closePool();
}
