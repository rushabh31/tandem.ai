// Shared fetch wrapper for provider REST calls: bearer token, one refresh-and-retry on 401, typed errors.
import { ProviderError, ReauthRequiredError, RetryableError, errorForStatus } from '../errors.js';

const TIMEOUT_MS = 20000;

export async function providerFetch(acct, url, { method = 'GET', body, headers = {}, fetchImpl = fetch } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await acct.token({ force: attempt > 0 });
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new RetryableError(`network error: ${err.name}`);
    }
    if (res.status === 401 && attempt === 0) continue;
    if (res.status === 401) throw new ReauthRequiredError('unauthorized after refresh', { status: 401 });
    const text = res.status === 204 ? '' : await res.text();
    let json = null;
    if (text) { try { json = JSON.parse(text); } catch { json = null; } }
    if (res.ok) return { status: res.status, json, headers: res.headers };
    const reason = json?.error?.errors?.[0]?.reason || json?.error?.code || '';
    // Google reports quota problems as 403 rateLimitExceeded / userRateLimitExceeded.
    if (res.status === 403 && /rateLimit/i.test(reason)) throw new RetryableError(`rate limited (${reason})`, { status: 403 });
    const err = errorForStatus(res.status, `HTTP ${res.status} ${reason}`.trim(), res.headers.get('retry-after'));
    err.body = json;
    throw err;
  }
  throw new ProviderError('unreachable');
}
