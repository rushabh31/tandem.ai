<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/tandem-banner-dark.gif">
  <source media="(prefers-color-scheme: light)" srcset="assets/tandem-banner-light.gif">
  <img src="assets/tandem-banner-light.gif" alt="Tandem: run the house together. Add a task, assign it, it lands on the right calendar, done." width="1000">
</picture>

### A self-hosted task app for your household. Every chore has an owner, and every date is on that person's calendar.

**[Website](https://rushabh.info/tandem.ai/)** · **[Docs](https://rushabh.info/tandem.ai/docs/)** · **[Getting started](https://rushabh.info/tandem.ai/docs/getting-started/)**

Share and assign chores, let them repeat, and see every task in your own Google or Outlook calendar.

<p>
  <img alt="Node 24" src="https://img.shields.io/badge/Node_24-Fastify_5-2F6B52?logo=nodedotjs&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-one_file-003B57?logo=sqlite&logoColor=white">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-no_build_step-5A0FC8?logo=pwa&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-one_container-2496ED?logo=docker&logoColor=white">
  <img alt="Google Calendar" src="https://img.shields.io/badge/Google_Calendar-two--way-4285F4?logo=googlecalendar&logoColor=white">
  <img alt="Outlook" src="https://img.shields.io/badge/Outlook.com-two--way-0078D4">
</p>

</div>

---

## What it is

- Each person signs in with a Google account or a personal Microsoft (Outlook.com) account; people can mix providers.
- Each person signs in with that account, and the same sign-in connects their calendar. No extra passwords.
- Everything runs in one Docker container on your own server, with one SQLite file for data.

## What it does

| | |
|---|---|
| **Assign** | Give a task to one person, to anyone (whoever claims it with "I'll take it"), to a few specific people, or let it take turns in an order you choose. |
| **Members** | Add up to 12 people in Settings. Each gets their own colour, shape and calendar. |
| **Repeat** | Repeat on a schedule (every Tuesday, the 1st of the month) or a set time after it was last done. |
| **Calendars** | Tasks with a date appear in a **Household** calendar that Tandem creates in each person's own calendar. Move the event and the task moves too. |
| **Quick add** | Type `trash out every tue 8pm sam` and Tandem fills in the title, person, date, time and repeat. Works without any AI. |
| **Views** | **Today** (overdue, today, upcoming), **Household** (who has what this week, and how balanced it is), **Week** (everyone's busy times, never event titles). |
| **Details** | Notes, checklists (subtasks), snooze, undo, and a short activity history on every task. |
| **Notifications** | Web Push when something is assigned to you, when someone finishes something, and an optional morning digest. Timed tasks remind you 30 minutes ahead (through the calendar event, or by push when the task is not on a calendar). Quiet hours hold non-urgent pushes until morning. |
| **Live** | Changes show up on everyone's screens right away. Installable on phones (PWA), phone and desktop layouts, light and dark themes. |
| **Assistant (optional)** | With an Anthropic API key: smarter quick add, break a job into steps, suggest a fairer split, plan the week into free slots, answer questions, write the daily line. It only proposes; nothing changes until someone taps Apply. A monthly budget cap switches it off automatically. |

<p align="center">
  <img src="assets/demo.gif" alt="Tandem on a phone: completing a task, the Household and Week views, and quick add" width="220">
  <img src="assets/screenshot-household.png" alt="Household view" width="220">
  <img src="assets/screenshot-week.png" alt="Week view" width="220">
</p>

## How it works

```
 phone / laptop (PWA)                 your server                          providers
 ┌──────────────────┐   HTTPS   ┌───────────────────────────────┐
 │ web/ (vanilla JS)│ ────────▶ │ reverse proxy or tunnel       │
 └──────────────────┘           │   │                           │
                                │   ▼                           │      Google Calendar API
                                │ tandem container (Node 24)    │ ───▶ Microsoft Graph
                                │   Fastify API + static files  │      Anthropic API (optional)
                                │   calendar outbox + poller    │      Web Push services
                                │   scheduler, Web Push         │
                                │   SQLite   ./data/tandem.db   │
                                │   secrets  ./secrets/*        │
                                └───────────────────────────────┘
```

- **Sign-in is the calendar connect.** OAuth 2.0 / OpenID Connect with PKCE, state and nonce, for Google and for
  Microsoft personal accounts. Only the people in the household can sign in: the addresses in `ALLOWED_MEMBERS`
  and anyone an admin adds in Settings. Refresh tokens are stored
  encrypted (AES-256-GCM) with a key that lives in a separate secrets folder.
- **Calendar sync.** Every change queues a job in an outbox ("make this person's event match the task"), retried
  with backoff. Event ids are deterministic, so retries never create duplicates. Google gets a calendar named
  "Household" (Tandem can only touch calendars it created); Outlook gets a "Household" calendar through
  Microsoft Graph. Every 3 minutes Tandem reads changes back: a moved event moves the task, a deleted event
  detaches it.
- **Assistant.** Optional. Uses Claude models through the Anthropic API with structured outputs. Results are stored
  as proposals and applied through the same code as manual edits. Estimated spend is tracked per month and the
  assistant turns itself off at `AI_MONTHLY_BUDGET_USD`.
- **Jobs.** An in-process scheduler runs the sync, reminders, digests and a nightly SQLite backup (newest 14 kept).

## Quick start (Docker Compose)

You need a Linux machine or NAS with Docker and Docker Compose, and a public **HTTPS** address for it (a reverse
proxy such as Caddy or nginx, or a Cloudflare Tunnel). Google and Microsoft only redirect to https addresses
(or `localhost`).

```sh
git clone https://github.com/rushabh31/tandem.ai.git /srv/tandem
cd /srv/tandem
mkdir -p data secrets
sudo chown 1000:1000 data secrets          # the container runs as uid 1000
cp .env.example .env && chmod 600 .env
nano .env                                  # PUBLIC_URL, ALLOWED_MEMBERS, names, OAuth clients
docker compose up -d --build
docker compose ps                          # tandem-init exits 0, tandem becomes healthy
curl -fsS http://127.0.0.1:8080/healthz    # {"ok":true}
```

`tandem-init` runs once on each `up`, creates any missing secret files in `./secrets` and never overwrites one.
Point your proxy or tunnel at port 8080 of the server, open `PUBLIC_URL` on your phone and sign in.

Before the first sign-in, create the OAuth client(s):

- [Google setup](https://rushabh.info/tandem.ai/docs/sign-in/google/): Google Cloud project, Calendar API, consent screen, Web client.
- [Microsoft setup](https://rushabh.info/tandem.ai/docs/sign-in/microsoft/): Entra app registration for personal Microsoft accounts.

You only need the provider(s) you use: without a client ID and secret, that sign-in button is hidden.
The step-by-step guide is in [Getting started](https://rushabh.info/tandem.ai/docs/getting-started/).

## Configuration

Settings come from environment variables (`.env`). Generated secrets are files in `SECRETS_DIR`, not variables.

| Variable | Default | Purpose |
|---|---|---|
| `PUBLIC_URL` (or `APP_URL`) | `http://localhost:8080` | Public origin. OAuth redirect URIs (`PUBLIC_URL/auth/<provider>/callback`) and secure cookies derive from it. Use https. |
| `ALLOWED_MEMBERS` | (empty) | People who may sign in, `provider:email`, comma separated, any number up to 12; provider is `google` or `microsoft`. Read at start-up; new entries are added as admins. Removing an entry does not remove the person; do that in Settings. |
| `MEMBERn_NAME`, `MEMBERn_INITIAL` | `Alex`, `Sam`, then the email name | Name and avatar letters for entry n when it is first created. Rename later in Settings. |
| `TZ_HOME` | `UTC` | Household time zone for due dates, quiet hours, digests and the scheduler. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | (empty) | Google OAuth client (Web application). Empty hides the Google button. |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | (empty) | Microsoft Entra app (personal accounts). Empty hides the Microsoft button. |
| `ANTHROPIC_API_KEY` | (empty) | Optional. A file `SECRETS_DIR/anthropic_api_key` works too. |
| `AI_MODEL_FAST`, `AI_MODEL_SMART` | `claude-haiku-5-5`, `claude-sonnet-5-5` | Models for quick add and breakdown, and for balance, plan, ask and digest. |
| `AI_MONTHLY_BUDGET_USD` | `10` | Estimated monthly spend at which the assistant switches itself off until next month. |
| `AI_PRICES_JSON` | built in | Per-model prices (USD per million tokens) for that estimate, e.g. `{"claude-haiku-5-5":{"in":0.1,"out":0.5}}`. |
| `VAPID_SUBJECT` | `mailto:owner@example.invalid` | Contact address sent to push services. |
| `NODE_ENV` | `development` | Set to `production` by `docker-compose.yml`. |
| `PORT`, `HOST` | `8080`, `0.0.0.0` | Listen address inside the container. |
| `TANDEM_PORT` | `8080` | Host port published by `docker-compose.yml` (read by Compose, not by the app). |
| `DATA_DIR` | `/data` in production, else `server/data` | Database (`tandem.db`) and `backups/`. `DB_PATH` overrides the file. |
| `SECRETS_DIR` | `/secrets` | Folder with the generated secret files. |
| `WEB_DIR` | `../web` or `./web` | Frontend folder. |
| `CALENDAR_PROVIDER` | `live` | `fake` gives in-memory calendars for development and tests. |
| `AUTH_DEV_LOGIN` | off | `1` adds "Dev login" buttons. Ignored when `NODE_ENV=production`. |
| `SCHEDULER` | on | `0` disables the in-process jobs. |
| `LOG_LEVEL` | `info` (production), `debug` | pino log level. Tokens, cookies and secrets are never logged. |
| `RATE_LIMIT_AUTH`, `RATE_LIMIT_API` | `10`, `300` | Requests per minute: per IP on `/auth`, per session on `/api`. |

Details, including the generated secret files, are in the
[configuration reference](https://rushabh.info/tandem.ai/docs/configuration/).

## Development

Needs Node 22 or newer.

```sh
cd server
npm ci
AUTH_DEV_LOGIN=1 CALENDAR_PROVIDER=fake npm run dev     # http://localhost:8080, "Dev login" as any member
npm test                                                # node:test, in-memory SQLite, no network
```

- Without secret files, development uses throwaway secrets (sessions end on restart). To keep them, run
  `node scripts/init-secrets.mjs ./secrets` and set `SECRETS_DIR=./secrets`.
- Without `ANTHROPIC_API_KEY`, quick add uses the built-in parser (`web/parse.js`) and the daily line is templated.
- Parser tests: `node tools/test-parse.mjs`. HTTP smoke test against a running dev server:
  `node server/scripts/http-smoke.mjs http://localhost:8080`. The browser-level smoke tests in jsdom
  (`server/scripts/ui-smoke.mjs`, `tools/smoke.mjs`) need `jsdom` installed outside the repo; see the comments at
  the top of each script. The smoke scripts create tasks, so never point them at real data.

See [Development](https://rushabh.info/tandem.ai/docs/reference/development/) for more.

## Security

- Only the household's accounts can sign in. The provider must report the email as verified, and the first
  sign-in binds the member to the account's stable ID.
- Sessions are random tokens in an HttpOnly, SameSite=Lax cookie (Secure over https), stored hashed.
- Every state-changing API call needs an `X-Tandem: 1` header and a same-origin `Origin`. Strict Content Security
  Policy, `X-Frame-Options: DENY`, rate limits on sign-in and API.
- Google access is limited to calendars Tandem created plus free/busy. Busy blocks never carry event titles.
- The container runs as uid 1000 with a read-only root filesystem, all capabilities dropped and
  `no-new-privileges`.
- `data/` (encrypted tokens) and `secrets/` (the key) are sensitive. Back them up together and keep them private.
  Never commit `.env`, `data/` or `secrets/`.

More in the [security model](https://rushabh.info/tandem.ai/docs/operations/security/).

## Project layout

```
API.md               HTTP contract between web/ and server/
Dockerfile           two-stage image (native better-sqlite3 build, slim runtime)
docker-compose.yml   tandem-init (creates secrets) + tandem
.env.example         settings template
web/                 frontend: vanilla ES modules, no build step (app.js, parse.js, sw.js, manifest)
server/
  src/               app.js (HTTP), routes/, domain/ (tasks), sync/ (calendars), ai/, push/, jobs/, auth/, db/
  test/              node:test suite (fake calendar, fake AI, fake push; no network)
  scripts/           init-secrets.mjs, http-smoke.mjs, ui-smoke.mjs
tools/               parser tests, frontend mock API and stub-DOM smoke test (not shipped in the image)
apps/docs/           documentation site (Fumadocs on Next.js, published to GitHub Pages by .github/workflows/docs-pages.yml)
assets/              logo, animated banners and screenshots
deploy/              Portainer stack
```
