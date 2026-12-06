// Server-sent events hub. Events are thin ("refetch tasks"); clients refetch on reconnect, so there is no replay buffer.
export function createBus({ heartbeatMs = 25000 } = {}) {
  const clients = new Set();
  let timer = null;

  function send(c, line) {
    try { c.res.write(line); } catch { clients.delete(c); }
  }
  function ensureHeartbeat() {
    if (timer || !heartbeatMs) return;
    timer = setInterval(() => { for (const c of clients) send(c, ': ping\n\n'); }, heartbeatMs);
    timer.unref?.();
  }

  return {
    /** Attach a raw Node response. Returns a function that detaches it. */
    add(memberId, res) {
      const c = { memberId, res };
      clients.add(c);
      ensureHeartbeat();
      send(c, 'retry: 5000\n: connected\n\n');
      return () => {
        clients.delete(c);
        if (!clients.size && timer) { clearInterval(timer); timer = null; }
      };
    },
    /** Publish to everyone, or to everyone but one member (toasts about their own action). */
    publish(event, { exceptMember, onlyMember } = {}) {
      const line = `data: ${JSON.stringify(event)}\n\n`;
      for (const c of clients) {
        if (exceptMember && c.memberId === exceptMember) continue;
        if (onlyMember && c.memberId !== onlyMember) continue;
        send(c, line);
      }
    },
    size: () => clients.size,
    close() {
      if (timer) clearInterval(timer);
      timer = null;
      for (const c of clients) { try { c.res.end(); } catch { /* gone */ } }
      clients.clear();
    },
  };
}
