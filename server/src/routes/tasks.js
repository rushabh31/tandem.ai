// Task routes (API.md "Core"). Bodies are validated with zod; the task service enforces the domain rules.
import { z } from 'zod';
import { parse, zDate, zId, zTime, zTitle } from '../lib/validate.js';

const Who = z.enum(['member', 'either', 'turns']);
const Repeat = z.object({ rrule: z.string().min(6).max(200), mode: z.enum(['schedule', 'after_done']).optional() });
const fields = {
  title: zTitle,
  notes: z.string().max(5000),
  who: Who,
  assigneeId: zId.nullable(),
  dueDate: zDate.nullable(),
  dueTime: zTime.nullable(),
  durationMin: z.number().int().min(5).max(1440),
  repeat: Repeat.nullable(),
  calendar: z.boolean(),
  // either: the group it is open to (null = whole household); turns: the order of the rota.
  memberIds: z.array(zId).max(12).nullable(),
};
const CreateBody = z.object({
  ...fields,
  title: zTitle,
  who: Who.default('member'),
  subtasks: z.array(zTitle).max(30).optional(),
}).partial({ notes: true, assigneeId: true, dueDate: true, dueTime: true, durationMin: true, repeat: true, calendar: true, memberIds: true }).strip();
const PatchBody = z.object({ rev: z.number().int().min(1), ...fields }).partial().required({ rev: true }).strip();
const Scope = z.object({ scope: z.enum(['open', 'done', 'all']).default('open') });
const IdParam = z.object({ id: zId });
const SubParam = z.object({ sid: zId });

export default async function taskRoutes(app, { ctx }) {
  const T = ctx.tasks;
  const out = (row) => ({ task: T.serialize(row) });
  const id = (req) => parse(IdParam, req.params).id;

  app.get('/api/tasks', async (req) => {
    const { scope } = parse(Scope, req.query);
    return { tasks: T.list(scope).map((r) => T.serialize(r)) };
  });

  app.post('/api/tasks', async (req) => {
    const body = parse(CreateBody, req.body);
    return out(T.create(req.memberId, body));
  });

  app.get('/api/tasks/:id', async (req) => {
    const row = T.getLive(id(req));
    return { task: T.serialize(row), activity: T.activity(row.id) };
  });

  app.patch('/api/tasks/:id', async (req) => {
    const body = parse(PatchBody, req.body);
    return out(T.update(req.memberId, id(req), body));
  });

  app.delete('/api/tasks/:id', async (req) => {
    T.remove(req.memberId, id(req));
    return { ok: true };
  });

  app.post('/api/tasks/:id/complete', async (req) => {
    const { task, next } = T.complete(req.memberId, id(req));
    return { task: T.serialize(task), next: next ? T.serialize(next) : null };
  });
  app.post('/api/tasks/:id/reopen', async (req) => out(T.reopen(req.memberId, id(req))));
  app.post('/api/tasks/:id/claim', async (req) => out(T.claim(req.memberId, id(req))));
  app.post('/api/tasks/:id/snooze', async (req) => {
    const { days } = parse(z.object({ days: z.union([z.literal(1), z.literal(7)]) }), req.body);
    return out(T.snooze(req.memberId, id(req), days));
  });
  app.post('/api/tasks/:id/restore', async (req) => out(T.restore(req.memberId, id(req))));
  app.post('/api/tasks/:id/calendar/attach', async (req) => out(T.attachCalendar(req.memberId, id(req))));

  app.post('/api/tasks/:id/subtasks', async (req) => {
    const { title } = parse(z.object({ title: zTitle }), req.body);
    return out(T.addSubtasks(req.memberId, id(req), [title]));
  });
  app.patch('/api/subtasks/:sid', async (req) => {
    const { sid } = parse(SubParam, req.params);
    const patch = parse(z.object({ title: zTitle.optional(), done: z.boolean().optional() }).strict(), req.body);
    return out(T.updateSubtask(req.memberId, sid, patch));
  });
  app.delete('/api/subtasks/:sid', async (req) => {
    const { sid } = parse(SubParam, req.params);
    return out(T.deleteSubtask(req.memberId, sid));
  });
}
