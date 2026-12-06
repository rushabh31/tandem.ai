import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { nextDueDate, normalizeRRule, defaultWeeklyRule } from '../src/lib/recurrence.js';
import { encrypt, decrypt } from '../src/lib/crypto.js';
import { googleEventId, newId } from '../src/ids.js';
import { backoffMs } from '../src/sync/outbox.js';
import { parseAllowlist, loadConfig } from '../src/config.js';
import { localToInstant, instantToLocal, inLocalRange } from '../src/lib/time.js';
import { openDb } from '../src/db/index.js';
import { audienceLabel, uniqueInitial } from '../src/domain/members.js';
import { backupDb } from '../src/jobs/backup.js';

const serverRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

test('recurrence: schedule, past-due catch-up, after_done, monthly', () => {
  assert.equal(nextDueDate({ rrule: 'FREQ=WEEKLY;BYDAY=MO', mode: 'schedule', dueDate: '2026-12-07', completedOn: '2026-12-07', today: '2026-12-07' }), '2026-12-14');
  assert.equal(nextDueDate({ rrule: 'FREQ=WEEKLY;BYDAY=MO', mode: 'schedule', dueDate: '2026-11-02', completedOn: '2026-12-07', today: '2026-12-07' }), '2026-12-07');
  assert.equal(nextDueDate({ rrule: 'FREQ=MONTHLY;INTERVAL=3', mode: 'after_done', dueDate: '2026-09-01', completedOn: '2026-12-07', today: '2026-12-07' }), '2027-03-07');
  assert.equal(nextDueDate({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=1', mode: 'schedule', dueDate: '2026-12-01', completedOn: '2026-12-01', today: '2026-12-01' }), '2027-01-01');
  // across the US DST change the date never shifts
  assert.equal(nextDueDate({ rrule: 'FREQ=WEEKLY;BYDAY=SU', mode: 'schedule', dueDate: '2027-03-07', completedOn: '2027-03-07', today: '2027-03-07' }), '2027-03-14');
  assert.equal(normalizeRRule('RRULE:freq=weekly;byday=tu'), 'FREQ=WEEKLY;BYDAY=TU');
  assert.throws(() => normalizeRRule('DTSTART:20260101T000000Z\nFREQ=DAILY'));
  assert.throws(() => normalizeRRule('hello'));
  assert.equal(defaultWeeklyRule('2026-12-09'), 'FREQ=WEEKLY;BYDAY=WE');
});

test('time: household-zone conversions across DST', () => {
  assert.equal(localToInstant('2026-12-08', '09:30', 'America/New_York'), '2026-12-08T14:30:00Z');
  assert.equal(localToInstant('2027-07-08', '09:30', 'America/New_York'), '2027-07-08T13:30:00Z');
  assert.deepEqual(instantToLocal('2026-12-09T23:00:00Z', 'America/New_York'), { date: '2026-12-09', time: '18:00' });
  assert.equal(inLocalRange('23:00', '21:30', '07:00'), true);
  assert.equal(inLocalRange('06:59', '21:30', '07:00'), true);
  assert.equal(inLocalRange('12:00', '21:30', '07:00'), false);
});

test('crypto: AES-256-GCM token encryption with associated data', () => {
  const key = randomBytes(32);
  const ct = encrypt(key, 'refresh-token-value', 'acct_1');
  assert.match(ct, /^v1:[^:]+:[^:]+:[^:]+$/);
  assert.equal(decrypt(key, ct, 'acct_1'), 'refresh-token-value');
  assert.throws(() => decrypt(key, ct, 'acct_2'), 'bound to its account');
  assert.throws(() => decrypt(randomBytes(32), ct, 'acct_1'));
});

test('ids and Google event ids', () => {
  const a = newId('t');
  assert.match(a, /^t_[0-9a-z]{26}$/);
  assert.notEqual(newId('t'), newId('t'));
  const g = googleEventId('cl_01abcdefghjkmnpqrstvwxyz0');
  assert.match(g, /^td[0-9a-v]+$/); // Google allows base32hex characters only
  assert.ok(g.length >= 5 && g.length <= 1024);
});

test('outbox backoff grows with jitter', () => {
  const mid = () => 0.5;
  assert.equal(backoffMs(1, mid), 30e3);
  assert.equal(backoffMs(2, mid), 120e3);
  assert.equal(backoffMs(5, mid), 6 * 3600e3);
  assert.equal(backoffMs(9, mid), 6 * 3600e3);
  assert.ok(backoffMs(1, () => 0) >= 27e3 && backoffMs(1, () => 1) <= 33e3);
});

test('config: allowlist parsing and production defaults', () => {
  assert.deepEqual(parseAllowlist('google:A@example.com, microsoft:b@example.org'), [
    { slot: 1, provider: 'google', email: 'a@example.com' },
    { slot: 2, provider: 'microsoft', email: 'b@example.org' },
  ]);
  assert.throws(() => parseAllowlist('github:a@example.com'));
  const c = loadConfig({ NODE_ENV: 'production', AUTH_DEV_LOGIN: '1', PUBLIC_URL: 'https://tandem.example.com/' });
  assert.equal(c.devLogin, false, 'dev login can never be on in production');
  assert.equal(c.dataDir, '/data');
  assert.equal(c.secureCookies, true);
  assert.equal(c.publicOrigin, 'https://tandem.example.com');
});

test('migrations apply once and are recorded', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tandem-db-'));
  const path = join(dir, 't.db');
  const db = await openDb(path);
  const n = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n;
  assert.equal(n, 2);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
  db.close();
  const again = await openDb(path);
  assert.equal(again.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n, n);
  // backups keep the newest N
  const bdir = join(dir, 'backups');
  for (let i = 0; i < 4; i++) await backupDb(again, bdir, { name: `tandem-2026-12-0${i + 1}.db`, keep: 3 });
  assert.equal(readdirSync(bdir).filter((f) => f.startsWith('tandem-')).length, 3);
  again.close();
});

test('init-secrets creates files 0400 once, never overwrites and never prints values', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tandem-secrets-'));
  const out1 = execFileSync(process.execPath, [join(serverRoot, 'scripts/init-secrets.mjs'), dir], { encoding: 'utf8' });
  const names = ['session_secret', 'token_enc_key', 'vapid_private', 'vapid_public'];
  for (const n of names) {
    const st = statSync(join(dir, n));
    assert.equal(st.mode & 0o777, 0o400, n);
    assert.ok(!out1.includes(readFileSync(join(dir, n), 'utf8').trim()), 'value not printed');
  }
  assert.equal(Buffer.from(readFileSync(join(dir, 'token_enc_key'), 'utf8').trim(), 'base64').length, 32);
  assert.equal(Buffer.from(readFileSync(join(dir, 'vapid_public'), 'utf8').trim(), 'base64url').length, 65);
  const before = readFileSync(join(dir, 'session_secret'), 'utf8');
  const out2 = execFileSync(process.execPath, [join(serverRoot, 'scripts/init-secrets.mjs'), dir], { encoding: 'utf8' });
  assert.match(out2, /Nothing to do/);
  assert.equal(readFileSync(join(dir, 'session_secret'), 'utf8'), before);
});

test('config: up to twelve members, names from MEMBERn_NAME or the email, demo entries without an allowlist', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => `google:person${i + 1}@example.com`).join(',');
  const c = loadConfig({ ALLOWED_MEMBERS: twelve, MEMBER3_NAME: 'Jordan', MEMBER3_INITIAL: 'jo' });
  assert.equal(c.members.length, 12);
  assert.deepEqual(c.members[0], { slot: 1, name: 'Alex', initial: null, provider: 'google', email: 'person1@example.com' });
  assert.equal(c.members[2].name, 'Jordan');
  assert.equal(c.members[2].initial, 'jo');
  assert.equal(c.members[3].name, 'Person', 'from the email local part up to the first non-letter');
  assert.equal(c.membersOverflow, 0);
  const over = loadConfig({ ALLOWED_MEMBERS: `${twelve},google:extra@example.com` });
  assert.equal(over.members.length, 12);
  assert.equal(over.membersOverflow, 1);
  const demo = loadConfig({});
  assert.deepEqual(demo.members.map((m) => [m.slot, m.name, m.provider, m.email]), [[1, 'Alex', null, null], [2, 'Sam', null, null]]);
  assert.equal(loadConfig({ ALLOWED_MEMBERS: 'microsoft:riley.stone@example.com' }).members.length, 1);
  assert.equal(loadConfig({ ALLOWED_MEMBERS: 'google:a@example.com,google:riley.stone@example.com' }).members[1].name, 'Sam');
  assert.equal(loadConfig({ ALLOWED_MEMBERS: 'google:a@example.com,google:b@example.com,google:riley.stone@example.com' }).members[2].name, 'Riley');
});

test('audienceLabel and unique initials', () => {
  assert.equal(audienceLabel([], true), 'anyone');
  assert.equal(audienceLabel(['Alex', 'Sam'], false), 'Alex or Sam');
  assert.equal(audienceLabel(['Alex', 'Sam', 'Jordan'], false), 'Alex, Sam or Jordan');
  assert.equal(audienceLabel(['Alex', 'Sam', 'Jordan', 'Riley'], false), 'Alex, Sam or 2 others');
  assert.equal(uniqueInitial('Sara', ['S']), 'Sa');
  assert.equal(uniqueInitial('Sam Lee', ['S', 'Sa']), 'SL');
  assert.equal(uniqueInitial('Sam', ['S', 'Sa']), 'S2');
  assert.equal(uniqueInitial('jordan', []), 'J');
});
