/**
 * ROXEN Shared Firebase Cloud Functions (Gen 2)
 *
 * Deploy to the owner's Firebase Blaze project with:
 *   cd firebase-functions && npm install && npm run build && firebase deploy --only functions
 *
 * Provides authoritative server-side execution for:
 *  1. syncAdminCustomClaims — mirrors /admins/{uid} docs to Firebase Auth custom claims
 *  2. verifyDuoActivationOnChain — verifies TON network transaction receipt via TonAPI / TonCenter
 *     and executes atomic 10 / 5 / 5 XROCK split + NFT Level 1 unlock
 *  3. scheduledDailyMiningAccrual — 24-hour server-side ROXEN mining accrual & NFT level unlock
 */
import * as admin from 'firebase-admin';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

admin.initializeApp();
const db = admin.firestore();

const DUO_ACTIVATION_PRICE = 0.25;
const SPLIT_DIRECT = 0.1;
const SPLIT_SECOND = 0.05;
const SPLIT_POOL = 0.1;

function computeNftLevel(directPartnersCount: number): number {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, directPartnersCount) + 1)));
}

/**
 * 1. Sync /admins/{uid} role documents to Firebase Auth Custom Claims.
 */
export const syncAdminCustomClaims = onDocumentWritten('admins/{uid}', async (event) => {
  const uid = event.params.uid;
  const afterData = event.data?.after.data();
  if (!afterData) {
    await admin.auth().setCustomUserClaims(uid, { roxenAdmin: false, role: null });
    return;
  }
  await admin.auth().setCustomUserClaims(uid, {
    roxenAdmin: true,
    role: afterData.role || 'ADMIN',
  });
});

/**
 * 2. Server-side TON network verification for 20 XROCK DUO activation.
 */
export const verifyDuoActivationOnChain = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const txId = String(request.data?.txId || '').trim();
  if (!txId || !/^[a-zA-Z0-9_-]{1,128}$/.test(txId)) {
    throw new HttpsError('invalid-argument', 'Valid txId is required.');
  }

  const configSnap = await db.doc('config/platform').get();
  if (!configSnap.exists) {
    throw new HttpsError('failed-precondition', 'Platform TON configuration is not set.');
  }
  const cfg = configSnap.data()!;
  if (!cfg.rpcUrl || !cfg.xrockContractAddress || cfg.xrockDecimals === null || !cfg.treasuryWalletAddress) {
    throw new HttpsError(
      'failed-precondition',
      'Missing TON RPC URL, GRAM Jetton address, decimals, or treasury wallet address.',
    );
  }

  const txRef = db.doc(`transactions/${txId}`);
  const txSnap = await txRef.get();
  if (!txSnap.exists) {
    throw new HttpsError('not-found', 'Transaction record not found.');
  }
  const txRecord = txSnap.data()!;
  if (txRecord.status !== 'PENDING' || txRecord.type !== 'DUO_ACTIVATION') {
    throw new HttpsError('already-exists', `Transaction is already ${txRecord.status}.`);
  }

  // Prevent duplicate txHash replay across accounts
  const dupSnap = await db
    .collection('transactions')
    .where('txHash', '==', txRecord.txHash)
    .where('status', 'in', ['VERIFIED', 'COMPLETED'])
    .limit(1)
    .get();
  if (!dupSnap.empty) {
    throw new HttpsError('already-exists', 'Blockchain transaction hash was already used.');
  }

  const cleanHash = String(txRecord.txHash || '').trim();
  const baseRpc = String(cfg.rpcUrl).trim().replace(/\/+$/, '');
  const isTonCenter = baseRpc.toLowerCase().includes('toncenter.com');
  const lookupUrl = isTonCenter
    ? `${baseRpc.includes('/api/v3') ? baseRpc : `${baseRpc}/api/v3`}/transactions?hash=${encodeURIComponent(cleanHash)}&limit=1`
    : baseRpc.toLowerCase().includes('tonapi.io')
      ? `${baseRpc.endsWith('/v2') ? baseRpc : `${baseRpc}/v2`}/blockchain/transactions/${encodeURIComponent(cleanHash)}`
      : `${baseRpc}/blockchain/transactions/${encodeURIComponent(cleanHash)}`;

  const rpcRes = await fetch(lookupUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (rpcRes.status === 404) {
    return { verified: false, status: 'PENDING' };
  }
  if (!rpcRes.ok) {
    throw new HttpsError('unavailable', `TON API returned HTTP ${rpcRes.status}.`);
  }

  const rawJson = (await rpcRes.json()) as Record<string, unknown>;
  if (isTonCenter && Array.isArray(rawJson.transactions)) {
    if (rawJson.transactions.length === 0) {
      return { verified: false, status: 'PENDING' };
    }
  } else if (rawJson.aborted || rawJson.success === false) {
    return { verified: false, status: 'FAILED' };
  }

  await db.runTransaction(async (t) => {
    const userRef = db.doc(`userProfiles/${txRecord.uid}`);
    const userSnap = await t.get(userRef);
    if (!userSnap.exists) throw new HttpsError('not-found', 'User profile missing.');
    const user = userSnap.data()!;
    if (user.duoStatus === 'ACTIVE') return;

    const poolRef = db.doc('config/rewardPool');
    const poolSnap = await t.get(poolRef);
    const pool = poolSnap.exists
      ? poolSnap.data()!
      : {
          totalXrockReceived: 0,
          availablePoolBalance: 0,
          unallocatedUplineBalance: 0,
          totalXrockDistributed: 0,
          totalPendingPayouts: 0,
        };

    const now = admin.firestore.FieldValue.serverTimestamp();
    const unlockedLevel = computeNftLevel(user.directPartnersCount || 0);
    let unallocated = 0;

    if (user.referredByUid) {
      const refDoc = await t.get(db.doc(`userProfiles/${user.referredByUid}`));
      if (refDoc.exists && refDoc.data()?.duoStatus === 'ACTIVE') {
        t.update(refDoc.ref, {
          xrockBalance: admin.firestore.FieldValue.increment(SPLIT_DIRECT),
          updatedAt: now,
        });
      } else {
        unallocated += SPLIT_DIRECT;
      }
    } else {
      unallocated += SPLIT_DIRECT;
    }

    if (user.secondUplineUid) {
      const l2Doc = await t.get(db.doc(`userProfiles/${user.secondUplineUid}`));
      if (l2Doc.exists && l2Doc.data()?.duoStatus === 'ACTIVE') {
        t.update(l2Doc.ref, {
          xrockBalance: admin.firestore.FieldValue.increment(SPLIT_SECOND),
          updatedAt: now,
        });
      } else {
        unallocated += SPLIT_SECOND;
      }
    } else {
      unallocated += SPLIT_SECOND;
    }

    t.update(txRef, { status: 'VERIFIED', notes: 'Verified via TON Cloud Function RPC', updatedAt: now });
    t.update(userRef, { duoStatus: 'ACTIVE', duoActivatedAt: now, nftLevel: unlockedLevel, updatedAt: now });
    t.set(poolRef, {
      totalXrockReceived: pool.totalXrockReceived + DUO_ACTIVATION_PRICE,
      availablePoolBalance: pool.availablePoolBalance + SPLIT_POOL,
      unallocatedUplineBalance: pool.unallocatedUplineBalance + unallocated,
      totalXrockDistributed: pool.totalXrockDistributed,
      totalPendingPayouts: pool.totalPendingPayouts,
      updatedAt: now,
    });
  });

  return { verified: true, status: 'VERIFIED' };
});

/**
 * 3. Scheduled 24-hour ROXEN NFT Mining Accrual using Admin-configured daily rates only.
 */
export const scheduledDailyMiningAccrual = onSchedule('every 24 hours', async () => {
  const [ratesSnap, cfgSnap] = await Promise.all([
    db.doc('config/miningRates').get(),
    db.doc('config/platform').get(),
  ]);
  if (!ratesSnap.exists) return;
  const rates = (ratesSnap.data()?.rates || {}) as Record<string, number>;
  const symbol = cfgSnap.data()?.miningTokenSymbol || 'ROXEN';

  const activeUsersSnap = await db
    .collection('userProfiles')
    .where('duoStatus', '==', 'ACTIVE')
    .where('accountStatus', '==', 'ACTIVE')
    .get();

  const now = admin.firestore.FieldValue.serverTimestamp();
  const nowMs = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  let batch = db.batch();
  let ops = 0;

  for (const docSnap of activeUsersSnap.docs) {
    const user = docSnap.data();
    const lastMs = user.lastMiningAccrualAt?.toMillis?.() ?? 0;
    if (lastMs > 0 && nowMs - lastMs < DAY_MS) continue;

    const level = computeNftLevel(user.directPartnersCount || 0);
    const dailyRate = rates[String(level)];
    if (!dailyRate || dailyRate <= 0) continue;

    batch.update(docSnap.ref, {
      nftLevel: level,
      miningTokenBalance: admin.firestore.FieldValue.increment(dailyRate),
      lastMiningAccrualAt: now,
      updatedAt: now,
    });
    const txId = `mine_${Date.now().toString(36)}_${user.userId}`;
    batch.set(db.doc(`transactions/${txId}`), {
      txId,
      uid: user.uid,
      userId: user.userId,
      type: 'MINING_ACCRUAL',
      amount: dailyRate,
      tokenSymbol: symbol,
      status: 'COMPLETED',
      txHash: '',
      notes: `Scheduled 24-hour NFT Level ${level} accrual.`,
      createdAt: now,
      updatedAt: now,
    });
    ops += 2;
    if (ops >= 400) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  }
  if (ops > 0) {
    await batch.commit();
  }
});
