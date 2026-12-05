# Product plan: AI data product for multi-branch businesses

Status: **approved** on 2026-12-05. Phase 1 built on 2026-12-05 (see section 6.1). Working
name: "Branch Assistant".

## 1. The idea in one paragraph

Multi-branch businesses (restaurant chains, pharmacy chains, retail chains) get one place where
they see their numbers and ask questions about them. Head office sees every branch; a branch
manager sees only their own branch. The extra advantage is AI: people ask in plain Bangla or
English, and the answer combines **numbers from the data** with **context from WhatsApp, email
and notes**, always showing where each number and fact came from and how fresh the data is.

## 2. Decisions made

| Question | Decision |
| --- | --- |
| First customer | Companies with several branches |
| Data sources | All kinds: Excel/Google Sheets, POS or accounting software, their own databases (built in phases, see section 6) |
| Dashboards | Built by us inside the app (no Power BI Embedded) |
| Advantage | AI on top of numbers and documents, with sources and freshness on every answer |
| Sign-in | Email code (6 digits, sent with Resend) |
| Demo company | A fake pharmacy chain (MediDemo Pharmacy), plus a second chain (CareTest Pharmacy) to test company isolation |

## 3. Who uses it and what they see

| Role | Sees | Can do |
| --- | --- | --- |
| Owner / admin | All branches of their company | Invite users, connect data sources, everything below |
| Area manager | The branches assigned to them | Dashboards, AI questions, upload data for those branches |
| Branch manager | Their own branch only | Dashboards, AI questions for that branch |

A row from one company must never reach another company. A branch manager must never see
another branch's numbers, not in a chart, not in a total, not in an AI answer.

## 4. What we keep from the current app

The travel demo already has the hard foundation:

- Company isolation with two locks (`WHERE tenant_id` + Postgres row-level security), with tests.
- Connectors for Gmail, WhatsApp exports and Excel, and one shared import pipeline.
- AI answers with citations, "I don't know" when there is no source, and "may be outdated" labels.
- An eval set that scores AI answers automatically.

Travel-specific parts (prompt text, labels, booking CSV, demo data) become settings or are
replaced by a fake demo chain, for example "Demo Restaurants Ltd" with 4 branches.

## 5. How it will work

```mermaid
flowchart TB
  subgraph Sources["Data sources (per company)"]
    XL["Excel / Google Sheets"]
    POS["POS / accounting software"]
    DBS["Company database (read-only)"]
    DOCS["WhatsApp, Gmail, notes"]
  end

  subgraph App["Our app"]
    IMP["Import + mapping<br/>to the standard data model"]
    LOG["Import log<br/>row counts, totals, last success"]
    MET["Metric definitions<br/>net sales, orders, margin..."]
    DASH["Dashboards"]
    AI["AI assistant"]
    RAG["Document search<br/>(existing)"]
  end

  DB[("Postgres<br/>company + branch locks")]

  XL --> IMP
  POS --> IMP
  DBS --> IMP
  IMP --> DB
  IMP --> LOG
  DOCS --> RAG
  RAG --> DB
  DB --> MET
  MET --> DASH
  MET -->|"numbers via tools only"| AI
  RAG -->|"context with citations"| AI
  LOG -->|"freshness"| DASH
  LOG -->|"freshness"| AI
```

### 5.1 One standard data model

Every source is mapped into the same small set of tables, so dashboards and AI work the same
for every company:

- `sites` (branches), `products`, `sales` (date, site, product, quantity, amount, discount,
  returns), later `stock` and `expenses`.
- Every row has `tenant_id` **and** `site_id`.

### 5.2 Access: company lock plus branch lock

- The row-level security policy grows from "same company" to "same company **and** a branch
  this user may see".
- Each request runs as the signed-in user: the app sets the company and the allowed branches
  for that transaction, the same way `withTenant()` works today.
- An **access matrix test** checks every role × company × branch combination (the Facebook post
  author tested 47). It must pass before any release.

### 5.3 AI never invents a number

- Metrics are defined once in code (for example "net sales = amount − discount − returns").
- The AI cannot write its own SQL. It can only call tools such as
  `get_metric(metric, branches, date range, group by)`. The tools run inside the user's
  access scope, so the AI cannot see more than the user.
- Every number in an answer shows its source: metric name, branches, dates, and "data updated
  12 minutes ago".
- "Why" questions add document search: *"Why did Gulshan branch sales drop last week?"* →
  the numbers from the tools, plus a cited WhatsApp message about a supplier delay.
- Unusual changes (for example sales 30% below the normal weekday) are found by plain
  statistics rules. The AI only explains them; it does not decide what is unusual.

### 5.4 Fresh data or a clear warning

Lesson from the post: a sync said "Running" for 19 hours while it was stuck.

- We record the **last successful import** per source, not the job status.
- If data is older than the limit set per source (for example 1 hour for a POS, 1 day for
  Excel), dashboards show a warning banner and the AI says how old the data is.
- After each import we store row counts and totals per day per branch, so the customer can
  check them against their own system (reconciliation).

## 6. Phases

Each phase ends with something a customer can see and with all checks passing (tests, access
matrix, screenshots on laptop and phone).

| Phase | What | Done when |
| --- | --- | --- |
| 0. Talk to customers (owner) | Interview 5 chain businesses: which data, which POS, which 10 questions they ask every week, what they would pay | Written notes; the first POS to support is chosen |
| 1. Foundation | Sign-in, companies, branches, roles, invitations; branch-level row security; access matrix tests; travel wording made general | Every role sees exactly the right branches, tested |
| 2. Data in: Excel and Google Sheets | Standard data model; upload with column mapping; import log with totals; freshness | A fake chain's sales load and the totals match the file |
| 3. Dashboards | Overview (today, month to date, vs last period), branch comparison, products, data health page | Owner and branch manager each see correct, matching numbers |
| 4. AI on numbers | Metric tools, answers with number sources, Bangla and English, eval of 30 number questions with exact expected values | Eval passes; no answer ever shows another branch's data |
| **Pilot** | One real company, Excel or Sheets only, 2–4 weeks | Measured: time to answer common questions, errors found, weekly use |
| 5. More sources | Database connector (Postgres/MySQL, read-only, scheduled); the POS chosen in phase 0; a push API for their developers | The pilot company's data arrives without manual upload |
| 6. AI extras | "Why" answers with documents, unusual-change alerts, weekly branch summary | Each one tested in the pilot |

A pilot can start after phase 4 with Excel only. We do not need every source before the first
customer.

### 6.1 Phase 1 status (2026-12-05)

Built:

- Email-code sign-in, sessions, sign-out (`code/lib/auth/`).
- Companies, branches, and the roles owner, area manager and branch manager. Owners add and
  rename branches and add, change and remove members on the **Team** page. A new member
  signs in at `/login` with their email. There is no invitation email yet.
- Documents and Gmail connections belong to one branch or to the whole company. Two locks
  on every read and write: the query filter and row-level security.
- Access matrix tests: 9 kinds of user × 6 planted facts, through row-level security alone
  and through search, plus write rules and the sign-in flow (`code/tests/db/`). A test run
  with row-level security switched off fails, so the tests do catch a leak.
- General wording; fake pharmacy demo data, eval questions and sample files.

Checked on 2026-12-05 with a local database: unit tests, database tests, typecheck, build,
a walk-through of the API as every role (28 checks), and screenshots on laptop and phone
sizes.

Not checked yet: real email delivery through Resend, real Gemini answers (`npm run eval`),
and a deploy on Vercel with Neon.

## 7. Things that need a decision or money

| Topic | Why it matters | Options |
| --- | --- | --- |
| Sign-in email | Resend's free test sender only reaches the account owner's own address | Before real users: verify a domain in Resend (needs a domain, about USD 10–15 per year) |
| Real customer data | The current rule is "fake data only" | Before the pilot: privacy terms, backups, and changing that rule in AGENTS.md |
| Hosting cost | Vercel Hobby is non-commercial. Neon free has 0.5 GB of storage, which is enough for a demo but not for a chain's sales history | Free tiers for building and demo; about USD 40–50 per month (Vercel Pro + Neon paid) from the pilot on. Check current prices before deciding |
| Scheduled syncs | Vercel Hobby cron runs at most once a day | GitHub Actions schedule (free minutes) or a paid plan |
| Bangla search | Keyword search is set up for English today | Test with Bangla data in phase 4; vector search should already work |

## 8. Risks

| Risk | What we do |
| --- | --- |
| A wrong number destroys trust | Metrics defined in code, totals reconciled after each import, number eval with exact values |
| Data leak between branches or companies | Two locks, access matrix test, AI tools run inside the user's scope |
| Every POS is different | Start with Excel/Sheets; support one POS chosen from interviews; offer a push API |
| Stale data looks current | Freshness from the last successful import, warnings in dashboards and AI answers |
| "AI dashboards" already exist in big tools | Our advantage is numbers + WhatsApp/email context, Bangla, branch-level access and a small-business price, not AI alone |

## 9. Ways of working (already in place, keep them)

- Clear written requirements before code; a plan before each large change.
- Rules in AGENTS.md that every AI session reads first.
- "Done" means tests pass, numbers match, and screenshots look right on laptop and phone.
- Nothing is published, pushed or emailed without the owner's approval.
