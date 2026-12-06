// Task -> provider-neutral event. The content hash decides whether an update is needed at all.
import { addDays, localToInstant } from '../lib/time.js';
import { sha256 } from '../lib/crypto.js';

/**
 * Event shape handed to providers:
 * { title, description, allDay, start, end, timeZone, transparent, reminder: { mode: 'none'|'default'|'minutes', minutes? } }
 * allDay: start/end are dates (end exclusive). Timed: start/end are UTC ISO instants.
 */
export function buildEvent(task, subtasks, { tz, publicUrl, reminderMinutes = 30, audienceLabel = null }) {
  const done = task.status === 'done';
  // An anyone task says who it is open to: "(anyone)" for the whole household, "(Alex or Sam)" for a group.
  const suffix = task.who === 'either' ? ` (${audienceLabel || 'anyone'})` : '';
  const title = (done ? '✓ ' : '') + task.title + suffix;
  const parts = [];
  if (task.notes) parts.push(task.notes);
  if (subtasks.length) parts.push('Steps:\n' + subtasks.map((s) => `${s.done ? '[x]' : '[ ]'} ${s.title}`).join('\n'));
  parts.push(`Open in Tandem: ${publicUrl}/t/${task.id}`);
  const allDay = !task.due_time;
  let start;
  let end;
  if (allDay) {
    start = task.due_date;
    end = addDays(task.due_date, 1);
  } else {
    start = localToInstant(task.due_date, task.due_time, tz);
    end = new Date(Date.parse(start) + (task.duration_min || 30) * 60000).toISOString().replace('.000Z', 'Z');
  }
  const reminder = done ? { mode: 'none' } : allDay ? { mode: 'default' } : { mode: 'minutes', minutes: reminderMinutes };
  return {
    title,
    description: parts.join('\n\n'),
    allDay,
    start,
    end,
    timeZone: tz,
    transparent: done || task.who === 'either',
    reminder,
  };
}

export const hashEvent = (ev) => sha256(JSON.stringify(ev));
