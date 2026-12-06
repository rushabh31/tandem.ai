import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupPair } from './helpers.js';

const sub = (n) => ({ endpoint: `https://push.example.com/send/${n}`, expirationTime: null, keys: { p256dh: 'BOr' + 'x'.repeat(80), auth: 'authsecret12' }, deviceLabel: 'Phone' });

test('push subscribe, test send, unsubscribe', async () => {
  const h = await setupPair();
  const s = await h.a.post('/api/push/subscribe', sub(1));
  assert.equal(s.status, 200);
  assert.equal(h.ctx.notify.subscriptions(h.m1.id).length, 1);
  const again = await h.a.post('/api/push/subscribe', sub(1));
  assert.equal(again.status, 200);
  assert.equal(h.ctx.notify.subscriptions(h.m1.id).length, 1, 'same endpoint is not duplicated');

  const t = await h.a.post('/api/push/test');
  assert.equal(t.body.sent, 1);
  assert.equal(h.push.sent.length, 1);
  assert.equal(h.push.sent[0].payload.title, 'Tandem');

  const u = await h.a.post('/api/push/unsubscribe', { endpoint: sub(1).endpoint });
  assert.equal(u.status, 200);
  assert.equal(h.ctx.notify.subscriptions(h.m1.id).length, 0);

  assert.equal((await h.a.post('/api/push/subscribe', { ...sub(2), endpoint: 'http://insecure.example/x' })).status, 400);
  await h.close();
});

test('a 410 from the push service deletes the subscription', async () => {
  const h = await setupPair();
  await h.a.post('/api/push/subscribe', sub(3));
  h.push.failWith(410);
  const t = await h.a.post('/api/push/test');
  assert.equal(t.body.sent, 0);
  assert.equal(h.ctx.notify.subscriptions(h.m1.id).length, 0);
  await h.close();
});

test('assigning a task to the partner queues a push for them, not for me', async () => {
  const h = await setupPair();
  await h.b.post('/api/push/subscribe', sub(4));
  await h.a.post('/api/push/subscribe', sub(5));
  await h.a.post('/api/tasks', { title: 'Pick up parcel', who: 'member', assigneeId: h.m2.id, dueDate: '2026-12-08' });
  await h.ctx.notify.flush();
  assert.equal(h.push.sent.length, 1);
  assert.equal(h.push.sent[0].endpoint, sub(4).endpoint);
  assert.match(h.push.sent[0].payload.body + h.push.sent[0].payload.title, /parcel/i);
  await h.close();
});

test('due-soon reminder, quiet hours and the daily digest', async () => {
  const h = await setupPair();
  await h.a.post('/api/push/subscribe', sub(6));
  // A timed task 20 minutes from now (10:20 local) gets a reminder once.
  await h.a.post('/api/tasks', { title: 'Call the bank', dueDate: '2026-12-07', dueTime: '10:20' });
  h.ctx.notify.checkDue();
  h.ctx.notify.checkDue();
  await h.ctx.notify.flush();
  const due = h.push.sent.filter((s) => s.payload.title === 'Due at 10:20 AM');
  assert.equal(due.length, 1);

  // At 23:00 local an assignment waits for the end of quiet hours (07:00).
  h.clock.set('2026-12-08T04:00:00Z');
  await h.b.post('/api/tasks', { title: 'Late errand', who: 'member', assigneeId: h.m1.id, dueDate: '2026-12-08' });
  const before = h.push.sent.length;
  await h.ctx.notify.flush();
  assert.equal(h.push.sent.length, before, 'held during quiet hours');
  h.clock.set('2026-12-08T12:05:00Z'); // 07:05 local
  await h.ctx.notify.flush();
  assert.ok(h.push.sent.slice(before).some((s) => /Late errand/.test(s.payload.body)));

  // Digest at 07:30 local, once.
  h.clock.set('2026-12-08T12:31:00Z');
  await h.ctx.notify.checkDigests();
  await h.ctx.notify.checkDigests();
  await h.ctx.notify.flush();
  assert.equal(h.push.sent.filter((s) => s.payload.tag === 'digest').length, 1);
  await h.close();
});

test('partner-done pushes are bundled', async () => {
  const h = await setupPair();
  await h.b.patch('/api/settings', { notifyPartnerDone: true });
  await h.b.post('/api/push/subscribe', sub(7));
  for (const title of ['One', 'Two', 'Three']) {
    const t = (await h.a.post('/api/tasks', { title })).body.task;
    await h.a.post(`/api/tasks/${t.id}/complete`);
  }
  await h.ctx.notify.flush();
  assert.equal(h.push.sent.length, 0, 'waits for the bundle window');
  h.clock.advance(3 * 60e3);
  await h.ctx.notify.flush();
  assert.equal(h.push.sent.length, 1);
  assert.equal(h.push.sent[0].payload.body, '3 things are done.');
  await h.close();
});
