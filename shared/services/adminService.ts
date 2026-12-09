import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, storage } from '../firebase';
import {
  calculateProportionalXrockReward,
  computeUnlockedNftLevel,
  DUO_ACTIVATION_PRICE,
  GRAM_ACTIVATION_SPLIT,
  generateRecordId,
  validateImageFile,
} from '../domain';
import {
  AccountStatus,
  type AdminRecord,
  AdminRole,
  type AirdropCampaign,
  type AuditLogRecord,
  BOOTSTRAPPED_OWNER_EMAIL,
  CampaignStatus,
  DuoStatus,
  type MiningRatesConfig,
  OperationType,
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
  VALIDATION_LIMITS,
} from '../types';

export async function checkIsAuthorizedAdmin(
  uid: string,
  email?: string | null,
  emailVerified?: boolean,
): Promise<{ authorized: boolean; role: AdminRole | null }> {
  if (emailVerified && email?.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()) {
    return { authorized: true, role: AdminRole.SUPER_ADMIN };
  }
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (snap.exists()) {
      const data = snap.data() as AdminRecord;
      return { authorized: true, role: data.role };
    }
    return { authorized: false, role: null };
  } catch {
    return { authorized: false, role: null };
  }
}

export async function writeAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const logId = generateRecordId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      logId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail.slice(0, 200),
      action: params.action.slice(0, 80),
      targetType: params.targetType.slice(0, 40),
      targetId: params.targetId.slice(0, 128),
      summary: params.summary.slice(0, VALIDATION_LIMITS.AUDIT_SUMMARY_MAX),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${logId}`);
  }
}

export async function fetchAllUsersAdmin(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'userProfiles'), limit(500)));
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => a.userId - b.userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'userProfiles');
  }
}

export async function fetchAllTransactionsAdmin(): Promise<TransactionRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'transactions'), limit(500)));
    return snap.docs
      .map((d) => d.data() as TransactionRecord)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'transactions');
  }
}

export async function fetchAllAuditLogsAdmin(): Promise<AuditLogRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'auditLogs'), limit(200)));
    return snap.docs
      .map((d) => d.data() as AuditLogRecord)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function fetchAllAdmins(): Promise<AdminRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(100)));
    return snap.docs.map((d) => d.data() as AdminRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

export async function savePlatformConfig(
  config: Omit<PlatformConfig, 'updatedAt' | 'updatedByUid'>,
  actor: { uid: string; email: string },
  summary: string,
): Promise<void> {
  try {
    await setDoc(doc(db, 'config', 'platform'), {
      platformName: (config.platformName || 'ROXEN').trim().slice(0, 40),
      logoUrl: (config.logoUrl || '').trim().slice(0, 600),
      telegramUrl: (config.telegramUrl || '').trim().slice(0, 400),
      networkName: (config.networkName || '').trim().slice(0, 80),
      chainId: (config.chainId || '').trim().slice(0, 32),
      rpcUrl: (config.rpcUrl || '').trim().slice(0, 400),
      explorerUrl: (config.explorerUrl || '').trim().slice(0, 400),
      walletConnector: (config.walletConnector || '').trim().slice(0, 80),
      walletConnectProjectId: (config.walletConnectProjectId || '').trim().slice(0, 400),
      treasuryWalletAddress: (config.treasuryWalletAddress || '').trim().slice(0, 100),
      allowSharedWallets: Boolean(config.allowSharedWallets),
      xrockSymbol: (
        config.xrockSymbol && config.xrockSymbol.trim().toUpperCase() !== 'XROCK'
          ? config.xrockSymbol
          : 'GRAM'
      )
        .trim()
        .slice(0, 20),
      xrockContractAddress: (config.xrockContractAddress || '').trim().slice(0, 100),
      xrockDecimals:
        config.xrockDecimals === null || config.xrockDecimals === undefined
          ? null
          : Math.max(0, Math.min(36, Math.floor(Number(config.xrockDecimals)))),
      duoActivationPrice: DUO_ACTIVATION_PRICE,
      miningTokenName: (config.miningTokenName || 'ROXEN Coin').trim().slice(0, 60),
      miningTokenSymbol: (config.miningTokenSymbol || 'ROXEN').trim().slice(0, 20),
      miningTokenContractAddress: (config.miningTokenContractAddress || '').trim().slice(0, 100),
      miningTokenDecimals:
        config.miningTokenDecimals === null || config.miningTokenDecimals === undefined
          ? null
          : Math.max(0, Math.min(36, Math.floor(Number(config.miningTokenDecimals)))),
      miningTokenSupply: (config.miningTokenSupply || '').trim().slice(0, 60),
      miningTokenNetwork: (config.miningTokenNetwork || '').trim().slice(0, 80),
      withdrawalMinXrock:
        config.withdrawalMinXrock === null || config.withdrawalMinXrock === undefined
          ? null
          : Math.max(0, Number(config.withdrawalMinXrock)),
      withdrawalMinMiningToken:
        config.withdrawalMinMiningToken === null || config.withdrawalMinMiningToken === undefined
          ? null
          : Math.max(0, Number(config.withdrawalMinMiningToken)),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
    });
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'UPDATE_PLATFORM_CONFIG',
      targetType: 'config',
      targetId: 'platform',
      summary,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/platform');
  }
}

export async function uploadPlatformLogo(file: File): Promise<string> {
  const validationErr = validateImageFile(file);
  if (validationErr) throw new Error(validationErr);
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const logoRef = ref(storage, `branding/roxen_logo_${Date.now()}.${ext}`);
  await uploadBytes(logoRef, file, { contentType: file.type });
  return getDownloadURL(logoRef);
}

export async function saveMiningRates(
  rates: Record<string, number>,
  actor: { uid: string; email: string },
): Promise<void> {
  const sanitized: Record<string, number> = {};
  for (const [lvl, val] of Object.entries(rates)) {
    if (/^[0-9]+$/.test(lvl) && Number.isFinite(val) && val >= 0) {
      sanitized[lvl] = val;
    }
  }
  try {
    await setDoc(doc(db, 'config', 'miningRates'), {
      rates: sanitized,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
    });
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'UPDATE_MINING_RATES',
      targetType: 'config',
      targetId: 'miningRates',
      summary: `Updated daily mining rates for ${Object.keys(sanitized).length} NFT level(s).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/miningRates');
  }
}

export async function toggleUserSuspension(
  targetUser: UserProfile,
  actor: { uid: string; email: string },
  reason: string,
): Promise<AccountStatus> {
  const nextStatus =
    targetUser.accountStatus === AccountStatus.ACTIVE
      ? AccountStatus.SUSPENDED
      : AccountStatus.ACTIVE;
  try {
    await updateDoc(doc(db, 'userProfiles', targetUser.uid), {
      accountStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: nextStatus === AccountStatus.SUSPENDED ? 'SUSPEND_USER' : 'REACTIVATE_USER',
      targetType: 'user',
      targetId: targetUser.uid,
      summary: `User ID ${targetUser.userId} (${targetUser.displayName}) set to ${nextStatus}. Reason: ${reason || 'Admin action'}`,
    });
    return nextStatus;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userProfiles/${targetUser.uid}`);
  }
}

/**
 * Approves a verified 0.25 GRAM DUO Activation atomically:
 * - Marks transaction VERIFIED
 * - Sets user duoStatus = ACTIVE, unlocks NFT Level 1+ based on direct referrals
 * - Allocates 0.1 GRAM -> direct referrer ONLY if direct referrer has ACTIVE DUO (else unallocated hold)
 * - Allocates 0.05 GRAM -> second-level upline ONLY if second-level upline has ACTIVE DUO (else unallocated hold)
 * - Allocates 0.1 GRAM -> Pool Wallet for NFT mining token price & 30-day distribution
 * - Records every single allocation in /transactions ledger
 */
export async function approveDuoActivationTransaction(
  txRecord: TransactionRecord,
  actor: { uid: string; email: string },
  verificationNote: string,
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', txRecord.txId);
      const txSnap = await tx.get(txRef);
      if (!txSnap.exists()) throw new Error('Transaction record not found.');
      const latestTx = txSnap.data() as TransactionRecord;
      if (latestTx.status !== TransactionStatus.PENDING) {
        throw new Error(`Transaction is already ${latestTx.status}. Duplicate approval blocked.`);
      }

      const userRef = doc(db, 'userProfiles', latestTx.uid);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Target user profile not found.');
      const user = userSnap.data() as UserProfile;

      if (user.duoStatus === DuoStatus.ACTIVE) {
        throw new Error('User DUO is already ACTIVE. Duplicate activation prevented.');
      }

      const poolRef = doc(db, 'config', 'rewardPool');
      const poolSnap = await tx.get(poolRef);
      const pool: RewardPoolConfig = poolSnap.exists()
        ? (poolSnap.data() as RewardPoolConfig)
        : {
            totalXrockReceived: 0,
            availablePoolBalance: 0,
            unallocatedUplineBalance: 0,
            totalXrockDistributed: 0,
            totalPendingPayouts: 0,
            updatedAt: null,
          };

      const directRefSnap = user.referredByUid
        ? await tx.get(doc(db, 'userProfiles', user.referredByUid))
        : null;
      const secondRefSnap = user.secondUplineUid
        ? await tx.get(doc(db, 'userProfiles', user.secondUplineUid))
        : null;

      const now = serverTimestamp();
      const unlockedLevel = computeUnlockedNftLevel(DuoStatus.ACTIVE, user.directPartnersCount);

      // 1. Mark DUO activation tx VERIFIED
      tx.update(txRef, {
        status: TransactionStatus.VERIFIED,
        notes: (verificationNote || 'Verified on-chain and approved by Admin').slice(
          0,
          VALIDATION_LIMITS.NOTES_MAX,
        ),
        updatedAt: now,
      });

      // 2. Activate user DUO & unlock NFT Level 1 (or higher if direct referrals already met)
      tx.update(userRef, {
        duoStatus: DuoStatus.ACTIVE,
        duoActivatedAt: now,
        nftLevel: unlockedLevel,
        updatedAt: now,
      });

      // 3. Record NFT Level unlock ledger entry
      const unlockTxId = generateRecordId('nft');
      tx.set(doc(db, 'transactions', unlockTxId), {
        txId: unlockTxId,
        uid: user.uid,
        userId: user.userId,
        type: TransactionType.NFT_LEVEL_UNLOCK,
        amount: unlockedLevel,
        tokenSymbol: 'NFT_LVL',
        status: TransactionStatus.COMPLETED,
        txHash: latestTx.txHash,
        relatedUserId: user.userId,
        notes: `Unlocked NFT Mining Level ${unlockedLevel} following verified DUO activation.`,
        createdAt: now,
        updatedAt: now,
      });

      let addedUnallocated = 0;

      // 4. Allocate 0.1 GRAM -> Direct Referrer (MUST have ACTIVE DUO, else unallocated hold)
      if (directRefSnap && directRefSnap.exists()) {
        const directUser = directRefSnap.data() as UserProfile;
        if (directUser.duoStatus === DuoStatus.ACTIVE) {
          tx.update(doc(db, 'userProfiles', directUser.uid), {
            xrockBalance: Number(
              (directUser.xrockBalance + GRAM_ACTIVATION_SPLIT.directReferrer).toFixed(6),
            ),
            updatedAt: now,
          });
          const l1TxId = generateRecordId('com1');
          tx.set(doc(db, 'transactions', l1TxId), {
            txId: l1TxId,
            uid: directUser.uid,
            userId: directUser.userId,
            type: TransactionType.DIRECT_REFERRAL_COMMISSION,
            amount: GRAM_ACTIVATION_SPLIT.directReferrer,
            tokenSymbol: 'GRAM',
            status: TransactionStatus.COMPLETED,
            txHash: latestTx.txHash,
            walletAddress: directUser.walletAddress || '',
            relatedUserId: user.userId,
            notes: (directUser.walletAddress
              ? `Direct 0.1 GRAM referral reward auto-routed to wallet ${directUser.walletAddress} (from User${user.userId} DUO activation).`
              : `Direct 0.1 GRAM referral reward from User${user.userId} DUO activation (awaiting connected wallet).`
            ).slice(0, VALIDATION_LIMITS.NOTES_MAX),
            createdAt: now,
            updatedAt: now,
          });
        } else {
          addedUnallocated += GRAM_ACTIVATION_SPLIT.directReferrer;
          const hold1Id = generateRecordId('hold1');
          tx.set(doc(db, 'transactions', hold1Id), {
            txId: hold1Id,
            uid: actor.uid,
            userId: 0,
            type: TransactionType.UNALLOCATED_UPLINE_HOLD,
            amount: GRAM_ACTIVATION_SPLIT.directReferrer,
            tokenSymbol: 'GRAM',
            status: TransactionStatus.COMPLETED,
            txHash: latestTx.txHash,
            relatedUserId: user.userId,
            notes: `Direct referrer User${directUser.userId} DUO is ${directUser.duoStatus} (active DUO required). 0.1 GRAM held in unallocated balance.`.slice(
              0,
              VALIDATION_LIMITS.NOTES_MAX,
            ),
            createdAt: now,
            updatedAt: now,
          });
        }
      } else {
        addedUnallocated += GRAM_ACTIVATION_SPLIT.directReferrer;
        const hold1Id = generateRecordId('hold1');
        tx.set(doc(db, 'transactions', hold1Id), {
          txId: hold1Id,
          uid: actor.uid,
          userId: 0,
          type: TransactionType.UNALLOCATED_UPLINE_HOLD,
          amount: GRAM_ACTIVATION_SPLIT.directReferrer,
          tokenSymbol: 'GRAM',
          status: TransactionStatus.COMPLETED,
          txHash: latestTx.txHash,
          relatedUserId: user.userId,
          notes: `No direct referrer for User${user.userId}. 0.1 GRAM held in unallocated balance.`,
          createdAt: now,
          updatedAt: now,
        });
      }

      // 5. Allocate 0.05 GRAM -> Second-Level Upline (MUST have ACTIVE DUO, else unallocated hold)
      if (secondRefSnap && secondRefSnap.exists()) {
        const secondUser = secondRefSnap.data() as UserProfile;
        if (secondUser.duoStatus === DuoStatus.ACTIVE) {
          tx.update(doc(db, 'userProfiles', secondUser.uid), {
            xrockBalance: Number(
              (secondUser.xrockBalance + GRAM_ACTIVATION_SPLIT.secondLevelUpline).toFixed(6),
            ),
            updatedAt: now,
          });
          const l2TxId = generateRecordId('com2');
          tx.set(doc(db, 'transactions', l2TxId), {
            txId: l2TxId,
            uid: secondUser.uid,
            userId: secondUser.userId,
            type: TransactionType.SECOND_LEVEL_COMMISSION,
            amount: GRAM_ACTIVATION_SPLIT.secondLevelUpline,
            tokenSymbol: 'GRAM',
            status: TransactionStatus.COMPLETED,
            txHash: latestTx.txHash,
            walletAddress: secondUser.walletAddress || '',
            relatedUserId: user.userId,
            notes: (secondUser.walletAddress
              ? `2nd-level 0.05 GRAM referral reward auto-routed to wallet ${secondUser.walletAddress} (from User${user.userId} DUO activation).`
              : `2nd-level 0.05 GRAM referral reward from User${user.userId} DUO activation (awaiting connected wallet).`
            ).slice(0, VALIDATION_LIMITS.NOTES_MAX),
            createdAt: now,
            updatedAt: now,
          });
        } else {
          addedUnallocated += GRAM_ACTIVATION_SPLIT.secondLevelUpline;
          const hold2Id = generateRecordId('hold2');
          tx.set(doc(db, 'transactions', hold2Id), {
            txId: hold2Id,
            uid: actor.uid,
            userId: 0,
            type: TransactionType.UNALLOCATED_UPLINE_HOLD,
            amount: GRAM_ACTIVATION_SPLIT.secondLevelUpline,
            tokenSymbol: 'GRAM',
            status: TransactionStatus.COMPLETED,
            txHash: latestTx.txHash,
            relatedUserId: user.userId,
            notes: `2nd-level upline User${secondUser.userId} DUO is ${secondUser.duoStatus} (active DUO required). 0.05 GRAM held in unallocated balance.`.slice(
              0,
              VALIDATION_LIMITS.NOTES_MAX,
            ),
            createdAt: now,
            updatedAt: now,
          });
        }
      } else {
        addedUnallocated += GRAM_ACTIVATION_SPLIT.secondLevelUpline;
        const hold2Id = generateRecordId('hold2');
        tx.set(doc(db, 'transactions', hold2Id), {
          txId: hold2Id,
          uid: actor.uid,
          userId: 0,
          type: TransactionType.UNALLOCATED_UPLINE_HOLD,
          amount: GRAM_ACTIVATION_SPLIT.secondLevelUpline,
          tokenSymbol: 'GRAM',
          status: TransactionStatus.COMPLETED,
          txHash: latestTx.txHash,
          relatedUserId: user.userId,
          notes: `No second-level upline for User${user.userId}. 0.05 GRAM held in unallocated balance.`,
          createdAt: now,
          updatedAt: now,
        });
      }

      // 6. Allocate 0.1 GRAM -> Pool Wallet for NFT mining token price & distribution
      const poolTxId = generateRecordId('pool');
      tx.set(doc(db, 'transactions', poolTxId), {
        txId: poolTxId,
        uid: actor.uid,
        userId: 0,
        type: TransactionType.ADMIN_POOL_ALLOCATION,
        amount: GRAM_ACTIVATION_SPLIT.adminRewardPool,
        tokenSymbol: 'GRAM',
        status: TransactionStatus.COMPLETED,
        txHash: latestTx.txHash,
        relatedUserId: user.userId,
        notes: `0.1 GRAM NFT mining distribution pool share from User${user.userId} 0.25 GRAM DUO activation.`,
        createdAt: now,
        updatedAt: now,
      });

      tx.set(poolRef, {
        totalXrockReceived: Number((pool.totalXrockReceived + DUO_ACTIVATION_PRICE).toFixed(6)),
        availablePoolBalance: Number(
          (pool.availablePoolBalance + GRAM_ACTIVATION_SPLIT.adminRewardPool).toFixed(6),
        ),
        unallocatedUplineBalance: Number((pool.unallocatedUplineBalance + addedUnallocated).toFixed(6)),
        totalXrockDistributed: pool.totalXrockDistributed,
        totalPendingPayouts: pool.totalPendingPayouts,
        updatedAt: now,
      });
    });

    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'APPROVE_DUO_ACTIVATION',
      targetType: 'transaction',
      targetId: txRecord.txId,
      summary: `Approved 0.25 GRAM DUO activation for User ID ${txRecord.userId} (txHash: ${txRecord.txHash}).`,
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('already') || error.message.includes('Duplicate'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `transactions/${txRecord.txId}`);
  }
}

export async function recordCommissionPayoutHash(
  txRecord: TransactionRecord,
  payoutTxHash: string,
  actor: { uid: string; email: string },
): Promise<void> {
  const cleaned = payoutTxHash.trim().slice(0, 128);
  if (cleaned.length < 8) {
    throw new Error('Enter a valid on-chain payout transaction hash.');
  }
  try {
    await updateDoc(doc(db, 'transactions', txRecord.txId), {
      txHash: cleaned,
      status: TransactionStatus.COMPLETED,
      notes: `Direct ${txRecord.tokenSymbol} wallet payout confirmed (${cleaned}).`.slice(
        0,
        VALIDATION_LIMITS.NOTES_MAX,
      ),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'RECORD_DIRECT_WALLET_PAYOUT',
      targetType: 'transaction',
      targetId: txRecord.txId,
      summary: `Recorded on-chain ${txRecord.amount} ${txRecord.tokenSymbol} direct wallet payout for User ID ${txRecord.userId} (${cleaned}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${txRecord.txId}`);
  }
}

export async function rejectDuoActivationTransaction(
  txRecord: TransactionRecord,
  actor: { uid: string; email: string },
  reason: string,
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', txRecord.txId);
      const userRef = doc(db, 'userProfiles', txRecord.uid);
      const now = serverTimestamp();

      tx.update(txRef, {
        status: TransactionStatus.REJECTED,
        notes: (reason || 'Transaction failed verification').slice(0, VALIDATION_LIMITS.NOTES_MAX),
        updatedAt: now,
      });

      const userSnap = await tx.get(userRef);
      if (userSnap.exists() && (userSnap.data() as UserProfile).duoStatus === DuoStatus.PENDING) {
        tx.update(userRef, {
          duoStatus: DuoStatus.INACTIVE,
          updatedAt: now,
        });
      }
    });

    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'REJECT_DUO_ACTIVATION',
      targetType: 'transaction',
      targetId: txRecord.txId,
      summary: `Rejected DUO activation for User ID ${txRecord.userId}. Reason: ${reason}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${txRecord.txId}`);
  }
}

export async function updateWithdrawalStatus(
  txRecord: TransactionRecord,
  nextStatus: TransactionStatus.COMPLETED | TransactionStatus.REJECTED,
  txHash: string,
  note: string,
  actor: { uid: string; email: string },
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', txRecord.txId);
      const txSnap = await tx.get(txRef);
      if (!txSnap.exists()) throw new Error('Withdrawal not found.');
      const latest = txSnap.data() as TransactionRecord;
      if (latest.status !== TransactionStatus.PENDING) {
        throw new Error(`Withdrawal is already ${latest.status}.`);
      }

      const now = serverTimestamp();
      if (nextStatus === TransactionStatus.COMPLETED) {
        const userRef = doc(db, 'userProfiles', latest.uid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('User not found.');
        const user = userSnap.data() as UserProfile;

        if (latest.tokenSymbol === 'GRAM' || latest.tokenSymbol === 'XROCK') {
          if (user.xrockBalance < latest.amount) {
            throw new Error('User has insufficient verified GRAM balance.');
          }
          tx.update(userRef, {
            xrockBalance: Number((user.xrockBalance - latest.amount).toFixed(6)),
            updatedAt: now,
          });
        }
      }

      tx.update(txRef, {
        status: nextStatus,
        txHash: txHash.trim().slice(0, VALIDATION_LIMITS.TX_HASH_MAX),
        notes: (note || `Marked ${nextStatus} by Admin`).slice(0, VALIDATION_LIMITS.NOTES_MAX),
        updatedAt: now,
      });
    });

    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: `WITHDRAWAL_${nextStatus}`,
      targetType: 'transaction',
      targetId: txRecord.txId,
      summary: `Withdrawal ${txRecord.txId} (${txRecord.amount} ${txRecord.tokenSymbol}) for User ID ${txRecord.userId} marked ${nextStatus}.`,
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('insufficient') || error.message.includes('already'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${txRecord.txId}`);
  }
}

/**
 * Runs 24-hour NFT mining accrual & automatic NFT level unlock check
 * for all ACTIVE DUO users using ONLY Admin-configured daily rates.
 * Enforces >= 24h cooldown since lastMiningAccrualAt to prevent duplicate claims.
 */
export async function runMiningAccrualCycle(params: {
  users: UserProfile[];
  miningRates: MiningRatesConfig | null;
  miningTokenSymbol: string;
  actor: { uid: string; email: string };
}): Promise<{ accruedUsers: number; unlockedUsers: number; totalTokensAccrued: number; skippedUnconfigured: number }> {
  const { users, miningRates, miningTokenSymbol, actor } = params;
  const rates = miningRates?.rates || {};
  const symbol = (miningTokenSymbol || 'MINING_TOKEN').trim().slice(0, 24);
  const nowMs = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  let accruedUsers = 0;
  let unlockedUsers = 0;
  let totalTokensAccrued = 0;
  let skippedUnconfigured = 0;

  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (const user of users) {
    if (user.accountStatus !== AccountStatus.ACTIVE || user.duoStatus !== DuoStatus.ACTIVE) {
      continue;
    }
    const targetLevel = computeUnlockedNftLevel(user.duoStatus, user.directPartnersCount);
    const levelChanged = targetLevel > user.nftLevel;

    const lastMs = user.lastMiningAccrualAt?.toMillis() ?? 0;
    const eligibleForAccrual = lastMs === 0 || nowMs - lastMs >= DAY_MS;
    const rate = rates[String(targetLevel)];

    if (levelChanged) {
      unlockedUsers++;
      const unlockTxId = generateRecordId('nft');
      batch.set(doc(db, 'transactions', unlockTxId), {
        txId: unlockTxId,
        uid: user.uid,
        userId: user.userId,
        type: TransactionType.NFT_LEVEL_UNLOCK,
        amount: targetLevel,
        tokenSymbol: 'NFT_LVL',
        status: TransactionStatus.COMPLETED,
        txHash: '',
        relatedUserId: user.userId,
        notes: `Automatic NFT Mining Level ${targetLevel} unlock (${user.directPartnersCount} direct partners).`,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (eligibleForAccrual && rate !== undefined && rate > 0) {
      accruedUsers++;
      totalTokensAccrued = Number((totalTokensAccrued + rate).toFixed(6));
      batch.update(doc(db, 'userProfiles', user.uid), {
        nftLevel: targetLevel,
        miningTokenBalance: Number((user.miningTokenBalance + rate).toFixed(6)),
        lastMiningAccrualAt: now,
        updatedAt: now,
      });
      const mineTxId = generateRecordId('mine');
      batch.set(doc(db, 'transactions', mineTxId), {
        txId: mineTxId,
        uid: user.uid,
        userId: user.userId,
        type: TransactionType.MINING_ACCRUAL,
        amount: rate,
        tokenSymbol: symbol,
        status: TransactionStatus.COMPLETED,
        txHash: '',
        relatedUserId: null,
        notes: `24-hour NFT Level ${targetLevel} mining accrual.`,
        createdAt: now,
        updatedAt: now,
      });
    } else if (levelChanged) {
      batch.update(doc(db, 'userProfiles', user.uid), {
        nftLevel: targetLevel,
        updatedAt: now,
      });
    } else if (eligibleForAccrual && (rate === undefined || rate <= 0)) {
      skippedUnconfigured++;
    }
  }

  if (accruedUsers > 0 || unlockedUsers > 0) {
    try {
      await batch.commit();
      await writeAuditLog({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'RUN_MINING_ACCRUAL',
        targetType: 'mining',
        targetId: 'cycle',
        summary: `Accrued ${totalTokensAccrued} ${symbol} across ${accruedUsers} user(s); unlocked ${unlockedUsers} NFT level upgrade(s).`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'userProfiles');
    }
  }

  return { accruedUsers, unlockedUsers, totalTokensAccrued, skippedUnconfigured };
}

export async function saveAirdropCampaign(
  campaign: Omit<AirdropCampaign, 'campaignId' | 'createdAt' | 'updatedAt'> & { campaignId?: string },
  actor: { uid: string; email: string },
): Promise<string> {
  const isNew = !campaign.campaignId;
  const campaignId = campaign.campaignId || generateRecordId('air');
  const now = serverTimestamp();

  try {
    if (isNew) {
      await setDoc(doc(db, 'airdropCampaigns', campaignId), {
        campaignId,
        title: campaign.title.trim().slice(0, VALIDATION_LIMITS.CAMPAIGN_TITLE_MAX),
        tokenSymbol: campaign.tokenSymbol.trim().slice(0, 24),
        allocationPerReferral:
          campaign.allocationPerReferral === null || campaign.allocationPerReferral === undefined
            ? null
            : Math.max(0, Number(campaign.allocationPerReferral)),
        minDirectReferrals: Math.max(0, Math.floor(Number(campaign.minDirectReferrals || 0))),
        requireDuoActive: Boolean(campaign.requireDuoActive),
        startDate: campaign.startDate.slice(0, 40),
        endDate: campaign.endDate.slice(0, 40),
        status: campaign.status || CampaignStatus.DRAFT,
        notes: campaign.notes.trim().slice(0, VALIDATION_LIMITS.CAMPAIGN_NOTES_MAX),
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await updateDoc(doc(db, 'airdropCampaigns', campaignId), {
        title: campaign.title.trim().slice(0, VALIDATION_LIMITS.CAMPAIGN_TITLE_MAX),
        tokenSymbol: campaign.tokenSymbol.trim().slice(0, 24),
        allocationPerReferral:
          campaign.allocationPerReferral === null || campaign.allocationPerReferral === undefined
            ? null
            : Math.max(0, Number(campaign.allocationPerReferral)),
        minDirectReferrals: Math.max(0, Math.floor(Number(campaign.minDirectReferrals || 0))),
        requireDuoActive: Boolean(campaign.requireDuoActive),
        startDate: campaign.startDate.slice(0, 40),
        endDate: campaign.endDate.slice(0, 40),
        status: campaign.status,
        notes: campaign.notes.trim().slice(0, VALIDATION_LIMITS.CAMPAIGN_NOTES_MAX),
        updatedAt: now,
      });
    }

    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: isNew ? 'CREATE_AIRDROP_CAMPAIGN' : 'UPDATE_AIRDROP_CAMPAIGN',
      targetType: 'airdropCampaign',
      targetId: campaignId,
      summary: `${isNew ? 'Created' : 'Updated'} airdrop campaign "${campaign.title}" (${campaign.status}).`,
    });
    return campaignId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `airdropCampaigns/${campaignId}`);
  }
}

export async function recalculateAirdropAllocations(
  campaign: AirdropCampaign,
  users: UserProfile[],
  actor: { uid: string; email: string },
): Promise<number> {
  if (campaign.allocationPerReferral === null || campaign.allocationPerReferral === undefined || campaign.allocationPerReferral <= 0) {
    throw new Error('Configure a positive allocation per eligible referral before running allocation.');
  }
  const batch = writeBatch(db);
  const now = serverTimestamp();
  let updatedCount = 0;

  for (const user of users) {
    if (user.accountStatus !== AccountStatus.ACTIVE) continue;
    if (campaign.requireDuoActive && user.duoStatus !== DuoStatus.ACTIVE) continue;
    if (user.directPartnersCount < campaign.minDirectReferrals) continue;

    const entitlement = Number((user.directPartnersCount * campaign.allocationPerReferral).toFixed(6));
    if (entitlement === user.airdropEligibleBalance) continue;

    updatedCount++;
    batch.update(doc(db, 'userProfiles', user.uid), {
      airdropEligibleBalance: entitlement,
      updatedAt: now,
    });
    const txId = generateRecordId('airtx');
    batch.set(doc(db, 'transactions', txId), {
      txId,
      uid: user.uid,
      userId: user.userId,
      type: TransactionType.AIRDROP_ALLOCATION,
      amount: entitlement,
      tokenSymbol: (campaign.tokenSymbol || 'AIRDROP').slice(0, 24),
      status: TransactionStatus.COMPLETED,
      txHash: '',
      relatedUserId: null,
      notes: `Campaign "${campaign.title}": ${user.directPartnersCount} eligible direct referrals.`,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (updatedCount > 0) {
    try {
      await batch.commit();
      await writeAuditLog({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'SYNC_AIRDROP_ENTITLEMENTS',
        targetType: 'airdropCampaign',
        targetId: campaign.campaignId,
        summary: `Updated airdrop entitlements for ${updatedCount} eligible member(s).`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'userProfiles');
    }
  }
  return updatedCount;
}

/**
 * Creates a 30-day XROCK reward period and pre-calculates proportional rewards
 * strictly without exceeding the verified available Admin Reward Pool.
 */
export async function createAndCalculateRewardPeriod(params: {
  label: string;
  startDate: string;
  endDate: string;
  availableDistributionAmount: number;
  pool: RewardPoolConfig;
  users: UserProfile[];
  actor: { uid: string; email: string };
}): Promise<{ periodId: string; payoutsCount: number; totalMiningTokens: number }> {
  const { label, startDate, endDate, availableDistributionAmount, pool, users, actor } = params;
  if (availableDistributionAmount <= 0) {
    throw new Error('Distribution amount must be greater than 0 GRAM.');
  }
  if (availableDistributionAmount > pool.availablePoolBalance) {
    throw new Error(
      `Cannot distribute ${availableDistributionAmount} GRAM — verified Pool Wallet balance is only ${pool.availablePoolBalance} GRAM.`,
    );
  }

  const eligibleUsers = users.filter(
    (u) => u.accountStatus === AccountStatus.ACTIVE && u.miningTokenBalance > 0,
  );
  const totalMiningTokens = eligibleUsers.reduce((acc, u) => acc + u.miningTokenBalance, 0);

  const periodId = generateRecordId('per');
  const now = serverTimestamp();
  const batch = writeBatch(db);

  batch.set(doc(db, 'rewardPeriods', periodId), {
    periodId,
    label: label.trim().slice(0, VALIDATION_LIMITS.PERIOD_LABEL_MAX),
    startDate: startDate.slice(0, 40),
    endDate: endDate.slice(0, 40),
    availableDistributionAmount,
    totalEligibleMiningTokens: Number(totalMiningTokens.toFixed(6)),
    participatingUsersCount: eligibleUsers.length,
    status: RewardPeriodStatus.CALCULATED,
    approvedByUid: null,
    createdAt: now,
    updatedAt: now,
  });

  for (const user of eligibleUsers) {
    const reward = calculateProportionalXrockReward(
      user.miningTokenBalance,
      totalMiningTokens,
      availableDistributionAmount,
    );
    const payoutId = generateRecordId('pay');
    batch.set(doc(db, 'rewardPayouts', payoutId), {
      payoutId,
      periodId,
      periodLabel: label.trim().slice(0, VALIDATION_LIMITS.PERIOD_LABEL_MAX),
      uid: user.uid,
      userId: user.userId,
      displayName: user.displayName,
      eligibleMiningTokens: user.miningTokenBalance,
      totalPoolMiningTokens: Number(totalMiningTokens.toFixed(6)),
      availableXrockPool: availableDistributionAmount,
      calculatedXrockReward: reward,
      status: PayoutStatus.CALCULATED,
      txHash: '',
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'CREATE_REWARD_PERIOD',
      targetType: 'rewardPeriod',
      targetId: periodId,
      summary: `Calculated 30-day period "${label}" (${availableDistributionAmount} GRAM across ${eligibleUsers.length} user(s)).`,
    });
    return { periodId, payoutsCount: eligibleUsers.length, totalMiningTokens };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rewardPeriods/${periodId}`);
  }
}

/**
 * Approves & distributes a calculated 30-day reward period atomically.
 * Prevents double payment and never distributes more than verified pool balance.
 */
export async function approveAndDistributeRewardPeriod(params: {
  period: RewardPeriod;
  payouts: RewardPayout[];
  txHash: string;
  actor: { uid: string; email: string };
}): Promise<void> {
  const { period, payouts, txHash, actor } = params;
  if (period.status === RewardPeriodStatus.DISTRIBUTED) {
    throw new Error('This reward period has already been distributed. Double payout blocked.');
  }

  const totalPayoutSum = payouts.reduce((acc, p) => acc + p.calculatedXrockReward, 0);

  try {
    await runTransaction(db, async (tx) => {
      const periodRef = doc(db, 'rewardPeriods', period.periodId);
      const periodSnap = await tx.get(periodRef);
      if (!periodSnap.exists()) throw new Error('Reward period not found.');
      if ((periodSnap.data() as RewardPeriod).status === RewardPeriodStatus.DISTRIBUTED) {
        throw new Error('Period already distributed.');
      }

      const poolRef = doc(db, 'config', 'rewardPool');
      const poolSnap = await tx.get(poolRef);
      if (!poolSnap.exists()) throw new Error('Reward pool record not found.');
      const pool = poolSnap.data() as RewardPoolConfig;
      if (totalPayoutSum > pool.availablePoolBalance) {
        throw new Error(
          `Total payout (${totalPayoutSum} GRAM) exceeds verified pool balance (${pool.availablePoolBalance} GRAM).`,
        );
      }

      // Read all user docs first
      const userSnaps = new Map<string, UserProfile>();
      for (const p of payouts) {
        if (p.status === PayoutStatus.PAID) continue;
        const uSnap = await tx.get(doc(db, 'userProfiles', p.uid));
        if (uSnap.exists()) {
          userSnaps.set(p.uid, uSnap.data() as UserProfile);
        }
      }

      const now = serverTimestamp();

      for (const p of payouts) {
        if (p.status === PayoutStatus.PAID) continue;
        const user = userSnaps.get(p.uid);
        if (!user) continue;

        tx.update(doc(db, 'rewardPayouts', p.payoutId), {
          status: PayoutStatus.PAID,
          txHash: txHash.trim().slice(0, VALIDATION_LIMITS.TX_HASH_MAX),
          updatedAt: now,
        });

        tx.update(doc(db, 'userProfiles', p.uid), {
          xrockBalance: Number((user.xrockBalance + p.calculatedXrockReward).toFixed(6)),
          updatedAt: now,
        });

        const txId = generateRecordId('rew');
        tx.set(doc(db, 'transactions', txId), {
          txId,
          uid: p.uid,
          userId: p.userId,
          type: TransactionType.XROCK_REWARD,
          amount: p.calculatedXrockReward,
          tokenSymbol: 'GRAM',
          status: TransactionStatus.COMPLETED,
          txHash: txHash.trim().slice(0, VALIDATION_LIMITS.TX_HASH_MAX),
          relatedUserId: null,
          notes: `30-day proportional GRAM reward for "${period.label}".`,
          createdAt: now,
          updatedAt: now,
        });
      }

      tx.update(periodRef, {
        status: RewardPeriodStatus.DISTRIBUTED,
        approvedByUid: actor.uid,
        updatedAt: now,
      });

      tx.update(poolRef, {
        availablePoolBalance: Number((pool.availablePoolBalance - totalPayoutSum).toFixed(6)),
        totalXrockDistributed: Number((pool.totalXrockDistributed + totalPayoutSum).toFixed(6)),
        updatedAt: now,
      });
    });

    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'DISTRIBUTE_REWARD_PERIOD',
      targetType: 'rewardPeriod',
      targetId: period.periodId,
      summary: `Distributed ${totalPayoutSum.toFixed(4)} GRAM for period "${period.label}" across ${payouts.length} member(s).`,
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('already') || error.message.includes('exceeds'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rewardPeriods/${period.periodId}`);
  }
}

export async function grantAdminRole(params: {
  uid: string;
  email: string;
  role: AdminRole;
  actor: { uid: string; email: string };
}): Promise<void> {
  const cleanUid = params.uid.trim();
  if (!VALIDATION_LIMITS.ID_PATTERN.test(cleanUid)) {
    throw new Error('Invalid Firebase UID format.');
  }
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      uid: cleanUid,
      email: params.email.trim().slice(0, 200),
      role: params.role,
      grantedByUid: params.actor.uid,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'GRANT_ADMIN_ROLE',
      targetType: 'admin',
      targetId: cleanUid,
      summary: `Granted ${params.role} role to ${params.email} (${cleanUid}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${cleanUid}`);
  }
}

export async function revokeAdminRole(
  targetUid: string,
  targetEmail: string,
  actor: { uid: string; email: string },
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
    await writeAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'REVOKE_ADMIN_ROLE',
      targetType: 'admin',
      targetId: targetUid,
      summary: `Revoked Admin access from ${targetEmail} (${targetUid}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${targetUid}`);
  }
}

export async function fetchPayoutsForPeriod(periodId: string): Promise<RewardPayout[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'rewardPayouts'), where('periodId', '==', periodId), limit(500)),
    );
    return snap.docs
      .map((d) => d.data() as RewardPayout)
      .sort((a, b) => b.calculatedXrockReward - a.calculatedXrockReward);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rewardPayouts');
  }
}
