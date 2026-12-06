// Inbound calendar sync, polled every 3 minutes per connected account, Household calendar only.
// Only time changes and deletions flow back; titles and notes are owned by Tandem.
import { nowIso, instantToLocal, minutesBetween } from '../lib/time.js';
import { buildEvent, hashEvent } from './eventmap.js';
import { CalendarNotFoundError, CursorExpired, ReauthRequiredError } from './errors.js';

export function createInbound(ctx) {
  const { db, clock, config } = ctx;
  const q = {
    linkByEvent: db.prepare('SELECT * FROM calendar_links WHERE account_id = ? AND event_id = ?'),
    linksOfAccount: db.prepare("SELECT * FROM calendar_links WHERE account_id = ? AND status = 'linked' AND event_id IS NOT NULL"),
    jobPending: db.prepare("SELECT 1 FROM sync_jobs WHERE task_id = ? AND account_id = ? AND state IN ('queued', 'running') LIMIT 1"),
    setEtag: db.prepare('UPDATE calendar_links SET etag = ?, updated_at = ? WHERE id = ?'),
    moved: db.prepare('UPDATE calendar_links SET etag = ?, pushed_start = ?, pushed_end = ?, last_pushed_hash = ?, updated_at = ? WHERE id = ?'),
    detach: db.prepare("UPDATE calendar_links SET status = 'detached', updated_at = ? WHERE id = ?"),
  };

  /** Provider change -> task fields in household time. */
  function toTaskTime(ch) {
    if (ch.allDay) return { dueDate: String(ch.start).slice(0, 10), dueTime: null, durationMin: null };
    const s = instantToLocal(ch.start, config.tz);
    const dur = ch.end ? minutesBetween(ch.start, ch.end) : null;
    return { dueDate: s.date, dueTime: s.time, durationMin: dur && dur > 0 && dur <= 24 * 60 ? dur : null };
  }

  function detach(link, acct) {
    q.detach.run(nowIso(clock), link.id);
    ctx.tasks.noteDetached(link.task_id, acct);
  }

  function applyChange(acct, ch) {
    const link = q.linkByEvent.get(acct.id, ch.eventId);
    if (!link || link.status === 'detached') return false; // not ours, or already let go
    if (!ctx.members.get(acct.member_id)) return false; // a removed member's calendar no longer moves household tasks
    if (ch.deleted) { detach(link, acct); return true; }
    if (ch.etag && ch.etag === link.etag) return false; // our own write echoing back
    if (q.jobPending.get(link.task_id, acct.id)) return false; // the app's pending change wins
    const sameTime = ch.allDay
      ? String(ch.start).slice(0, 10) === link.pushed_start && String(ch.end).slice(0, 10) === link.pushed_end
      : link.pushed_start && Date.parse(ch.start) === Date.parse(link.pushed_start) && Date.parse(ch.end) === Date.parse(link.pushed_end);
    if (sameTime) { q.setEtag.run(ch.etag, nowIso(clock), link.id); return false; } // e.g. a title edit: ignored
    const row = ctx.tasks.applyCalendarMove(link.task_id, toTaskTime(ch), acct);
    if (!row) { q.setEtag.run(ch.etag, nowIso(clock), link.id); return false; }
    // The event already shows the new time: record it so no outbound write follows for this account.
    const ev = buildEvent(row, ctx.tasks.subtasksOf(row.id), {
      tz: config.tz, publicUrl: config.publicUrl, reminderMinutes: ctx.settings.household().reminderMinutes, audienceLabel: ctx.tasks.audienceLabelFor(row),
    });
    q.moved.run(ch.etag, ev.start, ev.end, hashEvent(ev), nowIso(clock), link.id);
    ctx.outbox.enqueueForTask(row.id); // other calendars (an "anyone" task) follow; this one is a no-op by hash
    return true;
  }

  const api = {
    async pollAccount(acct) {
      if (acct.status !== 'ok' || !acct.household_calendar_id) return { changed: 0 };
      const provider = ctx.providers.for(acct.provider);
      const actx = ctx.accounts.context(acct);
      let res;
      try {
        try {
          res = await provider.listChanges(actx, acct.household_calendar_id, acct.sync_cursor || null);
        } catch (err) {
          if (!(err instanceof CursorExpired)) throw err;
          ctx.log.info({ account: acct.id }, 'sync cursor expired; full resync');
          res = await provider.listChanges(actx, acct.household_calendar_id, null);
          res.fullResync = true;
        }
      } catch (err) {
        if (err instanceof ReauthRequiredError) { ctx.accounts.markNeedsReauth(acct, err.message); return { changed: 0 }; }
        if (err instanceof CalendarNotFoundError) {
          // The whole Household calendar was deleted: recreate it and push every open task again.
          ctx.accounts.setCalendar(acct.id, null);
          ctx.accounts.setCursor(acct.id, null);
          db.prepare('DELETE FROM calendar_links WHERE account_id = ?').run(acct.id);
          ctx.outbox.enqueueForAccount(acct.id);
          return { changed: 0 };
        }
        throw err;
      }
      let changed = 0;
      const seen = new Set();
      for (const ch of res.changes) {
        seen.add(ch.eventId);
        if (applyChange(acct, ch)) changed++;
      }
      if (res.fullResync && !res.partial) {
        // A full listing also reveals deletions we missed while the cursor was gone.
        const w = res.window;
        for (const link of q.linksOfAccount.all(acct.id)) {
          if (seen.has(link.event_id)) continue;
          if (w && link.pushed_start && (link.pushed_start < w.from || link.pushed_start > w.to)) continue;
          if (q.jobPending.get(link.task_id, acct.id)) continue;
          detach(link, acct);
          changed++;
        }
      }
      ctx.accounts.setCursor(acct.id, res.nextCursor || null);
      if (changed) ctx.bus.publish({ type: 'tasks' });
      return { changed };
    },

    async pollAll() {
      let changed = 0;
      for (const acct of ctx.accounts.active()) {
        try {
          changed += (await api.pollAccount(acct)).changed;
        } catch (err) {
          ctx.log.warn({ account: acct.id, status: err.status, msg: err.message }, 'calendar poll failed');
        }
      }
      return changed;
    },

    /** "Resync calendars": full reconcile for one member. */
    resetCursor(acct) {
      ctx.accounts.setCursor(acct.id, null);
    },
  };
  return api;
}
