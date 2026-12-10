export interface D1RunMeta {
  changes?: number;
  last_row_id?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1RunMeta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec?(query: string): Promise<unknown>;
}

export interface WorkerEnv {
  DB: D1Database;
  SESSION_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ADMIN_BOOTSTRAP_SECRET?: string;
  TON_API_KEY?: string;
  APP_URL?: string;
  ADMIN_URL?: string;
  ALLOWED_ORIGINS?: string;
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
}

export type AdminPermissionRole = 'super_admin' | 'finance_admin' | 'moderator' | 'auditor';

export interface DbUserRow {
  id: string;
  member_id: number;
  telegram_id: string;
  telegram_username: string;
  telegram_first_name: string;
  telegram_last_name: string;
  telegram_photo_url: string;
  display_name: string;
  default_username: string;
  avatar_url: string;
  referred_by_id: string | null;
  referred_by_member_id: number;
  second_upline_id: string | null;
  second_upline_member_id: number;
  network_depth: number;
  wallet_address: string;
  wallet_normalized: string;
  wallet_public_key: string;
  wallet_verified_at: string | null;
  duo_status: 'INACTIVE' | 'PENDING' | 'ACTIVE';
  duo_activated_at: string | null;
  nft_level: number;
  direct_partners_count: number;
  total_team_count: number;
  gram_balance: number;
  mining_token_balance: number;
  task_roxen_balance: number;
  airdrop_eligible_balance: number;
  airdrop_claimed_balance: number;
  account_status: 'ACTIVE' | 'SUSPENDED';
  last_mining_accrual_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbProtocolSettingsRow {
  id: string;
  platform_name: string;
  logo_url: string;
  telegram_url: string;
  telegram_bot_username: string;
  ton_network: 'mainnet' | 'testnet';
  ton_chain_id: string;
  ton_api_endpoint: string;
  ton_explorer_url: string;
  tonconnect_manifest_url: string;
  admin_protocol_wallet: string;
  duo_contract_address: string;
  gram_jetton_master: string;
  gram_decimals: number | null;
  duo_activation_price: number;
  duo_paused: number;
  referral_fallback_policy: 'protocol_pool' | 'unallocated_hold';
  allow_shared_wallets: number;
  roxen_jetton_master: string;
  roxen_decimals: number | null;
  roxen_symbol: string;
  roxen_name: string;
  roxen_total_supply: string;
  mining_pool_allocation: number;
  mining_reward_amount: number;
  mining_duration_days: number;
  mining_paused: number;
  mining_max_reward_per_user: number;
  mining_rates_json: string;
  total_gram_received: number;
  available_pool_balance: number;
  unallocated_upline_balance: number;
  total_gram_distributed: number;
  total_pending_payouts: number;
  updated_at: string;
  updated_by_user_id: string | null;
}

export interface DbMiningSessionRow {
  id: string;
  user_id: string;
  cycle_number: number;
  start_at: string;
  end_at: string;
  duration_days: number;
  reward_amount: number;
  claimed_amount: number;
  status: 'ACTIVE' | 'CLAIMABLE' | 'CLAIM_PENDING' | 'CLAIMED' | 'PAUSED';
  claim_tx_hash: string;
  claimed_at: string | null;
  created_at: string;
  updated_at: string;
}
