// /api/week (busy blocks without titles + free slots) and /api/calendar/resync.
import { z } from 'zod';
import { parse, zDate } from '../lib/validate.js';
import { todayLocal } from '../lib/time.js';

export default async function calendarRoutes(app, { ctx }) {
  app.get('/api/week', async (req) => {
    const { from, days } = parse(z.object({ from: zDate.optional(), days: z.coerce.number().int().min(1).max(14).default(7) }), req.query);
    const { busy, slots } = await ctx.week.compute(from || todayLocal(ctx.clock, ctx.config.tz), days);
    return { busy, slots };
  });

  app.post('/api/calendar/resync', async (req) => {
    const acct = ctx.accounts.forMember(req.memberId);
    if (acct && acct.status === 'ok') {
      ctx.inbound.resetCursor(acct);
      ctx.outbox.enqueueForAccount(acct.id);
      ctx.week.clearCache();
      // Run now rather than waiting for the next tick; errors are logged by the poller.
      setImmediate(() => { ctx.outbox.runDue().then(() => ctx.inbound.pollAll()).catch(() => {}); });
    }
    return { ok: true };
  });
}
