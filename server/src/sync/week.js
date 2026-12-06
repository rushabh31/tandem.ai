// /api/week: each member's busy time (calendar free/busy + timed Tandem tasks, never titles) and free slots.
// Slots are plain code: free gaps inside awake hours, 30-60 minutes, times when everyone is free listed first.
import { addDays, localToInstant, nowIso } from '../lib/time.js';
import { sha256 } from '../lib/crypto.js';
import { ReauthRequiredError } from './errors.js';

const CACHE_MS = 10 * 60 * 1000;
const MIN_SLOT = 30;
const MAX_SLOT = 60;

/** Sort and merge overlapping [start,end) intervals (ISO strings, compared as instants). */
export function mergeIntervals(list) {
  const xs = list.map((b) => [Date.parse(b.start), Date.parse(b.end)]).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of xs) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** Free gaps of a window given merged busy intervals (ms). */
function gaps([ws, we], busy) {
  const out = [];
  let cur = ws;
  for (const [s, e] of busy) {
    if (e <= cur || s >= we) continue;
    if (s > cur) out.push([cur, Math.min(s, we)]);
    cur = Math.max(cur, e);
    if (cur >= we) break;
  }
  if (cur < we) out.push([cur, we]);
  return out;
}

function intersect(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const s = Math.max(a[i][0], b[j][0]);
    const e = Math.min(a[i][1], b[j][1]);
    if (e > s) out.push([s, e]);
    if (a[i][1] < b[j][1]) i++; else j++;
  }
  return out;
}

function subtract(a, b) {
  let out = a;
  for (const [s, e] of b) {
    const next = [];
    for (const [x, y] of out) {
      if (e <= x || s >= y) { next.push([x, y]); continue; }
      if (s > x) next.push([x, s]);
      if (e < y) next.push([e, y]);
    }
    out = next;
  }
  return out;
}

const HALF_HOUR = 30 * 60000;
/** Cut gaps into slots of 30-60 minutes starting on the half hour. */
function chunk(gapList, limit) {
  const out = [];
  for (const [gs, ge] of gapList) {
    let s = Math.ceil(gs / HALF_HOUR) * HALF_HOUR;
    while (ge - s >= MIN_SLOT * 60000 && out.length < limit) {
      const len = Math.min(MAX_SLOT * 60000, ge - s);
      out.push([s, s + len]);
      s += len;
    }
  }
  return out;
}

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
export const slotId = (start, end, memberIds) => 'sl_' + sha256(`${start}|${end}|${memberIds.join(',')}`).slice(0, 16);

export function createWeek(ctx) {
  const { db, clock, config } = ctx;
  const cache = new Map();
  const timedTasks = db.prepare(`SELECT * FROM tasks WHERE deleted_at IS NULL AND status = 'open' AND due_time IS NOT NULL
    AND due_date >= ? AND due_date < ?`);

  async function providerBusy(acct, from, to) {
    const key = `${acct.id}|${from}|${to}`;
    const hit = cache.get(key);
    if (hit && clock.now().getTime() - hit.at < CACHE_MS) return hit.busy;
    try {
      const busy = await ctx.providers.for(acct.provider).freeBusy(ctx.accounts.context(acct), from, to);
      cache.set(key, { at: clock.now().getTime(), busy });
      return busy;
    } catch (err) {
      if (err instanceof ReauthRequiredError) ctx.accounts.markNeedsReauth(acct, err.message);
      else ctx.log.warn({ account: acct.id, status: err.status }, 'free/busy lookup failed');
      return [];
    }
  }

  return {
    clearCache: () => cache.clear(),

    async compute(from, days) {
      const tz = config.tz;
      const hh = ctx.settings.household();
      const members = ctx.members.list();
      const to = addDays(from, days);
      const fromIso = localToInstant(from, '00:00', tz);
      const toIso = localToInstant(to, '00:00', tz);

      const busy = {};
      const merged = {};
      for (const m of members) {
        const list = [];
        const acct = ctx.accounts.forMember(m.id);
        if (acct && acct.status === 'ok') list.push(...(await providerBusy(acct, fromIso, toIso)));
        for (const t of timedTasks.all(from, to)) {
          if (t.who === 'either' || t.assignee_id !== m.id) continue;
          const start = localToInstant(t.due_date, t.due_time, tz);
          list.push({ start, end: iso(Date.parse(start) + (t.duration_min || 30) * 60000) });
        }
        merged[m.id] = mergeIntervals(list);
        busy[m.id] = merged[m.id].map(([s, e]) => ({ start: iso(s), end: iso(e) }));
      }

      const nowMs = clock.now().getTime();
      const both = [];
      const single = [];
      const ids = members.map((m) => m.id);
      for (let i = 0; i < days; i++) {
        const d = addDays(from, i);
        let ws = Date.parse(localToInstant(d, hh.awakeStart, tz));
        const we = Date.parse(localToInstant(d, hh.awakeEnd, tz));
        ws = Math.max(ws, Math.ceil((nowMs + 15 * 60000) / HALF_HOUR) * HALF_HOUR);
        if (we - ws < MIN_SLOT * 60000) continue;
        const free = Object.fromEntries(ids.map((id) => [id, gaps([ws, we], merged[id])]));
        const all = ids.reduce((acc, id) => intersect(acc, free[id]), [[ws, we]]);
        for (const [s, e] of chunk(all, 4)) both.push({ start: iso(s), end: iso(e), memberIds: ids });
        for (const id of ids) {
          for (const [s, e] of chunk(subtract(free[id], all), 2)) single.push({ start: iso(s), end: iso(e), memberIds: [id] });
        }
      }
      const byStart = (a, b) => a.start.localeCompare(b.start);
      const slots = [...both.sort(byStart), ...single.sort(byStart)].map((s) => ({ id: slotId(s.start, s.end, s.memberIds), ...s }));
      return { busy, slots, generatedAt: nowIso(clock) };
    },
  };
}

