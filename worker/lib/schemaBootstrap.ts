import type { D1Database } from '../types';

export interface AppliedMigrationRecord {
  version: string;
  description: string;
  appliedAt: string;
}

export interface MigrationStatusReport {
  schemaVersion: string;
  tableCount: number;
  migrationsApplied: AppliedMigrationRecord[];
}

interface MigrationDefinition {
  version: string;
  description: string;
  statements: readonly string[];
  additiveColumns?: readonly {
    table: string;
    column: string;
    definition: string;
  }[];
}

const SAFE_SQL_IDENT = /^[a-z_][a-z0-9_]*$/;

const MIGRATION_0001_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL DEFAULT 0
  )`,
  `INSERT OR IGNORE INTO counters (name, value) VALUES ('member_id', 0)`,
  `CREATE TABLE IF NOT EXISTS bootstrap_lock (
    id TEXT PRIMARY KEY,
    locked INTEGER NOT NULL DEFAULT 0,
    bootstrapped_user_id TEXT,
    bootstrapped_at TEXT
  )`,
  `INSERT OR IGNORE INTO bootstrap_lock (id, locked) VALUES ('admin_bootstrap', 0)`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    member_id INTEGER NOT NULL UNIQUE,
    telegram_id TEXT NOT NULL UNIQUE,
    telegram_username TEXT NOT NULL DEFAULT '',
    telegram_first_name TEXT NOT NULL DEFAULT '',
    telegram_last_name TEXT NOT NULL DEFAULT '',
    telegram_photo_url TEXT NOT NULL DEFAULT '',
    display_name TEXT NOT NULL,
    default_username TEXT NOT NULL,
    avatar_url TEXT NOT NULL DEFAULT '',
    referred_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    referred_by_member_id INTEGER NOT NULL DEFAULT 0,
    second_upline_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    second_upline_member_id INTEGER NOT NULL DEFAULT 0,
    network_depth INTEGER NOT NULL DEFAULT 0,
    wallet_address TEXT NOT NULL DEFAULT '',
    wallet_normalized TEXT NOT NULL DEFAULT '',
    wallet_public_key TEXT NOT NULL DEFAULT '',
    wallet_verified_at TEXT,
    duo_status TEXT NOT NULL DEFAULT 'INACTIVE' CHECK (duo_status IN ('INACTIVE', 'PENDING', 'ACTIVE')),
    duo_activated_at TEXT,
    nft_level INTEGER NOT NULL DEFAULT 0,
    direct_partners_count INTEGER NOT NULL DEFAULT 0,
    total_team_count INTEGER NOT NULL DEFAULT 0,
    gram_balance REAL NOT NULL DEFAULT 0,
    mining_token_balance REAL NOT NULL DEFAULT 0,
    task_roxen_balance REAL NOT NULL DEFAULT 0,
    airdrop_eligible_balance REAL NOT NULL DEFAULT 0,
    airdrop_claimed_balance REAL NOT NULL DEFAULT 0,
    account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
    last_mining_accrual_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_wallet_unique
    ON users(wallet_normalized)
    WHERE wallet_normalized != ''`,
  `CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by_id)`,
  `CREATE INDEX IF NOT EXISTS idx_users_member_id ON users(member_id)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    auth_method TEXT NOT NULL DEFAULT 'telegram_webapp',
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS wallet_nonces (
    nonce TEXT PRIMARY KEY,
    purpose TEXT NOT NULL CHECK (purpose IN ('LOGIN', 'BIND_WALLET')),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_login_codes (
    code_hash TEXT PRIMARY KEY,
    telegram_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_roles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    telegram_id TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'finance_admin', 'moderator', 'auditor')),
    granted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS protocol_settings (
    id TEXT PRIMARY KEY,
    platform_name TEXT NOT NULL DEFAULT 'ROXEN',
    logo_url TEXT NOT NULL DEFAULT '',
    telegram_url TEXT NOT NULL DEFAULT '',
    telegram_bot_username TEXT NOT NULL DEFAULT '',
    ton_network TEXT NOT NULL DEFAULT 'mainnet' CHECK (ton_network IN ('mainnet', 'testnet')),
    ton_chain_id TEXT NOT NULL DEFAULT '-239',
    ton_api_endpoint TEXT NOT NULL DEFAULT '',
    ton_explorer_url TEXT NOT NULL DEFAULT 'https://tonviewer.com',
    tonconnect_manifest_url TEXT NOT NULL DEFAULT '',
    admin_protocol_wallet TEXT NOT NULL DEFAULT '',
    duo_contract_address TEXT NOT NULL DEFAULT '',
    gram_jetton_master TEXT NOT NULL DEFAULT '',
    gram_decimals INTEGER,
    duo_activation_price REAL NOT NULL DEFAULT 0.25,
    duo_paused INTEGER NOT NULL DEFAULT 0,
    referral_fallback_policy TEXT NOT NULL DEFAULT 'protocol_pool' CHECK (referral_fallback_policy IN ('protocol_pool', 'unallocated_hold')),
    allow_shared_wallets INTEGER NOT NULL DEFAULT 0,
    roxen_jetton_master TEXT NOT NULL DEFAULT '',
    roxen_decimals INTEGER,
    roxen_symbol TEXT NOT NULL DEFAULT 'ROXEN',
    roxen_name TEXT NOT NULL DEFAULT 'ROXEN Coin',
    roxen_total_supply TEXT NOT NULL DEFAULT '',
    mining_pool_allocation REAL NOT NULL DEFAULT 0,
    mining_reward_amount REAL NOT NULL DEFAULT 0,
    mining_duration_days INTEGER NOT NULL DEFAULT 30,
    mining_paused INTEGER NOT NULL DEFAULT 0,
    mining_max_reward_per_user REAL NOT NULL DEFAULT 0,
    mining_rates_json TEXT NOT NULL DEFAULT '{}',
    total_gram_received REAL NOT NULL DEFAULT 0,
    available_pool_balance REAL NOT NULL DEFAULT 0,
    unallocated_upline_balance REAL NOT NULL DEFAULT 0,
    total_gram_distributed REAL NOT NULL DEFAULT 0,
    total_pending_payouts REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    updated_by_user_id TEXT
  )`,
  `INSERT OR IGNORE INTO protocol_settings (
    id,
    platform_name,
    ton_network,
    ton_chain_id,
    ton_explorer_url,
    duo_activation_price,
    mining_duration_days,
    updated_at
  ) VALUES (
    'global',
    'ROXEN',
    'mainnet',
    '-239',
    'https://tonviewer.com',
    0.25,
    30,
    datetime('now')
  )`,
  `CREATE TABLE IF NOT EXISTS referrals (
    id TEXT PRIMARY KEY,
    referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referred_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level INTEGER NOT NULL CHECK (level IN (1, 2)),
    created_at TEXT NOT NULL,
    UNIQUE(referred_user_id, level)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_user_id)`,
  `CREATE TABLE IF NOT EXISTS duo_activations (
    id TEXT PRIMARY KEY,
    activation_ref TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL,
    wallet_address TEXT NOT NULL,
    wallet_normalized TEXT NOT NULL,
    amount REAL NOT NULL,
    token_symbol TEXT NOT NULL DEFAULT 'GRAM',
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VERIFIED', 'FAILED', 'REJECTED')),
    tx_hash TEXT NOT NULL DEFAULT '',
    tx_lt TEXT NOT NULL DEFAULT '',
    boc_hash TEXT NOT NULL DEFAULT '',
    verified_on_chain INTEGER NOT NULL DEFAULT 0,
    chain_network TEXT NOT NULL DEFAULT 'mainnet',
    receiver_address TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_duo_tx_hash_unique
    ON duo_activations(tx_hash)
    WHERE tx_hash != ''`,
  `CREATE TABLE IF NOT EXISTS duo_distributions (
    id TEXT PRIMARY KEY,
    activation_id TEXT NOT NULL REFERENCES duo_activations(id) ON DELETE CASCADE,
    recipient_role TEXT NOT NULL CHECK (recipient_role IN ('direct_referrer', 'second_upline', 'protocol_pool', 'unallocated_hold')),
    recipient_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    recipient_member_id INTEGER NOT NULL DEFAULT 0,
    recipient_wallet TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL,
    token_symbol TEXT NOT NULL DEFAULT 'GRAM',
    status TEXT NOT NULL CHECK (status IN ('COMPLETED', 'PENDING_ONCHAIN', 'UNDEPLOYED_CONTRACT', 'HELD', 'FAILED')),
    tx_hash TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(activation_id, recipient_role)
  )`,
  `CREATE TABLE IF NOT EXISTS nft_mining_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cycle_number INTEGER NOT NULL DEFAULT 1,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    duration_days INTEGER NOT NULL DEFAULT 30,
    reward_amount REAL NOT NULL DEFAULT 0,
    claimed_amount REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CLAIMABLE', 'CLAIM_PENDING', 'CLAIMED', 'PAUSED')),
    claim_tx_hash TEXT NOT NULL DEFAULT '',
    claimed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, cycle_number)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mining_sessions_user ON nft_mining_sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS nft_claims (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL UNIQUE REFERENCES nft_mining_sessions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL,
    wallet_address TEXT NOT NULL,
    amount REAL NOT NULL,
    token_symbol TEXT NOT NULL DEFAULT 'ROXEN',
    status TEXT NOT NULL DEFAULT 'PENDING_ONCHAIN' CHECK (status IN ('PENDING_ONCHAIN', 'VERIFIED', 'FAILED')),
    tx_hash TEXT NOT NULL DEFAULT '',
    verified_on_chain INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_nft_claims_tx_hash_unique
    ON nft_claims(tx_hash)
    WHERE tx_hash != ''`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    task_type TEXT NOT NULL DEFAULT 'link_visit' CHECK (task_type IN ('telegram_join', 'link_visit', 'social', 'custom')),
    action_url TEXT NOT NULL DEFAULT '',
    reward_roxen REAL NOT NULL DEFAULT 0,
    max_completions INTEGER NOT NULL DEFAULT 0,
    current_completions INTEGER NOT NULL DEFAULT 0,
    requires_duo INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'ENDED')),
    created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS task_submissions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL,
    proof_text TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reward_roxen REAL NOT NULL DEFAULT 0,
    reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    review_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(task_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_task_submissions_task ON task_submissions(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_task_submissions_user ON task_submissions(user_id)`,
  `CREATE TABLE IF NOT EXISTS airdrop_campaigns (
    id TEXT PRIMARY KEY,
    campaign_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    token_symbol TEXT NOT NULL DEFAULT '',
    allocation_per_referral REAL,
    min_direct_referrals INTEGER NOT NULL DEFAULT 1,
    require_duo_active INTEGER NOT NULL DEFAULT 0,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'ENDED')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reward_periods (
    id TEXT PRIMARY KEY,
    period_code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    available_distribution_amount REAL NOT NULL DEFAULT 0,
    total_eligible_mining_tokens REAL NOT NULL DEFAULT 0,
    participating_users_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'CALCULATED' CHECK (status IN ('DRAFT', 'CALCULATED', 'APPROVED', 'DISTRIBUTED')),
    approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reward_payouts (
    id TEXT PRIMARY KEY,
    payout_code TEXT NOT NULL UNIQUE,
    period_id TEXT NOT NULL REFERENCES reward_periods(id) ON DELETE CASCADE,
    period_code TEXT NOT NULL,
    period_label TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL,
    display_name TEXT NOT NULL,
    eligible_mining_tokens REAL NOT NULL DEFAULT 0,
    total_pool_mining_tokens REAL NOT NULL DEFAULT 0,
    available_gram_pool REAL NOT NULL DEFAULT 0,
    calculated_gram_reward REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'CALCULATED' CHECK (status IN ('CALCULATED', 'APPROVED', 'PAID', 'REJECTED')),
    tx_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(period_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    tx_code TEXT NOT NULL UNIQUE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    member_id INTEGER NOT NULL DEFAULT 0,
    type TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    token_symbol TEXT NOT NULL DEFAULT 'GRAM',
    status TEXT NOT NULL,
    tx_hash TEXT NOT NULL DEFAULT '',
    wallet_address TEXT NOT NULL DEFAULT '',
    related_member_id INTEGER,
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_idempotency
    ON transactions(idempotency_key)
    WHERE idempotency_key != ''`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_created ON transactions(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    actor_label TEXT NOT NULL,
    actor_role TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    bucket_key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL
  )`,
];

const MIGRATION_0002_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS admin_credentials (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_credentials_email ON admin_credentials(email)`,
];

const MIGRATION_0003_STATEMENTS: readonly string[] = [
  `CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id)`,
  `CREATE INDEX IF NOT EXISTS idx_admin_login_codes_tg ON admin_login_codes(telegram_id)`,
  `INSERT OR IGNORE INTO counters (name, value) VALUES ('member_id', 0)`,
  `UPDATE counters SET value = MAX(value, COALESCE((SELECT MAX(member_id) FROM users), 0)) WHERE name = 'member_id'`,
  `INSERT OR IGNORE INTO bootstrap_lock (id, locked) VALUES ('admin_bootstrap', 0)`,
  `INSERT OR IGNORE INTO protocol_settings (
    id,
    platform_name,
    ton_network,
    ton_chain_id,
    ton_explorer_url,
    duo_activation_price,
    mining_duration_days,
    updated_at
  ) VALUES (
    'global',
    'ROXEN',
    'mainnet',
    '-239',
    'https://tonviewer.com',
    0.25,
    30,
    datetime('now')
  )`,
];

const MIGRATIONS: readonly MigrationDefinition[] = [
  {
    version: '0001_init',
    description: 'Core ROXEN Protocol tables, referrals, DUO splits, mining, tasks, and payouts',
    statements: MIGRATION_0001_STATEMENTS,
  },
  {
    version: '0002_web_auth',
    description: 'Standalone web administrator credentials (email + PBKDF2-SHA256)',
    statements: MIGRATION_0002_STATEMENTS,
  },
  {
    version: '0003_telegram_and_schema_parity',
    description: 'Migration ledger, Telegram Mini App & Bot code indexes, and additive parity',
    statements: MIGRATION_0003_STATEMENTS,
    additiveColumns: [
      { table: 'users', column: 'telegram_username', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'users', column: 'telegram_first_name', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'users', column: 'telegram_last_name', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'users', column: 'telegram_photo_url', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'users', column: 'avatar_url', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'users', column: 'wallet_public_key', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'users', column: 'wallet_verified_at', definition: 'TEXT' },
      { table: 'users', column: 'last_mining_accrual_at', definition: 'TEXT' },
      { table: 'sessions', column: 'auth_method', definition: "TEXT NOT NULL DEFAULT 'telegram_webapp'" },
      { table: 'sessions', column: 'revoked_at', definition: 'TEXT' },
      { table: 'protocol_settings', column: 'telegram_url', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'protocol_settings', column: 'telegram_bot_username', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'protocol_settings', column: 'tonconnect_manifest_url', definition: "TEXT NOT NULL DEFAULT ''" },
      { table: 'protocol_settings', column: 'allow_shared_wallets', definition: 'INTEGER NOT NULL DEFAULT 0' },
      { table: 'protocol_settings', column: 'mining_max_reward_per_user', definition: 'REAL NOT NULL DEFAULT 0' },
      { table: 'protocol_settings', column: 'unallocated_upline_balance', definition: 'REAL NOT NULL DEFAULT 0' },
      { table: 'admin_roles', column: 'granted_by_user_id', definition: 'TEXT REFERENCES users(id) ON DELETE SET NULL' },
      { table: 'tasks', column: 'requires_duo', definition: 'INTEGER NOT NULL DEFAULT 0' },
      { table: 'tasks', column: 'max_completions', definition: 'INTEGER NOT NULL DEFAULT 0' },
      { table: 'tasks', column: 'current_completions', definition: 'INTEGER NOT NULL DEFAULT 0' },
    ],
  },
];

const REQUIRED_TABLES = [
  'schema_migrations',
  'counters',
  'bootstrap_lock',
  'users',
  'sessions',
  'wallet_nonces',
  'admin_login_codes',
  'admin_roles',
  'admin_credentials',
  'protocol_settings',
  'referrals',
  'duo_activations',
  'duo_distributions',
  'nft_mining_sessions',
  'nft_claims',
  'tasks',
  'task_submissions',
  'airdrop_campaigns',
  'reward_periods',
  'reward_payouts',
  'transactions',
  'audit_logs',
  'rate_limits',
] as const;

const ALLOWED_TABLES_SET = new Set<string>(REQUIRED_TABLES);

const initializedDbs = new WeakSet<D1Database>();
const pendingInits = new WeakMap<D1Database, Promise<void>>();

async function ensureAdditiveColumns(
  db: D1Database,
  columns: readonly { table: string; column: string; definition: string }[],
): Promise<void> {
  const columnsByTable = new Map<string, Set<string>>();

  for (const patch of columns) {
    if (
      !SAFE_SQL_IDENT.test(patch.table) ||
      !SAFE_SQL_IDENT.test(patch.column) ||
      !ALLOWED_TABLES_SET.has(patch.table)
    ) {
      throw new Error(`Disallowed schema patch identifier: ${patch.table}.${patch.column}`);
    }

    let existingCols = columnsByTable.get(patch.table);
    if (!existingCols) {
      const info = await db.prepare(`PRAGMA table_info("${patch.table}")`).all<{ name: string }>();
      existingCols = new Set(info.results.map((r) => String(r.name)));
      columnsByTable.set(patch.table, existingCols);
    }

    if (!existingCols.has(patch.column)) {
      await db
        .prepare(`ALTER TABLE "${patch.table}" ADD COLUMN "${patch.column}" ${patch.definition}`)
        .run();
      existingCols.add(patch.column);
    }
  }
}

export async function ensureDatabaseSchema(db: D1Database): Promise<void> {
  if (initializedDbs.has(db)) {
    return;
  }

  const existingPromise = pendingInits.get(db);
  if (existingPromise) {
    return existingPromise;
  }

  const initPromise = (async () => {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          description TEXT NOT NULL,
          applied_at TEXT NOT NULL
        )`,
      )
      .run();

    const placeholders = REQUIRED_TABLES.map(() => '?').join(', ');
    const tableCheck = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`,
      )
      .bind(...REQUIRED_TABLES)
      .first<{ cnt: number }>();

    const appliedRes = await db
      .prepare(`SELECT version FROM schema_migrations`)
      .all<{ version: string }>();
    const appliedVersions = new Set(appliedRes.results.map((r) => r.version));

    const needsRepair =
      Number(tableCheck?.cnt || 0) < REQUIRED_TABLES.length ||
      MIGRATIONS.some((m) => !appliedVersions.has(m.version));

    if (needsRepair) {
      for (const migration of MIGRATIONS) {
        if (migration.statements.length > 0) {
          await db.batch(migration.statements.map((sql) => db.prepare(sql)));
        }
        if (migration.additiveColumns && migration.additiveColumns.length > 0) {
          await ensureAdditiveColumns(db, migration.additiveColumns);
        }
        await db
          .prepare(
            `INSERT OR IGNORE INTO schema_migrations (version, description, applied_at)
             VALUES (?, ?, ?)`,
          )
          .bind(migration.version, migration.description, new Date().toISOString())
          .run();
      }
    }

    initializedDbs.add(db);
  })();

  pendingInits.set(db, initPromise);
  try {
    await initPromise;
  } finally {
    pendingInits.delete(db);
  }
}

export async function getMigrationStatus(db: D1Database): Promise<MigrationStatusReport> {
  await ensureDatabaseSchema(db);

  const appliedRes = await db
    .prepare(
      `SELECT version, description, applied_at FROM schema_migrations ORDER BY version ASC`,
    )
    .all<{ version: string; description: string; applied_at: string }>();

  const tablesRes = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_cf_KV'`,
    )
    .first<{ cnt: number }>();

  const latest = appliedRes.results[appliedRes.results.length - 1]?.version || '0000';

  return {
    schemaVersion: latest,
    tableCount: Number(tablesRes?.cnt || 0),
    migrationsApplied: appliedRes.results.map((row) => ({
      version: row.version,
      description: row.description,
      appliedAt: row.applied_at,
    })),
  };
}
