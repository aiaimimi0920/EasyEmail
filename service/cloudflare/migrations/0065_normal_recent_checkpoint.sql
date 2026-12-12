-- Unchanged receipts remain available for idempotent reads, including after retention.
CREATE INDEX normal_inbox_recent_checkpoint
  ON normal_inbox_batches(account_id,epoch_id,from_version DESC)
  WHERE status='committed';
