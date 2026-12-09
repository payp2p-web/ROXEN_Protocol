-- ROXEN Platform: Complete PostgreSQL Schema, Atomic Functions, Triggers, and Strict RLS
-- Replaces legacy Firebase Auth, Firestore, and Security Rules completely.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. SEQUENTIAL PERMANENT USER ID SEQUENCE (Starts at 1 for first user/owner)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.user_id_seq
  AS BIGINT
  START WITH 1
  INCREMENT BY 1
  MINVALUE 1
  NO MAXVALUE
  CACHE 1;

-- ============================================================================
-- 2. CORE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  user_id BIGINT UNIQUE NOT NULL DEFAULT nextval('public.user_id_seq'),
  display_name TEXT NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 40),
  default_username TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  wallet_address TEXT NOT NULL DEFAULT '',
  wallet_normalized TEXT NOT NULL DEFAULT '',
  wallet_public_key TEXT NOT NULL DEFAULT '',
  wallet_verified_at TIMESTAMPTZ,
  referred_by_uuid UUID REFERENCES public.profiles(id),
  referred_by_user_id BIGINT NOT NULL DEFAULT 0,
  second_upline_uuid UUID REFERENCES public.profiles(id),
  second_upline_user_id BIGINT NOT NULL DEFAULT 0,
  network_depth INTEGER NOT NULL DEFAULT 0 CHECK (network_depth >= 0),
  duo_status TEXT NOT NULL DEFAULT 'INACTIVE' CHECK (duo_status IN ('INACTIVE', 'PENDING', 'ACTIVE')),
  duo_activated_at TIMESTAMPTZ,
  nft_level INTEGER NOT NULL DEFAULT 0 CHECK (nft_level >= 0),
  direct_partners_count INTEGER NOT NULL DEFAULT 0 CHECK (direct_partners_count >= 0),
  total_team_count INTEGER NOT NULL DEFAULT 0 CHECK (total_team_count >= 0),
  mining_token_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (mining_token_balance >= 0),
  gram_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (gram_balance >= 0),
  airdrop_eligible_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (airdrop_eligible_balance >= 0),
  airdrop_claimed_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (airdrop_claimed_balance >= 0),
  task_reward_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (task_reward_balance >= 0),
  account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
  last_mining_accrual_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT profiles_no_self_referral CHECK (referred_by_uuid IS NULL OR referred_by_uuid <> id)
);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_wallet_normalized ON public.profiles(wallet_normalized) WHERE wallet_normalized <> '';
CREATE INDEX IF NOT EXISTS idx_profiles_referred_by ON public.profiles(referred_by_uuid);

CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_uuid UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'AUDITOR')),
  granted_by_uuid UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id TEXT PRIMARY KEY DEFAULT 'global' CHECK (id = 'global'),
  platform_name TEXT NOT NULL DEFAULT 'ROXEN',
  logo_url TEXT NOT NULL DEFAULT '',
  telegram_url TEXT NOT NULL DEFAULT '',
  network_name TEXT NOT NULL DEFAULT '',
  chain_id TEXT NOT NULL DEFAULT '',
  rpc_url TEXT NOT NULL DEFAULT '',
  explorer_url TEXT NOT NULL DEFAULT '',
  wallet_connector TEXT NOT NULL DEFAULT 'TON Connect 2.0',
  wallet_connect_project_id TEXT NOT NULL DEFAULT '',
  treasury_wallet_address TEXT NOT NULL DEFAULT '',
  allow_shared_wallets BOOLEAN NOT NULL DEFAULT false,
  reward_token_symbol TEXT NOT NULL DEFAULT 'GRAM',
  reward_token_contract_address TEXT NOT NULL DEFAULT '',
  reward_token_decimals INTEGER CHECK (reward_token_decimals IS NULL OR (reward_token_decimals >= 0 AND reward_token_decimals <= 36)),
  duo_activation_price NUMERIC(20, 6) NOT NULL DEFAULT 0.25,
  mining_token_name TEXT NOT NULL DEFAULT 'ROXEN Coin',
  mining_token_symbol TEXT NOT NULL DEFAULT 'ROXEN',
  mining_token_contract_address TEXT NOT NULL DEFAULT '',
  mining_token_decimals INTEGER CHECK (mining_token_decimals IS NULL OR (mining_token_decimals >= 0 AND mining_token_decimals <= 36)),
  mining_token_supply TEXT NOT NULL DEFAULT '',
  mining_token_network TEXT NOT NULL DEFAULT '',
  withdrawal_min_gram NUMERIC(20, 6),
  withdrawal_min_mining_token NUMERIC(20, 6),
  mining_rates JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_gram_received NUMERIC(20, 6) NOT NULL DEFAULT 0,
  available_pool_balance NUMERIC(20, 6) NOT NULL DEFAULT 0,
  unallocated_upline_balance NUMERIC(20, 6) NOT NULL DEFAULT 0,
  total_gram_distributed NUMERIC(20, 6) NOT NULL DEFAULT 0,
  total_pending_payouts NUMERIC(20, 6) NOT NULL DEFAULT 0,
  updated_by_uuid UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id) VALUES ('global') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.wallet_nonces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nonce TEXT UNIQUE NOT NULL,
  wallet_address TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT 'LOGIN' CHECK (purpose IN ('LOGIN', 'BIND_WALLET')),
  user_uuid UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wallet_nonces_expires ON public.wallet_nonces(expires_at);

CREATE TABLE IF NOT EXISTS public.duos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_uuid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  numeric_user_id BIGINT NOT NULL,
  wallet_address TEXT NOT NULL DEFAULT '',
  amount NUMERIC(20, 6) NOT NULL DEFAULT 0.25 CHECK (amount > 0),
  token_symbol TEXT NOT NULL DEFAULT 'GRAM',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  tx_hash TEXT NOT NULL CHECK (char_length(btrim(tx_hash)) BETWEEN 10 AND 140),
  verified_on_chain BOOLEAN NOT NULL DEFAULT false,
  verification_payload JSONB,
  verified_by_uuid UUID REFERENCES auth.users(id),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_duos_unique_active_tx_hash
  ON public.duos(tx_hash)
  WHERE status IN ('PENDING', 'VERIFIED');
CREATE INDEX IF NOT EXISTS idx_duos_user_uuid ON public.duos(user_uuid);

CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 600),
  action_url TEXT NOT NULL DEFAULT '' CHECK (char_length(action_url) <= 600),
  category TEXT NOT NULL DEFAULT 'SOCIAL' CHECK (category IN ('SOCIAL', 'COMMUNITY', 'CONTENT', 'ONCHAIN', 'OTHER')),
  reward_roxen NUMERIC(20, 6) NOT NULL CHECK (reward_roxen > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_by_uuid UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tasks_status_created ON public.tasks(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.task_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_code TEXT UNIQUE NOT NULL,
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  task_code TEXT NOT NULL,
  task_title TEXT NOT NULL,
  user_uuid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  numeric_user_id BIGINT NOT NULL,
  reward_roxen NUMERIC(20, 6) NOT NULL CHECK (reward_roxen > 0),
  proof_text TEXT NOT NULL DEFAULT '' CHECK (char_length(proof_text) <= 400),
  proof_url TEXT NOT NULL DEFAULT '' CHECK (char_length(proof_url) <= 600),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  admin_note TEXT NOT NULL DEFAULT '' CHECK (char_length(admin_note) <= 300),
  reviewed_by_uuid UUID REFERENCES auth.users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_task_submissions_unique_active
  ON public.task_submissions(task_id, user_uuid)
  WHERE status IN ('PENDING', 'APPROVED');

CREATE INDEX IF NOT EXISTS idx_task_submissions_user_created
  ON public.task_submissions(user_uuid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_task_submissions_status_created
  ON public.task_submissions(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tx_code TEXT UNIQUE NOT NULL,
  user_uuid UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  numeric_user_id BIGINT NOT NULL DEFAULT 0,
  type TEXT NOT NULL CHECK (
    type IN (
      'DUO_ACTIVATION',
      'DIRECT_REFERRAL_COMMISSION',
      'SECOND_LEVEL_COMMISSION',
      'ADMIN_POOL_ALLOCATION',
      'UNALLOCATED_UPLINE_HOLD',
      'MINING_ACCRUAL',
      'NFT_LEVEL_UNLOCK',
      'AIRDROP_ALLOCATION',
      'AIRDROP_CLAIM',
      'TASK_REWARD',
      'XROCK_REWARD',
      'WITHDRAWAL',
      'REFUND_REVERSAL'
    )
  ),
  amount NUMERIC(20, 6) NOT NULL CHECK (amount >= 0),
  token_symbol TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'VERIFIED', 'COMPLETED', 'REJECTED', 'REVERSED')),
  tx_hash TEXT NOT NULL DEFAULT '',
  wallet_address TEXT NOT NULL DEFAULT '',
  related_user_id BIGINT,
  task_submission_id UUID UNIQUE REFERENCES public.task_submissions(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON public.transactions(user_uuid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_type_status ON public.transactions(type, status);

CREATE TABLE IF NOT EXISTS public.referrals (
  member_uuid UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_user_id BIGINT UNIQUE NOT NULL,
  direct_referrer_uuid UUID REFERENCES public.profiles(id),
  direct_referrer_user_id BIGINT NOT NULL DEFAULT 0,
  second_upline_uuid UUID REFERENCES public.profiles(id),
  second_upline_user_id BIGINT NOT NULL DEFAULT 0,
  network_depth INTEGER NOT NULL DEFAULT 0 CHECK (network_depth >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT referrals_no_self_link CHECK (direct_referrer_uuid IS NULL OR direct_referrer_uuid <> member_uuid)
);

CREATE TABLE IF NOT EXISTS public.team_members (
  ancestor_uuid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_uuid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  relative_depth INTEGER NOT NULL CHECK (relative_depth >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ancestor_uuid, member_uuid),
  CONSTRAINT team_members_no_self CHECK (ancestor_uuid <> member_uuid)
);

CREATE INDEX IF NOT EXISTS idx_team_members_ancestor ON public.team_members(ancestor_uuid, relative_depth);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uuid UUID REFERENCES auth.users(id),
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON public.activity_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS public.airdrop_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
  token_symbol TEXT NOT NULL DEFAULT '',
  allocation_per_referral NUMERIC(20, 6) CHECK (allocation_per_referral IS NULL OR allocation_per_referral >= 0),
  min_direct_referrals INTEGER NOT NULL DEFAULT 0 CHECK (min_direct_referrals >= 0),
  require_duo_active BOOLEAN NOT NULL DEFAULT false,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'ENDED')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_code TEXT UNIQUE NOT NULL,
  user_uuid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  numeric_user_id BIGINT NOT NULL,
  wallet_address TEXT NOT NULL DEFAULT '',
  amount NUMERIC(20, 6) NOT NULL CHECK (amount > 0),
  token_symbol TEXT NOT NULL DEFAULT 'GRAM',
  payout_mode TEXT NOT NULL DEFAULT 'AUTO_REFERRAL' CHECK (payout_mode IN ('AUTO_REFERRAL', 'POOL_DISTRIBUTION', 'ADMIN_MANUAL')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'PAID', 'REJECTED', 'DISABLED')),
  tx_hash TEXT NOT NULL DEFAULT '',
  processed_by_uuid UUID REFERENCES auth.users(id),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created ON public.withdrawals(user_uuid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON public.withdrawals(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.reward_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_code TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  available_distribution_amount NUMERIC(20, 6) NOT NULL CHECK (available_distribution_amount > 0),
  total_eligible_mining_tokens NUMERIC(20, 6) NOT NULL DEFAULT 0,
  participating_users_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'CALCULATED' CHECK (status IN ('DRAFT', 'CALCULATED', 'APPROVED', 'DISTRIBUTED')),
  approved_by_uuid UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reward_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_code TEXT UNIQUE NOT NULL,
  period_id UUID NOT NULL REFERENCES public.reward_periods(id) ON DELETE CASCADE,
  period_code TEXT NOT NULL,
  period_label TEXT NOT NULL,
  user_uuid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  numeric_user_id BIGINT NOT NULL,
  display_name TEXT NOT NULL,
  eligible_mining_tokens NUMERIC(20, 6) NOT NULL,
  total_pool_mining_tokens NUMERIC(20, 6) NOT NULL,
  available_gram_pool NUMERIC(20, 6) NOT NULL,
  calculated_gram_reward NUMERIC(20, 6) NOT NULL,
  status TEXT NOT NULL DEFAULT 'CALCULATED' CHECK (status IN ('CALCULATED', 'APPROVED', 'PAID', 'REJECTED')),
  tx_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reward_payouts_user ON public.reward_payouts(user_uuid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reward_payouts_period ON public.reward_payouts(period_id);

-- ============================================================================
-- 3. AUTHORIZATION & IMMUTABILITY HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND lower(coalesce(u.email, '')) = 'sameerad2322@gmail.com'
        AND u.email_confirmed_at IS NOT NULL
    )
    OR EXISTS (
      SELECT 1
      FROM public.admin_roles ar
      WHERE ar.user_uuid = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.get_my_admin_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT COALESCE(
    (
      SELECT 'SUPER_ADMIN'
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND lower(coalesce(u.email, '')) = 'sameerad2322@gmail.com'
        AND u.email_confirmed_at IS NOT NULL
    ),
    (
      SELECT ar.role
      FROM public.admin_roles ar
      WHERE ar.user_uuid = auth.uid()
      LIMIT 1
    )
  );
$$;

-- Prevent normal users from modifying immutable or server-only profile fields directly
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF NEW.id <> OLD.id
    OR NEW.user_id <> OLD.user_id
    OR NEW.default_username <> OLD.default_username
    OR NEW.email <> OLD.email
    OR NEW.wallet_address <> OLD.wallet_address
    OR NEW.wallet_normalized <> OLD.wallet_normalized
    OR NEW.wallet_public_key <> OLD.wallet_public_key
    OR NEW.wallet_verified_at IS DISTINCT FROM OLD.wallet_verified_at
    OR NEW.referred_by_uuid IS DISTINCT FROM OLD.referred_by_uuid
    OR NEW.referred_by_user_id <> OLD.referred_by_user_id
    OR NEW.second_upline_uuid IS DISTINCT FROM OLD.second_upline_uuid
    OR NEW.second_upline_user_id <> OLD.second_upline_user_id
    OR NEW.network_depth <> OLD.network_depth
    OR NEW.duo_status <> OLD.duo_status
    OR NEW.duo_activated_at IS DISTINCT FROM OLD.duo_activated_at
    OR NEW.nft_level <> OLD.nft_level
    OR NEW.direct_partners_count <> OLD.direct_partners_count
    OR NEW.total_team_count <> OLD.total_team_count
    OR NEW.mining_token_balance <> OLD.mining_token_balance
    OR NEW.gram_balance <> OLD.gram_balance
    OR NEW.airdrop_eligible_balance <> OLD.airdrop_eligible_balance
    OR NEW.airdrop_claimed_balance <> OLD.airdrop_claimed_balance
    OR NEW.task_reward_balance <> OLD.task_reward_balance
    OR NEW.account_status <> OLD.account_status
    OR NEW.last_mining_accrual_at IS DISTINCT FROM OLD.last_mining_accrual_at
  THEN
    RAISE EXCEPTION 'Direct modification of restricted profile fields is prohibited.';
  END IF;

  NEW.display_name := left(btrim(NEW.display_name), 40);
  IF char_length(NEW.display_name) < 1 THEN
    RAISE EXCEPTION 'Display name cannot be empty.';
  END IF;

  NEW.avatar_url := btrim(coalesce(NEW.avatar_url, ''));
  IF char_length(NEW.avatar_url) > 600 THEN
    RAISE EXCEPTION 'Avatar URL exceeds maximum length.';
  END IF;
  IF NEW.avatar_url <> '' AND NEW.avatar_url !~* '^https?://' THEN
    RAISE EXCEPTION 'Avatar URL must use http or https.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_sensitive_columns();

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_roles_updated_at ON public.admin_roles;
CREATE TRIGGER trg_admin_roles_updated_at BEFORE UPDATE ON public.admin_roles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at BEFORE UPDATE ON public.app_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_duos_updated_at ON public.duos;
CREATE TRIGGER trg_duos_updated_at BEFORE UPDATE ON public.duos FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_task_submissions_updated_at ON public.task_submissions;
CREATE TRIGGER trg_task_submissions_updated_at BEFORE UPDATE ON public.task_submissions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_updated_at BEFORE UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_airdrop_campaigns_updated_at ON public.airdrop_campaigns;
CREATE TRIGGER trg_airdrop_campaigns_updated_at BEFORE UPDATE ON public.airdrop_campaigns FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_withdrawals_updated_at ON public.withdrawals;
CREATE TRIGGER trg_withdrawals_updated_at BEFORE UPDATE ON public.withdrawals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reward_periods_updated_at ON public.reward_periods;
CREATE TRIGGER trg_reward_periods_updated_at BEFORE UPDATE ON public.reward_periods FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reward_payouts_updated_at ON public.reward_payouts;
CREATE TRIGGER trg_reward_payouts_updated_at BEFORE UPDATE ON public.reward_payouts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Safe public referrer lookup by numeric User ID (returns zero PII)
CREATE OR REPLACE FUNCTION public.lookup_referrer_by_user_id(p_user_id BIGINT)
RETURNS TABLE (
  member_uuid UUID,
  member_user_id BIGINT,
  display_name TEXT,
  network_depth INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.user_id, p.display_name, p.network_depth
  FROM public.profiles p
  WHERE p.user_id = p_user_id
  LIMIT 1;
$$;

-- Safe downstream team query for the signed-in user (returns zero PII or balances)
CREATE OR REPLACE FUNCTION public.get_my_team_members()
RETURNS TABLE (
  id UUID,
  user_id BIGINT,
  display_name TEXT,
  default_username TEXT,
  avatar_url TEXT,
  referred_by_uuid UUID,
  referred_by_user_id BIGINT,
  second_upline_uuid UUID,
  second_upline_user_id BIGINT,
  network_depth INTEGER,
  duo_status TEXT,
  nft_level INTEGER,
  direct_partners_count INTEGER,
  total_team_count INTEGER,
  account_status TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.user_id,
    p.display_name,
    p.default_username,
    p.avatar_url,
    p.referred_by_uuid,
    p.referred_by_user_id,
    p.second_upline_uuid,
    p.second_upline_user_id,
    p.network_depth,
    p.duo_status,
    p.nft_level,
    p.direct_partners_count,
    p.total_team_count,
    p.account_status,
    p.created_at
  FROM public.team_members tm
  JOIN public.profiles p ON p.id = tm.member_uuid
  WHERE tm.ancestor_uuid = auth.uid()
  ORDER BY tm.relative_depth ASC, p.user_id ASC
  LIMIT 250;
$$;

-- Atomic profile + sequential User ID + referral + team closure registration (service_role only)
CREATE OR REPLACE FUNCTION public.register_user_atomic(
  p_user_uuid UUID,
  p_email TEXT,
  p_wallet_address TEXT,
  p_wallet_normalized TEXT,
  p_wallet_public_key TEXT,
  p_referral_user_id BIGINT DEFAULT NULL,
  p_allow_shared_wallets BOOLEAN DEFAULT false
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.profiles;
  v_ref public.profiles;
  v_next_id BIGINT;
  v_default_name TEXT;
  v_depth INTEGER := 0;
  v_second_uuid UUID := NULL;
  v_second_user_id BIGINT := 0;
  v_wallet_owner UUID;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized direct RPC call.';
  END IF;

  SELECT * INTO v_existing FROM public.profiles WHERE id = p_user_uuid;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  IF p_wallet_normalized <> '' AND NOT p_allow_shared_wallets THEN
    SELECT id INTO v_wallet_owner
    FROM public.profiles
    WHERE wallet_normalized = p_wallet_normalized AND id <> p_user_uuid
    LIMIT 1;
    IF v_wallet_owner IS NOT NULL THEN
      RAISE EXCEPTION 'This TON wallet address is already registered to another ROXEN account.';
    END IF;
  END IF;

  IF p_referral_user_id IS NOT NULL AND p_referral_user_id >= 1 THEN
    SELECT * INTO v_ref FROM public.profiles WHERE user_id = p_referral_user_id LIMIT 1;
    IF FOUND AND v_ref.id <> p_user_uuid THEN
      v_depth := v_ref.network_depth + 1;
      v_second_uuid := v_ref.referred_by_uuid;
      v_second_user_id := v_ref.referred_by_user_id;
    ELSE
      v_ref := NULL;
    END IF;
  END IF;

  v_next_id := nextval('public.user_id_seq');
  v_default_name := 'User' || v_next_id::TEXT;

  INSERT INTO public.profiles (
    id,
    user_id,
    display_name,
    default_username,
    email,
    wallet_address,
    wallet_normalized,
    wallet_public_key,
    wallet_verified_at,
    referred_by_uuid,
    referred_by_user_id,
    second_upline_uuid,
    second_upline_user_id,
    network_depth
  )
  VALUES (
    p_user_uuid,
    v_next_id,
    v_default_name,
    v_default_name,
    left(coalesce(p_email, ''), 200),
    left(coalesce(p_wallet_address, ''), 100),
    left(coalesce(p_wallet_normalized, ''), 100),
    left(coalesce(p_wallet_public_key, ''), 128),
    CASE WHEN coalesce(p_wallet_normalized, '') <> '' THEN now() ELSE NULL END,
    v_ref.id,
    coalesce(v_ref.user_id, 0),
    v_second_uuid,
    v_second_user_id,
    v_depth
  )
  RETURNING * INTO v_existing;

  -- First registered account (user_id = 1) automatically receives SUPER_ADMIN role
  IF v_next_id = 1 THEN
    INSERT INTO public.admin_roles (user_uuid, email, role, granted_by_uuid)
    VALUES (p_user_uuid, left(coalesce(p_email, ''), 200), 'SUPER_ADMIN', p_user_uuid)
    ON CONFLICT (user_uuid) DO NOTHING;
  END IF;

  INSERT INTO public.referrals (
    member_uuid,
    member_user_id,
    direct_referrer_uuid,
    direct_referrer_user_id,
    second_upline_uuid,
    second_upline_user_id,
    network_depth
  )
  VALUES (
    v_existing.id,
    v_existing.user_id,
    v_ref.id,
    coalesce(v_ref.user_id, 0),
    v_second_uuid,
    v_second_user_id,
    v_depth
  );

  IF v_ref.id IS NOT NULL THEN
    -- Direct parent link (depth 1)
    INSERT INTO public.team_members (ancestor_uuid, member_uuid, relative_depth)
    VALUES (v_ref.id, v_existing.id, 1)
    ON CONFLICT DO NOTHING;

    -- All indirect ancestors inherited from direct parent
    INSERT INTO public.team_members (ancestor_uuid, member_uuid, relative_depth)
    SELECT tm.ancestor_uuid, v_existing.id, tm.relative_depth + 1
    FROM public.team_members tm
    WHERE tm.member_uuid = v_ref.id
    ON CONFLICT DO NOTHING;

    -- Increment direct partner count on immediate referrer
    UPDATE public.profiles
    SET direct_partners_count = direct_partners_count + 1,
        total_team_count = total_team_count + 1,
        updated_at = now()
    WHERE id = v_ref.id;

    -- Increment total team count on all indirect ancestors
    UPDATE public.profiles p
    SET total_team_count = p.total_team_count + 1,
        updated_at = now()
    FROM public.team_members tm
    WHERE tm.member_uuid = v_existing.id
      AND tm.ancestor_uuid = p.id
      AND tm.relative_depth >= 2;
  END IF;

  RETURN v_existing;
END;
$$;

-- Atomic server-side task reward approval (service_role only)
CREATE OR REPLACE FUNCTION public.approve_task_submission(
  p_submission_id UUID,
  p_admin_uuid UUID,
  p_admin_email TEXT,
  p_note TEXT DEFAULT ''
)
RETURNS public.task_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.task_submissions;
  v_task public.tasks;
  v_profile public.profiles;
  v_reward NUMERIC(20, 6);
  v_symbol TEXT := 'ROXEN';
  v_tx_code TEXT;
  v_now TIMESTAMPTZ := now();
  v_clean_note TEXT;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized direct RPC call.';
  END IF;

  SELECT * INTO v_sub
  FROM public.task_submissions
  WHERE id = p_submission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task submission not found.';
  END IF;

  IF v_sub.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Task submission is already %. Duplicate reward blocked.', v_sub.status;
  END IF;

  IF EXISTS (SELECT 1 FROM public.transactions WHERE task_submission_id = v_sub.id) THEN
    RAISE EXCEPTION 'A reward transaction already exists for this task submission.';
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = v_sub.task_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated task no longer exists.';
  END IF;

  v_reward := round(v_task.reward_roxen::numeric, 6);
  IF v_reward <= 0 THEN
    RAISE EXCEPTION 'Task reward amount must be greater than zero.';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_sub.user_uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile not found.';
  END IF;

  IF v_profile.account_status = 'SUSPENDED' THEN
    RAISE EXCEPTION 'Cannot credit task rewards to a suspended account.';
  END IF;

  SELECT coalesce(nullif(btrim(mining_token_symbol), ''), 'ROXEN')
  INTO v_symbol
  FROM public.app_settings
  WHERE id = 'global';

  v_clean_note := left(btrim(coalesce(p_note, '')), 300);

  UPDATE public.profiles
  SET mining_token_balance = round((mining_token_balance + v_reward)::numeric, 6),
      task_reward_balance = round((task_reward_balance + v_reward)::numeric, 6),
      updated_at = v_now
  WHERE id = v_profile.id;

  UPDATE public.task_submissions
  SET status = 'APPROVED',
      reward_roxen = v_reward,
      task_title = v_task.title,
      admin_note = v_clean_note,
      reviewed_by_uuid = p_admin_uuid,
      reviewed_at = v_now,
      updated_at = v_now
  WHERE id = v_sub.id
  RETURNING * INTO v_sub;

  v_tx_code := 'task_' || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.transactions (
    tx_code,
    user_uuid,
    numeric_user_id,
    type,
    amount,
    token_symbol,
    status,
    tx_hash,
    wallet_address,
    related_user_id,
    task_submission_id,
    notes,
    created_at,
    updated_at
  )
  VALUES (
    v_tx_code,
    v_profile.id,
    v_profile.user_id,
    'TASK_REWARD',
    v_reward,
    left(v_symbol, 24),
    'COMPLETED',
    '',
    coalesce(v_profile.wallet_address, ''),
    NULL,
    v_sub.id,
    left('Task approved: ' || v_task.title || CASE WHEN v_clean_note <> '' THEN ' — ' || v_clean_note ELSE '' END, 300),
    v_now,
    v_now
  );

  INSERT INTO public.activity_logs (
    actor_uuid,
    actor_email,
    action,
    target_type,
    target_id,
    summary,
    metadata
  )
  VALUES (
    p_admin_uuid,
    left(coalesce(p_admin_email, p_admin_uuid::text), 200),
    'APPROVE_TASK_SUBMISSION',
    'task_submission',
    v_sub.submission_code,
    left('Approved task "' || v_task.title || '" for User ID ' || v_profile.user_id::text || ' and credited ' || v_reward::text || ' ' || v_symbol || '.', 400),
    jsonb_build_object('task_id', v_task.id, 'reward_roxen', v_reward, 'user_id', v_profile.user_id)
  );

  RETURN v_sub;
END;
$$;

-- ============================================================================
-- 4. ENABLE ROW LEVEL SECURITY ON EVERY EXPOSED TABLE
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.airdrop_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_payouts ENABLE ROW LEVEL SECURITY;

-- PROFILES policies
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_update_own_safe ON public.profiles;
CREATE POLICY profiles_update_own_safe ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ADMIN_ROLES policies (only admins can view; writes happen via service_role Edge Functions)
DROP POLICY IF EXISTS admin_roles_select_self_or_admin ON public.admin_roles;
CREATE POLICY admin_roles_select_self_or_admin ON public.admin_roles
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

-- APP_SETTINGS policies (public read of platform/branding config; admin/service_role write)
DROP POLICY IF EXISTS app_settings_public_read ON public.app_settings;
CREATE POLICY app_settings_public_read ON public.app_settings
  FOR SELECT TO anon, authenticated
  USING (true);

-- WALLET_NONCES: locked completely against direct client access (Edge Functions use service_role)

-- DUOS policies
DROP POLICY IF EXISTS duos_select_own_or_admin ON public.duos;
CREATE POLICY duos_select_own_or_admin ON public.duos
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

-- TRANSACTIONS policies
DROP POLICY IF EXISTS transactions_select_own_or_admin ON public.transactions;
CREATE POLICY transactions_select_own_or_admin ON public.transactions
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

-- REFERRALS policies
DROP POLICY IF EXISTS referrals_select_own_or_admin ON public.referrals;
CREATE POLICY referrals_select_own_or_admin ON public.referrals
  FOR SELECT TO authenticated
  USING (
    member_uuid = auth.uid()
    OR direct_referrer_uuid = auth.uid()
    OR second_upline_uuid = auth.uid()
    OR public.is_admin()
  );

-- TEAM_MEMBERS policies
DROP POLICY IF EXISTS team_members_select_own_or_admin ON public.team_members;
CREATE POLICY team_members_select_own_or_admin ON public.team_members
  FOR SELECT TO authenticated
  USING (ancestor_uuid = auth.uid() OR member_uuid = auth.uid() OR public.is_admin());

-- ACTIVITY_LOGS policies (admins can read only; strictly append-only via service_role)
DROP POLICY IF EXISTS activity_logs_select_admin ON public.activity_logs;
CREATE POLICY activity_logs_select_admin ON public.activity_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- TASKS policies (users see ACTIVE tasks; admins see all; writes via service_role Edge Functions)
DROP POLICY IF EXISTS tasks_select_active_or_admin ON public.tasks;
CREATE POLICY tasks_select_active_or_admin ON public.tasks
  FOR SELECT TO authenticated
  USING (status = 'ACTIVE' OR public.is_admin());

-- TASK_SUBMISSIONS policies (users see their own submissions; admins see all; writes via service_role)
DROP POLICY IF EXISTS task_submissions_select_own_or_admin ON public.task_submissions;
CREATE POLICY task_submissions_select_own_or_admin ON public.task_submissions
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

-- AIRDROP_CAMPAIGNS policies
DROP POLICY IF EXISTS airdrop_campaigns_select_active_or_admin ON public.airdrop_campaigns;
CREATE POLICY airdrop_campaigns_select_active_or_admin ON public.airdrop_campaigns
  FOR SELECT TO authenticated
  USING (status = 'ACTIVE' OR public.is_admin());

-- WITHDRAWALS policies (read-only for owner/admin; manual withdrawals disabled, writes via service_role)
DROP POLICY IF EXISTS withdrawals_select_own_or_admin ON public.withdrawals;
CREATE POLICY withdrawals_select_own_or_admin ON public.withdrawals
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

-- REWARD_PERIODS policies
DROP POLICY IF EXISTS reward_periods_select_admin ON public.reward_periods;
CREATE POLICY reward_periods_select_admin ON public.reward_periods
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- REWARD_PAYOUTS policies
DROP POLICY IF EXISTS reward_payouts_select_own_or_admin ON public.reward_payouts;
CREATE POLICY reward_payouts_select_own_or_admin ON public.reward_payouts
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

-- Grant execute permissions on public RPC helpers
REVOKE ALL ON FUNCTION public.register_user_atomic(UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_user_atomic(UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.approve_task_submission(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_task_submission(UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.lookup_referrer_by_user_id(BIGINT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_team_members() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_admin_role() TO authenticated;
