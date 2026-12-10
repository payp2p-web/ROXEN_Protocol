-- ROXEN Cloudflare D1 (SQLite) Schema Migration 0003
-- Adds migration tracking ledger and Telegram index parity while preserving all existing data.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_admin_login_codes_tg ON admin_login_codes(telegram_id);

INSERT OR IGNORE INTO counters (name, value) VALUES ('member_id', 0);
UPDATE counters SET value = MAX(value, COALESCE((SELECT MAX(member_id) FROM users), 0)) WHERE name = 'member_id';

INSERT OR IGNORE INTO schema_migrations (version, description, applied_at)
VALUES
  ('0001_init', 'Core ROXEN Protocol tables, referrals, DUO splits, mining, tasks, and payouts', datetime('now')),
  ('0002_web_auth', 'Standalone web administrator credentials (email + PBKDF2-SHA256)', datetime('now')),
  ('0003_telegram_and_schema_parity', 'Migration ledger, Telegram Mini App & Bot code indexes, and additive parity', datetime('now'));
