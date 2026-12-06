#!/usr/bin/env node
// Browser-ish smoke: loads web/index.html and web/app.js in jsdom, wired to a REAL running server
// (AUTH_DEV_LOGIN=1, CALENDAR_PROVIDER=fake). fetch and EventSource go over HTTP with a dev-login cookie.
//
//   (cd /tmp/ui && npm i jsdom)
//   JSDOM_PATH=/tmp/ui/node_modules/jsdom node scripts/ui-smoke.mjs http://localhost:8080
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const nodeFetch = globalThis.fetch; // keep Node's fetch: the page's window.fetch replaces the global below
const NodeResponse = globalThis.Response;
const BASE = (process.argv[2] || 'http://localhost:8080').replace(/\/+$/, '');
const web = process.env.WEB_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
if (!process.env.JSDOM_PATH) { console.error('Set JSDOM_PATH to a node_modules/jsdom folder.'); process.exit(2); }
const { JSDOM, VirtualConsole } = await import(pathToFileURL(join(process.env.JSDOM_PATH, 'lib', 'api.js')).href);

const errors = [];
let checks = 0;
const expect = (cond, msg) => { checks++; if (!cond) errors.push('FAIL: ' + msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ----- seed data over HTTP as both members ---------------------------------------------------------------------------
async function login(slot) {
  const res = await nodeFetch(`${BASE}/auth/dev?as=${slot}`, { redirect: 'manual' });
  return res.headers.getSetCookie().find((c) => c.startsWith('tandem_sid=')).split(';')[0];
}
const cookieA = await login(1);
const cookieB = await login(2);
const api = (cookie) => async (method, path, body) => {
  const headers = { cookie, Accept: 'application/json' };
  if (method !== 'GET') headers['X-Tandem'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await nodeFetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const A = api(cookieA);
const B = api(cookieB);
const meA = (await A('GET', '/api/me')).body;
const meB = (await B('GET', '/api/me')).body;
const yesterday = new Date(Date.parse(meA.today + 'T12:00:00Z') - 86400e3).toISOString().slice(0, 10);
const stamp = Date.now().toString(36).slice(-4);
const bill = (await A('POST', '/api/tasks', { title: `UI bill ${stamp}`, dueDate: yesterday })).body.task;
const plants = (await B('POST', '/api/tasks', { title: `UI plants ${stamp}`, who: 'either', assigneeId: null, dueDate: meA.today })).body.task;
const sitter = (await A('POST', '/api/tasks', { title: `UI sitter ${stamp}`, dueDate: meA.today, dueTime: '20:00' })).body.task;

// ----- jsdom wired to the server -------------------------------------------------------------------------------------
const vc = new VirtualConsole();
vc.on('error', (...a) => errors.push('console.error: ' + a.map(String).join(' ')));
vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.stack || e.message)));
process.on('unhandledRejection', (e) => errors.push('unhandledRejection: ' + (e && e.stack || e)));

const htmlRes = await nodeFetch(BASE + '/');
const html = (await htmlRes.text()).replace(/<script[^>]*><\/script>/g, '');
const dom = new JSDOM(html, { url: BASE + '/', pretendToBeVisual: true, virtualConsole: vc });
const w = dom.window;

const calls = [];
w.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, BASE);
  calls.push({ method: init.method || 'GET', path: url.pathname });
  const headers = { ...(init.headers || {}), cookie: cookieA };
  const res = await nodeFetch(url, { method: init.method || 'GET', headers, body: init.body, redirect: 'manual' });
  const body = res.status === 204 ? null : await res.text();
  return new NodeResponse(body, { status: res.status, headers: { 'Content-Type': res.headers.get('content-type') || 'application/json' } });
};
// Minimal EventSource over a streaming fetch to the real /api/events.
const sources = [];
class HttpEventSource {
  constructor(path) {
    this.readyState = 0;
    this.ctrl = new AbortController();
    sources.push(this);
    (async () => {
      try {
        const res = await nodeFetch(new URL(path, BASE), { headers: { cookie: cookieA, Accept: 'text/event-stream' }, signal: this.ctrl.signal });
        this.readyState = 1;
        this.onopen && this.onopen({});
        const dec = new TextDecoder();
        let buf = '';
        for await (const chunk of res.body) {
          buf += dec.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            for (const line of block.split('\n')) if (line.startsWith('data: ') && this.onmessage) this.onmessage({ data: line.slice(6) });
          }
        }
      } catch (err) {
        if (err.name !== 'AbortError') errors.push('SSE: ' + err.message);
      }
    })();
  }
  addEventListener(t, f) { if (t === 'message') this.onmessage = f; }
  close() { this.readyState = 2; this.ctrl.abort(); }
}
w.EventSource = HttpEventSource;
w.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
w.scrollTo = () => {};
w.HTMLElement.prototype.scrollIntoView = function () {};
for (const k of ['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'EventSource', 'HTMLElement', 'Element', 'Node', 'NodeFilter', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'fetch', 'matchMedia', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLButtonElement', 'DocumentFragment', 'Text', 'FocusEvent', 'InputEvent']) {
  if (w[k] === undefined) continue;
  Object.defineProperty(globalThis, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
}

const $ = (s) => w.document.querySelector(s);
const $$ = (s) => Array.from(w.document.querySelectorAll(s));
const text = (s) => ($(s) ? $(s).textContent.replace(/\s+/g, ' ').trim() : '');
const click = (sel) => {
  const el = typeof sel === 'string' ? $(sel) : sel;
  if (!el) throw new Error('No element for ' + sel);
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
};
const type = (sel, value) => { const el = $(sel); el.focus(); el.value = value; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const key = (k, target = w.document.activeElement || w.document.body) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const go = async (v) => { click(`[data-act="go"][data-v="${v}"]`); await sleep(400); };
const waitFor = async (fn, ms = 4000) => { for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await sleep(100); } return false; };
const noJunk = (where) => {
  const t = w.document.getElementById('app').textContent;
  if (/undefined|NaN|\[object Object\]/.test(t)) errors.push(`${where}: text contains undefined/NaN/[object Object]`);
};

await import(pathToFileURL(join(web, 'app.js')).href);
await waitFor(() => /UI bill/.test(text('#shell')));

try {
  expect(/UI bill/.test(text('#shell')), 'today view shows the overdue task from the server');
  expect(/UI sitter/.test(text('#shell')), 'today view shows a timed task');
  noJunk('today');

  // Complete, then Undo (reopen).
  click(`[data-act="done"][data-id="${bill.id}"]`);
  expect(await waitFor(async () => (await A('GET', `/api/tasks/${bill.id}`)).body.task.done), 'complete reached the server');
  expect(await waitFor(() => /Undo/.test(text('#snack'))), 'snackbar offers undo');
  click('#snack [data-act="snackact"]');
  expect(await waitFor(async () => !(await A('GET', `/api/tasks/${bill.id}`)).body.task.done), 'undo reopened it on the server');

  // Household: claim the task open to anyone.
  await go('house');
  noJunk('house');
  const take = $(`[data-act="take"][data-id="${plants.id}"]`);
  expect(take, 'a task open to anyone offers to take it');
  if (take) {
    click(take);
    expect(await waitFor(() => /Undo/.test(text('#snack'))), 'claim confirmed in the snackbar');
    expect(await waitFor(async () => (await A('GET', `/api/tasks/${plants.id}`)).body.task.assigneeId === meA.me.id), 'claim reached the server');
  }

  // Detail: edit the title, close flushes it.
  await go('today');
  click(`[data-act="open"][data-id="${sitter.id}"]`);
  await sleep(400);
  expect($('.sheet.detail'), 'detail sheet opens');
  const tf = $('.sheet [data-in="title"]');
  if (tf) {
    tf.focus(); tf.value = `UI sitter booked ${stamp}`; tf.dispatchEvent(new w.Event('input', { bubbles: true }));
    click('.sheet [data-act="close"].iconbtn');
    expect(await waitFor(async () => (await A('GET', `/api/tasks/${sitter.id}`)).body.task.title === `UI sitter booked ${stamp}`), 'title edit saved via PATCH');
  }

  // Delete then Undo (restore).
  click(`[data-act="open"][data-id="${sitter.id}"]`);
  await sleep(400);
  const del = $('.sheet [data-act="del"]');
  if (del) {
    click(del); await sleep(200);
    if ($('.sheet [data-act="del"]')) { click('.sheet [data-act="del"]'); }
    expect(await waitFor(async () => (await A('GET', `/api/tasks/${sitter.id}`)).status === 404), 'delete reached the server');
    if ($('#snack [data-act="snackact"]')) {
      click('#snack [data-act="snackact"]');
      expect(await waitFor(async () => (await A('GET', `/api/tasks/${sitter.id}`)).status === 200), 'undo restored it');
    }
  } else expect(false, 'delete button in detail');

  // Quick add (local parser when AI is off).
  click('[data-act="quick"]');
  await sleep(200);
  type('#qin', `ui laundry ${stamp} tomorrow 7pm`);
  await sleep(100);
  click('[data-act="qadd"]');
  expect(await waitFor(async () => (await A('GET', '/api/tasks')).body.tasks.some((t) => t.title.toLowerCase().includes(`laundry ${stamp}`) && t.dueTime === '19:00')), 'quick add created the task');

  // Realtime: the partner adds a task; it appears without a reload.
  await B('POST', '/api/tasks', { title: `UI from partner ${stamp}`, who: 'member', assigneeId: meA.me.id, dueDate: meA.today });
  expect(await waitFor(() => text('#shell').includes(`UI from partner ${stamp}`)), 'SSE refresh shows the partner task');

  // Week and settings render with server data.
  await go('week');
  noJunk('week');
  expect($$('.wk-d').length === 7, 'week strip has 7 days');
  click('[data-act="go"][data-v="settings"]');
  await sleep(400);
  expect(/calendar/i.test(text('#shell')), 'settings shows calendar section');
  expect($$('[data-act="editmember"]').length >= 1 && !/Either/.test(text('#shell')), 'settings lists members I can edit');
  noJunk('settings');
  key('Escape');
} catch (err) {
  errors.push('script: ' + (err.stack || err.message));
}

for (const s of sources) s.close();
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`UI smoke: ${errors.length} problem(s), ${checks} checks`);
  process.exit(1);
}
console.log(`UI smoke passed: ${checks} checks, ${calls.length} requests to ${BASE}`);
process.exit(0);
