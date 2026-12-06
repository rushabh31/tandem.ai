# Tandem API contract (v0.1)

Server: Fastify on port 8080 in the container. All JSON. Session cookie `tandem_sid` (HttpOnly, Secure in prod,
SameSite=Lax). Every non-GET `/api/*` request MUST send header `X-Tandem: 1` (CSRF guard) and
`Content-Type: application/json` when it has a body. Errors: HTTP status + `{ "error": { "code", "message" } }`.
401 `{"error":{"code":"unauthenticated"}}` means show the sign-in screen.

Dates are household-local (`TZ_HOME`, e.g. `America/New_York`): `dueDate` = `YYYY-MM-DD`, `dueTime` = `HH:MM` 24h. Timestamps are ISO UTC.

## Objects

Member
```json
{ "id": "m_...", "name": "Alex", "initial": "A", "slot": 1, "color": 1,
  "role": "admin" | "member", "status": "active" | "invited", "isMe": true,
  "provider": "google" | "microsoft" | "dev",
  "email": "alex@example.com",          // only for admins and for the member themselves
  "calendar": { "status": "ok" | "needs_reauth" | "none", "provider": "google" | "microsoft" | null,
                "label": "Google Calendar" | "Outlook" | null, "calendarName": "Household" } }
```
A household has 1 to 12 active members. `color` picks one of 12 looks; the shape is `((color - 1) % 4) + 1`
(1 circle, 2 rounded square, 3 hexagon, 4 leaf). Avatar text is `initial` (1 or 2 characters, unique in the household).
`status` is `invited` until the person has signed in once. `slot` is a stable order number; slots are never reused.

Task
```json
{ "id": "t_...", "title": "...", "notes": "...",
  "who": "member" | "either" | "turns",
  "assigneeId": "m_..." | null,        // for "turns" this is whose turn it is now; null for "either"
  "memberIds": ["m_..."] | null,        // either: the group it is open to, null = whole household
                                        // turns: the order of the rota (always a list); member: null
  "dueDate": "2026-12-08" | null, "dueTime": "20:00" | null, "durationMin": 30,
  "repeat": null | { "rrule": "FREQ=WEEKLY;BYDAY=TU", "label": "Every Tuesday", "mode": "schedule" | "after_done" },
  "calendar": { "on": true, "state": "synced" | "pending" | "detached" | "error" | "off" },
  "done": false, "completedAt": null, "completedBy": null,
  "subtasks": [ { "id": "s_...", "title": "...", "done": false } ],
  "seriesId": "r_..." | null, "rev": 3, "createdBy": "m_...", "createdAt": "...", "updatedAt": "..." }
```
`who` is one person (`member`), anyone (`either`; the stored name is kept for compatibility) or take turns (`turns`).
"turns" requires `repeat`; on each completion the next instance goes to the next person in `memberIds`, wrapping round.
When a recurring task is completed, the server creates the next open instance (new id, same seriesId) and returns it.

## Auth
- `GET /auth/google/start`, `GET /auth/microsoft/start` -> 302 to provider. Callback lands on `/` (or `/?auth_error=private|failed`).
- `POST /auth/logout` -> 204.
- `GET /auth/dev?as=N` -> dev-only login as the active member in slot N (only when `AUTH_DEV_LOGIN=1` and not production) -> 302 `/`.
- `GET /api/config` (no auth) -> `{ "providers": {"google": bool, "microsoft": bool}, "devLogin": bool, "appName": "Tandem",
   "devMembers"?: [ { "slot": 1, "name": "Alex" } ] }` (`devMembers` only when dev login is on).
- The OAuth callback signs in active members only, matched by provider and email in the members table (later sign-ins match
  on the provider's subject). Anyone else gets `?auth_error=private`.

## Core
- `GET /api/me` -> `{ "me": Member, "members": [Member], "ai": bool, "vapidPublicKey": "..." | null,
   "settings": Settings, "today": "YYYY-MM-DD", "now": "ISO" }`
  Settings: `{ "notifyAssigned": true, "notifyDue": true, "notifyPartnerDone": false, "digest": true,
   "digestTime": "07:30", "aiEnabled": true }` (first 5 per member; `aiEnabled` household-wide).
- `GET /api/members` -> `{ members: [Member] }` (active members only).
- `PATCH /api/settings` body: any subset of Settings -> `{ settings }`. `aiEnabled` needs an admin (403 `forbidden`).

## Members
- `POST /api/members` (admin) body `{ name, provider: "google" | "microsoft", email, initial?, color?, role? }` -> `{ member }`.
  The person can sign in with that account from now on; no email is sent. New people are `member` unless `role: "admin"`.
  Errors: 403 `forbidden`, 409 `member_exists`, `household_full`, `name_taken`, `color_taken`.
- `PATCH /api/members/:id` body: yourself `{ name?, initial?, color? }`; an admin may also send `role`, and `provider` and
  `email` while the person is `invited` -> `{ member }`. Errors: 403 `forbidden`, 409 `name_taken`, `color_taken`,
  `last_admin`, `already_signed_in`, `member_exists`.
- `POST /api/members/:id/remove` (admin) body `{ reassignTo?: "anyone" | memberId }` (default `anyone`) -> `{ ok: true, moved: n }`.
  The person is signed out at once and cannot sign in again; their open tasks go to `reassignTo`; they leave every group and
  rota; their Tandem events are deleted from their calendar. Done tasks and history keep their name.
  Errors: 403, 404, 409 `cannot_remove_self`, `last_admin`.

## Tasks
- `GET /api/tasks?scope=open|done|all` (default open; done = completed in the last 14 days) -> `{ tasks: [Task] }`.
- `POST /api/tasks` body: `{ title, notes?, who, assigneeId?, memberIds?, dueDate?, dueTime?, durationMin?, repeat?: { rrule, mode? },
   calendar?: bool, subtasks?: [string] }` -> `{ task }`. `assigneeId` omitted with who=member means "me".
   `calendar` defaults to true when `dueDate` is set.
   `memberIds` (active member ids, no duplicates, max 12, or null): with `either`, none, an empty list or everyone means the
   whole household, one id makes it a one-person task, two or more narrow it to that group. With `turns`, the rota in order
   (at least two people; default: the series' rota, else everyone); `assigneeId` must be in it. Ignored for `member`.
   On PATCH, `memberIds` without `who` applies to the current mode (400 for a one-person task).
- `GET /api/tasks/:id` -> `{ task, activity: [ { id, text, at, source } ] }` (`text` is ready to show, e.g. "Sam completed this").
- `PATCH /api/tasks/:id` body: `{ rev, ...any of the create fields }` -> `{ task }` (409 `conflict` if rev is stale, with `{ task }` = current).
  Setting `repeat: null` stops the series.
- `POST /api/tasks/:id/complete` -> `{ task, next: Task | null }`
- `POST /api/tasks/:id/reopen` -> `{ task }` (also deletes the auto-created next instance if untouched)
- `POST /api/tasks/:id/claim` -> `{ task }` (anyone -> me)
- `POST /api/tasks/:id/snooze` body `{ days: 1 | 7 }` -> `{ task }`
- `DELETE /api/tasks/:id` -> `{ ok: true }` ; `POST /api/tasks/:id/restore` -> `{ task }` (undo delete within 1 day)
- `POST /api/tasks/:id/subtasks` body `{ title }` -> `{ task }` ; `PATCH /api/subtasks/:sid` body `{ title?, done? }` -> `{ task }` ;
  `DELETE /api/subtasks/:sid` -> `{ task }`
- `POST /api/tasks/:id/calendar/attach` -> `{ task }` ("Add back to calendar" after a detach)

## Week / calendar
- `GET /api/week?from=YYYY-MM-DD&days=7` -> `{ busy: { "<memberId>": [ { "start": ISO, "end": ISO } ] },
   slots: [ { "id": "sl_...", "start": ISO, "end": ISO, "memberIds": ["m_.."] } ] }` (`busy` has a key per active member;
   slots are 30+ min within awake hours 07:00-21:30: times when everyone is free come first, then times when one member is
   free; `memberIds` lists who is free; busy blocks never carry titles).
- `POST /api/calendar/resync` -> `{ ok: true }`

## AI (all return proposals; nothing changes until apply)
- `POST /api/ai/parse` body `{ text }` -> `{ parsed: { title, who, assigneeId, memberIds, dueDate, dueTime, durationMin, repeat, calendar },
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
  `{"type":"toast","text":"Sam completed Costco run"}`. Comment heartbeat every 25 s. `{"type":"me"}` is also sent when
  the member list changes, with a toast such as "Alex added Jordan to the household" or "Alex removed Jordan from the household".

## Static
- `/` serves `web/index.html`; `/t/:id` also serves it (deep link opens the task sheet). `/manifest.webmanifest`, `/sw.js`, `/icons/*`.
- `GET /healthz` -> `{ ok: true }` (no auth).
