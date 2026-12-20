-- Task swimlane board: quick/scheduled Agent delegation, mail-reply auto-sync, and API Key status writeback.
CREATE TABLE board_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seq_number INTEGER NOT NULL CHECK (seq_number >= 1001),
  agent_service_id TEXT NOT NULL,
  sender_kind TEXT NOT NULL CHECK (sender_kind IN ('platform', 'normal')),
  sender_id TEXT NOT NULL,
  sender_address TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('todo', 'running', 'review', 'done')),
  last_source TEXT CHECK (last_source IN ('manual', 'dispatch', 'reply', 'api', 'schedule')),
  summary TEXT NOT NULL DEFAULT '',
  schedule_kind TEXT NOT NULL DEFAULT 'none' CHECK (schedule_kind IN ('none', 'daily', 'weekly')),
  schedule_weekday INTEGER CHECK (schedule_weekday IS NULL OR schedule_weekday BETWEEN 0 AND 6),
  schedule_time TEXT,
  schedule_tz_offset_min INTEGER NOT NULL DEFAULT 480,
  next_run_at INTEGER,
  last_dispatched_at INTEGER,
  last_reply_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, seq_number),
  FOREIGN KEY(user_id, agent_service_id) REFERENCES agent_services(user_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_board_tasks_user_updated ON board_tasks(user_id, updated_at DESC, id DESC);
CREATE INDEX idx_board_tasks_due ON board_tasks(schedule_kind, next_run_at);

CREATE TABLE board_task_events (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES board_tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'dispatch', 'schedule', 'followup', 'reply', 'api', 'status')),
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status_after TEXT CHECK (status_after IS NULL OR status_after IN ('todo', 'running', 'review', 'done')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_board_task_events_task ON board_task_events(task_id, created_at ASC, id ASC);
