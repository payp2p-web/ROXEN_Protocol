import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, storage } from '../firebase';
import {
  DUO_ACTIVATION_PRICE,
  generateRecordId,
  validateImageFile,
} from '../domain';
import {
  AccountStatus,
  DuoStatus,
  OperationType,
  type ReferralCodeDoc,
  type RewardPayout,
  type TransactionRecord,
  TransactionStatus,
  TransactionType,
  type UserPrivate,
  type UserProfile,
  VALIDATION_LIMITS,
} from '../types';

export async function lookupReferralByUserId(
  refUserId: number,
): Promise<ReferralCodeDoc | null> {
  const path = `referralCodes/${refUserId}`;
  try {
    const snap = await getDoc(doc(db, 'referralCodes', String(refUserId)));
    if (!snap.exists()) return null;
    return snap.data() as ReferralCodeDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Atomically registers a new ROXEN user with a permanent sequential User ID.
 * First registered account gets User ID 1 (defaultUsername: "User1").
 * Prevents duplicate IDs, never reuses IDs, blocks self-referrals,
 * and increments upline referral counters inside the same Firestore transaction.
 */
export async function registerUserAtomically(params: {
  uid: string;
  email: string;
  referralUserId: number | null;
  walletAddress?: string;
  walletSignatureMessage?: string;
  walletSignature?: string;
  allowSharedWallets?: boolean;
}): Promise<UserProfile> {
  const {
    uid,
    email,
    referralUserId,
    walletAddress = '',
    walletSignatureMessage = '',
    walletSignature = '',
    allowSharedWallets = false,
  } = params;
  const profileRef = doc(db, 'userProfiles', uid);
  const privateRef = doc(db, 'userPrivate', uid);
  const counterRef = doc(db, 'counters', 'userSerial');
  const cleanWallet = walletAddress.trim().slice(0, VALIDATION_LIMITS.WALLET_MAX);
  const walletKey = cleanWallet ? cleanWallet.toLowerCase().replace(/[^a-z0-9]/g, '') : '';

  // Pre-lookup referral doc (outside transaction to determine which upline docs to lock)
  let referrerLookup: ReferralCodeDoc | null = null;
  if (referralUserId && Number.isInteger(referralUserId) && referralUserId >= 1) {
    const refSnap = await getDoc(doc(db, 'referralCodes', String(referralUserId)));
    if (refSnap.exists()) {
      const candidate = refSnap.data() as ReferralCodeDoc;
      if (candidate.uid !== uid) {
        referrerLookup = candidate;
      }
    }
  }

  try {
    await runTransaction(db, async (tx) => {
      const existingProfile = await tx.get(profileRef);
      if (existingProfile.exists()) {
        return;
      }

      const counterSnap = await tx.get(counterRef);
      const nextUserId = counterSnap.exists()
        ? (counterSnap.data().lastUserId as number) + 1
        : 1;

      // Validate referrer inside transaction if provided
      let referredByUid = '';
      let referredByUserId = 0;
      let secondUplineUid = '';
      let secondUplineUserId = 0;
      let uplineChain: string[] = [];
      let networkDepth = 0;

      const uplineSnaps: Array<{ uid: string; direct: boolean; directCount: number; teamCount: number }> = [];

      if (referrerLookup && referrerLookup.uid !== uid) {
        const refProfileRef = doc(db, 'userProfiles', referrerLookup.uid);
        const refProfileSnap = await tx.get(refProfileRef);
        if (refProfileSnap.exists()) {
          const refData = refProfileSnap.data() as UserProfile;
          referredByUid = refData.uid;
          referredByUserId = refData.userId;
          secondUplineUid = refData.referredByUid || '';
          secondUplineUserId = refData.referredByUserId || 0;
          networkDepth = (refData.networkDepth || 0) + 1;

          // Build bounded uplineChain (max 10 ancestor UIDs for secure Firestore rules list queries)
          const ancestors = [refData.uid, ...(refData.uplineChain || [])]
            .filter((id) => id && id !== uid)
            .slice(0, VALIDATION_LIMITS.UPLINE_CHAIN_MAX);
          uplineChain = ancestors;

          uplineSnaps.push({
            uid: refData.uid,
            direct: true,
            directCount: refData.directPartnersCount || 0,
            teamCount: refData.totalTeamCount || 0,
          });

          // Read indirect upline ancestors in chain before performing writes
          for (const ancestorUid of ancestors.slice(1)) {
            const ancSnap = await tx.get(doc(db, 'userProfiles', ancestorUid));
            if (ancSnap.exists()) {
              const ancData = ancSnap.data() as UserProfile;
              uplineSnaps.push({
                uid: ancData.uid,
                direct: false,
                directCount: ancData.directPartnersCount || 0,
                teamCount: ancData.totalTeamCount || 0,
              });
            }
          }
        }
      }

      let walletRegistryExists = false;
      if (walletKey.length >= 10) {
        const regSnap = await tx.get(doc(db, 'walletRegistry', walletKey));
        if (regSnap.exists()) {
          walletRegistryExists = true;
          const owner = regSnap.data() as { uid: string };
          if (owner.uid !== uid && !allowSharedWallets) {
            throw new Error(
              'This wallet address is already registered to another ROXEN account. Sign in with that wallet session or deploy custom-token wallet auth.',
            );
          }
        }
      }

      const defaultUsername = `User${nextUserId}`;
      const now = serverTimestamp();

      // 1. Update/Create atomic counter
      if (counterSnap.exists()) {
        tx.update(counterRef, {
          lastUserId: nextUserId,
          updatedAt: now,
        });
      } else {
        tx.set(counterRef, {
          lastUserId: nextUserId,
          updatedAt: now,
        });
      }

      // 2. Create public/network-safe UserProfile (zero PII)
      tx.set(profileRef, {
        uid,
        userId: nextUserId,
        displayName: defaultUsername,
        defaultUsername,
        photoUrl: '',
        referredByUid,
        referredByUserId,
        secondUplineUid,
        secondUplineUserId,
        uplineChain,
        networkDepth,
        walletAddress: cleanWallet,
        duoStatus: DuoStatus.INACTIVE,
        duoActivatedAt: null,
        nftLevel: 0,
        directPartnersCount: 0,
        totalTeamCount: 0,
        miningTokenBalance: 0,
        xrockBalance: 0,
        airdropEligibleBalance: 0,
        airdropClaimedBalance: 0,
        accountStatus: AccountStatus.ACTIVE,
        lastMiningAccrualAt: null,
        createdAt: now,
        updatedAt: now,
      });

      // 3. Create PII-isolated UserPrivate
      tx.set(privateRef, {
        uid,
        email: email.slice(0, 200),
        walletSignatureMessage: walletSignatureMessage.slice(0, 300),
        walletSignature: walletSignature.slice(0, 300),
        walletVerifiedAt: cleanWallet && walletSignature ? now : null,
        createdAt: now,
        updatedAt: now,
      });

      // 4. Register unique wallet address in registry if connected
      if (walletKey.length >= 10 && !walletRegistryExists) {
        tx.set(doc(db, 'walletRegistry', walletKey), {
          uid,
          userId: nextUserId,
          walletAddress: cleanWallet,
          createdAt: now,
        });
      }

      // 4. Create serial referral lookup code doc
      tx.set(doc(db, 'referralCodes', String(nextUserId)), {
        uid,
        userId: nextUserId,
        displayName: defaultUsername,
        networkDepth,
        referredByUid,
        referredByUserId,
        uplineChain,
        createdAt: now,
      });

      // 5. Atomically increment referrer & indirect upline counts
      for (const anc of uplineSnaps) {
        const ancRef = doc(db, 'userProfiles', anc.uid);
        if (anc.direct) {
          tx.update(ancRef, {
            directPartnersCount: anc.directCount + 1,
            totalTeamCount: anc.teamCount + 1,
            updatedAt: now,
          });
        } else {
          tx.update(ancRef, {
            totalTeamCount: anc.teamCount + 1,
            updatedAt: now,
          });
        }
      }
    });

    const createdSnap = await getDoc(profileRef);
    return createdSnap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `userProfiles/${uid}`);
  }
}

export async function updateDisplayName(
  uid: string,
  userId: number,
  rawName: string,
): Promise<string> {
  const cleaned = rawName.trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  if (cleaned.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Display name cannot be empty.');
  }

  try {
    await updateDoc(doc(db, 'userProfiles', uid), {
      displayName: cleaned,
      updatedAt: serverTimestamp(),
    });
    // Sync display name in referral lookup doc so referral links show updated name
    await updateDoc(doc(db, 'referralCodes', String(userId)), {
      displayName: cleaned,
    });
    return cleaned;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userProfiles/${uid}`);
  }
}

export async function uploadProfilePicture(uid: string, file: File): Promise<string> {
  const validationErr = validateImageFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const storageRef = ref(storage, `profile-pictures/${uid}/avatar_${Date.now()}.${ext}`);
  await uploadBytes(storageRef, file, {
    contentType: file.type,
    cacheControl: 'public,max-age=86400',
  });
  const downloadUrl = await getDownloadURL(storageRef);

  if (downloadUrl.length > VALIDATION_LIMITS.PHOTO_URL_MAX) {
    throw new Error('Generated image URL exceeds allowed storage limit.');
  }

  try {
    await updateDoc(doc(db, 'userProfiles', uid), {
      photoUrl: downloadUrl,
      updatedAt: serverTimestamp(),
    });
    return downloadUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userProfiles/${uid}`);
  }
}

export async function bindVerifiedWallet(params: {
  uid: string;
  userId: number;
  walletAddress: string;
  signatureMessage: string;
  signature: string;
  allowSharedWallets: boolean;
}): Promise<void> {
  const { uid, userId, walletAddress, signatureMessage, signature, allowSharedWallets } = params;
  const normalizedKey = walletAddress.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalizedKey.length < 10 || normalizedKey.length > 100) {
    throw new Error('Invalid wallet address format.');
  }

  const registryRef = doc(db, 'walletRegistry', normalizedKey);

  try {
    const existing = await getDoc(registryRef);
    if (existing.exists()) {
      const owner = existing.data() as { uid: string; userId: number };
      if (owner.uid !== uid && !allowSharedWallets) {
        throw new Error(
          'This wallet address is already assigned to another ROXEN account. Duplicate wallets are blocked by platform policy.',
        );
      }
    } else {
      await setDoc(registryRef, {
        uid,
        userId,
        walletAddress: walletAddress.trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
        createdAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'userProfiles', uid), {
      walletAddress: walletAddress.trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'userPrivate', uid), {
      walletSignatureMessage: signatureMessage.slice(0, 300),
      walletSignature: signature.slice(0, 300),
      walletVerifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('already assigned')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `walletRegistry/${normalizedKey}`);
  }
}

export async function submitPendingDuoActivation(params: {
  uid: string;
  userId: number;
  walletAddress: string;
  txHash: string;
  notes?: string;
}): Promise<string> {
  const { uid, userId, walletAddress, txHash, notes } = params;
  const cleanHash = txHash.trim();
  if (cleanHash.length < 10 || cleanHash.length > VALIDATION_LIMITS.TX_HASH_MAX) {
    throw new Error('Please provide a valid blockchain transaction hash.');
  }

  const txId = generateRecordId('duo');
  const now = serverTimestamp();

  try {
    await runTransaction(db, async (tx) => {
      const profileRef = doc(db, 'userProfiles', uid);
      const profileSnap = await tx.get(profileRef);
      if (!profileSnap.exists()) {
        throw new Error('User profile not found.');
      }
      const profile = profileSnap.data() as UserProfile;
      if (profile.duoStatus === DuoStatus.ACTIVE) {
        throw new Error('DUO Program is already ACTIVE on this account.');
      }
      if (profile.duoStatus === DuoStatus.PENDING) {
        throw new Error('A DUO activation transaction is already pending verification.');
      }

      tx.set(doc(db, 'transactions', txId), {
        txId,
        uid,
        userId,
        type: TransactionType.DUO_ACTIVATION,
        amount: DUO_ACTIVATION_PRICE,
        tokenSymbol: 'XROCK',
        status: TransactionStatus.PENDING,
        txHash: cleanHash,
        walletAddress: walletAddress.trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
        relatedUserId: null,
        notes: (notes || 'Awaiting on-chain transaction verification').slice(
          0,
          VALIDATION_LIMITS.NOTES_MAX,
        ),
        createdAt: now,
        updatedAt: now,
      });

      tx.update(profileRef, {
        duoStatus: DuoStatus.PENDING,
        updatedAt: now,
      });
    });

    return txId;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already ACTIVE') || error.message.includes('already pending'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `transactions/${txId}`);
  }
}

export async function fetchDownstreamTeam(uid: string): Promise<UserProfile[]> {
  const path = 'userProfiles';
  try {
    const q = query(
      collection(db, path),
      where('uplineChain', 'array-contains', uid),
      limit(250),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => a.networkDepth - b.networkDepth || a.userId - b.userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserPrivate(uid: string): Promise<UserPrivate | null> {
  const path = `userPrivate/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'userPrivate', uid));
    return snap.exists() ? (snap.data() as UserPrivate) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchUserTransactions(uid: string): Promise<TransactionRecord[]> {
  const path = 'transactions';
  try {
    const q = query(
      collection(db, path),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TransactionRecord);
  } catch (error) {
    // Fallback without orderBy if composite index is still building
    try {
      const fallbackQ = query(
        collection(db, path),
        where('uid', '==', uid),
        limit(100),
      );
      const snap = await getDocs(fallbackQ);
      return snap.docs
        .map((d) => d.data() as TransactionRecord)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export async function fetchUserRewardPayouts(uid: string): Promise<RewardPayout[]> {
  const path = 'rewardPayouts';
  try {
    const q = query(
      collection(db, path),
      where('uid', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as RewardPayout)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
