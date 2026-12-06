// OAuth 2.0 / OpenID Connect for Google and Microsoft (consumers tenant): authorize URL with PKCE + state + nonce,
// code exchange, ID token verification against the provider's JWKS, and refresh with rotation.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ReauthRequiredError, RetryableError, ProviderError } from '../sync/errors.js';

const MS_CONSUMERS_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

export const PROVIDERS = {
  google: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    scope: 'openid email profile https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.freebusy',
    extra: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  },
  microsoft: {
    authorizeUrl: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
    jwksUrl: 'https://login.microsoftonline.com/consumers/discovery/v2.0/keys',
    issuers: [`https://login.microsoftonline.com/${MS_CONSUMERS_TENANT}/v2.0`],
    scope: 'openid email profile offline_access User.Read Calendars.ReadWrite',
    extra: { prompt: 'select_account', response_mode: 'query' },
  },
};

/** Which identity does a verified ID token describe? Returns { sub, emails, emailVerified }. */
export function identityFromClaims(provider, claims) {
  if (provider === 'google') {
    return { sub: claims.sub, emails: [claims.email].filter(Boolean).map(lc), emailVerified: claims.email_verified === true };
  }
  // Microsoft personal accounts: the email/preferred_username is the account's own sign-in name, which Microsoft
  // has verified; Outlook.com aliases can differ between the two claims, so both are compared.
  const emails = [claims.email, claims.preferred_username].filter((e) => typeof e === 'string' && e.includes('@')).map(lc);
  return { sub: claims.sub, emails: [...new Set(emails)], emailVerified: claims.tid === MS_CONSUMERS_TENANT && emails.length > 0 };
}
const lc = (s) => String(s).trim().toLowerCase();

/** Allowlist entry (and so member slot) for a provider identity, or null. */
export function matchAllowlist(allowlist, provider, emails) {
  return allowlist.find((e) => e.provider === provider && emails.includes(e.email)) || null;
}

export function createOAuth(config, { fetchImpl = fetch } = {}) {
  const jwks = {};
  const client = (p) => (p === 'google' ? config.google : config.microsoft);
  const redirectUri = (p) => `${config.publicUrl}/auth/${p}/callback`;

  async function tokenRequest(provider, params) {
    const c = client(provider);
    const body = new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params });
    if (provider === 'microsoft') body.set('scope', PROVIDERS.microsoft.scope);
    let res;
    try {
      res = await fetchImpl(PROVIDERS[provider].tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new RetryableError(`token endpoint unreachable: ${err.name}`);
    }
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    if (json.error === 'invalid_grant' || json.error === 'interaction_required') throw new ReauthRequiredError(json.error, { status: res.status });
    if (res.status >= 500 || res.status === 429) throw new RetryableError(`token endpoint ${res.status}`, { status: res.status });
    throw new ProviderError(`token endpoint ${res.status} ${json.error || ''}`.trim(), { status: res.status });
  }

  return {
    configured: (p) => !!(PROVIDERS[p] && client(p).clientId && client(p).clientSecret),
    redirectUri,

    authorizeUrl(provider, { state, nonce, challenge }) {
      const p = PROVIDERS[provider];
      const u = new URL(p.authorizeUrl);
      const params = {
        client_id: client(provider).clientId,
        redirect_uri: redirectUri(provider),
        response_type: 'code',
        scope: p.scope,
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        ...p.extra,
      };
      for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
      return u.toString();
    },

    /** Code -> tokens + verified identity. */
    async exchangeCode(provider, { code, verifier, nonce }) {
      const t = await tokenRequest(provider, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri(provider) });
      if (!t.id_token) throw new ProviderError('no id_token in token response');
      jwks[provider] ||= createRemoteJWKSet(new URL(PROVIDERS[provider].jwksUrl));
      const { payload } = await jwtVerify(t.id_token, jwks[provider], { issuer: PROVIDERS[provider].issuers, audience: client(provider).clientId });
      if (payload.nonce !== nonce) throw new ProviderError('nonce mismatch');
      return {
        identity: identityFromClaims(provider, payload),
        tokens: { accessToken: t.access_token, refreshToken: t.refresh_token, expiresIn: t.expires_in, scope: t.scope },
      };
    },

    /** Refresh an access token. Providers may rotate the refresh token: callers store whatever comes back. */
    async refresh(provider, refreshToken) {
      const t = await tokenRequest(provider, { grant_type: 'refresh_token', refresh_token: refreshToken });
      return { accessToken: t.access_token, refreshToken: t.refresh_token || null, expiresIn: t.expires_in, scope: t.scope };
    },
  };
}
