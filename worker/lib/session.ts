import { hmacSha256Hex, randomHex, randomUuid, sha256Hex, timingSafeEqual } from './crypto';
import type { AdminPermissionRole, D1Database, DbUserRow, WorkerEnv } from '../types';

export interface AuthContext {
  user: DbUserRow;
  adminRole: AdminPermissionRole | null;
  sessionId: string;
}

export type SessionAuthMethod =
  | 'telegram_webapp'
  | 'ton_wallet'
  | 'admin_bootstrap'
  | 'admin_email'
  | 'admin_wallet'
  | 'admin_bot_code';

async function resolveSessionSecret(env: WorkerEnv): Promise<string> {
  const explicit = env.SESSION_SECRET?.trim() || '';
  if (explicit) return explicit;
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (botToken) {
    return hmacSha256Hex('roxen-session-key-v1', botToken);
  }
  return '';
}

export async function createSignedSessionToken(
  env: WorkerEnv,
  userId: string,
  authMethod: SessionAuthMethod,
  ttlSeconds = 60 * 60 * 24 * 7,
): Promise<{ token: string; expiresAt: string; sessionId: string }> {
  const secret = await resolveSessionSecret(env);
  if (!secret) {
    throw new Error('SESSION_SECRET is not configured on the server.');
  }

  const sessionId = randomUuid();
  const nonce = randomHex(24);
  const payload = `${sessionId}.${userId}.${nonce}`;
  const sig = await hmacSha256Hex(secret, payload);
  const token = `${payload}.${sig}`;
  const tokenHash = await sha256Hex(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, auth_method, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(sessionId, userId, tokenHash, authMethod, expiresAt, now.toISOString())
    .run();

  return { token, expiresAt, sessionId };
}

export async function authenticateRequest(
  request: Request,
  env: WorkerEnv,
): Promise<AuthContext | null> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const secret = await resolveSessionSecret(env);
  if (!secret) {
    return null;
  }

  const [sessionId, userId, nonce, sig] = parts;
  const expectedSig = await hmacSha256Hex(secret, `${sessionId}.${userId}.${nonce}`);
  if (!timingSafeEqual(expectedSig, sig)) {
    return null;
  }

  const tokenHash = await sha256Hex(token);
  const sessionRow = await env.DB.prepare(
    `SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ? LIMIT 1`,
  )
    .bind(tokenHash)
    .first<{ id: string; user_id: string; expires_at: string; revoked_at: string | null }>();

  if (!sessionRow || sessionRow.revoked_at) {
    return null;
  }
  if (Date.parse(sessionRow.expires_at) <= Date.now()) {
    return null;
  }

  const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
    .bind(sessionRow.user_id)
    .first<DbUserRow>();

  if (!user) {
    return null;
  }

  const adminRow = await env.DB.prepare(`SELECT role FROM admin_roles WHERE user_id = ? LIMIT 1`)
    .bind(user.id)
    .first<{ role: AdminPermissionRole }>();

  return {
    user,
    adminRole: adminRow?.role ?? null,
    sessionId: sessionRow.id,
  };
}

export async function checkRateLimit(
  db: D1Database,
  key: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<boolean> {
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare(`SELECT window_start, count FROM rate_limits WHERE bucket_key = ? LIMIT 1`)
    .bind(key)
    .first<{ window_start: number; count: number }>();

  if (!row || nowSec - row.window_start >= windowSeconds) {
    await db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, window_start, count)
         VALUES (?, ?, 1)
         ON CONFLICT(bucket_key) DO UPDATE SET window_start = excluded.window_start, count = 1`,
      )
      .bind(key, nowSec)
      .run();
    return true;
  }

  if (row.count >= maxRequests) {
    return false;
  }

  await db
    .prepare(`UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?`)
    .bind(key)
    .run();
  return true;
}

export async function writeAuditLog(
  db: D1Database,
  params: {
    actorUserId: string | null;
    actorLabel: string;
    actorRole?: string;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_label, actor_role, action, target_type, target_id, summary, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomUuid(),
      params.actorUserId,
      params.actorLabel.slice(0, 120),
      (params.actorRole || '').slice(0, 40),
      params.action.slice(0, 80),
      params.targetType.slice(0, 60),
      params.targetId.slice(0, 120),
      params.summary.slice(0, 400),
      JSON.stringify(params.metadata || {}),
      new Date().toISOString(),
    )
    .run();
}

export async function allocateNextMemberId(db: D1Database): Promise<number> {
  const row = await db
    .prepare(
      `UPDATE counters SET value = value + 1 WHERE name = 'member_id' RETURNING value`,
    )
    .first<{ value: number }>();
  if (!row) {
    await db
      .prepare(`INSERT OR IGNORE INTO counters (name, value) VALUES ('member_id', 1)`)
      .run();
    return 1;
  }
  return Number(row.value);
}
