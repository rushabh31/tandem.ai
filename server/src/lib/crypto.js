// Small crypto helpers: token encryption at rest, hashing, random ids, signed cookie values.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** AES-256-GCM with a random 12-byte nonce. Format: v1:<nonce_b64>:<ct_b64>:<tag_b64>. AAD binds the value to its row. */
export function encrypt(key, plaintext, aad = '') {
  if (plaintext == null) return null;
  const nonce = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(Buffer.from(String(aad)));
  const ct = Buffer.concat([c.update(String(plaintext), 'utf8'), c.final()]);
  return ['v1', nonce.toString('base64'), ct.toString('base64'), c.getAuthTag().toString('base64')].join(':');
}

export function decrypt(key, blob, aad = '') {
  if (blob == null) return null;
  const [v, n, ct, tag] = String(blob).split(':');
  if (v !== 'v1' || !n || ct == null || !tag) throw new Error('Unknown ciphertext format');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(n, 'base64'));
  d.setAAD(Buffer.from(String(aad)));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** value.signature, HMAC-SHA256 with the session secret. */
export function sign(secret, value) {
  const mac = createHmac('sha256', secret).update(value).digest('base64url');
  return `${value}.${mac}`;
}

export function unsign(secret, signed) {
  if (typeof signed !== 'string') return null;
  const i = signed.lastIndexOf('.');
  if (i < 1) return null;
  const value = signed.slice(0, i);
  const want = Buffer.from(createHmac('sha256', secret).update(value).digest('base64url'));
  const got = Buffer.from(signed.slice(i + 1));
  return want.length === got.length && timingSafeEqual(want, got) ? value : null;
}

/** PKCE S256 challenge for a verifier. */
export const pkceChallenge = (verifier) => createHash('sha256').update(verifier).digest('base64url');
