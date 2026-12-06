// Entry point: config -> context -> HTTP server -> scheduler. Shuts down cleanly on SIGTERM/SIGINT.
import pino from 'pino';
import { loadConfig } from './config.js';
import { createContext } from './context.js';
import { buildApp, LOG_REDACT } from './app.js';
import { startScheduler } from './jobs/scheduler.js';

const config = loadConfig();
const log = pino({ level: config.logLevel, redact: { paths: LOG_REDACT, censor: '[redacted]' } });

const ctx = await createContext(config, { log });
if (ctx.secrets.ephemeral) log.warn('secrets not found: using ephemeral ones (sessions end on restart). Run scripts/init-secrets.mjs.');
if (!ctx.ai.hasKey()) log.info('no Anthropic API key: AI features fall back to local parsing and templates');

const app = await buildApp(ctx, { logger: log });
const scheduler = config.scheduler ? startScheduler(ctx) : null;

await app.listen({ port: config.port, host: config.host });
log.info({ port: config.port, publicUrl: config.publicUrl, calendar: config.calendarProvider, devLogin: config.devLogin }, 'tandem listening');

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, 'shutting down');
  scheduler?.stop();
  const force = setTimeout(() => process.exit(1), 10000);
  force.unref();
  try {
    await app.close();
    ctx.db.close();
  } catch (err) {
    log.error({ err }, 'error during shutdown');
  }
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
