// Typed provider errors. The outbox and the poller decide what to do from the class, never from message text.
export class ProviderError extends Error {
  constructor(message, { status, retryAfterMs } = {}) {
    super(message);
    this.status = status ?? null;
    this.retryAfterMs = retryAfterMs ?? null;
  }
}
/** Network trouble, 5xx, 429: try again later (honouring Retry-After). */
export class RetryableError extends ProviderError {}
/** The refresh token is dead (invalid_grant, revoked access): the member must reconnect. */
export class ReauthRequiredError extends ProviderError {}
/** The event is gone (404/410 on update). */
export class NotFoundError extends ProviderError {}
/** The Household calendar itself is gone. */
export class CalendarNotFoundError extends ProviderError {}
/** The incremental sync cursor expired (Google 410, Graph delta token gone): run a full resync. */
export class CursorExpired extends ProviderError {}

/** Map an HTTP status to the right error class. */
export function errorForStatus(status, message, retryAfterHeader) {
  let retryAfterMs = null;
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    retryAfterMs = Number.isFinite(secs) ? secs * 1000 : Math.max(0, Date.parse(retryAfterHeader) - Date.now()) || null;
  }
  if (status === 429 || status >= 500) return new RetryableError(message, { status, retryAfterMs });
  if (status === 404 || status === 410) return new NotFoundError(message, { status });
  return new ProviderError(message, { status });
}
