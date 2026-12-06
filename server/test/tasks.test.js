import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupPair, setupHousehold } from './helpers.js';

test('create, read, list, patch, delete a task', async () => {
  const h = await setupPair();
  const c = await h.a.post('/api/tasks', { title: 'Buy milk', dueDate: '2026-12-08', dueTime: '18:00', subtasks: ['Check fridge'] });
  assert.equal(c.status, 200);
  const t = c.body.task;
  assert.match(t.id, /^t_/);
  assert.equal(t.who, 'member');
  assert.equal(t.assigneeId, h.m1.id);
  assert.equal(t.rev, 1);
  assert.equal(t.done, false);
  assert.equal(t.subtasks.length, 1);
  assert.deepEqual(t.calendar, { on: true, state: 'pending' });
  assert.equal(t.repeat, null);

  const g = await h.b.get(`/api/tasks/${t.id}`);
  assert.equal(g.status, 200);
  assert.equal(g.body.task.title, 'Buy milk');
  assert.ok(Array.isArray(g.body.activity) && g.body.activity.length >= 1);

  const list = await h.b.get('/api/tasks');
  assert.equal(list.body.tasks.length, 1);

  const p = await h.b.patch(`/api/tasks/${t.id}`, { rev: 1, title: 'Buy oat milk', who: 'member', assigneeId: h.m2.id, calendar: false });
  assert.equal(p.status, 200);
  assert.equal(p.body.task.title, 'Buy oat milk');
  assert.equal(p.body.task.assigneeId, h.m2.id);
  assert.equal(p.body.task.rev, 2);
  assert.deepEqual(p.body.task.calendar, { on: false, state: 'off' });

  const d = await h.a.del(`/api/tasks/${t.id}`);
  assert.equal(d.status, 200);
  assert.equal((await h.a.get(`/api/tasks/${t.id}`)).status, 404);
  assert.equal((await h.a.patch(`/api/tasks/${t.id}`, { rev: 3, title: 'x' })).status, 404);
  assert.equal((await h.a.get('/api/tasks')).body.tasks.length, 0);
  await h.close();
});

test('a stale rev gets 409 with the current task at the top level', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Vacuum' })).body.task;
  await h.b.patch(`/api/tasks/${t.id}`, { rev: 1, title: 'Vacuum upstairs' });
  const r = await h.a.patch(`/api/tasks/${t.id}`, { rev: 1, title: 'Vacuum downstairs' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'conflict');
  assert.equal(r.body.task.id, t.id);
  assert.equal(r.body.task.title, 'Vacuum upstairs');
  assert.equal(r.body.task.rev, 2);
  await h.close();
});

test('who=either has no assignee; claim takes it', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Take out bins', who: 'either', assigneeId: null, dueDate: '2026-12-07' })).body.task;
  assert.equal(t.who, 'either');
  assert.equal(t.assigneeId, null);
  const c = await h.b.post(`/api/tasks/${t.id}/claim`);
  assert.equal(c.body.task.who, 'member');
  assert.equal(c.body.task.assigneeId, h.m2.id);
  await h.close();
});

test('complete a scheduled repeat creates the next instance (schedule mode)', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Bins', dueDate: '2026-12-07', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=MO' } })).body.task;
  assert.equal(t.repeat.rrule, 'FREQ=WEEKLY;BYDAY=MO');
  assert.equal(t.repeat.mode, 'schedule');
  assert.ok(t.repeat.label);
  const r = await h.a.post(`/api/tasks/${t.id}/complete`);
  assert.equal(r.status, 200);
  assert.equal(r.body.task.done, true);
  assert.equal(r.body.task.completedBy, h.m1.id);
  assert.equal(r.body.next.dueDate, '2026-12-14');
  assert.equal(r.body.next.assigneeId, h.m1.id);
  assert.equal(r.body.next.seriesId, r.body.task.seriesId);
  // completing twice is a no-op
  const again = await h.a.post(`/api/tasks/${t.id}/complete`);
  assert.equal(again.body.next, null);
  const open = (await h.a.get('/api/tasks')).body.tasks;
  assert.equal(open.length, 1);
  const done = (await h.a.get('/api/tasks?scope=done')).body.tasks;
  assert.equal(done.length, 1);
  assert.equal(done[0].id, t.id);
  // the partner gets a toast; the actor does not
  const toast = h.events.find((e) => e.event.type === 'toast');
  assert.equal(toast.opts.exceptMember, h.m1.id);
  await h.close();
});

test('schedule mode skips dates already past; after_done counts from the completion day', async () => {
  const h = await setupPair();
  const late = (await h.a.post('/api/tasks', { title: 'Late weekly', dueDate: '2026-11-23', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=MO' } })).body.task;
  const r1 = await h.a.post(`/api/tasks/${late.id}/complete`);
  assert.equal(r1.body.next.dueDate, '2026-12-07');

  const filter = (await h.a.post('/api/tasks', { title: 'Change filter', dueDate: '2026-12-01', repeat: { rrule: 'FREQ=DAILY;INTERVAL=3', mode: 'after_done' } })).body.task;
  const r2 = await h.a.post(`/api/tasks/${filter.id}/complete`);
  assert.equal(r2.body.next.dueDate, '2026-12-10');
  assert.equal(r2.body.next.repeat.mode, 'after_done');
  await h.close();
});

test('turns alternate the assignee on each completion', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Cook dinner', who: 'turns', assigneeId: h.m1.id, dueDate: '2026-12-07', repeat: { rrule: 'FREQ=DAILY' } })).body.task;
  assert.equal(t.who, 'turns');
  const n1 = (await h.a.post(`/api/tasks/${t.id}/complete`)).body.next;
  assert.equal(n1.assigneeId, h.m2.id);
  assert.equal(n1.who, 'turns');
  const n2 = (await h.b.post(`/api/tasks/${n1.id}/complete`)).body.next;
  assert.equal(n2.assigneeId, h.m1.id);

  // turns without a repeat gets a weekly default (the client sends who:'turns' alone)
  const t2 = (await h.a.post('/api/tasks', { title: 'Laundry', who: 'turns', dueDate: '2026-12-09' })).body.task;
  assert.equal(t2.repeat.rrule, 'FREQ=WEEKLY;BYDAY=WE');
  // and switching to turns on a non-repeating task via PATCH is refused
  const plain = (await h.a.post('/api/tasks', { title: 'Once' })).body.task;
  const bad = await h.a.patch(`/api/tasks/${plain.id}`, { rev: 1, who: 'turns' });
  assert.equal(bad.status, 400);
  await h.close();
});

test('reopen deletes the untouched next instance but keeps a touched one', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Water plants', dueDate: '2026-12-07', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=MO' } })).body.task;
  const { next } = (await h.a.post(`/api/tasks/${t.id}/complete`)).body;
  const re = await h.a.post(`/api/tasks/${t.id}/reopen`);
  assert.equal(re.body.task.done, false);
  assert.equal(re.body.task.completedAt, null);
  assert.equal((await h.a.get(`/api/tasks/${next.id}`)).status, 404);
  assert.equal((await h.a.get('/api/tasks')).body.tasks.length, 1);

  // complete again, then edit the new instance: reopen must leave it alone
  const { next: n2 } = (await h.a.post(`/api/tasks/${t.id}/complete`)).body;
  await h.b.patch(`/api/tasks/${n2.id}`, { rev: 1, notes: 'use the blue can' });
  await h.a.post(`/api/tasks/${t.id}/reopen`);
  assert.equal((await h.a.get(`/api/tasks/${n2.id}`)).status, 200);
  await h.close();
});

test('soft delete and restore; a deleted open repeat stops its series until restored', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Mow lawn', dueDate: '2026-12-12', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=SA' } })).body.task;
  await h.a.del(`/api/tasks/${t.id}`);
  assert.equal(h.ctx.tasks.repairSeries(), 0, 'inactive series is not repaired back to life');
  const r = await h.a.post(`/api/tasks/${t.id}/restore`);
  assert.equal(r.status, 200);
  assert.equal(r.body.task.id, t.id);
  assert.equal(r.body.task.repeat.rrule, 'FREQ=WEEKLY;BYDAY=SA');
  assert.equal((await h.a.get(`/api/tasks/${t.id}`)).status, 200);

  await h.a.del(`/api/tasks/${t.id}`);
  h.clock.advance(25 * 3600e3);
  assert.equal((await h.a.post(`/api/tasks/${t.id}/restore`)).status, 404);
  await h.close();
});

test('snooze moves the due date (endpoint and PATCH)', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Call plumber', dueDate: '2026-12-07' })).body.task;
  const s = await h.a.post(`/api/tasks/${t.id}/snooze`, { days: 7 });
  assert.equal(s.body.task.dueDate, '2026-12-14');
  const p = await h.a.patch(`/api/tasks/${t.id}`, { rev: s.body.task.rev, dueDate: '2026-12-08' });
  assert.equal(p.body.task.dueDate, '2026-12-08');
  assert.equal((await h.a.post(`/api/tasks/${t.id}/snooze`, { days: 3 })).status, 400);
  await h.close();
});

test('repeat: null stops a series; a time without a date defaults to today', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Feed fish', dueDate: '2026-12-07', repeat: { rrule: 'FREQ=DAILY' } })).body.task;
  const p = await h.a.patch(`/api/tasks/${t.id}`, { rev: 1, repeat: null });
  assert.equal(p.body.task.repeat, null);
  const n = (await h.a.post(`/api/tasks/${t.id}/complete`)).body.next;
  assert.equal(n, null);

  const u = (await h.a.post('/api/tasks', { title: 'Someday' })).body.task;
  assert.equal(u.dueDate, null);
  assert.deepEqual(u.calendar, { on: false, state: 'off' });
  const q = await h.a.patch(`/api/tasks/${u.id}`, { rev: 1, dueTime: '19:30' });
  assert.equal(q.body.task.dueDate, '2026-12-07');
  const cleared = await h.a.patch(`/api/tasks/${u.id}`, { rev: 2, dueDate: null, dueTime: null });
  assert.equal(cleared.body.task.dueDate, null);
  assert.equal(cleared.body.task.dueTime, null);
  await h.close();
});

test('subtasks: add, tick, rename, delete', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Clean kitchen' })).body.task;
  const s1 = await h.a.post(`/api/tasks/${t.id}/subtasks`, { title: 'Wipe counters' });
  const sid = s1.body.task.subtasks[0].id;
  const s2 = await h.b.patch(`/api/subtasks/${sid}`, { done: true });
  assert.equal(s2.body.task.subtasks[0].done, true);
  const s3 = await h.b.patch(`/api/subtasks/${sid}`, { title: 'Wipe counters and hob' });
  assert.equal(s3.body.task.subtasks[0].title, 'Wipe counters and hob');
  const s4 = await h.a.del(`/api/subtasks/${sid}`);
  assert.equal(s4.body.task.subtasks.length, 0);
  assert.equal((await h.a.del(`/api/subtasks/${sid}`)).status, 404);
  await h.close();
});

test('every write publishes a tasks event', async () => {
  const h = await setupPair();
  h.events.length = 0;
  await h.a.post('/api/tasks', { title: 'Anything' });
  assert.ok(h.events.some((e) => e.event.type === 'tasks'));
  await h.close();
});

test('four members: an anyone task can be narrowed to a group; everyone or nobody means the whole household', async () => {
  const h = await setupHousehold(4);
  const [alex] = h.clients;
  const [mA, mS, mJ, mR] = h.members;
  const group = (await alex.post('/api/tasks', { title: 'Call plumber', who: 'either', memberIds: [mS.id, mJ.id] })).body.task;
  assert.equal(group.who, 'either');
  assert.equal(group.assigneeId, null);
  assert.deepEqual(group.memberIds, [mS.id, mJ.id]);
  const all = (await alex.post('/api/tasks', { title: 'Water plants', who: 'either', memberIds: [mA.id, mS.id, mJ.id, mR.id] })).body.task;
  assert.equal(all.memberIds, null);
  const none = (await alex.post('/api/tasks', { title: 'Sweep', who: 'either', memberIds: null })).body.task;
  assert.equal(none.memberIds, null);
  const one = (await alex.post('/api/tasks', { title: 'Mail', who: 'either', memberIds: [mR.id] })).body.task;
  assert.equal(one.who, 'member');
  assert.equal(one.assigneeId, mR.id);
  assert.equal(one.memberIds, null);

  // validation: unknown ids and duplicates
  assert.equal((await alex.post('/api/tasks', { title: 'x', who: 'either', memberIds: ['m_nobody0000'] })).status, 400);
  assert.equal((await alex.post('/api/tasks', { title: 'x', who: 'either', memberIds: [mS.id, mS.id] })).status, 400);

  // update keeps the group when the mode stays; changing the group logs who it is open to
  const kept = await alex.patch(`/api/tasks/${group.id}`, { rev: group.rev, who: 'either' });
  assert.deepEqual(kept.body.task.memberIds, [mS.id, mJ.id]);
  const changed = await alex.patch(`/api/tasks/${group.id}`, { rev: kept.body.task.rev, memberIds: [mA.id, mS.id, mJ.id] });
  assert.deepEqual(changed.body.task.memberIds, [mA.id, mS.id, mJ.id]);
  const act = (await alex.get(`/api/tasks/${group.id}`)).body.activity;
  assert.equal(act[0].text, 'Alex opened this to Alex, Sam or Jordan');
  // memberIds without who on a one-person task is refused
  assert.equal((await alex.patch(`/api/tasks/${one.id}`, { rev: one.rev, memberIds: [mA.id, mS.id] })).status, 400);
  await h.close();
});

test('turns go round the chosen order; the order is on every instance', async () => {
  const h = await setupHousehold(3);
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  const t = (await alex.post('/api/tasks', { title: 'Dishes', who: 'turns', memberIds: [mJ.id, mA.id, mS.id], dueDate: '2026-12-07', repeat: { rrule: 'FREQ=DAILY' } })).body.task;
  assert.equal(t.assigneeId, mA.id, 'the actor, who is in the rota');
  assert.deepEqual(t.memberIds, [mJ.id, mA.id, mS.id]);
  const seen = [];
  let cur = (await alex.patch(`/api/tasks/${t.id}`, { rev: t.rev, assigneeId: mJ.id })).body.task;
  for (let i = 0; i < 4; i++) {
    seen.push(cur.assigneeId);
    assert.deepEqual(cur.memberIds, [mJ.id, mA.id, mS.id]);
    cur = (await alex.post(`/api/tasks/${cur.id}/complete`)).body.next;
  }
  assert.deepEqual(seen, [mJ.id, mA.id, mS.id, mJ.id]);
  const act = (await alex.get(`/api/tasks/${t.id}`)).body.activity;
  assert.ok(act.some((a) => a.text === 'Alex set the turns: Jordan, then Alex, then Sam'));
  await h.close();
});

test('turns default to everyone; fewer than two people or a turn outside the rota is refused', async () => {
  const h = await setupHousehold(3);
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  const t = (await alex.post('/api/tasks', { title: 'Laundry', who: 'turns', dueDate: '2026-12-09' })).body.task;
  assert.deepEqual(t.memberIds, [mA.id, mS.id, mJ.id]);
  const one = await alex.post('/api/tasks', { title: 'x', who: 'turns', memberIds: [mS.id] });
  assert.equal(one.status, 400);
  assert.match(one.body.error.message, /at least two people/);
  assert.equal((await alex.post('/api/tasks', { title: 'x', who: 'turns', memberIds: [mS.id, mJ.id], assigneeId: mA.id })).status, 400);
  await h.close();

  const solo = await setupHousehold(1);
  assert.equal((await solo.clients[0].post('/api/tasks', { title: 'x', who: 'turns' })).status, 400);
  await solo.close();
});

test('a rota created before a third member joins stays between the first two', async () => {
  const h = await setupHousehold(2);
  const [alex] = h.clients;
  const [mA, mS] = h.members;
  const t = (await alex.post('/api/tasks', { title: 'Cook', who: 'turns', dueDate: '2026-12-07', repeat: { rrule: 'FREQ=DAILY' } })).body.task;
  const jordan = (await alex.post('/api/members', { name: 'Jordan', provider: 'google', email: 'jordan@example.com' })).body.member;
  const n1 = (await alex.post(`/api/tasks/${t.id}/complete`)).body.next;
  const n2 = (await alex.post(`/api/tasks/${n1.id}/complete`)).body.next;
  assert.deepEqual([n1.assigneeId, n2.assigneeId], [mS.id, mA.id]);
  assert.deepEqual(n2.memberIds, [mA.id, mS.id]);
  assert.ok(!n2.memberIds.includes(jordan.id));
  await h.close();
});

test('a repeating group task keeps its group; claim works for someone outside the group', async () => {
  const h = await setupHousehold(3);
  const [alex, , jordan] = h.clients;
  const [mA, mS, mJ] = h.members;
  const t = (await alex.post('/api/tasks', { title: 'Mow lawn', who: 'either', memberIds: [mA.id, mS.id], dueDate: '2026-12-07', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=MO' } })).body.task;
  const next = (await alex.post(`/api/tasks/${t.id}/complete`)).body.next;
  assert.equal(next.who, 'either');
  assert.deepEqual(next.memberIds, [mA.id, mS.id]);
  const c = await jordan.post(`/api/tasks/${next.id}/claim`);
  assert.equal(c.body.task.who, 'member');
  assert.equal(c.body.task.assigneeId, mJ.id);
  assert.equal(c.body.task.memberIds, null);
  await h.close();
});
