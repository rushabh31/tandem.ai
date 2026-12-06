// In-memory stand-in for the Tandem API (API.md v0.1), for the frontend smoke test and local UI work.
// Not a reference server: it only does enough to exercise every screen.
import { parseQuick } from '../web/parse.js';

const TODAY = '2026-12-06';

export function createMock(opts = {}) {
  const today = opts.today || TODAY;
  const ai = opts.ai !== false;
  let signedIn = opts.signedIn !== false;
  let n = 100;
  const id = (p) => p + '_' + (n++).toString(36);
  const cal = (status, provider = 'google') => ({ status, provider: status === 'none' ? null : provider, label: status === 'none' ? null : provider === 'google' ? 'Google Calendar' : 'Outlook', calendarName: 'Household' });
  const M = (id, name, slot, provider, calendar, extra = {}) => Object.assign({ id, name, initial: name.charAt(0), slot, color: slot, role: 'admin', status: 'active', provider, email: name.toLowerCase() + '@example.com', calendar }, extra);
  const members = [
    M('m_a', 'Alex', 1, 'google', cal(opts.reauth ? 'needs_reauth' : 'ok')),
    M('m_s', 'Sam', 2, 'microsoft', cal('ok', 'microsoft')),
  ];
  // opts.members: how many people (up to 12). The "family" scenario uses 5.
  const extraNames = ['Jordan', 'Riley', 'Casey', 'Morgan', 'Taylor', 'Jamie', 'Drew', 'Quinn', 'Avery', 'Blake'];
  for (let i = 2; i < Math.min(opts.members || 2, 12); i++) {
    const nm = extraNames[i - 2];
    members.push(M('m_' + nm.toLowerCase(), nm, i + 1, i % 2 ? 'microsoft' : 'google', cal(i === 3 ? 'none' : 'ok', i % 2 ? 'microsoft' : 'google'), { role: 'member', status: i === 4 ? 'invited' : 'active' }));
  }
  let slotSeq = members.length;
  const settings = { notifyAssigned: true, notifyDue: true, notifyPartnerDone: false, digest: true, digestTime: '07:30', aiEnabled: ai };
  const add = (d, k) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
  const base = { notes: '', memberIds: null, durationMin: 30, repeat: null, calendar: { on: true, state: 'synced' }, done: false, completedAt: null, completedBy: null, subtasks: [], seriesId: null, rev: 1, createdBy: 'm_a', createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-01T12:00:00Z' };
  const T = (o) => Object.assign({}, base, { id: id('t') }, o, { calendar: Object.assign({}, base.calendar, o.calendar || {}), subtasks: o.subtasks || [] });
  const tasks = [
    T({ title: 'Pay electric bill', who: 'member', assigneeId: 'm_a', dueDate: add(today, -1), dueTime: '09:00' }),
    T({ title: 'Trash out', who: 'turns', assigneeId: 'm_s', memberIds: ['m_a', 'm_s'], dueDate: today, dueTime: '20:00', repeat: { rrule: 'FREQ=WEEKLY;BYDAY=SU', label: 'Every Sunday', mode: 'schedule' }, seriesId: 'r_1' }),
    T({ title: 'Water plants', who: 'either', assigneeId: null, dueDate: today, dueTime: null, repeat: { rrule: 'FREQ=WEEKLY;BYDAY=SU', label: 'Every Sunday', mode: 'schedule' }, seriesId: 'r_2' }),
    T({ title: 'Costco run', who: 'member', assigneeId: 'm_s', dueDate: add(today, 6), dueTime: '11:00', notes: 'Paper towels, <b>rice</b> & coffee', subtasks: [{ id: 's_1', title: 'Check the freezer', done: true }, { id: 's_2', title: 'Make a list', done: false }] }),
    T({ title: 'Book sitter', who: 'member', assigneeId: 'm_a', dueDate: add(today, 2), dueTime: null, calendar: { on: true, state: 'detached' } }),
    T({ title: 'Change HVAC filter', who: 'member', assigneeId: 'm_a', dueDate: add(today, 3), dueTime: null, calendar: { on: true, state: 'error' }, repeat: { rrule: 'FREQ=MONTHLY;INTERVAL=3', label: 'Every 3 months', mode: 'after_done' } }),
    T({ title: 'Call plumber', who: 'either', assigneeId: null, dueDate: null, dueTime: null, calendar: { on: false, state: 'off' } }),
    T({ title: 'School form', who: 'member', assigneeId: 'm_s', dueDate: add(today, 3), dueTime: null }),
    T({ title: 'Dishes', who: 'member', assigneeId: 'm_a', dueDate: today, dueTime: '21:00', done: true, completedAt: new Date().toISOString(), completedBy: 'm_a' }),
  ];
  if (opts.lopsided) for (const t of tasks) if (t.assigneeId === 'm_s') t.assigneeId = 'm_a';
  const proposals = new Map();
  const calls = [];
  const meId = () => 'm_' + (opts.as === 2 ? 's' : 'a');
  const memberOut = (m) => Object.assign({}, m, { isMe: m.id === meId() });
  if (members.length > 2) {
    tasks.push(T({ title: 'Bake for the fair', who: 'either', assigneeId: null, memberIds: ['m_a', 'm_jordan'], dueDate: add(today, 1), dueTime: null }));
    tasks.push(T({ title: 'Mow the lawn', who: 'member', assigneeId: 'm_jordan', dueDate: today, dueTime: '10:00' }));
  }

  function zIso(date, hm) {
    // New York is UTC-5 in December.
    const [h, m] = hm.split(':').map(Number);
    return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h + 5, m)).toISOString();
  }
  function week(from) {
    const busy = Object.fromEntries(members.map((m) => [m.id, []]));
    const slots = [];
    const all = members.map((m) => m.id);
    for (let i = 0; i < 7; i++) {
      const d = add(from, i);
      busy.m_a.push({ start: zIso(d, '09:00'), end: zIso(d, '12:30') });
      busy.m_s.push({ start: zIso(d, '13:00'), end: zIso(d, '17:00') });
      slots.push({ id: id('sl'), start: zIso(d, '18:00'), end: zIso(d, '20:00'), memberIds: all });
      slots.push({ id: id('sl'), start: zIso(d, '07:30'), end: zIso(d, '08:30'), memberIds: ['m_a', 'm_s'] });
    }
    return { busy, slots };
  }
  const err = (status, code, message = code) => ({ status, json: { error: { code, message } } });
  const ok = (json) => ({ status: 200, json });
  const find = (tid) => tasks.find((t) => t.id === tid);
  const bump = (t) => { t.rev++; t.updatedAt = new Date().toISOString(); return t; };
  const prop = (p) => { proposals.set(p.id, p); return p; };

  function handle(method, rawPath, body, headers = {}) {
    const url = new URL(rawPath, 'http://x');
    const p = url.pathname;
    calls.push({ method, path: p + url.search, body });
    if (method !== 'GET' && p.startsWith('/api/') && headers['x-tandem'] !== '1') return err(403, 'csrf');
    if (p === '/api/config') return ok({ providers: { google: true, microsoft: true }, devLogin: true, appName: 'Tandem', devMembers: members.map((x) => ({ slot: x.slot, name: x.name })) });
    if (p === '/auth/logout') { signedIn = false; return { status: 204, json: null }; }
    if (!signedIn) return err(401, 'unauthenticated');
    let m;
    if (p === '/api/me') return ok({ me: memberOut(members.find((x) => x.id === meId())), members: members.map(memberOut), ai, vapidPublicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', settings, today, now: new Date().toISOString() });
    if (p === '/api/settings' && method === 'PATCH') { Object.assign(settings, body); return ok({ settings }); }
    if (p === '/api/members' && method === 'POST') {
      if (members.length >= 12) return err(409, 'household_full');
      if (members.some((x) => x.name.toLowerCase() === String(body.name).toLowerCase())) return err(409, 'name_taken');
      const used = new Set(members.map((x) => x.color));
      const color = [...Array(12).keys()].map((i) => i + 1).find((c) => !used.has(c));
      const nm = M('m_' + (n++).toString(36), body.name, ++slotSeq, body.provider, cal('none'), { role: 'member', status: 'invited', email: body.email, color });
      members.push(nm);
      return ok({ member: memberOut(nm) });
    }
    if ((m = p.match(/^\/api\/members\/([^/]+)$/)) && method === 'PATCH') {
      const x = members.find((y) => y.id === m[1]);
      if (!x) return err(404, 'not_found');
      if (body.color && members.some((y) => y !== x && y.color === body.color)) return err(409, 'color_taken');
      Object.assign(x, body);
      return ok({ member: memberOut(x) });
    }
    if ((m = p.match(/^\/api\/members\/([^/]+)\/remove$/)) && method === 'POST') {
      const i = members.findIndex((y) => y.id === m[1]);
      if (i < 0) return err(404, 'not_found');
      if (m[1] === meId()) return err(409, 'cannot_remove_self');
      const gone = members.splice(i, 1)[0];
      let moved = 0;
      for (const t of tasks) {
        if (t.done) continue;
        if (t.assigneeId === gone.id && t.who !== 'either') { moved++; if (body.reassignTo && body.reassignTo !== 'anyone') Object.assign(t, { who: 'member', assigneeId: body.reassignTo, memberIds: null }); else Object.assign(t, { who: 'either', assigneeId: null, memberIds: null }); bump(t); }
        else if (t.memberIds && t.memberIds.includes(gone.id)) { t.memberIds = t.memberIds.filter((y) => y !== gone.id); bump(t); }
      }
      return ok({ ok: true, moved });
    }
    if (p === '/api/tasks' && method === 'GET') {
      const scope = url.searchParams.get('scope') || 'open';
      return ok({ tasks: tasks.filter((t) => scope === 'all' || (scope === 'done' ? t.done : !t.done)) });
    }
    if (p === '/api/tasks' && method === 'POST') {
      const t = T({ title: body.title, who: body.who, assigneeId: body.who === 'either' ? null : body.assigneeId || meId(), memberIds: body.memberIds || (body.who === 'turns' ? members.map((x) => x.id) : null), dueDate: body.dueDate || null, dueTime: body.dueTime || null, repeat: body.repeat ? { rrule: body.repeat.rrule, label: 'Repeats', mode: body.repeat.mode || 'schedule' } : null, calendar: { on: body.calendar !== false && !!body.dueDate, state: body.dueDate ? 'pending' : 'off' }, subtasks: (body.subtasks || []).map((s) => ({ id: id('s'), title: s, done: false })), notes: body.notes || '' });
      tasks.push(t);
      return ok({ task: t });
    }
    if ((m = p.match(/^\/api\/tasks\/([^/]+)$/))) {
      const t = find(m[1]);
      if (!t) return err(404, 'not_found');
      if (method === 'GET') return ok({ task: t, activity: [{ id: 'a1', text: 'Alex added this', at: t.createdAt, source: 'app' }] });
      if (method === 'PATCH') {
        if (body.rev !== t.rev) return { status: 409, json: { error: { code: 'conflict', message: 'stale' }, task: t } };
        const b = Object.assign({}, body); delete b.rev;
        if ('calendar' in b) b.calendar = { on: !!b.calendar, state: b.calendar ? 'pending' : 'off' };
        if (b.repeat) b.repeat = { rrule: b.repeat.rrule, label: 'Repeats', mode: b.repeat.mode || 'schedule' };
        Object.assign(t, b);
        if (b.who === 'member') t.memberIds = null;
        return ok({ task: bump(t) });
      }
      if (method === 'DELETE') { tasks.splice(tasks.indexOf(t), 1); t._deleted = true; tasks._trash = (tasks._trash || []).concat(t); return ok({ ok: true }); }
    }
    if ((m = p.match(/^\/api\/tasks\/([^/]+)\/(complete|reopen|claim|snooze|restore|subtasks|calendar\/attach)$/)) && method === 'POST') {
      if (m[2] === 'restore') {
        const t = (tasks._trash || []).find((x) => x.id === m[1]);
        if (!t) return err(404, 'not_found');
        delete t._deleted; tasks.push(t); return ok({ task: bump(t) });
      }
      const t = find(m[1]);
      if (!t) return err(404, 'not_found');
      if (m[2] === 'complete') {
        Object.assign(t, { done: true, completedAt: new Date().toISOString(), completedBy: meId() });
        let next = null;
        if (t.repeat) { next = T(Object.assign({}, t, { id: undefined, done: false, completedAt: null, completedBy: null, dueDate: t.dueDate ? add(t.dueDate, 7) : null })); next.id = id('t'); tasks.push(next); }
        return ok({ task: bump(t), next });
      }
      if (m[2] === 'reopen') { Object.assign(t, { done: false, completedAt: null, completedBy: null }); return ok({ task: bump(t) }); }
      if (m[2] === 'claim') { Object.assign(t, { who: 'member', assigneeId: meId(), memberIds: null }); return ok({ task: bump(t) }); }
      if (m[2] === 'snooze') { t.dueDate = add(t.dueDate || today, body.days); return ok({ task: bump(t) }); }
      if (m[2] === 'subtasks') { t.subtasks.push({ id: id('s'), title: body.title, done: false }); return ok({ task: bump(t) }); }
      if (m[2] === 'calendar/attach') { t.calendar = { on: true, state: 'pending' }; return ok({ task: bump(t) }); }
    }
    if ((m = p.match(/^\/api\/subtasks\/([^/]+)$/))) {
      const t = tasks.find((x) => x.subtasks.some((s) => s.id === m[1]));
      if (!t) return err(404, 'not_found');
      const i = t.subtasks.findIndex((s) => s.id === m[1]);
      if (method === 'PATCH') Object.assign(t.subtasks[i], body);
      if (method === 'DELETE') t.subtasks.splice(i, 1);
      return ok({ task: bump(t) });
    }
    if (p === '/api/week') return ok(week(url.searchParams.get('from') || today));
    if (p === '/api/calendar/resync') return ok({ ok: true });
    if (p === '/api/digest') return ok({ headline: '3 things today', body: 'Trash goes out at 8. Plants need water.' });
    if (p === '/api/ai/parse') {
      const r = parseQuick(body.text, { today, members: members.map(memberOut), meId: meId() });
      return ok({ parsed: { title: r.title, who: r.who || 'member', assigneeId: r.assigneeId, memberIds: r.memberIds || null, dueDate: r.dueDate, dueTime: r.dueTime, durationMin: 30, repeat: r.repeat ? { rrule: r.repeat.rrule } : null, calendar: !!r.dueDate }, source: ai ? 'ai' : 'local' });
    }
    if (p.startsWith('/api/ai/') && !ai) return err(503, 'ai_off');
    if (p === '/api/ai/breakdown') return ok({ proposal: prop({ id: id('p'), kind: 'breakdown', items: [{ title: 'Make a list' }, { title: 'Check coupons' }] }) });
    if (p === '/api/ai/balance') return ok({ proposal: opts.balance ? prop({ id: id('p'), kind: 'balance', summary: 'Alex has more this week.', items: [{ taskId: tasks[0].id, title: tasks[0].title, to: 'm_s', toName: 'Sam', reason: 'Sam has a lighter week.' }] }) : null });
    if (p === '/api/ai/plan') {
      const open = tasks.filter((t) => !t.done && !t.dueTime && t.dueDate);
      return ok({ proposal: prop({ id: id('p'), kind: 'plan', summary: 'Here is a plan.', items: open.slice(0, 2).map((t, i) => ({ taskId: t.id, title: t.title, dueDate: add(today, i + 1), dueTime: '18:00', assigneeId: t.assigneeId || 'm_a', reason: 'You are both free.' })) }) });
    }
    if (p === '/api/ai/ask') return ok({ text: 'You have <3> things today. Nothing urgent.', proposal: undefined });
    if ((m = p.match(/^\/api\/ai\/proposals\/([^/]+)\/(apply|dismiss)$/))) {
      const pr = proposals.get(m[1]);
      if (!pr) return err(404, 'not_found');
      if (m[2] === 'dismiss') return ok({ ok: true });
      const idx = body && body.items ? body.items : pr.items.map((_, i) => i);
      const out = [];
      for (const i of idx) {
        const it = pr.items[i];
        if (pr.kind === 'plan') { const t = find(it.taskId); Object.assign(t, { dueDate: it.dueDate, dueTime: it.dueTime, assigneeId: it.assigneeId }); out.push(bump(t)); }
        if (pr.kind === 'balance') { const t = find(it.taskId); Object.assign(t, { who: 'member', assigneeId: it.to }); out.push(bump(t)); }
      }
      return ok({ tasks: out });
    }
    if (p.startsWith('/api/push/')) return ok({ ok: true });
    return err(404, 'not_found');
  }

  return { handle, calls, tasks, members, setSignedIn: (v) => { signedIn = v; } };
}
