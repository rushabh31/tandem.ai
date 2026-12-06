// GET /api/events: server-sent events for the signed-in member, heartbeat every 25 s (see events.js).
export default async function eventRoutes(app, { ctx }) {
  app.get('/api/events', async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const detach = ctx.bus.add(req.memberId, res);
    req.raw.on('close', detach);
  });
}
