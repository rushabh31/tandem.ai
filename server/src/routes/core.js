// /api/me, /api/settings, /api/members, /api/digest, /healthz.
import { z } from 'zod';
import { parse, zTime } from '../lib/validate.js';
import { forbidden } from '../errors.js';
import { todayLocal } from '../lib/time.js';

const SettingsPatch = z.object({
  notifyAssigned: z.boolean(),
  notifyDue: z.boolean(),
  notifyPartnerDone: z.boolean(),
  digest: z.boolean(),
  digestTime: zTime,
  aiEnabled: z.boolean(),
}).partial().strict();

export default async function coreRoutes(app, { ctx }) {
  app.get('/healthz', async (req, reply) => {
    try {
      ctx.db.prepare('SELECT 1').get();
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  app.get('/api/me', async (req) => {
    const me = req.memberId;
    const members = ctx.members.list().map((m) => ctx.members.serialize(m, me));
    return {
      me: members.find((m) => m.id === me),
      members,
      ai: ctx.ai.available(),
      vapidPublicKey: ctx.secrets.vapidPublic || null,
      settings: ctx.settings.forMember(me),
      today: todayLocal(ctx.clock, ctx.config.tz),
      tz: ctx.config.tz,
      now: ctx.clock.now().toISOString(),
    };
  });

  app.get('/api/members', async (req) => ({ members: ctx.members.list().map((m) => ctx.members.serialize(m, req.memberId)) }));

  app.patch('/api/settings', async (req) => {
    const patch = parse(SettingsPatch, req.body);
    // The assistant switch is household-wide: admins only.
    if ('aiEnabled' in patch && !ctx.members.isAdmin(req.memberId)) throw forbidden('Only an admin can change this.');
    const settings = ctx.settings.update(req.memberId, patch);
    if ('aiEnabled' in patch) ctx.bus.publish({ type: 'me' }, { exceptMember: req.memberId });
    return { settings };
  });

  app.get('/api/digest', async (req) => ctx.ai.digest(req.memberId));
}
