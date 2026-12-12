CREATE TABLE mail_data_requests (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope = 'google_mail'),
  requested_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
