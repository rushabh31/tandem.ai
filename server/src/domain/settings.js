// Settings: five per member (notifications, digest), the rest household-wide.
export const MEMBER_DEFAULTS = { notifyAssigned: true, notifyDue: true, notifyPartnerDone: false, digest: true, digestTime: '07:30' };
export const HOUSEHOLD_DEFAULTS = {
  aiEnabled: true,
  awakeStart: '07:00',
  awakeEnd: '21:30',
  quietStart: '21:30',
  quietEnd: '07:00',
  reminderMinutes: 30,
  relyOnCalendarReminder: true,
};

export function createSettings(ctx) {
  const { db } = ctx;
  const read = db.prepare('SELECT key, value_json FROM settings WHERE scope = ?');
  const write = db.prepare('INSERT INTO settings (scope, key, value_json) VALUES (?, ?, ?) ON CONFLICT(scope, key) DO UPDATE SET value_json = excluded.value_json');
  const load = (scope, defaults) => {
    const out = { ...defaults };
    for (const r of read.all(scope)) if (r.key in defaults) out[r.key] = JSON.parse(r.value_json);
    return out;
  };
  const api = {
    member: (memberId) => load(memberId, MEMBER_DEFAULTS),
    household: () => load('household', HOUSEHOLD_DEFAULTS),
    /** The Settings object of API.md for one member. */
    forMember(memberId) {
      return { ...api.member(memberId), aiEnabled: api.household().aiEnabled };
    },
    update(memberId, patch) {
      db.transaction(() => {
        for (const [k, v] of Object.entries(patch)) {
          if (k in MEMBER_DEFAULTS) write.run(memberId, k, JSON.stringify(v));
          else if (k in HOUSEHOLD_DEFAULTS) write.run('household', k, JSON.stringify(v));
        }
      })();
      return api.forMember(memberId);
    },
  };
  return api;
}
