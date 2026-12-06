// Web Push subscriptions. Body of subscribe = PushSubscription.toJSON() + { deviceLabel }.
import { z } from 'zod';
import { parse } from '../lib/validate.js';

const Endpoint = z.string().url().max(2000).refine((u) => u.startsWith('https://'), 'push endpoints are https');
const Subscribe = z.object({
  endpoint: Endpoint,
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
  deviceLabel: z.string().max(80).optional(),
});

export default async function pushRoutes(app, { ctx }) {
  app.post('/api/push/subscribe', async (req) => {
    const body = parse(Subscribe, req.body);
    ctx.notify.subscribe(req.memberId, body, body.deviceLabel);
    return { ok: true };
  });
  app.post('/api/push/unsubscribe', async (req) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(2000) }), req.body);
    ctx.notify.unsubscribe(req.memberId, endpoint);
    return { ok: true };
  });
  app.post('/api/push/test', async (req) => {
    const sent = await ctx.notify.test(req.memberId);
    return { ok: true, sent };
  });
}
