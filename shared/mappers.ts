import {
  AccountStatus,
  type AdminRecord,
  AdminRole,
  type AirdropCampaign,
  type AuditLogRecord,
  CampaignStatus,
  type DuoRecord,
  DuoStatus,
  type MiningRatesConfig,
  PayoutStatus,
  type PlatformConfig,
  type RewardPayout,
  type RewardPeriod,
  RewardPeriodStatus,
  type RewardPoolConfig,
  type TransactionRecord,
  TransactionStatus,
  TransactionType,
  type UserProfile,
} from './types';

export type DbRow = Record<string, unknown>;

export function mapProfileRow(row: DbRow): UserProfile {
  return {
    uid: String(row.id || ''),
    userId: Number(row.user_id || 0),
    displayName: String(row.display_name || ''),
    defaultUsername: String(row.default_username || ''),
    photoUrl: String(row.avatar_url || ''),
    email: String(row.email || ''),
    referredByUid: String(row.referred_by_uuid || ''),
    referredByUserId: Number(row.referred_by_user_id || 0),
    secondUplineUid: String(row.second_upline_uuid || ''),
    secondUplineUserId: Number(row.second_upline_user_id || 0),
    networkDepth: Number(row.network_depth || 0),
    walletAddress: String(row.wallet_address || ''),
    walletVerifiedAt: (row.wallet_verified_at as string | null) ?? null,
    duoStatus: (String(row.duo_status || 'INACTIVE') as DuoStatus),
    duoActivatedAt: (row.duo_activated_at as string | null) ?? null,
    nftLevel: Number(row.nft_level || 0),
    directPartnersCount: Number(row.direct_partners_count || 0),
    totalTeamCount: Number(row.total_team_count || 0),
    miningTokenBalance: Number(row.mining_token_balance || 0),
    xrockBalance: Number(row.gram_balance || 0),
    airdropEligibleBalance: Number(row.airdrop_eligible_balance || 0),
    airdropClaimedBalance: Number(row.airdrop_claimed_balance || 0),
    accountStatus: (String(row.account_status || 'ACTIVE') as AccountStatus),
    lastMiningAccrualAt: (row.last_mining_accrual_at as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapTransactionRow(row: DbRow): TransactionRecord {
  return {
    txId: String(row.tx_code || row.id || ''),
    uid: String(row.user_uuid || ''),
    userId: Number(row.numeric_user_id || 0),
    type: String(row.type || TransactionType.DUO_ACTIVATION) as TransactionType,
    amount: Number(row.amount || 0),
    tokenSymbol: String(row.token_symbol || 'GRAM'),
    status: String(row.status || TransactionStatus.PENDING) as TransactionStatus,
    txHash: String(row.tx_hash || ''),
    walletAddress: String(row.wallet_address || ''),
    relatedUserId:
      row.related_user_id === null || row.related_user_id === undefined
        ? null
        : Number(row.related_user_id),
    notes: String(row.notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapAppSettingsRow(row: DbRow): {
  platformConfig: PlatformConfig;
  miningRates: MiningRatesConfig;
  rewardPool: RewardPoolConfig;
} {
  const rawRates = (row.mining_rates || {}) as Record<string, unknown>;
  const rates: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawRates)) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) {
      rates[k] = n;
    }
  }

  return {
    platformConfig: {
      platformName: String(row.platform_name || 'ROXEN'),
      logoUrl: String(row.logo_url || ''),
      telegramUrl: String(row.telegram_url || ''),
      networkName: String(row.network_name || ''),
      chainId: String(row.chain_id || ''),
      rpcUrl: String(row.rpc_url || ''),
      explorerUrl: String(row.explorer_url || ''),
      walletConnector: String(row.wallet_connector || 'TON Connect 2.0'),
      walletConnectProjectId: String(row.wallet_connect_project_id || ''),
      treasuryWalletAddress: String(row.treasury_wallet_address || ''),
      allowSharedWallets: Boolean(row.allow_shared_wallets),
      xrockSymbol: String(row.reward_token_symbol || 'GRAM'),
      xrockContractAddress: String(row.reward_token_contract_address || ''),
      xrockDecimals:
        row.reward_token_decimals === null || row.reward_token_decimals === undefined
          ? null
          : Number(row.reward_token_decimals),
      duoActivationPrice: Number(row.duo_activation_price ?? 0.25),
      miningTokenName: String(row.mining_token_name || 'ROXEN Coin'),
      miningTokenSymbol: String(row.mining_token_symbol || 'ROXEN'),
      miningTokenContractAddress: String(row.mining_token_contract_address || ''),
      miningTokenDecimals:
        row.mining_token_decimals === null || row.mining_token_decimals === undefined
          ? null
          : Number(row.mining_token_decimals),
      miningTokenSupply: String(row.mining_token_supply || ''),
      miningTokenNetwork: String(row.mining_token_network || ''),
      withdrawalMinXrock:
        row.withdrawal_min_gram === null || row.withdrawal_min_gram === undefined
          ? null
          : Number(row.withdrawal_min_gram),
      withdrawalMinMiningToken:
        row.withdrawal_min_mining_token === null || row.withdrawal_min_mining_token === undefined
          ? null
          : Number(row.withdrawal_min_mining_token),
      updatedAt: (row.updated_at as string | null) ?? null,
      updatedByUid: String(row.updated_by_uuid || ''),
    },
    miningRates: {
      rates,
      updatedAt: (row.updated_at as string | null) ?? null,
      updatedByUid: String(row.updated_by_uuid || ''),
    },
    rewardPool: {
      totalXrockReceived: Number(row.total_gram_received || 0),
      availablePoolBalance: Number(row.available_pool_balance || 0),
      unallocatedUplineBalance: Number(row.unallocated_upline_balance || 0),
      totalXrockDistributed: Number(row.total_gram_distributed || 0),
      totalPendingPayouts: Number(row.total_pending_payouts || 0),
      updatedAt: (row.updated_at as string | null) ?? null,
    },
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
    approvedByUid: (row.approved_by_uuid as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function mapRewardPayoutRow(row: DbRow): RewardPayout {
  return {
    payoutId: String(row.payout_code || row.id || ''),
    periodId: String(row.period_code || row.period_id || ''),
    periodLabel: String(row.period_label || ''),
    uid: String(row.user_uuid || ''),
    userId: Number(row.numeric_user_id || 0),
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
    uid: String(row.user_uuid || ''),
    email: String(row.email || ''),
    role: String(row.role || 'ADMIN') as AdminRole,
    grantedByUid: String(row.granted_by_uuid || ''),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function mapAuditLogRow(row: DbRow): AuditLogRecord {
  return {
    logId: String(row.id || ''),
    actorUid: String(row.actor_uuid || ''),
    actorEmail: String(row.actor_email || ''),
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
    userUuid: String(row.user_uuid || ''),
    numericUserId: Number(row.numeric_user_id || 0),
    walletAddress: String(row.wallet_address || ''),
    amount: Number(row.amount || 0.25),
    tokenSymbol: String(row.token_symbol || 'GRAM'),
    status: String(row.status || 'PENDING') as 'PENDING' | 'VERIFIED' | 'REJECTED',
    txHash: String(row.tx_hash || ''),
    verifiedOnChain: Boolean(row.verified_on_chain),
    notes: String(row.notes || ''),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}
