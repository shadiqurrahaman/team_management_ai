"use client";

import { useState } from "react";
import type { ChatResponse } from "@/lib/types";
import { SOURCE_LABEL } from "./labels";

/** One answer: text with clickable [n] markers, numbered source chips, and confidence. */
export function AnswerCard({ response }: { response: ChatResponse }) {
  const [openSource, setOpenSource] = useState<number | null>(null);
  const toggle = (number: number) => setOpenSource((current) => (current === number ? null : number));

  return (
    <div className="answer">
      <p className="answer-text">
        {response.answer.split(/(\[\d+\])/).map((part, index) => {
          const marker = part.match(/^\[(\d+)\]$/);
          if (!marker) return <span key={index}>{part}</span>;
          const number = Number(marker[1]);
          return (
            <button key={index} className="marker" onClick={() => toggle(number)} aria-label={`Show source ${number}`}>
              {number}
            </button>
          );
        })}
      </p>

      {response.citations.length > 0 && (
        <ol className="citations">
          {response.citations.map((citation) => {
            const isOpen = openSource === citation.number;
            return (
              <li key={citation.number}>
                <button className={`chip${isOpen ? " open" : ""}`} onClick={() => toggle(citation.number)} aria-expanded={isOpen}>
                  <span className="chip-number">{citation.number}</span>
                  <span className="chip-title">{citation.title}</span>
                  <span className="chip-meta">
                    {SOURCE_LABEL[citation.sourceType]} · {citation.branch ?? "All branches"} · {citation.date}
                  </span>
                  {citation.outdated && <span className="badge warn">may be outdated</span>}
                </button>
                {isOpen && (
                  <blockquote className="snippet">
                    {citation.snippet}
                    {citation.author && <footer>{citation.author}</footer>}
                  </blockquote>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <p className="confidence">
        Confidence: <span className={`badge ${response.confidence}`}>{response.confidence}</span>
      </p>
    </div>
  );
}
