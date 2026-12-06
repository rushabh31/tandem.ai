// Tandem quick add parser. Runs locally on every keystroke, so it must be fast and never throw.
// parseQuick(text, { today: 'YYYY-MM-DD', members: [{ id, name, initial, isMe }], meId })
//   -> { title, who: 'member'|'either'|'turns'|null, assigneeId, memberIds, dueDate, dueTime, repeat: { rrule, label }|null }
// who === null means nobody was named (the app treats that as "me").
// memberIds: the people named, in the order written, when two or more were named ("Alex or Sam" is a group open
// to those two; with a turns word it is the order of the rota). Otherwise null.
// No lookbehind assertions: older iOS Safari cannot parse them and the whole module would fail to load.

import { addDays, addMonths, daysInMonth, dow, parts, ymd, diffDays, ordinal, DOWF } from './dates.js';

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WD = 'sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?';
const MONTHS = 'january|february|march|april|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM = '\\d{1,2}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
// Words after a bare number that mean it is not a clock time.
const NOT_TIME = '(?![:./\\-]?\\d)(?!\\s*(?:st|nd|rd|th|%|x\\b|days?\\b|weeks?\\b|months?\\b|years?\\b|hours?\\b|hrs?\\b|mins?\\b|minutes?\\b|people\\b|of\\b|am\\b|pm\\b|a\\b|p\\b))';

function num(s) {
  if (s == null) return null;
  const k = String(s).toLowerCase();
  return NUMW[k] != null ? NUMW[k] : parseInt(k, 10);
}

function wdIndex(s) {
  const i = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(String(s).slice(0, 3).toLowerCase());
  return i < 0 ? null : i;
}

function monthIndex(s) {
  const k = String(s).toLowerCase().slice(0, 3);
  const i = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(k);
  return i < 0 ? null : i + 1;
}

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Next date with weekday wd (0 = Sunday). Today counts unless strict. */
export function nextWeekday(today, wd, strict) {
  let off = (wd - dow(today) + 7) % 7;
  if (off === 0 && strict) off = 7;
  return addDays(today, off);
}

/** The weekday wd in next calendar week (weeks start on Monday). */
export function weekdayNextWeek(today, wd) {
  const toMonday = ((8 - dow(today)) % 7) || 7;
  return addDays(addDays(today, toMonday), (wd + 6) % 7);
}

/** Next date that falls on day n of a month (n = -1 means the last day). Today counts. */
export function nextMonthDay(today, n) {
  const { y, m, d } = parts(today);
  for (let i = 0; i < 14; i++) {
    const idx = y * 12 + (m - 1) + i;
    const yy = Math.floor(idx / 12);
    const mm = (idx % 12) + 1;
    const dim = daysInMonth(yy, mm);
    const dd = n === -1 ? dim : n;
    if (dd > dim) continue;
    if (i === 0 && dd < d) continue;
    return ymd(yy, mm, dd);
  }
  return null;
}

/** 'FREQ=WEEKLY;BYDAY=TU' -> { FREQ, INTERVAL, BYDAY: [], BYMONTHDAY } */
export function parseRRule(rrule) {
  const o = { FREQ: null, INTERVAL: 1, BYDAY: [], BYMONTHDAY: null };
  String(rrule || '').replace(/^RRULE:/i, '').split(';').forEach((kv) => {
    const [k, v] = kv.split('=');
    if (!k || v == null) return;
    const K = k.toUpperCase();
    if (K === 'FREQ') o.FREQ = v.toUpperCase();
    else if (K === 'INTERVAL') o.INTERVAL = parseInt(v, 10) || 1;
    else if (K === 'BYDAY') o.BYDAY = v.toUpperCase().split(',').filter(Boolean);
    else if (K === 'BYMONTHDAY') o.BYMONTHDAY = parseInt(v, 10);
  });
  return o;
}

export function buildRRule(o) {
  const p = ['FREQ=' + o.FREQ];
  if (o.INTERVAL && o.INTERVAL > 1) p.push('INTERVAL=' + o.INTERVAL);
  if (o.BYDAY && o.BYDAY.length) p.push('BYDAY=' + o.BYDAY.join(','));
  if (o.BYMONTHDAY != null) p.push('BYMONTHDAY=' + o.BYMONTHDAY);
  return p.join(';');
}

function joinWords(list) {
  if (list.length <= 1) return list.join('');
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

/** Human label for an RRULE, e.g. 'Every Tuesday', 'Monthly on the 7th', 'Every 3 months'. */
export function rruleLabel(rrule) {
  const r = parseRRule(rrule);
  const n = r.INTERVAL || 1;
  const days = r.BYDAY.map((d) => BYDAY.indexOf(d.slice(-2))).filter((i) => i >= 0);
  const md = r.BYMONTHDAY;
  const mdText = md === -1 ? 'the last day' : md ? 'the ' + ordinal(md) : '';
  switch (r.FREQ) {
    case 'DAILY':
      return n > 1 ? 'Every ' + n + ' days' : 'Every day';
    case 'WEEKLY': {
      if (!days.length) return n === 1 ? 'Every week' : 'Every ' + n + ' weeks';
      const sorted = days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const key = sorted.join(',');
      if (n === 1 && key === '1,2,3,4,5') return 'Every weekday';
      if (n === 1 && key === '6,0') return 'Every weekend';
      const names = joinWords(sorted.map((i) => DOWF[i]));
      if (n === 1) return 'Every ' + names;
      if (n === 2) return 'Every other ' + names;
      return 'Every ' + n + ' weeks on ' + names;
    }
    case 'MONTHLY':
      if (md) return n === 1 ? 'Monthly on ' + mdText : 'Every ' + n + ' months on ' + mdText;
      return n === 1 ? 'Every month' : 'Every ' + n + ' months';
    case 'YEARLY':
      return n === 1 ? 'Every year' : 'Every ' + n + ' years';
    default:
      return 'Repeats';
  }
}

/** The repeat choices offered in menus, anchored on a due date (or today). */
export function repeatChoices(dueDate) {
  const wd = BYDAY[dow(dueDate)];
  const d = parts(dueDate).d;
  const list = [
    'FREQ=DAILY',
    'FREQ=WEEKLY;BYDAY=' + wd,
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=' + wd,
    d <= 28 ? 'FREQ=MONTHLY;BYMONTHDAY=' + d : 'FREQ=MONTHLY;BYMONTHDAY=-1',
    'FREQ=MONTHLY;INTERVAL=3',
    'FREQ=YEARLY',
  ];
  return list.map((rrule) => ({ rrule, label: rruleLabel(rrule) }));
}

/** Hour inference for a time typed without am or pm. */
function inferHour(h, evening) {
  if (h === 0 || h >= 13) return h;
  if (h === 12) return 12;
  if (evening) return h + 12;
  return h <= 6 ? h + 12 : h;
}

const pad2 = (n) => (n < 10 ? '0' : '') + n;

export function parseQuick(text, ctx) {
  ctx = ctx || {};
  const today = ctx.today;
  const members = (ctx.members || []).filter((m) => m && m.name);
  const meId = ctx.meId || (members.find((m) => m.isMe) || {}).id || null;
  const raw = String(text || '').replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
  const out = { title: '', who: null, assigneeId: null, memberIds: null, dueDate: null, dueTime: null, repeat: null };
  if (!raw.trim()) return out;

  let s = ' ' + raw + ' ';
  const take = (re) => {
    const r = s.match(re);
    if (r) s = s.slice(0, r.index) + ' ' + s.slice(r.index + r[0].length);
    return r;
  };
  const evening = /\b(tonight|evening|night|dinner)\b/i.test(raw);

  // ---------- repeat ----------
  const rep = { FREQ: null, INTERVAL: 1, BYDAY: [], BYMONTHDAY: null };
  let repTime = null;
  let m;
  if ((m = take(new RegExp('\\b(?:(?:every|each)\\s+other|(?:every\\s+)?alternate)\\s+(week|' + WD + ')s?\\b', 'i')))) {
    rep.FREQ = 'WEEKLY'; rep.INTERVAL = 2;
    if (wdIndex(m[1]) != null && !/^week$/i.test(m[1])) rep.BYDAY = [BYDAY[wdIndex(m[1])]];
  } else if ((m = take(/\b(?:biweekly|fortnightly)\b/i))) {
    rep.FREQ = 'WEEKLY'; rep.INTERVAL = 2;
  } else if ((m = take(new RegExp('\\b(?:every|each)\\s+(' + NUM + ')\\s+(day|week|month|year)s?\\b', 'i')))) {
    rep.FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[m[2].toLowerCase()];
    rep.INTERVAL = Math.max(1, num(m[1]) || 1);
  } else if ((m = take(/\b(?:every|each)\s+weekday\b|\bweekdays\b/i))) {
    rep.FREQ = 'WEEKLY'; rep.BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR'];
  } else if ((m = take(/\b(?:every|each)\s+weekend\b|\bweekends\b/i))) {
    rep.FREQ = 'WEEKLY'; rep.BYDAY = ['SA', 'SU'];
  } else if ((m = take(new RegExp('\\b(?:every|each)\\s+((?:' + WD + ')s?(?:\\s*(?:,|and|&|\\+)\\s*(?:' + WD + ')s?)*)\\b', 'i')))) {
    rep.FREQ = 'WEEKLY';
    const found = m[1].match(new RegExp(WD, 'gi')) || [];
    rep.BYDAY = [...new Set(found.map((w) => BYDAY[wdIndex(w)]))];
  } else if ((m = take(/\b(?:on\s+)?(?:the\s+)?(?:first|1st)\s+(?:day\s+)?of\s+(?:the|every|each)\s+month\b/i))) {
    rep.FREQ = 'MONTHLY'; rep.BYMONTHDAY = 1;
  } else if ((m = take(/\b(?:on\s+)?(?:the\s+)?last\s+day\s+of\s+(?:the|every|each)\s+month\b/i))) {
    rep.FREQ = 'MONTHLY'; rep.BYMONTHDAY = -1;
  } else if ((m = take(/\b(?:monthly|(?:every|each)\s+month)\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b/i))) {
    rep.FREQ = 'MONTHLY'; rep.BYMONTHDAY = Math.min(31, Math.max(1, +m[1]));
  } else if ((m = take(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)?\s+of\s+(?:every|each|the)\s+month\b/i))) {
    rep.FREQ = 'MONTHLY'; rep.BYMONTHDAY = Math.min(31, Math.max(1, +m[1]));
  } else if ((m = take(/\b(?:every|each)\s+(\d{1,2})(?:st|nd|rd|th)\b/i))) {
    rep.FREQ = 'MONTHLY'; rep.BYMONTHDAY = Math.min(31, Math.max(1, +m[1]));
  } else if ((m = take(/\b(?:every\s*day|each\s+day|daily|every\s+(morning|evening|night)|nightly)\b/i))) {
    rep.FREQ = 'DAILY';
    const w = (m[1] || (/nightly/i.test(m[0]) ? 'night' : '')).toLowerCase();
    repTime = { morning: '09:00', evening: '18:00', night: '20:00' }[w] || null;
  } else if ((m = take(/\b(?:every|each)\s+week\b|\bweekly\b/i))) {
    rep.FREQ = 'WEEKLY';
  } else if ((m = take(/\b(?:every|each)\s+month\b|\bmonthly\b/i))) {
    rep.FREQ = 'MONTHLY';
    // "monthly ... on the 7th" written apart
    const d = take(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i);
    if (d) rep.BYMONTHDAY = Math.min(31, Math.max(1, +d[1]));
  } else if ((m = take(/\bquarterly\b/i))) {
    rep.FREQ = 'MONTHLY'; rep.INTERVAL = 3;
  } else if ((m = take(/\b(?:every|each)\s+year\b|\b(?:yearly|annually)\b/i))) {
    rep.FREQ = 'YEARLY';
  }

  // ---------- who ----------
  if (take(/\b(?:take|taking)\s+turns\b|\b(?:alternate|alternating|rotate|rotating)\b|\bturns\b/i)) out.who = 'turns';

  // Name tokens: the full name, and the first word of it when no other member's name starts with that word.
  const tokens = [];
  for (const mem of members) {
    const full = mem.name.trim();
    tokens.push({ t: full.toLowerCase(), mem });
    const first = full.split(/\s+/)[0];
    const firstLc = first.toLowerCase();
    const shared = members.some((o) => o !== mem && o.name.trim().split(/\s+/)[0].toLowerCase() === firstLc);
    if (first !== full && !shared) tokens.push({ t: firstLc, mem });
  }
  tokens.sort((a, b) => b.t.length - a.t.length);
  let memberHit = null;
  if (tokens.length) {
    const NAME = "\\b(?:" + tokens.map((x) => escRe(x.t)).join('|') + ")\\b(?!')";
    // "for Sam", "@Sam", "Sam" (not "Sam's"), and lists: "between Alex, Sam and Jordan", "Alex or Sam", "Alex & Sam"
    const re = new RegExp("(?:\\b(?:between|among|for|to)\\s+|@)?" + NAME + "(?:\\s*(?:,|\\band\\b|\\bor\\b|&|\\/)\\s*(?:and\\s+|or\\s+)?" + NAME + ")*", 'i');
    const r = s.match(re);
    if (r) {
      const found = [];
      const each = new RegExp(NAME, 'gi');
      let x;
      while ((x = each.exec(r[0]))) {
        const tok = tokens.find((k) => k.t === x[0].toLowerCase());
        if (tok && found.indexOf(tok.mem) < 0) found.push(tok.mem);
      }
      if (found.length) memberHit = { list: found, index: r.index, re };
    }
  }
  for (const mem of members) {
    if (mem.initial) {
      const ini = escRe(mem.initial);
      // An initial only counts with @, after "for", or as the last word.
      const re = new RegExp('(?:@' + ini + '\\b|\\bfor\\s+' + ini + '\\s*$|\\s' + ini + '\\s*$)', 'i');
      const r = s.match(re);
      if (r && (!memberHit || r.index < memberHit.index)) memberHit = { list: [mem], index: r.index, re };
    }
  }
  if (memberHit) {
    take(memberHit.re);
    const list = memberHit.list;
    if (list.length === 1) {
      if (out.who !== 'turns') out.who = 'member';
      out.assigneeId = list[0].id;
    } else {
      // Two or more people: a rota with a turns word, otherwise a group open to them.
      out.memberIds = list.map((x) => x.id);
      if (out.who === 'turns') out.assigneeId = list[0].id;
      else out.who = 'either';
    }
  }
  if (!out.who && take(/\b(?:either\s+of\s+us|either|anyone|anybody|any\s+of\s+us|whoever|both\s+of\s+us|all\s+of\s+us|someone|somebody|everyone|everybody|we|us)\b(?!')/i)) out.who = 'either';
  if (!out.who && take(/\b(?:me|myself|i'll|i\s+will|i)\b(?!'[a-z])/i)) {
    out.who = 'member';
    out.assigneeId = meId;
  }

  // ---------- time ----------
  let time = null;
  if ((m = take(/\b(?:at\s+|by\s+|around\s+|@\s?)?(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|am|pm|a|p)(?![a-z])/i))) {
    const h = +m[1];
    const mi = m[2] ? +m[2] : 0;
    if (h >= 1 && h <= 12 && mi < 60) time = pad2((h % 12) + (/p/i.test(m[3]) ? 12 : 0)) + ':' + pad2(mi);
  }
  if (!time && (m = take(/\b(?:at\s+|by\s+|around\s+|@\s?)?([01]?\d|2[0-3])[:h]([0-5]\d)\b/i))) {
    const h = +m[1];
    const literal = h >= 13 || h === 0 || /^0/.test(m[1]);
    time = pad2(literal ? h : inferHour(h, evening)) + ':' + m[2];
  }
  if (!time && (m = take(new RegExp('\\b(?:at|around|@)\\s*(\\d{1,2})\\b' + NOT_TIME, 'i')))) {
    const h = +m[1];
    if (h >= 0 && h <= 23) time = pad2(inferHour(h, evening)) + ':00';
  }
  if (!time) {
    // "saturday 11", "tonight 8": a bare hour right after a day word
    const re = new RegExp('\\b(today|tonight|tomorrow|tmrw|tmr|' + WD + ')\\s+(\\d{1,2})\\b' + NOT_TIME, 'i');
    const r = s.match(re);
    if (r && +r[2] >= 1 && +r[2] <= 12) {
      time = pad2(inferHour(+r[2], evening)) + ':00';
      s = s.slice(0, r.index) + ' ' + r[1] + ' ' + s.slice(r.index + r[0].length);
    }
  }
  if (!time && take(/\b(?:at\s+)?noon\b/i)) time = '12:00';

  // ---------- date ----------
  let date = null;
  let nightDefault = false;
  if (take(/\btonight\b/i)) { date = today; nightDefault = true; }
  else if (take(/\b(?:the\s+)?day\s+after\s+(?:tomorrow|tmrw)\b/i)) date = addDays(today, 2);
  else if (take(/\b(?:by\s+|for\s+)?today\b/i)) date = today;
  else if (take(/\b(?:by\s+|for\s+)?(?:tomorrow|tomorow|tommorow|tmrw|tmr)\b/i)) date = addDays(today, 1);
  else if ((m = take(/\b(?:by\s+|for\s+)?(this\s+|next\s+)?weekend\b/i))) {
    const d = dow(today);
    if (/next/i.test(m[1] || '')) date = d === 0 ? addDays(today, 6) : d === 6 ? addDays(today, 7) : addDays(nextWeekday(today, 6), 7);
    else date = d === 6 || d === 0 ? today : nextWeekday(today, 6);
  } else if (take(/\b(?:by\s+)?next\s+week\b/i)) date = weekdayNextWeek(today, 1);
  else if ((m = take(new RegExp('\\bin\\s+(' + NUM + ')\\s+(day|week|month)s?\\b', 'i')))) {
    const n = num(m[1]) || 1;
    const u = m[2].toLowerCase();
    date = u === 'day' ? addDays(today, n) : u === 'week' ? addDays(today, n * 7) : addMonths(today, n);
  } else if ((m = take(new RegExp('\\b(?:on\\s+|by\\s+|due\\s+)?(' + MONTHS + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b(?!:)', 'i')))) {
    date = monthDate(today, monthIndex(m[1]), +m[2], m[3]);
  } else if ((m = take(new RegExp('\\b(?:on\\s+|by\\s+|due\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + MONTHS + ')\\b\\.?(?:,?\\s+(\\d{4}))?', 'i')))) {
    date = monthDate(today, monthIndex(m[2]), +m[1], m[3]);
  } else if ((m = take(/\b(?:on\s+|by\s+|due\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/))) {
    let y = m[3];
    if (y && y.length === 2) y = '20' + y;
    date = monthDate(today, +m[1], +m[2], y);
  } else if (!rep.BYMONTHDAY && (m = take(/\b(?:on\s+|by\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i))) {
    const n = +m[1];
    if (n >= 1 && n <= 31) date = nextMonthDay(today, n);
  } else {
    const re = new RegExp('\\b(?:(on|by|this|next|this\\s+coming|coming|due)\\s+)?(' + WD + ')\\b', 'i');
    const r = s.match(re);
    // "in the sun" is not Sunday
    const before = r ? s.slice(0, r.index) : '';
    if (r && !(/^(sun|sat|wed)$/i.test(r[2]) && /\b(?:the|in)\s*$/i.test(before))) {
      s = s.slice(0, r.index) + ' ' + s.slice(r.index + r[0].length);
      const wd = wdIndex(r[2]);
      date = /^next$/i.test(r[1] || '') ? weekdayNextWeek(today, wd) : nextWeekday(today, wd);
    }
  }

  if (!time && !repTime) {
    if (take(/\b(?:in\s+the\s+|this\s+)?morning\b/i)) time = '09:00';
    else if (take(/\b(?:in\s+the\s+|this\s+)?afternoon\b/i)) time = '14:00';
    else if (take(/\b(?:in\s+the\s+|this\s+)?evening\b/i)) time = '18:00';
    else if (nightDefault || take(/\b(?:at\s+)?night\b/i)) time = '20:00';
  }
  if (!time && repTime) time = repTime;

  // ---------- defaults ----------
  if (rep.FREQ) {
    if (rep.FREQ === 'WEEKLY') {
      if (rep.BYDAY.length && !date) {
        const opts = rep.BYDAY.map((b) => nextWeekday(today, BYDAY.indexOf(b)));
        date = opts.sort()[0];
      } else if (!rep.BYDAY.length && date && rep.INTERVAL <= 2) {
        rep.BYDAY = [BYDAY[dow(date)]];
      }
    }
    if (rep.FREQ === 'MONTHLY' && rep.BYMONTHDAY != null && !date) date = nextMonthDay(today, rep.BYMONTHDAY);
    if (!date) date = today;
    const rrule = buildRRule(rep);
    out.repeat = { rrule, label: rruleLabel(rrule) };
  }
  if (time && !date) date = today;
  out.dueDate = date;
  out.dueTime = time;

  // ---------- title ----------
  let t = s.replace(/\s+/g, ' ').trim();
  const LEAD = /^(?:(?:on|at|by|for|to|and|or|with|between|among|every|each|due|from)\s+|[,;:\-]+\s*)+/i;
  const FILLER = /^(?:remind\s+(?:me\s+)?to|reminder\s+to|remember\s+to|don't\s+forget\s+to|dont\s+forget\s+to|need\s+to|needs\s+to|have\s+to|has\s+to|should|must|gotta|got\s+to|please|pls|todo:?|to\s*do:)\s+/i;
  const TRAIL = /(?:[\s,;:\-]+(?:on|at|by|for|to|and|or|with|between|among|every|each|in|from|starting|due|this|next|around|the))+$/i;
  for (let i = 0; i < 4; i++) {
    const before = t;
    t = t.replace(LEAD, '').replace(FILLER, '').replace(TRAIL, '').replace(/[\s,;:\-]+$/, '').trim();
    if (t === before) break;
  }
  t = t.replace(/\bhvac\b/gi, 'HVAC').replace(/\bcostco\b/gi, 'Costco').replace(/\bikea\b/gi, 'IKEA').replace(/\bdmv\b/gi, 'DMV').replace(/\bpta\b/gi, 'PTA');
  for (const mem of members) t = t.replace(new RegExp('\\b' + escRe(mem.name) + '\\b', 'gi'), mem.name);
  out.title = t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  return out;
}

/** A month and day with no year means the next time that date comes round. */
function monthDate(today, mon, day, year) {
  if (!mon) return null;
  const ty = parts(today).y;
  if (year) return ymd(+year, mon, day);
  let d = ymd(ty, mon, day);
  if (!d) return null;
  if (diffDays(d, today) < 0) d = ymd(ty + 1, mon, day) || d;
  return d;
}
