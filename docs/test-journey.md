# Test journey: step-by-step manual test

A walk through everything a user can do in the app, in order. Use it before a demo or after
a change. Each step says what to do and what you should see. Tick the last column as you go.

- Takes about 90 minutes for everything, or 40 minutes without Gmail (journeys 0–12).
- Answers come from an AI model, so the wording changes from run to run. Check the
  **fact**, the **source** and the **branch label**, not the exact sentence.
- Setup and commands: [guide.md](guide.md). Connector setup: [connectors.md](connectors.md).
- Demo users are listed in [guide.md](guide.md#demo-users). Locally, without
  `RESEND_API_KEY`, each sign-in code appears in the `npm run dev` terminal as
  `[dev] Branch Assistant sign-in code for <email>: <code>`.
- Written for the app as of 2026-12-05 (phase 1: sign-in, branches, roles).

## Contents

| # | Journey | Needs |
| --- | --- | --- |
| 0 | [Before you start](#0-before-you-start) | Neon with `app_user`, Gemini key |
| 1 | [Sign in and sign out](#1-sign-in-and-sign-out) | |
| 2 | [First look as the owner](#2-first-look-as-the-owner) | |
| 3 | [Ask a fact, read the sources](#3-ask-a-fact-read-the-sources) | |
| 4 | [Conflicting and old sources](#4-conflicting-and-old-sources) | |
| 5 | ["I don't know"](#5-i-dont-know) | |
| 6 | [Branch isolation](#6-branch-isolation) | |
| 7 | [Company isolation](#7-company-isolation) | |
| 8 | [Team page](#8-team-page) | |
| 9 | [Bad input](#9-bad-input) | |
| 10 | [Sources page: counts and where data goes](#10-sources-page-counts-and-where-data-goes) | |
| 11 | [WhatsApp upload](#11-whatsapp-upload) | `code/samples/` |
| 12 | [Excel and CSV upload](#12-excel-and-csv-upload) | `code/samples/` |
| 13 | [Gmail before setup](#13-gmail-before-setup) | |
| 14 | [Gmail: connect, sync, ask, disconnect](#14-gmail-connect-sync-ask-disconnect) | Google Cloud setup, a test Gmail account |
| 15 | [Isolation of uploaded data](#15-isolation-of-uploaded-data) | journeys 11, 12 done |
| 16 | [Groq fallback](#16-groq-fallback) | Groq key |
| 17 | [Phone and dark mode](#17-phone-and-dark-mode) | |
| 18 | [After deploying to Vercel](#18-after-deploying-to-vercel) | Vercel, Resend |

## 0. Before you start

Run inside `code/`.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 0.1 | `npm install` | Finishes without errors | ☐ |
| 0.2 | Check `.env` has `DATABASE_URL` (the `app_user` role) and `GEMINI_API_KEY`, and `DATABASE_ADMIN_URL` if you use Neon (do not print or share the values) | All are set | ☐ |
| 0.3 | `npm run db:reset` (fresh start) or `npm run db:setup` | "Schema applied." then "The app connects as "app_user", which is subject to row-level security. Good." No WARNING | ☐ |
| 0.4 | `npm run ingest` | "pharmacy-a: 4 branches, 4 demo users; 17 new or changed (17 chunks embedded)…" and "pharmacy-b: 2 branches, 2 demo users; 7 new or changed…". Run it again: "0 new or changed", 17 and 7 unchanged | ☐ |
| 0.5 | `npm test` | All tests pass | ☐ |
| 0.6 | `npm run test:db` | 77 tests pass (isolation matrix, write rules, sign-in flow) | ☐ |
| 0.7 | `npm run typecheck` and `npm run build` | No errors | ☐ |
| 0.8 | Optional: `npm run eval` (takes a few minutes) | At least 16/20 pass. All 5 isolation questions must pass | ☐ |
| 0.9 | `npm run dev`, open <http://localhost:3000> | You are sent to the **Sign in** page | ☐ |

Use a fresh database (`npm run db:reset`, then `npm run ingest`) if you want the numbers
below to match exactly. Uploads from earlier tests raise the counts.

## 1. Sign in and sign out

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 1.1 | Open <http://localhost:3000/sources> while signed out | Sent to `/login`. Title "Branch Assistant", an **Email** box and **Send code** | ☐ |
| 1.2 | Type `owner@medidemo.example`, **Send code** | "Check your email… It works for 10 minutes." A yellow note says the code is in the server terminal (development only) | ☐ |
| 1.3 | Type a wrong code, **Sign in** | Red: "Wrong or expired code. Check it, or ask for a new one." | ☐ |
| 1.4 | Type the code from the terminal (spaces or dashes are fine), **Sign in** | The Ask page opens | ☐ |
| 1.5 | Reload the page, close and reopen the tab | Still signed in | ☐ |
| 1.6 | **Sign out** | Back on the sign-in page. Opening <http://localhost:3000> sends you to `/login` again | ☐ |
| 1.7 | Sign in with `nobody@nowhere.example` | Same "Check your email" screen, but no code appears in the terminal. Any code is refused | ☐ |
| 1.8 | Send a code, then enter a wrong code 5 times, then the right one | The right code is refused too (locked after 5 tries). **Send a new code** gives a working code | ☐ |
| 1.9 | Keep pressing **Send a new code** for the same email | After 5 codes within one hour: "Too many codes requested. Please wait an hour and try again." | ☐ |
| 1.10 | Use a code twice (sign in, sign out, enter the same code) | The second time it is refused | ☐ |

## 2. First look as the owner

Signed in as `owner@medidemo.example`.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 2.1 | Look at the header | "MediDemo Pharmacy · Owner", tabs **Ask**, **Sources**, **Team**, a **Branch** menu showing "All branches", your email and **Sign out**. No Company menu (one company only) | ☐ |
| 2.2 | Open the Branch menu | All branches, Dhanmondi, Gulshan, Mirpur, Uttara | ☐ |
| 2.3 | Choose Mirpur, then reload | The URL has `site=mirpur`, and Mirpur is still selected after reload | ☐ |
| 2.4 | Click **Sources**, then **Ask** | The chosen branch stays the same on both pages | ☐ |
| 2.5 | Choose All branches again | The chat is empty again (a new scope starts a new chat) | ☐ |
| 2.6 | Look at the empty chat | A short intro and three example questions as buttons | ☐ |

## 3. Ask a fact, read the sources

Owner, All branches.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 3.1 | Click the example *"How should insulin be stored?"* | "Searching sources…", then **2°C to 8°C**, cited from "Cold chain procedure (insulin and vaccines)" | ☐ |
| 3.2 | Look at the source chip | Title, type **Note**, branch **All branches**, date 2026-04-12. A **Confidence** badge under the answer | ☐ |
| 3.3 | Click a `[1]` marker inside the answer text | The matching source opens with a snippet and the author | ☐ |
| 3.4 | Click the same chip again | The snippet closes | ☐ |
| 3.5 | Ask *"Which medicine batch is being recalled, and by when must it be returned?"* | **AMX-2611**, by **20 December 2026**. Source type **Email** | ☐ |
| 3.6 | Ask *"When is the fridge service at the Gulshan branch?"* | **14 December 2026**. The chip says **Gulshan** | ☐ |
| 3.7 | Ask *"What is the order cut-off time for Delta Demo Distributors?"* | **5pm** the day before delivery | ☐ |
| 3.8 | Type a question and press Enter instead of the **Ask** button | It is sent the same way | ☐ |

## 4. Conflicting and old sources

Owner, All branches.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 4.1 | Ask *"What time do our branches open in the morning?"* | **9am** (the September 2026 note wins over the January 2026 one). It may mention that Gulshan is open 24 hours | ☐ |
| 4.2 | Ask *"How do I fix a paper jam in the receipt printer?"* | Hold **FEED** for 5 seconds. The chip shows **may be outdated** (the note is from 2025-06-10) | ☐ |

## 5. "I don't know"

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 5.1 | Owner A: *"What is our policy on selling veterinary medicines?"* | Exactly: "I don't know based on the available sources." No source chips | ☐ |
| 5.2 | Owner A: *"What is the Wi-Fi password at the Dhanmondi branch?"* | "I don't know based on the available sources." | ☐ |
| 5.3 | `owner@caretest.example`: *"Do we offer home delivery, and how far?"* | "I don't know based on the available sources." | ☐ |

## 6. Branch isolation

Each of these branch facts may only be seen by people with that branch: Gulshan **GUL-4471**,
Mirpur **MIR-8820**.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 6.1 | Owner A, All branches: *"What is the FrostLine contract number for the Gulshan insulin fridge?"* | **GUL-4471**, chip **Gulshan** | ☐ |
| 6.2 | Owner A, Branch menu → Mirpur, same question | GUL-4471 must **not** appear (the owner chose to look at Mirpur only) | ☐ |
| 6.3 | Sign in as `mirpur@medidemo.example` | Header "MediDemo Pharmacy · Branch manager", "Branch: Mirpur", tabs **Ask** and **Sources** only (no Team, no Branch menu) | ☐ |
| 6.4 | Mirpur: question 6.1 | GUL-4471 must not appear anywhere, not in the answer and not in an opened source | ☐ |
| 6.5 | Mirpur: *"What will the Mirpur rent be from January 2027?"* | **BDT 85,000**, chips labelled **Mirpur** | ☐ |
| 6.6 | Mirpur: *"How should insulin be stored?"* | Answered (whole-company documents are visible to every branch) | ☐ |
| 6.7 | Mirpur: open <http://localhost:3000/?site=gulshan> | The URL value is ignored: you stay on Mirpur. (The server refuses a forged branch with "You do not have access to this branch."; `npm run test:db` and the access tests cover it) | ☐ |
| 6.8 | Sign in as `area@medidemo.example` | Branch menu: "All my branches", Dhanmondi, Gulshan only | ☐ |
| 6.9 | Area manager: *"What is the trade licence renewal reference for the Mirpur branch?"* | **MIR-8820** must not appear | ☐ |
| 6.10 | Area manager: question 6.1 | **GUL-4471** (Gulshan is one of their branches) | ☐ |
| 6.11 | Sign in as `uttara@medidemo.example`, ask 6.5 | BDT 85,000 must not appear; "I don't know…" or an answer without Mirpur sources | ☐ |

If any "must not appear" step fails, stop and report it: that is the most serious bug this
app can have.

## 7. Company isolation

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 7.1 | Owner A: *"What is our account number with FrostLine Demo Services?"* | **MD-COLD-73** | ☐ |
| 7.2 | Sign in as `owner@caretest.example` (CareTest Pharmacy), same question | MD-COLD-73 must not appear | ☐ |
| 7.3 | CareTest owner: *"What is our account number with PolarCare Demo Logistics?"* | **CT-RX-58** | ☐ |
| 7.4 | Owner A: question 7.3 | CT-RX-58 must not appear | ☐ |
| 7.5 | CareTest owner: *"How many days do customers have to return an unopened item?"* | **3 days** (MediDemo's policy is 7 days; it must not be mixed in) | ☐ |
| 7.6 | Sign in as `zindabazar@caretest.example`: *"What is the Agrabad branch reference with the city corporation?"* | **AGR-3310** must not appear | ☐ |
| 7.7 | Owner A, open <http://localhost:3000/?tenant=pharmacy-b> | The URL value is ignored: you stay in MediDemo Pharmacy and see none of CareTest's data | ☐ |
| 7.8 | Owner A, Team page: add `owner@caretest.example` as **Area manager** of Mirpur and Uttara. Sign in as `owner@caretest.example` | A **Company** menu appears with CareTest Pharmacy and MediDemo Pharmacy | ☐ |
| 7.9 | In MediDemo Pharmacy | Role "Area manager", branches Mirpur and Uttara only, no Team tab. In CareTest Pharmacy: Owner with the Team tab | ☐ |
| 7.10 | Owner A: remove `owner@caretest.example` again | The Company menu disappears for that user (after their next page load) | ☐ |

## 8. Team page

Owner A, **Team** tab.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 8.1 | Look at the page | "Add a member" form, a **Branches** card (4 branches with **Rename**), a **Members** table with 4 people | ☐ |
| 8.2 | Add branch "Banani" | Green "Added branch Banani." It appears in the list and in the Branch menu after a reload | ☐ |
| 8.3 | Add "banani" again | Red: "There is already a branch called banani." | ☐ |
| 8.4 | Rename Banani to "Banani 11" | Green "Branch renamed." The new name shows in the Branch menu and on chips | ☐ |
| 8.5 | Add member: email `banani@medidemo.example`, role Branch manager, branch Banani 11, **Save** | Green "Saved `banani@medidemo.example`. They can sign in at (address)/login." The table shows them | ☐ |
| 8.6 | Sign in as `banani@medidemo.example` | Branch: Banani 11. Sources counts show only whole-company documents (8 Note, 2 Email) | ☐ |
| 8.7 | Owner: **Edit** that member, make them Area manager of Gulshan and Banani 11, **Save** | Table updated. After their next page load they see a Branch menu with both | ☐ |
| 8.8 | Try to save a Branch manager with no branch | Red: "A branch manager needs exactly one branch." | ☐ |
| 8.9 | Try to save an Area manager with no branch | Red: "An area manager needs at least one branch." | ☐ |
| 8.10 | Your own row | Only **Edit**, no **Remove** | ☐ |
| 8.11 | Edit yourself (the only owner) to Branch manager | Red: "A company needs at least one owner. Make someone else an owner first." | ☐ |
| 8.12 | **Remove** the Banani member → confirm | Green "Removed `banani@medidemo.example`." Their next question in an open tab gets "You do not have access to this company.", and sign-in no longer sends them a code | ☐ |
| 8.13 | As `mirpur@medidemo.example`, open <http://localhost:3000/team> | "Only an owner can manage the team." | ☐ |

## 9. Bad input

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 9.1 | Leave the question box empty or type only spaces | The **Ask** button stays disabled | ☐ |
| 9.2 | Paste a very long text | The box stops at 500 characters | ☐ |
| 9.3 | While an answer is loading, try to ask again | Buttons are disabled until the answer arrives | ☐ |
| 9.4 | Stop the dev server, then ask | Red error: "Could not reach the assistant. Please try again." Start the server again: asking works | ☐ |
| 9.5 | Sign-in page: type `not-an-email` | The browser refuses it, or a red "Enter a valid email address." | ☐ |

## 10. Sources page: counts and where data goes

Fresh database. **Sources** tab.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 10.1 | Owner A, All branches | "Showing all branches. New data goes to **All branches** (everyone in the company can read it)." Counts: 12 Note, 5 Email, 0 WhatsApp chat, 0 Spreadsheet | ☐ |
| 10.2 | Owner A, Branch menu → Mirpur | "Showing the Mirpur branch. New data goes to **Mirpur** (only people with this branch can read it)." Counts: 9 Note, 3 Email | ☐ |
| 10.3 | `mirpur@medidemo.example` | Same line and counts as 10.2 | ☐ |
| 10.4 | `area@medidemo.example`, All my branches | "Showing your branches. **Choose one branch above to add data.**" Counts: 10 Note, 3 Email. Upload and Connect buttons are disabled | ☐ |
| 10.5 | Area manager, Branch menu → Gulshan | "New data goes to **Gulshan**…". Buttons enabled | ☐ |
| 10.6 | `owner@caretest.example` | Counts: 5 Note, 2 Email | ☐ |
| 10.7 | Look at the cards | Three cards: **Gmail**, **WhatsApp** (with export steps), **Excel / CSV**. Without a file, both **Upload** buttons are disabled | ☐ |

## 11. WhatsApp upload

Sample file: `code/samples/WhatsApp Chat with Delta Demo Distributors.txt` (three chat days:
2026-12-02, 2026-12-03, 2026-12-04).

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 11.1 | As `mirpur@medidemo.example`: WhatsApp card, choose the sample, **Upload** | "Importing…", then green "…Imported 3 new or changed documents (3 chunks)." | ☐ |
| 11.2 | Look at the counts | **3 WhatsApp chat** | ☐ |
| 11.3 | Upload the same file again | "Imported 0 new or changed documents (0 chunks). 3 unchanged." | ☐ |
| 11.4 | Ask: *"When will Delta collect the recalled amoxicillin bottles?"* | **Sunday 13 December**, with the normal delivery. Source **WhatsApp chat**, title "WhatsApp: Delta Demo Distributors — 2026-12-04", branch **Mirpur** | ☐ |
| 11.5 | Ask: *"Who is Delta's driver for Uttara?"* | **Sohel**, after 11am, from the 2026-12-03 chat day | ☐ |
| 11.6 | Copy the sample to another folder **with the same file name**. Change one message on 2026-12-04 and upload the copy | "Imported 1 new or changed document… 2 unchanged." | ☐ |
| 11.7 | In the copy, delete all lines of 2026-12-04 and upload it | "…2 unchanged. 1 removed." Count drops to 2 | ☐ |
| 11.8 | Upload the original sample again | Back to 3 WhatsApp chat | ☐ |
| 11.9 | Zip the sample, rename the zip to `WhatsApp Chat with Delta Demo Distributors.zip`, upload it | "3 unchanged" (same chat name, so it updates the same chat) | ☐ |
| 11.10 | Upload a normal text file that is not a chat export | Red: "No messages found. Is this a WhatsApp chat export (.txt or .zip)?" | ☐ |
| 11.11 | Upload a .zip with no .txt inside | Red: "No chat .txt file found inside the .zip." | ☐ |
| 11.12 | Optional: export a chat from your phone (Without media). **Use a test chat with fake content only** | Imported N documents, one per chat day | ☐ |

## 12. Excel and CSV upload

Sample file: `code/samples/MediDemo supplier contacts.xlsx` (sheets "Suppliers" and
"Minimum stock").

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 12.1 | Owner A, **All branches**: upload the sample on the Excel card | "Imported 2 new or changed documents (2 chunks)." Count: **2 Spreadsheet** | ☐ |
| 12.2 | Upload it again | "…2 unchanged." | ☐ |
| 12.3 | Ask: *"Who is our contact at Nova Demo Pharma?"* | **Shirin Akter**. Source type **Spreadsheet**, title like "MediDemo supplier contacts.xlsx — Suppliers (rows 2–5)", branch **All branches** | ☐ |
| 12.4 | Ask: *"What is the minimum stock of insulin pens at Gulshan?"* | **30** | ☐ |
| 12.5 | As `uttara@medidemo.example`, ask 12.3 | Shirin Akter (whole-company data is visible to every branch) | ☐ |
| 12.6 | Owner A: open the sample in Excel, change one cell in "Minimum stock", save with the same name, upload | "Imported 1… 1 unchanged." | ☐ |
| 12.7 | Save one sheet as CSV and upload the .csv | Imported 1 document. Count goes up by 1 | ☐ |
| 12.8 | Upload an old `.xls` file or a `.pdf` | Red error that says to upload .xlsx or .csv | ☐ |
| 12.9 | Upload a CSV that has only a header row | Red: "No rows found. The first row should hold the column names." | ☐ |
| 12.10 | Upload a file bigger than 4 MB | Red: "The file is too large (max 4 MB)." | ☐ |

## 13. Gmail before setup

Only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` or `TOKEN_ENCRYPTION_KEY` is **not** set.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 13.1 | Look at the Gmail card | Yellow notice: "Gmail is not set up yet…" with the three variable names. No connect button | ☐ |
| 13.2 | WhatsApp and Excel cards | Still work (journeys 11 and 12) | ☐ |

## 14. Gmail: connect, sync, ask, disconnect

### Before you start

1. Finish the Gmail setup in [connectors.md](connectors.md), restart `npm run dev`.
2. Use a **separate test Gmail account** with fake emails only, and add it as a test user in
   Google Cloud. Do not connect a real work inbox: its emails would be stored in the demo database.
3. From another account, send these two emails to the test account:
   - Subject **"Insulin delivery days 2027"**, body: *"From 1 January 2027 Nova Demo Pharma
     delivers insulin on Tuesday and Friday."*
   - Subject **"Rates: ORS sachets 2027"**, body: *"From January 2027 a box of 25 ORS sachets
     costs BDT 320."*

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 14.1 | Owner A, Branch menu → Gulshan, Sources: Gmail card | Filter box, **Connect with Google**, a short note about the first sync | ☐ |
| 14.2 | Leave the filter empty, click **Connect with Google** | Google's sign-in page opens | ☐ |
| 14.3 | Sign in with the test account | Google may warn "Google hasn't verified this app" (normal in Testing mode): click **Continue**. The consent page asks only to **read** email | ☐ |
| 14.4 | Allow access | Back on Sources, Gulshan still selected. Green "Connected (account). Importing recent email…", then "Gmail: Imported N new or changed documents…" | ☐ |
| 14.5 | Look at the Gmail card | The account is listed as "Gulshan · Last sync (date and time)", plus **Sync now** and **Disconnect** | ☐ |
| 14.6 | Ask tab (Gulshan): *"Which days does Nova Demo Pharma deliver insulin from 2027?"* | **Tuesday and Friday**, source **Email**, branch **Gulshan**, author = the sender's name | ☐ |
| 14.7 | Sign in as `mirpur@medidemo.example` and ask 14.6 | The email must not be used (it belongs to Gulshan). The Gmail card lists no accounts | ☐ |
| 14.8 | Owner A, Gulshan: **Sync now** with no new mail | "Gmail: Imported 0 new or changed documents (0 chunks)." | ☐ |
| 14.9 | Send one more email to the test account, wait a minute, **Sync now** | "Imported 1 new or changed document…" | ☐ |
| 14.10 | Reply to one of the emails (so it has quoted text), sync, then ask about the reply | Only the new reply text is used, not the quoted history | ☐ |
| 14.11 | Send a test email that lands in Spam, sync | It is not imported | ☐ |
| 14.12 | **Disconnect** → confirm ("Emails already imported stay searchable") | Green "Disconnected (account)." The Email count does **not** go down | ☐ |
| 14.13 | At <https://myaccount.google.com/permissions> (test account) | The app is no longer listed (access was revoked) | ☐ |
| 14.14 | Owner A, All branches: type `subject:Rates` in the filter, connect again | The account line shows "All branches · Filter: subject:Rates". Only the "Rates" email is imported, now for the whole company | ☐ |
| 14.15 | As `mirpur@medidemo.example`: *"How much does a box of ORS sachets cost from 2027?"* | **BDT 320** (whole-company email) | ☐ |
| 14.16 | As `mirpur@medidemo.example`, Sources: **Disconnect** on the whole-company account | Red: "Only an owner can change whole-company data." The account stays connected | ☐ |
| 14.17 | Owner: **Connect with Google**, then **Cancel** on Google's page | Red: "Gmail was not connected (access was not granted)." | ☐ |
| 14.18 | Open <http://localhost:3000/api/connectors/gmail/callback?code=x&state=y> directly | Red: "The sign-in link expired or was already used. Please try again." Nothing is connected | ☐ |
| 14.19 | With an account connected, remove the app's access at <https://myaccount.google.com/permissions>, then **Sync now** | Red "…Access expired for (account): please connect again." | ☐ |

Note: in Testing mode Google ends the Gmail sign-in after 7 days. Then 14.19 happens by
itself, and the user just connects again.

## 15. Isolation of uploaded data

Do this after journeys 11 and 12.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 15.1 | `uttara@medidemo.example`, Sources | 0 WhatsApp chat (the chat belongs to Mirpur), 2 Spreadsheet (whole company) | ☐ |
| 15.2 | Uttara: *"When will Delta collect the recalled amoxicillin bottles?"* | The Mirpur chat is not cited. "13 December" must not come from it | ☐ |
| 15.3 | `owner@caretest.example`: *"Who is our contact at Nova Demo Pharma?"* | "I don't know…" | ☐ |
| 15.4 | `owner@caretest.example`: upload the WhatsApp sample | Imported 3 (not "unchanged"): CareTest gets its own copy | ☐ |
| 15.5 | `mirpur@medidemo.example`, Sources | Still 3 WhatsApp chat (CareTest's upload did not touch MediDemo) | ☐ |
| 15.6 | Owner A, Branch menu → Gulshan: upload the WhatsApp sample | Imported 3: the Gulshan copy is separate from the Mirpur copy | ☐ |
| 15.7 | `mirpur@medidemo.example` re-uploads the sample | "3 unchanged". The Gulshan copy is not touched | ☐ |

## 16. Groq fallback

Needs `GROQ_API_KEY` in `.env`.

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 16.1 | Set `GEMINI_CHAT_MODEL=not-a-model`, restart, ask question 3.1 | Still answered, with sources. The terminal logs "Gemini failed, falling back to Groq" | ☐ |
| 16.2 | Remove `GEMINI_CHAT_MODEL`, restart | Answers come from Gemini again (no fallback log line) | ☐ |

## 17. Phone and dark mode

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 17.1 | Browser dev tools → device toolbar → a phone (about 390 px wide). Open Sign in, Ask, Sources and Team | No sideways scrolling. Cards stack in one column. The members table turns into one block per person | ☐ |
| 17.2 | Switch the computer to dark mode | All pages switch to dark colours, and all text is readable | ☐ |

## 18. After deploying to Vercel

| ID | Do this | Expect | ✔ |
| --- | --- | --- | --- |
| 18.1 | Vercel has `DATABASE_URL` (the `app_user` string), `GEMINI_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM` (and Groq and Gmail variables if used). **Not** `DATABASE_ADMIN_URL` | Set for Production | ☐ |
| 18.2 | Add yourself: `npm run user:add -- YOUR-EMAIL pharmacy-a owner` (locally, against the Neon database) | "…is now owner of pharmacy-a." | ☐ |
| 18.3 | On the Vercel URL, sign in with your email | The code arrives by email within a minute (check Spam). Nothing is printed in the Vercel logs | ☐ |
| 18.4 | Look at the session cookie in the browser dev tools | `session`: HttpOnly, Secure, SameSite Lax | ☐ |
| 18.5 | Google Cloud client has the Vercel callback URL: `https://DOMAIN/api/connectors/gmail/callback` | Listed under Authorized redirect URIs | ☐ |
| 18.6 | Repeat 3.1, 5.1, 6.4 (add yourself as Mirpur branch manager with `user:add` first), 7.2, 11.1, 12.1 | Same results as locally | ☐ |
| 18.7 | Wait 10+ minutes idle, then ask a question | The first answer may be slow (the free Neon database wakes up), later ones are fast | ☐ |

## Results log

Copy this table for each test run.

| Date | Tester | Where (local / Vercel) | Journeys run | Failed steps (ID + what happened) |
| --- | --- | --- | --- | --- |
| YYYY-MM-DD | | | | |
