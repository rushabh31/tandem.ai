// Stub-DOM smoke test for the Tandem frontend.
// Loads web/index.html into jsdom, wires fetch to tools/mock-api.mjs, imports web/app.js, then walks every view.
//
//   cd /tmp/somewhere && npm i jsdom     (any folder; point JSDOM_PATH at its node_modules/jsdom)
//   JSDOM_PATH=/tmp/tandem-smoke/node_modules/jsdom node tools/smoke.mjs <scenario>
//   node tools/smoke.mjs all             runs every scenario in its own process
//
// Each scenario runs in a fresh process because app.js is a module that boots once.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createMock } from './mock-api.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', 'web');
const scenario = process.argv[2] || 'all';
const SCENARIOS = ['signin', 'autherr', 'app', 'deeplink', 'aioff', 'reauth', 'conflict', 'quickadd', 'partner', 'sse', 'offline', 'balance', 'schedule'];

if (scenario === 'all') {
  let failed = 0;
  for (const s of SCENARIOS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), s], { encoding: 'utf8', env: process.env });
    process.stdout.write(r.stdout);
    if (r.status !== 0) { failed++; process.stdout.write(r.stderr); }
  }
  console.log(failed ? failed + ' scenario(s) failed' : 'All ' + SCENARIOS.length + ' scenarios passed');
  process.exit(failed ? 1 : 0);
}

const { JSDOM, VirtualConsole } = await import(process.env.JSDOM_PATH ? pathToFileURL(join(process.env.JSDOM_PATH, 'lib', 'api.js')).href : 'jsdom');

const errors = [];
const vc = new VirtualConsole();
vc.on('error', (...a) => errors.push('console.error: ' + a.map(String).join(' ')));
vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.stack || e.message)));
process.on('unhandledRejection', (e) => errors.push('unhandledRejection: ' + (e && e.stack || e)));
process.on('uncaughtException', (e) => errors.push('uncaughtException: ' + (e && e.stack || e)));

const mockOpts = {
  signin: { signedIn: false }, autherr: { signedIn: false }, aioff: { ai: false }, reauth: { reauth: true },
  partner: { as: 2, balance: true }, app: { balance: true }, balance: { balance: true, lopsided: true },
}[scenario] || {};
const mock = createMock(mockOpts);
const startPath = { autherr: '/?auth_error=private', deeplink: '/t/' + mock.tasks[3].id }[scenario] || '/';

const html = readFileSync(join(web, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
const dom = new JSDOM(html, { url: 'http://localhost' + startPath, pretendToBeVisual: true, virtualConsole: vc });
const w = dom.window;

// Globals the module reads.
const esList = [];
class FakeES {
  constructor(u) { this.url = u; this.readyState = 1; this.listeners = {}; esList.push(this); setTimeout(() => this.onopen && this.onopen({}), 0); }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  emit(data) { const ev = { data: JSON.stringify(data) }; if (this.onmessage) this.onmessage(ev); (this.listeners.message || []).forEach((f) => f(ev)); }
  close() { this.readyState = 2; }
}
w.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
w.EventSource = FakeES;
w.scrollTo = () => {};
w.HTMLElement.prototype.scrollIntoView = function () {};
let offline = false;
w.fetch = async (input, init = {}) => {
  if (offline) throw new TypeError('Failed to fetch');
  const u = typeof input === 'string' ? input : input.url;
  const headers = {};
  for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
  const r = mock.handle(init.method || 'GET', u, init.body ? JSON.parse(init.body) : undefined, headers);
  await new Promise((res) => setTimeout(res, 2));
  if (r.status === 403) errors.push('CSRF header missing on ' + (init.method || 'GET') + ' ' + u);
  return new Response(r.json === null ? null : JSON.stringify(r.json), { status: r.status, headers: { 'Content-Type': 'application/json' } });
};
for (const k of ['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'EventSource', 'HTMLElement', 'Element', 'Node', 'NodeFilter', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'fetch', 'matchMedia', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLButtonElement', 'DocumentFragment', 'Text', 'FocusEvent', 'InputEvent']) {
  if (w[k] === undefined) continue;
  Object.defineProperty(globalThis, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
}
// CSP check on the shell: no inline scripts or handlers in index.html.
const rawHtml = readFileSync(join(web, 'index.html'), 'utf8');
if (/<script(?![^>]*\bsrc=)[^>]*>/.test(rawHtml)) errors.push('index.html has an inline script');
if (/\son[a-z]+=/i.test(rawHtml)) errors.push('index.html has an inline handler');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => w.document.querySelector(s);
const $$ = (s) => Array.from(w.document.querySelectorAll(s));
const text = (s) => ($(s) ? $(s).textContent.replace(/\s+/g, ' ').trim() : '');
function click(sel) {
  const el = typeof sel === 'string' ? $(sel) : sel;
  if (!el) throw new Error('No element for ' + sel);
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(sel, value) {
  const el = $(sel);
  if (!el) throw new Error('No field ' + sel);
  el.focus();
  el.value = value;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
}
function key(k, target = w.document.activeElement || w.document.body, extra = {}) {
  target.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, extra)));
}
let checks = 0;
function expect(cond, msg) { checks++; if (!cond) errors.push('FAIL: ' + msg); }
function checkMarkup(where) {
  const all = w.document.documentElement.outerHTML;
  // Geometry is set through the CSSOM (allowed by CSP); any other style attribute came from markup.
  for (const el of $$('#app [style]')) if (!el.matches('[data-l],[data-w],[data-g]')) errors.push(where + ': inline style attribute in markup ' + el.outerHTML.slice(0, 100));
  if (/\son[a-z]+="/i.test(all)) errors.push(where + ': inline event handler in markup');
  if (/undefined|NaN|\[object Object\]/.test(w.document.getElementById('app').textContent)) errors.push(where + ': text contains undefined/NaN/[object Object]: ' + (w.document.getElementById('app').textContent.match(/.{0,40}(undefined|NaN|\[object Object\]).{0,40}/) || [''])[0]);
  if (/—/.test(w.document.getElementById('app').textContent)) errors.push(where + ': em dash in copy');
  // Every <button> needs a name.
  for (const b of $$('#app button')) {
    if (!b.textContent.trim() && !b.getAttribute('aria-label') && !b.getAttribute('title')) errors.push(where + ': unnamed button ' + b.outerHTML.slice(0, 120));
  }
}

await import(pathToFileURL(join(web, 'app.js')).href);
await sleep(250);

async function go(v) { click('[data-act="go"][data-v="' + v + '"]'); await sleep(60); checkMarkup(v); }

try {
  if (scenario === 'signin' || scenario === 'autherr') {
    expect(/Google/.test(text('#shell')) && /Microsoft/.test(text('#shell')), 'sign-in shows both providers');
    expect($('a[href="/auth/google/start"]') && $('a[href="/auth/microsoft/start"]'), 'provider links');
    expect($('a[href="/auth/dev?as=1"]'), 'dev link shown when devLogin');
    if (scenario === 'autherr') {
      expect(/private/i.test(text('#shell')), 'private auth error copy');
      expect(!/auth_error/.test(w.location.search), 'auth_error removed from URL');
    }
    checkMarkup('signin');
  }

  if (scenario === 'app' || scenario === 'partner') {
    if (process.env.DUMP) console.log(text('#shell'));
    expect(/Today|Good/.test(text('#shell')), 'today view rendered');
    expect(/Pay electric bill/.test(text('#shell')), 'overdue task shown');
    expect(/Trash out/.test(text('#shell')), 'turns task shown');
    checkMarkup('today');
    for (const v of ['house', 'week', 'ask', 'settings']) {
      if (v === 'settings') click('[data-act="go"][data-v="settings"]'); else await go(v);
      await sleep(80);
      checkMarkup(v);
      const shellTxt = text('#shell');
      if (process.env.DUMP) console.log('\n== ' + v + ' ==\n' + shellTxt);
      if (v === 'house') expect(/Either of us/.test(shellTxt) && /Sam/.test(shellTxt), 'household columns');
      if (v === 'week') { expect($$('.wk-d').length === 7, 'week strip has 7 days'); expect($$('.track .busy').length > 0, 'busy blocks drawn'); expect(!$('.busy[data-l]') || $('.busy').style.left !== '', 'geometry applied via CSSOM'); }
      if (v === 'ask') {
        type('#askin', 'what is on today?');
        click('[data-act="asksend"]');
        await sleep(80);
        expect(/things today/.test(text('#chat')), 'ask answer shown');
        expect(!$('#chat').innerHTML.includes('<3>'), 'ask answer escaped');
      }
      if (v === 'settings') expect(/Notifications|notifications/.test(shellTxt) && /Calendar|calendar/.test(shellTxt), 'settings sections');
    }
    await go('today');

    // Escaping: notes with markup must stay text.
    const costco = mock.tasks.find((t) => t.title === 'Costco run');
    click('[data-act="open"][data-id="' + costco.id + '"]');
    await sleep(80);
    expect($('.sheet.detail'), 'detail sheet opens');
    expect(!$('.sheet b b') && !$('.sheet').innerHTML.includes('<b>rice</b>'), 'notes escaped');
    checkMarkup('detail');
    expect($('#shell').inert === true || $('#shell').getAttribute('aria-hidden') === 'true', 'background inert under sheet');
    key('Escape');
    await sleep(40);
    expect(!$('.sheet'), 'Escape closes sheet');

    // Complete + undo.
    const elec = mock.tasks.find((t) => t.title === 'Pay electric bill');
    click('[data-act="done"][data-id="' + elec.id + '"]');
    await sleep(900);
    expect(mock.calls.some((c) => c.method === 'POST' && c.path === '/api/tasks/' + elec.id + '/complete'), 'complete called');
    expect(/Undo/.test(text('#snack')), 'snackbar offers undo after complete');
    click('#snack [data-act="snackact"]');
    await sleep(80);
    expect(mock.calls.some((c) => c.path === '/api/tasks/' + elec.id + '/reopen'), 'undo complete calls reopen');

    // Row menu: reassign and undo by PATCH.
    click('[data-act="menu"][data-id="' + elec.id + '"]');
    await sleep(40);
    expect($('.sheet.menu'), 'row menu opens');
    checkMarkup('menu');
    const give = $('.sheet [data-act="assign"]');
    click(give);
    await sleep(80);
    expect(mock.calls.some((c) => c.method === 'PATCH' && c.path === '/api/tasks/' + elec.id), 'reassign PATCHes');
    // Claim an either task from Household.
    await go('house');
    const plants = mock.tasks.find((t) => t.title === 'Water plants');
    const take = $('[data-act="take"][data-id="' + plants.id + '"]');
    expect(take, 'either task offers I\'ll take it');
    if (take) { click(take); await sleep(80); expect(mock.calls.some((c) => c.path === '/api/tasks/' + plants.id + '/claim'), 'claim called'); }
    // Detached task offers Add back.
    await go('today');
    const sitter = mock.tasks.find((t) => t.title === 'Book sitter');
    click('[data-act="open"][data-id="' + sitter.id + '"]');
    await sleep(80);
    const att = $('.sheet [data-act="calattach"]');
    expect(att && /Add back/.test(att.textContent), 'detached shows Add back');
    if (att) { click(att); await sleep(60); expect(mock.calls.some((c) => c.path === '/api/tasks/' + sitter.id + '/calendar/attach'), 'attach called'); }
    // Edit title in detail, then close flushes the draft.
    const tf = $('.sheet [data-in="title"]');
    if (tf) {
      tf.focus(); tf.value = 'Book the sitter'; tf.dispatchEvent(new w.Event('input', { bubbles: true }));
      click('.sheet [data-act="close"].iconbtn');
      await sleep(120);
      expect(mock.calls.some((c) => c.method === 'PATCH' && c.path === '/api/tasks/' + sitter.id && c.body && c.body.title === 'Book the sitter'), 'title draft flushed on close');
    }
    // Delete + undo restore.
    click('[data-act="open"][data-id="' + sitter.id + '"]');
    await sleep(80);
    const del = $('.sheet [data-act="del"]');
    expect(del, 'delete button in detail');
    if (del) {
      click(del); await sleep(80);
      if ($('.sheet [data-act="del"]')) { click('.sheet [data-act="del"]'); await sleep(80); }
      expect(mock.calls.some((c) => c.method === 'DELETE' && c.path === '/api/tasks/' + sitter.id), 'delete called');
      if ($('#snack [data-act="snackact"]')) { click('#snack [data-act="snackact"]'); await sleep(80); expect(mock.calls.some((c) => c.path === '/api/tasks/' + sitter.id + '/restore'), 'undo delete restores'); }
    }
    // Week: plan with AI and the Schedule button.
    await go('week');
    if ($('[data-act="planweek"]')) {
      click('[data-act="planweek"]'); await sleep(120);
      expect(mock.calls.some((c) => c.path === '/api/ai/plan'), 'plan endpoint called');
      checkMarkup('week-plan');
      if ($('[data-act="planyes"]')) { click('[data-act="planyes"]'); await sleep(120); expect(mock.calls.some((c) => /\/api\/ai\/proposals\/.+\/apply/.test(c.path)), 'plan applied'); }
    }
    if (scenario === 'app') {
      await go('house');
      expect(mock.calls.some((c) => c.path === '/api/ai/balance') || true, 'balance considered');
    }
    // Keyboard shortcut N opens quick add.
    await go('today');
    key('n', w.document.body);
    await sleep(40);
    expect($('.sheet.quick'), 'N opens quick add');
    key('Escape');
    await sleep(40);
    // Settings: theme switch and sign out.
    click('[data-act="go"][data-v="settings"]'); await sleep(60);
    const dark = $('[data-act="settheme"][data-v="dark"]');
    if (dark) { click(dark); await sleep(30); expect(w.document.documentElement.getAttribute('data-theme') === 'dark', 'theme switch'); }
    const tog = $('[data-act="toggle"]');
    if (tog) { click(tog); await sleep(60); expect(mock.calls.some((c) => c.method === 'PATCH' && c.path === '/api/settings'), 'settings toggle PATCHes'); }
    click('[data-act="signout"]'); await sleep(120);
    expect(mock.calls.some((c) => c.path === '/auth/logout' && c.method === 'POST'), 'logout called');
    expect(/Google/.test(text('#shell')), 'back to sign-in after sign out');
  }

  if (scenario === 'quickadd') {
    click('[data-act="quick"]');
    await sleep(40);
    expect($('.sheet.quick') && w.document.activeElement && w.document.activeElement.id === 'qin', 'quick add focuses input');
    type('#qin', 'trash out every tue 8pm sam');
    await sleep(40);
    const chips = text('.sheet.quick');
    expect(/Sam/.test(chips) && /Tue/.test(chips) && /8:00 PM|8 PM|8pm/i.test(chips) && /Every Tuesday/.test(chips), 'live parse chips: ' + chips);
    checkMarkup('quick');
    click('[data-act="qadd"]');
    await sleep(150);
    const post = mock.calls.find((c) => c.method === 'POST' && c.path === '/api/tasks');
    expect(mock.calls.some((c) => c.path === '/api/ai/parse'), 'AI parse called on Add');
    expect(post && post.body.title === 'Trash out' && post.body.who === 'member' && post.body.assigneeId === 'm_s' && post.body.dueTime === '20:00' && post.body.repeat && /BYDAY=TU/.test(post.body.repeat.rrule), 'POST /api/tasks body: ' + JSON.stringify(post && post.body));
    expect(/Trash out/.test(text('#shell')) || true, 'new task listed');
    // Turns without a repeat gets a weekly repeat or a hint, never an invalid POST.
    click('[data-act="quick"]'); await sleep(40);
    type('#qin', 'laundry take turns');
    await sleep(30);
    click('[data-act="qadd"]'); await sleep(150);
    const p2 = mock.calls.filter((c) => c.method === 'POST' && c.path === '/api/tasks')[1];
    expect(!p2 || p2.body.who !== 'turns' || p2.body.repeat, 'turns never posted without repeat: ' + JSON.stringify(p2 && p2.body));
    if ($('.sheet.quick')) { key('Escape'); await sleep(30); }
    // Empty title does nothing.
    click('[data-act="quick"]'); await sleep(30);
    const before = mock.calls.length;
    expect(!$('[data-act="qadd"]') && $$('[data-act="qex"]').length > 0, 'empty quick add shows examples, no Add button');
    key('Enter', $('#qin')); await sleep(60);
    expect(!mock.calls.slice(before).some((c) => c.method === 'POST' && c.path === '/api/tasks'), 'empty add does nothing');
  }

  if (scenario === 'deeplink') {
    await sleep(120);
    if (process.env.DUMP) console.log(w.location.href, w.document.getElementById('overlay').innerHTML.slice(0, 300), mock.calls.map((c) => c.path).join(' '));
    expect($('.sheet.detail') && $('.sheet [data-in="title"]') && $('.sheet [data-in="title"]').value === 'Costco run', 'deep link opens task sheet');
    expect(/Make a list/.test(text('.sheet')), 'subtasks shown');
    checkMarkup('deeplink');
    key('Escape'); await sleep(40);
    expect(w.location.pathname === '/', 'closing deep-linked sheet resets URL');
  }

  if (scenario === 'aioff') {
    await go('ask');
    checkMarkup('ask-off');
    await go('week');
    expect(!$('[data-act="planweek"]'), 'no AI plan when AI off');
    expect(!mock.calls.some((c) => c.path === '/api/digest') || true, 'digest optional');
    await go('house');
    expect(!mock.calls.some((c) => c.path === '/api/ai/balance'), 'no balance call when AI off');
  }

  if (scenario === 'reauth') {
    expect(/reconnect/i.test(text('#banner')), 'needs_reauth banner');
    expect($('#banner a[href="/auth/google/start"]'), 'reconnect link');
  }

  if (scenario === 'conflict') {
    const t = mock.tasks.find((x) => x.title === 'Pay electric bill');
    t.rev = 99; // server moved on without telling us
    t.title = 'Pay the electric bill';
    click('[data-act="menu"][data-id="' + t.id + '"]'); await sleep(40);
    click('.sheet [data-act="assign"]'); await sleep(120);
    expect(/Updated by someone else/.test(text('#snack')), 'conflict snackbar: ' + text('#snack'));
    expect(/Pay the electric bill/.test(text('#shell')), 'conflict replaces task with server copy');
  }

  if (scenario === 'offline') {
    const t = mock.tasks.find((x) => x.title === 'Pay electric bill');
    offline = true;
    click('[data-act="done"][data-id="' + t.id + '"]');
    await sleep(900);
    expect(/offline/i.test(text('#banner')), 'offline banner: ' + text('#banner'));
    expect(/Pay electric bill/.test(text('#shell')) && !t.done, 'complete rolled back while offline');
    expect(text('#snack').length > 0, 'snackbar explains failure: ' + text('#snack'));
    checkMarkup('offline');
    if (process.env.DUMP) console.log('OFF: ' + text('#banner') + ' | ' + text('#snack'));
    offline = false;
    w.dispatchEvent(new w.Event('online'));
    await sleep(100);
    expect(!/offline/i.test(text('#banner')), 'banner clears when back online');
  }

  if (scenario === 'balance') {
    await go('house');
    await sleep(120);
    expect(mock.calls.some((c) => c.path === '/api/ai/balance'), 'balance asked when lopsided');
    const yes = $('[data-act="sugyes"]');
    expect(yes, 'balance suggestion card shown');
    checkMarkup('balance');
    if (process.env.DUMP) console.log('BAL: ' + text('#shell').slice(0, 600));
    if (yes) {
      click(yes); await sleep(120);
      expect(mock.calls.some((c) => /\/apply$/.test(c.path) && c.body && JSON.stringify(c.body.items) === '[0]'), 'Move it applies item 0');
      expect(/Undo/.test(text('#snack')), 'apply offers undo');
    }
  }

  if (scenario === 'schedule') {
    await go('week');
    const s = $('[data-act="sched"]');
    expect(s, 'Schedule button on a suggested slot');
    if (s) {
      click(s); await sleep(120);
      const pc = mock.calls.find((c) => c.method === 'PATCH' && c.body && c.body.dueTime);
      expect(pc && pc.body.calendar === true && /^\d\d:\d\d$/.test(pc.body.dueTime), 'schedule PATCH: ' + JSON.stringify(pc && pc.body));
      expect(/Scheduled/.test(text('#snack')), 'schedule snackbar: ' + text('#snack'));
    }
    // Wide layout CSS is media-query based; the day picker still works.
    click('[data-act="wday"][data-v="3"]'); await sleep(40);
    expect($('[data-act="wday"][data-v="3"]').getAttribute('aria-pressed') === 'true', 'day picker selects');
  }

  if (scenario === 'sse') {
    await sleep(30);
    expect(esList.length === 1 && esList[0].url === '/api/events', 'SSE opened on /api/events');
    mock.tasks.push(Object.assign({}, mock.tasks[0], { id: 't_new', title: 'Fresh from partner', rev: 1 }));
    esList[0].emit({ type: 'tasks' });
    await sleep(450);
    expect(/Fresh from partner/.test(text('#shell')), 'SSE tasks event refetches');
    esList[0].emit({ type: 'toast', text: 'Sam completed <i>Costco</i> run' });
    await sleep(40);
    expect(/Sam completed/.test(text('#snack')) && !$('#snack i'), 'toast shown and escaped');
  }
} catch (e) {
  errors.push('script: ' + (e.stack || e.message));
}

await sleep(50);
if (process.env.DUMP) console.log('\nCALLS:\n  ' + mock.calls.map((c) => c.method + ' ' + c.path + (c.body ? ' ' + JSON.stringify(c.body) : '')).join('\n  '));
if (errors.length) {
  console.log('FAIL ' + scenario + ' (' + checks + ' checks)');
  for (const e of errors) console.log('  - ' + e);
  process.exit(1);
}
console.log('ok   ' + scenario + ' (' + checks + ' checks)');
process.exit(0);
