---
layout: page
title: Tandem
permalink: /
---

**Run the house together.** Tandem is a small, self-hosted task app for a two-person household. You share and
assign chores, they repeat on their own, and every task with a date shows up in each person's own Google or
Outlook calendar.

<div class="hero">
  <img src="assets/demo.gif" alt="Tandem demo: completing a task, the Household and Week views, and quick add">
</div>

## Why Tandem

- **Made for two.** Every task belongs to one person, to "either of us", or alternates between you ("take turns").
- **Lives in your calendar.** Tandem creates a calendar called **Household** in each person's own Google Calendar or
  Outlook.com calendar and keeps it in sync both ways. Drag the event to another day and the task moves with it.
- **Fast to add.** Type `trash out every tue 8pm sam` and the title, person, time and repeat are filled in. No AI
  needed for that.
- **Fair by default.** The Household view shows who has what this week and how balanced it is.
- **Private.** It runs on your own server. Tandem only reads *when* you are busy, never what your events are.
- **Optional assistant.** Add an Anthropic API key to get suggestions (break a job into steps, balance the week,
  plan tasks into free time). It only ever proposes; nothing changes until someone taps Apply.

<div class="shots">
  <img src="assets/screenshot-today.png" alt="Today view">
  <img src="assets/screenshot-household.png" alt="Household view">
  <img src="assets/screenshot-week.png" alt="Week view">
  <img src="assets/screenshot-quickadd.png" alt="Quick add">
</div>

On a wider screen the same app switches to a desktop layout:

![Desktop layout](assets/screenshot-desktop.png)

## Set it up

1. [Getting started](getting-started.md): install with Docker Compose, put it behind HTTPS, first sign-in.
2. [Google setup](google.md) and/or [Microsoft setup](microsoft.md): create the OAuth client for each provider you use.
3. [Configuration reference](configuration.md): every setting in `.env`.
4. [AI assistant](ai.md) (optional).

Running it day to day: [Backup, restore and update](operations.md), [Troubleshooting](troubleshooting.md),
[Security model](security.md). For developers: [API reference](api.md) and [Development](development.md).

## What you need

- A Linux machine or NAS that is always on, with Docker and Docker Compose.
- A domain name (or subdomain) and HTTPS in front of the app: a reverse proxy such as Caddy or nginx, or a
  Cloudflare Tunnel. Google and Microsoft only send sign-ins back to https addresses (or `localhost`).
- For each person, a Google account or a personal Microsoft account (an Outlook.com or Live address).
- About 15 minutes for the Google and Microsoft console steps.

## How it fits together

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

One container serves the API, the frontend, two-way calendar sync, Web Push and the nightly jobs. Data lives in
one SQLite file. Signing in with Google or Microsoft is also what connects that person's calendar.

The source code is on GitHub: <https://github.com/rushabh31/tandem.ai>.
