// Household-local time helpers. Due dates are local YYYY-MM-DD, due times local HH:MM; storage is UTC ISO.
import { DateTime } from 'luxon';

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && DateTime.fromISO(s).isValid;
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function localNow(clock, tz) {
  return DateTime.fromJSDate(clock.now(), { zone: tz });
}

export const todayLocal = (clock, tz) => localNow(clock, tz).toISODate();
export const nowIso = (clock) => clock.now().toISOString();

export function addDays(date, n) {
  return DateTime.fromISO(date, { zone: 'utc' }).plus({ days: n }).toISODate();
}

export function diffDays(a, b) {
  return Math.round(DateTime.fromISO(a, { zone: 'utc' }).diff(DateTime.fromISO(b, { zone: 'utc' }), 'days').days);
}

/** Local date + HH:MM in tz -> UTC ISO instant. */
export function localToInstant(date, time, tz) {
  return DateTime.fromISO(`${date}T${time}`, { zone: tz }).toUTC().toISO({ suppressMilliseconds: true });
}

/** UTC instant -> { date, time } in tz. */
export function instantToLocal(iso, tz) {
  const d = DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz);
  return { date: d.toISODate(), time: d.toFormat('HH:mm') };
}

/** Start of a local day as a UTC ISO instant. */
export const dayStartInstant = (date, tz) => localToInstant(date, '00:00', tz);

export function minutesBetween(aIso, bIso) {
  return Math.round((Date.parse(bIso) - Date.parse(aIso)) / 60000);
}

export function hhmmToMinutes(s) {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}

/** True when local HH:MM falls inside [start, end), handling ranges that wrap midnight (21:30-07:00). */
export function inLocalRange(hhmm, start, end) {
  const t = hhmmToMinutes(hhmm);
  const a = hhmmToMinutes(start);
  const b = hhmmToMinutes(end);
  return a <= b ? t >= a && t < b : t >= a || t < b;
}

/** Friendly 12-hour time, "8:00 PM". */
export function time12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function fmtShortDate(date) {
  return DateTime.fromISO(date, { zone: 'utc' }).toFormat('ccc, LLL d');
}
