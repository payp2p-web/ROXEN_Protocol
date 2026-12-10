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
  SUPER_ADMIN = 'super_admin',
  FINANCE_ADMIN = 'finance_admin',
  MODERATOR = 'moderator',
  AUDITOR = 'auditor',
}

export enum TransactionType {
  DUO_ACTIVATION = 'DUO_ACTIVATION',
  DIRECT_REFERRAL_COMMISSION = 'DIRECT_REFERRAL_COMMISSION',
  SECOND_LEVEL_COMMISSION = 'SECOND_LEVEL_COMMISSION',
  ADMIN_POOL_ALLOCATION = 'ADMIN_POOL_ALLOCATION',
  UNALLOCATED_UPLINE_HOLD = 'UNALLOCATED_UPLINE_HOLD',
  MINING_ACCRUAL = 'MINING_ACCRUAL',
  NFT_MINING_CLAIM = 'NFT_MINING_CLAIM',
  NFT_LEVEL_UNLOCK = 'NFT_LEVEL_UNLOCK',
  TASK_REWARD = 'TASK_REWARD',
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

export const VALIDATION_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 40,
  DEFAULT_USERNAME_PATTERN: /^User[0-9]+$/,
  PHOTO_URL_MAX: 360_000,
  WALLET_MAX: 100,
  TX_HASH_MAX: 140,
  NOTES_MAX: 300,
  CAMPAIGN_TITLE_MAX: 100,
  CAMPAIGN_NOTES_MAX: 400,
  PERIOD_LABEL_MAX: 80,
  AUDIT_SUMMARY_MAX: 400,
  MAX_IMAGE_BYTES: 2 * 1024 * 1024,
  ALLOWED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const,
} as const;

export type IsoTimestamp = string | null;

export interface TonProofPayload {
  timestamp: number;
  domain: {
    lengthBytes: number;
    value: string;
  };
  signature: string;
  payload: string;
}

export interface AdminRecord {
  uid: string;
  telegramId: string;
  memberId?: number;
  displayName?: string;
  telegramUsername?: string;
  email?: string;
  walletAddress?: string;
  role: AdminRole;
  grantedByUid: string;
  createdAt: IsoTimestamp;
}

export interface UserProfile {
  uid: string;
  userId: number;
  telegramId: string;
  telegramUsername: string;
  telegramFirstName: string;
  telegramLastName: string;
  telegramPhotoUrl: string;
  displayName: string;
  defaultUsername: string;
  photoUrl: string;
  referredByUid: string;
  referredByUserId: number;
  secondUplineUid: string;
  secondUplineUserId: number;
  networkDepth: number;
  walletAddress: string;
  walletVerifiedAt?: IsoTimestamp;
  duoStatus: DuoStatus;
  duoActivatedAt?: IsoTimestamp;
  nftLevel: number;
  directPartnersCount: number;
  totalTeamCount: number;
  miningTokenBalance: number;
  taskRoxenBalance: number;
  xrockBalance: number;
  airdropEligibleBalance: number;
  airdropClaimedBalance: number;
  accountStatus: AccountStatus;
  lastMiningAccrualAt?: IsoTimestamp;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface ReferralCodeDoc {
  uid: string;
  userId: number;
  displayName: string;
  networkDepth: number;
}

export interface DuoRecord {
  id: string;
  activationRef: string;
  userUuid: string;
  numericUserId: number;
  walletAddress: string;
  amount: number;
  tokenSymbol: string;
  status: 'PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED';
  txHash: string;
  verifiedOnChain: boolean;
  notes: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface DuoDistributionRecord {
  id: string;
  activationId: string;
  recipientRole: 'direct_referrer' | 'second_upline' | 'protocol_pool' | 'unallocated_hold';
  recipientUserId: string | null;
  recipientMemberId: number;
  recipientWallet: string;
  amount: number;
  tokenSymbol: string;
  status: 'COMPLETED' | 'PENDING_ONCHAIN' | 'UNDEPLOYED_CONTRACT' | 'HELD' | 'FAILED';
  txHash: string;
  notes: string;
  createdAt: IsoTimestamp;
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
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface PlatformConfig {
  platformName: string;
  logoUrl?: string;
  telegramUrl?: string;
  telegramBotUsername?: string;
  networkName?: string;
  tonNetwork?: 'mainnet' | 'testnet';
  chainId?: string;
  rpcUrl?: string;
  explorerUrl?: string;
  walletConnector?: string;
  walletConnectProjectId?: string;
  treasuryWalletAddress?: string;
  duoContractAddress?: string;
  allowSharedWallets: boolean;
  duoPaused?: boolean;
  referralFallbackPolicy?: 'protocol_pool' | 'unallocated_hold';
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
  miningPoolAllocation?: number;
  miningRewardAmount?: number;
  miningDurationDays?: number;
  miningPaused?: boolean;
  miningMaxRewardPerUser?: number;
  updatedAt: IsoTimestamp;
  updatedByUid: string;
}

export interface MiningRatesConfig {
  rates: Record<string, number>;
  updatedAt: IsoTimestamp;
  updatedByUid: string;
}

export interface RewardPoolConfig {
  totalXrockReceived: number;
  availablePoolBalance: number;
  unallocatedUplineBalance: number;
  totalXrockDistributed: number;
  totalPendingPayouts: number;
  updatedAt: IsoTimestamp;
}

export interface NftMiningStatusPayload {
  serverNow: string;
  session: {
    id: string;
    cycleNumber: number;
    startAt: string;
    endAt: string;
    durationDays: number;
    rewardAmount: number;
    claimedAmount: number;
    status: 'ACTIVE' | 'CLAIMABLE' | 'CLAIM_PENDING' | 'CLAIMED' | 'PAUSED';
    claimTxHash: string;
    claimedAt: string | null;
  } | null;
  countdown: {
    stage: 1 | 2 | 3 | 4;
    stageCode: string;
    displayText: string;
    currentDay: number;
    totalDays: number;
    hours: number;
    minutes: number;
    seconds: number;
    remainingMs: number;
    claimable: boolean;
    dhakaDate: string;
  };
  miningConfig: {
    rewardAsset: string;
    rewardAmount: number;
    durationDays: number;
    paused: boolean;
    poolAllocation: number;
    maxRewardPerUser: number;
    roxenJettonMasterConfigured: boolean;
    protocolWalletConfigured: boolean;
  };
  claims: Array<{
    id: string;
    amount: number;
    tokenSymbol: string;
    status: string;
    txHash: string;
    verifiedOnChain: boolean;
    notes: string;
    createdAt: string;
  }>;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  taskType: 'telegram_join' | 'link_visit' | 'social' | 'custom';
  actionUrl: string;
  rewardRoxen: number;
  maxCompletions: number;
  currentCompletions: number;
  requiresDuo: boolean;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  createdAt: IsoTimestamp;
}

export interface TaskSubmissionItem {
  id: string;
  taskId: string;
  taskTitle?: string;
  userId: string;
  memberId: number;
  displayName?: string;
  telegramUsername?: string;
  proofText: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rewardRoxen: number;
  reviewNotes: string;
  createdAt: IsoTimestamp;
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
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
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
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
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
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface AuditLogRecord {
  logId: string;
  actorUid: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: IsoTimestamp;
}
