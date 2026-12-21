-- Expand only: per-user encrypted cache for single-dispatch AI mail summary and translation results.
CREATE TABLE mail_ai_result_cache (
  user_id TEXT NOT NULL REFERENCES users(id),
  cache_key TEXT NOT NULL,
  result_cipher TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, cache_key)
);
CREATE INDEX idx_mail_ai_result_cache_user_updated ON mail_ai_result_cache(user_id, updated_at DESC);
