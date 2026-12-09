import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  createServiceClient,
  getAuthenticatedUser,
  writeActivityLog,
} from '../_shared/supabaseAdmin.ts';
import {
  deriveWalletAuthEmail,
  normalizeWalletKey,
  type TonProofPayload,
  verifyTonProofSignature,
} from '../_shared/tonProof.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const body = (await req.json()) as {
      action?: 'verify' | 'register';
      rawAddress?: string;
      friendlyAddress?: string;
      publicKey?: string;
      tonProof?: TonProofPayload;
      referralUserId?: number | null;
    };

    const supabaseAdmin = createServiceClient();
    const action = body.action === 'register' ? 'register' : 'verify';

    if (action === 'register') {
      const user = await getAuthenticatedUser(supabaseAdmin, req);
      const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
      const walletNormalized = String(appMeta.verified_wallet_raw || '').trim();
      const walletFriendly = String(appMeta.verified_wallet_friendly || '').trim();
      const walletPublicKey = String(appMeta.verified_wallet_pubkey || '').trim();

      if (!walletNormalized || !walletFriendly) {
        return jsonResponse(
          req,
          { error: 'Wallet ownership must be verified with a signed nonce before registration.' },
          403,
        );
      }

      const { data: settings } = await supabaseAdmin
        .from('app_settings')
        .select('allow_shared_wallets')
        .eq('id', 'global')
        .maybeSingle();

      const refId =
        typeof body.referralUserId === 'number' &&
        Number.isInteger(body.referralUserId) &&
        body.referralUserId >= 1
          ? body.referralUserId
          : null;

      const { data: profile, error: regErr } = await supabaseAdmin.rpc('register_user_atomic', {
        p_user_uuid: user.id,
        p_email: user.email || '',
        p_wallet_address: walletFriendly,
        p_wallet_normalized: walletNormalized,
        p_wallet_public_key: walletPublicKey,
        p_referral_user_id: refId,
        p_allow_shared_wallets: Boolean(settings?.allow_shared_wallets),
      });

      if (regErr || !profile) {
        return jsonResponse(
          req,
          { error: regErr?.message || 'Unable to complete registration.' },
          400,
        );
      }

      await writeActivityLog(supabaseAdmin, {
        actorUuid: user.id,
        actorEmail: user.email || walletFriendly,
        action: 'REGISTER_USER',
        targetType: 'profile',
        targetId: String(profile.user_id),
        summary: `Registered User ID ${profile.user_id} (${profile.default_username}) with verified TON wallet ${walletFriendly}.`,
      });

      return jsonResponse(req, { profile });
    }

    // Action: 'verify' -> Verify single-use backend nonce + Ed25519 tonProof signature
    const rawAddress = String(body.rawAddress || '').trim();
    const friendlyAddress = String(body.friendlyAddress || '').trim();
    const publicKey = String(body.publicKey || '').trim();
    const tonProof = body.tonProof;

    if (!rawAddress || !friendlyAddress || !publicKey || !tonProof?.payload) {
      return jsonResponse(
        req,
        { error: 'Wallet address, public key, and signed tonProof challenge are required.' },
        400,
      );
    }

    const { data: nonceRow, error: nonceLookupErr } = await supabaseAdmin
      .from('wallet_nonces')
      .select('*')
      .eq('nonce', tonProof.payload)
      .eq('purpose', 'LOGIN')
      .is('used_at', null)
      .maybeSingle();

    if (nonceLookupErr || !nonceRow) {
      return jsonResponse(req, { error: 'Invalid or already consumed login nonce.' }, 401);
    }
    if (new Date(nonceRow.expires_at).getTime() <= Date.now()) {
      return jsonResponse(req, { error: 'Login challenge expired. Reconnect your wallet.' }, 401);
    }

    // Consume nonce atomically BEFORE verification completes to prevent replay races
    const { data: consumed, error: consumeErr } = await supabaseAdmin
      .from('wallet_nonces')
      .update({ used_at: new Date().toISOString() })
      .eq('id', nonceRow.id)
      .is('used_at', null)
      .select('id')
      .maybeSingle();

    if (consumeErr || !consumed) {
      return jsonResponse(req, { error: 'Nonce already consumed.' }, 401);
    }

    await verifyTonProofSignature({
      rawAddress,
      publicKeyHex: publicKey,
      proof: tonProof,
      expectedNonce: nonceRow.nonce,
    });

    const normalized = await normalizeWalletKey(rawAddress);

    // Check if an existing profile owns this wallet
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('wallet_normalized', normalized)
      .maybeSingle();

    let targetEmail = '';
    if (existingProfile) {
      const { data: existingAuth, error: authLookupErr } = await supabaseAdmin.auth.admin.getUserById(
        existingProfile.id,
      );
      if (authLookupErr || !existingAuth?.user?.email) {
        throw new Error('Unable to load linked authentication account for wallet.');
      }
      targetEmail = existingAuth.user.email;
      await supabaseAdmin.auth.admin.updateUserById(existingProfile.id, {
        app_metadata: {
          ...(existingAuth.user.app_metadata || {}),
          verified_wallet_raw: normalized,
          verified_wallet_friendly: friendlyAddress,
          verified_wallet_pubkey: publicKey,
        },
      });
    } else {
      targetEmail = await deriveWalletAuthEmail(normalized);
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: targetEmail,
        email_confirm: true,
        app_metadata: {
          verified_wallet_raw: normalized,
          verified_wallet_friendly: friendlyAddress,
          verified_wallet_pubkey: publicKey,
        },
      });

      if (createErr && !createErr.message.toLowerCase().includes('already')) {
        throw new Error(createErr.message);
      }

      if (created?.user) {
        // Fresh auth user ready
      } else {
        // Recover existing auth user without profile via magic link target
        const { data: linkProbe, error: probeErr } = await supabaseAdmin.auth.admin.generateLink({
          type: 'magiclink',
          email: targetEmail,
        });
        if (probeErr || !linkProbe?.user) {
          throw new Error(probeErr?.message || 'Unable to resolve wallet session user.');
        }
        await supabaseAdmin.auth.admin.updateUserById(linkProbe.user.id, {
          app_metadata: {
            ...(linkProbe.user.app_metadata || {}),
            verified_wallet_raw: normalized,
            verified_wallet_friendly: friendlyAddress,
            verified_wallet_pubkey: publicKey,
          },
        });
      }
    }

    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: targetEmail,
    });

    if (linkErr || !linkData?.properties?.hashed_token) {
      throw new Error(linkErr?.message || 'Failed to issue Supabase verification session.');
    }

    return jsonResponse(req, {
      email: targetEmail,
      tokenHash: linkData.properties.hashed_token,
      hasProfile: Boolean(existingProfile),
      profile: existingProfile ?? null,
    });
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Wallet authentication failed.' },
      401,
    );
  }
});
