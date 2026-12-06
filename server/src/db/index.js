// SQLite access: open with the right pragmas and apply numbered migrations (db/migrations/NNN_name.sql) in order.
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export function listMigrations(dir = MIGRATIONS_DIR) {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: parseInt(f.slice(0, 3), 10), name: f, sql: readFileSync(join(dir, f), 'utf8') }));
}

/**
 * Open the database. path ':memory:' gives a throwaway DB for tests.
 * onBeforeMigrate(db, pending) runs before pending migrations on an existing DB (used for the pre-migration backup).
 */
export async function openDb(path, { onBeforeMigrate, log } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const existed = path !== ':memory:' && existsSync(path);
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  const pending = listMigrations().filter((m) => !applied.has(m.version));
  if (pending.length && existed && applied.size && onBeforeMigrate) await onBeforeMigrate(db, pending);
  for (const m of pending) {
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(m.version, m.name, new Date().toISOString());
    })();
    if (log) log.info({ migration: m.name }, 'applied migration');
  }
  return db;
}
