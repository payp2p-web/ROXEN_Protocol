import type { DbMiningSessionRow, DbProtocolSettingsRow, DbUserRow } from '../types';
import { computeMiningCountdown } from './mining';

export function serializeUser(row: DbUserRow) {
  return {
    uid: row.id,
    userId: Number(row.member_id),
    telegramId: row.telegram_id,
    telegramUsername: row.telegram_username || '',
    telegramFirstName: row.telegram_first_name || '',
    telegramLastName: row.telegram_last_name || '',
    telegramPhotoUrl: row.telegram_photo_url || '',
    displayName: row.display_name,
    defaultUsername: row.default_username,
    photoUrl: row.avatar_url || row.telegram_photo_url || '',
    referredByUid: row.referred_by_id || '',
    referredByUserId: Number(row.referred_by_member_id || 0),
    secondUplineUid: row.second_upline_id || '',
    secondUplineUserId: Number(row.second_upline_member_id || 0),
    networkDepth: Number(row.network_depth || 0),
    walletAddress: row.wallet_address || '',
    walletVerifiedAt: row.wallet_verified_at || null,
    duoStatus: row.duo_status,
    duoActivatedAt: row.duo_activated_at || null,
    nftLevel: Number(row.nft_level || 0),
    directPartnersCount: Number(row.direct_partners_count || 0),
    totalTeamCount: Number(row.total_team_count || 0),
    miningTokenBalance: Number(row.mining_token_balance || 0),
    taskRoxenBalance: Number(row.task_roxen_balance || 0),
    xrockBalance: Number(row.gram_balance || 0),
    airdropEligibleBalance: Number(row.airdrop_eligible_balance || 0),
    airdropClaimedBalance: Number(row.airdrop_claimed_balance || 0),
    accountStatus: row.account_status,
    lastMiningAccrualAt: row.last_mining_accrual_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeProtocolSettings(
  row: DbProtocolSettingsRow,
  botUsernameFallback = '',
) {
  let rates: Record<string, number> = {};
  try {
    const parsed = JSON.parse(row.mining_rates_json || '{}') as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) rates[k] = n;
    }
  } catch {
    rates = {};
  }

  const cleanBotUsername = (row.telegram_bot_username || botUsernameFallback || '')
    .trim()
    .replace(/^@+/, '');

  return {
    platformConfig: {
      platformName: row.platform_name || 'ROXEN',
      logoUrl: row.logo_url || '',
      telegramUrl: row.telegram_url || '',
      telegramBotUsername: cleanBotUsername,
      networkName: row.ton_network === 'testnet' ? 'TON Testnet' : 'TON Mainnet',
      tonNetwork: row.ton_network,
      chainId: row.ton_chain_id || (row.ton_network === 'testnet' ? '-3' : '-239'),
      rpcUrl: row.ton_api_endpoint || '',
      explorerUrl: row.ton_explorer_url || 'https://tonviewer.com',
      walletConnector: 'TON Connect 2.0',
      walletConnectProjectId: row.tonconnect_manifest_url || '',
      treasuryWalletAddress: row.admin_protocol_wallet || '',
      duoContractAddress: row.duo_contract_address || '',
      allowSharedWallets: Boolean(row.allow_shared_wallets),
      duoPaused: Boolean(row.duo_paused),
      referralFallbackPolicy: row.referral_fallback_policy || 'protocol_pool',
      xrockSymbol: 'GRAM',
      xrockContractAddress: row.gram_jetton_master || '',
      xrockDecimals: row.gram_decimals ?? null,
      duoActivationPrice: Number(row.duo_activation_price ?? 0.25),
      miningTokenName: row.roxen_name || 'ROXEN Coin',
      miningTokenSymbol: row.roxen_symbol || 'ROXEN',
      miningTokenContractAddress: row.roxen_jetton_master || '',
      miningTokenDecimals: row.roxen_decimals ?? null,
      miningTokenSupply: row.roxen_total_supply || '',
      miningTokenNetwork: row.ton_network === 'testnet' ? 'TON Testnet' : 'TON Mainnet',
      miningPoolAllocation: Number(row.mining_pool_allocation || 0),
      miningRewardAmount: Number(row.mining_reward_amount || 0),
      miningDurationDays: Number(row.mining_duration_days || 30),
      miningPaused: Boolean(row.mining_paused),
      miningMaxRewardPerUser: Number(row.mining_max_reward_per_user || 0),
      updatedAt: row.updated_at,
      updatedByUid: row.updated_by_user_id || '',
    },
    miningRates: {
      rates,
      updatedAt: row.updated_at,
      updatedByUid: row.updated_by_user_id || '',
    },
    rewardPool: {
      totalXrockReceived: Number(row.total_gram_received || 0),
      availablePoolBalance: Number(row.available_pool_balance || 0),
      unallocatedUplineBalance: Number(row.unallocated_upline_balance || 0),
      totalXrockDistributed: Number(row.total_gram_distributed || 0),
      totalPendingPayouts: Number(row.total_pending_payouts || 0),
      updatedAt: row.updated_at,
    },
  };
}

export function serializeMiningSession(
  session: DbMiningSessionRow | null,
  settings: DbProtocolSettingsRow,
  nowMs: number,
) {
  const countdown = computeMiningCountdown(session, nowMs, Boolean(settings.mining_paused));
  return {
    serverNow: new Date(nowMs).toISOString(),
    session: session
      ? {
          id: session.id,
          cycleNumber: session.cycle_number,
          startAt: session.start_at,
          endAt: session.end_at,
          durationDays: session.duration_days,
          rewardAmount: Number(session.reward_amount || settings.mining_reward_amount || 0),
          claimedAmount: Number(session.claimed_amount || 0),
          status: countdown.claimable && session.status === 'ACTIVE' ? 'CLAIMABLE' : session.status,
          claimTxHash: session.claim_tx_hash || '',
          claimedAt: session.claimed_at || null,
        }
      : null,
    countdown,
    miningConfig: {
      rewardAsset: settings.roxen_symbol || 'ROXEN',
      rewardAmount: Number(settings.mining_reward_amount || 0),
      durationDays: Number(settings.mining_duration_days || 30),
      paused: Boolean(settings.mining_paused),
      poolAllocation: Number(settings.mining_pool_allocation || 0),
      maxRewardPerUser: Number(settings.mining_max_reward_per_user || 0),
      roxenJettonMasterConfigured: Boolean(settings.roxen_jetton_master?.trim()),
      protocolWalletConfigured: Boolean(settings.admin_protocol_wallet?.trim()),
    },
  };
}
