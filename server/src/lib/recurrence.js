// Next-instance maths for recurring tasks. RRULEs are evaluated on dates only (time of day stays the task's dueTime),
// anchored at noon UTC so no time zone or DST shift can move a date.
import rrulePkg from 'rrule';
import { addDays } from './time.js';

const { RRule } = rrulePkg;

const toNoon = (date) => new Date(`${date}T12:00:00Z`);
const toDate = (d) => d.toISOString().slice(0, 10);

/** Parse and sanity-check an RRULE body ("FREQ=WEEKLY;BYDAY=TU"). Returns the normalized string or throws. */
export function normalizeRRule(rrule) {
  const body = String(rrule || '').replace(/^RRULE:/i, '').trim();
  if (!/^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(body) && !/;FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(';' + body)) {
    throw new Error('Unsupported repeat rule');
  }
  const opts = RRule.parseString(body);
  if (opts.dtstart || opts.tzid) throw new Error('Repeat rules must not carry DTSTART or TZID');
  if (opts.interval != null && (opts.interval < 1 || opts.interval > 366)) throw new Error('Repeat interval out of range');
  return body.toUpperCase();
}

function ruleFrom(rrule, anchor) {
  return new RRule({ ...RRule.parseString(rrule), dtstart: toNoon(anchor) });
}

/** First occurrence strictly after `after`, rule anchored at `anchor`. Null when the rule has ended. */
export function occurrenceAfter(rrule, anchor, after) {
  const next = ruleFrom(rrule, anchor).after(toNoon(after), false);
  return next ? toDate(next) : null;
}

/** First occurrence on or after `date`. */
export function occurrenceOnOrAfter(rrule, anchor, date) {
  const next = ruleFrom(rrule, anchor).after(toNoon(date), true);
  return next ? toDate(next) : null;
}

/**
 * Due date of the instance that follows a completed one.
 *  - schedule: the next rule date after the current due date; if that is already past, the first one from today.
 *  - after_done: the rule applied from the completion date (e.g. every 3 months from when it was actually done).
 */
export function nextDueDate({ rrule, mode, dueDate, completedOn, today }) {
  if (mode === 'after_done') {
    return occurrenceAfter(rrule, completedOn, completedOn);
  }
  const anchor = dueDate || completedOn;
  let next = occurrenceAfter(rrule, anchor, anchor);
  if (next && today && next < today) next = occurrenceOnOrAfter(rrule, anchor, today);
  return next;
}

/** Default weekly rule on the weekday of `date` (what "take turns" without a repeat falls back to, like the client). */
export function defaultWeeklyRule(date) {
  const wd = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(`${date}T12:00:00Z`).getUTCDay()];
  return `FREQ=WEEKLY;BYDAY=${wd}`;
}

export { addDays };
