"use client";

import { useState, type FormEvent } from "react";
import { AnswerCard } from "@/components/AnswerCard";
import { AppHeader } from "@/components/AppHeader";
import { accessQuery, useAccess } from "@/components/useAccess";
import type { ChatRequest, ChatResponse, ErrorResponse } from "@/lib/types";

interface Turn {
  id: number;
  question: string;
  response?: ChatResponse;
  error?: string;
}

/** Shown on an empty chat. They match the demo data; with real data, people type their own. */
const EXAMPLE_QUESTIONS = [
  "How should insulin be stored?",
  "What is our return policy for customers?",
  "Which medicine batch is being recalled?",
];

export default function AskPage() {
  const access = useAccess();
  const { tenantId, siteId, membership, error: accessError } = access;
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const onlySite = membership?.role !== "owner" && membership?.sites.length === 1 ? membership.sites[0] : undefined;
  const branchName = membership?.sites.find((site) => site.id === siteId)?.name ?? onlySite?.name;

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !tenantId || loading) return;

    const id = Date.now();
    const update = (patch: Partial<Turn>) =>
      setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));

    setTurns((all) => [...all, { id, question: trimmed }]);
    setQuestion("");
    setLoading(true);
    try {
      const body: ChatRequest = { tenantId, question: trimmed, ...(siteId ? { siteId } : {}) };
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) window.location.href = "/login";
      const data = (await res.json()) as ChatResponse | ErrorResponse;
      update("error" in data ? { error: data.error } : { response: data });
    } catch {
      update({ error: "Could not reach the assistant. Please try again." });
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <main className="page">
      {/* A new company or branch starts a fresh conversation, so answers never mix scopes. */}
      <AppHeader current="ask" access={access} onScopeChange={() => setTurns([])} />

      {accessError && <p className="error">{accessError}</p>}

      <section className="conversation" aria-live="polite">
        {turns.length === 0 && (
          <div className="empty">
            <p>
              Ask about your {branchName ? `${branchName} branch` : "branches"}: procedures, suppliers, emails, chats and
              sheets. Every answer cites its sources. Add knowledge on the{" "}
              <a href={`/sources${accessQuery(tenantId, siteId)}`}>Sources</a> page.
            </p>
            <div className="examples">
              {EXAMPLE_QUESTIONS.map((example) => (
                <button key={example} onClick={() => void ask(example)} disabled={!tenantId || loading}>
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) => (
          <article key={turn.id} className="turn">
            <p className="question">{turn.question}</p>
            {turn.response && <AnswerCard response={turn.response} />}
            {turn.error && <p className="error">{turn.error}</p>}
            {!turn.response && !turn.error && <p className="loading">Searching sources…</p>}
          </article>
        ))}
      </section>

      <form className="ask" onSubmit={onSubmit}>
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question…"
          maxLength={500}
          aria-label="Question"
        />
        <button type="submit" disabled={!question.trim() || !tenantId || loading}>
          Ask
        </button>
      </form>
    </main>
  );
}
