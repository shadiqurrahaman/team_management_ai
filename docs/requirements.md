# Requirements: Travel Knowledge Assistant (Free RAG MVP)

> **History.** This is the original spec for the travel-agency demo. The product changed on
> 2026-12-05: it is now an assistant for multi-branch businesses, with sign-in, roles and
> branch isolation. The current plan is [product-plan.md](product-plan.md). Parts of this
> file (travel data, bookings, the shared demo password) no longer match the code.

Version 0.1 | Purpose: demo MVP for a luxury travel agency RAG assistant | Budget: $0

## 1. Purpose

Build a free, working demo of an internal AI knowledge assistant. Travel advisors ask plain-English questions and get one answer with every claim cited by source and date. The demo proves the concept and multi-tenant data isolation. It is not production software.

## 2. Goals and Non-Goals

**Goals**

- Answer advisor questions from ingested documents, with source and date per claim.
- Refuse to guess: reply "I don't know" when sources do not support an answer.
- Prove tenant isolation: Agency A can never see Agency B's data.
- Run entirely on free tiers, deployed on Vercel, code in Git.

**Non-goals (out of scope for MVP)**

- Microsoft 365, SharePoint, Entra sign-in, Azure hosting
- Voice notes and transcription
- Trusted publication ingestion
- Tuning workspace, analytics, billing
- Real client data (fake data only)

## 3. Users

| User | Description |
| --- | --- |
| Advisor | Travel consultant who asks questions in chat |
| Demo presenter | Switches between tenants to show isolation |
| Admin (developer) | Loads data and runs the ingestion script |

## 4. Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Chat interface where the user types a question and receives one synthesised answer | Must |
| FR-2 | Each claim in the answer links to a source (title, type) and its date | Must |
| FR-3 | Answer uses only retrieved content; if nothing relevant is found, return "I don't know based on the available sources" | Must |
| FR-4 | Tenant switcher (Agency A / Agency B) in the UI | Must |
| FR-5 | All retrieval is filtered by the selected tenant at the database level | Must |
| FR-6 | Hybrid retrieval: semantic (vector) plus keyword (full-text), merged and ranked | Must |
| FR-7 | Ingestion script loads documents, chunks them, embeds them, and stores metadata | Must |
| FR-8 | Supported source types: Markdown/text hotel notes, supplier emails (text files), bookings CSV | Must |
| FR-9 | Prefer newer sources when relevant; show a "may be outdated" note for sources older than 12 months | Should |
| FR-10 | "Who on the team knows this hotel best?" answered from booking and note authorship data | Should |
| FR-11 | Show retrieved source snippets in an expandable panel | Should |
| FR-12 | Simple password gate (single shared demo password) | Could |

## 5. Non-Functional Requirements

- **Cost:** $0. Use only free tiers.
- **Latency:** answer within 10 seconds for typical queries.
- **Accuracy:** at least 80% on the 20-question test set (correct answer with correct citation).
- **Isolation:** zero cross-tenant results in the isolation test.
- **Reproducibility:** a new developer can run the project from the README in under 15 minutes.
- **Security:** API keys only in environment variables, never committed to Git.

## 6. Architecture

```
Browser (Next.js UI)
   |
   v
Vercel (Next.js API route /api/chat)
   |-- embed question (Gemini embeddings API)
   |-- hybrid search (Neon Postgres + pgvector + full-text)
   |-- generate answer (Gemini or Groq free API)
   v
Cited answer returned to UI

Local machine: ingestion script -> Neon Postgres
```

**Key decision:** Vercel is serverless, so it cannot run Ollama or large local embedding models. The MVP therefore uses hosted free-tier model APIs. Ingestion runs locally and writes to the hosted database.

## 7. Technology Stack (all free tier)

| Layer | Choice | Notes |
| --- | --- | --- |
| Frontend and API | Next.js (TypeScript) on Vercel Hobby | Single repo, one deployment |
| Database | Neon Postgres with pgvector | Free tier; alternative: Supabase |
| Embeddings | Gemini embedding model (free tier) | Keep the model fixed once data is embedded |
| LLM | Gemini Flash free tier (alt: Groq) | Rate limits apply |
| Ingestion | Python or Node script, run locally | Not deployed |
| Version control | Git and GitHub | Vercel auto-deploys from main |

**Constraint to note:** Vercel Hobby is for non-commercial use and has short function time limits. Fine for a demo; move to a paid plan or another host before any commercial use.

## 8. Data Model

**tenants**: id, name

**documents**: id, tenant_id, title, source_type (note, email, booking), author, source_date, raw_text, created_at

**chunks**: id, document_id, tenant_id, chunk_index, content, embedding (vector), tsv (tsvector), source_date

**bookings** (structured): id, tenant_id, advisor_name, client_ref, hotel_name, city, check_in, check_out, rating_note

**Indexes:** vector index on chunks.embedding, GIN index on chunks.tsv, btree on tenant_id.

## 9. Tenant Isolation

- Every table carries tenant_id.
- Every query includes `WHERE tenant_id = $1`.
- Enable PostgreSQL row-level security with a policy tied to a session setting for the current tenant.
- Include an automated isolation test: ask Agency B for Agency A's unique fact and assert the result is empty.

## 10. Ingestion Pipeline

1. Read files from /data/{tenant}/ (notes, emails, bookings.csv).
2. Clean text and extract metadata (title, author, date).
3. Chunk into about 400 to 600 tokens with about 50 token overlap.
4. Generate embeddings in batches (respect free-tier rate limits).
5. Insert into documents and chunks with tenant_id, source and date.
6. Parse bookings.csv into the bookings table, and also create text chunks for searchability.

The script must be idempotent (re-running does not duplicate data).

## 11. Retrieval and Answering

**Retrieval**

1. Embed the question.
2. Run vector search (top 20) and keyword search (top 20), both filtered by tenant.
3. Merge with Reciprocal Rank Fusion; keep the top 6 to 8 chunks.

**Prompt rules (system prompt)**

- Answer only from the provided sources.
- Cite every claim as [source title, date].
- If sources conflict, mention both and prefer the newer.
- If sources are insufficient, say "I don't know based on the available sources."
- Keep the answer concise and advisor-friendly.

**Output format (JSON from the LLM, rendered by the UI)**

- answer (text), citations (list of chunk ids), confidence (low, medium, high).

## 12. API Specification

**POST /api/chat**

- Request: { tenantId, question }
- Response: { answer, citations: [{ title, sourceType, date, snippet }], confidence }

**GET /api/tenants**

- Response: list of tenants for the switcher.

## 13. UI Requirements

- Single page: tenant dropdown, chat input, answer area.
- Citations shown as numbered chips with title and date; click to expand the snippet.
- Loading state and clear error message when the free API rate limit is hit.
- Mobile-friendly layout (demo may be shown on a phone).

## 14. Fake Data Specification

Generate with an LLM; no real names or client data.

| Item | Agency A | Agency B |
| --- | --- | --- |
| Hotel notes | 10 (Paris, Sydney, Bali, Maldives, Tokyo) | 8 (different hotels, one overlapping city) |
| Supplier emails | 8 | 6 |
| Bookings rows | 60 | 40 |
| Advisors | 4 | 3 |

**Planted facts for testing**

- One unique fact per tenant that must never appear for the other.
- Two conflicting notes about one hotel with different dates.
- One outdated note (older than 12 months).
- Topics with no data, to test "I don't know".

## 15. Test Set and Acceptance Criteria

Create 20 questions with expected answers and expected sources, stored in /eval/questions.json. Include:

- 10 direct fact questions
- 3 recommendation questions (e.g. "Where should I book a client in Paris this summer?")
- 2 "who knows this hotel best?" questions
- 3 questions with no answer in the data
- 2 cross-tenant isolation checks

**The MVP is accepted when:**

1. At least 16 of 20 test questions pass.
2. Every answer shows source and date for each claim.
3. All 3 no-answer questions return "I don't know".
4. Both isolation checks return nothing from the other tenant.
5. The app is live on a public Vercel URL.
6. Repo has a README with setup steps.

## 16. Git and Repository

- main branch auto-deploys to Vercel.
- Feature branches and pull requests, even if working solo.
- Commit messages: short, imperative (e.g. "Add hybrid search").
- .gitignore must include .env and node_modules.

## 17. Deployment on Vercel

1. Push repo to GitHub.
2. Import the repo in Vercel (Hobby plan).
3. Add environment variables: DATABASE_URL, GEMINI_API_KEY (and GROQ_API_KEY if used).
4. Run schema.sql on Neon, then run the ingestion script locally against the Neon database.
5. Deploy and test the public URL.

## 18. Milestones (suggested)

| Step | Deliverable |
| --- | --- |
| 1 | Repo, Neon database, schema and RLS |
| 2 | Fake data generated for both tenants |
| 3 | Ingestion script working |
| 4 | Hybrid retrieval working locally |
| 5 | /api/chat with cited answers |
| 6 | UI with tenant switcher |
| 7 | Eval script and fixes to reach 80% |
| 8 | Deploy to Vercel and rehearse the demo |

## 19. Risks and Mitigations

| Risk | Mitigation |
| --- | --- |
| Free API rate limits during demo | Cache demo answers; keep a fallback second provider (Groq) |
| Hallucinated citations | Return citations from retrieved chunk ids, never from LLM free text |
| Vercel timeout | Keep the retrieved context small; use a fast model |
| Free database limits or sleep | Warm the database before the demo |
| Changing embedding model breaks search | Fix the model; re-embed everything if changed |
| Demo mistaken for production | State clearly that it is a proof of concept |

## 20. Assumptions and Open Items

- "Multi-store" is interpreted as multi-tenant (several agencies on one platform).
- Developer is comfortable with TypeScript or Python.
- To confirm: Gemini or Groq as the primary LLM, and whether a demo password is needed.

## 21. Future Phases (after the demo)

Microsoft 365 and SharePoint connectors, Entra sign-in and roles, voice notes, trusted publications, tuning workspace, Azure hosting in Australia, and paid-grade multi-tenant isolation.

## Implementation notes (2026-12-02)

How open items and small deviations were resolved:

- **Primary LLM:** Gemini, with automatic Groq fallback when `GROQ_API_KEY` is set.
- **Demo password:** optional. Set `DEMO_PASSWORD` to turn it on (browser login prompt).
- **Citation format:** the model writes `[n]` markers instead of `[title, date]`. The UI renders
  each marker as a numbered chip showing title, type and date. This makes it impossible for
  the model to misquote a title or date.
- **Bookings as text:** one "booking history" document per hotel, which states which advisor
  booked it most (answers FR-10 with a citable source).
- **Ingestion language:** TypeScript (one language for the whole repo).
- **Demo answer cache:** not built. The Groq fallback covers rate limits for now.
