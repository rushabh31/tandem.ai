// Connected calendar accounts: token storage (encrypted), lazy refresh with a per-account lock, reauth state.
import { newId } from '../ids.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { nowIso } from '../lib/time.js';
import { ReauthRequiredError } from './errors.js';

const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export function createAccounts(ctx) {
  const { db, clock, secrets } = ctx;
  const q = {
    get: db.prepare('SELECT * FROM accounts WHERE id = ?'),
    bySub: db.prepare('SELECT * FROM accounts WHERE provider = ? AND provider_sub = ?'),
    forMember: db.prepare("SELECT * FROM accounts WHERE member_id = ? AND status != 'disconnected' ORDER BY updated_at DESC LIMIT 1"),
    forMemberProvider: db.prepare('SELECT * FROM accounts WHERE member_id = ? AND provider = ?'),
    // Accounts of removed members never feed changes back into household tasks.
    active: db.prepare("SELECT a.* FROM accounts a JOIN members m ON m.id = a.member_id WHERE a.status = 'ok' AND m.removed_at IS NULL"),
    ofMember: db.prepare('SELECT * FROM accounts WHERE member_id = ?'),
    removable: db.prepare(`SELECT a.id FROM accounts a JOIN members m ON m.id = a.member_id WHERE m.removed_at IS NOT NULL
      AND (m.removed_at < ? OR NOT EXISTS (SELECT 1 FROM calendar_links l WHERE l.account_id = a.id))`),
    deleteAccount: db.prepare('DELETE FROM accounts WHERE id = ?'),
    insert: db.prepare(`INSERT INTO accounts (id, member_id, provider, provider_sub, email, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'ok', ?, ?)`),
    reconnect: db.prepare("UPDATE accounts SET status = 'ok', email = ?, reauth_since = NULL, last_error = NULL, sync_cursor = NULL, updated_at = ? WHERE id = ?"),
    setStatus: db.prepare('UPDATE accounts SET status = ?, reauth_since = ?, last_error = ?, updated_at = ? WHERE id = ?'),
    setCalendar: db.prepare('UPDATE accounts SET household_calendar_id = ?, updated_at = ? WHERE id = ?'),
    setCursor: db.prepare('UPDATE accounts SET sync_cursor = ?, last_synced_at = ? WHERE id = ?'),
    tokens: db.prepare('SELECT * FROM oauth_tokens WHERE account_id = ?'),
    saveTokens: db.prepare(`INSERT INTO oauth_tokens (account_id, refresh_token_enc, access_token_enc, access_expires_at, scopes, updated_at)
      VALUES (@account_id, @refresh_token_enc, @access_token_enc, @access_expires_at, @scopes, @updated_at)
      ON CONFLICT(account_id) DO UPDATE SET
        refresh_token_enc = COALESCE(excluded.refresh_token_enc, oauth_tokens.refresh_token_enc),
        access_token_enc = excluded.access_token_enc, access_expires_at = excluded.access_expires_at,
        scopes = COALESCE(excluded.scopes, oauth_tokens.scopes), updated_at = excluded.updated_at`),
    deleteTokens: db.prepare('DELETE FROM oauth_tokens WHERE account_id = ?'),
  };
  const locks = new Map();

  const api = {
    get: (id) => q.get.get(id),
    bySub: (provider, sub) => q.bySub.get(provider, sub),
    forMember: (memberId) => q.forMember.get(memberId),
    active: () => q.active.all(),
    ofMember: (memberId) => q.ofMember.all(memberId),

    /**
     * Accounts of removed members go once their events are gone (no links left), or 24 hours after the removal,
     * whichever is first. Deleting the account cascades its tokens, links and jobs.
     */
    purgeRemoved() {
      const cutoff = new Date(clock.now().getTime() - 24 * 3600e3).toISOString();
      let n = 0;
      db.transaction(() => { for (const r of q.removable.all(cutoff)) n += q.deleteAccount.run(r.id).changes; })();
      return n;
    },

    /** Store tokens from a code exchange or refresh. Providers may rotate the refresh token: always keep the newest. */
    storeTokens(accountId, t) {
      const expiresAt = t.expiresIn ? new Date(clock.now().getTime() + t.expiresIn * 1000).toISOString() : null;
      q.saveTokens.run({
        account_id: accountId,
        refresh_token_enc: t.refreshToken ? encrypt(secrets.tokenKey, t.refreshToken, accountId) : null,
        access_token_enc: t.accessToken ? encrypt(secrets.tokenKey, t.accessToken, accountId) : null,
        access_expires_at: expiresAt,
        scopes: t.scope || null,
        updated_at: nowIso(clock),
      });
    },

    /** After an OAuth callback: create or reconnect the account, save tokens, schedule a full sync. */
    connect({ memberId, provider, sub, email, tokens }) {
      const ts = nowIso(clock);
      let acct = q.bySub.get(provider, sub);
      db.transaction(() => {
        if (!acct) {
          const id = newId('acct');
          q.insert.run(id, memberId, provider, sub, email || null, ts, ts);
          acct = q.get.get(id);
        } else {
          q.reconnect.run(email || acct.email, ts, acct.id);
        }
        api.storeTokens(acct.id, tokens);
      })();
      acct = q.get.get(acct.id);
      ctx.outbox.enqueueForAccount(acct.id);
      ctx.bus.publish({ type: 'me' });
      return acct;
    },

    /** Dev mode with the fake provider: give each member a calendar so sync can be seen working. */
    ensureDevAccount(member) {
      if (q.forMember.get(member.id)) return;
      const provider = member.provider || (member.slot % 2 === 1 ? 'google' : 'microsoft');
      const ts = nowIso(clock);
      const id = newId('acct');
      q.insert.run(id, member.id, provider, `dev-${member.slot}`, null, ts, ts);
      ctx.outbox.enqueueForAccount(id);
    },

    setCalendar: (id, calendarId) => q.setCalendar.run(calendarId, nowIso(clock), id),
    setCursor: (id, cursor) => q.setCursor.run(cursor, nowIso(clock), id),

    markNeedsReauth(acct, reason = 'invalid_grant') {
      const cur = q.get.get(acct.id);
      if (!cur || cur.status === 'needs_reauth') return;
      const ts = nowIso(clock);
      q.setStatus.run('needs_reauth', ts, String(reason).slice(0, 200), ts, acct.id);
      ctx.log.warn({ account: acct.id, provider: acct.provider }, 'calendar account needs reconnecting');
      ctx.bus.publish({ type: 'me' });
      ctx.notify.reauth(cur, ts);
    },

    /** Settings > disconnect: forget tokens, keep the member and their tasks. */
    disconnect(acct) {
      q.deleteTokens.run(acct.id);
      q.setStatus.run('disconnected', null, null, nowIso(clock), acct.id);
      ctx.bus.publish({ type: 'me' });
    },

    /** Current access token, refreshed when it has under 5 minutes left (or when force is set after a 401). */
    async accessToken(acct, { force = false } = {}) {
      const prev = locks.get(acct.id) || Promise.resolve();
      let release;
      const mine = new Promise((r) => { release = r; });
      const chained = prev.then(() => mine);
      locks.set(acct.id, chained);
      await prev;
      try {
        const row = q.tokens.get(acct.id);
        if (!row || !row.refresh_token_enc) throw new ReauthRequiredError('no refresh token');
        const fresh = row.access_token_enc && row.access_expires_at && Date.parse(row.access_expires_at) - clock.now().getTime() > REFRESH_MARGIN_MS;
        if (fresh && !force) return decrypt(secrets.tokenKey, row.access_token_enc, acct.id);
        const refreshToken = decrypt(secrets.tokenKey, row.refresh_token_enc, acct.id);
        const t = await ctx.oauth.refresh(acct.provider, refreshToken);
        api.storeTokens(acct.id, t);
        return t.accessToken;
      } finally {
        release();
        if (locks.get(acct.id) === chained) locks.delete(acct.id);
      }
    },

    /** The object handed to provider adapters. */
    context(acct) {
      return {
        id: acct.id,
        memberId: acct.member_id,
        provider: acct.provider,
        householdCalendarId: acct.household_calendar_id,
        timeZone: ctx.config.tz,
        token: (opts) => api.accessToken(acct, opts),
      };
    },
  };
  return api;
}
