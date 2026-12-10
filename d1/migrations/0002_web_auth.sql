-- ROXEN Cloudflare D1 (SQLite) Schema Migration 0002
-- Adds standalone Website Administrator credentials (Email + PBKDF2-SHA256)

CREATE TABLE IF NOT EXISTS admin_credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_credentials_email ON admin_credentials(email);
