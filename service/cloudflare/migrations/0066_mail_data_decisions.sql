-- Keep one current request per user. Legacy reviewers are unknown, not backfilled.
ALTER TABLE mail_data_requests ADD COLUMN reviewed_by TEXT;
ALTER TABLE mail_data_requests ADD COLUMN previous_id TEXT;
CREATE INDEX mail_data_queue ON mail_data_requests(requested_at, id);

-- A write-once snapshot precedes any renewal. The only subsequent change is
-- independent verification of a proposed result. No text, mail or credentials.
CREATE TABLE mail_data_decisions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope = 'google_mail'),
  requested_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT,
  result TEXT NOT NULL CHECK (result IN ('withdrawn','needs_contact','processed','no_copy')),
  recorded_by TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  checked_by TEXT,
  approved INTEGER CHECK (approved IN (0,1)),
  closed_at INTEGER,
  CHECK ((result='withdrawn' AND reviewed_at IS NULL AND recorded_by=user_id)
    OR (result!='withdrawn' AND reviewed_at IS NOT NULL AND recorded_by!=user_id)),
  CHECK ((result IN ('withdrawn','needs_contact') AND closed_at IS NOT NULL AND checked_by IS NULL AND approved IS NULL)
    OR (result IN ('processed','no_copy') AND (
      (closed_at IS NULL AND checked_by IS NULL AND approved IS NULL)
      OR (closed_at IS NOT NULL AND checked_by IS NOT NULL AND checked_by NOT IN (user_id,recorded_by) AND approved IS NOT NULL))))
);
CREATE INDEX mail_data_closed ON mail_data_decisions(closed_at, id);
CREATE INDEX mail_data_owner_closed ON mail_data_decisions(user_id, closed_at, id);
