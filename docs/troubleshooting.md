---
layout: page
title: Troubleshooting
permalink: /troubleshooting.html
---

Start with the logs: `docker compose logs --since 30m tandem`. Refused sign-ins are logged as `sign-in refused`
with a short reason (never with tokens or secrets).

* TOC
{:toc}

## Sign-in

### "No sign in method is set up yet."

Neither Google nor Microsoft is configured. A provider's button only appears when **both** its client ID and its
client secret are set:

```ini
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
# and/or
MS_CLIENT_ID=...
MS_CLIENT_SECRET=...
```

Run `docker compose up -d` after editing `.env` (a plain `restart` does not reload `.env`).

### "This home is private. Sign in with the account that was added for you."

The provider accepted the sign-in, but Tandem refused it. The log line `sign-in refused` gives the reason:

| Reason in the log | Fix |
|---|---|
| `not on the allowlist` | The account's email does not match an entry in `ALLOWED_MEMBERS` for that provider. Check spelling and the `google:` / `microsoft:` prefix. |
| `email not verified` | The provider did not report the email as verified. Use the account's primary, verified address. |
| `member already bound to another account` | That member already signed in once with a different account of the same provider. See [Allowlist](configuration.md#allowlist). |
| `account no longer allowlisted` | The member's entry in `ALLOWED_MEMBERS` was removed or its provider changed. |

### "Sign in did not finish. Please try again."

| Cause | Fix |
|---|---|
| `PUBLIC_URL` is not https | Tandem only starts OAuth when `PUBLIC_URL` is `https://...` (or `http://localhost` for development). |
| Redirect URI mismatch | The provider shows its own error first (`redirect_uri_mismatch`, `AADSTS50011`). The URI in the console must be exactly `PUBLIC_URL/auth/<provider>/callback`. |
| Wrong client secret | For Microsoft, use the secret's **Value**, not its ID; check it has not expired. For Google, copy the secret again. Log: `code exchange failed`. |
| Sign-in took longer than 10 minutes, or started on another address | The sign-in state cookie expired or belongs to another host. Start again from `PUBLIC_URL`. |

### The sign-in page comes back after a successful sign-in

You are probably opening Tandem by its LAN address (`http://<server-ip>:8080`) while `PUBLIC_URL` is https. The
session cookie is marked Secure and browsers do not store it over plain http. Always use `PUBLIC_URL`.

### Changes fail with "Cross-origin request refused."

The browser's `Origin` does not match `PUBLIC_URL`. This happens when the site is reached under another host name
(`www.`, a second domain, a different port). Use exactly the address in `PUBLIC_URL`, or change `PUBLIC_URL` and the
OAuth redirect URIs to the address you actually use.

## Start-up

### `tandem` keeps restarting: "Missing secret files in /secrets"

In production Tandem refuses to start without its generated keys. `tandem-init` creates them, so it either did not
run or could not write:

```sh
docker compose logs tandem-init
ls -ln secrets/            # should list four files owned by uid 1000
sudo chown 1000:1000 data secrets
docker compose up -d
```

### Permission denied on `/data`

`data/` must be writable by uid 1000: `sudo chown -R 1000:1000 data`.

### Port 8080 is already in use

Set another host port in `.env`, for example `TANDEM_PORT=8090`, and run `docker compose up -d`. Point your proxy
or tunnel at the new port.

### An `ALLOWED_MEMBERS` error at start-up

Each entry must look like `provider:email`, with provider `google` or `microsoft`, separated by commas. The log says
which entry is wrong.

## Calendars

### "Google Calendar needs a quick reconnect" / "Outlook needs a quick reconnect"

Tandem could no longer refresh that person's access. Common causes: the Google app is still in **Testing** mode
(tokens expire after 7 days, see [Google setup](google.md#4-publish-the-app-in-production)), the Microsoft client
secret expired, or access was revoked in the account settings. Tap **Reconnect** and sign in again; nothing is
lost.

### Tasks do not show up in the calendar

- Only tasks with a **date** go on a calendar, and only while the task's **Add to calendar** switch is on.
- "Either of us" tasks go on both people's calendars (shown as free time); other tasks go on the assignee's calendar.
- Look for the calendar named **Household** in your calendar app; it may be hidden in the calendar list.
- If an event was deleted in the calendar, Tandem detaches the task instead of recreating it: the task shows
  "Not on calendar" and its details offer **Add back**.
- **Settings > Sync calendars now** queues a full resync. Changes made in the calendar are read back every 3
  minutes.

### Moving an event did not move the task

Changes are read back every 3 minutes. Only events in the **Household** calendar are linked to tasks.

## Notifications

- Each person turns notifications on per device in **Settings**. If the browser blocked them, Settings shows
  "Notifications are blocked for Tandem. You can allow them in your browser settings."
- On iPhone, web push only works when Tandem was added to the home screen and opened from there.
- Non-urgent notifications wait for the end of quiet hours (21:30 to 07:00).
- A task on a calendar reminds you through the calendar event 30 minutes ahead instead of a push.
- "Partner finished something" is off by default; turn it on in Settings.
- If the `secrets/vapid_*` files were recreated, every device must turn notifications on again.

## Live updates

If the other person's changes only appear after a reload, your proxy is buffering the event stream
(`/api/events`). In nginx add `proxy_buffering off;` for that location (see
[Getting started](getting-started.md#nginx)). Caddy and Cloudflare Tunnel work without changes.

## Assistant

The assistant's buttons are hidden when it is off. Check, in order: `ANTHROPIC_API_KEY` is set (or
`secrets/anthropic_api_key` exists), **Settings > AI suggestions** is on, and this month's estimated spend has not
reached `AI_MONTHLY_BUDGET_USD`. See [AI assistant](ai.md).

## Dates or times are off by some hours

Set `TZ_HOME` (and `TZ`) to your household's IANA time zone, for example `Europe/Berlin`, then
`docker compose up -d`.
