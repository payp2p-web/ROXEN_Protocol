import { validateImageFile } from '../domain';
import {
  mapAppSettingsRow,
  mapCampaignRow,
  mapProfileRow,
  mapRewardPayoutRow,
  mapTransactionRow,
  type DbRow,
} from '../mappers';
import { invokeEdgeFunction, requireSupabase } from '../supabase';
import {
  type AirdropCampaign,
  type MiningRatesConfig,
  type PlatformConfig,
  type ReferralCodeDoc,
  type RewardPayout,
  type RewardPoolConfig,
  type TonProofPayload,
  type TransactionRecord,
  type UserProfile,
  VALIDATION_LIMITS,
} from '../types';

export interface WalletVerifySessionResult {
  email: string;
  tokenHash: string;
  hasProfile: boolean;
  profile: UserProfile | null;
}

export async function fetchPublicPlatformData(): Promise<{
  platformConfig: PlatformConfig | null;
  miningRates: MiningRatesConfig | null;
  rewardPool: RewardPoolConfig | null;
}> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('app_settings')
    .select('*')
    .eq('id', 'global')
    .maybeSingle();

  if (error || !data) {
    return { platformConfig: null, miningRates: null, rewardPool: null };
  }
  return mapAppSettingsRow(data as DbRow);
}

export async function verifyTonWalletLogin(params: {
  rawAddress: string;
  friendlyAddress: string;
  publicKey: string;
  tonProof: TonProofPayload;
}): Promise<WalletVerifySessionResult> {
  const client = requireSupabase();
  const res = await invokeEdgeFunction<{
    email: string;
    tokenHash: string;
    hasProfile: boolean;
    profile: DbRow | null;
  }>('wallet-auth', {
    action: 'verify',
    rawAddress: params.rawAddress,
    friendlyAddress: params.friendlyAddress,
    publicKey: params.publicKey,
    tonProof: params.tonProof,
  });

  const { error: otpError } = await client.auth.verifyOtp({
    token_hash: res.tokenHash,
    type: 'magiclink',
  });
  if (otpError) {
    throw new Error(otpError.message || 'Unable to establish authenticated Supabase session.');
  }

  return {
    email: res.email,
    tokenHash: res.tokenHash,
    hasProfile: res.hasProfile,
    profile: res.profile ? mapProfileRow(res.profile) : null,
  };
}

export async function registerUserAtomically(params: {
  referralUserId: number | null;
}): Promise<UserProfile> {
  const res = await invokeEdgeFunction<{ profile: DbRow }>('wallet-auth', {
    action: 'register',
    referralUserId: params.referralUserId,
  });
  if (!res.profile) {
    throw new Error('Registration did not return a user profile.');
  }
  return mapProfileRow(res.profile);
}

export async function lookupReferralByUserId(
  refUserId: number,
): Promise<ReferralCodeDoc | null> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('lookup_referrer_by_user_id', {
    p_user_id: refUserId,
  });
  if (error) {
    throw new Error(error.message);
  }
  const rows = (data || []) as DbRow[];
  if (rows.length === 0) return null;
  const first = rows[0];
  return {
    uid: String(first.member_uuid || ''),
    userId: Number(first.member_user_id || 0),
    displayName: String(first.display_name || ''),
    networkDepth: Number(first.network_depth || 0),
  };
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data ? mapProfileRow(data as DbRow) : null;
}

export async function updateDisplayName(uid: string, rawName: string): Promise<string> {
  const cleaned = rawName.trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  if (cleaned.length < VALIDATION_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('Display name cannot be empty.');
  }

  const client = requireSupabase();
  const { error } = await client
    .from('profiles')
    .update({ display_name: cleaned })
    .eq('id', uid);

  if (error) {
    throw new Error(error.message);
  }
  return cleaned;
}

export async function uploadProfilePicture(uid: string, file: File): Promise<string> {
  const validationErr = validateImageFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const client = requireSupabase();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const objectPath = `${uid}/avatar_${Date.now()}.${ext}`;

  const { error: uploadErr } = await client.storage
    .from('avatars')
    .upload(objectPath, file, {
      contentType: file.type,
      cacheControl: '86400',
      upsert: true,
    });

  if (uploadErr) {
    throw new Error(uploadErr.message);
  }

  const { data: pub } = client.storage.from('avatars').getPublicUrl(objectPath);
  const downloadUrl = pub.publicUrl;

  if (downloadUrl.length > VALIDATION_LIMITS.PHOTO_URL_MAX) {
    throw new Error('Generated image URL exceeds allowed storage limit.');
  }

  const { error: updErr } = await client
    .from('profiles')
    .update({ avatar_url: downloadUrl })
    .eq('id', uid);

  if (updErr) {
    throw new Error(updErr.message);
  }

  return downloadUrl;
}

export async function bindVerifiedWallet(params: {
  rawAddress: string;
  friendlyAddress: string;
  publicKey: string;
  tonProof: TonProofPayload;
}): Promise<UserProfile> {
  const res = await invokeEdgeFunction<{ profile: DbRow }>('bind-wallet', {
    rawAddress: params.rawAddress,
    friendlyAddress: params.friendlyAddress,
    publicKey: params.publicKey,
    tonProof: params.tonProof,
  });
  return mapProfileRow(res.profile);
}

export async function submitPendingDuoActivation(params: {
  txHash: string;
  notes?: string;
}): Promise<string> {
  const res = await invokeEdgeFunction<{ txCode: string }>('submit-duo-activation', {
    txHash: params.txHash.trim(),
    notes: params.notes || '',
  });
  return res.txCode;
}

export async function fetchDownstreamTeam(): Promise<UserProfile[]> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_my_team_members');
  if (error) {
    throw new Error(error.message);
  }
  return ((data || []) as DbRow[]).map(mapProfileRow);
}

export async function fetchUserTransactions(uid: string): Promise<TransactionRecord[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('transactions')
    .select('*')
    .eq('user_uuid', uid)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    throw new Error(error.message);
  }
  return ((data || []) as DbRow[]).map(mapTransactionRow);
}

export async function fetchUserRewardPayouts(uid: string): Promise<RewardPayout[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('reward_payouts')
    .select('*')
    .eq('user_uuid', uid)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    throw new Error(error.message);
  }
  return ((data || []) as DbRow[]).map(mapRewardPayoutRow);
}

export async function fetchActiveAirdropCampaigns(): Promise<AirdropCampaign[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('airdrop_campaigns')
    .select('*')
    .eq('status', 'ACTIVE')
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    throw new Error(error.message);
  }
  return ((data || []) as DbRow[]).map(mapCampaignRow);
}
