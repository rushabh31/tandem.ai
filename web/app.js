// Tandem web app. Plain ES module: no framework, no build step.
// Sections: helpers, api, state, task store, data loading, realtime, render (shell, views), sheets,
// quick add, actions, events, push, boot.

import { DOW, DOWF, MONF, addDays, diffDays, fmtShort, fmtLong, fmtMonthDay, relDay, time12, time12Short, toHours, hoursLabel, zoned, isISODate, hm, parts, setTZ } from './dates.js';
import { parseQuick, rruleLabel, repeatChoices, nextWeekday, weekdayNextWeek } from './parse.js';

/* =========================================================================
   helpers
   ========================================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lcFirst = (s) => { s = String(s || ''); return s.charAt(0).toLowerCase() + s.slice(1); };
const enc = encodeURIComponent;
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const cssq = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {} });
const wideMQ = mq('(min-width: 900px)');
const reducedMotion = () => mq('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isTextEntry = (el) => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(button|checkbox|radio|submit|reset|range|color)$/i.test(el.type || 'text')));

const PATHS = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  people: '<circle cx="9" cy="7.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  calok: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15.5l2 2 4-4"/>',
  spark: '<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  repeat: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M4.9 19.1l2.2-2.2M16.9 7.1l2.2-2.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bell: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 21h4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  alert: '<path d="M12 3l10 18H2zM12 10v5M12 18v.01"/>',
  off: '<path d="M2 2l20 20M8.5 16a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.6M19 12.5a10 10 0 0 0-3-2.2M12 20v.01"/>',
  swap: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  note: '<path d="M5 4h14v16H5zM9 9h6M9 13h6"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
};
function ic(n, s = 20, w = 2) {
  return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PATHS[n] + '</svg>';
}
const logo = (s = 32) => '<svg width="' + s + '" height="' + s + '" viewBox="0 0 32 32" aria-hidden="true"><path class="logo-house" d="M4 15L16 5l12 10v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="19.5" r="3.6" fill="#fff"/><rect x="17" y="16" width="7" height="7" rx="2" fill="#fff" opacity=".8"/></svg>';
const GOOGLE = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.1-3.1A11 11 0 0 0 2.1 7.1l3.6 2.8C6.6 7.3 9.1 5.4 12 5.4z"/></svg>';
const MS = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="9.5" height="9.5" fill="#F25022"/><rect x="12.5" y="2" width="9.5" height="9.5" fill="#7FBA00"/><rect x="2" y="12.5" width="9.5" height="9.5" fill="#00A4EF"/><rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#FFB900"/></svg>';

/** Positions and sizes are applied through the CSSOM after render, so no inline style attributes are needed. */
function applyGeo(root) {
  for (const el of root.querySelectorAll('[data-l],[data-w],[data-g]')) {
    if (el.dataset.l != null) el.style.left = el.dataset.l + '%';
    if (el.dataset.w != null) el.style.width = el.dataset.w + '%';
    if (el.dataset.g != null) el.style.flexGrow = el.dataset.g;
  }
}

/* =========================================================================
   api
   ========================================================================= */
class ApiError extends Error {
  constructor(status, code, message, body) {
    super(message || code || 'Request failed');
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

async function api(path, opts = {}) {
  const method = opts.method || 'GET';
  const headers = { Accept: 'application/json' };
  const init = { method, headers, credentials: 'same-origin', cache: 'no-store' };
  if (method !== 'GET' && method !== 'HEAD') headers['X-Tandem'] = '1';
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  let ctrl = null;
  let timer = null;
  if (opts.timeout && typeof AbortController !== 'undefined') {
    ctrl = new AbortController();
    init.signal = ctrl.signal;
    timer = setTimeout(() => ctrl.abort(), opts.timeout);
  }
  let res;
  let body = null;
  try {
    res = await fetch(path, init);
    if (res.status !== 204) {
      const txt = await res.text();
      if (txt) {
        try { body = JSON.parse(txt); } catch (e) { body = null; }
      }
    }
  } catch (e) {
    if (ctrl && ctrl.signal.aborted) throw new ApiError(0, 'timeout', 'Timed out');
    setOffline(true);
    throw new ApiError(0, 'offline', 'You are offline');
  } finally {
    clearTimeout(timer);
  }
  if (S.offline && navigator.onLine !== false) setOffline(false);
  if (res.ok) return body || {};
  const err = (body && body.error) || {};
  const e = new ApiError(res.status, err.code || 'http_' + res.status, err.message, body);
  if (res.status === 401 && !opts.allow401) showSignin();
  if (res.status === 503 && e.code === 'ai_off') aiTurnedOff();
  throw e;
}

/* =========================================================================
   state
   ========================================================================= */
const S = {
  phase: 'boot', // boot | signin | app | error
  config: null,
  authError: null,
  me: null,
  members: [],
  ai: false,
  vapid: null,
  settings: {},
  today: null,
  tasks: [],
  loaded: false,
  loadError: false,
  view: 'today',
  prev: 'today',
  hseg: null,
  wday: 0,
  showDone: false,
  week: null,
  weekLoading: false,
  balance: { sig: null, proposal: null, loading: false, dismissed: null },
  digest: null,
  digestAt: 0,
  cards: new Map(), // proposal cards (Ask answers and the week plan)
  chat: [],
  typing: false,
  askDraft: '',
  weekPlan: null, // { cardId } | { loading: true }
  sheet: null,
  sheetReturn: null,
  offline: typeof navigator !== 'undefined' && navigator.onLine === false,
  flash: null,
  push: { state: 'unknown' },
  snackAction: null,
  snackHasAction: false,
};

const memberById = (id) => S.members.find((m) => m.id === id) || null;
const sortedMembers = () => S.members.slice().sort((a, b) => (a.slot || 0) - (b.slot || 0));
const cls = (m) => (!m ? 'any' : 'c' + (m.color || 1) + ' s' + ((((m.color || 1) - 1) % 4) + 1));
const others = (id) => sortedMembers().filter((m) => m.id !== id);
/** Me first, then member order. */
const meFirst = () => { const ms = sortedMembers(); return ms.filter((m) => m.isMe).concat(ms.filter((m) => !m.isMe)); };
const aiOn = () => !!S.ai && S.settings.aiEnabled !== false && !S.offline;
const isAdmin = () => !!(S.me && S.me.role === 'admin');
const nyNow = () => zoned(new Date());

function av(m, extra, turn) {
  const txt = m ? m.initial || String(m.name || '?').charAt(0) : 'Any';
  const two = m && txt.length > 1 ? ' two' : '';
  return '<span class="av ' + cls(m) + two + (extra ? ' ' + extra : '') + '" aria-hidden="true">' + esc(txt) +
    (turn ? '<span class="turn">' + ic('repeat', 10, 2.4) + '</span>' : '') + '</span>';
}
/** Up to three small overlapping avatars; with four or more, two and a "+n". */
function avGroup(ms, extra) {
  const show = ms.length > 3 ? ms.slice(0, 2) : ms;
  return '<span class="avg" aria-hidden="true">' + show.map((m) => av(m, extra || 'sm')).join('') +
    (ms.length > 3 ? '<span class="more">+' + (ms.length - 2) + '</span>' : '') + '</span>';
}
/** "Alex or Sam", "Alex, Sam or Jordan", "Alex, Sam or 3 others" (same wording as the server). */
function audienceLabel(names) {
  if (!names || !names.length) return 'anyone';
  if (names.length === 1) return names[0];
  if (names.length === 2) return names[0] + ' or ' + names[1];
  if (names.length === 3) return names[0] + ', ' + names[1] + ' or ' + names[2];
  return names[0] + ', ' + names[1] + ' or ' + (names.length - 2) + ' others';
}
/** "Alex's and Sam's", "Alex's, Sam's and Jordan's". */
function possessives(ms) {
  const p = ms.map((m) => m.name + "'s");
  return p.length < 2 ? p.join('') : p.slice(0, -1).join(', ') + ' and ' + p[p.length - 1];
}
/** The group of an "anyone" task, or null when it is open to the whole household. */
function groupOf(t) {
  if (!t || t.who !== 'either' || !t.memberIds || !t.memberIds.length) return null;
  const g = t.memberIds.map(memberById).filter(Boolean);
  return g.length >= 2 && g.length < S.members.length ? g : null;
}
/** Member ids the task is for right now (DESIGN 3.2). */
function audienceIds(t) {
  if (t.who === 'either') { const g = groupOf(t); return g ? g.map((m) => m.id) : S.members.map((m) => m.id); }
  return t.assigneeId && memberById(t.assigneeId) ? [t.assigneeId] : [];
}
const forMe = (t) => audienceIds(t).includes(S.me.id);
/** The order of a turns task (always a list), limited to people still here. */
function rotaOf(t) {
  const ids = (t.memberIds && t.memberIds.length ? t.memberIds : sortedMembers().map((m) => m.id)).filter((id) => memberById(id));
  return ids;
}
function nextTurn(t) {
  const r = rotaOf(t);
  if (r.length < 2) return null;
  const i = r.indexOf(t.assigneeId);
  return memberById(r[(i + 1) % r.length]);
}
const effMember = (t) => (t.who === 'either' ? null : memberById(t.assigneeId));
function taskAv(t, extra) {
  const g = groupOf(t);
  if (g) return avGroup(g);
  return av(effMember(t), extra, t.who === 'turns');
}
function whoName(t) {
  if (t.who === 'either') { const g = groupOf(t); return g ? audienceLabel(g.map((m) => m.name)) : 'Anyone'; }
  const m = effMember(t);
  const n = m ? m.name : 'Someone';
  return t.who === 'turns' ? n + ' (taking turns)' : n;
}
function calWhere(m) {
  const l = (m.calendar && m.calendar.label) || 'calendar';
  return m.name + "'s " + (/calendar/i.test(l) ? l : l + ' calendar');
}
/** ' It is on Sam's Outlook calendar now.' when the task is on a calendar. */
function calNote(t, now = true) {
  if (!t || !t.calendar || !t.calendar.on || !t.dueDate) return '';
  if (t.who === 'either') {
    if (S.members.length < 2) return '';
    const g = groupOf(t);
    return g ? ' It is on ' + possessives(g) + ' calendars.' : " It is on everyone's calendars.";
  }
  const m = effMember(t);
  if (!m || !m.calendar || m.calendar.status !== 'ok') return '';
  return ' It is on ' + calWhere(m) + (now ? ' now.' : '.');
}

/* =========================================================================
   task store: optimistic overlays, per-task request queue
   ========================================================================= */
const pend = new Map(); // task id -> [{ fields }] not yet confirmed by the server
const queues = new Map(); // task id -> promise chain, keeps writes to one task in order
const deleting = new Set();

function applyLocal(t, f) {
  for (const k of Object.keys(f)) {
    if (k === 'rev') continue;
    if (k === 'calendar' && typeof f.calendar === 'boolean') {
      const was = t.calendar || {};
      t.calendar = { on: f.calendar, state: f.calendar ? (was.on ? was.state : 'pending') : 'off' };
    } else if (k === 'repeat') {
      t.repeat = f.repeat ? { rrule: f.repeat.rrule, label: f.repeat.label || rruleLabel(f.repeat.rrule), mode: f.repeat.mode || (t.repeat && t.repeat.mode) || 'schedule' } : null;
    } else t[k] = f[k];
  }
  return t;
}
function overlay(t) {
  const list = pend.get(t.id);
  if (list) for (const p of list) applyLocal(t, p.fields);
  return t;
}
function removePend(id, entry) {
  const list = pend.get(id);
  if (!list) return;
  const i = list.indexOf(entry);
  if (i >= 0) list.splice(i, 1);
  if (!list.length) pend.delete(id);
}
const taskById = (id) => S.tasks.find((t) => t.id === id) || null;
function upsert(t) {
  if (!t || !t.id) return null;
  overlay(t);
  const i = S.tasks.findIndex((x) => x.id === t.id);
  if (i < 0) S.tasks.push(t);
  else S.tasks[i] = t;
  return t;
}
function dropTask(id) {
  S.tasks = S.tasks.filter((t) => t.id !== id);
}
function enqueue(id, fn) {
  const prev = queues.get(id) || Promise.resolve();
  const p = prev.catch(() => {}).then(fn);
  queues.set(id, p);
  const done = () => { if (queues.get(id) === p) queues.delete(id); };
  p.then(done, done);
  return p;
}

const openTasks = () => S.tasks.filter((t) => !t.done);
function byDue(a, b) {
  const ad = a.dueDate || '9999-12-31';
  const bd = b.dueDate || '9999-12-31';
  if (ad !== bd) return ad < bd ? -1 : 1;
  const at = a.dueTime || '99:99';
  const bt = b.dueTime || '99:99';
  if (at !== bt) return at < bt ? -1 : 1;
  return String(a.createdAt || a.id).localeCompare(String(b.createdAt || b.id));
}
const weekEnd = () => addDays(S.today, 6);
function weekOf(key) {
  const end = weekEnd();
  return openTasks().filter((t) => t.dueDate && t.dueDate <= end &&
    (key === 'either' ? t.who === 'either' : t.who !== 'either' && t.assigneeId === key)).sort(byDue);
}
function balanceCounts() {
  const c = new Map(sortedMembers().map((m) => [m.id, 0]));
  let either = 0;
  const end = weekEnd();
  for (const t of openTasks()) {
    if (!t.dueDate || t.dueDate > end) continue;
    if (t.who === 'either') either++;
    else if (c.has(t.assigneeId)) c.set(t.assigneeId, c.get(t.assigneeId) + 1);
  }
  const vals = [...c.values()];
  const gap = vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : 0;
  const sig = S.today + '|' + [...c.entries()].map((e) => e.join(':')).join(',');
  return { c, either, gap, sig };
}

/** Errors from a write: say so plainly and offer to try again. */
function failSnack(e, retry, what) {
  if (e && (e.status === 401 || e.code === 'ai_off')) return;
  const msg = e && e.code === 'offline' ? 'You are offline. That did not save.' : what || 'Could not save that.';
  snack(msg, retry ? { label: 'Try again', fn: retry } : null);
}
function conflict(e, id) {
  if (!(e && e.status === 409 && e.body && e.body.task)) return false;
  pend.delete(id);
  upsert(e.body.task);
  refresh();
  snack('Updated by someone else, refreshed.');
  return true;
}

/** PATCH a task: change it on screen now, send in order, roll back on failure. */
function patchTask(id, fields, opts = {}) {
  const t = taskById(id);
  if (!t) return Promise.resolve(null);
  const before = {};
  for (const k of Object.keys(fields)) before[k] = clone(t[k] === undefined ? null : t[k]);
  const entry = { fields };
  if (!pend.has(id)) pend.set(id, []);
  pend.get(id).push(entry);
  applyLocal(t, fields);
  refresh();
  return sendPatch(id, entry, before, opts);
}
function sendPatch(id, entry, before, opts = {}) {
  return enqueue(id, async () => {
    const cur = taskById(id);
    if (!cur) { removePend(id, entry); return null; }
    try {
      const res = await api('/api/tasks/' + enc(id), { method: 'PATCH', body: Object.assign({ rev: cur.rev }, entry.fields) });
      removePend(id, entry);
      const nt = upsert(res.task);
      refresh();
      if (opts.msg) {
        const msg = typeof opts.msg === 'function' ? opts.msg(nt) : opts.msg;
        snack(msg, opts.undo ? { label: 'Undo', fn: () => opts.undo(nt) } : null);
      }
      return nt;
    } catch (e) {
      removePend(id, entry);
      if (conflict(e, id)) return null;
      const t2 = taskById(id);
      if (t2) { Object.assign(t2, clone(before)); overlay(t2); }
      refresh();
      failSnack(e, () => patchTask(id, entry.fields, opts));
      return null;
    }
  });
}

/** Text fields save as you type, after a short pause, and on blur. */
const drafts = new Map();
function draftField(id, key, value) {
  const t = taskById(id);
  if (!t) return;
  let d = drafts.get(id);
  if (!d) {
    d = { entry: { fields: {} }, before: {}, timer: null };
    drafts.set(id, d);
    if (!pend.has(id)) pend.set(id, []);
    pend.get(id).push(d.entry);
  }
  if (!(key in d.before)) d.before[key] = t[key];
  d.entry.fields[key] = value;
  t[key] = value;
  clearTimeout(d.timer);
  d.timer = setTimeout(() => flushDraft(id), 700);
}
function flushDraft(id) {
  const d = drafts.get(id);
  if (!d) return null;
  drafts.delete(id);
  clearTimeout(d.timer);
  const f = d.entry.fields;
  if ('title' in f && !String(f.title).trim()) {
    f.title = d.before.title || 'Untitled task';
    const t = taskById(id);
    if (t) t.title = f.title;
  }
  return sendPatch(id, d.entry, d.before, {});
}
function flushAllDrafts() {
  for (const id of [...drafts.keys()]) flushDraft(id);
}

/** POST-style task actions (complete, claim, attach). */
function taskOp(id, local, request, opts = {}) {
  const t = taskById(id);
  if (!t) return Promise.resolve(null);
  const before = clone(t);
  local(t);
  refresh();
  return enqueue(id, async () => {
    try {
      const res = await request();
      if (res.task) upsert(res.task);
      if (res.next) upsert(res.next);
      refresh();
      if (opts.done) opts.done(res);
      return res;
    } catch (e) {
      if (conflict(e, id)) return null;
      const i = S.tasks.findIndex((x) => x.id === id);
      if (i >= 0) S.tasks[i] = overlay(before);
      refresh();
      failSnack(e, opts.retry);
      return null;
    }
  });
}

/* =========================================================================
   data loading
   ========================================================================= */
async function loadMe() {
  const r = await api('/api/me');
  const wasToday = S.today;
  S.me = r.me;
  S.members = (r.members && r.members.length ? r.members : [r.me]).map((m) => (m.id === r.me.id ? Object.assign({}, m, { isMe: true }) : m));
  S.me = memberById(r.me.id) || r.me;
  S.ai = !!r.ai;
  S.vapid = r.vapidPublicKey || null;
  S.settings = r.settings || {};
  if (r.tz) setTZ(r.tz);
  S.today = isISODate(r.today) ? r.today : nyNow().date;
  if (!S.hseg || (S.hseg !== 'either' && !memberById(S.hseg))) S.hseg = S.me.id;
  if (wasToday && wasToday !== S.today) { S.week = null; S.wday = 0; }
  S.phase = 'app';
}

async function loadTasks() {
  const [o, d] = await Promise.all([api('/api/tasks?scope=open'), api('/api/tasks?scope=done')]);
  const map = new Map();
  for (const t of [...(o.tasks || []), ...(d.tasks || [])]) if (!deleting.has(t.id)) map.set(t.id, overlay(t));
  for (const t of S.tasks) if (t._tmp) map.set(t.id, t);
  S.tasks = [...map.values()];
  S.loaded = true;
  S.loadError = false;
}

async function loadDigest(force) {
  if (!aiOn() || (!force && S.digest && Date.now() - S.digestAt < 10 * 60e3)) return;
  S.digestAt = Date.now();
  try {
    const r = await api('/api/digest');
    S.digest = r && (r.headline || r.body) ? r : null;
    refresh();
  } catch (e) { /* the digest is optional */ }
}

async function loadWeek(force) {
  if (!S.today || S.weekLoading) return;
  if (!force && S.week && S.week.from === S.today && Date.now() - S.week.at < 5 * 60e3) return;
  S.weekLoading = true;
  const from = S.today;
  try {
    const r = await api('/api/week?from=' + from + '&days=7');
    S.week = { from, busy: r.busy || {}, slots: r.slots || [], at: Date.now() };
  } catch (e) {
    if (!S.week) S.week = { from, busy: {}, slots: [], at: Date.now(), failed: true };
  } finally {
    S.weekLoading = false;
    refresh();
  }
}

async function loadBalance() {
  if (!aiOn() || !S.loaded) return;
  const b = balanceCounts();
  if (b.gap < 2 || S.balance.sig === b.sig || S.balance.loading || S.balance.dismissed === b.sig) return;
  S.balance = { sig: b.sig, proposal: null, loading: true, dismissed: S.balance.dismissed };
  try {
    const r = await api('/api/ai/balance', { method: 'POST' });
    const p = r && r.proposal;
    if (S.balance.sig === b.sig) S.balance.proposal = p && p.items && p.items.length ? p : null;
  } catch (e) { /* no suggestion then */ } finally {
    S.balance.loading = false;
    refresh();
  }
}

/** Fetch what the current screen needs. Every loader is cheap to call again. */
function ensureData() {
  if (S.phase !== 'app' || !S.loaded) return;
  const v = S.view;
  if (v === 'week' || (v === 'today' && wideMQ.matches && aiOn())) loadWeek();
  if (v === 'house' || (v === 'today' && wideMQ.matches)) loadBalance();
  if (v === 'today') loadDigest();
  if (v === 'settings' && S.push.state === 'unknown') checkPush();
}

let refreshing = null;
let lastRefresh = 0;
async function refreshAll(force) {
  if (S.phase !== 'app') return;
  if (!force && Date.now() - lastRefresh < 4000) return;
  if (refreshing) return refreshing;
  lastRefresh = Date.now();
  refreshing = (async () => {
    try {
      await loadMe();
      await loadTasks();
      if (S.view === 'week' || wideMQ.matches) loadWeek(true);
      loadDigest(true);
      if (S.sheet && S.sheet.type === 'detail') loadActivity(S.sheet.id);
      refresh();
    } catch (e) { /* banners and sign in are handled in api() */ } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

let tasksTimer = null;
function scheduleTasksRefetch() {
  clearTimeout(tasksTimer);
  tasksTimer = setTimeout(async () => {
    try {
      await loadTasks();
      if (S.sheet && S.sheet.type === 'detail') loadActivity(S.sheet.id);
      refresh();
    } catch (e) { /* ignore */ }
  }, 250);
}

/* =========================================================================
   realtime: server sent events, focus, midnight
   ========================================================================= */
let es = null;
let esRetry = 0;
let esTimer = null;
function startSSE() {
  if (es || esTimer || typeof EventSource === 'undefined' || S.phase !== 'app') return;
  es = new EventSource('/api/events');
  es.onopen = () => {
    if (esRetry > 0) refreshAll(true);
    esRetry = 0;
  };
  es.onmessage = (ev) => {
    let d;
    try { d = JSON.parse(ev.data); } catch (e) { return; }
    if (!d || !d.type) return;
    if (d.type === 'tasks') scheduleTasksRefetch();
    else if (d.type === 'me') loadMe().then(refresh, () => {});
    else if (d.type === 'toast' && d.text) toast(String(d.text));
  };
  es.onerror = () => {
    stopSSE();
    esRetry++;
    const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(esRetry, 5)));
    esTimer = setTimeout(async () => {
      esTimer = null;
      if (S.phase !== 'app') return;
      try { await api('/api/me'); } catch (e) { if (e.status === 401) return; }
      startSSE();
    }, delay);
  };
}
function stopSSE() {
  if (es) { es.close(); es = null; }
  if (esTimer && S.phase !== 'app') { clearTimeout(esTimer); esTimer = null; }
}

function setOffline(v) {
  if (S.offline === v) return;
  S.offline = v;
  renderBanner();
  refresh();
  if (!v) refreshAll(true);
}

function aiTurnedOff() {
  if (!S.ai) return;
  S.ai = false;
  refresh();
}

/* =========================================================================
   snackbar
   ========================================================================= */
let snackTimer = null;
const toastQueue = [];
function snack(msg, action, ms) {
  clearTimeout(snackTimer);
  S.snackAction = action ? action.fn : null;
  S.snackHasAction = !!action;
  $('#snack').innerHTML = '<div class="snack"><span>' + esc(msg) + '</span>' + (action ? '<button data-act="snackact">' + esc(action.label) + '</button>' : '') + '</div>';
  snackTimer = setTimeout(hideSnack, ms || (action ? 6000 : 3200));
}
function hideSnack() {
  clearTimeout(snackTimer);
  $('#snack').innerHTML = '';
  S.snackAction = null;
  S.snackHasAction = false;
  const next = toastQueue.shift();
  if (next) snack(next);
}
function toast(text) {
  if (S.snackHasAction) { if (toastQueue.length < 3) toastQueue.push(text); } else snack(text);
}

/* =========================================================================
   render: shell, banners, focus keeping
   ========================================================================= */
let renderQueued = false;
function refresh() {
  if (renderQueued) return;
  renderQueued = true;
  Promise.resolve().then(() => { renderQueued = false; render(); });
}

function focusKeyOf(el, root) {
  if (!el || el === document.body || !root || !root.contains(el)) return null;
  if (el.id) return '#' + el.id;
  const attrs = ['data-act', 'data-id', 'data-v', 'data-i', 'data-j', 'data-card', 'data-ch', 'data-in'];
  const sel = attrs.filter((a) => el.hasAttribute(a)).map((a) => '[' + a + '="' + cssq(el.getAttribute(a)) + '"]').join('');
  return sel ? el.tagName.toLowerCase() + sel : null;
}
function restoreFocus(key, root) {
  if (!key) return;
  let el = null;
  try { el = root.querySelector(key); } catch (e) { return; }
  if (el && el !== document.activeElement) {
    try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
}

function renderBanner() {
  let h = '';
  if (S.offline) h += '<div class="banner" role="status">' + ic('off', 16) + '<span>You are offline. Changes need a connection.</span></div>';
  const cal = S.phase === 'app' && S.me && S.me.calendar;
  if (cal && cal.status === 'needs_reauth') {
    const prov = cal.provider || S.me.provider;
    h += '<div class="banner err">' + ic('alert', 16) + '<span>' + esc(cal.label || 'Your calendar') + ' needs a quick reconnect.</span>' +
      (prov === 'google' || prov === 'microsoft' ? '<a class="btn sec sm" href="/auth/' + prov + '/start">Reconnect</a>' : '') + '</div>';
  }
  const b = $('#banner');
  if (b.innerHTML !== h) b.innerHTML = h;
}

const VIEWS = { today: vToday, house: vHouse, week: vWeek, ask: vAsk, settings: vSettings };
const NAV = [['today', 'Today', 'today'], ['house', 'Household', 'people'], ['week', 'Week', 'cal'], ['ask', 'Ask', 'spark']];

function render() {
  renderBanner();
  const shell = $('#shell');
  if (S.phase === 'boot') {
    shell.innerHTML = '<div class="splash" aria-busy="true">' + logo(56) + '<span class="sr">Loading Tandem</span></div>';
    return;
  }
  if (S.phase === 'signin') {
    shell.innerHTML = vSignin();
    shell.dataset.view = '';
    S.sheet = null;
    renderSheet();
    return;
  }
  if (S.phase === 'error') {
    shell.innerHTML = '<div class="signin">' + logo(56) + '<h1>Tandem</h1><p class="tag">Could not reach your home server.</p><button class="btn pri" data-act="retryboot">Try again</button></div>';
    shell.dataset.view = '';
    return;
  }
  const active = document.activeElement;
  // While typing in Ask, only the conversation updates so the keyboard stays up.
  if (S.view === 'ask' && shell.dataset.view === 'ask' && active && active.id === 'askin' && $('#chat')) {
    $('#chat').innerHTML = chatHTML();
    renderSheet();
    return;
  }
  const v = $('#view');
  const sc = v ? v.scrollTop : 0;
  const same = shell.dataset.view === S.view;
  const fk = focusKeyOf(active, shell);
  const keepVal = isTextEntry(active) && shell.contains(active) ? { v: active.value, s: active.selectionStart, e: active.selectionEnd } : null;
  shell.innerHTML = sidebar() + '<div class="main"><main class="view" id="view">' + VIEWS[S.view]() + '</main></div>' + tabbar();
  shell.dataset.view = S.view;
  applyGeo(shell);
  if (same) $('#view').scrollTop = sc;
  restoreFocus(fk, shell);
  if (keepVal && isTextEntry(document.activeElement)) {
    const a = document.activeElement;
    a.value = keepVal.v;
    try { a.setSelectionRange(keepVal.s, keepVal.e); } catch (e) { /* ignore */ }
  }
  S.flash = null;
  renderSheet();
  ensureData();
}

function sidebar() {
  const me = S.me;
  return '<nav class="sidebar" aria-label="Main"><div class="logo">' + logo() + 'Tandem</div>' +
    '<button class="side-add" data-act="quick">' + ic('plus', 18, 2.4) + 'Add a task<span class="kbd" aria-hidden="true">N</span></button>' +
    NAV.map((n) => '<button class="nav" data-act="go" data-v="' + n[0] + '"' + (S.view === n[0] ? ' aria-current="page"' : '') + '>' + ic(n[2], 20) + n[1] + '</button>').join('') +
    '<span class="grow"></span><button class="nav" data-act="go" data-v="settings"' + (S.view === 'settings' ? ' aria-current="page"' : '') + ' aria-label="Settings">' +
    av(me, 'sm') + '<span class="nm">' + esc(me.name) + '</span><span class="end">' + ic('gear', 18) + '</span></button></nav>';
}
function tabbar() {
  const tab = (n) => '<button class="tab" data-act="go" data-v="' + n[0] + '"' + (S.view === n[0] ? ' aria-current="page"' : '') + '>' + ic(n[2], 22) + n[1] + '</button>';
  return '<nav class="tabbar" aria-label="Main">' + tab(NAV[0]) + tab(NAV[1]) +
    '<button class="fab" data-act="quick" aria-label="Add a task">' + ic('plus', 28, 2.4) + '</button>' + tab(NAV[2]) + tab(NAV[3]) + '</nav>';
}

/* =========================================================================
   render: task rows and shared cards
   ========================================================================= */
function meta(t) {
  const bits = [];
  if (t.done) {
    const by = memberById(t.completedBy);
    bits.push('<span>Done' + (by ? ' by ' + esc(by.isMe ? 'you' : by.name) : '') + '</span>');
  } else if (t.dueDate) {
    const off = diffDays(t.dueDate, S.today);
    const late = off < 0;
    let s = relDay(t.dueDate, S.today) + (t.dueTime ? ', ' + time12(t.dueTime) : '');
    if (off === 0 && t.dueTime) s = time12(t.dueTime);
    bits.push('<span' + (late ? ' class="over"' : '') + '>' + (late ? 'Due ' : '') + esc(s) + '</span>');
  } else bits.push('<span>No date</span>');
  if (t.who === 'turns' && !t.done) {
    const m = memberById(t.assigneeId);
    if (m) bits.push('<span>' + esc(m.isMe ? 'Your' : m.name + "'s") + ' turn</span>');
  }
  if (!t.done && t.dueDate && t.calendar && t.calendar.on && t.calendar.state === 'detached') bits.push('<span>Not on calendar</span>');
  let icons = '';
  if (t.repeat) icons += '<span class="ico" title="' + esc(t.repeat.label) + '">' + ic('repeat', 14) + '<span class="sr">Repeats ' + esc(lcFirst(t.repeat.label)) + '</span></span>';
  const cal = t.calendar || {};
  if (cal.on && t.dueDate && cal.state === 'error') icons += '<span class="ico" title="Calendar sync problem"><i class="calwarn"></i><span class="sr">Calendar sync problem</span></span>';
  else if (cal.on && t.dueDate && cal.state !== 'detached') icons += '<span class="ico" title="On the calendar">' + ic('calok', 14) + '<span class="sr">On the calendar</span></span>';
  const subs = t.subtasks || [];
  if (subs.length) icons += '<span>' + subs.filter((x) => x.done).length + '/' + subs.length + '<span class="sr"> steps done</span></span>';
  return bits.join('<span aria-hidden="true">·</span>') + icons;
}

function row(t, o = {}) {
  const id = esc(t.id);
  const tmp = !!t._tmp;
  return '<div class="row' + (t.done ? ' done' : '') + (tmp ? ' tmp' : '') + (S.flash === t.id ? ' new-flash' : '') + '" data-row="' + id + '">' +
    '<button class="chk" data-act="done" data-id="' + id + '" aria-label="' + (t.done ? 'Mark not done: ' : 'Mark done: ') + esc(t.title) + '"' + (tmp ? ' disabled' : '') + '><i>' + ic('check', 16, 3) + '</i></button>' +
    '<button class="row-main" data-act="open" data-id="' + id + '"' + (tmp ? ' disabled' : '') + '><span class="row-t">' + esc(t.title) + '</span><span class="row-m">' + meta(t) + '</span></button>' +
    (o.take && !tmp ? '<button class="btn sec sm take" data-act="take" data-id="' + id + '">I\'ll take it</button>' : '') +
    '<button class="who" data-act="menu" data-id="' + id + '" aria-label="Assigned to ' + esc(whoName(t)) + '. Reassign or snooze"' + (tmp || t.done ? ' disabled' : '') + '>' + taskAv(t) + '</button></div>';
}
const list = (ts, o) => (ts.length ? '<div class="list">' + ts.map((t) => row(t, o)).join('') + '</div>' : '');
function skeletonList(n = 5) {
  let h = '';
  for (let i = 0; i < n; i++) h += '<div class="skel"><i class="c"></i><i></i></div>';
  return '<div class="list" aria-busy="true">' + h + '</div>';
}

function balanceCard() {
  const b = balanceCounts();
  const ms = sortedMembers();
  const n = (m) => b.c.get(m.id) || 0;
  let cap;
  if (ms.length < 2) cap = 'Everything is with you for now.';
  else if (b.gap <= 1) cap = 'Nicely balanced this week.';
  else if (ms.length === 2) {
    const most = ms.reduce((a, m) => (n(m) > n(a) ? m : a), ms[0]);
    cap = (most.isMe ? 'You have ' : most.name + ' has ') + b.gap + ' more this week.';
  } else {
    const most = ms.reduce((a, m) => (n(m) > n(a) ? m : a), ms[0]);
    const few = ms.reduce((a, m) => (n(m) < n(a) ? m : a), ms[0]);
    cap = (most.isMe ? 'You have' : most.name + ' has') + ' the most this week (' + n(most) + '). ' +
      (few.isMe ? 'You have' : few.name + ' has') + ' the fewest (' + n(few) + ').';
  }
  if (b.either && ms.length > 1) cap += ' ' + b.either + ' more ' + (b.either === 1 ? 'is' : 'are') + ' open to anyone.';
  const label = ms.map((m) => m.name + ' has ' + n(m) + (n(m) === 1 ? ' task.' : ' tasks.')).join(' ');
  const bars = ms.map((m) => '<i class="' + cls(m) + '" data-g="' + Math.max(n(m), 0.3) + '"></i>').join('');
  const legend = '<div class="mlegend" aria-hidden="true">' + ms.map((m) => '<span>' + av(m, 'sm') + esc(m.isMe ? m.name + ' (you)' : m.name) + ' ' + n(m) + '</span>').join('') + '</div>';
  return '<div class="card pad"><div class="meter" role="img" aria-label="' + esc(label) + '">' + bars + '</div>' + legend + '<p class="cap">' + esc(cap) + '</p></div>';
}

function balanceSuggestion() {
  if (!aiOn()) return null;
  const b = balanceCounts();
  const bs = S.balance;
  if (b.gap < 2 || !bs.proposal || bs.sig !== b.sig || bs.dismissed === b.sig) return null;
  const it = bs.proposal.items[0];
  const t = it && taskById(it.taskId);
  if (!t || t.done) return null;
  return { p: bs.proposal, it, t };
}
function suggestCard() {
  const s = balanceSuggestion();
  if (!s) return '';
  const to = memberById(s.it.to);
  const toName = s.it.toName || (to ? to.name : 'them');
  const summary = s.p.summary ? esc(s.p.summary) + ' ' : '';
  return '<div class="ai"><div class="ai-h">' + ic('spark', 14) + 'Suggestion</div><p>' + summary + 'Move <b>' + esc(s.t.title) + '</b> to ' + esc(toName) + '?</p>' +
    (s.it.reason ? '<p class="cap">' + esc(s.it.reason) + '</p>' : '') +
    '<div class="acts"><button class="btn pri sm" data-act="sugyes">Move it</button><button class="btn ghost sm" data-act="sugno">Not now</button></div></div>';
}

/* ----- free times (from /api/week slots) ----- */
function unscheduled() {
  const end = weekEnd();
  return openTasks().filter((t) => !t._tmp && !t.dueTime && (!t.dueDate || t.dueDate <= end)).sort(byDue);
}
function freeSlots() {
  if (!S.week || !S.week.slots) return [];
  const now = nyNow();
  const nowMin = now.h * 60 + now.m;
  const out = [];
  for (const s of S.week.slots) {
    const a = zoned(s.start);
    const z = zoned(s.end);
    let start = a.h * 60 + a.m;
    const end = z.date === a.date ? z.h * 60 + z.m : 24 * 60;
    if (a.date < now.date) continue;
    const orig = [start, end];
    if (a.date === now.date) start = Math.max(start, Math.ceil((nowMin + 15) / 30) * 30);
    const ids = Array.isArray(s.memberIds) ? s.memberIds : S.members.map((m) => m.id);
    if (end - start >= 15) out.push({ date: a.date, start, end, orig, ids });
  }
  return out.sort((x, y) => (x.date + hm(Math.floor(x.start / 60), x.start % 60)).localeCompare(y.date + hm(Math.floor(y.start / 60), y.start % 60)));
}
/** Who is free in a slot, as a sentence start: "You are", "Sam is", "Everyone is", "Alex and Sam are". */
function freeWho(ids) {
  const ms = sortedMembers().filter((m) => ids.includes(m.id));
  if (S.members.length > 1 && ms.length >= S.members.length) return 'Everyone is';
  if (ms.length === 1) return ms[0].isMe ? 'You are' : ms[0].name + ' is';
  const names = ms.map((m) => (m.isMe ? 'you' : m.name));
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + ' are';
}
function suggestions() {
  if (!aiOn()) return [];
  const free = freeSlots();
  const out = [];
  for (const t of unscheduled()) {
    const need = Math.max(15, t.durationMin || 30);
    const pref = t.dueDate && t.dueDate >= S.today ? t.dueDate : null;
    const aud = audienceIds(t);
    if (!aud.length) continue;
    const fits = (s) => s.end - s.start >= need && (t.who === 'either' ? aud.some((id) => s.ids.includes(id)) : s.ids.includes(aud[0]));
    const pick = (pref && free.find((s) => s.date === pref && fits(s))) || free.find((s) => fits(s) && (!pref || s.date >= S.today));
    if (!pick) continue;
    const start = pick.start;
    pick.start += need;
    const span = hoursLabel(pick.orig[0] / 60) + ' to ' + hoursLabel(pick.orig[1] / 60);
    const all = S.members.length > 1 && pick.ids.length >= S.members.length;
    const who = all ? pick.ids : t.who === 'either' ? pick.ids.filter((id) => aud.includes(id)) : [aud[0]];
    out.push({ task: t, dueDate: pick.date, dueTime: hm(Math.floor(start / 60), start % 60), durationMin: need,
      reason: freeWho(who) + ' free from ' + span + '.' });
  }
  return out;
}
function slotsCard(items) {
  return '<div class="card">' + items.map((s) => {
    const when = relDay(s.dueDate, S.today) + ', ' + time12(s.dueTime);
    return '<div class="slot">' + taskAv(s.task) + '<div><b>' + esc(s.task.title) + '</b><small><em>' + esc(when) + '</em>. ' + esc(s.reason) + '</small></div>' +
      '<button class="btn sec sm" data-act="sched" data-id="' + esc(s.task.id) + '" data-v="' + esc(s.dueDate + 'T' + s.dueTime) + '" aria-label="Schedule ' + esc(s.task.title) + ' for ' + esc(when) + '">Schedule</button></div>';
  }).join('') + '</div>';
}

/* =========================================================================
   views
   ========================================================================= */
function greeting() {
  const h = nyNow().h;
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
const EXAMPLES = () => {
  const me = S.me ? S.me.name.toLowerCase() : 'me';
  const other = others(S.me && S.me.id)[0];
  return [
    'trash out every tue 8pm ' + (other ? other.name.toLowerCase() : 'me'),
    'change hvac filter every 3 months ' + me,
    'costco run sat morning anyone',
  ];
};

/** Today's Mine / Everyone filter: shown with three or more people, kept on this device. */
function todayFilter() {
  if (S.members.length < 3) return 'all';
  let v = null;
  try { v = localStorage.getItem('tandem.todayFilter'); } catch (e) { /* private mode */ }
  return v === 'all' ? 'all' : 'mine';
}
function vToday() {
  const head = '<div class="hd"><div><div class="eyebrow">' + esc(fmtLong(S.today)) + '</div><h1>' + greeting() + ', ' + esc(S.me.name) + '</h1></div>' +
    '<button class="iconbtn phone-only" data-act="go" data-v="settings" aria-label="Settings">' + av(S.me, 'lg') + '</button></div>';
  if (!S.loaded) {
    if (S.loadError) return '<div class="wrap">' + head + '<div class="card empty">' + ic('alert', 36, 1.6) + '<b>Could not load your tasks.</b>Check the connection and try again.<div class="acts"><button class="btn sec" data-act="retrytasks">Try again</button></div></div></div>';
    return '<div class="wrap">' + head + '<p class="cap note">Getting your tasks. One moment.</p>' + skeletonList() + '</div>';
  }
  const filt = todayFilter();
  const keep = (t) => filt !== 'mine' || forMe(t) || (t.done && t.completedBy === S.me.id);
  const o = openTasks().filter(keep).sort(byDue);
  const over = o.filter((t) => t.dueDate && t.dueDate < S.today);
  const td = o.filter((t) => t.dueDate === S.today);
  const up = o.filter((t) => !t.dueDate || t.dueDate > S.today);
  const done = S.tasks.filter((t) => t.done && keep(t) && t.completedAt && zoned(t.completedAt).date === S.today)
    .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
  let h = head;
  if (aiOn() && S.digest) {
    h += '<button class="digest" data-act="go" data-v="ask">' + ic('spark', 20) + '<span>' + esc(S.digest.headline || S.digest.body) +
      (S.digest.headline && S.digest.body ? '<small>' + esc(S.digest.body) + '</small>' : '') + '</span>' + ic('right', 16) + '</button>';
  }
  if (!S.tasks.length) {
    h += '<div class="card pad try">' + '<span class="lbl">Add your first task. For example</span>' +
      EXAMPLES().map((e, i) => '<button data-act="qex" data-v="' + i + '">' + ic('plus', 16) + esc(e) + '</button>').join('') + '</div>';
    return '<div class="wrap">' + h + '</div>';
  }
  if (S.members.length >= 3) {
    h += '<div class="seg tfilter" role="group" aria-label="Show tasks">' + [['mine', 'Mine'], ['all', 'Everyone']].map((f) =>
      '<button data-act="tfilter" data-v="' + f[0] + '" aria-pressed="' + (filt === f[0]) + '">' + f[1] + '</button>').join('') + '</div>';
  }
  if (over.length) h += '<h2 class="over">' + ic('alert', 14) + 'Overdue <span class="n">' + over.length + '</span></h2>' + list(over);
  h += '<h2>Today <span class="n">' + td.length + '</span></h2>';
  h += td.length ? list(td) : '<div class="card empty">' + ic('today', 36, 1.6) + '<b>All done for today.</b>Nothing else needs you. Enjoy the evening.</div>';
  if (up.length) h += '<h2>Upcoming <span class="n">' + up.length + '</span></h2>' + list(up);
  if (done.length) h += '<button class="linkrow" data-act="showdone" aria-expanded="' + S.showDone + '">' + ic(S.showDone ? 'down' : 'right', 14) + 'Done today (' + done.length + ')</button>' + (S.showDone ? list(done) : '');
  const sl = suggestions().slice(0, 2);
  const rail = '<aside class="rail" aria-label="This week"><div><h2 class="mt0">This week</h2>' + balanceCard() + '</div>' + suggestCard() +
    (sl.length ? '<div><h2 class="mt0">Needs a time</h2>' + slotsCard(sl) + '</div>' : '') + '</aside>';
  return '<div class="wrap cols"><div>' + h + '</div>' + rail + '</div>';
}

function vHouse() {
  const b = balanceCounts();
  const people = meFirst().map((m) => ({ key: m.id, m, name: m.isMe ? 'Me' : m.name, title: m.name, count: b.c.get(m.id) || 0 }));
  const keys = S.members.length > 1 ? [people[0], { key: 'either', m: null, name: 'Anyone', title: 'Anyone', count: b.either }].concat(people.slice(1)) : people;
  const seg = '<div class="hseg" role="group" aria-label="Whose tasks">' + keys.map((k) =>
    '<button data-act="hseg" data-v="' + esc(k.key) + '" aria-pressed="' + (S.hseg === k.key) + '">' + av(k.m, 'sm') + '<span class="lbltx">' + esc(k.name) + '</span> <span class="n">' + k.count + '</span></button>').join('') + '</div>';
  const many = S.members.length > 4;
  const quiet = [];
  const cols = keys.map((k) => {
    const ts = weekOf(k.key);
    const either = k.key === 'either';
    const isQuiet = many && !either && !ts.length && !k.m.isMe;
    if (isQuiet) quiet.push(k.title);
    const body = ts.length ? '<div class="list">' + ts.map((t) => row(t, { take: either && forMe(t) })).join('') + '</div>' :
      '<div class="card empty sm"><b>' + (either ? 'Nothing in the shared pile.' : k.m.isMe ? 'Nothing for you this week.' : 'Nothing for ' + esc(k.title) + ' this week.') + '</b>' + (either ? 'Tasks open to anyone show up here.' : 'A quiet week. Lucky.') + '</div>';
    return '<section class="' + (S.hseg === k.key ? 'on' : '') + (isQuiet ? ' quiet' : '') + '" aria-label="' + esc(k.title) + '"><h3>' + av(k.m) + esc(k.title) + ' <span class="cap">' + k.count + ' this week</span></h3>' + body +
      (either && ts.length ? '<p class="cap note">Whoever gets to it first. Tap "I\'ll take it" to claim one.</p>' : '') + '</section>';
  }).join('');
  const nothing = quiet.length ? '<p class="cap nothing">Nothing this week: ' + esc(quiet.join(', ')) + '.</p>' : '';
  return '<div class="wrap"><div class="hd"><div><div class="eyebrow">' + esc(fmtMonthDay(S.today) + ' to ' + fmtMonthDay(weekEnd())) + '</div><h1>Household</h1></div></div>' +
    (S.loaded ? '<div class="stack two">' + balanceCard() + suggestCard() + '</div>' + seg + '<div class="hcols">' + cols + '</div>' + nothing : skeletonList()) + '</div>';
}

const pct = (h) => Math.max(0, Math.min(100, ((h - 7) / 15) * 100));
const r1 = (n) => Math.round(n * 10) / 10;
function busyFor(mid, day) {
  const out = [];
  const list = (S.week && S.week.busy && S.week.busy[mid]) || [];
  for (const b of list) {
    const a = zoned(b.start);
    const z = zoned(b.end);
    if (a.date > day || z.date < day) continue;
    const s = a.date < day ? 0 : a.h + a.m / 60;
    const e = z.date > day ? 24 : z.h + z.m / 60;
    if (e > s) out.push([s, e]);
  }
  out.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const b of out) {
    const last = merged[merged.length - 1];
    if (last && b[0] <= last[1]) last[1] = Math.max(last[1], b[1]);
    else merged.push(b.slice());
  }
  return merged;
}

function vWeek() {
  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(S.today, i));
  const o = openTasks();
  const head = '<div class="hd"><div><div class="eyebrow">' + esc(fmtMonthDay(S.today) + ' to ' + fmtMonthDay(weekEnd())) + '</div><h1>This week</h1></div></div>';
  if (!S.loaded) return '<div class="wrap">' + head + skeletonList(4) + '</div>';
  let strip = '<div class="wk" role="group" aria-label="Pick a day">';
  days.forEach((d, i) => {
    const ts = o.filter((t) => t.dueDate === d).sort(byDue);
    const p = parts(d);
    strip += '<button class="wk-d' + (i === 0 ? ' today' : '') + '" data-act="wday" data-v="' + i + '" aria-pressed="' + (S.wday === i) + '" aria-label="' + DOWF[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] + ', ' + MONF[p.m - 1] + ' ' + p.d + '. ' + ts.length + (ts.length === 1 ? ' task' : ' tasks') + '">' +
      '<span class="top"><small>' + DOW[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] + '</small> <b>' + p.d + '</b></span>' +
      '<span class="dots">' + ts.slice(0, 4).map((t) => '<i class="' + cls(effMember(t)) + '"></i>').join('') + (ts.length > 4 ? '<i class="plus">+' + (ts.length - 4) + '</i>' : '') + '</span>' +
      '<span class="wk-more">' + ts.map((t) => {
        const m = effMember(t);
        return '<span class="chip-t ' + cls(m) + '" title="' + esc(whoName(t)) + '">' + (m ? '<b class="ini" aria-hidden="true">' + esc(m.initial || m.name.charAt(0)) + '</b>' : '') + (t.dueTime ? time12Short(t.dueTime) + ' ' : '') + esc(t.title) + '</span>';
      }).join('') + '</span></button>';
  });
  strip += '</div>';
  const day = days[S.wday] || S.today;
  const dts = o.filter((t) => t.dueDate === day).sort(byDue);
  const sugg = suggestions();
  const compact = S.members.length >= 5;
  const lanes = meFirst().map((m) => {
    const busy = busyFor(m.id, day);
    const b = busy.map((x) => '<span class="busy" data-l="' + r1(pct(x[0])) + '" data-w="' + r1(pct(x[1]) - pct(x[0])) + '">Busy</span>').join('');
    const marks = dts.filter((t) => t.dueTime && audienceIds(t).includes(m.id)).map((t) => {
      const h = toHours(t.dueTime);
      return '<span class="mark ' + cls(t.who === 'either' ? null : m) + '" data-l="' + r1(pct(h)) + '" data-w="' + r1(pct(h + (t.durationMin || 45) / 60) - pct(h)) + '" title="' + esc(t.title) + '"></span>';
    }).join('');
    const sg = sugg.filter((s) => s.dueDate === day && audienceIds(s.task).includes(m.id)).map((s) => {
      const h = toHours(s.dueTime);
      return '<span class="mark sug" data-l="' + r1(pct(h)) + '" data-w="' + r1(pct(h + s.durationMin / 60) - pct(h)) + '" title="Suggested: ' + esc(s.task.title) + '"></span>';
    }).join('');
    const hasCal = m.calendar && m.calendar.status !== 'none';
    const summary = !hasCal ? 'no calendar connected' : busy.length ? 'busy ' + busy.map((x) => hoursLabel(x[0] % 24) + ' to ' + (x[1] >= 24 ? 'midnight' : hoursLabel(x[1]))).join(' and ') : 'free all day';
    return '<div class="lane">' + av(m, compact ? 'sm' : '') + '<div class="track" role="img" aria-label="' + esc(m.name + ': ' + summary) + '">' + b + marks + sg + '</div></div>';
  }).join('');
  const tl = '<div class="card tl"><div class="lanes' + (compact ? ' compact' : '') + '">' + lanes + '<div class="axis" aria-hidden="true"><span>7a</span><span>10</span><span>1p</span><span>4</span><span>7</span><span>10</span></div>' +
    (S.weekLoading && !S.week ? '<p class="cap">Checking calendars. One moment.</p>' : S.week && S.week.failed ? '<p class="cap">Could not read the calendars right now.</p>' : '') + '</div>' +
    '<div class="legend"><span><i class="lg-busy"></i>Busy (details stay private)</span><span><i class="lg-task"></i>Task</span>' + (aiOn() ? '<span><i class="lg-sug"></i>Suggested slot</span>' : '') + '</div></div>';
  const dl = '<h2>' + (day === S.today ? 'Today' : esc(fmtShort(day))) + ' <span class="n">' + dts.length + '</span></h2>' +
    (dts.length ? list(dts) : '<div class="card empty sm"><b>Nothing planned.</b>A free day. Keep it that way, or press plus.</div>');
  let ns = '';
  if (aiOn()) {
    const u = unscheduled();
    if (u.length || S.weekPlan) {
      ns = '<h2>' + ic('spark', 14) + 'Needs a time <span class="n">' + u.length + '</span></h2>';
      if (sugg.length) ns += slotsCard(sugg);
      else if (u.length) ns += '<div class="card pad"><p class="cap">' + (S.week ? (S.members.length > 1 ? 'No free time left this week for these.' : 'No free time left this week.') : 'Checking calendars. One moment.') + '</p></div>';
      ns += '<p class="cap note">' + (S.members.length > 1 ? "Slots come from everyone's calendars." : 'Slots come from your calendar.') + ' Nothing is booked until you tap Schedule.</p>';
      if (S.weekPlan && S.weekPlan.loading) ns += '<div class="card pad"><div class="typing" aria-label="Thinking"><i></i><i></i><i></i></div></div>';
      else if (S.weekPlan && S.cards.get(S.weekPlan.cardId)) ns += planCard(S.cards.get(S.weekPlan.cardId), false);
      else if (u.length) ns += '<button class="btn sec sm" data-act="planweek">' + ic('spark', 16) + 'Plan the week with AI</button>';
    }
  }
  return '<div class="wrap">' + head + strip + tl + '<div class="stack two"><div>' + dl + '</div><div>' + ns + '</div></div></div>';
}

/* ----- Ask ----- */
const PROMPTS = ['Plan our Saturday', "What's overdue?", 'Balance this week'];
let cardSeq = 0;
function addCard(proposal) {
  const id = 'c' + ++cardSeq;
  S.cards.set(id, { id, proposal, state: 'open', on: proposal.items.map(() => true), result: '' });
  return id;
}
function planCard(c, isNew) {
  const p = c.proposal;
  const kind = p.kind;
  const title = kind === 'balance' ? 'Balance the week' : kind === 'breakdown' ? 'Suggested steps' : 'Suggested plan';
  const n = c.on.filter(Boolean).length;
  const yes = kind === 'balance' ? (n > 1 ? 'Move them' : 'Move it') : kind === 'breakdown' ? 'Add these' : n > 1 ? 'Schedule these' : 'Schedule it';
  let foot;
  if (c.state === 'open') foot = '<button class="btn pri sm" data-act="planyes" data-card="' + c.id + '"' + (n ? '' : ' disabled') + '>' + yes + '</button><button class="btn ghost sm" data-act="planno" data-card="' + c.id + '">No thanks</button>';
  else if (c.state === 'busy') foot = '<span class="cap">Working on it.</span>';
  else if (c.state === 'yes') foot = '<span class="ok">' + ic('check', 16, 3) + esc(c.result) + '</span>';
  else foot = '<span class="cap">Left as it was.</span>';
  const items = p.items.map((it, j) => {
    const t = it.taskId ? taskById(it.taskId) : null;
    const name = it.title || (t ? t.title : 'Task');
    let tm = '';
    let who = null;
    if (kind === 'plan') {
      tm = it.dueDate ? relDay(it.dueDate, S.today) + (it.dueTime ? ' ' + time12(it.dueTime) : '') : '';
      who = it.assigneeId ? memberById(it.assigneeId) : t ? effMember(t) : null;
    } else if (kind === 'balance') {
      tm = 'Move to';
      who = memberById(it.to);
    }
    return '<button class="plan-i" data-act="planitem" data-card="' + c.id + '" data-j="' + j + '" aria-pressed="' + !!c.on[j] + '"' + (c.state !== 'open' ? ' disabled' : '') + '>' +
      '<span class="box">' + ic('check', 14, 3) + '</span>' + (tm ? '<span class="tm">' + esc(tm) + '</span>' : '') +
      '<span class="tt">' + esc(name) + (it.reason ? '<small>' + esc(it.reason) + '</small>' : '') + '</span>' +
      (kind !== 'breakdown' ? av(who, 'sm') : '') + '</button>';
  }).join('');
  return '<div class="card plan' + (isNew ? ' new' : '') + '"><div class="plan-h">' + ic('spark', 16) + esc(p.summary && kind !== 'breakdown' ? p.summary : title) + '</div>' + items + '<div class="plan-f">' + foot + '</div></div>';
}
function chatHTML() {
  const msgs = [{ from: 'ai', text: 'Hi ' + S.me.name + '. I can plan a day, even out the week, or chase what slipped. I only suggest. Nothing changes until you tap.' }].concat(S.chat);
  let body = msgs.map((m, i) => {
    const isNew = i === msgs.length - 1 && i > 0;
    let h = m.text ? '<div class="msg ' + (m.from === 'ai' ? 'ai-m' : 'me') + (isNew && !m.cardId ? ' new' : '') + '">' + esc(m.text) + '</div>' : '';
    if (m.cardId && S.cards.get(m.cardId)) h += planCard(S.cards.get(m.cardId), isNew);
    return h;
  }).join('');
  if (S.typing) body += '<div class="msg ai-m typing" role="status" aria-label="Thinking"><i></i><i></i><i></i></div>';
  return body;
}
function vAsk() {
  const head = '<div class="hd"><div><div class="eyebrow">Suggests. You decide.</div><h1>Ask</h1></div></div>';
  if (!aiOn()) {
    const why = S.offline ? '<b>You are offline.</b>The assistant needs a connection.' : '<b>The assistant is off.</b>Everything else works as usual.';
    return '<div class="wrap chatw">' + head + '<div class="card empty">' + ic('spark', 36, 1.6) + why + (S.offline ? '' : '<div class="acts"><button class="btn sec" data-act="go" data-v="settings">Open settings</button></div>') + '</div></div>';
  }
  return '<div class="wrap chatw">' + head + '<div class="chat" id="chat" aria-live="polite">' + chatHTML() + '</div>' +
    '<div class="composer"><div class="prompts">' + PROMPTS.map((p) => '<button class="pchip" data-act="ask" data-v="' + esc(p) + '">' + esc(p) + '</button>').join('') + '</div>' +
    '<div class="inbar"><input id="askin" type="text" data-in="ask" value="' + esc(S.askDraft) + '" placeholder="Ask about the house" aria-label="Ask the assistant" autocomplete="off" enterkeyhint="send"><button class="sendb" data-act="asksend" aria-label="Send">' + ic('send', 20) + '</button></div></div></div>';
}

/* ----- Settings ----- */
function sw(key, on, label, dis) {
  return '<span class="swhit"><button class="sw" role="switch" aria-checked="' + !!on + '" data-act="toggle" data-v="' + key + '" aria-label="' + esc(label) + '"' + (dis ? ' disabled' : '') + '></button></span>';
}
function setrow(icon, title, sub, right) {
  return '<div class="setrow">' + (icon || '') + '<div class="tx">' + title + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + (right || '') + '</div>';
}
function calStatusText(m) {
  const c = m.calendar || {};
  if (c.status === 'ok') return esc(c.label || 'Calendar') + ' connected';
  if (c.status === 'needs_reauth') return esc(c.label || 'Calendar') + ' needs a reconnect';
  return 'No calendar connected';
}
function isIOS() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return mq('(display-mode: standalone)').matches || navigator.standalone === true;
}
function pushRows() {
  const st = S.push.state;
  if (st === 'ios-install') return setrow(ic('phone', 20), 'Notifications on iPhone', 'Add Tandem to your Home Screen first. Tap Share, then Add to Home Screen. Then open it from there.');
  if (st === 'unsupported') return setrow(ic('bell', 20), 'This device', S.vapid ? 'This browser cannot show notifications.' : 'Notifications are not set up on the server yet.');
  if (st === 'denied') return setrow(ic('bell', 20), 'This device', 'Notifications are blocked for Tandem. You can allow them in your browser settings.');
  if (st === 'on') return setrow(ic('bell', 20), 'This device', 'Notifications are on here.', '<span class="okpill">' + ic('check', 12, 3) + 'On</span>') +
    '<div class="setrow"><div class="acts"><button class="btn sec sm" data-act="pushtest">Send a test</button><button class="btn ghost sm" data-act="pushoff">Turn off here</button></div></div>';
  if (st === 'unknown') return setrow(ic('bell', 20), 'This device', 'Checking.');
  return '<div class="setrow">' + ic('bell', 20) + '<div class="tx">This device<small>Get a nudge when something is yours or due soon.</small></div></div>' +
    '<div class="setrow"><button class="btn pri sm" data-act="pushon"' + (st === 'busy' ? ' disabled' : '') + '>' + (st === 'busy' ? 'Turning on' : 'Turn on notifications on this device') + '</button></div>';
}
const MAX_MEMBERS = 12;
function memberRow(m) {
  const can = m.isMe || isAdmin();
  const title = esc(m.name) + (m.isMe ? ' (you)' : '') + (m.role === 'admin' ? '<span class="pill">Admin</span>' : '');
  const sub = m.status === 'invited' ? 'Invited. Has not signed in yet.' : calStatusText(m);
  const inner = av(m, 'lg') + '<div class="tx">' + title + '<small>' + sub + '</small></div>';
  if (!can) return '<div class="setrow">' + inner + '</div>';
  return '<button class="setrow tap" data-act="editmember" data-id="' + esc(m.id) + '">' + inner + ic('right', 16) + '</button>';
}
function vSettings() {
  const s = S.settings;
  const me = S.me;
  const ms = sortedMembers();
  const times = ['06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00'];
  if (s.digestTime && times.indexOf(s.digestTime) < 0) times.push(s.digestTime);
  const calRows = ms.filter((m) => m.isMe).map((m) => {
    const c = m.calendar || {};
    const icon = c.provider === 'microsoft' ? MS : c.provider === 'google' ? GOOGLE : ic('cal', 20);
    let right;
    if (c.status === 'ok') right = '<span class="okpill">' + ic('check', 12, 3) + 'Connected</span>';
    else if (c.status === 'needs_reauth') right = m.isMe ? '<a class="btn sec sm" href="/auth/' + esc(c.provider || m.provider) + '/start">Reconnect</a>' : '<span class="okpill warn">Needs a reconnect</span>';
    else right = m.isMe && (m.provider === 'google' || m.provider === 'microsoft') ? '<a class="btn sec sm" href="/auth/' + m.provider + '/start">Connect</a>' : '<span class="okpill off">Not connected</span>';
    const sub = c.status === 'none' || !c.status ? (m.isMe ? 'Connect a calendar so tasks can show up there.' : 'No calendar yet.') :
      'Connected as ' + esc(m.isMe ? 'you' : m.name) + '. Tasks go into ' + esc(c.calendarName || 'Household') + '.';
    return '<div class="setrow">' + icon + '<div class="tx">' + esc(c.label || (m.isMe ? 'Your calendar' : m.name + "'s calendar")) + '<small>' + sub + '</small></div>' + right + '</div>';
  }).join('');
  const aiSub = S.ai || s.aiEnabled === false ? 'Quick add, planning and balance ideas. It never changes anything without a tap.' : 'Not set up on the server. Quick add still works.';
  return '<div class="wrap narrow"><div class="hd center"><button class="iconbtn phone-only" data-act="back" aria-label="Back">' + ic('back', 22) + '</button><h1>Settings</h1></div>' +
    '<h2>Members</h2><div class="card">' + ms.map(memberRow).join('') +
      (isAdmin() ? (ms.length < MAX_MEMBERS ? '<div class="setrow"><button class="btn sec sm" data-act="addmember">' + ic('plus', 16) + 'Add a person</button></div>' :
        setrow('', 'This household is full (' + MAX_MEMBERS + ' people).', '')) : '') + '</div>' +
    '<h2>Calendars</h2><div class="card">' + calRows +
      setrow(ic('calok', 20), 'Read busy times', 'We only see when you are busy. Never what the event is.') +
      '<div class="setrow"><button class="btn ghost sm flush" data-act="resync">' + ic('sync', 16) + 'Sync calendars now</button></div></div>' +
    '<h2>Notifications</h2><div class="card">' +
      setrow(ic('bell', 20), 'Assigned to me', '', sw('notifyAssigned', s.notifyAssigned, 'Notify when assigned to me')) +
      setrow(ic('clock', 20), 'Due soon', '30 minutes before', sw('notifyDue', s.notifyDue, 'Notify when due soon')) +
      setrow(ic('check', 20), 'Someone finished something', '', sw('notifyPartnerDone', s.notifyPartnerDone, 'Notify when a task is finished')) +
      '<div class="setrow">' + ic('today', 20) + '<div class="tx">Morning digest<small>One short note for the day</small></div>' +
        (s.digest ? '<select data-ch="digestTime" aria-label="Digest time">' + times.map((t) => '<option value="' + t + '"' + (s.digestTime === t ? ' selected' : '') + '>' + time12(t) + '</option>').join('') + '</select>' : '') +
        sw('digest', s.digest, 'Morning digest') + '</div>' + pushRows() + '</div>' +
    '<h2>Assistant</h2><div class="card">' + setrow(ic('spark', 20), 'AI suggestions', aiSub + (isAdmin() ? '' : ' Only an admin can change this.'), sw('aiEnabled', S.ai && s.aiEnabled !== false, 'AI suggestions', !isAdmin() || (!S.ai && s.aiEnabled !== false))) + '</div>' +
    '<h2>Appearance</h2><div class="card pad"><div class="seg" role="group" aria-label="Theme">' + ['auto', 'light', 'dark'].map((t) =>
      '<button data-act="settheme" data-v="' + t + '" aria-pressed="' + (getTheme() === t) + '">' + t.charAt(0).toUpperCase() + t.slice(1) + '</button>').join('') + '</div></div>' +
    (isStandalone() ? '' : '<h2>Install</h2><div class="card">' + setrow(ic('phone', 20), 'Add Tandem to your home screen', 'On iPhone: tap Share, then Add to Home Screen. On Android: tap Install in the browser menu.') + '</div>') +
    '<div class="foot-center"><button class="btn ghost" data-act="signout">Sign out</button><p class="cap">Tandem runs on your home server. Your data stays home.</p></div></div>';
}

/* ----- Sign in ----- */
function vSignin() {
  const c = S.config || {};
  const p = c.providers || {};
  const err = S.authError === 'private' ? 'This home is private. Sign in with the account that was added for you.' :
    S.authError ? 'Sign in did not finish. Please try again.' : '';
  let btns = '';
  if (p.google) btns += '<a class="idp" href="/auth/google/start">' + GOOGLE + 'Continue with Google</a>';
  if (p.microsoft) btns += '<a class="idp" href="/auth/microsoft/start">' + MS + 'Continue with Microsoft</a>';
  if (!btns && !c.devLogin) btns = '<p class="cap">No sign in method is set up yet.</p>';
  return '<div class="signin">' + logo(72) + '<h1>' + esc(c.appName || 'Tandem') + '</h1><p class="tag">Run the house together.</p>' +
    (err ? '<p class="autherr" role="alert">' + esc(err) + '</p>' : '') + btns +
    '<p class="cap">Signing in also connects your calendar, so your tasks can show up there.</p>' +
    (c.devLogin ? '<p class="devlinks">' + (c.devMembers && c.devMembers.length ? c.devMembers : [{ slot: 1 }, { slot: 2 }]).map((d) =>
      '<a href="/auth/dev?as=' + enc(d.slot) + '">Dev: sign in as ' + esc(d.name || d.slot) + '</a>').join('') + '</p>' : '') +
    '<p class="cap foot">Private to your household. Hosted at home.</p></div>';
}

/* =========================================================================
   sheets: quick add, row menu, task detail
   ========================================================================= */
let sheetSeq = 0;
function setInert(on) {
  for (const id of ['shell', 'banner']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.inert = on;
    if (on) el.setAttribute('aria-hidden', 'true');
    else el.removeAttribute('aria-hidden');
  }
}
function openSheet(sh) {
  if (!S.sheet) S.sheetReturn = focusKeyOf(document.activeElement, document.body);
  sh.sid = String(++sheetSeq);
  S.sheet = sh;
  renderSheet();
}
function closeSheet() {
  if (!S.sheet) return;
  flushAllDrafts();
  S.sheet = null;
  if (/^\/t\//.test(location.pathname)) history.replaceState(null, '', '/');
  const k = S.sheetReturn;
  S.sheetReturn = null;
  render();
  if (k) restoreFocus(k, document.body);
}

function renderSheet() {
  const o = $('#overlay');
  const sh = S.sheet;
  $('#app').classList.toggle('has-sheet', !!sh);
  if (!sh) {
    if (o.innerHTML) o.innerHTML = '';
    setInert(false);
    return;
  }
  if (((sh.type === 'detail' || sh.type === 'menu') && !taskById(sh.id) && !sh.pending) || ((sh.type === 'member' || sh.type === 'remove') && !memberById(sh.id))) {
    S.sheet = null;
    o.innerHTML = '';
    setInert(false);
    return;
  }
  setInert(true);
  const label = { quick: 'Add a task', menu: 'Task actions', detail: 'Task details', member: 'Person', addmember: 'Add a person', remove: 'Remove from household' }[sh.type];
  const existing = $('.sheet', o);
  if (existing && existing.dataset.sid === sh.sid) {
    if (sh.type === 'quick') drawQA();
    else patchSheet(existing, sheetInner(sh));
    return;
  }
  const inner = sh.type === 'quick' ? quickSheet() : sheetInner(sh);
  o.innerHTML = '<div class="scrim" data-act="close"></div><div class="sheet ' + sh.type + '" data-sid="' + sh.sid + '" role="dialog" aria-modal="true" aria-label="' + label + '"><div class="grab" aria-hidden="true"></div>' + inner + '</div>';
  applyGeo(o);
  if (sh.type === 'quick') drawQA();
  // Focus inside the sheet straight away, in the same tap, so the phone keyboard opens for quick add.
  const f = sh.type === 'quick' ? $('#qin') : $('.sheet [data-act="close"].iconbtn', o);
  if (f) try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); }
}

function sheetInner(sh) {
  if (sh.type === 'menu') return menuSheet(taskById(sh.id));
  if (sh.type === 'member') return memberSheet(sh);
  if (sh.type === 'addmember') return addMemberSheet(sh);
  if (sh.type === 'remove') return removeSheet(sh);
  return detailSheet(taskById(sh.id));
}

/** Update an open sheet without moving the field someone is typing in. */
function patchSheet(sheetEl, html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const nf = tpl.content;
  const active = document.activeElement;
  const fk = focusKeyOf(active, sheetEl);
  for (const sel of ['.sh-h', '.sh-f']) {
    const oldEl = $(sel, sheetEl);
    const newEl = nf.querySelector(sel);
    if (oldEl && newEl) oldEl.replaceWith(newEl);
    else if (oldEl) oldEl.remove();
    else if (newEl) sheetEl.appendChild(newEl);
  }
  const oldB = $('.sh-b', sheetEl);
  const newB = nf.querySelector('.sh-b');
  if (oldB && newB) {
    const sc = oldB.scrollTop;
    const kids = Array.from(newB.children);
    const keep = isTextEntry(active) && oldB.contains(active) ? Array.from(oldB.children).find((c) => c.contains(active)) : null;
    const twin = keep ? kids.findIndex((c) => c.dataset.k && c.dataset.k === keep.dataset.k) : -1;
    if (keep && twin >= 0) {
      for (const c of Array.from(oldB.children)) if (c !== keep) c.remove();
      keep.before(...kids.slice(0, twin));
      keep.after(...kids.slice(twin + 1));
    } else oldB.replaceChildren(...kids);
    oldB.scrollTop = sc;
  }
  const footer = $('.sh-f', sheetEl);
  const body = $('.sh-b', sheetEl);
  if (footer && body && footer.previousElementSibling !== body) body.after(footer);
  applyGeo(sheetEl);
  if (!sheetEl.contains(document.activeElement)) restoreFocus(fk, sheetEl);
}

function menuSheet(t) {
  if (!t) return '<div class="sh-h"><b>Task</b></div><div class="sh-b"></div>';
  const id = esc(t.id);
  const it = (act, v, icon, label) => '<button class="menu-i" data-act="' + act + '" data-id="' + id + '" data-v="' + esc(v) + '">' + icon + esc(label) + '</button>';
  let h = '<div class="sh-h"><b>' + esc(t.title) + '</b><button class="iconbtn" data-act="close" aria-label="Close">' + ic('x', 20) + '</button></div><div class="sh-b">';
  const give = (v, m, label) => '<button class="pk" data-act="assign" data-id="' + id + '" data-v="' + esc(v) + '" aria-label="' + esc(label) + '">' + av(m, 'sm') + esc(m ? (m.isMe ? 'Me' : m.name) : 'Anyone') + '</button>';
  let heading = 'Give to';
  let chips = '';
  if (t.who === 'turns') {
    heading = 'Give this turn to';
    for (const mid of rotaOf(t)) if (mid !== t.assigneeId) { const m = memberById(mid); chips += give(m.id, m, 'Give this turn to ' + (m.isMe ? 'me' : m.name)); }
  } else if (t.who === 'either') {
    for (const m of meFirst()) chips += give(m.id, m, 'Give to ' + (m.isMe ? 'me' : m.name));
  } else {
    for (const m of meFirst()) if (m.id !== t.assigneeId) chips += give(m.id, m, 'Give to ' + (m.isMe ? 'me' : m.name));
    if (S.members.length > 1) chips += give('either', null, 'Open to anyone');
  }
  if (chips) h += '<div class="menu-h" id="give-l">' + heading + '</div><div class="menu-g" role="group" aria-labelledby="give-l">' + chips + '</div>';
  const tomorrow = addDays(S.today, 1);
  const sat = nextWeekday(S.today, 6, true);
  if (t.dueDate !== tomorrow) h += it('snooze', tomorrow, ic('clock', 22), 'Snooze to tomorrow');
  if (t.dueDate !== sat && sat !== tomorrow) h += it('snooze', sat, ic('clock', 22), diffDays(sat, S.today) > 6 ? 'Snooze to next Saturday' : 'Snooze to Saturday');
  h += it('open', '', ic('note', 22), 'Open details') + '</div>';
  return h;
}

function calDest(t) {
  if (!t.dueDate) return 'Pick a day first.';
  const c = t.calendar || {};
  if (!c.on) return 'Not on a calendar.';
  if (c.state === 'error') return 'The calendar did not take this change. It will try again.';
  if (t.who === 'either') {
    const g = groupOf(t);
    return g ? 'Shows on ' + possessives(g) + ' calendars as free time until one of them takes it.' : "Shows on everyone's calendars as free time until someone takes it.";
  }
  const m = effMember(t);
  if (!m) return 'Not on a calendar.';
  const mc = m.calendar || {};
  if (mc.status === 'none' || !mc.status) return (m.isMe ? 'You have' : m.name + ' has') + ' no calendar connected yet.';
  if (mc.status === 'needs_reauth') return calWhere(m) + ' needs a reconnect first.';
  const where = 'Goes to ' + calWhere(m) + ', ' + (mc.calendarName || 'Household');
  if (t.who === 'turns') { const nx = nextTurn(t); return where + ' this time.' + (nx ? ' Then it goes to ' + (nx.isMe ? 'you' : nx.name) + '.' : ''); }
  return where + '.';
}

/* ----- the Who picker: one person, anyone (everyone or a group), take turns ----- */
/** The current saved value of the sheet being edited (task detail or quick add). */
function curWho() {
  const sh = S.sheet;
  if (sh && sh.type === 'detail') {
    const t = taskById(sh.id);
    return t ? { who: t.who, assigneeId: t.assigneeId, memberIds: t.memberIds || null } : { who: 'member', assigneeId: S.me.id, memberIds: null };
  }
  const p = qaVals();
  return { who: p.who, assigneeId: p.assigneeId, memberIds: p.memberIds || null };
}
function draftFrom(v) {
  const valid = (ids) => (ids || []).filter((id) => memberById(id));
  if (v.who === 'either') { const ids = valid(v.memberIds); return { mode: 'either', assigneeId: null, ids: ids.length >= S.members.length ? [] : ids }; }
  if (v.who === 'turns') { const ids = valid(v.memberIds); return { mode: 'turns', assigneeId: v.assigneeId, ids: ids.length ? ids : sortedMembers().map((m) => m.id) }; }
  return { mode: 'member', assigneeId: v.assigneeId, ids: [] };
}
const whoDraft = () => (S.sheet && S.sheet.whoDraft) || draftFrom(curWho());
/** Fields to save for a draft, or null while it is not valid yet. */
function whoFields(d) {
  if (d.mode === 'member') return d.assigneeId && memberById(d.assigneeId) ? { who: 'member', assigneeId: d.assigneeId } : null;
  if (d.mode === 'either') {
    if (d.ids.length === 1) return null;
    return { who: 'either', assigneeId: null, memberIds: !d.ids.length || d.ids.length >= S.members.length ? null : d.ids.slice() };
  }
  if (d.ids.length < 2) return null;
  return { who: 'turns', assigneeId: d.ids.includes(d.assigneeId) ? d.assigneeId : d.ids[0], memberIds: d.ids.slice() };
}
function sameWho(f, cur) {
  if (f.who !== cur.who) return false;
  if (f.who !== 'either' && f.assigneeId !== cur.assigneeId) return false;
  if (f.who === 'member') return true;
  const a = f.memberIds || [];
  const b = cur.memberIds || [];
  return f.who === 'either' && (!a.length || a.length >= S.members.length) && (!b.length || b.length >= S.members.length) ? true : JSON.stringify(a) === JSON.stringify(b);
}
/** Save the draft if it is valid; otherwise keep it on the sheet and wait for more taps. */
function whoApply(d) {
  const sh = S.sheet;
  if (!sh) return;
  const f = whoFields(d);
  if (!f) { sh.whoDraft = d; renderSheet(); return; }
  sh.whoDraft = null;
  if (sh.type === 'quick') {
    Object.assign(sh.ov, { who: f.who, assigneeId: f.assigneeId, memberIds: f.memberIds || null });
    if (f.who === 'member') sh.edit = null;
    sh.clarify = null;
    drawQA();
    return;
  }
  const t = taskById(sh.id);
  if (!t) return;
  if (sameWho(f, curWho())) { renderSheet(); return; }
  patchTask(t.id, f);
}
function whoPicker(d, o) {
  const n = S.members.length;
  const modes = n > 1 ? [['member', 'One person'], ['either', 'Anyone'], ['turns', 'Take turns']] : [['member', 'One person']];
  const turnsOff = o.gateTurns && !o.hasRepeat;
  let h = '<div class="seg whomode" role="group" aria-labelledby="who-l">' + modes.map((m) =>
    '<button data-act="wmode" data-v="' + m[0] + '" aria-pressed="' + (d.mode === m[0]) + '"' + (m[0] === 'turns' && turnsOff ? ' aria-disabled="true"' : '') + '>' + m[1] + '</button>').join('') + '</div>';
  const chip = (v, m, on, label, extra) => '<button class="pk" data-act="wpick" data-v="' + esc(v) + '" aria-pressed="' + !!on + '">' +
    (extra || '') + av(m, 'sm') + esc(label) + '<span class="tick">' + ic('check', 14, 3) + '</span></button>';
  const nm = (m) => m.name + (m.isMe && n > 1 ? ' (you)' : '');
  let cap = '';
  if (d.mode === 'member') {
    h += '<div class="pick" role="group" aria-label="Who does it">' + meFirst().map((m) => chip(m.id, m, d.assigneeId === m.id, nm(m))).join('') + '</div>';
    if (!d.assigneeId) cap = 'Pick one person.';
  } else if (d.mode === 'either') {
    const everyone = !d.ids.length;
    h += '<div class="pick" role="group" aria-label="Open to">' + chip('all', null, everyone, 'Everyone') +
      meFirst().map((m) => chip(m.id, m, !everyone && d.ids.includes(m.id), nm(m))).join('') + '</div>';
    if (d.ids.length === 1) cap = 'Pick at least two people, or use One person.';
    else if (everyone) cap = 'Open to everyone. Whoever gets to it taps I\'ll take it.';
    else cap = 'Open to ' + audienceLabel(sortedMembers().filter((m) => d.ids.includes(m.id)).map((m) => m.name)) + '. Whoever gets to it taps I\'ll take it.';
  } else {
    h += '<div class="pick" role="group" aria-label="Who takes turns, in order">' + sortedMembers().map((m) => {
      const i = d.ids.indexOf(m.id);
      return chip(m.id, m, i >= 0, nm(m), i >= 0 ? '<span class="ord" aria-label="number ' + (i + 1) + '">' + (i + 1) + '</span>' : '');
    }).join('') + '</div>';
    if (d.ids.length < 2) cap = 'Taking turns needs at least two people.';
    else {
      const cur = d.ids.includes(d.assigneeId) ? d.assigneeId : d.ids[0];
      const i = d.ids.indexOf(cur);
      const after = d.ids.slice(i + 1).concat(d.ids.slice(0, i)).map((id) => memberById(id).name);
      h += '<div class="thistime cap"><label for="wthis">This time:</label><select id="wthis" data-ch="wthis">' + d.ids.map((id) => {
        const m = memberById(id);
        return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(m.name) + '</option>';
      }).join('') + '</select><span>Then ' + esc(after.join(', then ')) + '.</span></div>';
    }
  }
  if (o.hint) cap = 'Taking turns needs a repeat. Pick one below first.';
  if (cap) h += '<p class="cap" role="status">' + esc(cap) + '</p>';
  return h;
}

function detailSheet(t) {
  const sh = S.sheet;
  if (!t) {
    return '<div class="sh-h"><b>Task</b><button class="iconbtn" data-act="close" aria-label="Close">' + ic('x', 20) + '</button></div><div class="sh-b">' +
      '<div data-k="load"><div class="skel bare"><i></i></div><div class="skel bare"><i></i></div><div class="skel bare"><i></i></div></div></div>';
  }
  const id = esc(t.id);
  const today = S.today;
  // Day choices
  let days = '<option value=""' + (t.dueDate ? '' : ' selected') + (t.repeat ? ' disabled' : '') + '>No date</option>';
  const from = addDays(today, -7);
  const to = addDays(today, 90);
  if (t.dueDate && t.dueDate < from) days += '<option value="' + esc(t.dueDate) + '" selected>' + esc(relDay(t.dueDate, today)) + '</option>';
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const off = diffDays(d, today);
    const lab = relDay(d, today) + (off >= -1 && off <= 1 ? ' (' + relDay(d, today, true) + ')' : '');
    days += '<option value="' + d + '"' + (t.dueDate === d ? ' selected' : '') + '>' + esc(lab) + '</option>';
  }
  if (t.dueDate && t.dueDate > to) days += '<option value="' + esc(t.dueDate) + '" selected>' + esc(relDay(t.dueDate, today)) + '</option>';
  // Time choices
  let times = '<option value="">Any time</option>';
  let found = false;
  for (let m = 5 * 60; m <= 23 * 60 + 30; m += 30) {
    const v = hm(Math.floor(m / 60), m % 60);
    if (v === t.dueTime) found = true;
    times += '<option value="' + v + '"' + (v === t.dueTime ? ' selected' : '') + '>' + time12(v) + '</option>';
  }
  if (t.dueTime && !found) times += '<option value="' + esc(t.dueTime) + '" selected>' + time12(t.dueTime) + '</option>';
  // Repeat choices
  const choices = repeatChoices(t.dueDate || today);
  if (t.repeat && !choices.some((c) => c.rrule === t.repeat.rrule)) choices.unshift({ rrule: t.repeat.rrule, label: t.repeat.label || rruleLabel(t.repeat.rrule) });
  const rep = '<option value="">Does not repeat</option>' + choices.map((c) => '<option value="' + esc(c.rrule) + '"' + (t.repeat && t.repeat.rrule === c.rrule ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('');
  // Who
  const whoHTML = whoPicker(whoDraft(), { gateTurns: true, hasRepeat: !!t.repeat, hint: sh.turnsHint && !t.repeat });
  // Calendar
  const cal = t.calendar || {};
  let calExtra = '';
  if (t.dueDate && cal.state === 'detached') calExtra = '<button class="btn sec sm calrow-act" data-act="calattach" data-id="' + id + '">Add back</button>';
  const calText = t.dueDate && cal.state === 'detached' ? 'Not on calendar. It was removed there.' : calDest(t);
  const calOn = !!cal.on && !!t.dueDate && cal.state !== 'detached';
  // Steps
  const subs = (t.subtasks || []).map((s) => '<li class="subrow"><button class="sub" data-act="subtog" data-id="' + id + '" data-v="' + esc(s.id) + '" aria-pressed="' + !!s.done + '"><span class="box">' + ic('check', 14, 3) + '</span><span>' + esc(s.title) + '</span></button>' +
    '<button class="iconbtn sm" data-act="subdel" data-id="' + id + '" data-v="' + esc(s.id) + '" aria-label="Remove step: ' + esc(s.title) + '">' + ic('x', 16) + '</button></li>').join('');
  let gen = '';
  if (sh.gen === 'loading') gen = '<div class="gen" aria-busy="true"><div class="skel bare"><i></i></div><div class="skel bare"><i></i></div><div class="skel bare"><i></i></div></div>';
  else if (sh.gen && sh.gen.items) {
    gen = '<div class="gen"><div class="ai-h">' + ic('spark', 14) + 'Suggested steps</div><ul>' + sh.gen.items.map((s) => '<li class="sub"><span class="box"></span><span>' + esc(s.title) + '</span></li>').join('') + '</ul>' +
      '<div class="acts"><button class="btn pri sm" data-act="genyes" data-id="' + id + '">Add these</button><button class="btn ghost sm" data-act="genno">Discard</button></div></div>';
  } else if (aiOn()) gen = '<button class="btn sec sm genbtn" data-act="gen" data-id="' + id + '">' + ic('spark', 16) + 'Break it down with AI</button>';
  // Activity
  let act;
  if (sh.activity == null) act = '<div class="skel bare"><i></i></div><div class="skel bare"><i></i></div>';
  else if (!sh.activity.length) act = '<p class="cap">Nothing yet.</p>';
  else {
    act = '<ul class="log">' + sh.activity.map((a) => {
      let when = '';
      if (a.at) { const z = zoned(a.at); when = ' · ' + relDay(z.date, today) + ', ' + time12(hm(z.h, z.m)); }
      return '<li>' + ic(/complet/i.test(a.text || '') ? 'check' : 'clock', 14) + '<span>' + esc(a.text) + esc(when) + '</span></li>';
    }).join('') + '</ul>';
  }
  return '<div class="sh-h"><b>Task</b><button class="iconbtn" data-act="close" aria-label="Close">' + ic('x', 20) + '</button></div><div class="sh-b">' +
    '<div data-k="title"><input class="title-in" data-in="title" data-id="' + id + '" value="' + esc(t.title) + '" aria-label="Title" maxlength="200" enterkeyhint="done"></div>' +
    '<div class="field" data-k="who"><span class="lbl" id="who-l">Who</span>' + whoHTML + '</div>' +
    '<div class="field pair" data-k="when"><label><span class="lbl">Day</span><select class="inp" data-ch="day" data-id="' + id + '">' + days + '</select></label>' +
      '<label><span class="lbl">Time</span><select class="inp" data-ch="time" data-id="' + id + '">' + times + '</select></label></div>' +
    '<div class="field" data-k="repeat"><label><span class="lbl">Repeat</span><select class="inp" id="repeat-sel" data-ch="repeat" data-id="' + id + '">' + rep + '</select></label></div>' +
    '<div class="field card" data-k="cal"><div class="setrow">' + ic('calok', 20) + '<div class="tx">Add to calendar<small>' + esc(calText) + '</small></div>' + calExtra +
      '<span class="swhit"><button class="sw" role="switch" aria-checked="' + calOn + '" data-act="setcal" data-id="' + id + '" aria-label="Add to calendar"' + (!t.dueDate || cal.state === 'detached' ? ' disabled' : '') + '></button></span></div></div>' +
    '<div class="field" data-k="notes"><label><span class="lbl">Notes</span><textarea class="inp" data-in="notes" data-id="' + id + '" placeholder="Anything worth knowing">' + esc(t.notes) + '</textarea></label></div>' +
    '<div class="field" data-k="steps"><span class="lbl">Steps</span><ul>' + subs + '</ul>' + gen + '</div>' +
    '<div data-k="addstep"><div class="addstep"><input class="inp" id="addstep-in" data-id="' + id + '" placeholder="Add a step" aria-label="Add a step" autocomplete="off" enterkeyhint="done" maxlength="200"><button class="btn sec" data-act="subadd" data-id="' + id + '">Add</button></div></div>' +
    '<div class="field" data-k="activity"><span class="lbl">Activity</span>' + act + '</div>' +
    '</div><div class="sh-f"><button class="btn danger" data-act="del" data-id="' + id + '" aria-label="Delete task">' + ic('trash', 18) + 'Delete</button>' +
    '<button class="btn pri" data-act="donesheet" data-id="' + id + '">' + ic('check', 18, 2.6) + (t.done ? 'Mark not done' : 'Mark done') + '</button></div>';
}

/* ----- members: edit, add, remove ----- */
const LOOKS = ['blue', 'orange', 'purple', 'teal', 'pink', 'olive', 'red', 'sky', 'brown', 'indigo', 'gold', 'plum'];
const SHAPES = ['circle', 'rounded square', 'hexagon', 'leaf'];
const PROVIDERS = { google: 'Google', microsoft: 'Microsoft' };
const shHead = (title) => '<div class="sh-h"><b>' + esc(title) + '</b><button class="iconbtn" data-act="close" aria-label="Close">' + ic('x', 20) + '</button></div>';
const errLine = (sh) => (sh.err ? '<p class="cap err" role="alert">' + esc(sh.err) + '</p>' : '');
function memberError(e) {
  const c = e && e.code;
  if (c === 'name_taken') return 'Someone in the household already has that name.';
  if (c === 'color_taken') return 'Someone else has that look. Pick another.';
  if (c === 'member_exists') return 'That account is already in the household.';
  if (c === 'household_full') return 'This household is full (' + MAX_MEMBERS + ' people).';
  if (c === 'last_admin') return 'The household needs at least one admin.';
  if (c === 'already_signed_in') return 'They have signed in already, so the account cannot change.';
  if (c === 'cannot_remove_self') return 'You cannot remove yourself.';
  if (c === 'forbidden') return 'Only an admin can do that.';
  if (c === 'offline') return 'You are offline. That did not save.';
  return (e && e.status === 400 && e.message) || 'Could not save that.';
}
function providerOptions(cur) {
  const p = (S.config && S.config.providers) || {};
  let keys = Object.keys(PROVIDERS).filter((k) => p[k]);
  if (!keys.length) keys = Object.keys(PROVIDERS);
  if (cur && keys.indexOf(cur) < 0 && PROVIDERS[cur]) keys.push(cur);
  return keys.map((k) => '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + (k === 'microsoft' ? 'Microsoft (work, school or personal Microsoft account)' : 'Google') + '</option>').join('');
}
async function ensureConfig() {
  if (S.config) return;
  try { S.config = await api('/api/config', { allow401: true }); renderSheet(); } catch (e) { /* both providers are offered */ }
}
function memberSheet(sh) {
  const m = memberById(sh.id);
  if (!m) return shHead('Person') + '<div class="sh-b"></div>';
  const d = sh.draft;
  const admin = isAdmin() && !m.isMe;
  const ini = (d.initial || d.name || '?').trim().slice(0, 2) || '?';
  const taken = new Map(S.members.filter((x) => x.id !== m.id).map((x) => [x.color, x.name]));
  const swatches = LOOKS.map((nm, i) => {
    const n = i + 1;
    const by = taken.get(n);
    const label = nm + ' ' + SHAPES[i % 4] + (by ? ', taken by ' + by : '');
    return '<button class="swatch" data-act="mlook" data-v="' + n + '" aria-pressed="' + (d.color === n) + '" aria-label="' + esc(label) + '"' + (by ? ' aria-disabled="true" title="' + esc(by) + '"' : '') + '>' +
      av({ color: n, initial: ini, name: d.name }, 'lg') + '</button>';
  }).join('');
  let h = shHead(m.isMe ? 'You' : m.name) + '<div class="sh-b">' +
    '<div class="field formrow" data-k="mname"><label><span class="lbl">Name</span><input class="inp" id="mname" data-in="mf" data-f="name" value="' + esc(d.name) + '" maxlength="40" autocomplete="off"></label>' +
    '<label class="ini"><span class="lbl">Initial</span><input class="inp" id="minitial" data-in="mf" data-f="initial" value="' + esc(d.initial) + '" maxlength="2" autocomplete="off"></label></div>' +
    '<div class="field" data-k="mlook"><span class="lbl" id="look-l">Look</span><div class="swatches" role="group" aria-labelledby="look-l">' + swatches + '</div></div>';
  if (admin) {
    h += '<div class="field card" data-k="madmin"><div class="setrow">' + ic('gear', 20) + '<div class="tx">Admin<small>Admins can add, change and remove people.</small></div>' +
      '<span class="swhit"><button class="sw" role="switch" aria-checked="' + (d.role === 'admin') + '" data-act="madmin" aria-label="Admin"></button></span></div></div>';
    if (m.status === 'invited') {
      h += '<div class="field" data-k="mprov"><label><span class="lbl">Account type</span><select class="inp" data-ch="mprov">' + providerOptions(d.provider) + '</select></label></div>' +
        '<div class="field" data-k="memail"><label><span class="lbl">Email</span><input class="inp" type="email" id="memail" data-in="mf" data-f="email" value="' + esc(d.email) + '" autocomplete="off" inputmode="email"></label></div>';
    }
    h += '<div class="field" data-k="mremove"><button class="btn danger flush" data-act="mremove" data-id="' + esc(m.id) + '">' + ic('trash', 18) + 'Remove from household</button></div>';
  }
  h += '<div data-k="merr">' + errLine(sh) + '</div></div><div class="sh-f"><button class="btn ghost" data-act="close">Cancel</button><button class="btn pri" data-act="msave"' + (sh.busy ? ' disabled' : '') + '>' + (sh.busy ? 'Saving' : 'Save') + '</button></div>';
  return h;
}
function addMemberSheet(sh) {
  const d = sh.draft;
  return shHead('Add a person') + '<div class="sh-b">' +
    '<p class="cap" data-k="addhelp">They sign in with this account. Tandem does not send email, so tell them yourself.</p>' +
    '<div class="field" data-k="aname"><label><span class="lbl">Name</span><input class="inp" id="aname" data-in="mf" data-f="name" value="' + esc(d.name) + '" maxlength="40" autocomplete="off"></label></div>' +
    '<div class="field" data-k="aprov"><label><span class="lbl">Account type</span><select class="inp" data-ch="mprov">' + providerOptions(d.provider) + '</select></label></div>' +
    '<div class="field" data-k="aemail"><label><span class="lbl">Email</span><input class="inp" type="email" id="aemail" data-in="mf" data-f="email" value="' + esc(d.email) + '" autocomplete="off" inputmode="email" placeholder="name@example.com"></label></div>' +
    '<div data-k="merr">' + errLine(sh) + '</div></div><div class="sh-f"><button class="btn ghost" data-act="close">Cancel</button><button class="btn pri" data-act="maddsave"' + (sh.busy ? ' disabled' : '') + '>' + (sh.busy ? 'Adding' : 'Add') + '</button></div>';
}
function removeSheet(sh) {
  const m = memberById(sh.id);
  if (!m) return shHead('Remove') + '<div class="sh-b"></div>';
  const opts = '<option value="anyone"' + (sh.reassign === 'anyone' ? ' selected' : '') + '>Anyone</option>' +
    others(m.id).map((x) => '<option value="' + esc(x.id) + '"' + (sh.reassign === x.id ? ' selected' : '') + '>' + esc(x.isMe ? x.name + ' (you)' : x.name) + '</option>').join('');
  return shHead('Remove ' + m.name) + '<div class="sh-b"><div class="warnbox" data-k="rtext">' +
    esc(m.name) + ' will be signed out and cannot sign in again. They leave every rota. Their Tandem events are removed from their calendar. Done tasks and history stay.</div>' +
    '<div class="field" data-k="rto"><label><span class="lbl">Their open tasks go to</span><select class="inp" data-ch="mreassign">' + opts + '</select></label></div>' +
    '<div data-k="merr">' + errLine(sh) + '</div></div><div class="sh-f"><button class="btn ghost" data-act="close">Cancel</button><button class="btn danger solid" data-act="mremoveyes" data-id="' + esc(m.id) + '"' + (sh.busy ? ' disabled' : '') + '>' + esc((sh.busy ? 'Removing ' : 'Remove ') + m.name) + '</button></div>';
}
function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => snack('Link copied.'), () => snack(text));
  } catch (e) { /* fall through */ }
  snack(text);
  return Promise.resolve();
}
async function saveMember() {
  const sh = S.sheet;
  if (!sh || sh.type !== 'member' || sh.busy) return;
  const m = memberById(sh.id);
  if (!m) return;
  const d = sh.draft;
  const body = {};
  if (d.name.trim() !== m.name) body.name = d.name.trim();
  if (d.initial.trim() && d.initial.trim() !== m.initial) body.initial = d.initial.trim();
  if (d.color !== m.color) body.color = d.color;
  if (isAdmin() && !m.isMe) {
    if (d.role !== m.role) body.role = d.role;
    if (m.status === 'invited' && d.provider !== m.provider) body.provider = d.provider;
    if (m.status === 'invited' && d.email.trim() && d.email.trim() !== (m.email || '')) body.email = d.email.trim();
  }
  if (!d.name.trim()) { sh.err = 'Add a name.'; renderSheet(); return; }
  if (!Object.keys(body).length) { closeSheet(); return; }
  sh.busy = true;
  sh.err = null;
  renderSheet();
  try {
    await api('/api/members/' + enc(m.id), { method: 'PATCH', body });
    await loadMe();
    if (S.sheet === sh) closeSheet();
    render();
    snack('Saved.');
  } catch (e) {
    if (S.sheet !== sh) return;
    sh.busy = false;
    sh.err = memberError(e);
    renderSheet();
  }
}
async function addMember() {
  const sh = S.sheet;
  if (!sh || sh.type !== 'addmember' || sh.busy) return;
  const d = sh.draft;
  const name = d.name.trim();
  const email = d.email.trim();
  if (!name) { sh.err = 'Add a name.'; renderSheet(); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { sh.err = 'Add the email address of their ' + PROVIDERS[d.provider] + ' account.'; renderSheet(); return; }
  sh.busy = true;
  sh.err = null;
  renderSheet();
  try {
    const r = await api('/api/members', { method: 'POST', body: { name, provider: d.provider, email } });
    await loadMe();
    if (S.sheet === sh) closeSheet();
    render();
    const who = (r && r.member && r.member.name) || name;
    snack(who + ' can now sign in with that ' + PROVIDERS[d.provider] + ' account. Tandem does not send email, so tell them the address.', { label: 'Copy link', fn: () => copyText(location.origin) }, 9000);
  } catch (e) {
    if (S.sheet !== sh) return;
    sh.busy = false;
    sh.err = memberError(e);
    renderSheet();
  }
}
async function removeMember(id) {
  const sh = S.sheet;
  const m = memberById(id);
  if (!sh || sh.type !== 'remove' || sh.busy || !m) return;
  sh.busy = true;
  sh.err = null;
  renderSheet();
  try {
    const r = await api('/api/members/' + enc(id) + '/remove', { method: 'POST', body: { reassignTo: sh.reassign || 'anyone' } });
    await loadMe();
    await loadTasks().catch(() => {});
    S.week = null;
    if (S.sheet === sh) closeSheet();
    render();
    const n = (r && r.moved) || 0;
    snack(m.name + ' is no longer in the household.' + (n ? ' ' + n + (n === 1 ? ' task was' : ' tasks were') + ' moved.' : ''));
  } catch (e) {
    if (S.sheet !== sh) return;
    sh.busy = false;
    sh.err = memberError(e);
    renderSheet();
  }
}

/* =========================================================================
   quick add
   ========================================================================= */
const parseCtx = () => ({ today: S.today, members: S.members, meId: S.me.id });
function openQuick(text) {
  openSheet({ type: 'quick', text: text || '', ov: {}, edit: null, clarify: null, busy: false, aiDone: false });
}
function quickSheet() {
  const q = S.sheet;
  return '<div class="sh-h"><b>Add a task</b><button class="iconbtn" data-act="close" aria-label="Close">' + ic('x', 20) + '</button></div><div class="sh-b">' +
    '<div class="qa-in"><input id="qin" type="text" data-in="qa" value="' + esc(q.text) + '" placeholder="What needs doing?" aria-label="What needs doing?" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" maxlength="300"></div>' +
    '<div id="qa-prev"></div></div>';
}
function qaVals() {
  const q = S.sheet;
  const p = parseQuick(q.text, parseCtx());
  const v = { title: p.title, who: p.who, assigneeId: p.assigneeId, memberIds: p.memberIds || null, dueDate: p.dueDate, dueTime: p.dueTime, repeat: p.repeat, calendar: null, durationMin: null };
  Object.assign(v, q.ov);
  if (S.members.length < 2 && v.who !== 'member') { v.who = 'member'; v.assigneeId = S.me.id; }
  if (!v.who || (v.who === 'member' && !memberById(v.assigneeId))) { v.who = 'member'; v.assigneeId = S.me.id; }
  v.memberIds = v.who === 'member' ? null : (v.memberIds || []).filter((id) => memberById(id));
  if (v.who === 'either') {
    v.assigneeId = null;
    if (v.memberIds.length === 1) { v.who = 'member'; v.assigneeId = v.memberIds[0]; v.memberIds = null; }
    else if (!v.memberIds.length || v.memberIds.length >= S.members.length) v.memberIds = null;
  }
  if (v.who === 'turns') {
    if (v.memberIds.length < 2) v.memberIds = sortedMembers().map((m) => m.id);
    if (!memberById(v.assigneeId) || !v.memberIds.includes(v.assigneeId)) v.assigneeId = v.memberIds.includes(S.me.id) ? S.me.id : v.memberIds[0];
    if (!v.repeat) {
      const c = repeatChoices(v.dueDate || S.today)[1];
      v.repeat = { rrule: c.rrule, label: c.label };
      v.turnsDefaulted = true;
    }
  }
  if (v.repeat && !v.dueDate) v.dueDate = S.today;
  if (v.dueTime && !v.dueDate) v.dueDate = S.today;
  if (v.calendar == null) v.calendar = !!v.dueDate;
  if (!v.dueDate) v.calendar = false;
  return v;
}
function drawQA() {
  const el = $('#qa-prev');
  const q = S.sheet;
  if (!el || !q || q.type !== 'quick') return;
  if (!q.text.trim()) {
    el.innerHTML = '<div class="try"><span class="lbl">Just type it. For example</span>' + EXAMPLES().map((e, i) => '<button data-act="qex" data-v="' + i + '">' + ic('plus', 16) + esc(e) + '</button>').join('') + '</div>' +
      '<p class="cap qa-help">Say who, when and how often in your own words. You can fix anything before adding.</p>';
    return;
  }
  const fk = focusKeyOf(document.activeElement, el);
  const p = qaVals();
  const e = q.edit;
  const m = p.who === 'either' ? null : memberById(p.assigneeId);
  const g = groupOf(p);
  const whoLabel = p.who === 'turns' ? 'Take turns' : p.who === 'either' ? (g ? audienceLabel(g.map((x) => x.name)) : 'Anyone') : m ? (m.isMe ? m.name + ' (you)' : m.name) : 'Me';
  const chip = (k, c, html, label) => '<button class="chip ' + c + '" data-act="qchip" data-v="' + k + '" aria-expanded="' + (e === k) + '" aria-label="' + esc(label) + '. Tap to change">' + html + '</button>';
  const when = p.dueDate ? relDay(p.dueDate, S.today) + (p.dueTime ? ', ' + time12(p.dueTime) : '') : '';
  let h = '<div class="chips">';
  h += '<button class="chip t" data-act="qfocus" aria-label="Title: ' + esc(p.title || 'untitled') + '"><span>' + esc(p.title || 'Untitled task') + '</span></button>';
  h += chip('who', '', (g ? avGroup(g) : av(m, 'sm', p.who === 'turns')) + esc(whoLabel), 'Who: ' + whoLabel);
  h += p.dueDate ? chip('day', '', ic('clock', 16) + esc(when), 'When: ' + when) : chip('day', 'ghost', ic('plus', 14) + 'When', 'No date');
  h += p.repeat ? chip('repeat', '', ic('repeat', 16) + esc(p.repeat.label), 'Repeats ' + p.repeat.label) : chip('repeat', 'ghost', ic('plus', 14) + 'Repeat', 'Does not repeat');
  if (p.dueDate) {
    const calName = p.who === 'either' ? (g ? possessives(g) + ' calendars' : "Everyone's calendars") : m && m.calendar && m.calendar.label ? m.calendar.label : 'Calendar';
    h += '<button class="chip ' + (p.calendar ? 'on' : 'ghost') + '" data-act="qcal" role="switch" aria-checked="' + !!p.calendar + '" aria-label="Add to calendar">' + ic(p.calendar ? 'calok' : 'cal', 16) + esc(p.calendar ? calName : 'Not on calendar') + '</button>';
  }
  h += '</div>';
  if (e === 'who') {
    h += '<div class="opts col" role="group" aria-label="Change who"><span class="sr" id="who-l">Who</span>' + whoPicker(whoDraft(), { gateTurns: false }) + '</div>';
  } else if (e) {
    let opts = [];
    const cur = (v) => {
      if (e === 'repeat') return (p.repeat ? p.repeat.rrule : '') === v;
      if (v.charAt(0) === 'd') return v === 'dn' ? !p.dueDate : p.dueDate === v.slice(1);
      return v === 'tn' ? !p.dueTime : p.dueTime === v.slice(1);
    };
    let extra = '';
    if (e === 'day') {
      const sat = nextWeekday(S.today, 6, true);
      const nw = weekdayNextWeek(S.today, 1);
      opts = [['d' + S.today, 'Today'], ['d' + addDays(S.today, 1), 'Tomorrow']];
      if (sat !== addDays(S.today, 1)) opts.push(['d' + sat, 'Saturday']);
      if (nw !== addDays(S.today, 1)) opts.push(['d' + nw, 'Next week']);
      if (!p.repeat) opts.push(['dn', 'No date']);
      opts.push(['t09:00', '9 AM'], ['t12:00', 'Noon'], ['t18:00', '6 PM'], ['t20:00', '8 PM'], ['tn', 'Any time']);
      extra = '<label class="optpick">Date <input type="date" data-ch="qdate" value="' + esc(p.dueDate || '') + '" min="' + esc(addDays(S.today, -30)) + '"></label>' +
        '<label class="optpick">Time <input type="time" data-ch="qtime" step="300" value="' + esc(p.dueTime || '') + '"></label>';
    } else {
      opts = [['', 'None']].concat(repeatChoices(p.dueDate || S.today).map((c) => [c.rrule, esc(c.label)]));
      if (p.repeat && !opts.some((o) => o[0] === p.repeat.rrule)) opts.splice(1, 0, [p.repeat.rrule, esc(p.repeat.label)]);
    }
    h += '<div class="opts" role="group" aria-label="Change ' + (e === 'day' ? 'when' : e) + '">' + opts.map((o) => '<button class="opt" data-act="qopt" data-v="' + esc(o[0]) + '" aria-pressed="' + cur(o[0]) + '">' + o[1] + '</button>').join('') + extra + '</div>';
  }
  let note = '';
  if (q.clarify) note = esc(q.clarify);
  else if (p.turnsDefaulted) note = 'Taking turns needs a repeat, so it repeats every week. Change it if you like.';
  else if (q.aiFailed) note = 'Could not read that. You can set the details here.';
  else note = 'Tap a chip to change it.';
  h += '<div class="qa-foot"><span class="cap" role="status">' + note + '</span><button class="btn pri" data-act="qadd"' + (p.title && !q.busy ? '' : ' disabled') + '>' + (q.busy ? 'Adding' : 'Add task') + '</button></div>';
  el.innerHTML = h;
  restoreFocus(fk, el);
}
function normalizeParsed(a) {
  const v = {};
  if (a.title && String(a.title).trim()) v.title = String(a.title).trim().slice(0, 200);
  if (a.who === 'either') { v.who = 'either'; v.assigneeId = null; }
  else if (a.who === 'turns' || a.who === 'member') { v.who = a.who; v.assigneeId = memberById(a.assigneeId) ? a.assigneeId : S.me.id; }
  if (v.who && v.who !== 'member') v.memberIds = Array.isArray(a.memberIds) ? a.memberIds.filter((id) => memberById(id)) : null;
  if (a.dueDate === null || isISODate(a.dueDate)) v.dueDate = a.dueDate || null;
  if (a.dueTime === null || /^\d{2}:\d{2}$/.test(a.dueTime || '')) v.dueTime = a.dueTime || null;
  if (a.repeat && a.repeat.rrule) v.repeat = { rrule: a.repeat.rrule, label: a.repeat.label || rruleLabel(a.repeat.rrule), mode: a.repeat.mode };
  else if (a.repeat === null) v.repeat = null;
  if (typeof a.calendar === 'boolean' && a.dueDate) v.calendar = a.calendar; // without a day the AI's false only means "no day yet"
  if (a.durationMin > 0) v.durationMin = Math.round(a.durationMin);
  return v;
}
async function qadd() {
  const q = S.sheet;
  if (!q || q.type !== 'quick' || q.busy) return;
  let v = qaVals();
  if (!v.title) return;
  const text = q.text;
  const edited = Object.keys(q.ov).length > 0;
  if (aiOn() && !edited && !q.aiDone) {
    q.busy = true;
    drawQA();
    try {
      const r = await api('/api/ai/parse', { method: 'POST', body: { text }, timeout: 4000 });
      if (S.sheet !== q) return;
      q.aiDone = true;
      if (r && r.source === 'ai' && r.parsed) {
        const a = normalizeParsed(r.parsed);
        if (r.clarify) {
          q.ov = a;
          q.clarify = String(r.clarify);
          q.busy = false;
          drawQA();
          return;
        }
        q.ov = a;
        v = qaVals();
      }
    } catch (e) {
      if (S.sheet !== q) return;
      q.aiDone = true;
      if (e.code !== 'timeout' && e.code !== 'offline' && e.code !== 'ai_off') q.aiFailed = true;
    }
    q.busy = false;
  }
  if (!v.title) { drawQA(); return; }
  const body = { title: v.title, who: v.who, calendar: !!v.calendar };
  if (v.who !== 'either') body.assigneeId = v.assigneeId;
  if (v.who !== 'member' && v.memberIds) body.memberIds = v.memberIds;
  if (v.dueDate) body.dueDate = v.dueDate;
  if (v.dueTime) body.dueTime = v.dueTime;
  if (v.durationMin) body.durationMin = v.durationMin;
  if (v.repeat) body.repeat = v.repeat.mode ? { rrule: v.repeat.rrule, mode: v.repeat.mode } : { rrule: v.repeat.rrule };
  closeSheet();
  const tmp = { id: 'tmp_' + Date.now(), _tmp: true, title: v.title, notes: '', who: v.who, assigneeId: v.who === 'either' ? null : v.assigneeId, memberIds: v.memberIds || null,
    dueDate: v.dueDate || null, dueTime: v.dueTime || null, durationMin: v.durationMin || 30, repeat: v.repeat ? { rrule: v.repeat.rrule, label: v.repeat.label } : null,
    calendar: { on: !!v.calendar, state: v.calendar ? 'pending' : 'off' }, done: false, subtasks: [], rev: 0, createdAt: new Date().toISOString() };
  S.tasks.push(tmp);
  render();
  try {
    const r = await api('/api/tasks', { method: 'POST', body });
    dropTask(tmp.id);
    const t = upsert(r.task);
    S.flash = t.id;
    render();
    const when = t.dueDate ? ' for ' + relDay(t.dueDate, S.today).replace(/^(Today|Tomorrow)$/, (x) => x.toLowerCase()) + (t.dueTime ? ', ' + time12(t.dueTime) : '') : '';
    snack('Added' + when + '.' + calNote(t, false), { label: 'Undo', fn: () => deleteTask(t.id) });
  } catch (e) {
    dropTask(tmp.id);
    render();
    failSnack(e, () => openQuick(text), 'Could not add that.');
  }
}

/* =========================================================================
   actions on tasks
   ========================================================================= */
function comesBack(next) {
  const off = diffDays(next.dueDate, S.today);
  return off === 0 ? 'later today' : off === 1 ? 'tomorrow' : 'on ' + fmtShort(next.dueDate);
}
async function completeTask(id) {
  const t = taskById(id);
  if (!t || t.done || t._tmp) return;
  flushDraft(id);
  const rows = $$('[data-row="' + cssq(id) + '"]');
  const anim = rows.length > 0 && !reducedMotion();
  if (anim) {
    rows.forEach((r) => r.classList.add('completing'));
    setTimeout(() => rows.forEach((r) => r.classList.add('leaving')), 430);
  }
  const before = clone(t);
  const req = enqueue(id, () => api('/api/tasks/' + enc(id) + '/complete', { method: 'POST' }));
  req.catch(() => {});
  if (anim) await sleep(650);
  const cur = taskById(id);
  if (cur) Object.assign(cur, { done: true, completedAt: new Date().toISOString(), completedBy: S.me.id });
  render();
  try {
    const res = await req;
    upsert(res.task);
    if (res.next) upsert(res.next);
    render();
    let msg = 'Done. Nice one.';
    if (res.next && res.next.dueDate) {
      const nm = res.next.who === 'turns' ? memberById(res.next.assigneeId) : null;
      msg = 'Done. It comes back ' + comesBack(res.next) + (nm ? ' for ' + (nm.isMe ? 'you' : nm.name) : '') + '.';
    } else if (before.repeat) msg = 'Done. It comes back on schedule.';
    snack(msg, { label: 'Undo', fn: () => reopenTask(id, res.next && res.next.id, true) });
  } catch (e) {
    if (conflict(e, id)) return;
    const i = S.tasks.findIndex((x) => x.id === id);
    if (i >= 0) S.tasks[i] = overlay(before);
    render();
    failSnack(e, () => completeTask(id));
  }
}
function reopenTask(id, nextId, isUndo) {
  if (nextId) dropTask(nextId);
  return taskOp(id, (t) => Object.assign(t, { done: false, completedAt: null, completedBy: null }),
    () => api('/api/tasks/' + enc(id) + '/reopen', { method: 'POST' }),
    {
      done: () => {
        snack(isUndo ? 'Undone.' : 'Marked not done.');
        scheduleTasksRefetch();
      },
      retry: () => reopenTask(id, null, isUndo),
    });
}
function deleteTask(id) {
  const t = taskById(id);
  if (!t) return;
  const before = clone(t);
  deleting.add(id);
  dropTask(id);
  if (S.sheet && S.sheet.id === id) closeSheet();
  else render();
  enqueue(id, async () => {
    try {
      await api('/api/tasks/' + enc(id), { method: 'DELETE' });
      deleting.delete(id);
      snack('Deleted "' + before.title + '".' + (before.calendar && before.calendar.on && before.dueDate ? ' Removed from the calendar too.' : ''), { label: 'Undo', fn: () => restoreTask(before) });
    } catch (e) {
      deleting.delete(id);
      if (e.status === 404) { render(); return; }
      upsert(before);
      render();
      failSnack(e, () => deleteTask(id), 'Could not delete that.');
    }
  });
}
function restoreTask(before) {
  upsert(clone(before));
  render();
  enqueue(before.id, async () => {
    try {
      const r = await api('/api/tasks/' + enc(before.id) + '/restore', { method: 'POST' });
      upsert(r.task);
      render();
      snack('Restored.');
    } catch (e) {
      dropTask(before.id);
      render();
      failSnack(e, () => restoreTask(before), 'Could not bring that back.');
    }
  });
}
function reassign(id, v) {
  const t = taskById(id);
  if (!t) return;
  const prev = { who: t.who, assigneeId: t.assigneeId };
  if (t.who !== 'member') prev.memberIds = t.memberIds || null;
  let fields;
  if (v === 'either') fields = { who: 'either', assigneeId: null, memberIds: null };
  else if (t.who === 'turns') fields = { assigneeId: v };
  else fields = { who: 'member', assigneeId: v };
  const m = memberById(v);
  patchTask(id, fields, {
    msg: (nt) => (v === 'either' ? 'Open to anyone now.' : m && m.isMe ? 'It is yours.' + calNote(nt) : 'Moved to ' + (m ? m.name : 'them') + '.' + calNote(nt)),
    undo: () => patchTask(id, prev, { msg: 'Undone.' }),
  });
}
function snoozeTo(id, date) {
  const t = taskById(id);
  if (!t) return;
  const prev = { dueDate: t.dueDate };
  const fields = { dueDate: date };
  if (!t.dueDate && t.calendar && !t.calendar.on) fields.calendar = true;
  patchTask(id, fields, {
    msg: (nt) => 'Snoozed to ' + relDay(date, S.today).replace(/^Tomorrow$/, 'tomorrow') + '.' + (nt && nt.calendar && nt.calendar.on ? ' The calendar is updated.' : ''),
    undo: () => patchTask(id, prev, { msg: 'Undone.' }),
  });
}
function claimTask(id) {
  const t0 = taskById(id);
  const group = t0 && t0.memberIds && t0.memberIds.length ? t0.memberIds.slice() : null;
  taskOp(id, (t) => Object.assign(t, { who: 'member', assigneeId: S.me.id, memberIds: null }), () => api('/api/tasks/' + enc(id) + '/claim', { method: 'POST' }), {
    done: (res) => snack('It is yours.' + calNote(res.task), { label: 'Undo', fn: () => patchTask(id, { who: 'either', assigneeId: null, memberIds: group }, { msg: 'Back in the shared pile.' }) }),
    retry: () => claimTask(id),
  });
}
function schedule(id, date, time) {
  const t = taskById(id);
  if (!t) return;
  const prev = { dueDate: t.dueDate, dueTime: t.dueTime, calendar: !!(t.calendar && t.calendar.on) };
  patchTask(id, { dueDate: date, dueTime: time, calendar: true }, {
    msg: (nt) => 'Scheduled for ' + relDay(date, S.today).replace(/^(Today|Tomorrow)$/, (x) => x.toLowerCase()) + ' at ' + time12(time) + '.' + calNote(nt, false),
    undo: () => patchTask(id, prev, { msg: 'Undone.' }),
  });
}

/** Subtasks change on screen at once and are sent in order with the task's other writes. */
function subOp(id, local, request) {
  const t = taskById(id);
  if (!t) return;
  const before = clone(t.subtasks || []);
  local(t);
  refresh();
  enqueue(id, async () => {
    try {
      const r = await request();
      if (r && r.task) upsert(r.task);
      refresh();
    } catch (e) {
      const t2 = taskById(id);
      if (t2) t2.subtasks = before;
      refresh();
      failSnack(e);
    }
  });
}

/* ----- proposals (AI) ----- */
async function applyProposal(p, indices) {
  const existed = new Set(S.tasks.map((t) => t.id));
  const before = new Map();
  for (const i of indices) {
    const it = p.items[i];
    const t = it && it.taskId && taskById(it.taskId);
    if (t) before.set(t.id, clone(t));
  }
  if (p.kind === 'breakdown' && p.taskId && taskById(p.taskId)) before.set(p.taskId, clone(taskById(p.taskId)));
  const r = await api('/api/ai/proposals/' + enc(p.id) + '/apply', { method: 'POST', body: { items: indices } });
  const tasks = (r && r.tasks) || [];
  for (const t of tasks) {
    if (!before.has(t.id) && existed.has(t.id)) before.set(t.id, clone(taskById(t.id)));
    upsert(t);
  }
  render();
  return { tasks, undo: () => undoApply(tasks, before, existed) };
}
async function undoApply(tasks, before, existed) {
  const jobs = [];
  for (const t of tasks) {
    const prev = before.get(t.id);
    if (!existed.has(t.id) || !prev) {
      jobs.push(api('/api/tasks/' + enc(t.id), { method: 'DELETE' }).then(() => dropTask(t.id)));
      continue;
    }
    const cur = taskById(t.id) || t;
    const fields = {};
    for (const k of ['who', 'assigneeId', 'dueDate', 'dueTime']) if (JSON.stringify(prev[k] == null ? null : prev[k]) !== JSON.stringify(cur[k] == null ? null : cur[k])) fields[k] = prev[k] == null ? null : prev[k];
    if (fields.who && prev.who !== 'member') fields.memberIds = prev.memberIds || null;
    if (prev.calendar && cur.calendar && !!prev.calendar.on !== !!cur.calendar.on) fields.calendar = !!prev.calendar.on;
    if (Object.keys(fields).length) jobs.push(patchTask(t.id, fields));
    const had = new Set((prev.subtasks || []).map((s) => s.id));
    for (const s of cur.subtasks || []) {
      if (!had.has(s.id)) jobs.push(enqueue(t.id, () => api('/api/subtasks/' + enc(s.id), { method: 'DELETE' })).then((r) => r && upsert(r.task)));
    }
  }
  await Promise.allSettled(jobs);
  render();
  snack('Undone.');
}

async function ask(q) {
  q = String(q || '').trim();
  if (!q || S.typing) return;
  S.chat.push({ from: 'me', text: q });
  S.typing = true;
  S.askDraft = '';
  const inp = $('#askin');
  if (inp) inp.value = '';
  render();
  scrollEnd();
  try {
    const r = await api('/api/ai/ask', { method: 'POST', body: { prompt: q } });
    const m = { from: 'ai', text: r.text || '' };
    if (r.proposal && r.proposal.items && r.proposal.items.length) m.cardId = addCard(r.proposal);
    if (!m.text && !m.cardId) m.text = 'I do not have a suggestion for that one.';
    S.chat.push(m);
  } catch (e) {
    S.chat.push({ from: 'ai', text: e.code === 'ai_off' ? 'The assistant is off right now.' : e.code === 'offline' ? 'You are offline. Try again when you are back.' : 'I could not answer that just now. Try again in a moment.' });
  } finally {
    S.typing = false;
    if (S.view === 'ask') { render(); scrollEnd(); }
  }
}
function scrollEnd() {
  const v = $('#view');
  if (v) v.scrollTop = v.scrollHeight;
}

async function planWeek() {
  if (!aiOn() || (S.weekPlan && S.weekPlan.loading)) return;
  S.weekPlan = { loading: true };
  render();
  try {
    const r = await api('/api/ai/plan', { method: 'POST', body: { from: S.today, days: 7 } });
    const p = r && r.proposal;
    if (p && p.items && p.items.length) S.weekPlan = { cardId: addCard(p) };
    else { S.weekPlan = null; snack('Nothing to plan right now.'); }
  } catch (e) {
    S.weekPlan = null;
    if (e.code !== 'ai_off') snack(e.code === 'offline' ? 'You are offline.' : 'Could not make a plan just now.');
  }
  render();
}

/* =========================================================================
   events
   ========================================================================= */
const A = {
  go(d) {
    if (d.v === 'settings' && S.view !== 'settings') S.prev = S.view;
    if (d.v === 'settings') S.push.state = 'unknown';
    S.view = d.v;
    const v = $('#view');
    render();
    if (v) $('#view').scrollTop = 0;
  },
  back() { S.view = S.prev && S.prev !== 'settings' ? S.prev : 'today'; render(); },
  quick() { openQuick(''); },
  close: closeSheet,
  open(d) { openTask(d.id); },
  menu(d) { const t = taskById(d.id); if (t && !t._tmp && !t.done) openSheet({ type: 'menu', id: d.id }); },
  done(d) { const t = taskById(d.id); if (!t) return; if (t.done) reopenTask(d.id); else completeTask(d.id); },
  donesheet(d) { const t = taskById(d.id); if (!t) return; closeSheet(); if (t.done) reopenTask(d.id); else completeTask(d.id); },
  snackact() { const fn = S.snackAction; hideSnack(); if (fn) fn(); },
  showdone() { S.showDone = !S.showDone; render(); },
  take(d) { claimTask(d.id); },
  assign(d) { closeSheet(); reassign(d.id, d.v); },
  snooze(d) { closeSheet(); snoozeTo(d.id, d.v); },
  async sugyes() {
    const s = balanceSuggestion();
    if (!s) return;
    S.balance.proposal = null;
    render();
    try {
      const r = await applyProposal(s.p, [0]);
      const t = taskById(s.it.taskId) || r.tasks[0];
      const m = memberById(s.it.to);
      snack('Moved to ' + (m ? (m.isMe ? 'you' : m.name) : s.it.toName || 'them') + '.' + calNote(t), { label: 'Undo', fn: r.undo });
    } catch (e) {
      S.balance.proposal = s.p;
      render();
      failSnack(e, () => A.sugyes(), 'Could not move that.');
    }
  },
  sugno() {
    const s = balanceSuggestion();
    S.balance.dismissed = S.balance.sig;
    render();
    if (s) api('/api/ai/proposals/' + enc(s.p.id) + '/dismiss', { method: 'POST' }).catch(() => {});
  },
  editmember(d) {
    const m = memberById(d.id);
    if (!m || (!m.isMe && !isAdmin())) return;
    openSheet({ type: 'member', id: m.id, err: null, busy: false,
      draft: { name: m.name, initial: m.initial || '', color: m.color || 1, role: m.role || 'member', provider: m.provider === 'microsoft' ? 'microsoft' : 'google', email: m.email || '' } });
    if (!m.isMe) ensureConfig();
  },
  addmember() {
    if (!isAdmin()) return;
    const p = (S.config && S.config.providers) || {};
    openSheet({ type: 'addmember', err: null, busy: false, draft: { name: '', provider: p.google === false && p.microsoft ? 'microsoft' : 'google', email: '' } });
    ensureConfig();
  },
  mlook(d) { const sh = S.sheet; if (sh && sh.draft) { sh.draft.color = +d.v; renderSheet(); } },
  madmin() { const sh = S.sheet; if (sh && sh.draft) { sh.draft.role = sh.draft.role === 'admin' ? 'member' : 'admin'; renderSheet(); } },
  msave() { saveMember(); },
  maddsave() { addMember(); },
  mremove(d) { if (isAdmin()) { S.sheet = null; openSheet({ type: 'remove', id: d.id, reassign: 'anyone', err: null, busy: false }); } },
  mremoveyes(d) { removeMember(d.id); },
  hseg(d) { S.hseg = d.v; render(); },
  tfilter(d) { try { localStorage.setItem('tandem.todayFilter', d.v === 'all' ? 'all' : 'mine'); } catch (e) { /* private mode */ } render(); },
  wday(d) { S.wday = +d.v; render(); },
  sched(d) { const [date, time] = String(d.v).split('T'); schedule(d.id, date, time); },
  planweek() { planWeek(); },
  ask(d) { ask(d.v); },
  asksend() { const i = $('#askin'); if (i) ask(i.value); },
  planitem(d) {
    const c = S.cards.get(d.card);
    if (!c || c.state !== 'open') return;
    c.on[+d.j] = !c.on[+d.j];
    render();
  },
  async planyes(d) {
    const c = S.cards.get(d.card);
    if (!c || c.state !== 'open') return;
    const idx = c.on.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) { snack('Pick at least one.'); return; }
    c.state = 'busy';
    render();
    try {
      const r = await applyProposal(c.proposal, idx);
      c.state = 'yes';
      const k = c.proposal.kind;
      c.result = k === 'balance' ? 'Moved.' : k === 'breakdown' ? 'Steps added.' : 'Scheduled.' + (r.tasks.some((t) => t.calendar && t.calendar.on) ? ' Calendars are updated.' : '');
      render();
      snack(c.result, { label: 'Undo', fn: async () => { await r.undo(); c.state = 'open'; render(); } });
    } catch (e) {
      c.state = 'open';
      render();
      failSnack(e, null, 'Could not do that just now.');
    }
  },
  planno(d) {
    const c = S.cards.get(d.card);
    if (!c || c.state !== 'open') return;
    c.state = 'no';
    render();
    api('/api/ai/proposals/' + enc(c.proposal.id) + '/dismiss', { method: 'POST' }).catch(() => {});
  },
  toggle(d) { setSetting(d.v, !(d.v === 'aiEnabled' ? S.ai && S.settings.aiEnabled !== false : S.settings[d.v])); },
  settheme(d) { setTheme(d.v); },
  wmode(d) {
    const sh = S.sheet;
    if (!sh) return;
    const cur = curWho();
    const now = whoDraft();
    if (d.v === now.mode) return;
    if (d.v === 'turns') {
      if (sh.type === 'detail') {
        const t = taskById(sh.id);
        if (t && !t.repeat) {
          sh.turnsHint = true;
          renderSheet();
          const r = $('#repeat-sel');
          if (r) r.focus();
          return;
        }
      }
      const ids = cur.who === 'turns' && cur.memberIds && cur.memberIds.length ? cur.memberIds.filter((id) => memberById(id)) : sortedMembers().map((m) => m.id);
      const a = cur.who !== 'either' && ids.includes(cur.assigneeId) ? cur.assigneeId : ids.includes(S.me.id) ? S.me.id : ids[0];
      whoApply({ mode: 'turns', assigneeId: a, ids });
    } else if (d.v === 'either') {
      whoApply({ mode: 'either', assigneeId: null, ids: [] });
    } else {
      whoApply({ mode: 'member', assigneeId: cur.who === 'either' ? null : cur.assigneeId, ids: [] });
    }
  },
  wpick(d) {
    const dr = clone(whoDraft());
    const v = d.v;
    if (dr.mode === 'member') dr.assigneeId = v;
    else if (dr.mode === 'either') {
      if (v === 'all') dr.ids = [];
      else if (dr.ids.includes(v)) dr.ids = dr.ids.filter((x) => x !== v);
      else dr.ids = dr.ids.concat([v]);
      if (dr.ids.length >= S.members.length) dr.ids = [];
    } else if (dr.ids.includes(v)) {
      const i = dr.ids.indexOf(v);
      dr.ids = dr.ids.filter((x) => x !== v);
      if (dr.assigneeId === v) dr.assigneeId = dr.ids.length ? dr.ids[i % dr.ids.length] : null;
    } else dr.ids = dr.ids.concat([v]);
    whoApply(dr);
  },
  setcal(d) { const t = taskById(d.id); if (t && t.dueDate) patchTask(t.id, { calendar: !(t.calendar && t.calendar.on) }); },
  calattach(d) {
    taskOp(d.id, (t) => { t.calendar = { on: true, state: 'pending' }; }, () => api('/api/tasks/' + enc(d.id) + '/calendar/attach', { method: 'POST' }), {
      done: () => snack('Added back to the calendar.'),
      retry: () => A.calattach(d),
    });
  },
  subtog(d) {
    subOp(d.id, (t) => { const s = (t.subtasks || []).find((x) => x.id === d.v); if (s) s.done = !s.done; },
      () => { const s = (taskById(d.id).subtasks || []).find((x) => x.id === d.v); return api('/api/subtasks/' + enc(d.v), { method: 'PATCH', body: { done: !!(s && s.done) } }); });
  },
  subdel(d) {
    subOp(d.id, (t) => { t.subtasks = (t.subtasks || []).filter((x) => x.id !== d.v); }, () => api('/api/subtasks/' + enc(d.v), { method: 'DELETE' }));
  },
  subadd(d) {
    const inp = $('#addstep-in');
    const title = inp ? inp.value.trim() : '';
    if (!title) { if (inp) inp.focus(); return; }
    inp.value = '';
    const tmpId = 'tmp_s' + Date.now();
    subOp(d.id, (t) => { t.subtasks = (t.subtasks || []).concat([{ id: tmpId, title, done: false }]); },
      () => api('/api/tasks/' + enc(d.id) + '/subtasks', { method: 'POST', body: { title } }));
  },
  async gen(d) {
    const sh = S.sheet;
    if (!sh || !aiOn()) return;
    sh.gen = 'loading';
    renderSheet();
    try {
      const r = await api('/api/ai/breakdown', { method: 'POST', body: { taskId: d.id } });
      if (S.sheet !== sh) return;
      const p = r && r.proposal;
      sh.gen = p && p.items && p.items.length ? Object.assign({ taskId: d.id }, p) : null;
      if (!sh.gen) snack('No steps to suggest for this one.');
    } catch (e) {
      if (S.sheet !== sh) return;
      sh.gen = null;
      if (e.code !== 'ai_off') snack(e.code === 'offline' ? 'You are offline.' : 'Could not break that down just now.');
    }
    renderSheet();
  },
  async genyes() {
    const sh = S.sheet;
    if (!sh || !sh.gen || !sh.gen.items) return;
    const p = sh.gen;
    sh.gen = 'loading';
    renderSheet();
    try {
      const r = await applyProposal(p, p.items.map((_, i) => i));
      if (S.sheet === sh) sh.gen = null;
      render();
      snack('Steps added.', { label: 'Undo', fn: r.undo });
    } catch (e) {
      if (S.sheet === sh) sh.gen = p;
      renderSheet();
      failSnack(e, null, 'Could not add the steps.');
    }
  },
  genno() {
    const sh = S.sheet;
    if (!sh || !sh.gen || !sh.gen.id) return;
    api('/api/ai/proposals/' + enc(sh.gen.id) + '/dismiss', { method: 'POST' }).catch(() => {});
    sh.gen = null;
    renderSheet();
  },
  del(d) { deleteTask(d.id); },
  qex(d) {
    const text = EXAMPLES()[+d.v];
    if (S.sheet && S.sheet.type === 'quick') {
      const q = S.sheet;
      q.text = text; q.ov = {}; q.edit = null; q.clarify = null; q.aiDone = false;
      const i = $('#qin');
      if (i) { i.value = text; i.focus(); }
      drawQA();
    } else openQuick(text);
  },
  qfocus() { const i = $('#qin'); if (i) i.focus(); },
  qchip(d) { const q = S.sheet; q.edit = q.edit === d.v ? null : d.v; q.whoDraft = null; drawQA(); },
  qcal() { const q = S.sheet; q.ov.calendar = !qaVals().calendar; drawQA(); },
  qopt(d) {
    const q = S.sheet;
    const v = d.v;
    if (q.edit === 'repeat') {
      if (v) {
        q.ov.repeat = { rrule: v, label: rruleLabel(v) };
        if (!qaVals().dueDate) q.ov.dueDate = S.today;
      } else {
        q.ov.repeat = null;
        if (qaVals().who === 'turns') Object.assign(q.ov, { who: 'member', assigneeId: qaVals().assigneeId });
      }
      q.edit = null;
    } else if (v.charAt(0) === 'd') {
      q.ov.dueDate = v === 'dn' ? null : v.slice(1);
      if (v === 'dn') q.ov.dueTime = null;
    } else {
      q.ov.dueTime = v === 'tn' ? null : v.slice(1);
      if (v !== 'tn' && !qaVals().dueDate) q.ov.dueDate = S.today;
    }
    q.clarify = null;
    drawQA();
  },
  qadd() { qadd(); },
  pushon() { enablePush(); },
  async pushtest() {
    try { await api('/api/push/test', { method: 'POST' }); snack('Test sent. It should arrive in a moment.'); } catch (e) { failSnack(e, null, 'Could not send a test.'); }
  },
  pushoff() { disablePush(); },
  async resync() {
    try { await api('/api/calendar/resync', { method: 'POST' }); snack('Syncing calendars now.'); loadWeek(true); } catch (e) { failSnack(e, null, 'Could not sync right now.'); }
  },
  signout() { signOut(); },
  retryboot() { boot(); },
  async retrytasks() {
    S.loadError = false;
    render();
    try { await loadTasks(); } catch (e) { S.loadError = true; }
    render();
  },
};

function openTask(id) {
  if (!id) return;
  const t = taskById(id);
  if (t && t._tmp) return;
  openSheet({ type: 'detail', id, activity: null, gen: null, pending: !t });
  loadActivity(id);
}
async function loadActivity(id) {
  try {
    const r = await api('/api/tasks/' + enc(id));
    if (r.task) upsert(r.task);
    const sh = S.sheet;
    if (sh && sh.type === 'detail' && sh.id === id) { sh.activity = r.activity || []; sh.pending = false; }
    refresh();
  } catch (e) {
    const sh = S.sheet;
    if (e.status === 404) {
      dropTask(id);
      if (sh && sh.id === id) { sh.pending = false; closeSheet(); }
      snack('That task is no longer here.');
    } else if (sh && sh.type === 'detail' && sh.id === id) {
      sh.activity = sh.activity || [];
      if (sh.pending && !taskById(id)) { sh.pending = false; closeSheet(); snack('Could not open that task.'); return; }
      refresh();
    }
  }
}

async function setSetting(key, value) {
  const prev = S.settings[key];
  S.settings[key] = value;
  if (key === 'aiEnabled' && value) S.ai = true;
  render();
  try {
    const r = await api('/api/settings', { method: 'PATCH', body: { [key]: value } });
    if (r && r.settings) S.settings = Object.assign({}, S.settings, r.settings);
    if (key === 'aiEnabled') { await loadMe(); if (value) loadDigest(true); }
    render();
  } catch (e) {
    S.settings[key] = prev;
    if (key === 'aiEnabled') loadMe().then(render, () => {});
    render();
    failSnack(e, () => setSetting(key, value));
  }
}

function getTheme() {
  try { const t = localStorage.getItem('tandem.theme'); return t === 'light' || t === 'dark' ? t : 'auto'; } catch (e) { return 'auto'; }
}
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  const metas = $$('meta[name="theme-color"]');
  metas.forEach((m) => {
    const isDarkMeta = /dark/.test(m.getAttribute('media') || '');
    const c = t === 'auto' ? (isDarkMeta ? '#1A1714' : '#FBF7F0') : t === 'dark' ? '#1A1714' : '#FBF7F0';
    m.setAttribute('content', c);
  });
}
function setTheme(t) {
  try { if (t === 'auto') localStorage.removeItem('tandem.theme'); else localStorage.setItem('tandem.theme', t); } catch (e) { /* private mode */ }
  applyTheme(t);
  render();
}

function onClick(e) {
  if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || (el.getAttribute('aria-disabled') === 'true' && el.dataset.act !== 'wmode')) return;
  const f = A[el.dataset.act];
  if (f) { e.preventDefault(); f(el.dataset, el, e); }
}
function onInput(e) {
  const el = e.target;
  const k = el.dataset && el.dataset.in;
  if (!k) return;
  if (k === 'qa') {
    const q = S.sheet;
    if (!q || q.type !== 'quick') return;
    q.text = el.value;
    q.clarify = null;
    q.aiDone = false;
    q.aiFailed = false;
    drawQA();
    return;
  }
  if (k === 'ask') { S.askDraft = el.value; return; }
  if (k === 'mf') {
    const sh = S.sheet;
    if (!sh || !sh.draft) return;
    sh.draft[el.dataset.f] = el.value;
    if (sh.type === 'member' && (el.dataset.f === 'name' || el.dataset.f === 'initial')) renderSheet();
    return;
  }
  if (k === 'title' || k === 'notes') draftField(el.dataset.id, k, el.value);
}
function onChange(e) {
  const el = e.target;
  const k = el.dataset && el.dataset.ch;
  if (!k) return;
  if (k === 'digestTime') { setSetting('digestTime', el.value); return; }
  if (k === 'wthis') { const dr = clone(whoDraft()); dr.assigneeId = el.value; whoApply(dr); return; }
  if (k === 'mprov' || k === 'mreassign') { if (S.sheet) { if (k === 'mprov') S.sheet.draft.provider = el.value; else S.sheet.reassign = el.value; } return; }
  if (k === 'qdate' || k === 'qtime') {
    const q = S.sheet;
    if (!q || q.type !== 'quick') return;
    if (k === 'qdate') q.ov.dueDate = isISODate(el.value) ? el.value : null;
    else {
      q.ov.dueTime = /^\d{2}:\d{2}/.test(el.value) ? el.value.slice(0, 5) : null;
      if (q.ov.dueTime && !qaVals().dueDate) q.ov.dueDate = S.today;
    }
    drawQA();
    return;
  }
  const t = taskById(el.dataset.id);
  if (!t) return;
  if (k === 'day') {
    const v = el.value || null;
    const f = { dueDate: v };
    if (!v) { f.dueTime = null; }
    patchTask(t.id, f);
  } else if (k === 'time') {
    const v = el.value || null;
    const f = { dueTime: v };
    if (v && !t.dueDate) f.dueDate = S.today;
    patchTask(t.id, f);
  } else if (k === 'repeat') {
    const v = el.value;
    const f = { repeat: v ? { rrule: v } : null };
    if (v && !t.dueDate) f.dueDate = S.today;
    if (!v && t.who === 'turns') Object.assign(f, { who: 'member', assigneeId: t.assigneeId || S.me.id });
    patchTask(t.id, f);
    if (v && S.sheet && S.sheet.turnsHint) S.sheet.turnsHint = false;
    if (S.sheet) S.sheet.whoDraft = null;
  }
}
function trapTab(e) {
  const sheet = $('#overlay .sheet');
  if (!sheet) return;
  const f = $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', sheet)
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  const a = document.activeElement;
  if (e.shiftKey && (a === first || !sheet.contains(a))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (a === last || !sheet.contains(a))) { e.preventDefault(); first.focus(); }
}
function onKey(e) {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
  if (e.key === 'Escape' && S.sheet) {
    if (S.sheet.type === 'quick' && S.sheet.edit) { S.sheet.edit = null; drawQA(); return; }
    e.preventDefault();
    closeSheet();
    return;
  }
  if (e.key === 'Tab' && S.sheet) { trapTab(e); return; }
  if (e.key === 'Enter' && e.target.id === 'qin') { e.preventDefault(); qadd(); return; }
  if (e.key === 'Enter' && e.target.id === 'askin') { e.preventDefault(); A.asksend(); return; }
  if (e.key === 'Enter' && e.target.id === 'addstep-in') { e.preventDefault(); A.subadd(e.target.dataset); return; }
  if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('title-in')) { e.preventDefault(); e.target.blur(); return; }
  if (!typing && S.phase === 'app' && !S.sheet && (e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openQuick(''); }
}
function onFocusOut(e) {
  const el = e.target;
  if (el && el.dataset && (el.dataset.in === 'title' || el.dataset.in === 'notes')) {
    flushDraft(el.dataset.id);
    setTimeout(() => { if (!isTextEntry(document.activeElement)) refresh(); }, 0);
  }
  if (el && el.id === 'askin') setTimeout(() => refresh(), 0);
}

/* swipe left or long press on a row opens its menu */
let swallow = false;
let pd = null;
function onPointerDown(e) {
  const r = e.target.closest && e.target.closest('.row');
  if (!r || !r.dataset.row || (e.pointerType === 'mouse' && e.button !== 0)) return;
  pd = { r, x: e.clientX, y: e.clientY, dx: 0, moved: false, h: false, t: setTimeout(() => {
    if (pd && !pd.moved) {
      const id = pd.r.dataset.row;
      pd = null;
      swallow = true;
      setTimeout(() => { swallow = false; }, 450);
      A.menu({ id });
    }
  }, 520) };
}
function onPointerMove(e) {
  if (!pd) return;
  const dx = e.clientX - pd.x;
  const dy = e.clientY - pd.y;
  if (!pd.moved && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) { pd.moved = true; clearTimeout(pd.t); pd.h = Math.abs(dx) > Math.abs(dy); }
  if (pd.moved && pd.h && dx < 0) { pd.dx = dx; pd.r.style.transition = 'none'; pd.r.style.transform = 'translateX(' + Math.max(dx, -90) + 'px)'; }
}
function onPointerEnd() {
  if (!pd) return;
  clearTimeout(pd.t);
  const p = pd;
  pd = null;
  p.r.style.transition = '';
  p.r.style.transform = '';
  if (p.dx < -56) {
    swallow = true;
    setTimeout(() => { swallow = false; }, 300);
    A.menu({ id: p.r.dataset.row });
  }
}

/* =========================================================================
   push notifications
   ========================================================================= */
function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
async function swReg() {
  if (!('serviceWorker' in navigator)) return null;
  try { return (await navigator.serviceWorker.getRegistration('/')) || null; } catch (e) { return null; }
}
async function checkPush() {
  let state;
  if (isIOS() && !isStandalone()) state = 'ios-install';
  else if (!pushSupported() || !S.vapid) state = 'unsupported';
  else if (Notification.permission === 'denied') state = 'denied';
  else {
    const reg = await swReg();
    let sub = null;
    try { sub = reg && reg.pushManager ? await reg.pushManager.getSubscription() : null; } catch (e) { sub = null; }
    state = sub && Notification.permission === 'granted' ? 'on' : 'off';
  }
  if (S.push.state !== state && S.push.state !== 'busy') { S.push = { state }; refresh(); }
}
function b64uToBytes(s) {
  const padded = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function deviceLabel() {
  const ua = navigator.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  return 'This device';
}
function enablePush() {
  if (!pushSupported() || !S.vapid) { S.push = { state: 'unsupported' }; render(); return; }
  // Ask straight from the tap. Safari only shows the prompt inside a user gesture.
  const perm = new Promise((resolve) => {
    try {
      const r = Notification.requestPermission(resolve);
      if (r && r.then) r.then(resolve, () => resolve('default'));
    } catch (e) { resolve('default'); }
  });
  S.push = { state: 'busy' };
  render();
  (async () => {
    try {
      const p = await perm;
      if (p !== 'granted') {
        S.push = { state: p === 'denied' ? 'denied' : 'off' };
        render();
        snack(p === 'denied' ? 'Notifications are blocked. You can allow them in your browser settings.' : 'Notifications stay off for now.');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(S.vapid) });
      await api('/api/push/subscribe', { method: 'POST', body: Object.assign(sub.toJSON(), { deviceLabel: deviceLabel() }) });
      S.push = { state: 'on' };
      render();
      snack('Notifications are on for this device.');
    } catch (e) {
      S.push = { state: 'off' };
      render();
      if (e instanceof ApiError) failSnack(e, null, 'Could not turn on notifications.');
      else snack('Could not turn on notifications here. Try again.');
    }
  })();
}
/** The browser rotated the subscription. Quietly register the new one if notifications are still allowed. */
async function resubscribePush() {
  if (!pushSupported() || !S.vapid || S.phase !== 'app' || Notification.permission !== 'granted') return;
  try {
    const reg = await swReg();
    if (!reg) return;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(S.vapid) });
    await api('/api/push/subscribe', { method: 'POST', body: Object.assign(sub.toJSON(), { deviceLabel: deviceLabel() }) });
    checkPush();
  } catch (e) { /* the Settings row will show Off; the user can turn it back on */ }
}
async function disablePush() {
  S.push = { state: 'busy' };
  render();
  try {
    const reg = await swReg();
    const sub = reg && (await reg.pushManager.getSubscription());
    if (sub) {
      await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe();
    }
    S.push = { state: 'off' };
    snack('Notifications are off for this device.');
  } catch (e) {
    S.push = { state: 'unknown' };
    snack('Could not turn notifications off. Try again.');
  }
  render();
  checkPush();
}

/* =========================================================================
   sign in and sign out
   ========================================================================= */
async function showSignin() {
  if (S.phase === 'signin') return;
  S.phase = 'signin';
  S.sheet = null;
  stopSSE();
  if (!S.config) {
    try { S.config = await api('/api/config', { allow401: true }); } catch (e) { S.config = { providers: { google: true, microsoft: true }, devLogin: false, appName: 'Tandem' }; }
  }
  render();
}
function resetState() {
  Object.assign(S, { me: null, members: [], tasks: [], loaded: false, chat: [], cards: new Map(), digest: null, digestAt: 0, week: null, weekPlan: null, sheet: null, view: 'today',
    balance: { sig: null, proposal: null, loading: false, dismissed: null }, push: { state: 'unknown' } });
  pend.clear();
  drafts.clear();
}
async function signOut() {
  try {
    const reg = await swReg();
    const sub = reg && reg.pushManager ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch (e) { /* not fatal */ }
  try { await api('/auth/logout', { method: 'POST', allow401: true }); } catch (e) { /* signed out either way */ }
  stopSSE();
  resetState();
  S.phase = 'boot';
  showSignin();
}

/* =========================================================================
   boot
   ========================================================================= */
let bound = false;
function bindOnce() {
  if (bound) return;
  bound = true;
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerEnd);
  document.addEventListener('pointercancel', onPointerEnd);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.row')) e.preventDefault(); });
  const snackEl = $('#snack');
  snackEl.addEventListener('focusin', () => clearTimeout(snackTimer));
  snackEl.addEventListener('focusout', () => { clearTimeout(snackTimer); snackTimer = setTimeout(hideSnack, 3000); });
  window.addEventListener('online', () => setOffline(false));
  window.addEventListener('offline', () => setOffline(true));
  window.addEventListener('focus', () => refreshAll());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshAll(); });
  if (wideMQ.addEventListener) wideMQ.addEventListener('change', () => refresh());
  setInterval(() => { if (S.phase === 'app' && S.today && nyNow().date !== S.today) refreshAll(true); else if (S.phase === 'app') refresh(); }, 60000);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e.data || {};
      if (d.type === 'pushchange') { resubscribePush(); return; }
      if (d.type !== 'navigate' || typeof d.url !== 'string') return;
      let u;
      try { u = new URL(d.url, location.origin); } catch (err) { return; }
      if (u.origin !== location.origin) return;
      const m = u.pathname.match(/^\/t\/([^/]+)\/?$/);
      if (m && S.phase === 'app') { closeSheet(); openTask(decodeURIComponent(m[1])); } else location.href = u.pathname + u.search;
    });
  }
}

async function boot() {
  bindOnce();
  applyTheme(getTheme());
  const qs = new URLSearchParams(location.search);
  const ae = qs.get('auth_error');
  if (ae) {
    S.authError = ae === 'private' ? 'private' : 'failed';
    qs.delete('auth_error');
    const rest = qs.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }
  S.phase = 'boot';
  render();
  try {
    await loadMe();
  } catch (e) {
    if (e.status === 401) return; // showSignin() already ran
    S.phase = 'error';
    render();
    return;
  }
  S.authError = null;
  render();
  try {
    await loadTasks();
  } catch (e) {
    if (e.status === 401) return;
    S.loadError = true;
  }
  render();
  startSSE();
  const m = location.pathname.match(/^\/t\/([^/]+)\/?$/);
  if (m) openTask(decodeURIComponent(m[1]));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

boot();
