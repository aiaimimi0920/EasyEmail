CREATE TABLE google_mail_client (
  id INTEGER PRIMARY KEY CHECK (id=1),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  secret_cipher TEXT NOT NULL,
  change_token TEXT NOT NULL UNIQUE,
  updated_at INTEGER NOT NULL
);

-- Only set when a verified Gmail mailbox keeps its original IMAP cache across a credential upgrade.
ALTER TABLE normal_accounts ADD COLUMN gmail_cache_endpoint TEXT;
