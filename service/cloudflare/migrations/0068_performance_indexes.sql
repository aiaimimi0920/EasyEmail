-- Expand only: partial and composite indexes for conversation backfill, normal inbox timeline, user SMTP batch lookup, and active board tasks.
CREATE INDEX messages_thread_pending ON messages(user_id, id) WHERE purged_at IS NULL AND thread_version = 0;
CREATE INDEX normal_messages_thread_pending ON normal_inbox_messages(account_id, epoch_id, id) WHERE purged_at IS NULL AND thread_version = 0;
CREATE INDEX normal_messages_received_timeline ON normal_inbox_messages(account_id, epoch_id, received_at DESC, id DESC) WHERE purged_at IS NULL;
CREATE INDEX normal_smtp_configs_user ON normal_smtp_configs(user_id, account_id);
CREATE INDEX idx_board_tasks_user_status ON board_tasks(user_id, status, updated_at DESC);
