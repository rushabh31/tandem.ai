---
layout: page
title: Operations
permalink: /operations.html
---

*Backup, restore and update.*

* TOC
{:toc}

## What to back up

Everything Tandem needs lives in two folders next to `docker-compose.yml`, plus your `.env`:

| Path | Contents | Sensitive? |
|---|---|---|
| `data/tandem.db` | The database: tasks, members, settings, sync state, OAuth tokens (encrypted). | Yes |
| `data/backups/` | Nightly and pre-migration copies of the database. | Yes |
| `secrets/` | The key that decrypts the tokens, and the Web Push keys. | Yes |
| `.env` | Settings, OAuth client secrets, the optional Anthropic key. | Yes |

Back up `data/`, `secrets/` and `.env` **together** and keep the copies private: the database holds encrypted
tokens and `secrets/` holds the key that decrypts them. A NAS snapshot or a nightly copy of the whole project
folder (for example `/srv/tandem`) to another disk covers all of it.

## Automatic database backups

- Every night at **02:45** household time, Tandem writes `data/backups/tandem-YYYYMMDD.db` with SQLite's online
  backup, checks it with `PRAGMA integrity_check`, and keeps the newest **14**.
- Before applying a database migration it writes `data/backups/pre-migrate-<timestamp>.db` (newest 5 kept).
- At 03:00 a nightly repair makes sure every repeating task has its next occurrence, re-queues calendar sync and
  prunes old sync jobs and expired sessions.

These copies live on the same disk as the database, so still copy them somewhere else.

## Restore

```sh
cd /srv/tandem
docker compose stop tandem
cp data/backups/tandem-YYYYMMDD.db data/tandem.db
rm -f data/tandem.db-wal data/tandem.db-shm
docker compose start tandem
```

Then open **Settings > Sync calendars now** so the Household calendars match the restored tasks.

To move Tandem to another machine, copy the whole project folder (including `data/`, `secrets/` and `.env`),
keep the ownership (`chown -R 1000:1000 data secrets`), and run `docker compose up -d --build` there. If
`PUBLIC_URL` stays the same, nothing else changes.

## Update

```sh
cd /srv/tandem
git pull
docker compose up -d --build
docker compose logs -f tandem        # migrations are logged at start
```

Database migrations run at start-up, each in its own transaction, right after the automatic pre-migration backup.

To roll back, check out the previous version (`git checkout <tag-or-commit>`), restore the matching
`pre-migrate-*.db` as shown above, and rebuild.

Optionally, bump the image tag in `docker-compose.yml` (both services, for example `tandem:0.1.2`) before
building, so the previous image stays available for a quick rollback.

## Routine checks

| Check | How |
|---|---|
| Is it up? | `curl -fsS http://127.0.0.1:8080/healthz` returns `{"ok":true}`; `docker compose ps` shows `healthy`. |
| Logs | `docker compose logs --since 1h tandem` |
| Calendar connections | **Settings > Members / Calendars** in the app shows "connected" or "needs a reconnect" per person. |
| Microsoft secret expiry | Renew `MS_CLIENT_SECRET` before the date you noted (see [Microsoft setup](microsoft.md#2-create-a-client-secret)). |
| Disk | `data/` grows slowly for a household. Old backups are pruned automatically. |

## Uninstall

```sh
cd /srv/tandem
docker compose down
```

Then delete the folder. Each person can remove the **Household** calendar from their own calendar and revoke
access in their Google or Microsoft account settings.
