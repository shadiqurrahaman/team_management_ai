# Guide: setup, checks, deploy and demo

All commands run inside the `code/` folder.

## How it works

Short version below. Full diagrams: [architecture.md](architecture.md).

```mermaid
flowchart LR
  LOGIN[Sign-in page] -->|email code| API
  UI[Ask / Sources / Team pages] -->|session cookie| API[API routes on Vercel]
  API -->|1. embed question| GEM[Gemini embeddings]
  API -->|2. hybrid search, one company,<br/>allowed branches only| DB[(Neon Postgres<br/>pgvector + full-text + RLS)]
  API -->|3. answer from sources only| LLM[Gemini Flash<br/>fallback: Groq]
  API -->|answer + citations| UI
  ING[npm run ingest<br/>local machine] -->|chunks + embeddings| DB
  SRC[Sources page<br/>Gmail, WhatsApp, Excel] -->|/api/connectors| API
```

1. **Sign in**: a person types their work email and gets a 6-digit code (sent with Resend).
   Only people an owner added to a company get a code. The session lasts 30 days.
2. **Ingest**: `npm run ingest` reads `data/{company}/`, chunks text (~500 tokens, ~50
   overlap), embeds it with Gemini, and stores documents and chunks. Each document belongs
   to one branch, or to the whole company. Re-running is safe: unchanged files are skipped,
   changed ones replaced, deleted ones removed. The **Sources** page adds more data through
   the same pipeline. See [connectors.md](connectors.md).
3. **Retrieve**: vector search (top 20) plus keyword search (top 20), merged with Reciprocal
   Rank Fusion; the best 8 are kept. Both searches run inside a transaction limited to one
   company and the branches the person may see.
4. **Answer**: the model sees numbered sources, each with its branch, and must cite them as
   `[n]`. The server builds citations from the retrieved chunks only, so the model cannot
   invent a source. An answer with no valid citation becomes "I don't know".

### Who sees what

| Role | Reads | Adds data to | Team page |
| --- | --- | --- | --- |
| Owner | Every branch and whole-company documents | The whole company, or one chosen branch | Yes |
| Area manager | Their branches and whole-company documents | One of their branches (they choose) | No |
| Branch manager | Their branch and whole-company documents | Their branch | No |

**Isolation has two independent locks.** Every query filters on the company and the allowed
branches (`scopeSql()` in [db.ts](../code/lib/db.ts)). Postgres row-level security also
hides every row outside the scope that `withScope()` sets for the transaction
([schema.sql](../code/db/schema.sql)). Whole-company rows can be read by every member, but
only an owner can change them.

## Setup (about 20 minutes)

You need Node.js 22+ and free accounts at Neon and Google AI Studio (Resend and Groq are
optional).

1. **Install**

   ```bash
   cd code
   npm install
   cp .env.example .env
   ```

2. **Database:** create a free project at [neon.tech](https://neon.tech). Neon's default role
   can bypass row-level security, so the app needs its own role. In Neon's **SQL Editor**, run
   (use a long random password):

   ```sql
   CREATE ROLE app_user LOGIN PASSWORD 'a-long-random-password';
   ```

   Then put two connection strings in `.env`:
   - `DATABASE_URL`: the *pooled* string, with `app_user` and its password. The app uses this one.
   - `DATABASE_ADMIN_URL`: the default role's string. Only `db:setup` and `db:reset` use it,
     to create the tables. Never put it in Vercel.
3. **Gemini key:** create one at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
   and put it in `GEMINI_API_KEY`.
4. **Optional:** a [Groq](https://console.groq.com/keys) key in `GROQ_API_KEY`, used
   automatically when Gemini is rate limited.
5. **Create tables and load the demo data**

   ```bash
   npm run db:setup     # applies db/schema.sql, grants app_user access, checks it cannot bypass RLS
   npm run ingest       # loads data/pharmacy-a and data/pharmacy-b, with their branches and demo users
   ```

   `db:setup` is safe to re-run. `npm run db:reset` deletes all app tables and data first.
6. **Run**

   ```bash
   npm run dev          # http://localhost:3000
   ```

   Sign in as `owner@medidemo.example`. Without `RESEND_API_KEY`, the code appears in this
   terminal (development only).
7. **Sign-in email (needed on Vercel):** create a free key at
   [resend.com](https://resend.com/api-keys) and set `RESEND_API_KEY`. Resend's test sender
   (`onboarding@resend.dev`) only delivers to your own Resend account address. To email
   anyone else, verify a domain in Resend and set `EMAIL_FROM`, for example
   `Branch Assistant <login@yourdomain.com>`.
8. **Add a real person:** owners add people on the **Team** page. For the first owner of a
   company, use the command line:

   ```bash
   npm run user:add -- you@yourmail.com pharmacy-a owner
   npm run user:add -- someone@yourmail.com pharmacy-a branch_manager mirpur "Their Name"
   ```

9. **Optional, Gmail connector:** set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and
   `TOKEN_ENCRYPTION_KEY`. Steps: [connectors.md](connectors.md#gmail-setup-about-15-minutes-free).
   WhatsApp and Excel uploads need no extra setup.

### Demo users

All are fake. The codes go to the terminal, or to Resend if a key is set (and the address can
receive mail, which `.example` addresses cannot).

| Email | Company | Role | Branches |
| --- | --- | --- | --- |
| `owner@medidemo.example` | MediDemo Pharmacy | Owner | All |
| `area@medidemo.example` | MediDemo Pharmacy | Area manager | Gulshan, Dhanmondi |
| `mirpur@medidemo.example` | MediDemo Pharmacy | Branch manager | Mirpur |
| `uttara@medidemo.example` | MediDemo Pharmacy | Branch manager | Uttara |
| `owner@caretest.example` | CareTest Pharmacy | Owner | All |
| `zindabazar@caretest.example` | CareTest Pharmacy | Branch manager | Zindabazar |

## Checks

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm test` | Unit tests: access rules, sign-in codes, parsing, chunking, fusion, citations, scoring, data spec, sample files | nothing |
| `npm run test:db` | The isolation matrix (9 kinds of user × 6 planted facts, through RLS alone and through search), write rules, and the sign-in flow | `DATABASE_URL`, ingested data |
| `npm run eval` | The 20 questions in [questions.json](../code/eval/questions.json); passes at 16/20 | all keys, ingested data |
| `npm run typecheck` / `npm run build` | Types and production build | nothing |

`npm test` skips the database tests when `DATABASE_URL` is not set. For a full manual test of
every feature, follow [test-journey.md](test-journey.md).

`npm run eval` waits 6 s between questions to stay under free-tier limits
(`EVAL_DELAY_MS` changes this). Full answers are written to `eval/results.json`.

## Deploy to Vercel

1. Push the repo to GitHub.
2. In Vercel, **Add New → Project** and import the repo (Hobby plan).
3. Set **Root Directory** to `code`. The framework is detected as Next.js.
4. Add environment variables: `DATABASE_URL` (the `app_user` string), `GEMINI_API_KEY`,
   `RESEND_API_KEY`, `EMAIL_FROM`, and optionally `GROQ_API_KEY` and the three Gmail
   variables. For Gmail, also add the Vercel callback URL in Google Cloud
   ([connectors.md](connectors.md)). Never add `DATABASE_ADMIN_URL`.
5. Deploy. Every push to `main` redeploys.

Without `RESEND_API_KEY`, the deployed app refuses to send sign-in codes (it never prints
them in production). The bulk ingest (`npm run ingest`) is never deployed: run it locally
against the Neon database. Small imports from the Sources page run on Vercel (4 MB per file,
50 emails per sync).

## Demo script

Sign in as `owner@medidemo.example`:

1. *"How should insulin be stored?"*: 2–8°C, from the cold chain procedure (whole company).
2. *"What time do our branches open in the morning?"*: two notes conflict; the newer one (9am) wins.
3. *"How do I fix a paper jam in the receipt printer?"*: the source is marked **may be outdated**.
4. *"Which amoxicillin batch is being recalled?"*: AMX-2611, from a supplier email.
5. *"What is our policy on selling veterinary medicines?"*: "I don't know".
6. **Team** tab: add a branch manager for one branch, or add a branch.

Sign out, then sign in as `mirpur@medidemo.example`:

1. *"What will the Mirpur rent be from January 2027?"*: BDT 85,000, labelled **Mirpur**.
2. *"What is the FrostLine contract number for the Gulshan insulin fridge?"*: the Gulshan
   number (GUL-4471) never appears; Mirpur cannot see Gulshan's notes.
3. **Sources** tab: upload `code/samples/WhatsApp Chat with Delta Demo Distributors.txt`. It
   goes to Mirpur only. Ask *"When will Delta collect the recalled amoxicillin?"*.

Sign in as `owner@caretest.example` and ask about the FrostLine account number: Company B
never sees Company A's MD-COLD-73.

Warm up the database a few minutes before a demo (Neon free databases sleep when idle).

## Code structure (inside `code/`)

```text
app/(app)/      Signed-in pages: Ask, Sources, Team (the layout redirects to /login)
app/login/      Sign-in page
app/api/        auth/ (request-code, verify, logout), me, chat, team/, connectors/
components/     UI: header with company and branch pickers, answer card, login form, source cards
lib/            Server logic: config, db (scopes), retrieval, prompt, citations, team, Gemini/Groq clients
lib/auth/       Access rules (pure), codes and tokens, sessions, email sending
lib/ingestion/  Shared pipeline: skip unchanged -> chunk -> embed -> store
lib/sources/    Parsers for Gmail messages, WhatsApp exports, spreadsheets
ingest/         CLI ingestion of data/: load files -> parse -> shared pipeline
samples/        Fake WhatsApp and Excel files for the upload demo
data/           Fake data per company: tenant.json, notes/*.md, emails/*.txt
db/             schema.sql (tables, indexes, row-level security), setup and user:add scripts
eval/           questions.json, scoring rules, eval runner
tests/          Vitest unit tests; tests/db/ holds the database tests
```

### Adding data

- **New company:** add `data/<company-id>/tenant.json` with `name`, `sites` (branches: `id`,
  `name`) and `users` (`email`, `name`, `role`, `sites`).
- **Note:** `notes/*.md` with front matter `title`, `author`, `date` (YYYY-MM-DD) and
  optionally `branch` (a branch id). Without `branch`, the whole company can read it.
- **Email:** `emails/*.txt` with `From:`, `Date:`, `Subject:` and optionally `Branch:`
  headers, a blank line, then the body.

Then run `npm run ingest` again. A `branch` that is not in `tenant.json` stops the ingest,
so a typo can never hide a document.

## Models

| Use | Default | Change with |
| --- | --- | --- |
| Embeddings | `gemini-embedding-001`, 768 dimensions | Fixed in `lib/config.ts`. Changing it means re-embedding everything. |
| Answers | `gemini-3.8-flash` **(verify free tier)** | `GEMINI_CHAT_MODEL` |
| Fallback | `llama-3.3-70b-versatile` on Groq **(verify)** | `GROQ_CHAT_MODEL` |

Model names and free-tier limits change often. Check them on the providers' pages.

## Security

- API keys live only in `code/.env` (gitignored) or Vercel environment variables.
- Sign-in codes: 6 digits, valid for 10 minutes, at most 5 tries per code and 5 codes per
  hour per address. Only hashes of codes and session tokens are stored. Unknown addresses
  get the same answer as members, so the form does not reveal who has an account.
- The session cookie is `HttpOnly` and `SameSite=Lax`, and `Secure` on HTTPS.
- Gmail access is read-only. Refresh tokens are encrypted (AES-256-GCM, `TOKEN_ENCRYPTION_KEY`)
  before they are stored, and the `connections` table has the same row-level security as
  documents.
- The app must not connect as a superuser or a role with `BYPASSRLS`, because they skip
  row-level security. Neon's default role has `BYPASSRLS`; use `app_user` (setup step 2).
  `db:setup` and `test:db` both check this.
