// Injectable clock so tests can move time (backoff, polling, due-soon) without waiting.
export const systemClock = { now: () => new Date() };

export function fakeClock(start) {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    set(v) { t = new Date(v).getTime(); },
    advance(ms) { t += ms; },
  };
}
