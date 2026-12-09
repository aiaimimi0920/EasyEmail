-- No backfill: legacy subject-only rows do not prove issuer or mailbox ownership.
CREATE TABLE naccount_owner_bindings (
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  consented_at INTEGER NOT NULL,
  PRIMARY KEY (issuer, subject)
);
