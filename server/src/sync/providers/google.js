// Google Calendar adapter (plain REST). Scope calendar.app.created lets the app create and manage its own
// "Household" calendar; calendar.freebusy reads busy times of the primary calendar.
import { googleEventId } from '../../ids.js';
import { CalendarNotFoundError, CursorExpired, NotFoundError, ProviderError } from '../errors.js';
import { providerFetch } from './http.js';

const BASE = 'https://www.googleapis.com/calendar/v3';
const enc = encodeURIComponent;

export function toGoogleEvent(ev, id) {
  const body = {
    summary: ev.title,
    description: ev.description,
    transparency: ev.transparent ? 'transparent' : 'opaque',
    reminders: ev.reminder.mode === 'default' ? { useDefault: true }
      : ev.reminder.mode === 'minutes' ? { useDefault: false, overrides: [{ method: 'popup', minutes: ev.reminder.minutes }] }
        : { useDefault: false, overrides: [] },
    start: ev.allDay ? { date: ev.start } : { dateTime: ev.start, timeZone: ev.timeZone },
    end: ev.allDay ? { date: ev.end } : { dateTime: ev.end, timeZone: ev.timeZone },
    extendedProperties: { private: { tandem: '1' } },
  };
  if (id) body.id = id;
  return body;
}

export function fromGoogleItem(item) {
  if (item.status === 'cancelled') return { eventId: item.id, deleted: true, etag: item.etag || null };
  const allDay = !!item.start?.date;
  return {
    eventId: item.id,
    deleted: false,
    etag: item.etag || null,
    allDay,
    start: allDay ? item.start.date : new Date(item.start.dateTime).toISOString(),
    end: allDay ? item.end.date : new Date(item.end.dateTime).toISOString(),
  };
}

export class GoogleCalendarProvider {
  constructor({ fetchImpl } = {}) { this.fetchImpl = fetchImpl || fetch; }

  #call(acct, path, opts = {}) {
    return providerFetch(acct, BASE + path, { ...opts, fetchImpl: this.fetchImpl });
  }

  async ensureHouseholdCalendar(acct) {
    if (acct.householdCalendarId) {
      try {
        await this.#call(acct, `/calendars/${enc(acct.householdCalendarId)}`);
        return { calendarId: acct.householdCalendarId };
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err;
      }
    }
    const { json } = await this.#call(acct, '/calendars', { method: 'POST', body: { summary: 'Household', timeZone: acct.timeZone, description: 'Tasks from Tandem' } });
    return { calendarId: json.id };
  }

  async upsertEvent(acct, calendarId, ev, { eventId, idempotencyKey }) {
    const path = `/calendars/${enc(calendarId)}/events`;
    if (eventId) {
      const { json } = await this.#call(acct, `${path}/${enc(eventId)}`, { method: 'PATCH', body: toGoogleEvent(ev) });
      return { eventId: json.id, etag: json.etag };
    }
    const id = googleEventId(idempotencyKey);
    try {
      const { json } = await this.#call(acct, path, { method: 'POST', body: toGoogleEvent(ev, id) });
      return { eventId: json.id, etag: json.etag };
    } catch (err) {
      if (err instanceof NotFoundError) throw new CalendarNotFoundError('Household calendar not found', { status: err.status });
      if (err instanceof ProviderError && err.status === 409) {
        // A retry of a create that already went through: the id is ours, so bring it up to date.
        const { json } = await this.#call(acct, `${path}/${enc(id)}`, { method: 'PATCH', body: toGoogleEvent(ev) });
        return { eventId: json.id, etag: json.etag };
      }
      throw err;
    }
  }

  async deleteEvent(acct, calendarId, eventId) {
    try {
      await this.#call(acct, `/calendars/${enc(calendarId)}/events/${enc(eventId)}`, { method: 'DELETE' });
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err; // already gone counts as done
    }
  }

  async listChanges(acct, calendarId, cursor) {
    const changes = [];
    let pageToken = null;
    let nextSyncToken = null;
    do {
      const p = new URLSearchParams({ maxResults: '250' });
      if (cursor) { p.set('syncToken', cursor); p.set('showDeleted', 'true'); } // a full listing (no cursor) omits deleted events
      if (pageToken) p.set('pageToken', pageToken);
      let json;
      try {
        ({ json } = await this.#call(acct, `/calendars/${enc(calendarId)}/events?${p}`));
      } catch (err) {
        if (err instanceof NotFoundError && err.status === 410) throw new CursorExpired('sync token expired', { status: 410 });
        if (err instanceof NotFoundError) throw new CalendarNotFoundError('Household calendar not found', { status: 404 });
        throw err;
      }
      for (const item of json.items || []) changes.push(fromGoogleItem(item));
      pageToken = json.nextPageToken || null;
      nextSyncToken = json.nextSyncToken || nextSyncToken;
    } while (pageToken);
    return { changes: cursor ? changes : changes.filter((c) => !c.deleted), nextCursor: nextSyncToken, fullResync: !cursor, window: null };
  }

  async freeBusy(acct, from, to) {
    const { json } = await this.#call(acct, '/freeBusy', { method: 'POST', body: { timeMin: from, timeMax: to, items: [{ id: 'primary' }] } });
    return (json.calendars?.primary?.busy || []).map((b) => ({ start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString() }));
  }
}
