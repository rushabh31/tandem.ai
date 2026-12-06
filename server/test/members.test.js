import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupHousehold, setupPair, accountOf, linkOf } from './helpers.js';

const sub = (n) => ({ endpoint: `https://push.example.com/send/m${n}`, keys: { p256dh: 'BOr' + 'x'.repeat(80), auth: 'authsecret12' } });

/** Alex (admin, slot 1) adds people; returns the API member. */
async function add(h, body) {
  const r = await h.clients[0].post('/api/members', body);
  return r;
}

test('roles: a member cannot manage the household but can edit their own name, initial and look', async () => {
  const h = await setupHousehold(2);
  const [alex, sam] = h.clients;
  const [mA, mS] = h.members;
  assert.equal((await alex.patch(`/api/members/${mS.id}`, { role: 'member' })).status, 200);
  const jordan = (await add(h, { name: 'Jordan', provider: 'google', email: 'jordan@example.com' })).body.member;

  const tries = [
    await sam.post('/api/members', { name: 'Riley', provider: 'google', email: 'riley@example.com' }),
    await sam.post(`/api/members/${jordan.id}/remove`, {}),
    await sam.patch(`/api/members/${mS.id}`, { role: 'admin' }),
    await sam.patch(`/api/members/${mA.id}`, { name: 'Al' }),
    await sam.patch('/api/settings', { aiEnabled: false }),
  ];
  for (const r of tries) {
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'forbidden');
  }
  const own = await sam.patch(`/api/members/${mS.id}`, { name: 'Samira', initial: 'sm', color: 7 });
  assert.equal(own.status, 200);
  assert.equal(own.body.member.name, 'Samira');
  assert.equal(own.body.member.initial, 'Sm');
  assert.equal(own.body.member.color, 7);
  assert.equal((await sam.patch('/api/settings', { notifyDue: false })).status, 200, 'own settings still allowed');
  assert.equal((await alex.patch('/api/settings', { aiEnabled: false })).status, 200, 'admins may switch the assistant');
  await h.close();
});

test('add: invited status, duplicates, a full household, taken names and colours', async () => {
  const h = await setupHousehold(2);
  const r = await add(h, { name: 'Jordan', provider: 'microsoft', email: 'Jordan@Example.com' });
  assert.equal(r.status, 200);
  assert.equal(r.body.member.status, 'invited');
  assert.equal(r.body.member.role, 'member');
  assert.equal(r.body.member.color, 3);
  assert.equal(r.body.member.slot, 3);
  assert.equal(r.body.member.email, 'jordan@example.com');
  assert.ok(h.events.some((e) => e.event.type === 'me'));
  const toast = h.events.find((e) => e.event.type === 'toast');
  assert.equal(toast.event.text, 'Alex added Jordan to the household');
  assert.equal(toast.opts.exceptMember, h.members[0].id);

  const code = async (body) => { const x = await add(h, body); return [x.status, x.body.error?.code]; };
  assert.deepEqual(await code({ name: 'Other', provider: 'microsoft', email: 'jordan@example.com' }), [409, 'member_exists']);
  assert.deepEqual(await code({ name: 'jordan', provider: 'google', email: 'j2@example.com' }), [409, 'name_taken']);
  assert.deepEqual(await code({ name: 'Riley', provider: 'google', email: 'riley@example.com', color: 1 }), [409, 'color_taken']);
  assert.deepEqual(await code({ name: 'Riley', provider: 'github', email: 'riley@example.com' }), [400, 'validation']);
  assert.deepEqual(await code({ name: 'Riley', provider: 'google', email: 'not-an-email' }), [400, 'validation']);
  for (let i = 4; i <= 12; i++) assert.equal((await add(h, { name: `Person ${i}`, provider: 'google', email: `p${i}@example.com` })).status, 200);
  assert.deepEqual(await code({ name: 'Thirteen', provider: 'google', email: 'p13@example.com' }), [409, 'household_full']);
  assert.equal((await h.clients[0].get('/api/me')).body.members.length, 12);
  await h.close();
});

test('initials are made unique', async () => {
  const h = await setupHousehold(2);
  const sara = (await add(h, { name: 'Sara', provider: 'google', email: 'sara@example.com' })).body.member;
  assert.equal(sara.initial, 'Sa', 'Sam already has S');
  const sasha = (await add(h, { name: 'Sasha Kim', provider: 'google', email: 'sasha@example.com' })).body.member;
  assert.equal(sasha.initial, 'SK');
  const alma = (await add(h, { name: 'Al', provider: 'google', email: 'al@example.com' })).body.member;
  assert.equal(alma.initial, 'Al');
  // renaming recomputes the initial
  const renamed = await h.clients[0].patch(`/api/members/${sara.id}`, { name: 'Jordan' });
  assert.equal(renamed.body.member.initial, 'J');
  await h.close();
});

test('email is shown to admins and to the person themselves only', async () => {
  const h = await setupHousehold(3);
  const [alex, sam] = h.clients;
  await alex.patch(`/api/members/${h.members[1].id}`, { role: 'member' });
  const asAdmin = (await alex.get('/api/me')).body.members;
  assert.ok(asAdmin.every((m) => typeof m.email === 'string'));
  const asMember = (await sam.get('/api/members')).body.members;
  for (const m of asMember) {
    if (m.isMe) assert.equal(m.email, 'sam@example.com');
    else assert.equal('email' in m, false);
  }
  await h.close();
});

test('remove: open tasks go to anyone, sessions and push end, history keeps the name', async () => {
  const h = await setupHousehold(3);
  const [alex, sam] = h.clients;
  const [, mS, mJ] = h.members;
  await sam.post('/api/push/subscribe', sub(1));
  const open = (await alex.post('/api/tasks', { title: 'Fix the gate', who: 'member', assigneeId: mS.id, dueDate: '2026-12-08' })).body.task;
  const done = (await sam.post('/api/tasks', { title: 'Old chore' })).body.task;
  await sam.post(`/api/tasks/${done.id}/complete`);
  await h.ctx.notify.flush();

  const r = await alex.post(`/api/members/${mS.id}/remove`, {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, moved: 1 });
  const t = (await alex.get(`/api/tasks/${open.id}`)).body;
  assert.equal(t.task.who, 'either');
  assert.equal(t.task.assigneeId, null);
  assert.equal(t.task.rev, open.rev + 1);
  assert.equal(t.activity[0].text, 'Open to anyone since Sam left the household');

  assert.equal((await sam.get('/api/me')).status, 401, 'signed out at once');
  assert.equal(h.ctx.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE member_id = ?').get(mS.id).n, 0);
  assert.equal(h.ctx.notify.subscriptions(mS.id).length, 0);
  const me = (await alex.get('/api/me')).body;
  assert.deepEqual(me.members.map((m) => m.name), ['Alex', 'Jordan']);
  const hist = (await alex.get(`/api/tasks/${done.id}`)).body;
  assert.equal(hist.task.completedBy, mS.id);
  assert.ok(hist.activity.some((a) => a.text === 'Sam completed this'));
  assert.ok(h.events.some((e) => e.event.type === 'toast' && e.event.text === 'Alex removed Sam from the household'));
  // the colour is free again; the slot is not reused
  const riley = (await alex.post('/api/members', { name: 'Riley', provider: 'google', email: 'riley@example.com' })).body.member;
  assert.equal(riley.color, 2);
  assert.equal(riley.slot, 4);
  assert.equal(mJ.slot, 3);
  await h.close();
});

test('remove with reassignTo a member gives the open tasks to that person', async () => {
  const h = await setupHousehold(3);
  const [alex] = h.clients;
  const [, mS, mJ] = h.members;
  const t = (await alex.post('/api/tasks', { title: 'Book dentist', who: 'member', assigneeId: mS.id })).body.task;
  const r = await alex.post(`/api/members/${mS.id}/remove`, { reassignTo: mJ.id });
  assert.equal(r.body.moved, 1);
  const after = (await alex.get(`/api/tasks/${t.id}`)).body;
  assert.equal(after.task.who, 'member');
  assert.equal(after.task.assigneeId, mJ.id);
  assert.equal(after.activity[0].text, 'Given to Jordan since Sam left the household');
  assert.equal((await alex.post(`/api/members/${mJ.id}/remove`, { reassignTo: 'm_nobody00000' })).status, 400);
  await h.close();
});

test('remove from rotas: a rota of three shrinks and passes the turn on; a rota of two becomes one person', async () => {
  const h = await setupHousehold(3);
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  const three = (await alex.post('/api/tasks', { title: 'Cook', who: 'turns', memberIds: [mA.id, mS.id, mJ.id], assigneeId: mS.id, dueDate: '2026-12-07', repeat: { rrule: 'FREQ=DAILY' } })).body.task;
  const two = (await alex.post('/api/tasks', { title: 'Bins', who: 'turns', memberIds: [mA.id, mS.id], assigneeId: mS.id, dueDate: '2026-12-07', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=MO' } })).body.task;
  await alex.post(`/api/members/${mS.id}/remove`, {});

  const t3 = (await alex.get(`/api/tasks/${three.id}`)).body.task;
  assert.equal(t3.who, 'turns');
  assert.deepEqual(t3.memberIds, [mA.id, mJ.id]);
  assert.equal(t3.assigneeId, mJ.id, 'the next person in the old order');

  const t2 = (await alex.get(`/api/tasks/${two.id}`)).body.task;
  assert.equal(t2.who, 'member');
  assert.equal(t2.assigneeId, mA.id);
  assert.ok(t2.repeat, 'still repeats');
  const next = (await alex.post(`/api/tasks/${two.id}/complete`)).body.next;
  assert.equal(next.assigneeId, mA.id);
  assert.equal(next.who, 'member');
  await h.close();
});

test('remove from a group of two: the task becomes the other person\'s', async () => {
  const h = await setupHousehold(4);
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  const pair = (await alex.post('/api/tasks', { title: 'Call plumber', who: 'either', memberIds: [mS.id, mJ.id] })).body.task;
  const trio = (await alex.post('/api/tasks', { title: 'Paint fence', who: 'either', memberIds: [mA.id, mS.id, mJ.id] })).body.task;
  await alex.post(`/api/members/${mS.id}/remove`, {});
  const p = (await alex.get(`/api/tasks/${pair.id}`)).body.task;
  assert.equal(p.who, 'member');
  assert.equal(p.assigneeId, mJ.id);
  const t = (await alex.get(`/api/tasks/${trio.id}`)).body.task;
  assert.equal(t.who, 'either');
  assert.deepEqual(t.memberIds, [mA.id, mJ.id], 'Alex and Jordan out of Alex, Jordan and Riley is still a group');
  await h.close();
});

test('remove: calendar clean-up, then the account and tokens are purged; inbound changes are ignored', async () => {
  const h = await setupHousehold(3);
  const [alex, sam] = h.clients;
  const [, mS] = h.members;
  const acct = accountOf(h.ctx, mS.id);
  h.ctx.accounts.storeTokens(acct.id, { refreshToken: 'r', accessToken: 'a', expiresIn: 3600 });
  const mine = (await sam.post('/api/tasks', { title: 'Dentist', dueDate: '2026-12-08', dueTime: '09:00' })).body.task;
  const anyone = (await alex.post('/api/tasks', { title: 'Groceries', who: 'either', dueDate: '2026-12-09' })).body.task;
  await h.ctx.outbox.drain();
  assert.equal(h.fake.events(acct.id).length, 2);
  const link = linkOf(h.ctx, mine.id, acct.id);

  await alex.post(`/api/members/${mS.id}/remove`, {});
  // Before the outbox runs: a move in the removed member's calendar changes nothing.
  h.fake.userMoves(link.event_id, { date: '2026-12-20' });
  await h.ctx.inbound.pollAll();
  await h.ctx.inbound.pollAccount(h.ctx.accounts.get(acct.id));
  assert.equal((await alex.get(`/api/tasks/${mine.id}`)).body.task.dueDate, '2026-12-08');

  await h.ctx.outbox.drain();
  assert.equal(h.fake.events(acct.id).length, 0, 'their Tandem events are deleted');
  assert.equal(h.fake.events(accountOf(h.ctx, h.members[0].id).id).length, 2, 'others keep theirs');
  assert.equal(h.ctx.accounts.purgeRemoved(), 1);
  assert.equal(h.ctx.accounts.get(acct.id), undefined);
  assert.equal(h.ctx.db.prepare('SELECT COUNT(*) AS n FROM oauth_tokens WHERE account_id = ?').get(acct.id).n, 0);
  assert.equal(anyone.who, 'either');
  await h.close();
});

test('cannot remove yourself; cannot remove or demote the last admin', async () => {
  const h = await setupHousehold(2);
  const [alex, sam] = h.clients;
  const [mA, mS] = h.members;
  const self = await alex.post(`/api/members/${mA.id}/remove`, {});
  assert.deepEqual([self.status, self.body.error.code], [409, 'cannot_remove_self']);
  await alex.patch(`/api/members/${mS.id}`, { role: 'member' });
  const demote = await alex.patch(`/api/members/${mA.id}`, { role: 'member' });
  assert.deepEqual([demote.status, demote.body.error.code], [409, 'last_admin']);
  // make Sam admin, demote Alex, then Sam cannot remove themselves and Alex (a member) cannot remove Sam
  await alex.patch(`/api/members/${mS.id}`, { role: 'admin' });
  assert.equal((await sam.patch(`/api/members/${mA.id}`, { role: 'member' })).status, 200);
  assert.equal((await sam.patch(`/api/members/${mS.id}`, { role: 'member' })).body.error.code, 'last_admin');
  assert.equal((await alex.post(`/api/members/${mS.id}/remove`, {})).status, 403);
  await h.close();
});

test('re-adding a removed identity creates a new member id; identity can change only while invited', async () => {
  const h = await setupPair();
  const alex = h.a;
  const j = (await alex.post('/api/members', { name: 'Jordan', provider: 'google', email: 'jordan@example.com' })).body.member;
  const moved = await alex.patch(`/api/members/${j.id}`, { email: 'jordan.lee@example.com', provider: 'microsoft' });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.member.email, 'jordan.lee@example.com');
  assert.equal((await alex.post(`/api/members/${j.id}/remove`, {})).status, 200);
  const again = (await alex.post('/api/members', { name: 'Jordan', provider: 'microsoft', email: 'jordan.lee@example.com' })).body.member;
  assert.notEqual(again.id, j.id);
  // a member who has signed in cannot have their account changed
  const signedIn = await alex.patch(`/api/members/${h.m2.id}`, { email: 'new@example.com' });
  assert.deepEqual([signedIn.status, signedIn.body.error.code], [409, 'already_signed_in']);
  await h.close();
});
