// Builds the Fastify app: cookies, rate limits, CSRF, auth, security headers, error JSON, static frontend, routes.
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyRateLimit from '@fastify/rate-limit';
import { HttpError, errorBody } from './errors.js';
import authRoutes from './routes/auth.js';
import coreRoutes from './routes/core.js';
import memberRoutes from './routes/members.js';
import taskRoutes from './routes/tasks.js';
import calendarRoutes from './routes/calendar.js';
import aiRoutes from './routes/ai.js';
import pushRoutes from './routes/push.js';
import eventRoutes from './routes/events.js';

/** Paths under /api that work without a session. */
const PUBLIC_API = new Set(['/api/config']);

export const LOG_REDACT = [
  'req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]',
  '*.access_token', '*.refresh_token', '*.id_token', '*.token', '*.password', '*.secret', '*.apiKey', '*.keys',
];

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.ip || 'unknown');
const pathOf = (req) => req.url.split('?')[0];

export async function buildApp(ctx, { logger = false } = {}) {
  const { config } = ctx;
  // A ready pino instance goes in as loggerInstance (Fastify 5); plain options or false go in as logger.
  const isInstance = logger && typeof logger.child === 'function';
  const app = Fastify({
    ...(isInstance ? { loggerInstance: logger } : { logger }),
    trustProxy: true,
    bodyLimit: 256 * 1024,
    genReqId: () => Math.random().toString(36).slice(2, 10),
  });

  await app.register(fastifyCookie, { secret: ctx.secrets.sessionSecret });
  // Rate limits: tight on /auth (per IP), generous on /api (per session, falling back to IP). Static files and SSE are exempt.
  const limited = (req) => {
    const p = pathOf(req);
    if (p.startsWith('/auth/')) return 'auth';
    if (p.startsWith('/api/') && p !== '/api/events') return 'api';
    return null;
  };
  await app.register(fastifyRateLimit, {
    global: true,
    timeWindow: '1 minute',
    allowList: (req) => !limited(req),
    max: (req) => (limited(req) === 'auth' ? config.rateLimit.auth : config.rateLimit.api),
    keyGenerator: (req) => {
      if (limited(req) === 'auth') return `auth:${clientIp(req)}`;
      const sid = req.cookies?.tandem_sid;
      return sid ? `api:s:${sid.slice(0, 24)}` : `api:ip:${clientIp(req)}`;
    },
    errorResponseBuilder: (req, c) => Object.assign(new HttpError(429, 'rate_limited', `Too many requests. Try again in ${Math.ceil(c.ttl / 1000)} s.`), { statusCode: 429 }),
  });

  // CSRF: every state-changing /api call (and logout) needs X-Tandem: 1, and a same-origin Origin header when one is sent.
  app.addHook('onRequest', async (req) => {
    const path = pathOf(req);
    const guarded = (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) || path === '/auth/logout';
    if (!guarded) return;
    if (req.headers['x-tandem'] !== '1') throw new HttpError(403, 'csrf', 'Missing X-Tandem header.');
    const origin = req.headers.origin;
    if (origin && origin !== config.publicOrigin) throw new HttpError(403, 'csrf', 'Cross-origin request refused.');
  });

  // Auth: every /api route except the public ones needs a valid session.
  app.addHook('preHandler', async (req, reply) => {
    const path = pathOf(req);
    if (!path.startsWith('/api/') || PUBLIC_API.has(path)) return;
    const memberId = ctx.sessions.resolve(req, reply);
    if (!memberId || !ctx.members.get(memberId)) throw new HttpError(401, 'unauthenticated', 'Please sign in.');
    req.memberId = memberId;
  });

  app.addHook('onSend', async (req, reply, payload) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) reply.header(k, v);
    if (config.secureCookies) reply.header('Strict-Transport-Security', 'max-age=31536000');
    const path = pathOf(req);
    if (path.startsWith('/api/') || path.startsWith('/auth/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send(errorBody(err.code, err.message, err.extra));
    }
    if (err.validation) return reply.code(400).send(errorBody('validation', err.message));
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 429) return reply.code(429).send(errorBody('rate_limited', 'Too many requests.'));
    if (status >= 500) {
      req.log.error({ err }, 'unhandled error');
      return reply.code(500).send(errorBody('internal', 'Something went wrong.'));
    }
    const code = status === 415 ? 'unsupported_media_type' : status === 413 ? 'too_large' : 'bad_request';
    return reply.code(status).send(errorBody(code, err.message));
  });

  app.setNotFoundHandler((req, reply) => {
    const path = pathOf(req);
    if (path.startsWith('/api/') || path.startsWith('/auth/') || req.method !== 'GET') {
      return reply.code(404).send(errorBody('not_found', 'No such route.'));
    }
    return reply.code(404).type('text/plain').send('Not found');
  });

  // Frontend: static files from web/, with index.html for "/" and deep links "/t/:id" (no auth: the page signs in itself).
  await app.register(fastifyStatic, {
    root: config.webDir,
    index: false,
    wildcard: true,
    // @fastify/static 11 passes the Fastify reply here.
    setHeaders(reply, filePath) {
      if (/(index\.html|sw\.js|manifest\.webmanifest)$/.test(filePath)) reply.header('Cache-Control', 'no-cache');
      else reply.header('Cache-Control', 'public, max-age=300');
      if (filePath.endsWith('sw.js')) reply.header('Service-Worker-Allowed', '/');
    },
  });
  const sendIndex = (req, reply) => reply.header('Cache-Control', 'no-cache').sendFile('index.html');
  app.get('/', sendIndex);
  app.get('/t/:id', sendIndex);
  // Public pages for the Google and Microsoft consent screens.
  app.get('/privacy', (req, reply) => reply.header('Cache-Control', 'no-cache').sendFile('privacy.html'));
  app.get('/terms', (req, reply) => reply.header('Cache-Control', 'no-cache').sendFile('terms.html'));

  const opts = { ctx };
  await app.register(authRoutes, opts);
  await app.register(coreRoutes, opts);
  await app.register(memberRoutes, opts);
  await app.register(taskRoutes, opts);
  await app.register(calendarRoutes, opts);
  await app.register(aiRoutes, opts);
  await app.register(pushRoutes, opts);
  await app.register(eventRoutes, opts);

  app.addHook('onClose', async () => ctx.bus.close());
  return app;
}
