// Which connected accounts should hold an event for a task, and the task's calendar state for the API.
export function createTargets(ctx) {
  const { db } = ctx;
  const accountOf = db.prepare("SELECT * FROM accounts WHERE member_id = ? AND status != 'disconnected' ORDER BY updated_at DESC LIMIT 1");
  const memberIds = db.prepare('SELECT id FROM members ORDER BY slot');
  const linksOf = db.prepare('SELECT * FROM calendar_links WHERE task_id = ?');
  const pendingJobs = db.prepare("SELECT COUNT(*) AS n FROM sync_jobs WHERE task_id = ? AND state IN ('queued', 'running')");
  const lastJob = db.prepare('SELECT state FROM sync_jobs WHERE task_id = ? AND account_id = ? ORDER BY id DESC LIMIT 1');

  const api = {
    accountForMember: (memberId) => accountOf.get(memberId),

    /** Member ids whose calendar should show the task (ignores whether they have a calendar). */
    memberTargets(task) {
      if (!task || task.deleted_at || !task.calendar_on || !task.due_date) return [];
      if (task.who === 'either') return memberIds.all().map((r) => r.id);
      return task.assignee_id ? [task.assignee_id] : [];
    },

    /** Account rows that should hold an event (only one event per task: the open instance of a series is its own task). */
    accounts(task) {
      return api.memberTargets(task).map((m) => accountOf.get(m)).filter(Boolean);
    },

    /** API.md Task.calendar: { on, state: synced | pending | detached | error | off }. */
    state(task) {
      const on = !!task.calendar_on && !!task.due_date;
      if (!on) return { on: false, state: 'off' };
      const targets = api.accounts(task);
      if (!targets.length) return { on: true, state: 'off' };
      const links = new Map(linksOf.all(task.id).map((l) => [l.account_id, l]));
      const ls = targets.map((a) => links.get(a.id));
      if (ls.some((l) => l && l.status === 'detached')) return { on: true, state: 'detached' };
      if (ls.some((l) => l && l.status === 'error')) return { on: true, state: 'error' };
      // Gave up before any event existed (e.g. the calendar could never be created).
      if (targets.some((a, i) => !ls[i] && lastJob.get(task.id, a.id)?.state === 'dead')) return { on: true, state: 'error' };
      if (pendingJobs.get(task.id).n > 0 || ls.some((l) => !l || l.status !== 'linked')) return { on: true, state: 'pending' };
      return { on: true, state: 'synced' };
    },
  };
  return api;
}
