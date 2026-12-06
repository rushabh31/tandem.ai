// Members are seeded from env (MEMBERn_NAME); allowlist entry n binds to member slot n.
import { newId } from '../ids.js';

const LABELS = { google: 'Google Calendar', microsoft: 'Outlook' };

export function seedMembers(db, config, clock) {
  const find = db.prepare('SELECT * FROM members WHERE slot = ?');
  const insert = db.prepare('INSERT INTO members (id, slot, display_name, initial, nickname_json, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const update = db.prepare('UPDATE members SET display_name = ?, initial = ? WHERE id = ?');
  db.transaction(() => {
    for (const m of config.members) {
      const row = find.get(m.slot);
      if (!row) insert.run(newId('m'), m.slot, m.name, m.initial, JSON.stringify([m.name.toLowerCase(), m.initial.toLowerCase()]), clock.now().toISOString());
      else if (row.display_name !== m.name || row.initial !== m.initial) update.run(m.name, m.initial, row.id);
    }
  })();
}

export function createMembers(ctx) {
  const { db, config } = ctx;
  const all = db.prepare('SELECT * FROM members ORDER BY slot');
  const byId = db.prepare('SELECT * FROM members WHERE id = ?');
  const bySlot = db.prepare('SELECT * FROM members WHERE slot = ?');

  const api = {
    list: () => all.all(),
    get: (id) => (id ? byId.get(id) : undefined),
    bySlot: (slot) => bySlot.get(slot),
    name: (id) => (id ? byId.get(id)?.display_name : null) || 'Someone',
    allowEntry: (slot) => config.allowlist.find((e) => e.slot === slot) || null,

    /** API.md Member object. */
    serialize(row, meId) {
      const acct = ctx.accounts.forMember(row.id);
      const entry = api.allowEntry(row.slot);
      const provider = acct ? acct.provider : null;
      const status = !acct ? 'none' : acct.status === 'ok' ? 'ok' : acct.status === 'needs_reauth' ? 'needs_reauth' : 'none';
      return {
        id: row.id,
        name: row.display_name,
        initial: row.initial,
        slot: row.slot,
        isMe: row.id === meId,
        provider: provider || entry?.provider || 'dev',
        calendar: {
          status,
          provider: status === 'none' ? null : provider,
          label: status === 'none' ? null : LABELS[provider],
          calendarName: 'Household',
        },
      };
    },
  };
  return api;
}

export const providerLabel = (p) => LABELS[p] || 'calendar';
