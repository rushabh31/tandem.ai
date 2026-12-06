// Members live in the database, which decides who may sign in. ALLOWED_MEMBERS (env) only adds people at boot;
// admins add, edit and remove people in the app. Removing is a soft delete (removed_at), so history keeps names.
import { newId } from '../ids.js';
import { HttpError, badRequest, forbidden, notFound } from '../errors.js';
import { nowIso } from '../lib/time.js';
import { MAX_MEMBERS } from '../config.js';

const LABELS = { google: 'Google Calendar', microsoft: 'Outlook' };
export const COLORS = 12;

const conflict409 = (code, message) => new HttpError(409, code, message);

/** Shape number (1 circle, 2 rounded square, 3 hexagon, 4 leaf) for a colour 1..12. */
export const shapeOf = (color) => ((Number(color) - 1) % 4) + 1;

/** "anyone", "Alex or Sam", "Alex, Sam or Jordan", "Alex, Sam or 2 others". */
export function audienceLabel(names, isEveryone) {
  if (isEveryone || !names || !names.length) return 'anyone';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} or ${names[2]}`;
  return `${names[0]}, ${names[1]} or ${names.length - 2} others`;
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Initial as typed (1 or 2 characters), first letter upper-cased. */
function cleanInitial(v) {
  const s = String(v || '').trim().slice(0, 2);
  return s ? cap(s) : null;
}

/**
 * A 1 to 2 letter initial for a name that no other active member uses: "S", then "Sa", then first letter plus the
 * first letter of the last word, else first letter plus a digit.
 */
export function uniqueInitial(name, taken) {
  const used = new Set([...taken].map((t) => String(t).toLowerCase()));
  const clean = String(name || '').trim();
  const first = (clean.match(/\p{L}|\p{N}/u) || ['?'])[0].toUpperCase();
  const tries = [first];
  const letters = clean.replace(/[^\p{L}\p{N}]/gu, '');
  if (letters.length > 1) tries.push(first + letters[1].toLowerCase());
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const l = (words[words.length - 1].match(/\p{L}|\p{N}/u) || [''])[0];
    if (l) tries.push(first + l.toUpperCase());
  }
  for (let d = 2; d <= 9; d++) tries.push(first + d);
  return tries.find((t) => !used.has(t.toLowerCase())) || first;
}

const nicknames = (name, initial) => JSON.stringify([name.toLowerCase(), initial.toLowerCase()]);

/**
 * Boot reconcile: make sure every ALLOWED_MEMBERS entry has a member. Idempotent; never updates or removes anyone
 * except to adopt a v1 row (entry n binds once to the active row at slot n that has no identity yet).
 */
export function syncMembersFromEnv(db, config, clock, log) {
  const now = nowIso(clock);
  const q = {
    byIdentity: db.prepare('SELECT * FROM members WHERE provider = ? AND email = ? ORDER BY removed_at IS NULL DESC LIMIT 1'),
    activeAtSlot: db.prepare('SELECT * FROM members WHERE slot = ? AND removed_at IS NULL'),
    anyAtSlot: db.prepare('SELECT * FROM members WHERE slot = ?'),
    adopt: db.prepare('UPDATE members SET provider = ?, email = ? WHERE id = ?'),
    active: db.prepare('SELECT * FROM members WHERE removed_at IS NULL ORDER BY slot'),
    maxSlot: db.prepare('SELECT COALESCE(MAX(slot), 0) AS s FROM members'),
    insert: db.prepare(`INSERT INTO members (id, slot, display_name, initial, nickname_json, created_at, provider, email, color, role)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin')`),
  };
  if (config.membersOverflow) {
    log?.error?.({ ignored: config.membersOverflow }, `ALLOWED_MEMBERS lists more than ${MAX_MEMBERS} people; the extra entries are ignored`);
  }
  function insert(slot, e) {
    const active = q.active.all();
    const names = new Set(active.map((m) => m.display_name.toLowerCase()));
    let name = e.name;
    if (names.has(name.toLowerCase())) name = `${name} ${slot}`.slice(0, 40);
    const initial = e.initial ? cleanInitial(e.initial) : uniqueInitial(name, active.map((m) => m.initial));
    const usedColors = new Set(active.map((m) => m.color));
    let color = 1;
    while (usedColors.has(color) && color < COLORS) color++;
    q.insert.run(newId('m'), slot, name, initial, nicknames(name, initial), now, e.provider, e.email, color);
  }
  db.transaction(() => {
    for (const e of config.members) {
      if (e.provider && e.email) {
        const row = q.byIdentity.get(e.provider, e.email);
        if (row) {
          if (row.removed_at) log?.warn?.(`ALLOWED_MEMBERS lists ${e.provider}:${e.email}, who was removed in the app. Ignored.`);
          continue;
        }
        const legacy = q.activeAtSlot.get(e.slot);
        if (legacy && legacy.email == null) {
          q.adopt.run(e.provider, e.email, legacy.id);
        } else if (q.active.all().length < MAX_MEMBERS) {
          insert(q.maxSlot.get().s + 1, e);
        }
      } else if (!q.anyAtSlot.get(e.slot)) {
        insert(e.slot, e);
      }
    }
  })();
}

export function createMembers(ctx) {
  const { db, clock } = ctx;
  const q = {
    active: db.prepare('SELECT * FROM members WHERE removed_at IS NULL ORDER BY slot'),
    byId: db.prepare('SELECT * FROM members WHERE id = ?'),
    bySlot: db.prepare('SELECT * FROM members WHERE slot = ? AND removed_at IS NULL'),
    maxSlot: db.prepare('SELECT COALESCE(MAX(slot), 0) AS s FROM members'),
    hasAccount: db.prepare('SELECT 1 FROM accounts WHERE member_id = ? LIMIT 1'),
    insert: db.prepare(`INSERT INTO members (id, slot, display_name, initial, nickname_json, created_at, provider, email, color, role)
      VALUES (@id, @slot, @display_name, @initial, @nickname_json, @created_at, @provider, @email, @color, @role)`),
    save: db.prepare(`UPDATE members SET display_name = @display_name, initial = @initial, nickname_json = @nickname_json,
      provider = @provider, email = @email, color = @color, role = @role, removed_at = @removed_at WHERE id = @id`),
  };

  const active = () => q.active.all();
  const others = (id) => active().filter((m) => m.id !== id);

  function requireAdmin(actorId) {
    if (!api.isAdmin(actorId)) throw forbidden();
  }
  function cleanName(v) {
    const name = String(v || '').trim().replace(/\s+/g, ' ');
    if (!name || name.length > 40) throw badRequest('A name needs 1 to 40 characters');
    return name;
  }
  function checkName(name, exceptId) {
    if (others(exceptId).some((m) => m.display_name.toLowerCase() === name.toLowerCase())) {
      throw conflict409('name_taken', 'Someone in the household already has that name.');
    }
  }
  function checkColor(color, exceptId) {
    if (!Number.isInteger(color) || color < 1 || color > COLORS) throw badRequest('color must be 1 to 12');
    const owner = others(exceptId).find((m) => m.color === color);
    if (owner) throw conflict409('color_taken', `${owner.display_name} already has that look.`);
  }
  function freeColor(exceptId) {
    const used = new Set(others(exceptId).map((m) => m.color));
    for (let c = 1; c <= COLORS; c++) if (!used.has(c)) return c;
    return 1;
  }
  function cleanIdentity(provider, email) {
    if (!['google', 'microsoft'].includes(provider)) throw badRequest('provider must be google or microsoft');
    const e = String(email || '').trim().toLowerCase();
    if (!e.includes('@') || e.length > 254) throw badRequest('Not an email address');
    return e;
  }
  function checkIdentity(provider, email, exceptId) {
    if (others(exceptId).some((m) => m.provider === provider && m.email === email)) {
      throw conflict409('member_exists', 'That account is already in the household.');
    }
  }
  function lastAdmin(id) {
    const admins = active().filter((m) => m.role === 'admin');
    return admins.length === 1 && admins[0].id === id;
  }

  const api = {
    /** Active members, ordered by slot. */
    list: () => active(),
    /** The member if active, else undefined. */
    get(id) {
      if (!id) return undefined;
      const row = q.byId.get(id);
      return row && !row.removed_at ? row : undefined;
    },
    /** The row even if removed (names in history). */
    getAny: (id) => (id ? q.byId.get(id) : undefined),
    name: (id) => (id ? q.byId.get(id)?.display_name : null) || 'Someone',
    bySlot: (slot) => q.bySlot.get(slot),
    /** Active member with that provider and one of the emails. */
    byIdentity(provider, emails) {
      const set = new Set((emails || []).map((e) => String(e).toLowerCase()));
      return active().find((m) => m.provider === provider && m.email && set.has(m.email));
    },
    isAdmin: (id) => api.get(id)?.role === 'admin',
    /** invited until the member has signed in once (has any account row). */
    status: (id) => (q.hasAccount.get(id) ? 'active' : 'invited'),

    create(actorId, input) {
      requireAdmin(actorId);
      const name = cleanName(input.name);
      const provider = input.provider;
      const email = cleanIdentity(provider, input.email);
      let row;
      db.transaction(() => {
        if (active().length >= MAX_MEMBERS) throw conflict409('household_full', `A household has at most ${MAX_MEMBERS} people.`);
        checkIdentity(provider, email, null);
        checkName(name, null);
        const color = input.color != null ? input.color : freeColor(null);
        checkColor(color, null);
        const initial = cleanInitial(input.initial) || uniqueInitial(name, active().map((m) => m.initial));
        const id = newId('m');
        q.insert.run({
          id,
          slot: q.maxSlot.get().s + 1,
          display_name: name,
          initial,
          nickname_json: nicknames(name, initial),
          created_at: nowIso(clock),
          provider,
          email,
          color,
          role: input.role === 'admin' ? 'admin' : 'member',
        });
        row = q.byId.get(id);
      })();
      ctx.bus.publish({ type: 'me' });
      ctx.bus.publish({ type: 'toast', text: `${api.name(actorId)} added ${row.display_name} to the household` }, { exceptMember: actorId });
      return row;
    },

    update(actorId, id, patch) {
      const row = api.get(id);
      if (!row) throw notFound('Member not found');
      const admin = api.isAdmin(actorId);
      if (actorId !== id && !admin) throw forbidden();
      if (!admin && (patch.role !== undefined || patch.provider !== undefined || patch.email !== undefined)) throw forbidden();
      const next = { ...row };
      db.transaction(() => {
        if (patch.name !== undefined) {
          const name = cleanName(patch.name);
          checkName(name, id);
          if (name !== row.display_name && patch.initial === undefined) {
            next.initial = uniqueInitial(name, others(id).map((m) => m.initial));
          }
          next.display_name = name;
        }
        if (patch.initial !== undefined) next.initial = cleanInitial(patch.initial) || uniqueInitial(next.display_name, others(id).map((m) => m.initial));
        if (patch.color !== undefined) {
          checkColor(patch.color, id);
          next.color = patch.color;
        }
        if (patch.role !== undefined) {
          if (!['admin', 'member'].includes(patch.role)) throw badRequest('role must be admin or member');
          if (patch.role === 'member' && row.role === 'admin' && lastAdmin(id)) throw conflict409('last_admin', 'The household needs at least one admin.');
          next.role = patch.role;
        }
        if (patch.provider !== undefined || patch.email !== undefined) {
          if (api.status(id) !== 'invited') throw conflict409('already_signed_in', 'This person has signed in already. Remove them and add them again to change the account.');
          const provider = patch.provider !== undefined ? patch.provider : row.provider;
          const email = cleanIdentity(provider, patch.email !== undefined ? patch.email : row.email);
          checkIdentity(provider, email, id);
          next.provider = provider;
          next.email = email;
        }
        next.nickname_json = nicknames(next.display_name, next.initial);
        q.save.run(next);
      })();
      ctx.bus.publish({ type: 'me' });
      return q.byId.get(id);
    },

    /** Soft delete; see DESIGN section 2.7. Returns the number of open tasks that changed. */
    remove(actorId, id, { reassignTo = 'anyone' } = {}) {
      requireAdmin(actorId);
      const row = api.get(id);
      if (!row) throw notFound('Member not found');
      if (id === actorId) throw conflict409('cannot_remove_self', 'You cannot remove yourself.');
      if (row.role === 'admin' && lastAdmin(id)) throw conflict409('last_admin', 'The household needs at least one admin.');
      if (reassignTo !== 'anyone' && (reassignTo === id || !api.get(reassignTo))) throw badRequest('Unknown member for the open tasks');
      let moved = 0;
      db.transaction(() => {
        q.save.run({ ...row, removed_at: nowIso(clock) });
        moved = ctx.tasks.releaseMember(actorId, id, reassignTo);
        ctx.sessions.destroyForMember(id);
        ctx.notify.forgetMember(id);
        // Their events are no longer wanted: the outbox deletes them while the token still works.
        for (const acct of ctx.accounts.ofMember(id)) ctx.outbox.enqueueForAccount(acct.id);
      })();
      ctx.bus.publish({ type: 'me' });
      ctx.bus.publish({ type: 'tasks' });
      ctx.bus.publish({ type: 'toast', text: `${api.name(actorId)} removed ${row.display_name} from the household` }, { exceptMember: actorId });
      if (ctx.config.scheduler) {
        setImmediate(() => { ctx.outbox.drain().then(() => ctx.accounts.purgeRemoved()).catch(() => {}); });
      }
      return moved;
    },

    /** API.md Member object. */
    serialize(row, viewerId) {
      const acct = ctx.accounts.forMember(row.id);
      const provider = acct ? acct.provider : null;
      const status = !acct ? 'none' : acct.status === 'ok' ? 'ok' : acct.status === 'needs_reauth' ? 'needs_reauth' : 'none';
      const out = {
        id: row.id,
        name: row.display_name,
        initial: row.initial,
        slot: row.slot,
        color: row.color || ((row.slot - 1) % COLORS) + 1,
        role: row.role || 'member',
        status: api.status(row.id),
        isMe: row.id === viewerId,
        provider: row.provider || provider || 'dev',
        calendar: {
          status,
          provider: status === 'none' ? null : provider,
          label: status === 'none' ? null : LABELS[provider],
          calendarName: 'Household',
        },
      };
      if (row.id === viewerId || api.isAdmin(viewerId)) out.email = row.email || null;
      return out;
    },
  };
  return api;
}

export const providerLabel = (p) => LABELS[p] || 'calendar';
