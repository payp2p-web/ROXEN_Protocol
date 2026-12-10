import { apiRequest, setAdminSessionToken } from '../api';
import {
  mapAdminRoleRow,
  mapAuditLogRow,
  mapCampaignRow,
  mapDuoDistributionRow,
  mapDuoRow,
  mapRewardPayoutRow,
  mapRewardPeriodRow,
  mapTaskRow,
  mapTaskSubmissionRow,
  mapTransactionRow,
  type DbRow,
} from '../mappers';
import type {
  AccountStatus,
  AdminRecord,
  AdminRole,
  AirdropCampaign,
  AuditLogRecord,
  DuoDistributionRecord,
  DuoRecord,
  MiningRatesConfig,
  PlatformConfig,
  RewardPayout,
  RewardPeriod,
  RewardPoolConfig,
  TaskItem,
  TaskSubmissionItem,
  TonProofPayload,
  TransactionRecord,
  UserProfile,
} from '../types';

export interface AdminSessionPayload {
  token: string;
  expiresAt: string;
  role: AdminRole;
  user: UserProfile;
}

export interface AdminMiningDashboardData {
  liveProtocolWallet: {
    configured: boolean;
    endpointUrl: string;
    walletAddress: string;
    tonBalance: number | null;
    gramBalance: number | null;
    roxenBalance: number | null;
    error?: string;
  };
  accounting: {
    miningPoolAllocation: number;
    miningRewardAmount: number;
    miningDurationDays: number;
    miningPaused: boolean;
    maxRewardPerUser: number;
    totalMined: number;
    totalClaimed: number;
    remainingPool: number;
    activeSessions: number;
  };
  sessions: Array<{
    id: string;
    userId: string;
    memberId: number;
    displayName: string;
    telegramId: string;
    walletAddress: string;
    cycleNumber: number;
    startAt: string;
    endAt: string;
    durationDays: number;
    rewardAmount: number;
    claimedAmount: number;
    status: string;
    claimTxHash: string;
    claimedAt: string | null;
    countdown: {
      stage: number;
      stageCode: string;
      displayText: string;
      claimable: boolean;
    };
  }>;
  claims: Array<{
    id: string;
    session_id: string;
    user_id: string;
    member_id: number;
    wallet_address: string;
    amount: number;
    token_symbol: string;
    status: string;
    tx_hash: string;
    verified_on_chain: number;
    notes: string;
    created_at: string;
  }>;
}

export async function fetchAdminBootstrapStatus(): Promise<{
  bootstrapAvailable: boolean;
  locked: boolean;
  bootstrapSecretRequired: boolean;
}> {
  return apiRequest('/api/admin/bootstrap-status', { method: 'GET', scope: 'public' });
}

export async function bootstrapSuperAdmin(params: {
  email?: string;
  password?: string;
  telegramId?: string;
  displayName?: string;
  bootstrapSecret?: string;
}): Promise<AdminSessionPayload> {
  const res = await apiRequest<AdminSessionPayload>('/api/admin/bootstrap', {
    method: 'POST',
    body: params,
    scope: 'public',
  });
  setAdminSessionToken(res.token);
  return res;
}

export async function loginAdminWithEmail(params: {
  email: string;
  password: string;
}): Promise<AdminSessionPayload> {
  const res = await apiRequest<AdminSessionPayload>('/api/admin/auth/login', {
    method: 'POST',
    body: params,
    scope: 'public',
  });
  setAdminSessionToken(res.token);
  return res;
}

export async function loginAdminWithWallet(params: {
  rawAddress: string;
  friendlyAddress: string;
  publicKey: string;
  chainId: string;
  tonProof: TonProofPayload;
}): Promise<AdminSessionPayload> {
  const res = await apiRequest<AdminSessionPayload>('/api/admin/auth/wallet', {
    method: 'POST',
    body: params,
    scope: 'public',
  });
  setAdminSessionToken(res.token);
  return res;
}

export async function authenticateAdminWithTelegram(initData: string): Promise<AdminSessionPayload> {
  const res = await apiRequest<AdminSessionPayload>('/api/admin/auth/telegram', {
    method: 'POST',
    body: { initData },
    scope: 'public',
  });
  setAdminSessionToken(res.token);
  return res;
}

export async function loginAdminWithCode(code: string): Promise<AdminSessionPayload> {
  const res = await apiRequest<AdminSessionPayload>('/api/admin/auth/code', {
    method: 'POST',
    body: { code },
    scope: 'public',
  });
  setAdminSessionToken(res.token);
  return res;
}

export async function checkCurrentAdminSession(): Promise<{
  role: AdminRole;
  user: UserProfile;
} | null> {
  try {
    return await apiRequest<{ role: AdminRole; user: UserProfile }>('/api/admin/me', {
      method: 'GET',
      scope: 'admin',
    });
  } catch {
    return null;
  }
}

export async function logoutAdminSession(): Promise<void> {
  setAdminSessionToken(null);
}

export async function fetchAdminSettingsBundle(): Promise<{
  platformConfig: PlatformConfig;
  miningRates: MiningRatesConfig;
  rewardPool: RewardPoolConfig;
}> {
  return apiRequest('/api/admin/settings', { method: 'GET', scope: 'admin' });
}

export async function savePlatformConfig(
  config: Omit<PlatformConfig, 'updatedAt' | 'updatedByUid'>,
  summary: string,
): Promise<void> {
  await apiRequest('/api/admin/settings', {
    method: 'PATCH',
    body: { ...config, summary },
    scope: 'admin',
  });
}

export async function encodePlatformLogoFile(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    if (file.size > 150 * 1024) {
      throw new Error('SVG logo exceeds 150 KB maximum file size.');
    }
    const text = await file.text();
    const encoded = btoa(unescape(encodeURIComponent(text)));
    return `data:image/svg+xml;base64,${encoded}`;
  }

  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Logo must be PNG, JPEG, WebP, or SVG.');
  }
  const bitmap = await createImageBitmap(file);
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to process logo file.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/png');
}

export async function fetchAllUsersAdmin(): Promise<UserProfile[]> {
  const res = await apiRequest<{ users: UserProfile[] }>('/api/admin/users', {
    method: 'GET',
    scope: 'admin',
  });
  return res.users || [];
}

export async function toggleUserSuspension(
  targetUser: UserProfile,
  reason: string,
): Promise<AccountStatus> {
  const res = await apiRequest<{ status: AccountStatus }>(
    `/api/admin/users/${encodeURIComponent(targetUser.uid)}/status`,
    {
      method: 'POST',
      body: { reason },
      scope: 'admin',
    },
  );
  return res.status;
}

export async function fetchAllTransactionsAdmin(): Promise<TransactionRecord[]> {
  const res = await apiRequest<{ transactions: DbRow[] }>('/api/admin/transactions', {
    method: 'GET',
    scope: 'admin',
  });
  return (res.transactions || []).map(mapTransactionRow);
}

export async function fetchAllDuosAdmin(): Promise<{
  duos: DuoRecord[];
  distributions: DuoDistributionRecord[];
}> {
  const res = await apiRequest<{ duos: DbRow[]; distributions: DbRow[] }>('/api/admin/duo', {
    method: 'GET',
    scope: 'admin',
  });
  return {
    duos: (res.duos || []).map(mapDuoRow),
    distributions: (res.distributions || []).map(mapDuoDistributionRow),
  };
}

export async function reconcileDuoOnChainAdmin(activationId: string): Promise<{
  status: string;
  verifiedOnChain?: boolean;
  txHash?: string;
  message?: string;
}> {
  return apiRequest(`/api/admin/duo/${encodeURIComponent(activationId)}/reconcile`, {
    method: 'POST',
    scope: 'admin',
  });
}

export async function fetchAdminMiningDashboard(): Promise<AdminMiningDashboardData> {
  return apiRequest<AdminMiningDashboardData>('/api/admin/nft-mining', {
    method: 'GET',
    scope: 'admin',
  });
}

export async function saveAdminMiningSettings(params: {
  miningPoolAllocation?: number;
  miningRewardAmount?: number;
  miningDurationDays?: number;
  miningMaxRewardPerUser?: number;
  miningPaused?: boolean;
  rates?: Record<string, number>;
}): Promise<void> {
  await apiRequest('/api/admin/nft-mining/settings', {
    method: 'POST',
    body: params,
    scope: 'admin',
  });
}

export async function runMiningAccrualCycle(): Promise<{
  accruedUsers: number;
  unlockedUsers: number;
  totalTokensAccrued: number;
  skippedUnconfigured: number;
}> {
  return apiRequest('/api/admin/nft-mining/accrue', {
    method: 'POST',
    scope: 'admin',
  });
}

export async function fetchAllTasksAdmin(): Promise<{
  tasks: TaskItem[];
  submissions: TaskSubmissionItem[];
}> {
  const res = await apiRequest<{ tasks: DbRow[]; submissions: DbRow[] }>('/api/admin/tasks', {
    method: 'GET',
    scope: 'admin',
  });
  return {
    tasks: (res.tasks || []).map(mapTaskRow),
    submissions: (res.submissions || []).map(mapTaskSubmissionRow),
  };
}

export async function createTaskAdmin(params: {
  title: string;
  description: string;
  taskType: 'telegram_join' | 'link_visit' | 'social' | 'custom';
  actionUrl: string;
  rewardRoxen: number;
  maxCompletions: number;
  requiresDuo: boolean;
  status: 'ACTIVE' | 'PAUSED';
}): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/admin/tasks', {
    method: 'POST',
    body: params,
    scope: 'admin',
  });
  return res.id;
}

export async function updateTaskStatusAdmin(
  taskId: string,
  status: 'ACTIVE' | 'PAUSED' | 'ENDED',
): Promise<void> {
  await apiRequest(`/api/admin/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: { status },
    scope: 'admin',
  });
}

export async function reviewTaskSubmissionAdmin(
  submissionId: string,
  decision: 'APPROVED' | 'REJECTED',
  reviewNotes = '',
): Promise<void> {
  await apiRequest(`/api/admin/tasks/submissions/${encodeURIComponent(submissionId)}/review`, {
    method: 'POST',
    body: { decision, reviewNotes },
    scope: 'admin',
  });
}

export async function fetchAllAuditLogsAdmin(): Promise<AuditLogRecord[]> {
  const res = await apiRequest<{ logs: DbRow[] }>('/api/admin/audit-logs', {
    method: 'GET',
    scope: 'admin',
  });
  return (res.logs || []).map(mapAuditLogRow);
}

export async function fetchAllAdmins(): Promise<AdminRecord[]> {
  const res = await apiRequest<{ admins: DbRow[] }>('/api/admin/roles', {
    method: 'GET',
    scope: 'admin',
  });
  return (res.admins || []).map(mapAdminRoleRow);
}

export async function grantAdminRole(params: {
  memberId?: number;
  walletAddress?: string;
  telegramId?: string;
  email?: string;
  password?: string;
  displayName?: string;
  role: AdminRole;
}): Promise<void> {
  await apiRequest('/api/admin/roles', {
    method: 'POST',
    body: params,
    scope: 'admin',
  });
}

export async function revokeAdminRole(targetUserId: string): Promise<void> {
  await apiRequest(`/api/admin/roles/${encodeURIComponent(targetUserId)}`, {
    method: 'DELETE',
    scope: 'admin',
  });
}

export async function fetchAllCampaignsAdmin(): Promise<AirdropCampaign[]> {
  const res = await apiRequest<{ campaigns: DbRow[] }>('/api/admin/campaigns', {
    method: 'GET',
    scope: 'admin',
  });
  return (res.campaigns || []).map(mapCampaignRow);
}

export async function saveAirdropCampaign(
  campaign: Omit<AirdropCampaign, 'campaignId' | 'createdAt' | 'updatedAt'> & { campaignId?: string },
): Promise<string> {
  const res = await apiRequest<{ campaignId: string }>('/api/admin/campaigns', {
    method: 'POST',
    body: campaign,
    scope: 'admin',
  });
  return res.campaignId;
}

export async function recalculateAirdropAllocations(campaign: AirdropCampaign): Promise<number> {
  const res = await apiRequest<{ updatedCount: number }>(
    `/api/admin/campaigns/${encodeURIComponent(campaign.campaignId)}/sync`,
    { method: 'POST', scope: 'admin' },
  );
  return res.updatedCount;
}

export async function fetchAllRewardPeriodsAdmin(): Promise<RewardPeriod[]> {
  const res = await apiRequest<{ periods: DbRow[] }>('/api/admin/rewards', {
    method: 'GET',
    scope: 'admin',
  });
  return (res.periods || []).map(mapRewardPeriodRow);
}

export async function fetchPayoutsForPeriod(periodCode: string): Promise<RewardPayout[]> {
  const res = await apiRequest<{ payouts: DbRow[] }>(
    `/api/admin/rewards/periods/${encodeURIComponent(periodCode)}/payouts`,
    { method: 'GET', scope: 'admin' },
  );
  return (res.payouts || []).map(mapRewardPayoutRow);
}

export async function createAndCalculateRewardPeriod(params: {
  label: string;
  startDate: string;
  endDate: string;
  availableDistributionAmount: number;
}): Promise<{ periodId: string; payoutsCount: number; totalMiningTokens: number }> {
  return apiRequest('/api/admin/rewards/periods', {
    method: 'POST',
    body: params,
    scope: 'admin',
  });
}

export async function approveAndDistributeRewardPeriod(params: {
  period: RewardPeriod;
  txHash: string;
}): Promise<void> {
  await apiRequest(
    `/api/admin/rewards/periods/${encodeURIComponent(params.period.periodId)}/distribute`,
    {
      method: 'POST',
      body: { txHash: params.txHash },
      scope: 'admin',
    },
  );
}
