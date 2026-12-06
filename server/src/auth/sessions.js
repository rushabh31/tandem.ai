// Opaque random session ids; only their SHA-256 is stored. 180 days, sliding (extended when under 150 days remain).
import { randomToken, sha256 } from '../lib/crypto.js';
import { nowIso } from '../lib/time.js';

export const COOKIE = 'tandem_sid';
const LIFETIME_MS = 180 * 86400e3;
const EXTEND_BELOW_MS = 150 * 86400e3;
const TOUCH_EVERY_MS = 3600e3;

export function createSessions(ctx) {
  const { db, clock, config } = ctx;
  const q = {
    insert: db.prepare('INSERT INTO sessions (id_hash, member_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM sessions WHERE id_hash = ?'),
    touch: db.prepare('UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE id_hash = ?'),
    delete: db.prepare('DELETE FROM sessions WHERE id_hash = ?'),
    prune: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    deleteMember: db.prepare('DELETE FROM sessions WHERE member_id = ?'),
  };

  const cookieOpts = (expires) => ({ path: '/', httpOnly: true, secure: config.secureCookies, sameSite: 'lax', expires });

  return {
    cookieOpts,
    create(reply, memberId, userAgent) {
      const token = randomToken(32);
      const now = clock.now();
      const expires = new Date(now.getTime() + LIFETIME_MS);
      q.insert.run(sha256(token), memberId, now.toISOString(), expires.toISOString(), now.toISOString(), String(userAgent || '').slice(0, 200));
      reply.setCookie(COOKIE, token, cookieOpts(expires));
      return token;
    },

    /** Resolve the request's session to a member id (or null), sliding the expiry when due. */
    resolve(request, reply) {
      const token = request.cookies?.[COOKIE];
      if (!token) return null;
      const hash = sha256(token);
      const row = q.get.get(hash);
      const now = clock.now();
      if (!row || Date.parse(row.expires_at) <= now.getTime()) {
        if (row) q.delete.run(hash);
        return null;
      }
      const left = Date.parse(row.expires_at) - now.getTime();
      if (left < EXTEND_BELOW_MS) {
        const expires = new Date(now.getTime() + LIFETIME_MS);
        q.touch.run(expires.toISOString(), now.toISOString(), hash);
        reply.setCookie(COOKIE, token, cookieOpts(expires));
      } else if (now.getTime() - Date.parse(row.last_seen_at) > TOUCH_EVERY_MS) {
        q.touch.run(row.expires_at, now.toISOString(), hash);
      }
      return row.member_id;
    },

    destroy(request, reply) {
      const token = request.cookies?.[COOKIE];
      if (token) q.delete.run(sha256(token));
      reply.clearCookie(COOKIE, { path: '/' });
    },

    prune: () => q.prune.run(nowIso(clock)),

    /** A removed member: every session ends now. */
    destroyForMember: (memberId) => q.deleteMember.run(memberId).changes,
  };
}
