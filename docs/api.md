---
layout: page
title: API
permalink: /api.html
---

The frontend (`web/`) talks to the server only through this HTTP API. The same contract is kept in
[`API.md`](https://github.com/rushabh31/tandem.ai/blob/main/API.md) in the repository. It is meant for
contributors. There are no API keys: requests are authenticated by the session cookie that the browser gets when
a member signs in.

Server: Fastify on port 8080 in the container. All JSON. Session cookie `tandem_sid` (HttpOnly, Secure in prod,
SameSite=Lax). Every non-GET `/api/*` request MUST send header `X-Tandem: 1` (CSRF guard) and
`Content-Type: application/json` when it has a body. Errors: HTTP status + `{ "error": { "code", "message" } }`.
401 `{"error":{"code":"unauthenticated"}}` means show the sign-in screen.

Dates are household-local (`TZ_HOME`, e.g. `America/New_York`): `dueDate` = `YYYY-MM-DD`, `dueTime` = `HH:MM` 24h. Timestamps are ISO UTC.

## Objects

Member
```json
{ "id": "m_...", "name": "Alex", "initial": "A", "slot": 1, "isMe": true,
  "provider": "google" | "microsoft" | "dev",
  "calendar": { "status": "ok" | "needs_reauth" | "none", "provider": "google" | "microsoft" | null,
                "label": "Google Calendar" | "Outlook" | null, "calendarName": "Household" } }
```
`slot` 1 is drawn as a blue circle avatar, slot 2 as an orange rounded square. Avatar text is `initial`.

Task
```json
{ "id": "t_...", "title": "...", "notes": "...",
  "who": "member" | "either" | "turns",
  "assigneeId": "m_..." | null,        // for "turns" this is whose turn it is now; null for "either"
  "dueDate": "2026-12-08" | null, "dueTime": "20:00" | null, "durationMin": 30,
  "repeat": null | { "rrule": "FREQ=WEEKLY;BYDAY=TU", "label": "Every Tuesday", "mode": "schedule" | "after_done" },
  "calendar": { "on": true, "state": "synced" | "pending" | "detached" | "error" | "off" },
  "done": false, "completedAt": null, "completedBy": null,
  "subtasks": [ { "id": "s_...", "title": "...", "done": false } ],
  "seriesId": "r_..." | null, "rev": 3, "createdBy": "m_...", "createdAt": "...", "updatedAt": "..." }
```
"turns" requires `repeat` (rotation flips to the other member on each completion).
When a recurring task is completed, the server creates the next open instance (new id, same seriesId) and returns it.

## Auth
- `GET /auth/google/start`, `GET /auth/microsoft/start` -> 302 to provider. Callback lands on `/` (or `/?auth_error=private|failed`).
- `POST /auth/logout` -> 204.
- `GET /auth/dev?as=1|2` -> dev-only login (only when `AUTH_DEV_LOGIN=1` and not production) -> 302 `/`.
- `GET /api/config` (no auth) -> `{ "providers": {"google": bool, "microsoft": bool}, "devLogin": bool, "appName": "Tandem" }`.

## Core
- `GET /api/me` -> `{ "me": Member, "members": [Member], "ai": bool, "vapidPublicKey": "..." | null,
   "settings": Settings, "today": "YYYY-MM-DD", "now": "ISO" }`
  Settings: `{ "notifyAssigned": true, "notifyDue": true, "notifyPartnerDone": false, "digest": true,
   "digestTime": "07:30", "aiEnabled": true }` (first 5 per member; `aiEnabled` household-wide).
- `PATCH /api/settings` body: any subset of Settings -> `{ settings }`.
- `GET /api/tasks?scope=open|done|all` (default open; done = completed in the last 14 days) -> `{ tasks: [Task] }`.
- `POST /api/tasks` body: `{ title, notes?, who, assigneeId?, dueDate?, dueTime?, durationMin?, repeat?: { rrule, mode? },
   calendar?: bool, subtasks?: [string] }` -> `{ task }`. `assigneeId` omitted with who=member means "me".
   `calendar` defaults to true when `dueDate` is set.
- `GET /api/tasks/:id` -> `{ task, activity: [ { id, text, at, source } ] }` (`text` is ready to show, e.g. "Sam completed this").
- `PATCH /api/tasks/:id` body: `{ rev, ...any of the create fields }` -> `{ task }` (409 `conflict` if rev is stale, with `{ task }` = current).
  Setting `repeat: null` stops the series.
- `POST /api/tasks/:id/complete` -> `{ task, next: Task | null }`
- `POST /api/tasks/:id/reopen` -> `{ task }` (also deletes the auto-created next instance if untouched)
- `POST /api/tasks/:id/claim` -> `{ task }` (either -> me)
- `POST /api/tasks/:id/snooze` body `{ days: 1 | 7 }` -> `{ task }`
- `DELETE /api/tasks/:id` -> `{ ok: true }` ; `POST /api/tasks/:id/restore` -> `{ task }` (undo delete within 1 day)
- `POST /api/tasks/:id/subtasks` body `{ title }` -> `{ task }` ; `PATCH /api/subtasks/:sid` body `{ title?, done? }` -> `{ task }` ;
  `DELETE /api/subtasks/:sid` -> `{ task }`
- `POST /api/tasks/:id/calendar/attach` -> `{ task }` ("Add back to calendar" after a detach)

## Week / calendar
- `GET /api/week?from=YYYY-MM-DD&days=7` -> `{ busy: { "<memberId>": [ { "start": ISO, "end": ISO } ] },
   slots: [ { "id": "sl_...", "start": ISO, "end": ISO, "memberIds": ["m_.."] } ] }` (slots = times both are free, 30+ min,
   within awake hours 07:00-21:30; busy blocks never carry titles).
- `POST /api/calendar/resync` -> `{ ok: true }`

## AI (all return proposals; nothing changes until apply)
- `POST /api/ai/parse` body `{ text }` -> `{ parsed: { title, who, assigneeId, dueDate, dueTime, durationMin, repeat, calendar },
   source: "ai" | "local", clarify?: string }` (works without a key: local parser).
- `POST /api/ai/breakdown` body `{ taskId }` -> `{ proposal: { id, kind: "breakdown", items: [ { title } ] } }`
- `POST /api/ai/balance` -> `{ proposal: { id, kind: "balance", summary, items: [ { taskId, title, to, toName, reason } ] } | null }`
- `POST /api/ai/plan` body `{ from, days }` -> `{ proposal: { id, kind: "plan", summary, items: [ { taskId, title, dueDate, dueTime,
   assigneeId, reason } ] } }`
- `POST /api/ai/ask` body `{ prompt }` -> `{ text, proposal?: Proposal }`
- `POST /api/ai/proposals/:id/apply` body `{ items?: [index] }` (default all) -> `{ tasks: [Task] }`
- `POST /api/ai/proposals/:id/dismiss` -> `{ ok: true }`
- `GET /api/digest` -> `{ headline, body }` (one line for the Today screen; templated when AI is off)
All `/api/ai/*` return 503 `ai_off` when AI is disabled or no key (except parse and digest, which fall back).

## Push
- `POST /api/push/subscribe` body = PushSubscription JSON + `{ deviceLabel? }` -> `{ ok }`
- `POST /api/push/unsubscribe` body `{ endpoint }` ; `POST /api/push/test`

## Realtime
- `GET /api/events` (SSE). Events: `data: {"type":"tasks"}` (refetch tasks), `{"type":"me"}` (refetch /api/me),
  `{"type":"toast","text":"Sam completed Costco run"}`. Comment heartbeat every 25 s.

## Static
- `/` serves `web/index.html`; `/t/:id` also serves it (deep link opens the task sheet). `/manifest.webmanifest`, `/sw.js`, `/icons/*`.
- `GET /healthz` -> `{ ok: true }` (no auth).
