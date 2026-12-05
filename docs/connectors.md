# Connectors: Gmail, WhatsApp, Excel

Companies add their own knowledge on the **Sources** page (`/sources`). Every connector turns
its data into the same documents and sends them through the same pipeline as `npm run ingest`:
chunk, embed with Gemini, store in Postgres for one company, and for one branch or the whole
company.

| Connector | How people connect | What becomes a document | Updating |
| --- | --- | --- | --- |
| Gmail | **Connect with Google** button (OAuth sign-in, read-only) | One email (new text only, quoted replies removed) | **Sync now** adds new email |
| WhatsApp | Upload the chat export (.txt or .zip) | One chat day | Upload the same chat again |
| Excel / CSV | Upload a .xlsx or .csv file | 40 rows of one sheet | Upload a file with the same name again |

### Where new data goes

The Sources page says it in one line: *"New data goes to …"*. The rule
(`importTarget()` in `code/lib/auth/access.ts`):

| Who | Branch picker in the header | Data goes to |
| --- | --- | --- |
| Owner | All branches | The whole company: every member can read it |
| Owner | One branch | That branch |
| Branch manager | (one branch only) | Their branch |
| Area manager | One of their branches | That branch |
| Area manager | All their branches | Nothing: they must choose one branch first |

Only people who can see that branch can read the data. Imported data uses the same two
locks as the rest of the app (the query filter and row-level security). A Gmail connection
belongs to the branch (or the whole company) that was selected when it was made, and every
later sync imports into the same place. Only an owner can disconnect a whole-company
account.

## Gmail setup (about 15 minutes, free)

Gmail needs a Google Cloud project so people can sign in with Google.

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project.
2. **APIs & Services → Library**: enable the **Gmail API**.
3. **Google Auth Platform → Branding** (the OAuth consent screen): set an app name and a
   support email.
4. **Audience**:
   - Choose **External** (or **Internal** if every user is in your own Google Workspace).
   - Leave the app in **Testing**.
   - Add each Gmail address that will connect as a **test user** (up to 100).
5. **Data access**: add the scope `https://www.googleapis.com/auth/gmail.readonly`.
6. **Clients → Create client → Web application**. Add these **Authorized redirect URIs**:

   ```text
   http://localhost:3000/api/connectors/gmail/callback
   https://<your-vercel-domain>/api/connectors/gmail/callback
   ```

7. Copy the client ID and secret into `code/.env` (and into Vercel's environment variables):

   ```text
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   TOKEN_ENCRYPTION_KEY=...
   ```

   Create `TOKEN_ENCRYPTION_KEY` once with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   Never change this key after accounts are connected: saved tokens can no longer be read,
   and every account has to connect again.
8. Run `npm run db:setup` again. It adds the `connections` table and is safe to re-run.

Until the three variables are set, the Gmail card shows "Gmail is not set up yet" and the
other connectors still work.

### What happens when someone connects

1. **Connect with Google** goes to `/api/connectors/gmail/start`. The app sets a short-lived
   cookie with a random value (CSRF protection) and sends the user to Google.
2. The user signs in and allows **read-only** access.
3. Google redirects to `/api/connectors/gmail/callback`. The app checks the random value,
   checks that the same signed-in person still has access to that company and branch,
   exchanges the code for a refresh token, encrypts it with AES-256-GCM, and saves it in
   `connections` for that company and branch.
4. The Sources page runs the first sync. It imports up to 50 emails from the last 30 days.
   Each later **Sync now** imports email received since the last sync.
5. Spam, trash, promotions and social mail are skipped. The optional filter (Gmail search,
   for example `label:suppliers`) narrows it further.
6. **Disconnect** deletes the saved token and revokes it at Google. Emails already imported
   stay searchable.

### Limits to know before going live

- `gmail.readonly` is a **restricted** Google scope. Testing mode is fine for this demo
  (up to 100 test users), but in Testing mode Google **expires the sign-in after 7 days**.
  The app then shows "access expired" and the user connects again.
- Opening the app to everyone needs Google's app verification and a yearly security
  assessment for restricted scopes. That costs money, so it is out of scope for this
  $0 demo.
- Sync is manual (the **Sync now** button). Scheduled sync would need a cron job.
- Up to 50 emails are read per sync to stay within the Vercel 60-second limit and the Gemini
  free tier. Press **Sync now** again to continue.

## WhatsApp

WhatsApp has **no official API to read a person's chats**. The WhatsApp Business API only
covers messages sent to a business number. Tools that log in to WhatsApp Web with a QR code
are unofficial, break WhatsApp's terms and can get the number banned. So this demo uses
WhatsApp's own **Export chat** feature.

1. On the phone, open the chat.
   - Android: ⋮ → More → Export chat.
   - iPhone: tap the chat name → Export chat.
2. Choose **Without media**, then save or email the file to yourself.
3. On the Sources page, upload the `.txt` file or the `.zip` from the WhatsApp card.

Notes:

- Android and iPhone formats are both read: day or month first, 12- or 24-hour clock.
- Messages are grouped into one document per day, so a citation points to a chat day.
- System lines ("Messages are end-to-end encrypted", someone joined) and media placeholders
  are skipped.
- Uploading the same chat again replaces it: changed days are re-embedded, unchanged days
  are skipped. The chat name comes from the file name ("WhatsApp Chat with Delta Demo
  Distributors.txt" becomes "Delta Demo Distributors").
- The same chat uploaded to two branches is stored twice, once per branch.

## Excel and CSV

1. The first row of each sheet must hold the column names.
2. Upload a `.xlsx` or `.csv` file (old `.xls` files must be saved as `.xlsx` first).
3. Every sheet is imported. Each block of 40 rows becomes one document, written as
   `Row 5: Supplier: Nova Demo Pharma; Contact: Shirin Akter; ...` so citations point to
   real row numbers.
4. Uploading a file with the same name again replaces its old rows.

Good for lists and notes (supplier contacts, minimum stock). Do not rely on it for totals or
counts: the assistant reads a few matching blocks, not the whole sheet.

## Limits for all uploads

| Limit | Value | Where |
| --- | --- | --- |
| File size | 4 MB (Vercel's request limit is 4.5 MB) | `IMPORT_LIMITS` in `code/lib/config.ts` |
| New chunks per upload or sync | 400 | same |
| Emails per sync | 50, first sync covers 30 days | same |

A bigger file returns a clear error. Split it, or load it locally with `npm run ingest`.

## Try it with the sample files

`code/samples/` has two fake files for MediDemo Pharmacy:

- `WhatsApp Chat with Delta Demo Distributors.txt`: three days of chat with the supplier
  (2026-12-02 to 2026-12-04).
- `MediDemo supplier contacts.xlsx`: sheets *Suppliers* and *Minimum stock*.

1. Sign in as `mirpur@medidemo.example` and upload the WhatsApp file. It goes to Mirpur.
   Ask *"When will Delta collect the recalled amoxicillin?"*: Sunday 13 December, citing
   the chat day 2026-12-04.
2. Sign in as `uttara@medidemo.example` and ask the same question: Uttara cannot see the
   Mirpur chat, so the answer does not use it.
3. Sign in as `owner@medidemo.example`, keep **All branches**, and upload the Excel file.
   It goes to the whole company. Ask *"Who is our contact at Nova Demo Pharma?"*:
   Shirin Akter, citing the sheet rows. Every branch manager can now ask it too.
4. Sign in as `owner@caretest.example` and ask the same question: "I don't know".

## Code map

| File | Job |
| --- | --- |
| `app/(app)/sources/page.tsx`, `components/sources/` | Sources page, Gmail card, upload cards |
| `lib/auth/access.ts` | Where data goes (`importTarget`, `exactTarget`) |
| `app/api/connectors/` | Status, upload, and Gmail start, callback, sync, disconnect routes |
| `lib/sources/gmail.ts`, `whatsapp.ts`, `spreadsheet.ts` | Pure parsers: source data to documents (unit tested) |
| `lib/google.ts` | Google OAuth and Gmail API calls |
| `lib/connections.ts`, `lib/crypto.ts` | Saved Gmail connections, token encryption |
| `lib/gmail-sync.ts`, `lib/uploads.ts` | Run a sync, read an upload |
| `lib/ingestion/pipeline.ts` | Shared pipeline: skip unchanged, chunk, embed, store |

### Adding another connector

1. Write a pure parser in `lib/sources/` that returns `SourceDocument[]` with a stable
   `sourceKey` (for example `notion/<page-id>`).
2. In the route, get the person with `requireMembership()` and the target with
   `importTarget()`. Set `siteId: target.siteId` on every document, then call
   `ingestDocuments(target.scope, documents, { replacePrefixes, replaceInSite: target.siteId })`.
3. Add the source type to `SOURCE_TYPES` (`lib/types.ts`) and to the
   `documents_source_type_check` constraint in `db/schema.sql`.
4. Add tests in `tests/`, and update this file and both architecture files.
