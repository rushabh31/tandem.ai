// Activity rows -> the ready-to-show text of API.md ("Sam completed this").
import { fmtShortDate, time12 } from '../lib/time.js';
import { providerLabel } from './members.js';

export function activityText(a, ctx) {
  const d = JSON.parse(a.data_json || '{}');
  const who = a.actor_member_id ? ctx.members.name(a.actor_member_id) : 'Tandem';
  const via = a.source === 'ai' ? ' with the assistant' : '';
  switch (a.kind) {
    case 'created': return `${who} added this${via}`;
    case 'spawned': return d.repair ? 'Tandem added the next one' : `Comes back after ${who} finished the last one`;
    case 'completed': return `${who} completed this`;
    case 'reopened': return `${who} marked this not done`;
    case 'renamed': return `${who} renamed this`;
    case 'notes': return `${who} edited the notes`;
    case 'assigned':
      if (d.who === 'either') return `${who} opened this to either of you${via}`;
      if (d.to === a.actor_member_id) return `${who} took this`;
      return `${who} gave this to ${ctx.members.name(d.to)}${via}`;
    case 'moved':
      if (a.source === 'google') return `${who} moved this in Google Calendar`;
      if (a.source === 'outlook') return `${who} moved this in Outlook`;
      if (!d.date) return `${who} removed the day`;
      return `${who} moved this to ${fmtShortDate(d.date)}${d.time ? ' at ' + time12(d.time) : ''}${via}`;
    case 'repeat':
      if (d.stopped) return `${who} stopped the repeat`;
      return `${who} set this to repeat ${ctx.shared.rruleLabel(d.rrule).toLowerCase()}`;
    case 'steps': return `${who} added ${d.count} step${d.count === 1 ? '' : 's'}${via}`;
    case 'deleted': return d.reason === 'reopened' ? 'Removed because the last one was reopened' : `${who} deleted this`;
    case 'restored': return `${who} brought this back`;
    case 'calendar_detached': return `Removed from ${who === 'Tandem' ? 'a' : who + "'s"} ${providerLabel(d.provider)}. It stays off until you add it back.`;
    case 'calendar_attached': return `${who} added this back to the calendar`;
    default: return `${who} changed this`;
  }
}
