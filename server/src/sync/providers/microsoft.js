// Microsoft Graph adapter for personal (consumers) accounts. Writes only to the app's "Household" calendar;
// free/busy comes from calendarView showAs, because getSchedule is not available for personal accounts.
import { DateTime } from 'luxon';
import { CalendarNotFoundError, CursorExpired, NotFoundError, ProviderError } from '../errors.js';
import { providerFetch } from './http.js';

const BASE = 'https://graph.microsoft.com/v1.0';
const enc = encodeURIComponent;
const UTC_PREFER = { Prefer: 'outlook.timezone="UTC"' };
const WINDOWS_TZ = { 'America/New_York': 'Eastern Standard Time', 'America/Chicago': 'Central Standard Time', 'America/Denver': 'Mountain Standard Time', 'America/Los_Angeles': 'Pacific Standard Time', 'Europe/London': 'GMT Standard Time', 'Asia/Kolkata': 'India Standard Time', UTC: 'UTC' };
const BUSY = new Set(['busy', 'oof', 'tentative']);

/** Graph returns "2026-12-08T13:00:00.0000000" (UTC because of the Prefer header). */
const graphUtc = (s) => new Date(String(s).replace(/(\.\d{3})\d*$/, '$1') + (/[Zz]|[+-]\d\d:\d\d$/.test(s) ? '' : 'Z')).toISOString();

export function toGraphEvent(ev, { transactionId } = {}) {
  const body = {
    subject: ev.title,
    body: { contentType: 'text', content: ev.description },
    showAs: ev.transparent ? 'free' : 'busy',
    isReminderOn: ev.reminder.mode !== 'none',
    isAllDay: ev.allDay,
  };
  if (ev.reminder.mode === 'minutes') body.reminderMinutesBeforeStart = ev.reminder.minutes;
  if (ev.allDay) {
    const tz = WINDOWS_TZ[ev.timeZone] || 'UTC';
    body.start = { dateTime: `${ev.start}T00:00:00`, timeZone: tz };
    body.end = { dateTime: `${ev.end}T00:00:00`, timeZone: tz };
  } else {
    body.start = { dateTime: ev.start.replace(/Z$/, ''), timeZone: 'UTC' };
    body.end = { dateTime: ev.end.replace(/Z$/, ''), timeZone: 'UTC' };
  }
  if (transactionId) body.transactionId = transactionId;
  return body;
}

export function fromGraphItem(item) {
  if (item['@removed']) return { eventId: item.id, deleted: true, etag: null };
  if (item.isCancelled) return { eventId: item.id, deleted: true, etag: item.changeKey || null };
  return {
    eventId: item.id,
    deleted: false,
    etag: item.changeKey || null,
    allDay: !!item.isAllDay,
    start: item.isAllDay ? String(item.start.dateTime).slice(0, 10) : graphUtc(item.start.dateTime),
    end: item.isAllDay ? String(item.end.dateTime).slice(0, 10) : graphUtc(item.end.dateTime),
  };
}

export class MicrosoftCalendarProvider {
  constructor({ fetchImpl, clock } = {}) {
    this.fetchImpl = fetchImpl || fetch;
    this.clock = clock || { now: () => new Date() };
  }

  #call(acct, pathOrUrl, opts = {}) {
    const url = pathOrUrl.startsWith('https://') ? pathOrUrl : BASE + pathOrUrl;
    return providerFetch(acct, url, { ...opts, fetchImpl: this.fetchImpl });
  }

  async ensureHouseholdCalendar(acct) {
    if (acct.householdCalendarId) {
      try {
        await this.#call(acct, `/me/calendars/${enc(acct.householdCalendarId)}`);
        return { calendarId: acct.householdCalendarId };
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err;
      }
    }
    const { json: list } = await this.#call(acct, `/me/calendars?$filter=${enc("name eq 'Household'")}`);
    if (list?.value?.length) return { calendarId: list.value[0].id };
    const { json } = await this.#call(acct, '/me/calendars', { method: 'POST', body: { name: 'Household' } });
    return { calendarId: json.id };
  }

  async upsertEvent(acct, calendarId, ev, { eventId, idempotencyKey }) {
    if (eventId) {
      const { json } = await this.#call(acct, `/me/events/${enc(eventId)}`, { method: 'PATCH', body: toGraphEvent(ev) });
      return { eventId: json.id, etag: json.changeKey };
    }
    try {
      // transactionId makes a retried POST return the event created the first time instead of a duplicate.
      const { json } = await this.#call(acct, `/me/calendars/${enc(calendarId)}/events`, { method: 'POST', body: toGraphEvent(ev, { transactionId: idempotencyKey }) });
      return { eventId: json.id, etag: json.changeKey };
    } catch (err) {
      if (err instanceof NotFoundError) throw new CalendarNotFoundError('Household calendar not found', { status: err.status });
      throw err;
    }
  }

  async deleteEvent(acct, calendarId, eventId) {
    try {
      await this.#call(acct, `/me/events/${enc(eventId)}`, { method: 'DELETE' });
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }

  /**
   * calendarView delta over a fixed window. The window is baked into the delta token, so the cursor stores it and a new
   * round starts each month. Cursor format: JSON { link, windowStart }.
   */
  async listChanges(acct, calendarId, cursor) {
    const now = DateTime.fromJSDate(this.clock.now()).toUTC();
    let url;
    let windowStart;
    let window = null;
    if (cursor) {
      let c;
      try { c = JSON.parse(cursor); } catch { throw new CursorExpired('unreadable cursor'); }
      if (!c.link || !c.windowStart || c.windowStart.slice(0, 7) !== now.toISODate().slice(0, 7)) throw new CursorExpired('delta window rolled over');
      url = c.link;
      windowStart = c.windowStart;
    } else {
      const from = now.startOf('month').minus({ days: 30 });
      const to = now.plus({ days: 400 });
      windowStart = now.toISODate();
      window = { from: from.toISO(), to: to.toISO() };
      url = `${BASE}/me/calendars/${enc(calendarId)}/calendarView/delta?startDateTime=${enc(from.toISO())}&endDateTime=${enc(to.toISO())}`;
    }
    const changes = [];
    let deltaLink = null;
    while (url) {
      let json;
      try {
        ({ json } = await this.#call(acct, url, { headers: { ...UTC_PREFER, Prefer: 'outlook.timezone="UTC", odata.maxpagesize=50' } }));
      } catch (err) {
        if (cursor && err instanceof NotFoundError) throw new CursorExpired('delta token expired', { status: err.status });
        if (err instanceof NotFoundError) throw new CalendarNotFoundError('Household calendar not found', { status: 404 });
        if (err instanceof ProviderError && err.status === 400 && /sync|delta/i.test(JSON.stringify(err.body || ''))) throw new CursorExpired('delta token rejected');
        throw err;
      }
      for (const item of json.value || []) changes.push(fromGraphItem(item));
      url = json['@odata.nextLink'] || null;
      deltaLink = json['@odata.deltaLink'] || deltaLink;
    }
    return {
      changes: cursor ? changes : changes.filter((c) => !c.deleted),
      nextCursor: deltaLink ? JSON.stringify({ link: deltaLink, windowStart }) : null,
      fullResync: !cursor,
      window,
    };
  }

  async freeBusy(acct, from, to) {
    const out = [];
    let url = `/me/calendarView?startDateTime=${enc(from)}&endDateTime=${enc(to)}&$select=start,end,showAs,isAllDay,isCancelled&$top=200`;
    while (url) {
      const { json } = await this.#call(acct, url, { headers: UTC_PREFER });
      for (const e of json.value || []) {
        if (e.isCancelled || !BUSY.has(e.showAs)) continue;
        out.push({ start: graphUtc(e.start.dateTime), end: graphUtc(e.end.dateTime) });
      }
      url = json['@odata.nextLink'] || null;
    }
    return out;
  }
}
