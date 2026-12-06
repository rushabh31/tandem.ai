// Secrets come from files in SECRETS_DIR (created by scripts/init-secrets.mjs). Values are never logged.
// Outside production, missing files are replaced by ephemeral ones in a temp dir so dev and tests just work.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';

let ephemeral = null;

function generateEphemeral() {
  if (ephemeral) return ephemeral;
  const dir = mkdtempSync(join(tmpdir(), 'tandem-secrets-'));
  const v = generateVAPIDKeys();
  const files = {
    session_secret: randomBytes(48).toString('base64'),
    token_enc_key: randomBytes(32).toString('base64'),
    vapid_private: v.privateKey,
    vapid_public: v.publicKey,
  };
  for (const [k, val] of Object.entries(files)) writeFileSync(join(dir, k), val, { mode: 0o400 });
  ephemeral = dir;
  return dir;
}

function readOne(dir, name) {
  const p = join(dir, name);
  return existsSync(p) ? readFileSync(p, 'utf8').trim() : null;
}

export function loadSecrets(config) {
  const required = ['session_secret', 'token_enc_key', 'vapid_private', 'vapid_public'];
  let dir = config.secretsDir;
  const missing = required.filter((n) => !readOne(dir, n));
  if (missing.length) {
    if (config.production) throw new Error(`Missing secret files in ${dir}: ${missing.join(', ')}. Run scripts/init-secrets.mjs.`);
    dir = generateEphemeral();
  }
  const tokenKey = Buffer.from(readOne(dir, 'token_enc_key'), 'base64');
  if (tokenKey.length !== 32) throw new Error('token_enc_key must be 32 bytes, base64 encoded');
  return {
    sessionSecret: readOne(dir, 'session_secret'),
    tokenKey,
    vapidPrivate: readOne(dir, 'vapid_private'),
    vapidPublic: readOne(dir, 'vapid_public'),
    // Optional: the Anthropic key may come from env (preferred) or from a file next to the others.
    anthropicApiKey: config.ai.apiKey || readOne(config.secretsDir, 'anthropic_api_key') || '',
    ephemeral: dir !== config.secretsDir,
  };
}
