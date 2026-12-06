// Wires the services together. Tests pass overrides (in-memory DB, fake clock, fake AI client, push sender, OAuth).
import Anthropic from '@anthropic-ai/sdk';
import { systemClock } from './clock.js';
import { loadSecrets } from './secrets.js';
import { loadShared } from './shared.js';
import { openDb } from './db/index.js';
import { createBus } from './events.js';
import { createMembers, syncMembersFromEnv } from './domain/members.js';
import { createSettings } from './domain/settings.js';
import { createTaskService } from './domain/tasks.js';
import { createTargets } from './sync/targets.js';
import { createAccounts } from './sync/accounts.js';
import { createOutbox } from './sync/outbox.js';
import { createInbound } from './sync/inbound.js';
import { createWeek } from './sync/week.js';
import { createProviders } from './sync/providers/index.js';
import { createOAuth } from './auth/oauth.js';
import { createSessions } from './auth/sessions.js';
import { createAi } from './ai/service.js';
import { createNotify } from './push/notify.js';
import { backupDb } from './jobs/backup.js';

const silentLog = { info() {}, warn() {}, error() {}, debug() {}, child() { return silentLog; } };

export async function createContext(config, overrides = {}) {
  const log = overrides.log || silentLog;
  const clock = overrides.clock || systemClock;
  const secrets = overrides.secrets || loadSecrets(config);
  const db = overrides.db || await openDb(config.dbPath, {
    log,
    // Before schema changes on an existing DB, keep a copy to roll back to.
    onBeforeMigrate: (d) => backupDb(d, config.backupDir, { name: `pre-migrate-${Date.now()}.db`, prefix: 'pre-migrate-', keep: 5 }),
  });
  const ctx = { config, db, clock, log, secrets };
  ctx.shared = overrides.shared || await loadShared(config.webDir);
  ctx.bus = overrides.bus || createBus();
  ctx.settings = createSettings(ctx);
  ctx.members = createMembers(ctx);
  ctx.targets = createTargets(ctx);
  ctx.providers = createProviders({ mode: config.calendarProvider, clock, fake: overrides.fakeProvider });
  ctx.oauth = overrides.oauth || createOAuth(config);
  ctx.accounts = createAccounts(ctx);
  ctx.outbox = createOutbox(ctx);
  ctx.tasks = createTaskService(ctx);
  ctx.inbound = createInbound(ctx);
  ctx.week = createWeek(ctx);
  ctx.sessions = createSessions(ctx);
  const aiClient = overrides.aiClient !== undefined ? overrides.aiClient
    : secrets.anthropicApiKey ? new Anthropic({ apiKey: secrets.anthropicApiKey, maxRetries: 1 }) : null;
  ctx.ai = createAi(ctx, { client: aiClient });
  ctx.notify = createNotify(ctx, { sender: overrides.pushSender });

  syncMembersFromEnv(db, config, clock, log);
  ctx.outbox.recover();
  return ctx;
}
