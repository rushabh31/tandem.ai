#!/usr/bin/env node
// Creates the secret files Tandem needs, once. Never overwrites an existing file and never prints a value.
// Usage: node scripts/init-secrets.mjs [dir]   (default: $SECRETS_DIR or /secrets)
import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.argv[2] || process.env.SECRETS_DIR || '/secrets');
mkdirSync(dir, { recursive: true, mode: 0o700 });

// VAPID keys are a P-256 key pair: public = uncompressed point, private = 32-byte scalar, both base64url.
let vapid = null;
function vapidKeys() {
  if (!vapid) {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    vapid = { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: ecdh.getPrivateKey().toString('base64url') };
  }
  return vapid;
}

const files = {
  session_secret: () => randomBytes(48).toString('base64'),
  token_enc_key: () => randomBytes(32).toString('base64'),
  vapid_private: () => vapidKeys().privateKey,
  vapid_public: () => vapidKeys().publicKey,
};

// The VAPID pair must stay together: if only one half exists, refuse rather than create a mismatched pair.
const hasPriv = existsSync(join(dir, 'vapid_private'));
const hasPub = existsSync(join(dir, 'vapid_public'));
if (hasPriv !== hasPub) {
  console.error(`Only one of vapid_private / vapid_public exists in ${dir}. Remove it to regenerate the pair.`);
  process.exit(1);
}

let created = 0;
for (const [name, make] of Object.entries(files)) {
  const path = join(dir, name);
  if (existsSync(path)) {
    console.log(`kept     ${name}`);
    continue;
  }
  writeFileSync(path, make() + '\n', { mode: 0o400, flag: 'wx' });
  console.log(`created  ${name}`);
  created++;
}
console.log(created ? `Done: ${created} file(s) created in ${dir}.` : `Nothing to do: all secrets already exist in ${dir}.`);
