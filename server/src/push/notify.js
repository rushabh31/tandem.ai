// Web Push notifications (VAPID). notification_log is both the dedupe log and a small queue: rows are scheduled with
// send_after (quiet hours push non-urgent ones to the morning) and sent once by flush().
import { sendNotification, setVapidDetails } from 'web-push';
import { newId } from '../ids.js';
import { inLocalRange, localNow, nowIso, time12, todayLocal, addDays, localToInstant } from '../lib/time.js';

const BUNDLE_MS = 2 * 60 * 1000;

export function createNotify(ctx, { sender } = {}) {
  const { db, clock, config, secrets } = ctx;
  let send = sender;
  if (!send) {
    setVapidDetails(config.vapidSubject, secrets.vapidPublic, secrets.vapidPrivate);
    send = (sub, payload) => sendNotification(sub, payload, { TTL: 6 * 3600 });
  }
  const q = {
    insert: db.prepare(`INSERT INTO notification_log (member_id, kind, task_id, dedupe_key, payload_json, send_after, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING`),
    pending: db.prepare('SELECT * FROM notification_log WHERE sent_at IS NULL AND send_after <= ? ORDER BY id LIMIT 100'),
    unsentBundle: db.prepare("SELECT * FROM notification_log WHERE member_id = ? AND kind = 'partner_done' AND sent_at IS NULL ORDER BY id DESC LIMIT 1"),
    updatePayload: db.prepare('UPDATE notification_log SET payload_json = ? WHERE id = ?'),
    markSent: db.prepare('UPDATE notification_log SET sent_at = ? WHERE id = ?'),
    subs: db.prepare('SELECT * FROM push_subscriptions WHERE member_id = ?'),
    subOk: db.prepare('UPDATE push_subscriptions SET last_ok_at = ? WHERE id = ?'),
    dropSub: db.prepare('DELETE FROM push_subscriptions WHERE id = ?'),
    upsertSub: db.prepare(`INSERT INTO push_subscriptions (id, member_id, endpoint, p256dh, auth, device_label, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET member_id = excluded.member_id, p256dh = excluded.p256dh,
      auth = excluded.auth, device_label = excluded.device_label`),
    deleteSub: db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND member_id = ?'),
    deleteSubsOf: db.prepare('DELETE FROM push_subscriptions WHERE member_id = ?'),
    deleteUnsentOf: db.prepare('DELETE FROM notification_log WHERE member_id = ? AND sent_at IS NULL'),
    openTimed: db.prepare("SELECT * FROM tasks WHERE status = 'open' AND deleted_at IS NULL AND due_date = ? AND due_time IS NOT NULL"),
    openAllDay: db.prepare("SELECT * FROM tasks WHERE status = 'open' AND deleted_at IS NULL AND due_date = ? AND due_time IS NULL"),
    overdue: db.prepare("SELECT * FROM tasks WHERE status = 'open' AND deleted_at IS NULL AND due_date < ?"),
    linked: db.prepare("SELECT COUNT(*) AS n FROM calendar_links WHERE task_id = ? AND status = 'linked'"),
  };

  const now = () => nowIso(clock);
  const recipients = (task) => ctx.tasks.audience(task);

  /** When may a non-urgent push go out? Now, or the end of quiet hours. */
  function sendAfter(urgent) {
    if (urgent) return now();
    const hh = ctx.settings.household();
    const local = localNow(clock, config.tz);
    if (!inLocalRange(local.toFormat('HH:mm'), hh.quietStart, hh.quietEnd)) return now();
    const day = local.toFormat('HH:mm') >= hh.quietStart ? addDays(local.toISODate(), 1) : local.toISODate();
    return localToInstant(day, hh.quietEnd, config.tz);
  }

  function schedule(memberId, kind, key, payload, { taskId = null, urgent = false, delayMs = 0 } = {}) {
    const after = new Date(Math.max(Date.parse(sendAfter(urgent)), clock.now().getTime() + delayMs)).toISOString();
    return q.insert.run(memberId, kind, taskId, key, JSON.stringify(payload), after, now()).changes > 0;
  }

  async function deliver(memberId, payload) {
    let sent = 0;
    for (const s of q.subs.all(memberId)) {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload));
        q.subOk.run(now(), s.id);
        sent++;
      } catch (err) {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) q.dropSub.run(s.id); // subscription is gone
        else ctx.log.warn({ status: err?.statusCode }, 'push delivery failed');
      }
    }
    return sent;
  }

  const api = {
    subscribe(memberId, sub, deviceLabel) {
      q.upsertSub.run(newId('ps'), memberId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, deviceLabel || null, now());
    },
    unsubscribe(memberId, endpoint) {
      q.deleteSub.run(endpoint, memberId);
    },
    subscriptions: (memberId) => q.subs.all(memberId),

    /** A removed member: drop their devices and anything still queued for them. */
    forgetMember(memberId) {
      q.deleteSubsOf.run(memberId);
      q.deleteUnsentOf.run(memberId);
    },

    async test(memberId) {
      return deliver(memberId, { title: 'Tandem', body: 'Notifications are working.', url: '/', tag: 'test' });
    },

    /** Task given to someone by someone else. */
    assigned(task, actorId) {
      const to = task.assignee_id;
      if (!to || to === actorId || !ctx.settings.member(to).notifyAssigned) return;
      const turn = task.who === 'turns';
      schedule(to, 'assigned', `assigned:${task.id}:${to}:${task.rev}`, {
        title: turn ? 'Your turn next' : `${ctx.members.name(actorId)} gave you a task`,
        body: task.title + (task.due_date ? ` (${task.due_date === todayLocal(clock, config.tz) ? 'today' : task.due_date}${task.due_time ? ', ' + time12(task.due_time) : ''})` : ''),
        url: `/t/${task.id}`,
        tag: `task-${task.id}`,
      }, { taskId: task.id });
    },

    /** Someone else finished something; bundled when several land within a couple of minutes. */
    partnerDone(task, actorId) {
      for (const m of ctx.members.list()) {
        if (m.id === actorId || !ctx.settings.member(m.id).notifyPartnerDone) continue;
        const open = q.unsentBundle.get(m.id);
        if (open) {
          const p = JSON.parse(open.payload_json);
          const n = (p.count || 1) + 1;
          q.updatePayload.run(JSON.stringify({ ...p, count: n, body: `${n} things are done.` }), open.id);
          continue;
        }
        schedule(m.id, 'partner_done', `done:${task.id}:${m.id}:${task.completed_at}`, {
          title: `${ctx.members.name(actorId)} finished something`, body: task.title, url: '/', tag: 'partner-done', count: 1,
        }, { taskId: task.id, delayMs: BUNDLE_MS });
      }
    },

    reauth(account, since) {
      schedule(account.member_id, 'reauth', `reauth:${account.id}:${since}`, {
        title: 'Reconnect your calendar', body: 'Tasks still work. Tap to reconnect so they show up in your calendar again.', url: '/', tag: 'reauth',
      }, { urgent: false });
    },

    /** Every 5 minutes: due soon (timed: within the reminder window; all-day: 09:00), overdue nudge at 18:00. */
    checkDue() {
      const hh = ctx.settings.household();
      const local = localNow(clock, config.tz);
      const date = local.toISODate();
      const hm = local.toFormat('HH:mm');
      const nowMs = clock.now().getTime();
      for (const t of q.openTimed.all(date)) {
        const startMs = Date.parse(localToInstant(t.due_date, t.due_time, config.tz));
        if (startMs <= nowMs || startMs - nowMs > hh.reminderMinutes * 60000) continue;
        if (hh.relyOnCalendarReminder && q.linked.get(t.id).n > 0) continue; // the calendar already buzzes
        for (const m of recipients(t)) {
          if (!ctx.settings.member(m).notifyDue) continue;
          schedule(m, 'due', `due:${t.id}:${t.due_date}:${t.due_time}:${m}`, { title: `Due at ${time12(t.due_time)}`, body: t.title, url: `/t/${t.id}`, tag: `task-${t.id}` }, { taskId: t.id, urgent: true });
        }
      }
      if (hm >= '09:00' && hm < '12:00') {
        for (const t of q.openAllDay.all(date)) {
          for (const m of recipients(t)) {
            if (!ctx.settings.member(m).notifyDue) continue;
            schedule(m, 'due', `due:${t.id}:${t.due_date}:allday:${m}`, { title: 'Today', body: t.title, url: `/t/${t.id}`, tag: `task-${t.id}` }, { taskId: t.id });
          }
        }
      }
      if (hm >= '18:00' && hm < '21:00') {
        for (const t of q.overdue.all(date)) {
          for (const m of recipients(t)) {
            if (!ctx.settings.member(m).notifyDue) continue;
            schedule(m, 'overdue', `overdue:${t.id}:${m}`, { title: 'Still open', body: `${t.title}. No stress.`, url: `/t/${t.id}`, tag: `task-${t.id}` }, { taskId: t.id });
          }
        }
      }
    },

    /** Every minute: each member's digest at their digest time (once a day). */
    async checkDigests() {
      const local = localNow(clock, config.tz);
      const hm = local.toFormat('HH:mm');
      for (const m of ctx.members.list()) {
        const s = ctx.settings.member(m.id);
        if (!s.digest || hm < s.digestTime) continue;
        if (hm > addMinutes(s.digestTime, 120)) continue; // missed by hours (server was down): skip today
        const key = `digest:${m.id}:${local.toISODate()}`;
        if (db.prepare('SELECT 1 FROM notification_log WHERE dedupe_key = ?').get(key)) continue;
        const d = await ctx.ai.digest(m.id);
        schedule(m.id, 'digest', key, { title: d.headline, body: d.body, url: '/', tag: 'digest' }, { urgent: true });
      }
    },

    /** Send whatever is due. */
    async flush() {
      let sent = 0;
      for (const row of q.pending.all(now())) {
        q.markSent.run(now(), row.id);
        const p = JSON.parse(row.payload_json);
        delete p.count;
        sent += await deliver(row.member_id, p);
      }
      return sent;
    },
  };
  return api;
}

function addMinutes(hhmm, n) {
  const [h, m] = hhmm.split(':').map(Number);
  const t = Math.min(23 * 60 + 59, h * 60 + m + n);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
