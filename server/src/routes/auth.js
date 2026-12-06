// Sign-in: Google / Microsoft OAuth (one consent signs in and connects the calendar), dev login, logout, /api/config.
import { z } from 'zod';
import { pkceChallenge, randomToken, sign, unsign } from '../lib/crypto.js';
import { parse } from '../lib/validate.js';

const STATE_COOKIE = 'tandem_oauth';
const STATE_TTL_MS = 10 * 60 * 1000;

export default async function authRoutes(app, { ctx }) {
  const { config } = ctx;

  app.get('/api/config', async () => {
    const out = {
      providers: { google: ctx.oauth.configured('google'), microsoft: ctx.oauth.configured('microsoft') },
      devLogin: config.devLogin,
      appName: 'Tandem',
    };
    if (config.devLogin) out.devMembers = ctx.members.list().map((m) => ({ slot: m.slot, name: m.display_name }));
    return out;
  });

  app.get('/auth/:provider/start', async (req, reply) => {
    const { provider } = req.params;
    if (!['google', 'microsoft'].includes(provider) || !ctx.oauth.configured(provider)) return reply.redirect('/?auth_error=failed');
    if (!/^https:\/\//.test(config.publicUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(config.publicUrl)) {
      return reply.redirect('/?auth_error=failed'); // OAuth only over https (or localhost while developing)
    }
    const state = randomToken(24);
    const nonce = randomToken(24);
    const verifier = randomToken(48);
    const payload = Buffer.from(JSON.stringify({ p: provider, s: state, n: nonce, v: verifier, t: ctx.clock.now().getTime() })).toString('base64url');
    reply.setCookie(STATE_COOKIE, sign(ctx.secrets.sessionSecret, payload), {
      path: '/auth', httpOnly: true, secure: config.secureCookies, sameSite: 'lax', maxAge: STATE_TTL_MS / 1000,
    });
    return reply.redirect(ctx.oauth.authorizeUrl(provider, { state, nonce, challenge: pkceChallenge(verifier) }));
  });

  app.get('/auth/:provider/callback', async (req, reply) => {
    const { provider } = req.params;
    const fail = (why, code = 'failed') => {
      req.log.warn({ provider, why }, 'sign-in refused');
      reply.clearCookie(STATE_COOKIE, { path: '/auth' });
      return reply.redirect(`/?auth_error=${code}`);
    };
    if (!['google', 'microsoft'].includes(provider) || !ctx.oauth.configured(provider)) return fail('provider not configured');
    const raw = unsign(ctx.secrets.sessionSecret, req.cookies?.[STATE_COOKIE]);
    if (!raw) return fail('missing or tampered state cookie');
    let st;
    try { st = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')); } catch { return fail('bad state cookie'); }
    const { code, state, error } = req.query || {};
    if (error) return fail(`provider error ${String(error).slice(0, 40)}`);
    if (st.p !== provider || !state || state !== st.s || ctx.clock.now().getTime() - st.t > STATE_TTL_MS || !code) return fail('state mismatch or expired');

    let result;
    try {
      result = await ctx.oauth.exchangeCode(provider, { code: String(code), verifier: st.v, nonce: st.n });
    } catch (err) {
      req.log.warn({ provider, msg: err.message }, 'code exchange failed');
      return fail('exchange failed');
    }
    const { identity, tokens } = result;
    if (!identity.sub) return fail('no subject');

    // Later logins match on the provider subject, so an email alias change cannot lock anyone out or let anyone in.
    // Who may sign in is decided by the members table: active members only, with the provider they were added with.
    const existing = ctx.accounts.bySub(provider, identity.sub);
    let memberId;
    if (existing) {
      const member = ctx.members.get(existing.member_id);
      if (!member || member.provider !== provider) return fail('not an active member for this provider', 'private');
      memberId = member.id;
    } else {
      if (!identity.emailVerified) return fail('email not verified', 'private');
      const member = ctx.members.byIdentity(provider, identity.emails);
      if (!member) return fail('not a member', 'private');
      const other = ctx.db.prepare('SELECT 1 FROM accounts WHERE member_id = ? AND provider = ? AND provider_sub != ?').get(member.id, provider, identity.sub);
      if (other) return fail('member already bound to another account', 'private');
      memberId = member.id;
    }
    if (!tokens.refreshToken && !existing) req.log.warn({ provider }, 'no refresh token returned; calendar sync will need a reconnect');
    ctx.accounts.connect({ memberId, provider, sub: identity.sub, email: identity.emails[0], tokens });
    reply.clearCookie(STATE_COOKIE, { path: '/auth' });
    ctx.sessions.create(reply, memberId, req.headers['user-agent']);
    return reply.redirect('/');
  });

  app.post('/auth/logout', async (req, reply) => {
    ctx.sessions.destroy(req, reply);
    return reply.code(204).send();
  });

  if (config.devLogin) {
    app.get('/auth/dev', async (req, reply) => {
      const { as } = parse(z.object({ as: z.coerce.number().int().min(1).max(10000) }), req.query);
      const member = ctx.members.bySlot(as);
      if (!member) return reply.code(400).send({ error: { code: 'validation', message: 'No active member in that slot' } });
      if (config.calendarProvider === 'fake') ctx.accounts.ensureDevAccount(member);
      ctx.sessions.create(reply, member.id, req.headers['user-agent']);
      return reply.redirect('/');
    });
  }
}
