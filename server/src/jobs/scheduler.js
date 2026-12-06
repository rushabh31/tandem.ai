// In-process scheduler (croner). State lives in SQLite, so a restart loses nothing; `protect` stops overlapping runs.
import { Cron } from 'croner';
import { backupDb } from './backup.js';

export function startScheduler(ctx) {
  const { config, log } = ctx;
  const jobs = [];
  const every = (name, pattern, fn) => {
    jobs.push(new Cron(pattern, { timezone: config.tz, protect: true, catch: (err) => log.error({ err, job: name }, 'scheduled job failed') }, fn));
  };

  every('outbox', '*/5 * * * * *', () => ctx.outbox.runDue());
  every('inbound', '0 */3 * * * *', () => ctx.inbound.pollAll());
  every('due-soon', '0 */5 * * * *', () => ctx.notify.checkDue());
  every('digest', '0 * * * * *', () => ctx.notify.checkDigests());
  every('push-flush', '30 * * * * *', () => ctx.notify.flush());
  every('backup', '0 45 2 * * *', async () => {
    const file = await backupDb(ctx.db, config.backupDir);
    log.info({ file }, 'nightly backup written');
  });
  every('repair', '0 0 3 * * *', () => {
    const created = ctx.tasks.repairSeries();
    ctx.outbox.enqueueAll();
    ctx.accounts.purgeRemoved();
    ctx.outbox.prune();
    ctx.sessions.prune();
    log.info({ created }, 'nightly repair done');
  });

  return { stop: () => jobs.forEach((j) => j.stop()), jobs };
}
