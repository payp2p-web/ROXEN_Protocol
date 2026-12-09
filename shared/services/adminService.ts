import { validateImageFile } from '../domain';
import {
  mapAdminRoleRow,
  mapAppSettingsRow,
  mapAuditLogRow,
  mapCampaignRow,
  mapDuoRow,
  mapProfileRow,
  mapRewardPayoutRow,
  mapRewardPeriodRow,
  mapTransactionRow,
  type DbRow,
} from '../mappers';
import { invokeEdgeFunction, requireSupabase } from '../supabase';
import {
  AccountStatus,
  type AdminRecord,
  AdminRole,
  type AirdropCampaign,
  type AuditLogRecord,
  type DuoRecord,
  type MiningRatesConfig,
  type PlatformConfig,
  type RewardPayout,
  type RewardPeriod,
  type RewardPoolConfig,
  type TransactionRecord,
  type UserProfile,
} from '../types';

export interface ServerOnChainVerificationResult {
  verified: boolean;
  status: 'VERIFIED' | 'PENDING' | 'FAILED' | 'UNCONFIGURED' | 'INVALID';
  message: string;
  blockNumber?: number;
}

export async function checkIsAuthorizedAdmin(): Promise<{
  authorized: boolean;
  role: AdminRole | null;
}> {
  try {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_my_admin_role');
    if (error || !data) {
      return { authorized: false, role: null };
    }
    const roleStr = String(data).toUpperCase();
    if (
      roleStr === AdminRole.SUPER_ADMIN ||
      roleStr === AdminRole.ADMIN ||
      roleStr === AdminRole.AUDITOR
    ) {
      return { authorized: true, role: roleStr as AdminRole };
    }
    return { authorized: false, role: null };
  } catch {
    return { authorized: false, role: null };
  }
}

export async function fetchAllUsersAdmin(): Promise<UserProfile[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .order('user_id', { ascending: true })
    .limit(500);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapProfileRow);
}

export async function fetchAllTransactionsAdmin(): Promise<TransactionRecord[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('transactions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapTransactionRow);
}

export async function fetchAllDuosAdmin(): Promise<DuoRecord[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('duos')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapDuoRow);
}

export async function fetchAllAuditLogsAdmin(): Promise<AuditLogRecord[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapAuditLogRow);
}

export async function fetchAllAdmins(): Promise<AdminRecord[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('admin_roles')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(100);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapAdminRoleRow);
}

export async function fetchAdminSettingsBundle(): Promise<{
  platformConfig: PlatformConfig;
  miningRates: MiningRatesConfig;
  rewardPool: RewardPoolConfig;
}> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('app_settings')
    .select('*')
    .eq('id', 'global')
    .single();

  if (error || !data) throw new Error(error?.message || 'Unable to load app settings.');
  return mapAppSettingsRow(data as DbRow);
}

export async function fetchAllCampaignsAdmin(): Promise<AirdropCampaign[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('airdrop_campaigns')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapCampaignRow);
}

export async function fetchAllRewardPeriodsAdmin(): Promise<RewardPeriod[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('reward_periods')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapRewardPeriodRow);
}

export async function fetchPayoutsForPeriod(periodCode: string): Promise<RewardPayout[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('reward_payouts')
    .select('*')
    .eq('period_code', periodCode)
    .order('calculated_gram_reward', { ascending: false })
    .limit(500);

  if (error) throw new Error(error.message);
  return ((data || []) as DbRow[]).map(mapRewardPayoutRow);
}

export async function savePlatformConfig(
  config: Omit<PlatformConfig, 'updatedAt' | 'updatedByUid'>,
  summary: string,
): Promise<void> {
  await invokeEdgeFunction('admin-actions', {
    action: 'save_platform_config',
    config,
    summary,
  });
}

export async function uploadPlatformLogo(file: File): Promise<string> {
  if (file.type !== 'image/svg+xml') {
    const validationErr = validateImageFile(file);
    if (validationErr) throw new Error(validationErr);
  } else if (file.size > 2 * 1024 * 1024) {
    throw new Error('Logo exceeds the 2 MB maximum file size.');
  }

  const client = requireSupabase();
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const objectPath = `roxen_logo_${Date.now()}.${ext}`;

  const { error: upErr } = await client.storage
    .from('branding')
    .upload(objectPath, file, {
      contentType: file.type,
      cacheControl: '86400',
      upsert: true,
    });

  if (upErr) throw new Error(upErr.message);

  const { data } = client.storage.from('branding').getPublicUrl(objectPath);
  return data.publicUrl;
}

export async function saveMiningRates(rates: Record<string, number>): Promise<void> {
  await invokeEdgeFunction('admin-actions', {
    action: 'save_mining_rates',
    rates,
  });
}

export async function toggleUserSuspension(
  targetUser: UserProfile,
  reason: string,
): Promise<AccountStatus> {
  const res = await invokeEdgeFunction<{ status: AccountStatus }>('admin-actions', {
    action: 'toggle_user_suspension',
    targetUid: targetUser.uid,
    reason,
  });
  return res.status;
}

export async function verifyDuoPaymentRpcOnServer(
  txCode: string,
): Promise<ServerOnChainVerificationResult> {
  const res = await invokeEdgeFunction<{ result: ServerOnChainVerificationResult }>(
    'verify-duo-payment',
    { action: 'verify_rpc', txCode },
  );
  return res.result;
}

export async function approveDuoActivationTransaction(
  txRecord: TransactionRecord,
  verificationNote: string,
): Promise<ServerOnChainVerificationResult> {
  const res = await invokeEdgeFunction<{
    status: string;
    rpcResult: ServerOnChainVerificationResult;
  }>('verify-duo-payment', {
    action: 'approve',
    txCode: txRecord.txId,
    note: verificationNote,
  });
  return res.rpcResult;
}

export async function rejectDuoActivationTransaction(
  txRecord: TransactionRecord,
  reason: string,
): Promise<void> {
  await invokeEdgeFunction('verify-duo-payment', {
    action: 'reject',
    txCode: txRecord.txId,
    note: reason,
  });
}

export async function recordCommissionPayoutHash(
  txRecord: TransactionRecord,
  payoutTxHash: string,
): Promise<void> {
  await invokeEdgeFunction('admin-actions', {
    action: 'record_payout_hash',
    txCode: txRecord.txId,
    payoutTxHash: payoutTxHash.trim(),
  });
}

export async function runMiningAccrualCycle(): Promise<{
  accruedUsers: number;
  unlockedUsers: number;
  totalTokensAccrued: number;
  skippedUnconfigured: number;
}> {
  return invokeEdgeFunction('admin-actions', {
    action: 'run_mining_accrual',
  });
}

export async function saveAirdropCampaign(
  campaign: Omit<AirdropCampaign, 'campaignId' | 'createdAt' | 'updatedAt'> & { campaignId?: string },
): Promise<string> {
  const res = await invokeEdgeFunction<{ campaignId: string }>('admin-actions', {
    action: 'save_airdrop_campaign',
    campaign,
  });
  return res.campaignId;
}

export async function recalculateAirdropAllocations(
  campaign: AirdropCampaign,
): Promise<number> {
  const res = await invokeEdgeFunction<{ updatedCount: number }>('admin-actions', {
    action: 'sync_airdrop_entitlements',
    campaignId: campaign.campaignId,
  });
  return res.updatedCount;
}

export async function createAndCalculateRewardPeriod(params: {
  label: string;
  startDate: string;
  endDate: string;
  availableDistributionAmount: number;
}): Promise<{ periodId: string; payoutsCount: number; totalMiningTokens: number }> {
  return invokeEdgeFunction('admin-actions', {
    action: 'create_reward_period',
    label: params.label,
    startDate: params.startDate,
    endDate: params.endDate,
    availableDistributionAmount: params.availableDistributionAmount,
  });
}

export async function approveAndDistributeRewardPeriod(params: {
  period: RewardPeriod;
  txHash: string;
}): Promise<void> {
  await invokeEdgeFunction('admin-actions', {
    action: 'distribute_reward_period',
    periodId: params.period.periodId,
    txHash: params.txHash.trim(),
  });
}

export async function grantAdminRole(params: {
  uid: string;
  email: string;
  role: AdminRole;
}): Promise<void> {
  await invokeEdgeFunction('admin-actions', {
    action: 'grant_admin_role',
    uid: params.uid.trim(),
    email: params.email.trim(),
    role: params.role,
  });
}

export async function revokeAdminRole(
  targetUid: string,
  targetEmail: string,
): Promise<void> {
  await invokeEdgeFunction('admin-actions', {
    action: 'revoke_admin_role',
    uid: targetUid,
    email: targetEmail,
  });
}
