// Runtime configuration, read once from the environment. Secrets never live here: see secrets.js.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const bool = (v, d = false) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));
const num = (v, d) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

export const MAX_MEMBERS = 12;

/**
 * Parse ALLOWED_MEMBERS=google:alex@example.com,microsoft:sam@example.com into ordered entries. Entry i carries slot i+1, which is used
 * only to adopt the existing member rows of a v1 database (see domain/members.js syncMembersFromEnv).
 */
export function parseAllowlist(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s, i) => {
      const at = s.indexOf(':');
      if (at < 0) throw new Error(`ALLOWED_MEMBERS entry ${i + 1} must look like provider:email`);
      const provider = s.slice(0, at).trim().toLowerCase();
      const email = s.slice(at + 1).trim().toLowerCase();
      if (!['google', 'microsoft'].includes(provider)) throw new Error(`ALLOWED_MEMBERS entry ${i + 1}: unknown provider "${provider}"`);
      if (!email.includes('@')) throw new Error(`ALLOWED_MEMBERS entry ${i + 1}: not an email address`);
      return { slot: i + 1, provider, email };
    });
}

/** Default name for a person first created from an env entry: the email's local part up to the first non-letter. */
function nameFromEmail(email) {
  const m = /^[a-z]+/i.exec(String(email || '').split('@')[0]);
  if (!m) return null;
  return m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase();
}

/**
 * One entry per allowlist entry (at most 12), or two demo entries with no identity when the allowlist is empty
 * (dev login and tests). MEMBERn_NAME and MEMBERn_INITIAL are used only when a member is first created.
 */
function memberEntries(env, allowlist) {
  const defaultNames = ['Alex', 'Sam'];
  const count = Math.min(allowlist.length || 2, MAX_MEMBERS);
  const out = [];
  for (let i = 1; i <= count; i++) {
    const entry = allowlist[i - 1] || null;
    const name = String(env[`MEMBER${i}_NAME`] || defaultNames[i - 1] || nameFromEmail(entry?.email) || `Member ${i}`).trim().slice(0, 40);
    const initial = env[`MEMBER${i}_INITIAL`] ? String(env[`MEMBER${i}_INITIAL`]).trim().slice(0, 2) || null : null;
    out.push({ slot: i, name, initial, provider: entry?.provider || null, email: entry?.email || null });
  }
  return out;
}

function findWebDir(env) {
  if (env.WEB_DIR) return resolve(env.WEB_DIR);
  for (const c of [join(serverRoot, 'web'), join(serverRoot, '..', 'web')]) if (existsSync(join(c, 'index.html'))) return c;
  return join(serverRoot, '..', 'web');
}

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  // PUBLIC_URL (APP_URL is accepted as an alias).
  const publicUrl = (env.PUBLIC_URL || env.APP_URL || `http://localhost:${num(env.PORT, 8080)}`).replace(/\/+$/, '');
  const allowlist = parseAllowlist(env.ALLOWED_MEMBERS);
  const members = memberEntries(env, allowlist);
  const dataDir = resolve(env.DATA_DIR || (production ? '/data' : join(serverRoot, 'data')));
  return {
    env: nodeEnv,
    production,
    port: num(env.PORT, 8080),
    host: env.HOST || '0.0.0.0',
    publicUrl,
    publicOrigin: new URL(publicUrl).origin,
    secureCookies: publicUrl.startsWith('https://'),
    dataDir,
    dbPath: env.DB_PATH || join(dataDir, 'tandem.db'),
    backupDir: join(dataDir, 'backups'),
    secretsDir: resolve(env.SECRETS_DIR || '/secrets'),
    webDir: findWebDir(env),
    tz: env.TZ_HOME || 'UTC',
    allowlist,
    members,
    membersOverflow: Math.max(0, allowlist.length - MAX_MEMBERS),
    devLogin: bool(env.AUTH_DEV_LOGIN) && !production,
    google: { clientId: env.GOOGLE_CLIENT_ID || '', clientSecret: env.GOOGLE_CLIENT_SECRET || '' },
    microsoft: { clientId: env.MS_CLIENT_ID || '', clientSecret: env.MS_CLIENT_SECRET || '' },
    calendarProvider: (env.CALENDAR_PROVIDER || 'live').toLowerCase() === 'fake' ? 'fake' : 'live',
    ai: {
      apiKey: env.ANTHROPIC_API_KEY || '',
      modelFast: env.AI_MODEL_FAST || 'claude-haiku-5-5',
      modelSmart: env.AI_MODEL_SMART || 'claude-sonnet-5-5',
      monthlyBudgetUsd: num(env.AI_MONTHLY_BUDGET_USD, 10),
    },
    vapidSubject: env.VAPID_SUBJECT || 'mailto:owner@example.invalid',
    logLevel: env.LOG_LEVEL || (production ? 'info' : 'debug'),
    scheduler: bool(env.SCHEDULER, true),
    rateLimit: { auth: num(env.RATE_LIMIT_AUTH, 10), api: num(env.RATE_LIMIT_API, 300) },
  };
}
