# Architecture

How Branch Assistant is built. All paths are inside `code/`.
Setup and commands: [guide.md](guide.md). Plan: [product-plan.md](product-plan.md).
To view these diagrams in a browser, open [architecture.html](architecture.html) (double-click it).

## 1. System overview
<!-- section: overview | Components -->

Three paths share one database. **Signing in** and **answering** run on Vercel for every
request. **Importing** has two entry points into one shared pipeline: the bulk
`npm run ingest` on a developer's machine (never deployed), and the **Sources** page on
Vercel, where people connect Gmail or upload WhatsApp and Excel files. Every request that
touches company data first turns "company X, branch Y" into a scope in
`lib/auth/access.ts`, or refuses it.

<!-- caption: Components and where they run -->
```mermaid
flowchart TB
  UI["Browser<br/>Sign in: app/login/<br/>Ask, Sources, Team: app/(app)/"]
  GH["GitHub repo, main branch"]

  subgraph Vercel["Vercel (Hobby), serverless"]
    AUTH["/api/auth/*<br/>email code, session cookie"]
    CHAT["POST /api/chat"]
    TEAM["/api/team/*<br/>branches and members"]
    CON["/api/connectors/*<br/>uploads, Gmail sign-in and sync"]
    ACC["lib/auth/access.ts<br/>request to scope, or 403"]
    LIB["lib/: answer pipeline"]
    PIPE["lib/ingestion/<br/>shared import pipeline"]
  end

  subgraph Cloud["Free-tier cloud services"]
    GEM["Gemini API<br/>embeddings + Flash"]
    DB[("Neon Postgres<br/>pgvector + full-text + RLS")]
    GROQ["Groq API<br/>fallback LLM"]
    GOOG["Google OAuth + Gmail API<br/>read-only"]
    RES["Resend<br/>sign-in emails"]
  end

  subgraph Local["Developer machine (never deployed)"]
    DATA["data/{company}/<br/>tenant.json, notes, emails"]
    ING["npm run ingest"]
    ADD["npm run user:add"]
    EVAL["npm run eval"]
  end

  UI --> AUTH
  UI --> CHAT
  UI --> TEAM
  UI --> CON
  UI -.->|"Google sign-in page"| GOOG
  GH -->|"auto-deploy, root dir: code"| CHAT
  AUTH -->|"send code"| RES
  AUTH -->|"codes, sessions"| DB
  CHAT --> ACC
  TEAM --> ACC
  CON --> ACC
  CHAT --> LIB
  LIB -->|"embed + generate"| GEM
  LIB -->|"scoped search"| DB
  LIB -.->|"only if Gemini fails"| GROQ
  TEAM -->|"branches, members"| DB
  CON <-->|"tokens, read email"| GOOG
  CON -->|"WhatsApp, Excel, Gmail documents"| PIPE

  DATA --> ING
  ING -->|"branches, demo users, documents"| PIPE
  PIPE <-->|"embed chunks"| GEM
  PIPE -->|"write documents + chunks"| DB
  ADD -->|"first owner of a company"| DB
  EVAL -.->|"runs the same pipeline"| LIB
```

| Part | Technology | Where it runs |
| --- | --- | --- |
| UI and API | Next.js 16 (App Router), React 19, TypeScript | Vercel |
| Database | Neon Postgres with pgvector | Neon (cloud) |
| Sign-in | Email code, sent with Resend; session cookie | Vercel + Resend (cloud) |
| Embeddings | `gemini-embedding-001`, 768 dimensions | Google AI (cloud) |
| Answers | Gemini Flash, Groq as fallback | Google AI / Groq (cloud) |
| Gmail connector | Google OAuth 2.0 (read-only) + Gmail API | Google (cloud) |
| Bulk ingestion, eval, `user:add` | Node scripts (tsx) | Developer machine |

## 2. Sign-in
<!-- section: sign-in | lib/auth/ -->

People sign in with a 6-digit code sent to their email. Only hashes are stored, so a
database leak reveals no code and no session.

<!-- caption: Email-code sign-in -->
```mermaid
sequenceDiagram
  autonumber
  actor U as Person
  participant L as Sign-in page
  participant API as /api/auth
  participant DB as Neon Postgres
  participant R as Resend

  U->>L: types a work email
  L->>API: POST request-code { email }
  API->>DB: fewer than 5 codes for this email in the last hour?
  API->>DB: save sha256(email + code), expires in 10 minutes
  alt the email belongs to a member of a company
    API->>R: send the code
    R-->>U: email with the code
  else unknown email
    API->>API: send nothing
  end
  API-->>L: the same answer either way
  U->>L: types the code
  L->>API: POST verify { email, code }
  API->>DB: latest unused, unexpired code with fewer than 5 tries
  alt the hash matches
    API->>DB: mark the code used, create a session (sha256 of a random token, 30 days)
    API-->>L: Set-Cookie session (HttpOnly, SameSite=Lax, Secure on HTTPS)
  else wrong code
    API->>DB: tries + 1
    API-->>L: 401, wrong or expired code
  end
  note over L,DB: Every later request: cookie, then session, then user, then memberships (read with withUser)
```

- Unknown emails get the same answer and the same rate limit, so the form does not reveal
  who has an account.
- Without `RESEND_API_KEY`, development prints the code in the server terminal. Production
  refuses to send codes instead.
- The signed-in pages live in `app/(app)/`. Their layout checks the session on the server
  and sends signed-out people to `/login`.

## 3. Answering a question
<!-- section: answering | POST /api/chat -->

One request to `POST /api/chat`. Everything between `BEGIN` and `COMMIT` sees only the
chosen company's rows, and only the branches the person may see.

<!-- caption: Request flow -->
```mermaid
sequenceDiagram
  autonumber
  actor A as Staff member
  participant UI as Ask page
  participant API as /api/chat
  participant G as Gemini
  participant DB as Neon Postgres
  participant Q as Groq

  A->>UI: types a question (company and branch picked in the header)
  UI->>API: { tenantId, siteId?, question } + session cookie
  API->>API: validate input (zod), session to user and memberships
  API->>API: access.ts viewScope(): member of this company? branch allowed? else 403
  API->>G: embed question (RETRIEVAL_QUERY)
  G-->>API: 768-number vector

  rect rgba(29, 92, 99, 0.12)
    note over API,DB: withScope(): one transaction for one company and its allowed branches
    API->>DB: BEGIN + set_config app.tenant_id, app.all_sites, app.site_ids
    API->>DB: vector search, top 20 (company + branch filter)
    API->>DB: keyword search, top 20 (company + branch filter)
    API->>API: Reciprocal Rank Fusion, keep best 8
    API->>DB: load the 8 chunks with title, type, author, date, branch
    API->>DB: COMMIT
  end

  API->>G: system rules + numbered sources (with branch) + question
  alt Gemini rate limited or failing, and GROQ_API_KEY set
    API->>Q: same prompt
    Q-->>API: JSON answer
  else normal case
    G-->>API: JSON { answer with [n], citations, confidence }
  end

  API->>API: map [n] to retrieved chunks, renumber, drop unknown numbers
  API->>API: no valid citation? reply "I don't know"
  API-->>UI: { answer, citations[], confidence }
  UI-->>A: answer with numbered source chips (type, branch, date)
```

Error replies: `400` bad input, `401` not signed in, `403` company or branch not allowed,
`429` free AI quota used up, `500` anything else (details only in the server log).

## 4. Ingestion
<!-- section: ingestion | lib/ingestion/pipeline.ts -->

Three entry points, one pipeline. Running any import again changes nothing unless the
content changed, so it never duplicates data and never wastes API calls. Every import has a
**target**: one branch, or the whole company (`importTarget()` in `lib/auth/access.ts`).

<!-- caption: Import pipeline -->
```mermaid
flowchart TD
  CLI(["npm run ingest<br/>data/{company}/ files"])
  UP(["Upload on the Sources page<br/>WhatsApp .txt/.zip, Excel .xlsx/.csv"])
  GS(["Gmail: Sync now<br/>up to 50 new emails per account"])

  CLI --> PCLI["ingest/parse.ts<br/>notes and emails,<br/>branch from front matter or Branch: header"]
  UP --> PUP["lib/uploads.ts + lib/sources/<br/>WhatsApp: one document per chat day<br/>Excel: one document per 40 rows"]
  GS --> PGM["lib/gmail-sync.ts + lib/sources/gmail.ts<br/>one document per email,<br/>quoted replies removed"]

  PCLI --> DOC
  PUP --> DOC
  PGM --> DOC
  DOC["SourceDocument list<br/>sourceKey, branch, title, type, author, date, text"]
  DOC --> PIPE["ingestDocuments(scope)<br/>lib/ingestion/pipeline.ts<br/>web imports: max 400 new chunks"]
  PIPE --> HASH{"Content hash changed?<br/>(hash includes the embedding model)"}
  HASH -- "no" --> SKIP["Skip: no API call"]
  HASH -- "yes" --> CHUNK["Split into chunks<br/>~500 tokens, ~50 overlap<br/>lib/ingestion/chunk.ts"]
  CHUNK --> EMB["Embed in batches of 100<br/>wait and retry on 429<br/>lib/gemini.ts"]
  EMB --> SAVE["One transaction in the narrowest scope<br/>that can write the target<br/>lib/ingestion/store.ts"]
  SAVE --> S1["Upsert changed documents,<br/>replace their chunks"]
  SAVE --> S2["Delete documents that are gone, only under<br/>the prefixes this import owns (notes/,<br/>whatsapp/chat-name/, spreadsheet/file-name/)<br/>and only in the target branch.<br/>Gmail sync only adds"]
```

A document's identity is its company, its branch (or whole company) and its source key, so
the same chat uploaded to two branches is stored twice and each copy updates on its own.

## 5. Connectors
<!-- section: connectors | Sources page -->

People add data on the **Sources** page. Gmail uses Google sign-in (read-only OAuth);
WhatsApp and Excel use file uploads, because WhatsApp has no official API to read chats.
All three produce the same documents and go through the import pipeline above.
Setup and limits: [connectors.md](connectors.md).

Connecting Gmail and the first sync:

<!-- caption: Gmail connection -->
```mermaid
sequenceDiagram
  autonumber
  actor U as Signed-in person
  participant P as Sources page
  participant S as /api/connectors/gmail
  participant G as Google
  participant DB as Neon Postgres

  U->>P: Connect with Google (optional Gmail filter)
  P->>S: GET start?tenantId&siteId&query
  S->>S: session to user, importTarget(): where will the email go?
  S-->>U: httpOnly cookie with a random nonce, user, company and branch (10 min),<br/>redirect to Google with state = nonce
  U->>G: sign in, allow read-only Gmail access
  G-->>S: GET callback?code&state
  S->>S: state equals the cookie nonce? same user, still allowed? otherwise stop
  S->>G: exchange code for a refresh token, read account email
  S->>DB: withScope: save connection for that company and branch,<br/>token encrypted with AES-256-GCM
  S-->>P: redirect to /sources?connected=account

  P->>S: POST sync (also the Sync now button)
  S->>DB: withScope: load the connections this person may change
  S->>G: new access token, list new message ids, read messages
  alt token revoked or expired
    S->>DB: delete the connection
    S-->>P: "access expired, connect again"
  else normal case
    S->>S: messages to documents in the connection's branch, then ingestDocuments()
    S->>DB: save chunks, mark synced
    S-->>P: imported, unchanged, chunks
  end
```

Security points:

- The `state` check stops a forged callback from attaching someone else's Gmail account.
- Only the encrypted refresh token is stored. `TOKEN_ENCRYPTION_KEY` lives in environment
  variables, never in the database.
- `connections` has `tenant_id`, `site_id` and the same row-level security as documents. A
  branch manager can see a whole-company account, but only an owner can disconnect it.
- **Disconnect** deletes the token and revokes it at Google; imported emails stay.

## 6. Data model
<!-- section: data-model | db/schema.sql -->

Every company-owned table carries `tenant_id`. Rows that belong to a branch also carry
`site_id`; `NULL` means the whole company. Composite foreign keys make it impossible for a
chunk, a branch link or a document to point into another company.

<!-- caption: Tables and relations -->
```mermaid
erDiagram
  tenants ||--o{ sites : has
  tenants ||--o{ memberships : has
  users ||--o{ memberships : "belongs to"
  memberships ||--o{ membership_sites : "limited to"
  sites ||--o{ membership_sites : "seen by"
  tenants ||--o{ documents : owns
  sites |o--o{ documents : "branch of"
  documents ||--|{ chunks : "split into"
  tenants ||--o{ connections : owns
  users ||--o{ sessions : has

  tenants {
    text id PK "e.g. pharmacy-a"
    text name
  }
  sites {
    text tenant_id PK
    text id PK "slug, e.g. mirpur"
    text name
  }
  users {
    int id PK
    text email "unique, lower case"
    text name
  }
  memberships {
    text tenant_id PK
    int user_id PK
    text role "owner, area_manager, branch_manager"
  }
  membership_sites {
    text tenant_id PK
    int user_id PK
    text site_id PK
  }
  documents {
    int id PK
    text tenant_id FK
    text site_id FK "NULL: whole company"
    text source_key "unique per company and branch"
    text title
    text source_type "note, email, chat, spreadsheet"
    text author
    date source_date
    text raw_text
    text content_hash "skip unchanged files"
  }
  chunks {
    int id PK
    int document_id FK "with tenant_id, to documents"
    text tenant_id FK
    int chunk_index
    text content
    vector_768 embedding "HNSW cosine index"
    tsvector tsv "generated, GIN index"
  }
  connections {
    int id PK
    text tenant_id FK
    text site_id FK "NULL: whole company"
    text provider "gmail"
    text account
    text query "optional Gmail filter"
    text refresh_token_encrypted "AES-256-GCM"
    timestamptz last_synced_at
  }
  login_codes {
    int id PK
    text email
    text code_hash "sha256 of email and code"
    int attempts
    timestamptz expires_at
    timestamptz used_at
  }
  sessions {
    text token_hash PK "sha256 of the cookie token"
    int user_id FK
    timestamptz expires_at
  }
```

`users`, `login_codes` and `sessions` hold no company data and have no row-level security.
Schema file: `db/schema.sql`. It is safe to run more than once (`npm run db:setup`), and it
upgrades databases made by older versions.

## 7. Company and branch isolation
<!-- section: isolation | two locks -->

Two independent locks. Either one alone would block a leak, so a bug in one is still caught
by the other.

<!-- caption: Two locks on every query -->
```mermaid
flowchart TB
  REQ["Request: company pharmacy-a,<br/>branch picker: Mirpur"] --> ACC["access.ts<br/>member of pharmacy-a? Mirpur allowed?<br/>no: 403"]
  ACC --> TX["withScope()<br/>BEGIN<br/>app.tenant_id = pharmacy-a<br/>app.all_sites = off<br/>app.site_ids = mirpur"]
  TX --> L1["Lock 1: application, scopeSql()<br/>tenant_id = $1 AND (site_id IS NULL<br/>OR all branches OR site_id in the list)"]
  L1 --> L2["Lock 2: database, row-level security<br/>read: app_can_read(tenant, site)<br/>write: app_can_write(tenant, site)<br/>FORCE: applies to the table owner too"]
  L2 --> ROWS[("Mirpur rows and<br/>whole-company rows")]
  NOSET["Query with no scope set"] --> L2
  L2 -.->|"settings are empty"| NONE["No rows at all"]
```

| Row belongs to | Who can read it | Who can add, change or delete it |
| --- | --- | --- |
| The whole company (`site_id` NULL) | Everyone in the company | Owners only (`app.all_sites` on) |
| One branch | Owners, and managers who have that branch | The same people |
| Chunks | Whoever can read their document | Whoever can change their document |
| Branches, members | Owners; a person always reads their own memberships | Owners only |

Rules that keep this true:

- The app connects as `app_user`, a role that is not a superuser and has no `BYPASSRLS`
  (Neon's default role has it). `npm run db:setup` and `npm run test:db` both check this.
- `set_config(..., true)` lasts for one transaction only, so a pooled connection never
  carries one person's scope into the next request.
- Branch ids are slugs, so they can never contain the comma that separates `app.site_ids`.
- `npm run test:db` proves it with a real database. Nine kinds of user (owners, managers, a
  forged scope, an unknown company) are checked against six planted facts, through
  row-level security alone and through the app's search. Write rules and the sign-in flow
  are tested too.

## 8. Citation safety
<!-- section: citations | lib/citations.ts -->

The model never writes a title, a date or a branch. It only refers to sources by number.

<!-- caption: From model output to citations -->
```mermaid
flowchart TB
  R["8 retrieved chunks<br/>numbered [1] to [8]"] --> M["Model answer<br/>'Open from 9am [6]. Earlier note said 8am [2].'"]
  M --> K1["Drop numbers that<br/>match no chunk"]
  K1 --> K2["Renumber in order<br/>of use: [1], [2]"]
  K2 --> K5{"Any valid<br/>citation left?"}
  K5 -- "no" --> IDK["I don't know based on<br/>the available sources."]
  K5 -- "yes" --> K3["Build each citation from its chunk:<br/>title, type, author, branch, date, snippet,<br/>'may be outdated' if over 12 months"]
  K3 --> OUT["Answer + citation chips"]
```

## 9. Code map
<!-- section: code-map | Modules -->

<!-- caption: Modules and their dependencies -->
```mermaid
flowchart TD
  subgraph app["app/ and components/ (UI and HTTP)"]
    LOGIN["app/login/<br/>components/LoginForm.tsx"]
    GUARD["app/(app)/layout.tsx<br/>signed-in guard"]
    PAGE["app/(app)/page.tsx<br/>Ask"] --> CARD["components/AnswerCard.tsx"]
    SRCP["app/(app)/sources/page.tsx"] --> SCARDS["components/sources/<br/>GmailCard, UploadCard"]
    TEAMP["app/(app)/team/page.tsx"]
    HEAD["components/AppHeader.tsx<br/>useAccess.ts: company and branch pickers"]
    RAUTH["app/api/auth/<br/>request-code, verify, logout"]
    RME["app/api/me"]
    RCHAT["app/api/chat"]
    RTEAM["app/api/team/<br/>members, sites"]
    RCON["app/api/connectors/<br/>upload, gmail/start, callback,<br/>sync, disconnect"]
  end

  subgraph lib["lib/ (server logic)"]
    AUTHF["auth/<br/>access (pure rules), sessions,<br/>tokens, email, current"]
    TEAMF["team.ts<br/>members and branches"]
    ANS["answer.ts<br/>the pipeline"]
    RET["retrieval.ts<br/>hybrid search + RRF"]
    PRM["prompt.ts"]
    CIT["citations.ts"]
    LLM["llm.ts<br/>Gemini, then Groq"]
    GEMF["gemini.ts + groq.ts"]
    HTTP["http.ts<br/>requests, timeouts, 429"]
    DBF["db.ts<br/>pool, withScope, withUser, scopeSql"]
    PIPEF["ingestion/<br/>pipeline, chunk, store"]
    SRCF["sources/<br/>gmail, whatsapp, spreadsheet parsers"]
    UPF["uploads.ts"]
    GSYNC["gmail-sync.ts"]
    GOOGF["google.ts<br/>OAuth + Gmail API"]
    CONNF["connections.ts + crypto.ts<br/>encrypted tokens"]
  end

  subgraph scripts["Scripts (local only)"]
    INGF["ingest/"]
    EVALF["eval/"]
    SETUP["db/setup.ts, db/add-user.ts"]
  end

  LOGIN --> RAUTH
  GUARD --> AUTHF
  HEAD --> RME
  RAUTH --> AUTHF
  RME --> AUTHF
  RCHAT --> AUTHF
  RTEAM --> AUTHF
  RCON --> AUTHF
  RTEAM --> TEAMF
  RCHAT --> ANS
  ANS --> RET
  ANS --> PRM
  ANS --> LLM
  ANS --> CIT
  ANS --> GEMF
  LLM --> GEMF
  GEMF --> HTTP
  RET --> DBF
  AUTHF --> DBF
  TEAMF --> DBF
  RCON --> UPF
  RCON --> GSYNC
  RCON --> GOOGF
  RCON --> CONNF
  RCON --> PIPEF
  UPF --> SRCF
  GSYNC --> GOOGF
  GSYNC --> CONNF
  GSYNC --> SRCF
  GSYNC --> PIPEF
  GOOGF --> HTTP
  CONNF --> DBF
  PIPEF --> GEMF
  PIPEF --> DBF
  INGF --> PIPEF
  INGF --> TEAMF
  EVALF --> ANS
  SETUP --> DBF
  SETUP --> TEAMF
```

`config.ts` and `types.ts` are used almost everywhere and are left out of the picture.
Pure logic (access rules, parsing, chunking, fusion, prompts, citations, scoring) has no
I/O, so it is covered by fast unit tests in `tests/`. Database tests are in `tests/db/`.

## 10. Known limits (demo scope)
<!-- section: limits | demo scope -->

| Limit | Why it is acceptable now | Later |
| --- | --- | --- |
| Vercel Hobby is non-commercial | Demo only | Paid plan from the pilot on |
| Free-tier AI rate limits | Groq fallback, eval waits between questions | Paid API keys, answer cache |
| Neon free database sleeps when idle | Warm it up before a demo | Paid plan |
| Resend's test sender only reaches the account owner | Enough for building and a demo | Verified domain for real users |
| No invitation email | The owner tells the person to sign in | Invitation email |
| Memberships are read on every request | Small teams | Short cache |
| Gmail in Google's Testing mode | Up to 100 test users; sign-in expires after 7 days | Google verification and security assessment |
| No live WhatsApp sync | WhatsApp has no official API to read chats; export and upload | WhatsApp Business API for a business number |
| Manual Gmail sync, 50 emails at a time | Fits Vercel's 60 s limit and the Gemini free tier | Scheduled sync with a queue |
| Uploads up to 4 MB | Vercel request size limit | Direct upload to storage, background import |
