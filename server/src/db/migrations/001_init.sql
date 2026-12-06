-- Tandem schema v1. Ids are prefixed text, timestamps UTC ISO strings, dates YYYY-MM-DD household-local.

CREATE TABLE members (
  id            TEXT PRIMARY KEY,
  slot          INTEGER NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  initial       TEXT NOT NULL,
  nickname_json TEXT NOT NULL DEFAULT '[]',
  created_at    TEXT NOT NULL
);

CREATE TABLE accounts (
  id                    TEXT PRIMARY KEY,
  member_id             TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  provider              TEXT NOT NULL CHECK (provider IN ('google', 'microsoft')),
  provider_sub          TEXT NOT NULL,
  email                 TEXT,
  status                TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'needs_reauth', 'disconnected')),
  household_calendar_id TEXT,
  sync_cursor           TEXT,
  last_synced_at        TEXT,
  last_error            TEXT,
  reauth_since          TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE (provider, provider_sub)
);
CREATE INDEX accounts_member ON accounts(member_id);

CREATE TABLE oauth_tokens (
  account_id        TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  refresh_token_enc TEXT,
  access_token_enc  TEXT,
  access_expires_at TEXT,
  scopes            TEXT,
  updated_at        TEXT NOT NULL
);

CREATE TABLE sessions (
  id_hash      TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  user_agent   TEXT
);

CREATE TABLE series (
  id                    TEXT PRIMARY KEY,
  rrule                 TEXT NOT NULL,
  mode                  TEXT NOT NULL DEFAULT 'schedule' CHECK (mode IN ('schedule', 'after_done')),
  rotation              TEXT NOT NULL DEFAULT 'none' CHECK (rotation IN ('none', 'alternate')),
  rotation_members_json TEXT NOT NULL DEFAULT '[]',
  active                INTEGER NOT NULL DEFAULT 1,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE tasks (
  id           TEXT PRIMARY KEY,
  series_id    TEXT REFERENCES series(id),
  title        TEXT NOT NULL,
  notes        TEXT NOT NULL DEFAULT '',
  who          TEXT NOT NULL CHECK (who IN ('member', 'either', 'turns')),
  assignee_id  TEXT REFERENCES members(id),
  due_date     TEXT,
  due_time     TEXT,
  duration_min INTEGER NOT NULL DEFAULT 30,
  calendar_on  INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  completed_at TEXT,
  completed_by TEXT REFERENCES members(id),
  next_task_id TEXT,
  created_by   TEXT REFERENCES members(id),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  rev          INTEGER NOT NULL DEFAULT 1,
  deleted_at   TEXT
);
CREATE INDEX tasks_status ON tasks(status, deleted_at);
CREATE INDEX tasks_series ON tasks(series_id);

CREATE TABLE subtasks (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  sort       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX subtasks_task ON subtasks(task_id);

CREATE TABLE activity (
  id              TEXT PRIMARY KEY,
  task_id         TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_member_id TEXT,
  source          TEXT NOT NULL DEFAULT 'app',
  kind            TEXT NOT NULL,
  data_json       TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL
);
CREATE INDEX activity_task ON activity(task_id, created_at);

CREATE TABLE calendar_links (
  id               TEXT PRIMARY KEY,
  task_id          TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  account_id       TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  calendar_id      TEXT NOT NULL,
  event_id         TEXT,
  etag             TEXT,
  last_pushed_hash TEXT,
  pushed_start     TEXT,
  pushed_end       TEXT,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'linked', 'detached', 'error')),
  error            TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE (task_id, account_id)
);
CREATE INDEX calendar_links_event ON calendar_links(account_id, event_id);

CREATE TABLE sync_jobs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  state      TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'dead')),
  attempts   INTEGER NOT NULL DEFAULT 0,
  run_after  TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Coalescing: at most one queued job per (task, account). A job means "make the event match the task now".
CREATE UNIQUE INDEX sync_jobs_one_queued ON sync_jobs(task_id, account_id) WHERE state = 'queued';
CREATE INDEX sync_jobs_due ON sync_jobs(state, run_after);

CREATE TABLE push_subscriptions (
  id           TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  device_label TEXT,
  created_at   TEXT NOT NULL,
  last_ok_at   TEXT
);

-- Notification queue and dedupe log in one: a row is scheduled with send_after, sent once (sent_at), keyed for dedupe.
CREATE TABLE notification_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id    TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  task_id      TEXT,
  dedupe_key   TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  send_after   TEXT NOT NULL,
  sent_at      TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX notification_pending ON notification_log(sent_at, send_after);

CREATE TABLE ai_proposals (
  id          TEXT PRIMARY KEY,
  member_id   TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  input_json  TEXT NOT NULL DEFAULT '{}',
  output_json TEXT NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'applied', 'dismissed')),
  created_at  TEXT NOT NULL
);

CREATE TABLE ai_usage (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  day           TEXT NOT NULL,
  model         TEXT NOT NULL,
  feature       TEXT NOT NULL,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  est_usd       REAL NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);
CREATE INDEX ai_usage_day ON ai_usage(day);

-- scope is 'household' or a member id.
CREATE TABLE settings (
  scope      TEXT NOT NULL,
  key        TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (scope, key)
);
