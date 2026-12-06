// Structured-output schemas for each AI feature. The server re-validates everything the model returns and only
// accepts ids (tasks, members, slots) that it supplied in the prompt.
import { z } from 'zod';

export const ParseSchema = z.object({
  title: z.string().describe('The task itself, without the who/when/repeat words'),
  who: z.enum(['me', 'member', 'either', 'turns']).describe('me = the person typing; member = someone else (set assigneeId); either = anyone in the household, or anyone of memberIds; turns = take turns in the order of memberIds'),
  assigneeId: z.string().nullable().describe('Member id for who=member or the first turn for who=turns, else null'),
  memberIds: z.array(z.string()).nullable().describe('Member ids for a group or a rota, in order; null for one person or the whole household'),
  dueDate: z.string().nullable().describe('YYYY-MM-DD in the household time zone, or null'),
  dueTime: z.string().nullable().describe('HH:MM 24-hour, or null'),
  durationMin: z.number().int().nullable(),
  repeat: z.object({ rrule: z.string().describe('RFC 5545 RRULE body without DTSTART, e.g. FREQ=WEEKLY;BYDAY=TU'), mode: z.enum(['schedule', 'after_done']) }).nullable(),
  confidence: z.number().describe('0 to 1'),
  clarify: z.string().nullable().describe('One short question when something important is ambiguous, else null'),
});

export const BreakdownSchema = z.object({
  subtasks: z.array(z.object({ title: z.string() })).describe('3 to 12 concrete steps, in order'),
});

export const BalanceSchema = z.object({
  summary: z.string(),
  moves: z.array(z.object({ taskId: z.string(), to: z.string().describe('member id'), reason: z.string() })).describe('At most 3 moves; empty if the load is fair'),
});

export const PlanSchema = z.object({
  summary: z.string(),
  placements: z.array(z.object({ taskId: z.string(), slotId: z.string(), assigneeId: z.string().nullable(), reason: z.string() })),
});

export const AskSchema = z.object({ text: z.string() });

export const DigestSchema = z.object({
  headline: z.string().describe('At most 60 characters'),
  body: z.string().describe('At most 300 characters'),
});
