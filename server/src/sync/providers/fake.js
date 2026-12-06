// In-memory CalendarProvider for tests and local dev (CALENDAR_PROVIDER=fake).
// It behaves like the real ones where it matters: idempotent creates, etags, incremental cursors that include
// our own writes (echoes), and test hooks to simulate people editing their calendars or the provider failing.
import { CalendarNotFoundError, CursorExpired, NotFoundError, ReauthRequiredError, RetryableError, errorForStatus } from '../errors.js';

export class FakeCalendarProvider {
  constructor({ clock } = {}) {
    this.clock = clock || { now: () => new Date() };
    this.calendars = new Map(); // calendarId -> { accountId, name, events: Map, log: [] }
    this.idem = new Map(); // `${calendarId}|${key}` -> eventId
    this.busy = new Map(); // accountId -> [{start,end}]
    this.calls = [];
    this.seq = 0;
    this.cursorEpoch = 0;
    this.n = 0;
    this.failures = [];
    this.revoked = new Set();
  }

  // ----- test hooks ----------------------------------------------------------------------------------------------
  /**
   * The next provider call fails with this HTTP status ('network' for a dropped connection).
   * opts.op limits it to one operation (ensure, create, update, delete, list, freebusy).
   * opts.afterApply: the write happens, then the error is thrown (a lost response).
   */
  failNext(status = 503, opts = {}) { this.failures.push({ status, ...opts }); }
  /** Every cursor issued so far stops working (like Google's 410 GONE). */
  expireCursor() { this.cursorEpoch++; }
  /** The account's refresh token is revoked: every call needs a reconnect. Without an id, all accounts. */
  revokeToken(accountId = '*') { this.revoked.add(accountId); }
  restoreToken(accountId = '*') { this.revoked.delete(accountId); }
  setBusy(accountId, intervals) { this.busy.set(accountId, intervals); }

  /** A person drags the event: timed { start, end } instants, or all-day { date }. */
  userMoves(eventId, change) {
    const { cal, ev } = this.#find(eventId);
    if (change.date) Object.assign(ev, { allDay: true, start: change.date, end: addDay(change.date) });
    else Object.assign(ev, { allDay: false, start: change.start, end: change.end || new Date(Date.parse(change.start) + 30 * 60000).toISOString() });
    this.#touch(cal, ev);
  }
  userDeletes(eventId) {
    const { cal, ev } = this.#find(eventId);
    ev.deleted = true;
    this.#touch(cal, ev);
  }

  /** Live (not deleted) events, for assertions. */
  events(accountId) {
    const out = [];
    for (const [calId, cal] of this.calendars) {
      if (accountId && cal.accountId !== accountId) continue;
      for (const ev of cal.events.values()) if (!ev.deleted) out.push({ calendarId: calId, ...ev });
    }
    return out;
  }
  writes() { return this.calls.filter((c) => ['create', 'update', 'delete'].includes(c.op)); }

  // ----- CalendarProvider ------------------------------------------------------------------------------------------
  async ensureHouseholdCalendar(acct) {
    const fail = this.#gate(acct, 'ensure');
    if (acct.householdCalendarId && this.calendars.has(acct.householdCalendarId)) return { calendarId: acct.householdCalendarId };
    // Like Google/Graph: an existing "Household" calendar of this account is reused, so a lost response is harmless.
    let calendarId = [...this.calendars].find(([, c]) => c.accountId === acct.id && c.name === 'Household')?.[0];
    if (!calendarId) {
      calendarId = `cal_${++this.n}`;
      this.calendars.set(calendarId, { accountId: acct.id, name: 'Household', events: new Map(), log: [] });
    }
    if (fail) throw fail;
    return { calendarId };
  }

  async upsertEvent(acct, calendarId, ev, { eventId, idempotencyKey }) {
    const cal = this.calendars.get(calendarId);
    if (!cal) { this.#gate(acct, 'create'); throw new CalendarNotFoundError('calendar gone', { status: 404 }); }
    if (eventId) {
      const fail = this.#gate(acct, 'update', { eventId });
      const cur = cal.events.get(eventId);
      if (!cur || cur.deleted) throw new NotFoundError('event gone', { status: 404 });
      Object.assign(cur, copy(ev));
      this.#touch(cal, cur);
      if (fail) throw fail;
      return { eventId, etag: cur.etag };
    }
    const fail = this.#gate(acct, 'create', { idempotencyKey });
    const key = `${calendarId}|${idempotencyKey}`;
    let id = this.idem.get(key);
    if (id && cal.events.has(id)) {
      const cur = cal.events.get(id);
      Object.assign(cur, copy(ev), { deleted: false });
      this.#touch(cal, cur);
    } else {
      id = `ev_${++this.n}`;
      this.idem.set(key, id);
      const cur = { id, ...copy(ev), deleted: false };
      cal.events.set(id, cur);
      this.#touch(cal, cur);
    }
    if (fail) throw fail;
    return { eventId: id, etag: cal.events.get(id).etag };
  }

  async deleteEvent(acct, calendarId, eventId) {
    const fail = this.#gate(acct, 'delete', { eventId });
    const cal = this.calendars.get(calendarId);
    const cur = cal && cal.events.get(eventId);
    if (cur && !cur.deleted) { cur.deleted = true; this.#touch(cal, cur); }
    if (fail) throw fail;
  }

  async listChanges(acct, calendarId, cursor) {
    this.#gate(acct, 'list');
    const cal = this.calendars.get(calendarId);
    if (!cal) throw new CalendarNotFoundError('calendar gone', { status: 404 });
    const next = `${this.cursorEpoch}:${this.seq}`;
    if (!cursor) {
      const changes = [...cal.events.values()].filter((e) => !e.deleted).map(change);
      return { changes, nextCursor: next, fullResync: true, window: null };
    }
    const [epoch, since] = cursor.split(':').map(Number);
    if (epoch !== this.cursorEpoch) throw new CursorExpired('cursor expired', { status: 410 });
    const latest = new Map();
    for (const entry of cal.log) if (entry.seq > since) latest.set(entry.id, entry.id);
    const changes = [...latest.keys()].map((id) => change(cal.events.get(id)));
    return { changes, nextCursor: next, fullResync: false };
  }

  async freeBusy(acct, from, to) {
    this.#gate(acct, 'freebusy');
    return (this.busy.get(acct.id) || []).filter((b) => b.end > from && b.start < to);
  }

  // ----- internals -------------------------------------------------------------------------------------------------
  #gate(acct, op, extra = {}) {
    this.calls.push({ op, accountId: acct.id, ...extra });
    if (this.revoked.has('*') || this.revoked.has(acct.id)) throw new ReauthRequiredError('invalid_grant', { status: 400 });
    const i = this.failures.findIndex((x) => !x.op || x.op === op);
    if (i < 0) return null;
    const [f] = this.failures.splice(i, 1);
    const err = f.status === 'network' ? new RetryableError('network down') : errorForStatus(f.status, `fake ${f.status}`, f.retryAfter);
    if (f.afterApply) return err; // the caller applies the write, then throws this
    throw err;
  }
  #find(eventId) {
    for (const cal of this.calendars.values()) if (cal.events.has(eventId)) return { cal, ev: cal.events.get(eventId) };
    throw new Error(`No fake event ${eventId}`);
  }
  #touch(cal, ev) {
    ev.etag = `"e${++this.n}"`;
    cal.log.push({ seq: ++this.seq, id: ev.id });
  }
}

function copy(ev) {
  return { title: ev.title, description: ev.description, allDay: ev.allDay, start: ev.start, end: ev.end, transparent: ev.transparent, reminder: ev.reminder };
}
function change(ev) {
  return { eventId: ev.id, deleted: !!ev.deleted, etag: ev.etag, allDay: ev.allDay, start: ev.start, end: ev.end };
}
function addDay(date) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
}
