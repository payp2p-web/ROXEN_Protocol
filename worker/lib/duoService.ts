import { randomUuid } from './crypto';
import {
  extractMsgHashFromBoc,
  verifyOnChainJettonOrTonTransfer,
} from './tonVerify';
import { writeAuditLog } from './session';
import type { DbProtocolSettingsRow, DbUserRow, WorkerEnv } from '../types';

export const DUO_PRICE_GRAM = 0.25;
export const SPLIT_DIRECT_GRAM = 0.1;
export const SPLIT_SECOND_GRAM = 0.05;
export const SPLIT_POOL_GRAM = 0.1;

function addDaysIso(startIso: string, days: number): string {
  const ms = Date.parse(startIso) + Math.max(1, days) * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

export async function finalizeVerifiedDuoActivation(params: {
  env: WorkerEnv;
  user: DbUserRow;
  activationId: string;
  activationRef: string;
  txHash: string;
  txLt?: string;
  settings: DbProtocolSettingsRow;
  notes: string;
}): Promise<{ alreadyActive: boolean; distributionsCreated: number }> {
  const { env, user, activationId, activationRef, txHash, txLt, settings, notes } = params;
  const nowIso = new Date().toISOString();

  // Guard duplicate activation atomically
  const freshUser = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
    .bind(user.id)
    .first<DbUserRow>();
  if (!freshUser) {
    throw new Error('User record not found.');
  }
  if (freshUser.duo_status === 'ACTIVE') {
    return { alreadyActive: true, distributionsCreated: 0 };
  }

  // Verify unique txHash not used elsewhere
  if (txHash) {
    const dupe = await env.DB.prepare(
      `SELECT id, user_id FROM duo_activations WHERE tx_hash = ? AND id != ? LIMIT 1`,
    )
      .bind(txHash, activationId)
      .first<{ id: string; user_id: string }>();
    if (dupe) {
      throw new Error('Transaction hash has already been used for another DUO activation.');
    }
  }

  // Update activation record
  await env.DB.prepare(
    `UPDATE duo_activations
     SET status = 'VERIFIED',
         tx_hash = CASE WHEN ? != '' THEN ? ELSE tx_hash END,
         tx_lt = COALESCE(?, tx_lt),
         verified_on_chain = 1,
         notes = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(txHash, txHash, txLt || '', notes.slice(0, 300), nowIso, activationId)
    .run();

  // Compute NFT Level (>= 1 upon DUO activation)
  const unlockedLevel = Math.max(1, Math.floor(Math.sqrt(Math.max(0, freshUser.direct_partners_count) + 1)));

  await env.DB.prepare(
    `UPDATE users
     SET duo_status = 'ACTIVE',
         duo_activated_at = ?,
         nft_level = CASE WHEN nft_level < ? THEN ? ELSE nft_level END,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(nowIso, unlockedLevel, unlockedLevel, nowIso, freshUser.id)
    .run();

  // Create initial 30-day NFT Mining Session if user does not have one yet
  const durationDays = Math.max(1, Number(settings.mining_duration_days || 30));
  const rewardAmount = Number(settings.mining_reward_amount || 0);
  const existingSession = await env.DB.prepare(
    `SELECT id FROM nft_mining_sessions WHERE user_id = ? LIMIT 1`,
  )
    .bind(freshUser.id)
    .first<{ id: string }>();
  if (!existingSession) {
    await env.DB.prepare(
      `INSERT INTO nft_mining_sessions (
        id, user_id, cycle_number, start_at, end_at, duration_days,
        reward_amount, claimed_amount, status, created_at, updated_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, 0, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        freshUser.id,
        nowIso,
        addDaysIso(nowIso, durationDays),
        durationDays,
        rewardAmount,
        settings.mining_paused ? 'PAUSED' : 'ACTIVE',
        nowIso,
        nowIso,
      )
      .run();
  }

  // Record DUO activation ledger transaction
  await env.DB.prepare(
    `INSERT OR IGNORE INTO transactions (
      id, tx_code, user_id, member_id, type, amount, token_symbol, status,
      tx_hash, wallet_address, related_member_id, notes, idempotency_key, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'DUO_ACTIVATION', ?, 'GRAM', 'VERIFIED', ?, ?, NULL, ?, ?, ?, ?)`,
  )
    .bind(
      randomUuid(),
      `DUO-${freshUser.member_id}-${activationRef}`,
      freshUser.id,
      freshUser.member_id,
      DUO_PRICE_GRAM,
      txHash,
      freshUser.wallet_address,
      notes.slice(0, 280),
      `duo:${activationId}:activation`,
      nowIso,
      nowIso,
    )
    .run();

  // Smart contract / automated on-chain distribution status
  const contractDeployed = Boolean(settings.duo_contract_address?.trim());
  const payoutStatus = contractDeployed ? 'COMPLETED' : 'UNDEPLOYED_CONTRACT';
  const fallbackPolicy = settings.referral_fallback_policy || 'protocol_pool';

  let poolDelta = SPLIT_POOL_GRAM;
  let unallocatedDelta = 0;
  let distributionsCreated = 0;

  // 1. Direct Referrer (0.10 GRAM, active DUO required)
  const directUpline = freshUser.referred_by_id
    ? await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
        .bind(freshUser.referred_by_id)
        .first<DbUserRow>()
    : null;

  if (directUpline && directUpline.duo_status === 'ACTIVE' && directUpline.account_status === 'ACTIVE') {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO duo_distributions (
        id, activation_id, recipient_role, recipient_user_id, recipient_member_id,
        recipient_wallet, amount, token_symbol, status, tx_hash, notes, created_at, updated_at
      ) VALUES (?, ?, 'direct_referrer', ?, ?, ?, ?, 'GRAM', ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        activationId,
        directUpline.id,
        directUpline.member_id,
        directUpline.wallet_address,
        SPLIT_DIRECT_GRAM,
        payoutStatus,
        contractDeployed ? txHash : '',
        contractDeployed
          ? `0.10 GRAM auto-routed via DUO smart contract from Member #${freshUser.member_id}`
          : `Eligible 0.10 GRAM direct reward from Member #${freshUser.member_id} (pending smart contract deployment)`,
        nowIso,
        nowIso,
      )
      .run();

    await env.DB.prepare(
      `UPDATE users SET gram_balance = gram_balance + ?, updated_at = ? WHERE id = ?`,
    )
      .bind(SPLIT_DIRECT_GRAM, nowIso, directUpline.id)
      .run();

    await env.DB.prepare(
      `INSERT OR IGNORE INTO transactions (
        id, tx_code, user_id, member_id, type, amount, token_symbol, status,
        tx_hash, wallet_address, related_member_id, notes, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'DIRECT_REFERRAL_COMMISSION', ?, 'GRAM', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        `DIR-${directUpline.member_id}-${activationRef}`,
        directUpline.id,
        directUpline.member_id,
        SPLIT_DIRECT_GRAM,
        contractDeployed ? 'COMPLETED' : 'PENDING',
        contractDeployed ? txHash : '',
        directUpline.wallet_address,
        freshUser.member_id,
        contractDeployed
          ? `Direct referral 0.10 GRAM from Member #${freshUser.member_id}`
          : `Direct referral 0.10 GRAM accrued from Member #${freshUser.member_id} (awaiting on-chain contract settlement)`,
        `duo:${activationId}:direct`,
        nowIso,
        nowIso,
      )
      .run();
    distributionsCreated += 1;
  } else {
    // Fallback for missing/inactive direct referrer
    const role = fallbackPolicy === 'protocol_pool' ? 'protocol_pool' : 'unallocated_hold';
    if (fallbackPolicy === 'protocol_pool') {
      poolDelta += SPLIT_DIRECT_GRAM;
    } else {
      unallocatedDelta += SPLIT_DIRECT_GRAM;
    }
    await env.DB.prepare(
      `INSERT OR IGNORE INTO transactions (
        id, tx_code, user_id, member_id, type, amount, token_symbol, status,
        tx_hash, wallet_address, related_member_id, notes, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, NULL, 0, ?, ?, 'GRAM', 'COMPLETED', ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        `FBD-${freshUser.member_id}-${activationRef}`,
        role === 'protocol_pool' ? 'ADMIN_POOL_ALLOCATION' : 'UNALLOCATED_UPLINE_HOLD',
        SPLIT_DIRECT_GRAM,
        txHash,
        settings.admin_protocol_wallet,
        freshUser.member_id,
        `Direct upline missing/inactive fallback (${fallbackPolicy}) from Member #${freshUser.member_id}`,
        `duo:${activationId}:direct_fallback`,
        nowIso,
        nowIso,
      )
      .run();
  }

  // 2. 2nd-Level Upline (0.05 GRAM, active DUO required)
  const secondUpline = freshUser.second_upline_id
    ? await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
        .bind(freshUser.second_upline_id)
        .first<DbUserRow>()
    : null;

  if (secondUpline && secondUpline.duo_status === 'ACTIVE' && secondUpline.account_status === 'ACTIVE') {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO duo_distributions (
        id, activation_id, recipient_role, recipient_user_id, recipient_member_id,
        recipient_wallet, amount, token_symbol, status, tx_hash, notes, created_at, updated_at
      ) VALUES (?, ?, 'second_upline', ?, ?, ?, ?, 'GRAM', ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        activationId,
        secondUpline.id,
        secondUpline.member_id,
        secondUpline.wallet_address,
        SPLIT_SECOND_GRAM,
        payoutStatus,
        contractDeployed ? txHash : '',
        contractDeployed
          ? `0.05 GRAM 2nd-level upline auto-routed via DUO smart contract from Member #${freshUser.member_id}`
          : `Eligible 0.05 GRAM 2nd-level upline reward from Member #${freshUser.member_id} (pending smart contract deployment)`,
        nowIso,
        nowIso,
      )
      .run();

    await env.DB.prepare(
      `UPDATE users SET gram_balance = gram_balance + ?, updated_at = ? WHERE id = ?`,
    )
      .bind(SPLIT_SECOND_GRAM, nowIso, secondUpline.id)
      .run();

    await env.DB.prepare(
      `INSERT OR IGNORE INTO transactions (
        id, tx_code, user_id, member_id, type, amount, token_symbol, status,
        tx_hash, wallet_address, related_member_id, notes, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'SECOND_LEVEL_COMMISSION', ?, 'GRAM', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        `SEC-${secondUpline.member_id}-${activationRef}`,
        secondUpline.id,
        secondUpline.member_id,
        SPLIT_SECOND_GRAM,
        contractDeployed ? 'COMPLETED' : 'PENDING',
        contractDeployed ? txHash : '',
        secondUpline.wallet_address,
        freshUser.member_id,
        contractDeployed
          ? `2nd-level upline 0.05 GRAM from Member #${freshUser.member_id}`
          : `2nd-level upline 0.05 GRAM accrued from Member #${freshUser.member_id} (awaiting on-chain contract settlement)`,
        `duo:${activationId}:second`,
        nowIso,
        nowIso,
      )
      .run();
    distributionsCreated += 1;
  } else {
    const role = fallbackPolicy === 'protocol_pool' ? 'protocol_pool' : 'unallocated_hold';
    if (fallbackPolicy === 'protocol_pool') {
      poolDelta += SPLIT_SECOND_GRAM;
    } else {
      unallocatedDelta += SPLIT_SECOND_GRAM;
    }
    await env.DB.prepare(
      `INSERT OR IGNORE INTO transactions (
        id, tx_code, user_id, member_id, type, amount, token_symbol, status,
        tx_hash, wallet_address, related_member_id, notes, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, NULL, 0, ?, ?, 'GRAM', 'COMPLETED', ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomUuid(),
        `FBS-${freshUser.member_id}-${activationRef}`,
        role === 'protocol_pool' ? 'ADMIN_POOL_ALLOCATION' : 'UNALLOCATED_UPLINE_HOLD',
        SPLIT_SECOND_GRAM,
        txHash,
        settings.admin_protocol_wallet,
        freshUser.member_id,
        `2nd-level upline missing/inactive fallback (${fallbackPolicy}) from Member #${freshUser.member_id}`,
        `duo:${activationId}:second_fallback`,
        nowIso,
        nowIso,
      )
      .run();
  }

  // 3. Admin Protocol Pool (0.10 GRAM base share)
  await env.DB.prepare(
    `INSERT OR IGNORE INTO duo_distributions (
      id, activation_id, recipient_role, recipient_user_id, recipient_member_id,
      recipient_wallet, amount, token_symbol, status, tx_hash, notes, created_at, updated_at
    ) VALUES (?, ?, 'protocol_pool', NULL, 0, ?, ?, 'GRAM', 'COMPLETED', ?, ?, ?, ?)`,
  )
    .bind(
      randomUuid(),
      activationId,
      settings.admin_protocol_wallet,
      poolDelta,
      txHash,
      `Protocol Pool allocation (0.10 GRAM base + fallback=${poolDelta.toFixed(2)} GRAM) from Member #${freshUser.member_id}`,
      nowIso,
      nowIso,
    )
    .run();

  await env.DB.prepare(
    `INSERT OR IGNORE INTO transactions (
      id, tx_code, user_id, member_id, type, amount, token_symbol, status,
      tx_hash, wallet_address, related_member_id, notes, idempotency_key, created_at, updated_at
    ) VALUES (?, ?, NULL, 0, 'ADMIN_POOL_ALLOCATION', ?, 'GRAM', 'COMPLETED', ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      randomUuid(),
      `POOL-${freshUser.member_id}-${activationRef}`,
      SPLIT_POOL_GRAM,
      txHash,
      settings.admin_protocol_wallet,
      freshUser.member_id,
      `0.10 GRAM NFT Mining Pool share from Member #${freshUser.member_id}`,
      `duo:${activationId}:pool`,
      nowIso,
      nowIso,
    )
    .run();

  await env.DB.prepare(
    `UPDATE protocol_settings
     SET total_gram_received = total_gram_received + ?,
         available_pool_balance = available_pool_balance + ?,
         unallocated_upline_balance = unallocated_upline_balance + ?,
         updated_at = ?
     WHERE id = 'global'`,
  )
    .bind(DUO_PRICE_GRAM, poolDelta, unallocatedDelta, nowIso)
    .run();

  await writeAuditLog(env.DB, {
    actorUserId: freshUser.id,
    actorLabel: `Member #${freshUser.member_id}`,
    actorRole: 'user',
    action: 'DUO_ACTIVATED_ONCHAIN',
    targetType: 'duo_activations',
    targetId: activationId,
    summary: `Verified 0.25 GRAM DUO activation for Member #${freshUser.member_id}. Split: ${SPLIT_DIRECT_GRAM}/${SPLIT_SECOND_GRAM}/${SPLIT_POOL_GRAM} GRAM (fallback=${fallbackPolicy}).`,
    metadata: { txHash, contractDeployed, poolDelta, unallocatedDelta },
  });

  return { alreadyActive: false, distributionsCreated: distributionsCreated + 1 };
}

export async function verifyAndProcessDuoRecord(params: {
  env: WorkerEnv;
  user: DbUserRow;
  settings: DbProtocolSettingsRow;
  activationId: string;
  activationRef: string;
  bocBase64?: string;
}): Promise<{
  status: 'ACTIVE' | 'PENDING' | 'UNCONFIGURED';
  message: string;
  txHash?: string;
}> {
  const bocHash = params.bocBase64 ? extractMsgHashFromBoc(params.bocBase64) : '';
  const receiver =
    params.settings.duo_contract_address?.trim() || params.settings.admin_protocol_wallet?.trim() || '';

  const check = await verifyOnChainJettonOrTonTransfer({
    settings: params.settings,
    tonApiKey: params.env.TON_API_KEY,
    senderWalletNormalized: params.user.wallet_normalized,
    expectedRecipient: receiver,
    expectedAmountDecimal: Number(params.settings.duo_activation_price || DUO_PRICE_GRAM),
    assetMode: 'GRAM',
    activationMemo: params.activationRef,
    txHashOrBocHash: bocHash || undefined,
  });

  if (check.verified && check.txHash) {
    await finalizeVerifiedDuoActivation({
      env: params.env,
      user: params.user,
      activationId: params.activationId,
      activationRef: params.activationRef,
      txHash: check.txHash,
      txLt: check.txLt,
      settings: params.settings,
      notes: check.message,
    });
    return { status: 'ACTIVE', message: check.message, txHash: check.txHash };
  }

  if (check.status === 'UNCONFIGURED' || check.status === 'INVALID') {
    return { status: 'UNCONFIGURED', message: check.message };
  }

  return { status: 'PENDING', message: check.message };
}
