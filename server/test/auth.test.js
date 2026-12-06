import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, login, client } from './helpers.js';

test('/api/config is public and lists providers and dev login', async () => {
  const h = await setup();
  const r = await client(h.app).get('/api/config');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { providers: { google: false, microsoft: false }, devLogin: true, appName: 'Tandem', devMembers: [{ slot: 1, name: 'Alex' }, { slot: 2, name: 'Sam' }] });
  await h.close();
});

test('unauthenticated / and /t/:id serve index.html; /api needs a session', async () => {
  const h = await setup();
  const anon = client(h.app);
  for (const url of ['/', '/t/t_0000000000abcdefabcdefabcd']) {
    const r = await anon.get(url);
    assert.equal(r.status, 200, url);
    assert.match(r.headers['content-type'], /text\/html/);
    assert.match(r.raw.body, /<html/i);
    assert.equal(r.headers['cache-control'], 'no-cache');
  }
  const js = await anon.get('/app.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /javascript/);
  assert.match(js.headers['content-security-policy'], /default-src 'self'/);

  const me = await anon.get('/api/me');
  assert.equal(me.status, 401);
  assert.deepEqual(me.body.error.code, 'unauthenticated');
  const missing = await anon.get('/api/nope');
  assert.equal(missing.status, 401); // auth runs before routing reveals anything
  await h.close();
});

test('dev login creates a session cookie; /api/me shows me and both members', async () => {
  const h = await setup();
  const res = await h.app.inject({ method: 'GET', url: '/auth/dev?as=1' });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/');
  const c = res.cookies.find((x) => x.name === 'tandem_sid');
  assert.ok(c.httpOnly);
  assert.equal(c.sameSite, 'Lax');
  assert.equal(c.path, '/');
  const a = client(h.app, `tandem_sid=${c.value}`);
  const me = await a.get('/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.me.slot, 1);
  assert.equal(me.body.me.isMe, true);
  assert.equal(me.body.members.length, 2);
  assert.ok(me.body.members.some((m) => m.id === me.body.me.id));
  assert.deepEqual(Object.keys(me.body.me.calendar).sort(), ['calendarName', 'label', 'provider', 'status']);
  assert.equal(me.body.me.calendar.status, 'ok'); // fake calendar account in dev
  assert.equal(me.body.ai, false);
  assert.equal(me.body.today, '2026-12-07');

  // the session is stored hashed, never as the cookie value
  const row = h.ctx.db.prepare('SELECT id_hash FROM sessions').get();
  assert.notEqual(row.id_hash, c.value);
  await h.close();
});

test('dev login is refused outside dev mode', async () => {
  const h = await setup({ env: { AUTH_DEV_LOGIN: '0' } });
  const res = await h.app.inject({ method: 'GET', url: '/auth/dev?as=1' });
  assert.equal(res.statusCode, 404);
  const cfg = await client(h.app).get('/api/config');
  assert.equal(cfg.body.devLogin, false);
  await h.close();
});

test('CSRF: state-changing calls need X-Tandem: 1 and a same-origin Origin', async () => {
  const h = await setup();
  const a = await login(h.app, 1);
  const noHeader = await a.call('POST', '/api/tasks', { title: 'x' }, { 'x-tandem': '' });
  assert.equal(noHeader.status, 403);
  assert.equal(noHeader.body.error.code, 'csrf');
  const evil = await a.post('/api/tasks', { title: 'x' }, { origin: 'https://evil.example' });
  assert.equal(evil.status, 403);
  const same = await a.post('/api/tasks', { title: 'Water plants' }, { origin: 'http://localhost:8080' });
  assert.equal(same.status, 200);
  assert.equal(h.ctx.db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1);

  // logout also needs the header
  const badLogout = await a.call('POST', '/auth/logout', undefined, { 'x-tandem': '' });
  assert.equal(badLogout.status, 403);
  await h.close();
});

test('logout ends the session', async () => {
  const h = await setup();
  const a = await login(h.app, 2);
  assert.equal((await a.get('/api/me')).status, 200);
  const out = await a.post('/auth/logout');
  assert.equal(out.status, 204);
  assert.equal((await a.get('/api/me')).status, 401);
  await h.close();
});

test('sessions slide: an old session is extended, an expired one is refused', async () => {
  const h = await setup();
  const a = await login(h.app, 1);
  h.clock.advance(40 * 86400e3);
  const r = await a.get('/api/me');
  assert.equal(r.status, 200);
  assert.ok(r.raw.cookies.find((c) => c.name === 'tandem_sid'), 'cookie re-issued with a later expiry');
  h.clock.advance(181 * 86400e3);
  assert.equal((await a.get('/api/me')).status, 401);
  await h.close();
});

test('errors use { error: { code, message } } and validation is strict', async () => {
  const h = await setup();
  const a = await login(h.app, 1);
  const r = await a.post('/api/tasks', { title: '' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'validation');
  assert.equal(typeof r.body.error.message, 'string');
  const s = await a.patch('/api/settings', { bogus: true });
  assert.equal(s.status, 400);
  const nf = await a.get('/api/tasks/t_0000000000zzzzzzzzzzzzzzzz');
  assert.equal(nf.status, 404);
  assert.equal(nf.body.error.code, 'not_found');
  await h.close();
});

test('healthz', async () => {
  const h = await setup();
  const r = await client(h.app).get('/healthz');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
  await h.close();
});

test('OAuth: start redirects with PKCE and state; callback signs in allowlisted, verified accounts only', async () => {
  const { createOAuth } = await import('../src/auth/oauth.js');
  const { loadConfig } = await import('../src/config.js');
  const env = {
    GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret',
    ALLOWED_MEMBERS: 'google:one@example.com,microsoft:two@example.com',
  };
  const real = createOAuth(loadConfig({ ...env, PUBLIC_URL: 'http://localhost:8080' }));
  let identity = null;
  const oauth = { ...real, exchangeCode: async () => ({ identity, tokens: { refreshToken: 'r', accessToken: 'a', expiresIn: 3600 } }) };
  const h = await setup({ env: { ...env, AUTH_DEV_LOGIN: '0' }, oauth });

  async function start() {
    const res = await h.app.inject({ method: 'GET', url: '/auth/google/start' });
    assert.equal(res.statusCode, 302);
    const u = new URL(res.headers.location);
    const state = res.cookies.find((c) => c.name === 'tandem_oauth');
    return { u, cookie: `tandem_oauth=${state.value}` };
  }
  const { u, cookie } = await start();
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('client_id'), 'test-client');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:8080/auth/google/callback');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.equal(u.searchParams.get('prompt'), 'consent');
  assert.match(u.searchParams.get('scope'), /calendar\.app\.created/);
  assert.match(u.searchParams.get('scope'), /calendar\.freebusy/);
  assert.ok(u.searchParams.get('state') && u.searchParams.get('nonce'));

  const cb = (state, c = cookie) => h.app.inject({ method: 'GET', url: `/auth/google/callback?code=abc&state=${state}`, headers: { cookie: c } });

  // wrong state
  let r = await cb('forged');
  assert.equal(r.headers.location, '/?auth_error=failed');

  // not on the allowlist
  identity = { sub: 'g-999', emails: ['stranger@example.com'], emailVerified: true };
  r = await cb(u.searchParams.get('state'));
  assert.equal(r.headers.location, '/?auth_error=private');

  // unverified email
  const s2 = await start();
  identity = { sub: 'g-1', emails: ['one@example.com'], emailVerified: false };
  r = await cb(s2.u.searchParams.get('state'), s2.cookie);
  assert.equal(r.headers.location, '/?auth_error=private');

  // allowlisted and verified: signed in as member slot 1, calendar connected
  const s3 = await start();
  identity = { sub: 'g-1', emails: ['one@example.com'], emailVerified: true };
  r = await cb(s3.u.searchParams.get('state'), s3.cookie);
  assert.equal(r.headers.location, '/');
  const sid = r.cookies.find((c) => c.name === 'tandem_sid');
  const me = await client(h.app, `tandem_sid=${sid.value}`).get('/api/me');
  assert.equal(me.body.me.slot, 1);
  assert.equal(me.body.me.provider, 'google');
  assert.equal(me.body.me.calendar.status, 'ok');
  assert.equal(me.body.me.calendar.label, 'Google Calendar');

  // a later login matches on the subject even if the email changed
  const s4 = await start();
  identity = { sub: 'g-1', emails: ['renamed@example.com'], emailVerified: true };
  r = await cb(s4.u.searchParams.get('state'), s4.cookie);
  assert.equal(r.headers.location, '/');
  await h.close();
});

test('OAuth: members added in the app can sign in; removed members cannot; an edited invite uses the new email only', async () => {
  const { createOAuth } = await import('../src/auth/oauth.js');
  const { loadConfig } = await import('../src/config.js');
  const env = { GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret', ALLOWED_MEMBERS: 'google:alex@example.com' };
  const real = createOAuth(loadConfig({ ...env, PUBLIC_URL: 'http://localhost:8080' }));
  let identity = null;
  const oauth = { ...real, exchangeCode: async () => ({ identity, tokens: { refreshToken: 'r', accessToken: 'a', expiresIn: 3600 } }) };
  const h = await setup({ env: { ...env, AUTH_DEV_LOGIN: '0' }, oauth });
  async function signIn(id) {
    identity = id;
    const s = await h.app.inject({ method: 'GET', url: '/auth/google/start' });
    const state = new URL(s.headers.location).searchParams.get('state');
    const cookie = `tandem_oauth=${s.cookies.find((c) => c.name === 'tandem_oauth').value}`;
    const r = await h.app.inject({ method: 'GET', url: `/auth/google/callback?code=abc&state=${state}`, headers: { cookie } });
    const sid = r.cookies.find((c) => c.name === 'tandem_sid');
    return { location: r.headers.location, client: sid ? client(h.app, `tandem_sid=${sid.value}`) : null };
  }
  const alex = (await signIn({ sub: 'g-alex', emails: ['alex@example.com'], emailVerified: true })).client;
  assert.ok(alex);
  const jordan = (await alex.post('/api/members', { name: 'Jordan', provider: 'google', email: 'jordan@example.com' })).body.member;
  const riley = (await alex.post('/api/members', { name: 'Riley', provider: 'google', email: 'riley@example.com' })).body.member;
  await alex.patch(`/api/members/${riley.id}`, { email: 'riley.new@example.com' });

  // Jordan was added in the app, not in env
  const j = await signIn({ sub: 'g-jordan', emails: ['jordan@example.com'], emailVerified: true });
  assert.equal(j.location, '/');
  assert.equal((await j.client.get('/api/me')).body.me.id, jordan.id);
  assert.equal((await alex.get('/api/members')).body.members.find((m) => m.id === jordan.id).status, 'active');

  // Riley's invite was edited: the old address is refused, the new one works
  assert.equal((await signIn({ sub: 'g-riley', emails: ['riley@example.com'], emailVerified: true })).location, '/?auth_error=private');
  assert.equal((await signIn({ sub: 'g-riley', emails: ['riley.new@example.com'], emailVerified: true })).location, '/');

  // Jordan is removed: refused by known subject and by email (with a new subject)
  await alex.post(`/api/members/${jordan.id}/remove`, {});
  assert.equal((await j.client.get('/api/me')).status, 401);
  assert.equal((await signIn({ sub: 'g-jordan', emails: ['jordan@example.com'], emailVerified: true })).location, '/?auth_error=private');
  assert.equal((await signIn({ sub: 'g-jordan-2', emails: ['jordan@example.com'], emailVerified: true })).location, '/?auth_error=private');
  await h.close();
});

test('dev login works for any active member slot and /api/config lists them', async () => {
  const h = await setup({ env: { ALLOWED_MEMBERS: 'google:alex@example.com,microsoft:sam@example.com,google:jordan@example.com', MEMBER3_NAME: 'Jordan' } });
  const cfg = await client(h.app).get('/api/config');
  assert.deepEqual(cfg.body.devMembers, [{ slot: 1, name: 'Alex' }, { slot: 2, name: 'Sam' }, { slot: 3, name: 'Jordan' }]);
  const j = await login(h.app, 3);
  const me = (await j.get('/api/me')).body.me;
  assert.equal(me.name, 'Jordan');
  assert.equal(me.provider, 'google');
  assert.equal(me.color, 3);
  const bad = await h.app.inject({ method: 'GET', url: '/auth/dev?as=4' });
  assert.equal(bad.statusCode, 400);
  // a removed member's session is rejected by the pre-handler even if the row were still there
  const a = await login(h.app, 1);
  const jordanId = me.id;
  h.ctx.db.prepare('UPDATE members SET removed_at = ? WHERE id = ?').run('2026-12-07T15:00:00Z', jordanId);
  assert.equal((await j.get('/api/me')).status, 401);
  assert.equal((await a.get('/api/me')).status, 200);
  await h.close();
});
