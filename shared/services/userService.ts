import { apiRequest, setUserSessionToken } from '../api';
import type { DuoPaymentIntent } from '../blockchain';
import {
  mapCampaignRow,
  mapRewardPayoutRow,
  mapTaskRow,
  mapTaskSubmissionRow,
  mapTransactionRow,
  type DbRow,
} from '../mappers';
import type {
  AirdropCampaign,
  MiningRatesConfig,
  NftMiningStatusPayload,
  PlatformConfig,
  ReferralCodeDoc,
  RewardPayout,
  RewardPoolConfig,
  TaskItem,
  TaskSubmissionItem,
  TonProofPayload,
  TransactionRecord,
  UserProfile,
} from '../types';

export interface WalletAuthSessionResponse {
  token: string;
  expiresAt: string;
  isNewAccount?: boolean;
  profile: UserProfile;
}

export async function fetchPublicPlatformData(): Promise<{
  platformConfig: PlatformConfig | null;
  miningRates: MiningRatesConfig | null;
  rewardPool: RewardPoolConfig | null;
  activeCampaigns: AirdropCampaign[];
}> {
  const res = await apiRequest<{
    platformConfig: PlatformConfig;
    miningRates: MiningRatesConfig;
    rewardPool: RewardPoolConfig;
    activeCampaigns?: DbRow[];
  }>('/api/public/settings', { method: 'GET', scope: 'public' });

  return {
    platformConfig: res.platformConfig || null,
    miningRates: res.miningRates || null,
    rewardPool: res.rewardPool || null,
    activeCampaigns: (res.activeCampaigns || []).map(mapCampaignRow),
  };
}

export async function authenticateWithWallet(params: {
  rawAddress: string;
  friendlyAddress: string;
  publicKey: string;
  chainId: string;
  tonProof: TonProofPayload;
  referralMemberId?: number | null;
  displayName?: string;
}): Promise<WalletAuthSessionResponse> {
  const res = await apiRequest<WalletAuthSessionResponse>('/api/auth/wallet/verify', {
    method: 'POST',
    body: {
      rawAddress: params.rawAddress,
      friendlyAddress: params.friendlyAddress,
      publicKey: params.publicKey,
      chainId: params.chainId,
      tonProof: params.tonProof,
      referralMemberId: params.referralMemberId ?? null,
      displayName: params.displayName,
    },
    scope: 'public',
  });
  setUserSessionToken(res.token);
  return res;
}

export async function authenticateWithTelegram(params: {
  initData: string;
  referralMemberId?: number | null;
}): Promise<WalletAuthSessionResponse> {
  const res = await apiRequest<WalletAuthSessionResponse>('/api/auth/telegram', {
    method: 'POST',
    body: {
      initData: params.initData,
      referralMemberId: params.referralMemberId ?? null,
    },
    scope: 'public',
  });
  setUserSessionToken(res.token);
  return res;
}

export async function logoutUserSession(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST', scope: 'user' });
  } catch {
    // Ignore logout errors
  } finally {
    setUserSessionToken(null);
  }
}

export async function lookupReferralByUserId(
  refUserId: number,
): Promise<ReferralCodeDoc | null> {
  const res = await apiRequest<{ referrer: ReferralCodeDoc | null }>(
    `/api/referrals/lookup/${encodeURIComponent(String(refUserId))}`,
    { method: 'GET', scope: 'public' },
  );
  return res.referrer || null;
}

export async function fetchCurrentUserProfile(): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/user/profile', {
    method: 'GET',
    scope: 'user',
  });
  return res.profile;
}

export async function updateUserProfile(params: {
  displayName?: string;
  avatarUrl?: string;
}): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/user/profile', {
    method: 'PATCH',
    body: params,
    scope: 'user',
  });
  return res.profile;
}

/**
 * Resizes/compresses user profile image client-side into a compact WebP/JPEG data URL
 * so it persists directly in Cloudflare D1 safely under payload limits.
 */
export async function compressAvatarFileToDataUrl(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Unsupported image format. Choose PNG, JPG, WebP, or GIF.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Image exceeds 4 MB maximum file size.');
  }

  const bitmap = await createImageBitmap(file);
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to process image in this browser.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const dataUrl = canvas.toDataURL('image/webp', 0.85);
  return dataUrl.startsWith('data:image/webp') ? dataUrl : canvas.toDataURL('image/jpeg', 0.85);
}

export async function bindVerifiedWallet(params: {
  rawAddress: string;
  friendlyAddress: string;
  publicKey: string;
  chainId: string;
  tonProof: TonProofPayload;
}): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/wallet/connect', {
    method: 'POST',
    body: params,
    scope: 'user',
  });
  return res.profile;
}

export async function createDuoActivationIntent(): Promise<DuoPaymentIntent> {
  return apiRequest<DuoPaymentIntent>('/api/duo/intent', {
    method: 'POST',
    scope: 'user',
  });
}

export async function confirmDuoActivationOnChain(params: {
  activationRef: string;
  boc: string;
}): Promise<{
  activationRef: string;
  status: string;
  verifiedOnChain?: boolean;
  txHash?: string;
  message?: string;
}> {
  return apiRequest('/api/duo/activate', {
    method: 'POST',
    body: params,
    scope: 'user',
  });
}

export async function fetchDuoActivationStatus(): Promise<{
  duoStatus: string;
  activationRef: string;
  txHash: string;
  notes: string;
  smartContractDeployed: boolean;
  message?: string;
}> {
  return apiRequest('/api/duo/status', { method: 'GET', scope: 'user' });
}

export async function fetchNftMiningStatus(): Promise<NftMiningStatusPayload> {
  return apiRequest<NftMiningStatusPayload>('/api/nft-mining/status', {
    method: 'GET',
    scope: 'user',
  });
}

export async function prepareNftMiningClaimIntent(): Promise<{
  eligible: boolean;
  sessionId: string;
  amount: number;
  assetSymbol: string;
  roxenJettonMaster: string;
  roxenDecimals: number;
  protocolWallet: string;
  claimMemo: string;
}> {
  return apiRequest('/api/nft-mining/claim', {
    method: 'POST',
    body: { action: 'intent' },
    scope: 'user',
  });
}

export async function submitNftMiningClaimBoc(boc: string): Promise<{
  status: string;
  txHash?: string;
  amount?: number;
  message: string;
}> {
  return apiRequest('/api/nft-mining/claim', {
    method: 'POST',
    body: { action: 'claim', boc },
    scope: 'user',
  });
}

export async function fetchDownstreamTeam(): Promise<{
  members: UserProfile[];
  referralLink: string;
  webFallbackLink: string;
}> {
  return apiRequest('/api/referrals', { method: 'GET', scope: 'user' });
}

export async function fetchUserTasks(): Promise<{
  tasks: TaskItem[];
  submissions: TaskSubmissionItem[];
}> {
  const res = await apiRequest<{ tasks: DbRow[]; submissions: DbRow[] }>('/api/tasks', {
    method: 'GET',
    scope: 'user',
  });
  return {
    tasks: (res.tasks || []).map(mapTaskRow),
    submissions: (res.submissions || []).map(mapTaskSubmissionRow),
  };
}

export async function submitTaskCompletion(
  taskId: string,
  proofText: string,
): Promise<{ id: string; status: string }> {
  return apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/submit`, {
    method: 'POST',
    body: { proofText },
    scope: 'user',
  });
}

export async function fetchUserTransactions(): Promise<{
  transactions: TransactionRecord[];
  rewardPayouts: RewardPayout[];
}> {
  const res = await apiRequest<{ transactions: DbRow[]; rewardPayouts: DbRow[] }>(
    '/api/transactions',
    { method: 'GET', scope: 'user' },
  );
  return {
    transactions: (res.transactions || []).map(mapTransactionRow),
    rewardPayouts: (res.rewardPayouts || []).map(mapRewardPayoutRow),
  };
}
