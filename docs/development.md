---
layout: page
title: Development
permalink: /development.html
---

* TOC
{:toc}

## Stack

- **Server:** Node.js 22 or newer (the image uses Node 24), plain ESM JavaScript, Fastify 5, better-sqlite3,
  zod, jose (ID token verification), croner (scheduler), web-push, the Anthropic SDK. No build step.
- **Frontend:** vanilla ES modules in `web/`, no framework and no build step. `app.js` (views and state),
  `parse.js` (quick add parser), `dates.js`, `sw.js` (service worker), `theme.js`.
- **Database:** one SQLite file. Migrations live in `server/src/db/migrations/` and run at start-up.

## Run it locally

```sh
git clone https://github.com/rushabh31/tandem.ai.git
cd tandem.ai/server
npm ci
AUTH_DEV_LOGIN=1 CALENDAR_PROVIDER=fake npm run dev
```

Open <http://localhost:8080> and use **Dev login** as member 1 or 2 (use two browser profiles to be both people).

- `AUTH_DEV_LOGIN=1` adds the dev login buttons (`/auth/dev?as=1`, `?as=2`). It is ignored in production.
- `CALENDAR_PROVIDER=fake` gives each member an in-memory calendar, so the sync code runs without Google or
  Microsoft. Each member shows as connected.
- Without secret files, throwaway secrets are used and sessions end when the server restarts. To keep them:
  `node scripts/init-secrets.mjs ./secrets` and `SECRETS_DIR=./secrets`.
- The database goes to `server/data/tandem.db` unless `DATA_DIR` is set.
- Without `ANTHROPIC_API_KEY`, quick add uses the built-in parser and the daily line is templated.

To try real sign-in locally, add `http://localhost:8080/auth/google/callback` (and/or the Microsoft one) to your
OAuth client and set the client ID and secret; `PUBLIC_URL` defaults to `http://localhost:8080`, which the
providers accept.

## Tests

```sh
cd server
npm test                          # node:test suite: in-memory SQLite, fake calendar, fake AI, fake push, no network
node ../tools/test-parse.mjs      # quick add parser cases
```

Smoke tests against a running dev server (`AUTH_DEV_LOGIN=1 CALENDAR_PROVIDER=fake`, ideally with a throwaway
`DATA_DIR`, because they create tasks):

```sh
node scripts/http-smoke.mjs http://localhost:8080

# Browser-level checks in jsdom. Install jsdom anywhere outside the repository:
(mkdir -p /tmp/ui && cd /tmp/ui && npm i jsdom)
JSDOM_PATH=/tmp/ui/node_modules/jsdom node scripts/ui-smoke.mjs http://localhost:8080

# Frontend only, against the in-memory mock API in tools/mock-api.mjs (no server needed):
JSDOM_PATH=/tmp/ui/node_modules/jsdom node ../tools/smoke.mjs all
```

## Code map

```
server/src/
  index.js           start-up: config, secrets, database, HTTP server, scheduler
  app.js             Fastify app: security headers, CSRF check, rate limits, static files, routes
  config.js          environment variables (see the configuration reference)
  secrets.js         generated secret files
  auth/              OAuth (Google, Microsoft consumers), sessions
  routes/            auth, core (health, me, settings, digest), tasks, calendar (week), ai, push, events (SSE)
  domain/            tasks, members, settings, activity
  sync/              outbox (outbound jobs), inbound (polling), providers (google, microsoft, fake), week view
  ai/                Anthropic calls, zod schemas, price table and budget
  push/              Web Push notifications, quiet hours, digest
  jobs/              scheduler, nightly backup
  db/                SQLite setup and migrations
web/                 the whole frontend
tools/               parser tests, mock API, stub-DOM smoke test, icon generator
```

The HTTP contract between `web/` and `server/` is [`API.md`](api.md); keep both sides in step with it.

## Building the image

```sh
docker build -t tandem:dev .
```

The Dockerfile has two stages: the first installs production dependencies with the build tools that
better-sqlite3 needs; the runtime stage copies only `node_modules`, `server/src`, `server/scripts` and `web/`, and
runs as uid 1000.
