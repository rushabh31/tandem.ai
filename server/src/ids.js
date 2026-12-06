// Ids: a short type prefix plus a time-ordered random part (ULID-like, lower-case Crockford base32).
import { randomBytes } from 'node:crypto';

const ALPHA = '0123456789abcdefghjkmnpqrstvwxyz';

export function newId(prefix, now = Date.now()) {
  let t = now;
  let time = '';
  for (let i = 0; i < 10; i++) { time = ALPHA[t % 32] + time; t = Math.floor(t / 32); }
  const rnd = randomBytes(16);
  let r = '';
  for (let i = 0; i < 16; i++) r += ALPHA[rnd[i] & 31];
  return `${prefix}_${time}${r}`;
}

/** RFC 4648 base32hex (0-9a-v), lower case, no padding: the alphabet Google allows in event ids. */
export function base32hex(input) {
  const bytes = Buffer.from(input);
  const A = '0123456789abcdefghijklmnopqrstuv';
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) { out += A[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += A[(value << (5 - bits)) & 31];
  return out;
}

/** Google event id for a calendar link: "td" + base32hex(link id). Stable across retries, so creates are idempotent. */
export const googleEventId = (linkId) => 'td' + base32hex(linkId);
