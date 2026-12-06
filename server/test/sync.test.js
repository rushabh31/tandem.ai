import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupPair, setupHousehold, accountOf, linkOf } from './helpers.js';
import { ReauthRequiredError } from '../src/sync/errors.js';

async function synced(h, taskId) {
  await h.ctx.outbox.drain();
  return (await h.a.get(`/api/tasks/${taskId}`)).body.task;
}

test('outbox: create, update, complete and delete are idempotent', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  const t = (await h.a.post('/api/tasks', { title: 'Dentist', dueDate: '2026-12-08', dueTime: '09:30', durationMin: 45 })).body.task;
  assert.equal((await synced(h, t.id)).calendar.state, 'synced');
  let evs = h.fake.events(acct.id);
  assert.equal(evs.length, 1);
  assert.equal(evs[0].title, 'Dentist');
  assert.equal(evs[0].allDay, false);
  assert.equal(evs[0].start, '2026-12-08T14:30:00Z');
  assert.equal(evs[0].end, '2026-12-08T15:15:00Z');
  assert.deepEqual(evs[0].reminder, { mode: 'minutes', minutes: 30 });
  assert.match(evs[0].description, /http:\/\/localhost:8080\/t\/t_/);
  assert.equal(h.fake.events(accountOf(h.ctx, h.m2.id).id).length, 0, 'only the assignee calendar');

  const writes = h.fake.writes().length;
  h.ctx.outbox.enqueueAll();
  await h.ctx.outbox.drain();
  assert.equal(h.fake.writes().length, writes, 'unchanged task: no provider write (content hash)');

  await h.a.patch(`/api/tasks/${t.id}`, { rev: 1, title: 'Dentist (Dr. Rao)' });
  await synced(h, t.id);
  evs = h.fake.events(acct.id);
  assert.equal(evs.length, 1);
  assert.equal(evs[0].title, 'Dentist (Dr. Rao)');

  await h.a.post(`/api/tasks/${t.id}/complete`);
  await synced(h, t.id);
  evs = h.fake.events(acct.id);
  assert.equal(evs.length, 1);
  assert.equal(evs[0].title, '✓ Dentist (Dr. Rao)');
  assert.equal(evs[0].transparent, true);
  assert.deepEqual(evs[0].reminder, { mode: 'none' });

  await h.a.del(`/api/tasks/${t.id}`);
  await h.ctx.outbox.drain();
  assert.equal(h.fake.events(acct.id).length, 0);
  assert.equal(linkOf(h.ctx, t.id, acct.id), undefined);
  await h.close();
});

test('outbox: a failed call is retried with backoff and creates exactly one event', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  h.fake.failNext(503);
  const t = (await h.a.post('/api/tasks', { title: 'Pay rent', dueDate: '2026-12-09' })).body.task;
  await h.ctx.outbox.runDue();
  assert.equal(h.fake.events(acct.id).length, 0);
  const job = h.ctx.db.prepare("SELECT * FROM sync_jobs WHERE task_id = ? AND state = 'queued'").get(t.id);
  assert.equal(job.attempts, 1);
  assert.ok(Date.parse(job.run_after) > h.clock.now().getTime(), 'backed off');
  await h.ctx.outbox.runDue();
  assert.equal(h.fake.events(acct.id).length, 0, 'not retried before run_after');

  // The next attempt reaches the provider, which applies the write and then fails (lost response).
  h.fake.failNext(500, { op: 'create', afterApply: true });
  h.clock.advance(3600e3);
  await h.ctx.outbox.runDue();
  assert.equal(h.fake.events(acct.id).length, 1);
  h.clock.advance(3 * 3600e3);
  await h.ctx.outbox.drain();
  const evs = h.fake.events(acct.id);
  assert.equal(evs.length, 1, 'retry reused the idempotency key: no duplicate');
  assert.equal(linkOf(h.ctx, t.id, acct.id).status, 'linked');
  await h.close();
});

test('outbox: jobs coalesce, and 8 failures mark the link as error', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Book MOT', dueDate: '2026-12-10' })).body.task;
  for (let i = 0; i < 4; i++) await h.a.patch(`/api/tasks/${t.id}`, { rev: i + 1, notes: `note ${i}` });
  const queued = h.ctx.db.prepare("SELECT COUNT(*) AS n FROM sync_jobs WHERE task_id = ? AND state = 'queued'").get(t.id).n;
  assert.equal(queued, 1);
  for (let i = 0; i < 8; i++) {
    h.fake.failNext(503);
    h.clock.advance(7 * 3600e3);
    await h.ctx.outbox.runDue();
  }
  const task = (await h.a.get(`/api/tasks/${t.id}`)).body.task;
  assert.equal(task.calendar.state, 'error');
  // Re-attaching clears the error and tries again.
  const at = await h.a.post(`/api/tasks/${t.id}/calendar/attach`);
  assert.equal(at.body.task.calendar.state, 'pending');
  assert.equal((await synced(h, t.id)).calendar.state, 'synced');
  await h.close();
});

test('who=either (anyone) puts the event on both calendars', async () => {
  const h = await setupPair();
  const t = (await h.a.post('/api/tasks', { title: 'Groceries', who: 'either', assigneeId: null, dueDate: '2026-12-08' })).body.task;
  await synced(h, t.id);
  const e1 = h.fake.events(accountOf(h.ctx, h.m1.id).id);
  const e2 = h.fake.events(accountOf(h.ctx, h.m2.id).id);
  assert.equal(e1.length, 1);
  assert.equal(e2.length, 1);
  assert.equal(e1[0].title, 'Groceries (anyone)');
  assert.equal(e1[0].allDay, true);
  assert.equal(e1[0].start, '2026-12-08');
  assert.equal(e1[0].end, '2026-12-09');
  assert.equal(e1[0].transparent, true);
  // claiming moves it to one calendar
  await h.b.post(`/api/tasks/${t.id}/claim`);
  await h.ctx.outbox.drain();
  assert.equal(h.fake.events(accountOf(h.ctx, h.m1.id).id).length, 0);
  assert.equal(h.fake.events(accountOf(h.ctx, h.m2.id).id).length, 1);
  await h.close();
});

test('inbound: moving the event in the calendar moves the task; our own writes are ignored', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  const t = (await h.a.post('/api/tasks', { title: 'Haircut', dueDate: '2026-12-08', dueTime: '18:00' })).body.task;
  await synced(h, t.id);
  const first = await h.ctx.inbound.pollAll();
  assert.equal(first, 0, 'echo of our own create changes nothing');
  const link = linkOf(h.ctx, t.id, acct.id);

  h.fake.userMoves(link.event_id, { start: '2026-12-09T23:00:00Z', end: '2026-12-09T23:45:00Z' });
  assert.equal(await h.ctx.inbound.pollAll(), 1);
  const moved = (await h.a.get(`/api/tasks/${t.id}`)).body;
  assert.equal(moved.task.dueDate, '2026-12-09');
  assert.equal(moved.task.dueTime, '18:00');
  assert.equal(moved.task.durationMin, 45);
  assert.ok(moved.activity.some((a) => a.source === 'google'));

  const writes = h.fake.writes().length;
  await h.ctx.outbox.drain();
  assert.equal(h.fake.writes().length, writes, 'no write back to the calendar that made the change');
  assert.equal(await h.ctx.inbound.pollAll(), 0);

  // all-day move
  h.fake.userMoves(link.event_id, { date: '2026-12-11' });
  await h.ctx.inbound.pollAll();
  const t2 = (await h.a.get(`/api/tasks/${t.id}`)).body.task;
  assert.equal(t2.dueDate, '2026-12-11');
  assert.equal(t2.dueTime, null);
  await h.close();
});

test('inbound: deleting the event detaches the task and it is not recreated until re-attached', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  const t = (await h.a.post('/api/tasks', { title: 'Gym', dueDate: '2026-12-08', dueTime: '07:00' })).body.task;
  await synced(h, t.id);
  await h.ctx.inbound.pollAll();
  h.fake.userDeletes(linkOf(h.ctx, t.id, acct.id).event_id);
  assert.equal(await h.ctx.inbound.pollAll(), 1);
  let task = (await h.a.get(`/api/tasks/${t.id}`)).body;
  assert.equal(task.task.calendar.state, 'detached');
  assert.ok(task.activity.some((a) => /removed|detach|calendar/i.test(a.text)));

  await h.a.patch(`/api/tasks/${t.id}`, { rev: task.task.rev, title: 'Gym (legs)', dueTime: '07:30' });
  h.ctx.outbox.enqueueAll();
  await h.ctx.outbox.drain();
  assert.equal(h.fake.events(acct.id).length, 0, 'never recreated on its own');

  const at = await h.a.post(`/api/tasks/${t.id}/calendar/attach`);
  assert.equal(at.status, 200);
  task = await synced(h, t.id);
  assert.equal(task.calendar.state, 'synced');
  const evs = h.fake.events(acct.id);
  assert.equal(evs.length, 1);
  assert.equal(evs[0].title, 'Gym (legs)');
  await h.close();
});

test('inbound: an expired cursor triggers a full resync that still finds deletions', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  const keep = (await h.a.post('/api/tasks', { title: 'Keep', dueDate: '2026-12-08' })).body.task;
  const gone = (await h.a.post('/api/tasks', { title: 'Gone', dueDate: '2026-12-08' })).body.task;
  await h.ctx.outbox.drain();
  await h.ctx.inbound.pollAll();
  const cursorBefore = accountOf(h.ctx, h.m1.id).sync_cursor;
  assert.ok(cursorBefore);

  h.fake.userDeletes(linkOf(h.ctx, gone.id, acct.id).event_id);
  h.fake.userMoves(linkOf(h.ctx, keep.id, acct.id).event_id, { date: '2026-12-10' });
  h.fake.expireCursor();
  await h.ctx.inbound.pollAll();
  assert.equal((await h.a.get(`/api/tasks/${gone.id}`)).body.task.calendar.state, 'detached');
  assert.equal((await h.a.get(`/api/tasks/${keep.id}`)).body.task.dueDate, '2026-12-10');
  const cursorAfter = accountOf(h.ctx, h.m1.id).sync_cursor;
  assert.notEqual(cursorAfter, cursorBefore);
  assert.equal(await h.ctx.inbound.pollAll(), 0, 'new cursor works');
  await h.close();
});

test('a revoked token marks the account needs_reauth, emits me, and sync resumes after reconnect', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  h.fake.revokeToken(acct.id);
  h.events.length = 0;
  const t = (await h.a.post('/api/tasks', { title: 'Renew passport', dueDate: '2026-12-15' })).body.task;
  await h.ctx.outbox.runDue();
  assert.equal(accountOf(h.ctx, h.m1.id).status, 'needs_reauth');
  assert.ok(h.events.some((e) => e.event.type === 'me'));
  const me = (await h.a.get('/api/me')).body.me;
  assert.equal(me.calendar.status, 'needs_reauth');
  const partner = (await h.b.get('/api/me')).body.members.find((m) => m.id === h.m1.id);
  assert.equal(partner.calendar.status, 'needs_reauth');
  assert.equal(h.ctx.db.prepare("SELECT COUNT(*) AS n FROM sync_jobs WHERE task_id = ? AND state = 'queued'").get(t.id).n, 1, 'job kept, paused');

  h.fake.restoreToken(acct.id);
  h.ctx.accounts.connect({ memberId: h.m1.id, provider: acct.provider, sub: acct.provider_sub, email: 'one@example.com', tokens: { refreshToken: 'r', accessToken: 'a', expiresIn: 3600 } });
  assert.equal(accountOf(h.ctx, h.m1.id).status, 'ok');
  await h.ctx.outbox.drain();
  assert.equal(h.fake.events(acct.id).length, 1);
  await h.close();
});

test('token refresh: invalid_grant surfaces as ReauthRequired; tokens are stored encrypted', async () => {
  const h = await setupPair();
  const acct = accountOf(h.ctx, h.m1.id);
  h.ctx.accounts.storeTokens(acct.id, { refreshToken: 'refresh-secret', accessToken: 'access-secret', expiresIn: 60 });
  const row = h.ctx.db.prepare('SELECT * FROM oauth_tokens WHERE account_id = ?').get(acct.id);
  assert.match(row.refresh_token_enc, /^v1:/);
  assert.ok(!row.refresh_token_enc.includes('refresh-secret'));
  // under 5 minutes left: refresh
  assert.equal(await h.ctx.accounts.accessToken(acct), 'fake-access');
  h.oauth.revoked = true;
  await assert.rejects(h.ctx.accounts.accessToken(acct, { force: true }), ReauthRequiredError);
  await h.close();
});

test('/api/week returns busy per member and free slots, both-free first', async () => {
  const h = await setupPair();
  const a1 = accountOf(h.ctx, h.m1.id);
  h.fake.setBusy(a1.id, [{ start: '2026-12-08T14:00:00Z', end: '2026-12-08T16:00:00Z' }]);
  await h.a.post('/api/tasks', { title: 'Timed', who: 'member', assigneeId: h.m2.id, dueDate: '2026-12-08', dueTime: '12:00', durationMin: 60 });
  const r = await h.a.get('/api/week?from=2026-12-07&days=7');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['busy', 'slots']);
  assert.deepEqual(r.body.busy[h.m1.id], [{ start: '2026-12-08T14:00:00Z', end: '2026-12-08T16:00:00Z' }]);
  assert.deepEqual(r.body.busy[h.m2.id], [{ start: '2026-12-08T17:00:00Z', end: '2026-12-08T18:00:00Z' }]);
  const slots = r.body.slots;
  assert.ok(slots.length > 10);
  for (const s of slots) {
    assert.match(s.id, /^sl_/);
    assert.ok(Array.isArray(s.memberIds) && s.memberIds.length >= 1);
    const mins = (Date.parse(s.end) - Date.parse(s.start)) / 60000;
    assert.ok(mins >= 30 && mins <= 60, `slot length ${mins}`);
    assert.ok(Date.parse(s.start) > h.clock.now().getTime(), 'no slots in the past');
  }
  const firstSingle = slots.findIndex((s) => s.memberIds.length === 1);
  assert.ok(firstSingle > 0 && slots.slice(firstSingle).every((s) => s.memberIds.length === 1), 'both-free slots first');
  // nobody gets a both-free slot while member 1 is busy
  const busyStart = Date.parse('2026-12-08T14:00:00Z');
  const busyEnd = Date.parse('2026-12-08T16:00:00Z');
  assert.ok(!slots.some((s) => s.memberIds.includes(h.m1.id) && Date.parse(s.start) < busyEnd && Date.parse(s.end) > busyStart));
  assert.equal((await h.a.get('/api/week?from=bad')).status, 400);
  await h.close();
});

test('three members: a whole-household anyone task is on three calendars; claiming leaves one', async () => {
  const h = await setupHousehold(3);
  const [alex, sam] = h.clients;
  const accts = h.members.map((m) => accountOf(h.ctx, m.id));
  const t = (await alex.post('/api/tasks', { title: 'Groceries', who: 'either', dueDate: '2026-12-08' })).body.task;
  await h.ctx.outbox.drain();
  for (const a of accts) {
    const evs = h.fake.events(a.id);
    assert.equal(evs.length, 1);
    assert.equal(evs[0].title, 'Groceries (anyone)');
    assert.equal(evs[0].transparent, true);
  }
  await sam.post(`/api/tasks/${t.id}/claim`);
  await h.ctx.outbox.drain();
  assert.deepEqual(accts.map((a) => h.fake.events(a.id).length), [0, 1, 0]);
  assert.equal(h.fake.events(accts[1].id)[0].title, 'Groceries');
  await h.close();
});

test('a group of two out of three: events only in their calendars, titled with the group; changing the group moves them', async () => {
  const h = await setupHousehold(3);
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  const accts = h.members.map((m) => accountOf(h.ctx, m.id));
  const t = (await alex.post('/api/tasks', { title: 'Call plumber', who: 'either', memberIds: [mA.id, mS.id], dueDate: '2026-12-08' })).body.task;
  await h.ctx.outbox.drain();
  assert.deepEqual(accts.map((a) => h.fake.events(a.id).map((e) => e.title)), [['Call plumber (Alex or Sam)'], ['Call plumber (Alex or Sam)'], []]);
  await alex.patch(`/api/tasks/${t.id}`, { rev: t.rev, memberIds: [mS.id, mJ.id] });
  await h.ctx.outbox.drain();
  assert.deepEqual(accts.map((a) => h.fake.events(a.id).map((e) => e.title)), [[], ['Call plumber (Sam or Jordan)'], ['Call plumber (Sam or Jordan)']]);
  await h.close();
});

test('a member who connects a calendar later receives the open whole-household tasks', async () => {
  const h = await setupHousehold(2);
  const [alex] = h.clients;
  await alex.post('/api/tasks', { title: 'Recycling', who: 'either', dueDate: '2026-12-10' });
  const jordan = (await alex.post('/api/members', { name: 'Jordan', provider: 'google', email: 'jordan@example.com' })).body.member;
  await h.ctx.outbox.drain();
  const acct = h.ctx.accounts.connect({ memberId: jordan.id, provider: 'google', sub: 'g-jordan', email: 'jordan@example.com', tokens: { refreshToken: 'r', accessToken: 'a', expiresIn: 3600 } });
  await h.ctx.outbox.drain();
  const evs = h.fake.events(acct.id);
  assert.equal(evs.length, 1);
  assert.equal(evs[0].title, 'Recycling (anyone)');
  await h.close();
});

test('/api/week with three members: busy per member, everyone-free slots first, nobody offered inside their busy time', async () => {
  const h = await setupHousehold(3);
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  h.fake.setBusy(accountOf(h.ctx, mJ.id).id, [{ start: '2026-12-08T14:00:00Z', end: '2026-12-08T16:00:00Z' }]);
  await alex.post('/api/tasks', { title: 'Timed', who: 'member', assigneeId: mS.id, dueDate: '2026-12-08', dueTime: '12:00', durationMin: 60 });
  await alex.post('/api/tasks', { title: 'Open timed', who: 'either', dueDate: '2026-12-08', dueTime: '13:00' });
  const r = await alex.get('/api/week?from=2026-12-07&days=7');
  assert.deepEqual(Object.keys(r.body.busy).sort(), [mA.id, mS.id, mJ.id].sort());
  assert.deepEqual(r.body.busy[mA.id], [], 'anyone tasks are nobody\'s busy time');
  assert.deepEqual(r.body.busy[mS.id], [{ start: '2026-12-08T17:00:00Z', end: '2026-12-08T18:00:00Z' }]);
  const slots = r.body.slots;
  const firstPartial = slots.findIndex((s) => s.memberIds.length < 3);
  assert.ok(firstPartial > 0 && slots.slice(firstPartial).every((s) => s.memberIds.length === 1));
  const busy = Object.fromEntries(Object.entries(r.body.busy).map(([k, v]) => [k, v.map((b) => [Date.parse(b.start), Date.parse(b.end)])]));
  for (const s of slots) {
    for (const id of s.memberIds) {
      assert.ok(!busy[id].some(([bs, be]) => Date.parse(s.start) < be && Date.parse(s.end) > bs), 'no slot lists a member inside their busy time');
    }
  }
  await h.close();
});
