import type { Timestamp } from 'firebase/firestore';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export enum DuoStatus {
  INACTIVE = 'INACTIVE',
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum AdminRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  AUDITOR = 'AUDITOR',
}

export enum TransactionType {
  DUO_ACTIVATION = 'DUO_ACTIVATION',
  DIRECT_REFERRAL_COMMISSION = 'DIRECT_REFERRAL_COMMISSION',
  SECOND_LEVEL_COMMISSION = 'SECOND_LEVEL_COMMISSION',
  ADMIN_POOL_ALLOCATION = 'ADMIN_POOL_ALLOCATION',
  UNALLOCATED_UPLINE_HOLD = 'UNALLOCATED_UPLINE_HOLD',
  MINING_ACCRUAL = 'MINING_ACCRUAL',
  NFT_LEVEL_UNLOCK = 'NFT_LEVEL_UNLOCK',
  AIRDROP_ALLOCATION = 'AIRDROP_ALLOCATION',
  AIRDROP_CLAIM = 'AIRDROP_CLAIM',
  XROCK_REWARD = 'XROCK_REWARD',
  WITHDRAWAL = 'WITHDRAWAL',
  REFUND_REVERSAL = 'REFUND_REVERSAL',
}

export enum TransactionStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  REVERSED = 'REVERSED',
}

export enum CampaignStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  ENDED = 'ENDED',
}

export enum RewardPeriodStatus {
  DRAFT = 'DRAFT',
  CALCULATED = 'CALCULATED',
  APPROVED = 'APPROVED',
  DISTRIBUTED = 'DISTRIBUTED',
}

export enum PayoutStatus {
  CALCULATED = 'CALCULATED',
  APPROVED = 'APPROVED',
  PAID = 'PAID',
  REJECTED = 'REJECTED',
}

// Synced verbatim with firebase-blueprint.json & firestore.rules
export const VALIDATION_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 40,
  DEFAULT_USERNAME_PATTERN: /^User[0-9]+$/,
  PHOTO_URL_MAX: 600,
  WALLET_MAX: 100,
  TX_HASH_MAX: 140,
  NOTES_MAX: 300,
  CAMPAIGN_TITLE_MAX: 100,
  CAMPAIGN_NOTES_MAX: 400,
  PERIOD_LABEL_MAX: 80,
  AUDIT_SUMMARY_MAX: 400,
  UPLINE_CHAIN_MAX: 10,
  MAX_IMAGE_BYTES: 2 * 1024 * 1024,
  ALLOWED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const,
} as const;

export const BOOTSTRAPPED_OWNER_EMAIL = 'sameerad2322@gmail.com';

export interface AdminRecord {
  uid: string;
  email: string;
  role: AdminRole;
  grantedByUid: string;
  createdAt: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  userId: number;
  displayName: string;
  defaultUsername: string;
  photoUrl: string;
  referredByUid: string;
  referredByUserId: number;
  secondUplineUid: string;
  secondUplineUserId: number;
  uplineChain: string[];
  networkDepth: number;
  walletAddress: string;
  duoStatus: DuoStatus;
  duoActivatedAt?: Timestamp | null;
  nftLevel: number;
  directPartnersCount: number;
  totalTeamCount: number;
  miningTokenBalance: number;
  xrockBalance: number;
  airdropEligibleBalance: number;
  airdropClaimedBalance: number;
  accountStatus: AccountStatus;
  lastMiningAccrualAt?: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  walletSignatureMessage?: string;
  walletSignature?: string;
  walletVerifiedAt?: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ReferralCodeDoc {
  uid: string;
  userId: number;
  displayName: string;
  networkDepth: number;
  referredByUid: string;
  referredByUserId: number;
  uplineChain: string[];
  createdAt: Timestamp | null;
}

export interface TransactionRecord {
  txId: string;
  uid: string;
  userId: number;
  type: TransactionType;
  amount: number;
  tokenSymbol: string;
  status: TransactionStatus;
  txHash: string;
  walletAddress?: string;
  relatedUserId?: number | null;
  notes: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlatformConfig {
  platformName: string;
  logoUrl?: string;
  telegramUrl?: string;
  networkName?: string;
  chainId?: string;
  rpcUrl?: string;
  explorerUrl?: string;
  walletConnector?: string;
  walletConnectProjectId?: string;
  treasuryWalletAddress?: string;
  allowSharedWallets: boolean;
  xrockSymbol: string;
  xrockContractAddress?: string;
  xrockDecimals?: number | null;
  duoActivationPrice: number;
  miningTokenName?: string;
  miningTokenSymbol?: string;
  miningTokenContractAddress?: string;
  miningTokenDecimals?: number | null;
  miningTokenSupply?: string;
  miningTokenNetwork?: string;
  withdrawalMinXrock?: number | null;
  withdrawalMinMiningToken?: number | null;
  updatedAt: Timestamp | null;
  updatedByUid: string;
}

export interface MiningRatesConfig {
  rates: Record<string, number>;
  updatedAt: Timestamp | null;
  updatedByUid: string;
}

export interface RewardPoolConfig {
  totalXrockReceived: number;
  availablePoolBalance: number;
  unallocatedUplineBalance: number;
  totalXrockDistributed: number;
  totalPendingPayouts: number;
  updatedAt: Timestamp | null;
}

export interface AirdropCampaign {
  campaignId: string;
  title: string;
  tokenSymbol: string;
  allocationPerReferral?: number | null;
  minDirectReferrals: number;
  requireDuoActive: boolean;
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  notes: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RewardPeriod {
  periodId: string;
  label: string;
  startDate: string;
  endDate: string;
  availableDistributionAmount: number;
  totalEligibleMiningTokens: number;
  participatingUsersCount: number;
  status: RewardPeriodStatus;
  approvedByUid?: string | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RewardPayout {
  payoutId: string;
  periodId: string;
  periodLabel: string;
  uid: string;
  userId: number;
  displayName: string;
  eligibleMiningTokens: number;
  totalPoolMiningTokens: number;
  availableXrockPool: number;
  calculatedXrockReward: number;
  status: PayoutStatus;
  txHash: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AuditLogRecord {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: Timestamp | null;
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}
