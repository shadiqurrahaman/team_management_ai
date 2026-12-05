# AGENTS.md: context for AI assistants

Read this before changing anything.

## Repo layout

```text
code/   the whole app: run every npm command from here (Vercel root directory)
docs/   documentation: this file, the setup guide, the product plan
```

- Setup, commands and deploy: [guide.md](guide.md)
- Gmail, WhatsApp and Excel connectors (setup, limits, adding a new one): [connectors.md](connectors.md)
- Diagrams (system, request flow, ingestion, data model, isolation): [architecture.md](architecture.md),
  with a browser view in [architecture.html](architecture.html). They hold the same Mermaid
  diagrams; when the structure changes, update both.
- The plan and phases: [product-plan.md](product-plan.md). [requirements.md](requirements.md) is
  the original travel-agency spec, kept for history.
- Manual test, step by step: [test-journey.md](test-journey.md). Update it when user-facing behaviour changes.

## What this is

"Branch Assistant" (working name): a free demo AI assistant for businesses with several
branches; the demo data is two fake pharmacy chains. Next.js on Vercel, Neon Postgres
(pgvector + full-text + row-level security), Gemini for embeddings and answers, Groq as a
fallback. People sign in with an email code (code/lib/auth/). Roles: owner (every branch),
area manager (some branches), branch manager (one branch). Documents belong to one branch,
or to the whole company (`site_id` NULL). Data comes in on the Sources page (Gmail read-only
OAuth, WhatsApp chat exports, Excel/CSV uploads), all through `ingestDocuments()`
(code/lib/ingestion/pipeline.ts). It is a proof of concept built to show cited answers and
strict company and branch isolation.

## Rules

1. **Company and branch isolation is the top priority.** Every company-owned query runs
   inside `withScope()` (code/lib/db.ts) **and** filters on the company and the allowed
   branches itself (`scopeSql()`). Never remove either lock. Turn a request into a scope only
   through code/lib/auth/access.ts (`viewScope`, `importTarget`, `exactTarget`); never trust a
   branch id from the browser without it. New company-owned tables need `tenant_id` (and
   `site_id` if they belong to a branch), an index, and read and write RLS policies in
   code/db/schema.sql. Add the new case to tests/db/isolation.test.ts. The app connects as
   `app_user`, a role without `BYPASSRLS`.
2. **Citations come from retrieved chunks only.** The model returns source numbers; the server
   maps them to chunks (code/lib/citations.ts). Never take titles or dates from model text.
3. **No answer without a citation:** return the `DONT_KNOW` text instead.
4. **The embedding model and size are fixed** (code/lib/config.ts, `vector(768)` in
   code/db/schema.sql). Changing them means re-embedding everything.
5. **Keys only in environment variables.** Never commit `.env`; never read or print real keys.
6. **$0 budget:** free tiers only. Respect rate limits (batching, retries during ingestion).
7. **Fake data only.** No real client names or data in `code/data/` or `code/samples/`.
   Demo emails end in `.example`.
8. **Official APIs only.** No unofficial WhatsApp (or other) login automation: it breaks the
   provider's terms and gets accounts banned. Gmail stays read-only (`gmail.readonly`), and
   OAuth tokens are stored only encrypted (code/lib/crypto.ts).
9. **Sign-in secrets stay hashed.** Store only hashes of sign-in codes and session tokens.
   Never print a code in production; the console fallback is for local development only.

## Code conventions

- Code goes in `code/`, documentation in `docs/`. Nothing else at the root except README.md,
  CLAUDE.md and .gitignore.
- TypeScript strict. `lib/` and scripts use relative imports; `app/` and `components/` use `@/`.
- Keep pure logic (access rules, parsing, fusion, citations, scoring) free of I/O so it stays
  unit-testable. Client components must not import from `lib/auth/access.ts` or anything
  that imports `pg`; shared labels live in `components/labels.ts`.
- Before committing (inside `code/`): `npm test`, `npm run typecheck`, `npm run build` must pass.
  After changing the schema, queries or access rules, also run `npm run test:db` against a
  database with the demo data.
- Commit messages: short and imperative ("Add hybrid search"). Feature branches and PRs.
- Plain, simple English in docs. Absolute dates (YYYY-MM-DD).
