// Test harness: in-memory DB, fake clock, fake calendar provider, fake AI client, fake push sender, fake OAuth.
// Nothing here talks to Google, Microsoft or Anthropic.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { createContext } from '../src/context.js';
import { buildApp } from '../src/app.js';
import { openDb } from '../src/db/index.js';
import { fakeClock } from '../src/clock.js';
import { FakeCalendarProvider } from '../src/sync/providers/fake.js';
import { ReauthRequiredError } from '../src/sync/errors.js';

export const NOW = '2026-12-07T15:00:00Z'; // Monday 10:00 in America/New_York

/** A fake Anthropic client: handler(params) returns the parsed output (or throws). Records every call. */
export function fakeAiClient(handler) {
  const calls = [];
  return {
    calls,
    messages: {
      async parse(params, options) {
        calls.push({ params, options });
        const out = await handler(params, calls.length);
        if (out && out.__raw) return out.__raw;
        return { stop_reason: 'end_turn', parsed_output: out, usage: { input_tokens: 1200, output_tokens: 150 } };
      },
    },
  };
}

/** Push sender that records payloads; failWith(status) makes the next send fail like web-push does. */
export function fakePushSender() {
  const sent = [];
  let fail = null;
  const send = async (sub, payload) => {
    if (fail) { const status = fail; fail = null; const e = new Error(`push ${status}`); e.statusCode = status; throw e; }
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  };
  send.sent = sent;
  send.failWith = (status) => { fail = status; };
  return send;
}

/** OAuth stand-in: never configured for real; refresh behaviour is scriptable. */
export function fakeOAuth() {
  const o = {
    revoked: false,
    configured: () => false,
    redirectUri: (p) => `http://localhost/auth/${p}/callback`,
    authorizeUrl: () => 'http://localhost/never',
    async exchangeCode() { throw new Error('not in tests'); },
    async refresh() {
      if (o.revoked) throw new ReauthRequiredError('invalid_grant');
      return { accessToken: 'fake-access', expiresIn: 3600 };
    },
  };
  return o;
}

export async function setup({ env = {}, ai = null, now = NOW, oauth: oauthOverride = null, db: dbOverride = null } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'tandem-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    TZ_HOME: 'America/New_York',
    AUTH_DEV_LOGIN: '1',
    CALENDAR_PROVIDER: 'fake',
    DATA_DIR: dataDir,
    SECRETS_DIR: join(dataDir, 'no-secrets'),
    PUBLIC_URL: 'http://localhost:8080',
    SCHEDULER: '0',
    RATE_LIMIT_API: '10000',
    RATE_LIMIT_AUTH: '10000',
    ...env,
  });
  const clock = fakeClock(now);
  const fake = new FakeCalendarProvider({ clock });
  const push = fakePushSender();
  const oauth = oauthOverride || fakeOAuth();
  const events = [];
  const db = dbOverride || await openDb(':memory:');
  const ctx = await createContext(config, { db, clock, fakeProvider: fake, pushSender: push, oauth, aiClient: ai });
  const origPublish = ctx.bus.publish.bind(ctx.bus);
  ctx.bus.publish = (event, opts) => { events.push({ event, opts }); return origPublish(event, opts); };
  const app = await buildApp(ctx);
  const members = ctx.members.list();
  return { ctx, app, clock, fake, push, oauth, events, config, members, close: () => app.close() };
}

function decode(res) {
  try { return res.body ? JSON.parse(res.body) : null; } catch { return res.body; }
}

/** An HTTP client bound to a cookie (or none). Sends X-Tandem: 1 unless told otherwise. */
export function client(app, cookie = null) {
  const call = async (method, url, payload, headers = {}) => {
    const res = await app.inject({
      method,
      url,
      payload,
      headers: { ...(cookie ? { cookie } : {}), 'x-tandem': '1', ...headers },
    });
    return { status: res.statusCode, body: decode(res), headers: res.headers, raw: res };
  };
  return {
    cookie,
    get: (url, h) => call('GET', url, undefined, h),
    post: (url, body = {}, h) => call('POST', url, body, h),
    patch: (url, body = {}, h) => call('PATCH', url, body, h),
    del: (url, h) => call('DELETE', url, undefined, h),
    call,
  };
}

/** Dev login as member slot n; returns a client carrying the session cookie. */
export async function login(app, slot) {
  const res = await app.inject({ method: 'GET', url: `/auth/dev?as=${slot}` });
  const c = res.cookies.find((x) => x.name === 'tandem_sid');
  if (!c) throw new Error(`dev login failed: ${res.statusCode}`);
  return client(app, `tandem_sid=${c.value}`);
}

/** Two signed-in members plus the harness. */
export async function setupPair(opts) {
  const h = await setup(opts);
  const a = await login(h.app, 1);
  const b = await login(h.app, 2);
  const [m1, m2] = h.members;
  return { ...h, a, b, m1, m2 };
}

export const accountOf = (ctx, memberId) => ctx.accounts.forMember(memberId);
export const linkOf = (ctx, taskId, accountId) => ctx.db.prepare('SELECT * FROM calendar_links WHERE task_id = ? AND account_id = ?').get(taskId, accountId);

/** Placeholder people for bigger households. */
export const NAMES = ['Alex', 'Sam', 'Jordan', 'Riley', 'Casey', 'Morgan', 'Taylor', 'Jamie', 'Drew', 'Quinn', 'Avery', 'Blake'];

/** ALLOWED_MEMBERS and MEMBERn_NAME for n people (alternating Google and Microsoft, example.com addresses). */
export function householdEnv(n) {
  const env = {
    ALLOWED_MEMBERS: NAMES.slice(0, n).map((nm, i) => `${i % 2 ? 'microsoft' : 'google'}:${nm.toLowerCase()}@example.com`).join(','),
  };
  NAMES.slice(0, n).forEach((nm, i) => { env[`MEMBER${i + 1}_NAME`] = nm; });
  return env;
}

/** n members from env, each signed in by dev login; clients[i] is member slot i+1. */
export async function setupHousehold(n, opts = {}) {
  const h = await setup({ ...opts, env: { ...householdEnv(n), ...(opts.env || {}) } });
  const clients = [];
  for (let i = 1; i <= n; i++) clients.push(await login(h.app, i));
  return { ...h, clients, members: h.ctx.members.list() };
}
