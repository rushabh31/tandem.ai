// Tandem date helpers. Dates are household-local strings: 'YYYY-MM-DD' and 'HH:MM' (24h).
// All arithmetic on calendar dates goes through UTC so the device time zone never shifts a day.

// Household time zone. The server sends TZ_HOME in /api/me and app.js calls setTZ().
export let TZ = 'UTC';
export function setTZ(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); TZ = tz; } catch { /* keep the current zone */ }
}
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOWF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const DAY = 86400000;
const pad = (n) => (n < 10 ? '0' : '') + n;

export function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function parts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function toUTC(iso) {
  const { y, m, d } = parts(iso);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms) {
  const dt = new Date(ms);
  return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}

/** Build an ISO date from numbers (month 1-12). Returns null when the day does not exist. */
export function ymd(y, m, d) {
  if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= daysInMonth(y, m))) return null;
  return y + '-' + pad(m) + '-' + pad(d);
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(iso, n) {
  return fromUTC(toUTC(iso) + n * DAY);
}

/** Add whole months, clamping to the end of the month (Jan 31 + 1 month = Feb 28). */
export function addMonths(iso, n) {
  const { y, m, d } = parts(iso);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return ymd(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** a minus b, in days. */
export function diffDays(a, b) {
  return Math.round((toUTC(a) - toUTC(b)) / DAY);
}

/** Day of week, 0 = Sunday. */
export function dow(iso) {
  return new Date(toUTC(iso)).getUTCDay();
}

export function fmtShort(iso) {
  const { m, d } = parts(iso);
  return DOW[dow(iso)] + ', ' + MON[m - 1] + ' ' + d;
}

export function fmtLong(iso) {
  const { m, d } = parts(iso);
  return DOWF[dow(iso)] + ', ' + MONF[m - 1] + ' ' + d;
}

export function fmtMonthDay(iso) {
  const { m, d } = parts(iso);
  return MON[m - 1] + ' ' + d;
}

/** 'Today', 'Tomorrow', 'Yesterday', or 'Mon, Dec 7' (with the year when it is far away). */
export function relDay(iso, today, plain) {
  if (!iso) return 'No date';
  const off = diffDays(iso, today);
  if (!plain) {
    if (off === 0) return 'Today';
    if (off === 1) return 'Tomorrow';
    if (off === -1) return 'Yesterday';
  }
  let s = fmtShort(iso);
  if (parts(iso).y !== parts(today).y && Math.abs(off) > 150) s += ', ' + parts(iso).y;
  return s;
}

/** '20:00' -> '8:00 PM' */
export function time12(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return ((h + 11) % 12 + 1) + ':' + pad(m || 0) + ' ' + (h < 12 ? 'AM' : 'PM');
}

/** '20:00' -> '8pm', '20:30' -> '8:30pm' (compact chips) */
export function time12Short(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return ((h + 11) % 12 + 1) + (m ? ':' + pad(m) : '') + (h < 12 ? 'am' : 'pm');
}

export function hm(h, m) {
  return pad(h) + ':' + pad(m || 0);
}

/** '20:30' -> 20.5 */
export function toHours(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h + (m || 0) / 60;
}

/** 20.5 -> '8:30 PM' */
export function hoursLabel(h) {
  const H = Math.floor(h);
  const M = Math.round((h - H) * 60);
  return time12(hm(H, M));
}

export function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return n + 'th';
  return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
}

const fmtCache = new Map();
/** Wall-clock parts of an instant in a time zone: { date: 'YYYY-MM-DD', h, m }. */
export function zoned(when, tz = TZ) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  const p = {};
  for (const x of f.formatToParts(when instanceof Date ? when : new Date(when))) p[x.type] = x.value;
  return { date: p.year + '-' + p.month + '-' + p.day, h: Number(p.hour) % 24, m: Number(p.minute) };
}
