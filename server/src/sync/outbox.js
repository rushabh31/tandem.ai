// Outbound calendar sync: an idempotent, coalescing outbox in SQLite.
// A job carries no payload; it means "make this account's event match the task now", so replays are harmless.
import { newId } from '../ids.js';
import { nowIso } from '../lib/time.js';
import { buildEvent, hashEvent } from './eventmap.js';
import { CalendarNotFoundError, NotFoundError, ReauthRequiredError } from './errors.js';

const MAX_ATTEMPTS = 8;
const BACKOFF_MS = [30e3, 120e3, 600e3, 3600e3, 6 * 3600e3];

export function backoffMs(attempt, random = Math.random) {
  const base = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
  return Math.round(base * (0.9 + random() * 0.2));
}

export function createOutbox(ctx) {
  const { db, clock, config } = ctx;
  const q = {
    task: db.prepare('SELECT * FROM tasks WHERE id = ?'),
    upsertJob: db.prepare(`INSERT INTO sync_jobs (task_id, account_id, state, attempts, run_after, created_at, updated_at)
      VALUES (?, ?, 'queued', 0, ?, ?, ?)
      ON CONFLICT(task_id, account_id) WHERE state = 'queued' DO UPDATE SET updated_at = excluded.updated_at`),
    due: db.prepare(`SELECT j.* FROM sync_jobs j JOIN accounts a ON a.id = j.account_id
      WHERE j.state = 'queued' AND j.run_after <= ? AND a.status = 'ok' ORDER BY j.run_after, j.id LIMIT ?`),
    claim: db.prepare("UPDATE sync_jobs SET state = 'running', updated_at = ? WHERE id = ? AND state = 'queued'"),
    finish: db.prepare("UPDATE sync_jobs SET state = ?, last_error = ?, updated_at = ? WHERE id = ?"),
    otherQueued: db.prepare("SELECT * FROM sync_jobs WHERE task_id = ? AND account_id = ? AND state = 'queued' AND id != ?"),
    requeue: db.prepare("UPDATE sync_jobs SET state = 'queued', attempts = ?, run_after = ?, last_error = ?, updated_at = ? WHERE id = ?"),
    bumpOther: db.prepare('UPDATE sync_jobs SET attempts = MAX(attempts, ?), run_after = MAX(run_after, ?) WHERE id = ?'),
    deleteJob: db.prepare('DELETE FROM sync_jobs WHERE id = ?'),
    resetRunning: db.prepare("UPDATE sync_jobs SET state = 'queued' WHERE state = 'running' AND NOT EXISTS (SELECT 1 FROM sync_jobs s2 WHERE s2.task_id = sync_jobs.task_id AND s2.account_id = sync_jobs.account_id AND s2.state = 'queued')"),
    dropRunning: db.prepare("DELETE FROM sync_jobs WHERE state = 'running'"),
    link: db.prepare('SELECT * FROM calendar_links WHERE task_id = ? AND account_id = ?'),
    linksOfTask: db.prepare('SELECT account_id FROM calendar_links WHERE task_id = ?'),
    linksOfAccount: db.prepare('SELECT task_id FROM calendar_links WHERE account_id = ?'),
    openTasks: db.prepare("SELECT * FROM tasks WHERE deleted_at IS NULL AND status = 'open' AND calendar_on = 1 AND due_date IS NOT NULL"),
    insertLink: db.prepare(`INSERT INTO calendar_links (id, task_id, account_id, calendar_id, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?)`),
    linked: db.prepare(`UPDATE calendar_links SET event_id = ?, etag = ?, last_pushed_hash = ?, pushed_start = ?, pushed_end = ?,
      status = 'linked', error = NULL, updated_at = ? WHERE id = ?`),
    setLinkStatus: db.prepare('UPDATE calendar_links SET status = ?, error = ?, updated_at = ? WHERE id = ?'),
    deleteLink: db.prepare('DELETE FROM calendar_links WHERE id = ?'),
    pruneDone: db.prepare("DELETE FROM sync_jobs WHERE state IN ('done', 'dead') AND updated_at < ?"),
  };
  let running = null;

  const now = () => nowIso(clock);

  function upsertJob(taskId, accountId) {
    const ts = now();
    q.upsertJob.run(taskId, accountId, ts, ts, ts);
  }

  function requeue(job, attempts, runAfter, error) {
    const other = q.otherQueued.get(job.task_id, job.account_id, job.id);
    if (other) {
      q.bumpOther.run(attempts, runAfter, other.id);
      q.deleteJob.run(job.id);
    } else {
      q.requeue.run(attempts, runAfter, error, now(), job.id);
    }
  }

  async function ensureCalendar(acct, provider) {
    if (acct.household_calendar_id) return acct.household_calendar_id;
    const { calendarId } = await provider.ensureHouseholdCalendar(ctx.accounts.context(acct));
    ctx.accounts.setCalendar(acct.id, calendarId);
    acct.household_calendar_id = calendarId;
    return calendarId;
  }

  /** Bring one (task, account) pair in line. Returns true when something visible changed. */
  async function processJob(job) {
    const acct = ctx.accounts.get(job.account_id);
    const provider = ctx.providers.for(acct.provider);
    const actx = () => ctx.accounts.context(acct);
    const task = q.task.get(job.task_id);
    let link = q.link.get(job.task_id, job.account_id);
    const wanted = task && ctx.targets.accounts(task).some((a) => a.id === acct.id);

    if (!wanted) {
      if (!link) return false;
      if (link.event_id && link.status !== 'detached') await provider.deleteEvent(actx(), link.calendar_id, link.event_id);
      q.deleteLink.run(link.id);
      return true;
    }
    if (link && link.status === 'detached') return false; // removed by a person in their calendar: never recreate

    const calendarId = await ensureCalendar(acct, provider);
    if (link && link.calendar_id !== calendarId) { q.deleteLink.run(link.id); link = null; } // calendar was recreated
    const ev = buildEvent(task, ctx.tasks.subtasksOf(task.id), {
      tz: config.tz,
      publicUrl: config.publicUrl,
      reminderMinutes: ctx.settings.household().reminderMinutes,
      audienceLabel: ctx.tasks.audienceLabelFor(task),
    });
    const hash = hashEvent(ev);
    if (link && link.status === 'linked' && link.event_id && link.last_pushed_hash === hash) return false;
    if (!link) {
      const id = newId('cl');
      q.insertLink.run(id, task.id, acct.id, calendarId, now(), now());
      link = q.link.get(task.id, acct.id);
    }
    let res;
    try {
      res = await provider.upsertEvent(actx(), calendarId, ev, { eventId: link.event_id, idempotencyKey: link.id });
    } catch (err) {
      if (err instanceof NotFoundError && link.event_id) {
        // The event vanished between polls: a person deleted it. Same rule as an inbound delete.
        q.setLinkStatus.run('detached', null, now(), link.id);
        ctx.tasks.noteDetached(task.id, acct);
        return true;
      }
      if (err instanceof CalendarNotFoundError) {
        ctx.accounts.setCalendar(acct.id, null); // recreated on the retry
        acct.household_calendar_id = null;
      }
      throw err;
    }
    q.linked.run(res.eventId, res.etag ?? null, hash, ev.start, ev.end, now(), link.id);
    return true;
  }

  async function runBatch(limit) {
    await null; // always yield first, so the caller has set the guard before any work starts
    let changed = 0;
    for (const job of q.due.all(now(), limit)) {
      if (q.claim.run(now(), job.id).changes === 0) continue;
      try {
        if (await processJob(job)) changed++;
        q.finish.run('done', null, now(), job.id);
      } catch (err) {
        const acct = ctx.accounts.get(job.account_id);
        if (err instanceof ReauthRequiredError) {
          requeue(job, job.attempts, now(), 'needs_reauth'); // paused, not failed: drains after reconnect
          ctx.accounts.markNeedsReauth(acct, err.message);
          changed++;
          continue;
        }
        const attempts = job.attempts + 1;
        const msg = String(err.message || err).slice(0, 300);
        ctx.log.warn({ job: job.id, task: job.task_id, attempts, status: err.status }, 'calendar sync failed');
        if (attempts >= MAX_ATTEMPTS) {
          q.finish.run('dead', msg, now(), job.id);
          const link = q.link.get(job.task_id, job.account_id);
          if (link) q.setLinkStatus.run('error', msg, now(), link.id);
          changed++;
        } else {
          const delay = err.retryAfterMs != null ? err.retryAfterMs : backoffMs(attempts);
          requeue(job, attempts, new Date(clock.now().getTime() + delay).toISOString(), msg);
        }
      }
    }
    if (changed) ctx.bus.publish({ type: 'tasks' });
    return changed;
  }

  const api = {
    /** Queue a sync for every account that should hold the task's event, or still holds one. */
    enqueueForTask(taskId) {
      const task = q.task.get(taskId);
      const ids = new Set(ctx.targets.accounts(task).map((a) => a.id));
      for (const l of q.linksOfTask.all(taskId)) ids.add(l.account_id);
      for (const id of ids) upsertJob(taskId, id);
    },

    /** After a (re)connect or a resync request: everything that should be in this account's calendar. */
    enqueueForAccount(accountId) {
      db.transaction(() => {
        for (const t of q.openTasks.all()) if (ctx.targets.accounts(t).some((a) => a.id === accountId)) upsertJob(t.id, accountId);
        for (const l of q.linksOfAccount.all(accountId)) upsertJob(l.task_id, accountId);
      })();
    },

    /** Nightly repair: re-check every open task (the content hash makes no-op checks free). */
    enqueueAll() {
      db.transaction(() => { for (const t of q.openTasks.all()) api.enqueueForTask(t.id); })();
    },

    /** Jobs left 'running' by a crash go back to the queue at start-up. */
    recover() {
      db.transaction(() => { q.resetRunning.run(); q.dropRunning.run(); })();
    },

    prune() {
      q.pruneDone.run(new Date(clock.now().getTime() - 7 * 86400e3).toISOString());
    },

    /** Process due jobs one at a time (so at most one call per member is in flight). */
    async runDue({ limit = 50 } = {}) {
      if (running) return running;
      const run = runBatch(limit);
      running = run;
      // Clear the guard only when this run settles (a run with nothing due settles almost at once).
      run.finally(() => { if (running === run) running = null; }).catch(() => {});
      return run;
    },

    /** For tests and the HTTP smoke: run until nothing due is left. */
    async drain(max = 20) {
      for (let i = 0; i < max; i++) {
        await api.runDue();
        if (!q.due.all(now(), 1).length) return;
      }
    },
  };
  return api;
}
