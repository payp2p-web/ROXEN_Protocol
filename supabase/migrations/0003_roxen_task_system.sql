-- ROXEN Platform: Additive Task System & Withdrawal Tracking Upgrade (Idempotent)
-- Preserves all existing airdrop_campaigns, balances, and business rules.

-- 1. Ensure balance columns exist on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS airdrop_eligible_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (airdrop_eligible_balance >= 0),
  ADD COLUMN IF NOT EXISTS airdrop_claimed_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (airdrop_claimed_balance >= 0),
  ADD COLUMN IF NOT EXISTS task_reward_balance NUMERIC(20, 6) NOT NULL DEFAULT 0 CHECK (task_reward_balance >= 0);

-- 3. Create tasks & task_submissions tables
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

-- 4. Update transactions table to link task_submission_id while preserving all transaction types
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS task_submission_id UUID UNIQUE REFERENCES public.task_submissions(id) ON DELETE SET NULL;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_type_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_type_check CHECK (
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
  );

-- 5. Update guard trigger so users cannot tamper with task_reward_balance or mining_token_balance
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

-- 6. Atomic server-side task reward approval RPC (service_role only)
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

REVOKE ALL ON FUNCTION public.approve_task_submission(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_task_submission(UUID, UUID, TEXT, TEXT) TO service_role;

-- 7. Enable RLS and Realtime on tasks, task_submissions, and withdrawals
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tasks_select_active_or_admin ON public.tasks;
CREATE POLICY tasks_select_active_or_admin ON public.tasks
  FOR SELECT TO authenticated
  USING (status = 'ACTIVE' OR public.is_admin());

DROP POLICY IF EXISTS task_submissions_select_own_or_admin ON public.task_submissions;
CREATE POLICY task_submissions_select_own_or_admin ON public.task_submissions
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS withdrawals_select_own_or_admin ON public.withdrawals;
CREATE POLICY withdrawals_select_own_or_admin ON public.withdrawals
  FOR SELECT TO authenticated
  USING (user_uuid = auth.uid() OR public.is_admin());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.task_submissions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.withdrawals;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
