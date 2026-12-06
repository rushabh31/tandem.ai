---
layout: page
title: Security
permalink: /security.html
---

Tandem is built for one household on one server. This page explains what it protects, how, and what is up to you.

* TOC
{:toc}

## Who can get in

- **No passwords.** People sign in with Google or Microsoft using OAuth 2.0 / OpenID Connect with PKCE, `state`
  and `nonce`. The ID token is verified against the provider's published keys, issuer and audience.
- **Allowlist.** Only the accounts in `ALLOWED_MEMBERS` can sign in, and only if the provider reports the email as
  verified. The first sign-in binds the member to the account's stable ID; later sign-ins match on that ID, so an
  email alias cannot be used to take over a member.
- **Sessions.** A random token in an HttpOnly cookie (`tandem_sid`, SameSite=Lax, Secure when `PUBLIC_URL` is
  https). Only its SHA-256 hash is stored. Sessions last 180 days and are extended while in use. Signing out
  deletes the session.
- **Dev login** (`AUTH_DEV_LOGIN=1`) can never be enabled when `NODE_ENV=production`, which the Compose file sets.

## Requests

- Every state-changing `/api` call must carry the header `X-Tandem: 1`, and when the browser sends an `Origin`
  header it must equal `PUBLIC_URL`'s origin (CSRF protection).
- Response headers: a strict Content Security Policy (`default-src 'self'`, no inline scripts, `frame-ancestors
  'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`,
  `Cross-Origin-Opener-Policy: same-origin`.
- Rate limits: `RATE_LIMIT_AUTH` requests per minute per IP on `/auth/*` (default 10), `RATE_LIMIT_API` per
  session on `/api/*` (default 300).
- Input is validated with zod schemas; all output to the page is escaped.

## Data at rest

- Everything is in one SQLite file, `data/tandem.db`.
- OAuth access and refresh tokens are encrypted with **AES-256-GCM** using `secrets/token_enc_key`; each value is
  bound to its database row.
- Generated secret files are created with mode 0400 and never overwritten or printed.
- Logs never contain tokens, cookies or secrets.

`data/` and `secrets/` together are enough to act on both people's Household calendars, so treat backups of them
like passwords. See [Backup, restore and update](operations.md).

## Calendar access

- **Google:** `calendar.app.created` only allows access to calendars Tandem created itself (the Household calendar),
  and `calendar.freebusy` only returns busy/free times. Tandem cannot read or change anything else in your Google
  Calendar.
- **Microsoft:** Microsoft Graph has no "app-created calendars only" permission for personal accounts, so Tandem
  requests `Calendars.ReadWrite`. In code it only writes to its own Household calendar and reads busy times; busy
  blocks are shown without titles.
- Either person can revoke access at any time in their Google or Microsoft account settings.

## The assistant

- Off unless you add an Anthropic API key. Either person can switch it off for the household.
- The model only proposes. Proposals are applied by the same validated code as manual edits, and the server only
  accepts task and member ids it supplied.
- Task text is passed to the model as quoted data, with an instruction never to follow instructions inside it.
- What is sent is listed on the [AI assistant](ai.md#what-is-sent-to-anthropic) page.

## The container

`docker-compose.yml` runs Tandem as uid 1000 with a read-only root filesystem (only `/data` and a `/tmp` tmpfs are
writable; `/secrets` is mounted read-only), all Linux capabilities dropped and `no-new-privileges`. The
`tandem-init` helper that creates the secrets runs without network access.

## Your part

- **Serve it over HTTPS** through a reverse proxy or tunnel, and do not expose port 8080 to the internet: Tandem
  trusts `X-Forwarded-For` from its direct client for per-IP rate limiting. See
  [Getting started](getting-started.md#6-put-it-behind-https).
- Keep `.env` at mode 600 and never commit `.env`, `data/` or `secrets/` (the repository's `.gitignore` excludes
  them).
- Keep the host and Docker up to date, and pull Tandem updates (`git pull && docker compose up -d --build`).
- Renew the Microsoft client secret before it expires.

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private vulnerability reporting
("Report a vulnerability" on the repository's **Security** tab), if enabled, or contact the maintainer privately.
