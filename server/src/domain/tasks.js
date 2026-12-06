// Task domain: create, edit, complete (with the next recurring instance), reopen, delete/restore, subtasks.
// Every write bumps rev, records activity and enqueues calendar sync inside one transaction; SSE and push go out after commit.
import { newId } from '../ids.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { addDays, nowIso, todayLocal } from '../lib/time.js';
import { defaultWeeklyRule, nextDueDate, normalizeRRule } from '../lib/recurrence.js';
import { activityText } from './activity.js';

const RESTORE_WINDOW_MS = 24 * 3600 * 1000;

export function createTaskService(ctx) {
  const { db, clock, config } = ctx;
  const q = {
    get: db.prepare('SELECT * FROM tasks WHERE id = ?'),
    listOpen: db.prepare("SELECT * FROM tasks WHERE status = 'open' AND deleted_at IS NULL"),
    listDone: db.prepare("SELECT * FROM tasks WHERE status = 'done' AND deleted_at IS NULL AND completed_at >= ?"),
    insert: db.prepare(`INSERT INTO tasks (id, series_id, title, notes, who, assignee_id, due_date, due_time, duration_min, calendar_on,
      status, created_by, created_at, updated_at, rev) VALUES (@id, @series_id, @title, @notes, @who, @assignee_id, @due_date, @due_time,
      @duration_min, @calendar_on, 'open', @created_by, @created_at, @updated_at, 1)`),
    save: db.prepare(`UPDATE tasks SET series_id = @series_id, title = @title, notes = @notes, who = @who, assignee_id = @assignee_id,
      due_date = @due_date, due_time = @due_time, duration_min = @duration_min, calendar_on = @calendar_on, status = @status,
      completed_at = @completed_at, completed_by = @completed_by, next_task_id = @next_task_id, deleted_at = @deleted_at,
      rev = rev + 1, updated_at = @updated_at WHERE id = @id`),
    subtasks: db.prepare('SELECT * FROM subtasks WHERE task_id = ? ORDER BY sort, created_at, id'),
    subtask: db.prepare('SELECT * FROM subtasks WHERE id = ?'),
    insertSub: db.prepare('INSERT INTO subtasks (id, task_id, title, done, sort, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    maxSort: db.prepare('SELECT COALESCE(MAX(sort), -1) AS s FROM subtasks WHERE task_id = ?'),
    updateSub: db.prepare('UPDATE subtasks SET title = ?, done = ? WHERE id = ?'),
    deleteSub: db.prepare('DELETE FROM subtasks WHERE id = ?'),
    series: db.prepare('SELECT * FROM series WHERE id = ?'),
    insertSeries: db.prepare(`INSERT INTO series (id, rrule, mode, rotation, rotation_members_json, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)`),
    updateSeries: db.prepare('UPDATE series SET rrule = ?, mode = ?, rotation = ?, rotation_members_json = ?, active = ?, updated_at = ? WHERE id = ?'),
    setSeriesActive: db.prepare('UPDATE series SET active = ?, updated_at = ? WHERE id = ?'),
    activity: db.prepare('SELECT * FROM activity WHERE task_id = ? ORDER BY created_at DESC, id DESC LIMIT 50'),
    insertActivity: db.prepare('INSERT INTO activity (id, task_id, actor_member_id, source, kind, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    deleteDetachedLinks: db.prepare("DELETE FROM calendar_links WHERE task_id = ? AND status IN ('detached', 'error')"),
  };

  const now = () => nowIso(clock);
  const today = () => todayLocal(clock, config.tz);

  // ----- helpers -----------------------------------------------------------------------------------------------
  function requireMember(id) {
    if (!ctx.members.get(id)) throw badRequest('Unknown member');
    return id;
  }
  function log(taskId, actorId, kind, data = {}, source = 'app') {
    q.insertActivity.run(newId('a'), taskId, actorId || null, source, kind, JSON.stringify(data), now());
  }
  function save(row) {
    q.save.run({ ...row, updated_at: now() });
    return q.get.get(row.id);
  }
  function rotationMembers() {
    return ctx.members.list().map((m) => m.id);
  }
  function createSeries(rrule, mode, who) {
    const id = newId('r');
    q.insertSeries.run(id, rrule, mode, who === 'turns' ? 'alternate' : 'none', JSON.stringify(rotationMembers()), now(), now());
    return id;
  }
  function nextInRotation(series, current) {
    const list = JSON.parse(series.rotation_members_json || '[]').filter((id) => ctx.members.get(id));
    const all = list.length ? list : rotationMembers();
    const i = all.indexOf(current);
    return all[(i + 1) % all.length];
  }

  /** Run fn in a transaction; then publish SSE and run queued side effects (push, toasts). */
  function write(fn) {
    const effects = [];
    const result = db.transaction(() => fn(effects))();
    ctx.bus.publish({ type: 'tasks' });
    for (const e of effects) {
      try { e(); } catch (err) { ctx.log.warn({ err }, 'post-commit effect failed'); }
    }
    return result;
  }
  const enqueue = (taskId) => ctx.outbox.enqueueForTask(taskId);

  function notifyAssigned(effects, task, actorId) {
    if (task.who === 'either' || !task.assignee_id || task.assignee_id === actorId) return;
    const t = { ...task };
    effects.push(() => ctx.notify.assigned(t, actorId));
  }

  // ----- reads -------------------------------------------------------------------------------------------------
  const api = {
    getRaw: (id) => q.get.get(id),

    getLive(id) {
      const row = q.get.get(id);
      if (!row || row.deleted_at) throw notFound('Task not found');
      return row;
    },

    subtasksOf: (id) => q.subtasks.all(id),

    /** API.md Task object. */
    serialize(row) {
      const series = row.series_id ? q.series.get(row.series_id) : null;
      const repeat = series && series.active ? { rrule: series.rrule, label: ctx.shared.rruleLabel(series.rrule), mode: series.mode } : null;
      return {
        id: row.id,
        title: row.title,
        notes: row.notes || '',
        who: row.who,
        assigneeId: row.who === 'either' ? null : row.assignee_id,
        dueDate: row.due_date,
        dueTime: row.due_time,
        durationMin: row.duration_min,
        repeat,
        calendar: ctx.targets.state(row),
        done: row.status === 'done',
        completedAt: row.completed_at,
        completedBy: row.completed_by,
        subtasks: q.subtasks.all(row.id).map((s) => ({ id: s.id, title: s.title, done: !!s.done })),
        seriesId: repeat ? row.series_id : null,
        rev: row.rev,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    list(scope = 'open') {
      const since = new Date(clock.now().getTime() - 14 * 86400000).toISOString();
      let rows = [];
      if (scope === 'open' || scope === 'all') rows = rows.concat(q.listOpen.all());
      if (scope === 'done' || scope === 'all') rows = rows.concat(q.listDone.all(since));
      rows.sort((a, b) => (a.due_date || '9999') .localeCompare(b.due_date || '9999') || (a.due_time || '99').localeCompare(b.due_time || '99') || a.created_at.localeCompare(b.created_at));
      return rows;
    },

    activity(id) {
      return q.activity.all(id).map((a) => ({ id: a.id, text: activityText(a, ctx), at: a.created_at, source: a.source }));
    },

    // ----- writes ----------------------------------------------------------------------------------------------
    create(actorId, input, { source = 'app' } = {}) {
      return write((effects) => {
        const who = input.who;
        let assignee = null;
        if (who !== 'either') assignee = requireMember(input.assigneeId || actorId);
        let dueDate = input.dueDate || null;
        const dueTime = input.dueTime || null;
        let rrule = null;
        let mode = 'schedule';
        if (input.repeat) {
          rrule = normalizeRRule(input.repeat.rrule);
          mode = input.repeat.mode || 'schedule';
        } else if (who === 'turns') {
          rrule = defaultWeeklyRule(dueDate || today());
        }
        if ((rrule || dueTime) && !dueDate) dueDate = today();
        const seriesId = rrule ? createSeries(rrule, mode, who) : null;
        const id = newId('t');
        const ts = now();
        q.insert.run({
          id,
          series_id: seriesId,
          title: input.title,
          notes: input.notes || '',
          who,
          assignee_id: assignee,
          due_date: dueDate,
          due_time: dueTime,
          duration_min: input.durationMin || 30,
          calendar_on: dueDate && input.calendar !== false ? 1 : 0,
          created_by: actorId,
          created_at: ts,
          updated_at: ts,
        });
        (input.subtasks || []).forEach((title, i) => q.insertSub.run(newId('s'), id, title, 0, i, ts));
        log(id, actorId, 'created', {}, source);
        enqueue(id);
        const row = q.get.get(id);
        notifyAssigned(effects, row, actorId);
        return row;
      });
    },

    update(actorId, id, body, { source = 'app', checkRev = true } = {}) {
      return write((effects) => {
        const row = api.getLive(id);
        if (checkRev && body.rev !== row.rev) throw conflict(api.serialize(row));
        const next = { ...row };
        const series = row.series_id ? q.series.get(row.series_id) : null;
        if (body.title !== undefined && body.title !== row.title) { next.title = body.title; log(id, actorId, 'renamed', {}, source); }
        if (body.notes !== undefined && body.notes !== row.notes) { next.notes = body.notes; log(id, actorId, 'notes', {}, source); }
        if (body.durationMin !== undefined) next.duration_min = body.durationMin;

        if (body.who !== undefined || body.assigneeId !== undefined) {
          next.who = body.who || row.who;
          next.assignee_id = next.who === 'either' ? null : requireMember(body.assigneeId || row.assignee_id || actorId);
        }
        if (body.dueDate !== undefined) {
          next.due_date = body.dueDate;
          if (!body.dueDate) next.due_time = null;
        }
        if (body.dueTime !== undefined && body.dueDate !== null) {
          next.due_time = body.dueTime;
          if (body.dueTime && !next.due_date) next.due_date = today();
        }
        if (body.calendar !== undefined) next.calendar_on = body.calendar ? 1 : 0;

        // Repeat: null stops the series, an object starts or changes it.
        let seriesActive = !!(series && series.active);
        if (body.repeat === null && seriesActive) {
          q.setSeriesActive.run(0, now(), series.id);
          next.series_id = null;
          seriesActive = false;
          log(id, actorId, 'repeat', { stopped: true }, source);
        } else if (body.repeat) {
          const rrule = normalizeRRule(body.repeat.rrule);
          const mode = body.repeat.mode || (seriesActive ? series.mode : 'schedule');
          if (seriesActive) {
            if (rrule !== series.rrule || mode !== series.mode) {
              q.updateSeries.run(rrule, mode, series.rotation, series.rotation_members_json, 1, now(), series.id);
              log(id, actorId, 'repeat', { rrule }, source);
            }
          } else {
            next.series_id = createSeries(rrule, mode, next.who);
            log(id, actorId, 'repeat', { rrule }, source);
          }
          seriesActive = true;
          if (!next.due_date) next.due_date = today();
        }
        if (next.who === 'turns' && !seriesActive) {
          if (body.who === 'turns') throw badRequest('Taking turns needs a repeat');
          next.who = 'member';
        }
        if (next.series_id) {
          const s = q.series.get(next.series_id);
          const rotation = next.who === 'turns' ? 'alternate' : 'none';
          if (s.rotation !== rotation) q.updateSeries.run(s.rrule, s.mode, rotation, s.rotation_members_json, s.active, now(), s.id);
        }

        if (next.who !== row.who || next.assignee_id !== row.assignee_id) {
          log(id, actorId, 'assigned', { who: next.who, to: next.assignee_id }, source);
          notifyAssigned(effects, next, actorId);
        }
        if (next.due_date !== row.due_date || next.due_time !== row.due_time) {
          log(id, actorId, 'moved', { date: next.due_date, time: next.due_time }, source);
        }
        const saved = save(next);
        enqueue(id);
        return saved;
      });
    },

    complete(actorId, id) {
      const row = api.getLive(id);
      if (row.status === 'done') return { task: row, next: null };
      return write((effects) => {
        const ts = now();
        const done = { ...row, status: 'done', completed_at: ts, completed_by: actorId };
        log(id, actorId, 'completed');
        let nextRow = null;
        const series = row.series_id ? q.series.get(row.series_id) : null;
        if (series && series.active) {
          const due = nextDueDate({ rrule: series.rrule, mode: series.mode, dueDate: row.due_date, completedOn: today(), today: today() });
          if (due) {
            const nextId = newId('t');
            const assignee = row.who === 'either' ? null : row.who === 'turns' ? nextInRotation(series, row.assignee_id) : row.assignee_id;
            q.insert.run({
              id: nextId,
              series_id: series.id,
              title: row.title,
              notes: row.notes,
              who: row.who,
              assignee_id: assignee,
              due_date: due,
              due_time: row.due_time,
              duration_min: row.duration_min,
              calendar_on: row.calendar_on,
              created_by: row.created_by,
              created_at: ts,
              updated_at: ts,
            });
            q.subtasks.all(id).forEach((s, i) => q.insertSub.run(newId('s'), nextId, s.title, 0, i, ts));
            log(nextId, actorId, 'spawned', { from: id }, 'system');
            done.next_task_id = nextId;
            nextRow = q.get.get(nextId);
            enqueue(nextId);
            if (row.who === 'turns') notifyAssigned(effects, nextRow, actorId);
          }
        }
        const saved = save(done);
        enqueue(id);
        const title = row.title;
        effects.push(() => {
          ctx.bus.publish({ type: 'toast', text: `${ctx.members.name(actorId)} completed ${title}` }, { exceptMember: actorId });
          ctx.notify.partnerDone(saved, actorId);
        });
        return { task: saved, next: nextRow };
      });
    },

    reopen(actorId, id) {
      const row = api.getLive(id);
      if (row.status === 'open') return row;
      return write(() => {
        if (row.next_task_id) {
          const n = q.get.get(row.next_task_id);
          // "Untouched": still the first revision, still open. Anything else belongs to someone now; leave it.
          if (n && !n.deleted_at && n.status === 'open' && n.rev === 1) {
            save({ ...n, deleted_at: now() });
            log(n.id, actorId, 'deleted', { reason: 'reopened' }, 'system');
            enqueue(n.id);
          }
        }
        log(id, actorId, 'reopened');
        const saved = save({ ...row, status: 'open', completed_at: null, completed_by: null, next_task_id: null });
        enqueue(id);
        return saved;
      });
    },

    claim(actorId, id) {
      const row = api.getLive(id);
      if (row.who !== 'either' && row.assignee_id === actorId) return row;
      return write(() => {
        const who = row.who === 'turns' ? 'turns' : 'member';
        log(id, actorId, 'assigned', { who, to: actorId, claimed: true });
        const saved = save({ ...row, who, assignee_id: actorId });
        enqueue(id);
        return saved;
      });
    },

    snooze(actorId, id, days) {
      const row = api.getLive(id);
      return write(() => {
        const date = addDays(row.due_date || today(), days);
        log(id, actorId, 'moved', { date, time: row.due_time });
        const saved = save({ ...row, due_date: date });
        enqueue(id);
        return saved;
      });
    },

    remove(actorId, id) {
      const row = api.getLive(id);
      return write(() => {
        if (row.series_id && row.status === 'open') q.setSeriesActive.run(0, now(), row.series_id);
        log(id, actorId, 'deleted');
        save({ ...row, deleted_at: now() });
        enqueue(id);
      });
    },

    restore(actorId, id) {
      const row = q.get.get(id);
      if (!row || !row.deleted_at) throw notFound('Task not found');
      if (clock.now().getTime() - Date.parse(row.deleted_at) > RESTORE_WINDOW_MS) throw notFound('Too late to restore');
      return write(() => {
        if (row.series_id && row.status === 'open') q.setSeriesActive.run(1, now(), row.series_id);
        log(id, actorId, 'restored');
        const saved = save({ ...row, deleted_at: null });
        enqueue(id);
        return saved;
      });
    },

    attachCalendar(actorId, id) {
      const row = api.getLive(id);
      if (!row.due_date) throw badRequest('A task needs a day to be on the calendar');
      return write(() => {
        q.deleteDetachedLinks.run(id);
        log(id, actorId, 'calendar_attached');
        const saved = save({ ...row, calendar_on: 1 });
        enqueue(id);
        return saved;
      });
    },

    // ----- subtasks --------------------------------------------------------------------------------------------
    addSubtasks(actorId, id, titles, { source = 'app' } = {}) {
      const row = api.getLive(id);
      return write(() => {
        let sort = q.maxSort.get(id).s + 1;
        for (const t of titles) q.insertSub.run(newId('s'), id, t, 0, sort++, now());
        if (titles.length > 1 || source === 'ai') log(id, actorId, 'steps', { count: titles.length }, source);
        const saved = save(row);
        enqueue(id);
        return saved;
      });
    },

    updateSubtask(actorId, sid, patch) {
      const sub = q.subtask.get(sid);
      if (!sub) throw notFound('Step not found');
      const row = api.getLive(sub.task_id);
      return write(() => {
        q.updateSub.run(patch.title ?? sub.title, patch.done === undefined ? sub.done : patch.done ? 1 : 0, sid);
        const saved = save(row);
        enqueue(row.id);
        return saved;
      });
    },

    deleteSubtask(actorId, sid) {
      const sub = q.subtask.get(sid);
      if (!sub) throw notFound('Step not found');
      const row = api.getLive(sub.task_id);
      return write(() => {
        q.deleteSub.run(sid);
        const saved = save(row);
        enqueue(row.id);
        return saved;
      });
    },

    // ----- inbound calendar changes ----------------------------------------------------------------------------
    /** A person moved the event in their calendar: take the new time (no rev check; the calendar may change time). */
    applyCalendarMove(taskId, { dueDate, dueTime, durationMin }, account) {
      const row = q.get.get(taskId);
      if (!row || row.deleted_at || row.status !== 'open') return null;
      return write(() => {
        log(taskId, account.member_id, 'moved', { date: dueDate, time: dueTime }, account.provider === 'google' ? 'google' : 'outlook');
        return save({ ...row, due_date: dueDate, due_time: dueTime, duration_min: durationMin || row.duration_min });
      });
    },

    /** The event was deleted in the calendar: never recreate it on our own. */
    noteDetached(taskId, account) {
      log(taskId, account.member_id, 'calendar_detached', { provider: account.provider }, account.provider === 'google' ? 'google' : 'outlook');
    },

    /** Nightly: every active series must have exactly one open instance. */
    repairSeries() {
      const lonely = db.prepare(`SELECT s.* FROM series s WHERE s.active = 1 AND NOT EXISTS
        (SELECT 1 FROM tasks t WHERE t.series_id = s.id AND t.status = 'open' AND t.deleted_at IS NULL)`).all();
      let created = 0;
      for (const s of lonely) {
        const last = db.prepare('SELECT * FROM tasks WHERE series_id = ? AND deleted_at IS NULL ORDER BY COALESCE(completed_at, created_at) DESC LIMIT 1').get(s.id);
        if (!last) { q.setSeriesActive.run(0, now(), s.id); continue; }
        const due = nextDueDate({ rrule: s.rrule, mode: s.mode, dueDate: last.due_date, completedOn: (last.completed_at || now()).slice(0, 10), today: today() });
        if (!due) { q.setSeriesActive.run(0, now(), s.id); continue; }
        write(() => {
          const id = newId('t');
          const ts = now();
          q.insert.run({
            id, series_id: s.id, title: last.title, notes: last.notes, who: last.who,
            assignee_id: last.who === 'either' ? null : last.who === 'turns' ? nextInRotation(s, last.assignee_id) : last.assignee_id,
            due_date: due, due_time: last.due_time, duration_min: last.duration_min, calendar_on: last.calendar_on,
            created_by: last.created_by, created_at: ts, updated_at: ts,
          });
          log(id, null, 'spawned', { repair: true }, 'system');
          enqueue(id);
        });
        created++;
      }
      return created;
    },
  };
  return api;
}
