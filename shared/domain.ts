import {
  DuoStatus,
  type PlatformConfig,
  TransactionType,
  type UserProfile,
  VALIDATION_LIMITS,
} from './types';

export const DUO_ACTIVATION_PRICE = 0.25;

export const GRAM_ACTIVATION_SPLIT = {
  directReferrer: 0.1,
  secondLevelUpline: 0.05,
  adminRewardPool: 0.1,
} as const;

export const XROCK_ACTIVATION_SPLIT = GRAM_ACTIVATION_SPLIT;

export function getRewardTokenSymbol(config?: PlatformConfig | null): string {
  const raw = config?.xrockSymbol?.trim();
  if (!raw || raw.toUpperCase() === 'XROCK') return 'GRAM';
  return raw;
}

export const DEFAULT_EMPTY_PLATFORM_CONFIG: Omit<PlatformConfig, 'updatedAt' | 'updatedByUid'> = {
  platformName: 'ROXEN',
  logoUrl: '',
  telegramUrl: '',
  networkName: '',
  chainId: '',
  rpcUrl: '',
  explorerUrl: '',
  walletConnector: 'TON Connect 2.0',
  walletConnectProjectId: '',
  treasuryWalletAddress: '',
  allowSharedWallets: false,
  xrockSymbol: 'GRAM',
  xrockContractAddress: '',
  xrockDecimals: null,
  duoActivationPrice: DUO_ACTIVATION_PRICE,
  miningTokenName: 'ROXEN Coin',
  miningTokenSymbol: 'ROXEN',
  miningTokenContractAddress: '',
  miningTokenDecimals: null,
  miningTokenSupply: '',
  miningTokenNetwork: '',
};

export interface NftLevelRequirement {
  level: number;
  additionalDirectReferrals: number;
  totalDirectReferrals: number;
}

/**
 * Exact ROXEN NFT Mining Level progression:
 * Level 1: DUO activation (0 direct referrals)
 * Level 2: +3 (3 total)
 * Level 3: +5 (8 total)
 * Level 4: +7 (15 total)
 * Level 5: +9 (24 total)
 * Level 6: +11 (35 total)
 * Level 7: +13 (48 total)
 * General formula: additional(L) = 2*(L-1) + 1 for L >= 2; total(L) = L*L - 1 for L >= 1.
 */
export function getNftLevelRequirement(level: number): NftLevelRequirement {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel === 1) {
    return {
      level: 1,
      additionalDirectReferrals: 0,
      totalDirectReferrals: 0,
    };
  }
  return {
    level: safeLevel,
    additionalDirectReferrals: 2 * (safeLevel - 1) + 1,
    totalDirectReferrals: safeLevel * safeLevel - 1,
  };
}

export function getNftLevelTable(maxLevel = 10): NftLevelRequirement[] {
  return Array.from({ length: maxLevel }, (_, i) => getNftLevelRequirement(i + 1));
}

export function computeUnlockedNftLevel(duoStatus: DuoStatus, directPartnersCount: number): number {
  if (duoStatus !== DuoStatus.ACTIVE) return 0;
  const safeCount = Math.max(0, Math.floor(directPartnersCount));
  return Math.max(1, Math.floor(Math.sqrt(safeCount + 1)));
}

export function getNftProgressionSummary(duoStatus: DuoStatus, directPartnersCount: number) {
  const currentLevel = computeUnlockedNftLevel(duoStatus, directPartnersCount);
  if (duoStatus !== DuoStatus.ACTIVE) {
    return {
      currentLevel: 0,
      nextLevel: 1,
      currentLevelTotalRequired: 0,
      nextLevelTotalRequired: 0,
      additionalRequiredForNext: 0,
      directReferralsRemaining: 0,
      progressPercent: 0,
      requiresDuoActivation: true,
    };
  }
  const currentReq = getNftLevelRequirement(currentLevel);
  const nextReq = getNftLevelRequirement(currentLevel + 1);
  const gainedInStep = Math.max(0, directPartnersCount - currentReq.totalDirectReferrals);
  const stepSize = Math.max(1, nextReq.additionalDirectReferrals);
  const remaining = Math.max(0, nextReq.totalDirectReferrals - directPartnersCount);
  const progressPercent = Math.min(100, Math.round((gainedInStep / stepSize) * 100));

  return {
    currentLevel,
    nextLevel: nextReq.level,
    currentLevelTotalRequired: currentReq.totalDirectReferrals,
    nextLevelTotalRequired: nextReq.totalDirectReferrals,
    additionalRequiredForNext: nextReq.additionalDirectReferrals,
    directReferralsRemaining: remaining,
    progressPercent,
    requiresDuoActivation: false,
  };
}

export function calculateProportionalXrockReward(
  userEligibleMiningTokens: number,
  totalEligibleMiningTokens: number,
  availableDistributionAmount: number,
): number {
  if (
    userEligibleMiningTokens <= 0 ||
    totalEligibleMiningTokens <= 0 ||
    availableDistributionAmount <= 0
  ) {
    return 0;
  }
  const raw = (userEligibleMiningTokens / totalEligibleMiningTokens) * availableDistributionAmount;
  return Math.floor(raw * 1_000_000) / 1_000_000;
}

/**
 * Traverses downstream team adjacency from any root user UUID across arbitrary depth.
 */
export function collectDownstreamDescendants(
  rootUid: string,
  members: UserProfile[],
): { direct: UserProfile[]; indirect: UserProfile[] } {
  const childrenByParent = new Map<string, UserProfile[]>();
  for (const member of members) {
    if (!member.referredByUid) continue;
    const list = childrenByParent.get(member.referredByUid) || [];
    list.push(member);
    childrenByParent.set(member.referredByUid, list);
  }

  const direct = [...(childrenByParent.get(rootUid) || [])].sort((a, b) => a.userId - b.userId);
  const indirect: UserProfile[] = [];
  const visited = new Set<string>([rootUid, ...direct.map((d) => d.uid)]);
  const queue = [...direct];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = childrenByParent.get(current.uid) || [];
    for (const child of children) {
      if (visited.has(child.uid)) continue;
      visited.add(child.uid);
      indirect.push(child);
      queue.push(child);
    }
  }

  indirect.sort((a, b) => a.networkDepth - b.networkDepth || a.userId - b.userId);
  return { direct, indirect };
}

export function getMissingBlockchainConfig(config: PlatformConfig | null): string[] {
  const missing: string[] = [];
  if (!config?.rpcUrl?.trim()) missing.push('TON API Endpoint URL');
  if (!config?.xrockContractAddress?.trim()) missing.push('GRAM Jetton Master Address');
  if (config?.xrockDecimals === null || config?.xrockDecimals === undefined) {
    missing.push('GRAM Token Decimals');
  }
  if (!config?.treasuryWalletAddress?.trim() && !config?.duoContractAddress?.trim()) {
    missing.push('Admin Protocol Wallet or DUO Smart Contract Address');
  }
  return missing;
}

export function formatTokenAmount(value: number, maxDecimals = 4): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

export function shortenAddress(address?: string | null, start = 6, end = 4): string {
  if (!address) return 'Not connected';
  const trimmed = address.trim();
  if (trimmed.length <= start + end + 3) return trimmed;
  return `${trimmed.slice(0, start)}...${trimmed.slice(-end)}`;
}

export function shortenHash(hash?: string | null): string {
  if (!hash) return '—';
  const trimmed = hash.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-6)}`;
}

export function formatTimestamp(ts?: string | null): string {
  if (!ts) return 'Just now';
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return 'Just now';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function formatTransactionType(type: TransactionType): string {
  const labels: Record<TransactionType, string> = {
    [TransactionType.DUO_ACTIVATION]: 'DUO Activation',
    [TransactionType.DIRECT_REFERRAL_COMMISSION]: 'Direct Referral Commission',
    [TransactionType.SECOND_LEVEL_COMMISSION]: 'Second-Level Commission',
    [TransactionType.ADMIN_POOL_ALLOCATION]: 'NFT Mining Pool Share',
    [TransactionType.UNALLOCATED_UPLINE_HOLD]: 'Unallocated Upline Hold',
    [TransactionType.MINING_ACCRUAL]: 'Mining Accrual',
    [TransactionType.NFT_MINING_CLAIM]: 'NFT Mining Reward Claim',
    [TransactionType.NFT_LEVEL_UNLOCK]: 'NFT Level Unlock',
    [TransactionType.TASK_REWARD]: 'Task Reward',
    [TransactionType.AIRDROP_ALLOCATION]: 'Airdrop Allocation',
    [TransactionType.AIRDROP_CLAIM]: 'Airdrop Claim',
    [TransactionType.XROCK_REWARD]: 'GRAM Reward',
    [TransactionType.WITHDRAWAL]: 'Withdrawal',
    [TransactionType.REFUND_REVERSAL]: 'Refund / Reversal',
  };
  return labels[type] ?? type;
}

export function generateRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const stamp = Date.now().toString(36);
  return `${prefix}_${stamp}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function validateImageFile(file: File): string | null {
  if (
    !(VALIDATION_LIMITS.ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)
  ) {
    return 'Unsupported file type. Upload a JPG, PNG, WebP, or GIF image.';
  }
  if (file.size > VALIDATION_LIMITS.MAX_IMAGE_BYTES) {
    return 'Image exceeds the 2 MB maximum file size.';
  }
  return null;
}

export function buildReferralUrl(userId: number, botUsername?: string | null): string {
  const cleanBot = (botUsername || '').trim().replace(/^@/, '');
  if (cleanBot) {
    return `https://t.me/${cleanBot}?startapp=ref_${userId}`;
  }
  if (typeof window === 'undefined') return `https://roxen.app/?ref=${userId}`;
  return `${window.location.origin}/?ref=${userId}`;
}

export function parseReferralParam(): number | null {
  if (typeof window === 'undefined') return null;
  const tgStart = window.Telegram?.WebApp?.initDataUnsafe?.start_param?.trim() || '';
  const params = new URLSearchParams(window.location.search);
  const candidates = [
    tgStart,
    params.get('tgWebAppStartParam') || '',
    params.get('startapp') || '',
    params.get('ref') || '',
  ];

  for (const rawCandidate of candidates) {
    const clean = rawCandidate.trim();
    if (!clean) continue;
    const match = /^(?:ref_)?([0-9]{1,12})$/i.exec(clean);
    if (!match) continue;
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isInteger(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return null;
}

export function buildExplorerTxUrl(explorerUrl?: string, txHash?: string): string | null {
  if (!explorerUrl?.trim() || !txHash?.trim()) return null;
  const cleanHash = txHash.trim();
  const isExplorerHash =
    /^[0-9a-fA-F]{64}$/.test(cleanHash) || /^[A-Za-z0-9+/=_-]{43,44}$/.test(cleanHash);
  if (!isExplorerHash) return null;

  const base = explorerUrl.trim().replace(/\/+$/, '');
  if (base.toLowerCase().includes('tonviewer.com')) {
    return `${base}/transaction/${encodeURIComponent(cleanHash)}`;
  }
  return `${base}/tx/${encodeURIComponent(cleanHash)}`;
}
