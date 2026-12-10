import {
  AccountStatus,
  type AdminRecord,
  AdminRole,
  type AirdropCampaign,
  type AuditLogRecord,
  CampaignStatus,
  type DuoDistributionRecord,
  type DuoRecord,
  DuoStatus,
  PayoutStatus,
  type RewardPayout,
  type RewardPeriod,
  RewardPeriodStatus,
  type TaskItem,
  type TaskSubmissionItem,
  type TransactionRecord,
  TransactionStatus,
  TransactionType,
  type UserProfile,
} from './types';

export type DbRow = Record<string, unknown>;

export function mapTransactionRow(row: DbRow): TransactionRecord {
  return {
    txId: String(row.tx_code || row.id || ''),
    uid: String(row.user_id || row.user_uuid || ''),
    userId: Number(row.member_id || row.numeric_user_id || 0),
    type: String(row.type || TransactionType.DUO_ACTIVATION) as TransactionType,
    amount: Number(row.amount || 0),
    tokenSymbol: String(row.token_symbol || 'GRAM'),
    status: String(row.status || TransactionStatus.PENDING) as TransactionStatus,
    txHash: String(row.tx_hash || ''),
    walletAddress: String(row.wallet_address || ''),
    relatedUserId:
      row.related_member_id !== undefined && row.related_member_id !== null
        ? Number(row.related_member_id)
        : row.related_user_id !== undefined && row.related_user_id !== null
          ? Number(row.related_user_id)
          : null,
    notes: String(row.notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapCampaignRow(row: DbRow): AirdropCampaign {
  return {
    campaignId: String(row.campaign_code || row.id || ''),
    title: String(row.title || ''),
    tokenSymbol: String(row.token_symbol || ''),
    allocationPerReferral:
      row.allocation_per_referral === null || row.allocation_per_referral === undefined
        ? null
        : Number(row.allocation_per_referral),
    minDirectReferrals: Number(row.min_direct_referrals || 0),
    requireDuoActive: Boolean(row.require_duo_active),
    startDate: String(row.start_date || ''),
    endDate: String(row.end_date || ''),
    status: String(row.status || 'DRAFT') as CampaignStatus,
    notes: String(row.notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapRewardPeriodRow(row: DbRow): RewardPeriod {
  return {
    periodId: String(row.period_code || row.id || ''),
    label: String(row.label || ''),
    startDate: String(row.start_date || ''),
    endDate: String(row.end_date || ''),
    availableDistributionAmount: Number(row.available_distribution_amount || 0),
    totalEligibleMiningTokens: Number(row.total_eligible_mining_tokens || 0),
    participatingUsersCount: Number(row.participating_users_count || 0),
    status: String(row.status || 'CALCULATED') as RewardPeriodStatus,
    approvedByUid: (row.approved_by_user_id as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapRewardPayoutRow(row: DbRow): RewardPayout {
  return {
    payoutId: String(row.payout_code || row.id || ''),
    periodId: String(row.period_code || row.period_id || ''),
    periodLabel: String(row.period_label || ''),
    uid: String(row.user_id || row.user_uuid || ''),
    userId: Number(row.member_id || row.numeric_user_id || 0),
    displayName: String(row.display_name || ''),
    eligibleMiningTokens: Number(row.eligible_mining_tokens || 0),
    totalPoolMiningTokens: Number(row.total_pool_mining_tokens || 0),
    availableXrockPool: Number(row.available_gram_pool || 0),
    calculatedXrockReward: Number(row.calculated_gram_reward || 0),
    status: String(row.status || 'CALCULATED') as PayoutStatus,
    txHash: String(row.tx_hash || ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapAdminRoleRow(row: DbRow): AdminRecord {
  return {
    uid: String(row.user_id || ''),
    telegramId: String(row.telegram_id || ''),
    memberId: row.member_id !== undefined ? Number(row.member_id) : undefined,
    displayName: String(row.display_name || ''),
    telegramUsername: String(row.telegram_username || ''),
    email: row.admin_email ? String(row.admin_email) : undefined,
    walletAddress: row.wallet_address ? String(row.wallet_address) : undefined,
    role: String(row.role || 'moderator') as AdminRole,
    grantedByUid: String(row.granted_by_user_id || ''),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapAuditLogRow(row: DbRow): AuditLogRecord {
  return {
    logId: String(row.id || ''),
    actorUid: String(row.actor_user_id || ''),
    actorEmail: String(row.actor_label || ''),
    actorRole: String(row.actor_role || ''),
    action: String(row.action || ''),
    targetType: String(row.target_type || ''),
    targetId: String(row.target_id || ''),
    summary: String(row.summary || ''),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapDuoRow(row: DbRow): DuoRecord {
  return {
    id: String(row.id || ''),
    activationRef: String(row.activation_ref || ''),
    userUuid: String(row.user_id || ''),
    numericUserId: Number(row.member_id || 0),
    walletAddress: String(row.wallet_address || ''),
    amount: Number(row.amount || 0.25),
    tokenSymbol: String(row.token_symbol || 'GRAM'),
    status: String(row.status || 'PENDING') as 'PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED',
    txHash: String(row.tx_hash || ''),
    verifiedOnChain: Boolean(row.verified_on_chain),
    notes: String(row.notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapDuoDistributionRow(row: DbRow): DuoDistributionRecord {
  return {
    id: String(row.id || ''),
    activationId: String(row.activation_id || ''),
    recipientRole: String(
      row.recipient_role || 'protocol_pool',
    ) as DuoDistributionRecord['recipientRole'],
    recipientUserId: (row.recipient_user_id as string | null) ?? null,
    recipientMemberId: Number(row.recipient_member_id || 0),
    recipientWallet: String(row.recipient_wallet || ''),
    amount: Number(row.amount || 0),
    tokenSymbol: String(row.token_symbol || 'GRAM'),
    status: String(row.status || 'PENDING_ONCHAIN') as DuoDistributionRecord['status'],
    txHash: String(row.tx_hash || ''),
    notes: String(row.notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapTaskRow(row: DbRow): TaskItem {
  return {
    id: String(row.id || ''),
    title: String(row.title || ''),
    description: String(row.description || ''),
    taskType: String(row.task_type || 'link_visit') as TaskItem['taskType'],
    actionUrl: String(row.action_url || ''),
    rewardRoxen: Number(row.reward_roxen || 0),
    maxCompletions: Number(row.max_completions || 0),
    currentCompletions: Number(row.current_completions || 0),
    requiresDuo: Boolean(row.requires_duo),
    status: String(row.status || 'ACTIVE') as TaskItem['status'],
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapTaskSubmissionRow(row: DbRow): TaskSubmissionItem {
  return {
    id: String(row.id || ''),
    taskId: String(row.task_id || ''),
    taskTitle: row.task_title ? String(row.task_title) : undefined,
    userId: String(row.user_id || ''),
    memberId: Number(row.member_id || 0),
    displayName: row.display_name ? String(row.display_name) : undefined,
    telegramUsername: row.telegram_username ? String(row.telegram_username) : undefined,
    proofText: String(row.proof_text || ''),
    status: String(row.status || 'PENDING') as TaskSubmissionItem['status'],
    rewardRoxen: Number(row.reward_roxen || 0),
    reviewNotes: String(row.review_notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapProfileFallback(row: DbRow): UserProfile {
  return {
    uid: String(row.uid || row.id || ''),
    userId: Number(row.userId || row.member_id || 0),
    telegramId: String(row.telegramId || row.telegram_id || ''),
    telegramUsername: String(row.telegramUsername || row.telegram_username || ''),
    telegramFirstName: String(row.telegramFirstName || row.telegram_first_name || ''),
    telegramLastName: String(row.telegramLastName || row.telegram_last_name || ''),
    telegramPhotoUrl: String(row.telegramPhotoUrl || row.telegram_photo_url || ''),
    displayName: String(row.displayName || row.display_name || ''),
    defaultUsername: String(row.defaultUsername || row.default_username || ''),
    photoUrl: String(row.photoUrl || row.avatar_url || ''),
    referredByUid: String(row.referredByUid || row.referred_by_id || ''),
    referredByUserId: Number(row.referredByUserId || row.referred_by_member_id || 0),
    secondUplineUid: String(row.secondUplineUid || row.second_upline_id || ''),
    secondUplineUserId: Number(row.secondUplineUserId || row.second_upline_member_id || 0),
    networkDepth: Number(row.networkDepth || row.network_depth || 0),
    walletAddress: String(row.walletAddress || row.wallet_address || ''),
    walletVerifiedAt: (row.walletVerifiedAt as string | null) ?? null,
    duoStatus: (String(row.duoStatus || row.duo_status || 'INACTIVE') as DuoStatus),
    duoActivatedAt: (row.duoActivatedAt as string | null) ?? null,
    nftLevel: Number(row.nftLevel || row.nft_level || 0),
    directPartnersCount: Number(row.directPartnersCount || row.direct_partners_count || 0),
    totalTeamCount: Number(row.totalTeamCount || row.total_team_count || 0),
    miningTokenBalance: Number(row.miningTokenBalance || row.mining_token_balance || 0),
    taskRoxenBalance: Number(row.taskRoxenBalance || row.task_roxen_balance || 0),
    xrockBalance: Number(row.xrockBalance || row.gram_balance || 0),
    airdropEligibleBalance: Number(row.airdropEligibleBalance || row.airdrop_eligible_balance || 0),
    airdropClaimedBalance: Number(row.airdropClaimedBalance || row.airdrop_claimed_balance || 0),
    accountStatus: (String(row.accountStatus || row.account_status || 'ACTIVE') as AccountStatus),
    lastMiningAccrualAt: (row.lastMiningAccrualAt as string | null) ?? null,
    createdAt: (row.createdAt as string | null) ?? null,
    updatedAt: (row.updatedAt as string | null) ?? null,
  };
}
