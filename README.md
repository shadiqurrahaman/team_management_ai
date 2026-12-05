# Branch Assistant (free MVP)

An AI assistant for businesses with several branches (the demo is a pharmacy chain). Staff
sign in with an email code and ask questions in plain English. Every claim in an answer cites
its source, date and branch. If the sources don't support an answer, it says **"I don't
know based on the available sources."**

Each company sees only its own data, and each manager sees only their own branches, plus
documents meant for the whole company. Owners manage branches and the team. Data comes in
from Gmail (Google sign-in), WhatsApp chat exports and Excel/CSV files on the **Sources**
page.

> **Proof of concept.** Fake data only. Not production software. "Branch Assistant" is a
> working name.

## Folders

| Folder | What it holds |
| --- | --- |
| [code/](code/) | The whole app: Next.js UI and API, sign-in, ingestion, data, database schema, eval, tests |
| [docs/](docs/) | [Guide](docs/guide.md) (setup, deploy, demo), [product plan](docs/product-plan.md), [connectors](docs/connectors.md) (Gmail, WhatsApp, Excel), [test journey](docs/test-journey.md) (manual test, step by step), [architecture](docs/architecture.md) (diagrams; open [architecture.html](docs/architecture.html) in a browser), [AI assistant rules](docs/AGENTS.md) |

## Quick start

```bash
cd code
npm install
cp .env.example .env      # add DATABASE_URL (Neon, app_user role) and GEMINI_API_KEY
npm run db:setup
npm run ingest            # two fake pharmacy chains and their demo users
npm run dev               # http://localhost:3000, sign in as owner@medidemo.example
```

Without an email key, the sign-in code is printed in the terminal. Full steps, checks and
the Vercel deploy (Root Directory: `code`) are in [docs/guide.md](docs/guide.md).
