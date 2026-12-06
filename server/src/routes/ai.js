// AI routes: everything returns a proposal; nothing changes until /apply. parse and digest work without a key.
import { z } from 'zod';
import { parse, zDate, zId } from '../lib/validate.js';

export default async function aiRoutes(app, { ctx }) {
  const ai = ctx.ai;

  app.post('/api/ai/parse', async (req) => {
    const { text } = parse(z.object({ text: z.string().trim().min(1).max(500) }), req.body);
    return ai.parse(text, req.memberId);
  });

  app.post('/api/ai/breakdown', async (req) => {
    const { taskId } = parse(z.object({ taskId: zId }), req.body);
    return { proposal: await ai.breakdown(req.memberId, taskId) };
  });

  app.post('/api/ai/balance', async (req) => ({ proposal: await ai.balance(req.memberId) }));

  app.post('/api/ai/plan', async (req) => {
    const { from, days } = parse(z.object({ from: zDate, days: z.number().int().min(1).max(14).default(7) }), req.body);
    return { proposal: await ai.plan(req.memberId, from, days) };
  });

  app.post('/api/ai/ask', async (req) => {
    const { prompt } = parse(z.object({ prompt: z.string().trim().min(1).max(1000) }), req.body);
    return ai.ask(req.memberId, prompt);
  });

  app.post('/api/ai/proposals/:id/apply', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const { items } = parse(z.object({ items: z.array(z.number().int().min(0)).max(50).optional() }), req.body);
    return { tasks: ai.apply(req.memberId, id, items) };
  });

  app.post('/api/ai/proposals/:id/dismiss', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    ai.dismiss(id);
    return { ok: true };
  });
}
