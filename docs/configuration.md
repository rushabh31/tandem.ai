---
layout: page
title: Configuration
permalink: /configuration.html
---

Tandem reads its settings from environment variables once at start-up. With Docker Compose they come from `.env`
next to `docker-compose.yml` (copy `.env.example`). After changing `.env`, run `docker compose up -d` to restart
the container with the new values.

Generated secrets (keys) are **files**, not variables: see [Secret files](#secret-files).

* TOC
{:toc}

## Required for a real install

| Variable | Default | Description |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:8080` | The public origin people open, e.g. `https://tandem.example.com` (no trailing slash). OAuth redirect URIs are `PUBLIC_URL/auth/google/callback` and `PUBLIC_URL/auth/microsoft/callback`. Cookies are marked Secure when it starts with `https://`, and state-changing requests must come from this origin. `APP_URL` is accepted as an alias. |
| `ALLOWED_MEMBERS` | (empty) | Who can sign in, in member order. See [Allowlist](#allowlist). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | (empty) | Google OAuth client, type Web application. Both empty: the Google button is hidden. See [Google setup](google.md). |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | (empty) | Microsoft Entra app for personal accounts. Use the secret's **Value**. Both empty: the Microsoft button is hidden. See [Microsoft setup](microsoft.md). |

## Household

| Variable | Default | Description |
|---|---|---|
| `MEMBER1_NAME`, `MEMBER2_NAME` | `Alex`, `Sam` | Display names, also used by quick add ("... sam" assigns to Sam). |
| `MEMBER1_INITIAL`, `MEMBER2_INITIAL` | first letter of the name | Avatar letter. |
| `TZ_HOME` | `UTC` | IANA time zone of the household. Due dates, "today", quiet hours, the morning digest and the scheduler all use it. |
| `TZ` | `UTC` (in the image) | Container time zone, used for log timestamps. Set it to the same value as `TZ_HOME`. |
| `VAPID_SUBJECT` | `mailto:owner@example.invalid` | Contact address Tandem gives to Web Push services (a `mailto:` or `https:` URL). |

## Assistant (optional)

| Variable | Default | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | (empty) | Turns the assistant on. A file named `anthropic_api_key` in `SECRETS_DIR` works too. Without a key everything else works and quick add uses the built-in parser. |
| `AI_MODEL_FAST` | `claude-haiku-5-5` | Model for quick add and "break into steps". |
| `AI_MODEL_SMART` | `claude-sonnet-5-5` | Model for balance, plan, ask and the daily digest. |
| `AI_MONTHLY_BUDGET_USD` | `10` | When the estimated spend this calendar month reaches this, the assistant switches itself off until the next month. |
| `AI_PRICES_JSON` | built in | Prices in USD per million tokens used for that estimate, merged over the built-in table, e.g. `{"claude-haiku-5-5":{"in":0.1,"out":0.5}}`. Unknown models are priced high so the cap errs on the safe side. |

See [AI assistant](ai.md).

## Server and paths

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | `docker-compose.yml` and the image set `production`. Production requires the secret files and disables dev login. |
| `PORT` | `8080` | Port inside the container. |
| `HOST` | `0.0.0.0` | Listen address inside the container. |
| `TANDEM_PORT` | `8080` | Host port that `docker-compose.yml` publishes. Read by Docker Compose, not by the app. |
| `DATA_DIR` | `/data` in production, else `server/data` | Holds `tandem.db` and `backups/`. |
| `DB_PATH` | `DATA_DIR/tandem.db` | Database file, if you want it elsewhere. |
| `SECRETS_DIR` | `/secrets` | Folder with the generated secret files. |
| `WEB_DIR` | `./web` or `../web` next to the server | Frontend folder (`/app/web` in the image). |
| `LOG_LEVEL` | `info` in production, else `debug` | pino log level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`. Tokens, cookies and secrets are never logged. |
| `RATE_LIMIT_AUTH` | `10` | Requests per minute per IP address on `/auth/*`. |
| `RATE_LIMIT_API` | `300` | Requests per minute per session on `/api/*`. |
| `SCHEDULER` | on | `0` turns off the in-process jobs (calendar sync, reminders, digests, nightly backup and repair). Only useful for tests. |

## Development only

| Variable | Default | Description |
|---|---|---|
| `CALENDAR_PROVIDER` | `live` | `fake` gives each member an in-memory calendar so the sync code runs without Google or Microsoft. |
| `AUTH_DEV_LOGIN` | off | `1` shows "Dev login" buttons (`/auth/dev?as=1` and `?as=2`). It can never be on when `NODE_ENV=production`. |

## Allowlist

`ALLOWED_MEMBERS` lists the accounts that may sign in, comma separated, each as `provider:email`:

```ini
ALLOWED_MEMBERS=google:you@example.com,microsoft:partner@example.com
```

- `provider` is `google` or `microsoft`. Both people may use the same provider.
- Entry 1 becomes member 1 (`MEMBER1_NAME`), entry 2 becomes member 2. Keep the order stable.
- Emails are compared case-insensitively. The provider must report the address as verified. For Microsoft,
  Tandem compares both the `email` claim and the sign-in name.
- The first successful sign-in binds the member to that account's stable ID at the provider. Later sign-ins match
  on that ID, so a changed email alias at the provider does not lock anyone out.
- A member stays bound to that account. Signing in as the same member with a *different* account of the same
  provider is refused, and so is changing a bound member's provider in `ALLOWED_MEMBERS`. Changing which account a
  member uses is not available in the app; it means removing the old row from the `accounts` table of the database.
- Anyone else is sent back to the sign-in page with "This home is private. Sign in with the account that was
  added for you."

## Secret files

`tandem-init` (the first service in `docker-compose.yml`) runs `node scripts/init-secrets.mjs /secrets` on every
`docker compose up`. It creates any of these files that are missing, with mode 0400, never overwrites an existing
one and never prints a value:

| File | Purpose |
|---|---|
| `session_secret` | Signs the short-lived cookie that carries OAuth state, nonce and PKCE verifier during sign-in. |
| `token_enc_key` | 32-byte AES-256-GCM key that encrypts OAuth tokens in the database. |
| `vapid_private`, `vapid_public` | Web Push (VAPID) key pair. |
| `anthropic_api_key` | Optional, created by you: the Anthropic API key, as an alternative to the variable. |

<div class="warn" markdown="1">
**Do not delete or lose the secrets folder.** Without `token_enc_key` both people must reconnect their calendars;
without the VAPID keys every device must turn notifications on again. Back it up together with `data/`.
</div>

In development, missing secret files are replaced by throwaway ones (sessions end when the server restarts). To
keep them, run `node scripts/init-secrets.mjs ./secrets` in `server/` and set `SECRETS_DIR=./secrets`.

## Built-in household defaults

These are not environment variables; they are fixed defaults stored in the database:

| Setting | Value |
|---|---|
| Awake hours (for free slots in the Week view) | 07:00 to 21:30 |
| Quiet hours (non-urgent pushes wait until the end) | 21:30 to 07:00 |
| Reminder before a timed task | 30 minutes (as a calendar reminder, or a push if the task is not on a calendar) |

Per person, in **Settings** in the app: notifications for assigned tasks, due soon and "partner finished
something", the morning digest and its time (default 07:30). Household-wide: the assistant on or off.
