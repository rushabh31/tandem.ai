#!/usr/bin/env node
// HTTP-level smoke test against a running server started with AUTH_DEV_LOGIN=1 and CALENDAR_PROVIDER=fake.
// Usage: node scripts/http-smoke.mjs [baseUrl]   (default http://localhost:8080)
import assert from 'node:assert/strict';

const BASE = (process.argv[2] || process.env.SMOKE_URL || 'http://localhost:8080').replace(/\/+$/, '');
let passed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}\n     ${err.message}`);
    process.exit(1);
  }
};

async function login(slot) {
  const res = await fetch(`${BASE}/auth/dev?as=${slot}`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('tandem_sid='));
  assert.ok(cookie, 'session cookie set');
  return cookie.split(';')[0];
}

function as(cookie) {
  return async (method, path, body) => {
    const headers = { Accept: 'application/json', cookie };
    if (method !== 'GET') headers['X-Tandem'] = '1';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Read SSE events from /api/events for a while; resolves with the parsed data lines. */
function listen(cookie, ms) {
  const ctrl = new AbortController();
  const events = [];
  const done = (async () => {
    try {
      const res = await fetch(`${BASE}/api/events`, { headers: { cookie, Accept: 'text/event-stream' }, signal: ctrl.signal });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/event-stream/);
      const dec = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          for (const line of block.split('\n')) if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6)));
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') throw err;
    }
  })();
  setTimeout(() => ctrl.abort(), ms);
  return done.then(() => events);
}

await step('healthz', async () => {
  const r = await fetch(`${BASE}/healthz`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
});

await step('static index for / and /t/:id without auth, with CSP', async () => {
  for (const p of ['/', '/t/t_example']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<html/i);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  }
  const sw = await fetch(`${BASE}/sw.js`);
  assert.equal(sw.status, 200);
});

await step('config and 401 without a session', async () => {
  const c = await as('')('GET', '/api/config');
  assert.equal(c.body.devLogin, true);
  assert.equal(c.body.appName, 'Tandem');
  const me = await as('')('GET', '/api/me');
  assert.equal(me.status, 401);
  assert.equal(me.body.error.code, 'unauthenticated');
});

const ca = await login(1);
const cb = await login(2);
const A = as(ca);
const B = as(cb);
let meA;
let meB;

await step('dev login and /api/me for both members', async () => {
  meA = (await A('GET', '/api/me')).body;
  meB = (await B('GET', '/api/me')).body;
  assert.equal(meA.me.slot, 1);
  assert.equal(meB.me.slot, 2);
  assert.ok(meA.members.length >= 2);
  assert.ok(meA.members.every((m) => m.color >= 1 && m.color <= 12 && m.role));
  assert.ok(meA.vapidPublicKey);
  assert.equal(typeof meA.settings.digestTime, 'string');
});

await step('CSRF header is required', async () => {
  const r = await fetch(`${BASE}/api/tasks`, { method: 'POST', headers: { cookie: ca, 'Content-Type': 'application/json' }, body: '{"title":"x"}' });
  assert.equal(r.status, 403);
});

const sse = listen(cb, 4000);
await sleep(300);

let task;
await step('create a timed task and see it synced to the (fake) calendar', async () => {
  const r = await A('POST', '/api/tasks', { title: 'Smoke: dentist', dueDate: meA.today, dueTime: '23:30', durationMin: 30 });
  assert.equal(r.status, 200);
  task = r.body.task;
  assert.equal(task.calendar.state, 'pending');
  let state = 'pending';
  for (let i = 0; i < 30 && state !== 'synced'; i++) {
    await sleep(500);
    state = (await A('GET', `/api/tasks/${task.id}`)).body.task.calendar.state;
  }
  assert.equal(state, 'synced', 'outbox ran within 15 s');
});

await step('partner edits; stale rev gets 409 with the current task', async () => {
  const p = await B('PATCH', `/api/tasks/${task.id}`, { rev: task.rev, title: 'Smoke: dentist (Dr. Rao)' });
  assert.equal(p.status, 200);
  const stale = await A('PATCH', `/api/tasks/${task.id}`, { rev: task.rev, title: 'nope' });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.task.title, 'Smoke: dentist (Dr. Rao)');
  task = stale.body.task;
});

await step('SSE delivers tasks and toast events to the partner', async () => {
  await A('POST', `/api/tasks/${task.id}/complete`);
  const events = await sse;
  assert.ok(events.some((e) => e.type === 'tasks'), 'tasks event');
  assert.ok(events.some((e) => e.type === 'toast' && /completed/.test(e.text)), 'toast event');
});

await step('repeat: complete creates the next instance, reopen removes it', async () => {
  const t = (await A('POST', '/api/tasks', { title: 'Smoke: bins', who: 'turns', dueDate: meA.today, repeat: { rrule: 'FREQ=WEEKLY' } })).body.task;
  const c = await A('POST', `/api/tasks/${t.id}/complete`);
  assert.equal(c.body.next.assigneeId, meB.me.id, 'turn passes to the partner');
  const re = await A('POST', `/api/tasks/${t.id}/reopen`);
  assert.equal(re.body.task.done, false);
  assert.equal((await A('GET', `/api/tasks/${c.body.next.id}`)).status, 404);
});

await step('delete and restore', async () => {
  const t = (await A('POST', '/api/tasks', { title: 'Smoke: delete me' })).body.task;
  assert.deepEqual((await A('DELETE', `/api/tasks/${t.id}`)).body, { ok: true });
  assert.equal((await A('GET', `/api/tasks/${t.id}`)).status, 404);
  assert.equal((await A('POST', `/api/tasks/${t.id}/restore`)).status, 200);
});

await step('lists: open and done', async () => {
  const open = (await A('GET', '/api/tasks')).body.tasks;
  const done = (await A('GET', '/api/tasks?scope=done')).body.tasks;
  assert.ok(open.length >= 2);
  assert.ok(done.some((t) => t.id === task.id));
});

await step('week view', async () => {
  const r = await A('GET', `/api/week?from=${meA.today}&days=7`);
  assert.equal(r.status, 200);
  assert.ok(r.body.busy[meA.me.id]);
  assert.ok(Array.isArray(r.body.slots));
});

await step('AI parse falls back without a key; digest is templated; AI routes say ai_off', async () => {
  const p = await A('POST', '/api/ai/parse', { text: 'water plants tomorrow 6pm' });
  assert.equal(p.status, 200);
  assert.ok(['local', 'ai'].includes(p.body.source));
  assert.ok(p.body.parsed.title);
  const d = await A('GET', '/api/digest');
  assert.equal(typeof d.body.headline, 'string');
  if (!meA.ai) assert.equal((await A('POST', '/api/ai/balance')).body.error.code, 'ai_off');
});

await step('settings update', async () => {
  const s = await A('PATCH', '/api/settings', { digestTime: '08:00' });
  assert.equal(s.body.settings.digestTime, '08:00');
});

await step('push subscribe and unsubscribe', async () => {
  const sub = { endpoint: 'https://push.example.invalid/smoke', expirationTime: null, keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'abcdefghijklmnop' }, deviceLabel: 'Smoke' };
  assert.equal((await A('POST', '/api/push/subscribe', sub)).status, 200);
  assert.equal((await A('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint })).status, 200);
});

await step('members: add a person, open a task to a group, remove them', async () => {
  const tag = Date.now().toString(36).slice(-5);
  const add = await A('POST', '/api/members', { name: `Smoke ${tag}`, provider: 'google', email: `smoke-${tag}@example.com` });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  const j = add.body.member;
  assert.equal(j.status, 'invited');
  assert.equal(j.role, 'member');
  const t = (await A('POST', '/api/tasks', { title: 'Smoke: group task', who: 'either', memberIds: [meB.me.id, j.id], dueDate: meA.today })).body.task;
  assert.deepEqual(t.memberIds, [meB.me.id, j.id]);
  const rm = await A('POST', `/api/members/${j.id}/remove`, {});
  assert.equal(rm.status, 200);
  assert.equal(rm.body.ok, true);
  const after = (await A('GET', `/api/tasks/${t.id}`)).body.task;
  assert.ok(!(after.memberIds || []).includes(j.id), 'removed person left the group');
  assert.ok(!(await A('GET', '/api/members')).body.members.some((m) => m.id === j.id));
});

await step('logout', async () => {
  assert.equal((await A('POST', '/auth/logout')).status, 204);
  assert.equal((await A('GET', '/api/me')).status, 401);
});

console.log(`\n${passed} smoke steps passed against ${BASE}`);
