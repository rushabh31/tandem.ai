// SQLite online backups to DATA_DIR/backups, verified with integrity_check, newest 14 kept.
import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

export async function backupDb(db, dir, { name, keep = 14, prefix = 'tandem-' } = {}) {
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const file = join(dir, name || `${prefix}${stamp}.db`);
  await db.backup(file);
  // Make the copy a single self-contained file (no -wal/-shm sidecars), then verify it.
  const check = new Database(file);
  try {
    check.pragma('journal_mode = DELETE');
    const r = check.pragma('integrity_check', { simple: true });
    if (r !== 'ok') throw new Error(`backup integrity check failed: ${r}`);
  } finally {
    check.close();
  }
  const old = readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.db')).sort().reverse().slice(keep);
  for (const f of old) unlinkSync(join(dir, f));
  return file;
}
