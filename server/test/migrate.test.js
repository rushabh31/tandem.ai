// Upgrading a v1 (two-person) database to v2 must keep every row and every sign-in working, with the same .env.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { listMigrations, openDb } from '../src/db/index.js';
import { loadConfig } from '../src/config.js';
import { syncMembersFromEnv } from '../src/domain/members.js';
import { fakeClock } from '../src/clock.js';
import { sha256 } from '../src/lib/crypto.js';
import { NOW, setup, client } from './helpers.js';

const TS = '2026-11-01T10:00:00.000Z';
const ENV2 = {
  ALLOWED_MEMBERS: 'google:alex@example.com,microsoft:sam@example.com',
  MEMBER1_NAME: 'Alex',
  MEMBER2_NAME: 'Sam',
};
const ids = { alex: 'm_01alex000000000000000000000', sam: 'm_01sam0000000000000000000000' };

/** A database exactly as a v1 install leaves it: only 001 applied, two members, accounts, tasks, series, links. */
function buildV1(path) {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const [m1] = listMigrations();
  assert.equal(m1.version, 1);
  db.exec(m1.sql);
  db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(1, m1.name, TS);
  const ins = (sql, ...a) => db.prepare(sql).run(...a);
  ins('INSERT INTO members (id, slot, display_name, initial, nickname_json, created_at) VALUES (?, 1, ?, ?, ?, ?)', ids.alex, 'Alex', 'A', '["alex","a"]', TS);
  ins('INSERT INTO members (id, slot, display_name, initial, nickname_json, created_at) VALUES (?, 2, ?, ?, ?, ?)', ids.sam, 'Sam', 'S', '["sam","s"]', TS);
  ins(`INSERT INTO accounts (id, member_id, provider, provider_sub, email, status, household_calendar_id, sync_cursor, created_at, updated_at)
    VALUES ('acct_01a', ?, 'google', 'g-1', 'alex@example.com', 'ok', 'cal-household-1', 'cursor-1', ?, ?)`, ids.alex, TS, TS);
  ins(`INSERT INTO accounts (id, member_id, provider, provider_sub, email, status, household_calendar_id, created_at, updated_at)
    VALUES ('acct_01s', ?, 'microsoft', 'ms-2', 'sam@example.com', 'ok', 'cal-household-2', ?, ?)`, ids.sam, TS, TS);
  ins("INSERT INTO oauth_tokens (account_id, refresh_token_enc, updated_at) VALUES ('acct_01a', 'v1:aa:bb:cc', ?)", TS);
  ins("INSERT INTO sessions (id_hash, member_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, '2027-05-01T00:00:00.000Z', ?)", sha256('old-session-token'), ids.alex, TS, TS);
  ins(`INSERT INTO series (id, rrule, mode, rotation, rotation_members_json, created_at, updated_at)
    VALUES ('r_01turns', 'FREQ=WEEKLY;BYDAY=MO', 'schedule', 'alternate', ?, ?, ?)`, JSON.stringify([ids.alex, ids.sam]), TS, TS);
  ins(`INSERT INTO series (id, rrule, mode, rotation, rotation_members_json, created_at, updated_at)
    VALUES ('r_01plain', 'FREQ=DAILY', 'schedule', 'none', ?, ?, ?)`, JSON.stringify([ids.alex, ids.sam]), TS, TS);
  const task = (id, who, assignee, series, due) => ins(`INSERT INTO tasks (id, series_id, title, who, assignee_id, due_date, calendar_on, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`, id, series, `Task ${id}`, who, assignee, due, ids.alex, TS, TS);
  task('t_01member', 'member', ids.sam, null, '2026-12-08');
  task('t_01either', 'either', null, null, '2026-12-09');
  task('t_01turns', 'turns', ids.alex, 'r_01turns', '2026-12-07');
  task('t_01plain', 'member', ids.alex, 'r_01plain', '2026-12-07');
  ins("INSERT INTO subtasks (id, task_id, title, created_at) VALUES ('s_01', 't_01member', 'Step', ?)", TS);
  ins("INSERT INTO activity (id, task_id, actor_member_id, kind, created_at) VALUES ('a_01', 't_01member', ?, 'created', ?)", ids.alex, TS);
  ins(`INSERT INTO calendar_links (id, task_id, account_id, calendar_id, event_id, status, last_pushed_hash, created_at, updated_at)
    VALUES ('cl_01', 't_01member', 'acct_01s', 'cal-household-2', 'ev-1', 'linked', 'hash-1', ?, ?)`, TS, TS);
  ins("INSERT INTO settings (scope, key, value_json) VALUES (?, 'notifyPartnerDone', 'true')", ids.sam);
  db.close();
}

const dump = (db, table, order = 'rowid') => db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
const V1_TASK_COLUMNS = ['id', 'series_id', 'title', 'notes', 'who', 'assignee_id', 'due_date', 'due_time', 'duration_min', 'calendar_on', 'status',
  'completed_at', 'completed_by', 'next_task_id', 'created_by', 'created_at', 'updated_at', 'rev', 'deleted_at'];
const pick = (row, cols) => Object.fromEntries(cols.map((c) => [c, row[c]]));

async function upgraded() {
  const dir = mkdtempSync(join(tmpdir(), 'tandem-upgrade-'));
  const path = join(dir, 'tandem.db');
  buildV1(path);
  const before = new Database(path, { readonly: true });
  const snap = {};
  for (const t of ['accounts', 'oauth_tokens', 'sessions', 'subtasks', 'activity', 'calendar_links', 'settings']) snap[t] = dump(before, t);
  snap.tasks = dump(before, 'tasks', 'id');
  snap.members = dump(before, 'members', 'slot');
  before.close();
  let backedUp = 0;
  const db = await openDb(path, { onBeforeMigrate: () => { backedUp++; } });
  return { db, path, snap, backedUp };
}

test('upgrade in place: a v1 two-person database keeps every row and binds env entries by slot', async () => {
  const { db, snap, backedUp } = await upgraded();
  assert.equal(backedUp, 1, 'the pre-migration backup hook ran');
  assert.deepEqual(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version), [1, 2]);

  // Straight after the SQL: roles and colours, nothing adopted yet.
  let members = dump(db, 'members', 'slot');
  assert.deepEqual(members.map((m) => [m.role, m.color, m.email]), [['admin', 1, null], ['admin', 2, null]]);

  syncMembersFromEnv(db, loadConfig(ENV2), fakeClock(NOW));
  members = dump(db, 'members', 'slot');
  assert.deepEqual(members.map((m) => m.id), [ids.alex, ids.sam]);
  assert.deepEqual(members.map((m) => [m.display_name, m.initial, m.nickname_json]), snap.members.map((m) => [m.display_name, m.initial, m.nickname_json]));
  assert.deepEqual(members.map((m) => [m.provider, m.email, m.role, m.color, m.removed_at]), [
    ['google', 'alex@example.com', 'admin', 1, null],
    ['microsoft', 'sam@example.com', 'admin', 2, null],
  ]);

  for (const t of ['accounts', 'oauth_tokens', 'sessions', 'subtasks', 'activity', 'calendar_links', 'settings']) {
    assert.deepEqual(dump(db, t), snap[t], `${t} unchanged row for row`);
  }
  const tasks = dump(db, 'tasks', 'id');
  assert.deepEqual(tasks.map((r) => pick(r, V1_TASK_COLUMNS)), snap.tasks.map((r) => pick(r, V1_TASK_COLUMNS)), 'tasks unchanged');
  assert.ok(tasks.every((r) => r.pool_json === '[]'), 'every task is open to the whole household as before');
  const series = Object.fromEntries(dump(db, 'series').map((s) => [s.id, s]));
  assert.equal(series.r_01turns.rotation_members_json, JSON.stringify([ids.alex, ids.sam]));
  assert.equal(series.r_01turns.rotation, 'alternate');
  assert.equal(series.r_01plain.rotation_members_json, '[]');
  db.close();
});

test('after the upgrade the app runs on the same env: old session, calendars and the rota still work', async () => {
  const { db } = await upgraded();
  const h = await setup({ db, env: { ...ENV2, AUTH_DEV_LOGIN: '0' } });
  const alex = client(h.app, 'tandem_sid=old-session-token');
  const me = await alex.get('/api/me');
  assert.equal(me.status, 200, 'nobody is signed out');
  assert.equal(me.body.me.id, ids.alex);
  assert.deepEqual(me.body.members.map((m) => [m.name, m.color, m.role, m.status, m.calendar.status]), [
    ['Alex', 1, 'admin', 'active', 'ok'],
    ['Sam', 2, 'admin', 'active', 'ok'],
  ]);
  const tasks = Object.fromEntries((await alex.get('/api/tasks')).body.tasks.map((t) => [t.id, t]));
  assert.deepEqual(tasks.t_01turns.memberIds, [ids.alex, ids.sam]);
  assert.equal(tasks.t_01either.memberIds, null);
  assert.equal(tasks.t_01member.memberIds, null);
  const done = await alex.post('/api/tasks/t_01turns/complete');
  assert.equal(done.body.next.assigneeId, ids.sam, 'the rota still alternates');
  const plain = await alex.post('/api/tasks/t_01plain/complete');
  assert.equal(plain.body.next.assigneeId, ids.alex);
  assert.equal(plain.body.next.who, 'member');
  // the anyone event gets its new title on the next sync
  assert.equal(h.ctx.tasks.audienceLabelFor(h.ctx.tasks.getRaw('t_01either')), 'anyone');
  await h.close();
});

test('the reconcile is idempotent; a third entry adds a third member; swapped entries do not swap identities', async () => {
  const { db } = await upgraded();
  const clock = fakeClock(NOW);
  syncMembersFromEnv(db, loadConfig(ENV2), clock);
  const once = dump(db, 'members', 'slot');
  syncMembersFromEnv(db, loadConfig(ENV2), clock);
  assert.deepEqual(dump(db, 'members', 'slot'), once, 'second run changes nothing');

  syncMembersFromEnv(db, loadConfig({ ALLOWED_MEMBERS: 'microsoft:sam@example.com,google:alex@example.com' }), clock);
  assert.deepEqual(dump(db, 'members', 'slot'), once, 'rows are matched by identity once adopted');

  syncMembersFromEnv(db, loadConfig({ ...ENV2, ALLOWED_MEMBERS: `${ENV2.ALLOWED_MEMBERS},google:jordan.lee@example.com` }), clock);
  const third = dump(db, 'members', 'slot')[2];
  assert.equal(third.slot, 3);
  assert.equal(third.color, 3);
  assert.equal(third.role, 'admin');
  assert.equal(third.display_name, 'Jordan', 'name from the email local part');
  assert.equal(third.initial, 'J');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE member_id = ?').get(third.id).n, 0, 'invited: never signed in');
  db.close();
});

test('an entry whose identity belongs to a removed member is not re-created', async () => {
  const { db } = await upgraded();
  const clock = fakeClock(NOW);
  const env3 = { ...ENV2, ALLOWED_MEMBERS: `${ENV2.ALLOWED_MEMBERS},google:jordan@example.com` };
  syncMembersFromEnv(db, loadConfig(env3), clock);
  db.prepare("UPDATE members SET removed_at = ? WHERE email = 'jordan@example.com'").run(NOW);
  const warnings = [];
  syncMembersFromEnv(db, loadConfig(env3), clock, { warn: (m) => warnings.push(m), error() {} });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM members WHERE email = 'jordan@example.com'").get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members WHERE removed_at IS NULL').get().n, 2);
  assert.match(warnings[0], /removed in the app/);
  db.close();
});

test('fresh databases: no allowlist gives two demo members, one entry gives exactly one member', async () => {
  const clock = fakeClock(NOW);
  const empty = await openDb(':memory:');
  syncMembersFromEnv(empty, loadConfig({}), clock);
  assert.deepEqual(dump(empty, 'members', 'slot').map((m) => [m.slot, m.display_name, m.role, m.color, m.provider]), [
    [1, 'Alex', 'admin', 1, null],
    [2, 'Sam', 'admin', 2, null],
  ]);
  const one = await openDb(':memory:');
  syncMembersFromEnv(one, loadConfig({ ALLOWED_MEMBERS: 'google:alex@example.com' }), clock);
  assert.deepEqual(dump(one, 'members', 'slot').map((m) => [m.slot, m.display_name, m.email]), [[1, 'Alex', 'alex@example.com']]);
});
