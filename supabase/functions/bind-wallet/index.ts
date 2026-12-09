import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  createServiceClient,
  getAuthenticatedUser,
  writeActivityLog,
} from '../_shared/supabaseAdmin.ts';
import {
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
    const supabaseAdmin = createServiceClient();
    const user = await getAuthenticatedUser(supabaseAdmin, req);

    const body = (await req.json()) as {
      rawAddress?: string;
      friendlyAddress?: string;
      publicKey?: string;
      tonProof?: TonProofPayload;
    };

    const rawAddress = String(body.rawAddress || '').trim();
    const friendlyAddress = String(body.friendlyAddress || '').trim();
    const publicKey = String(body.publicKey || '').trim();
    const tonProof = body.tonProof;

    if (!rawAddress || !friendlyAddress || !publicKey || !tonProof?.payload) {
      return jsonResponse(
        req,
        { error: 'Signed TON wallet proof is required to bind or switch wallets.' },
        400,
      );
    }

    const { data: nonceRow } = await supabaseAdmin
      .from('wallet_nonces')
      .select('*')
      .eq('nonce', tonProof.payload)
      .eq('purpose', 'BIND_WALLET')
      .eq('user_uuid', user.id)
      .is('used_at', null)
      .maybeSingle();

    if (!nonceRow || new Date(nonceRow.expires_at).getTime() <= Date.now()) {
      return jsonResponse(req, { error: 'Wallet binding nonce is invalid or expired.' }, 401);
    }

    const { data: consumed } = await supabaseAdmin
      .from('wallet_nonces')
      .update({ used_at: new Date().toISOString() })
      .eq('id', nonceRow.id)
      .is('used_at', null)
      .select('id')
      .maybeSingle();

    if (!consumed) {
      return jsonResponse(req, { error: 'Nonce already consumed.' }, 401);
    }

    await verifyTonProofSignature({
      rawAddress,
      publicKeyHex: publicKey,
      proof: tonProof,
      expectedNonce: nonceRow.nonce,
    });

    const normalized = await normalizeWalletKey(rawAddress);

    const { data: settings } = await supabaseAdmin
      .from('app_settings')
      .select('allow_shared_wallets')
      .eq('id', 'global')
      .maybeSingle();

    if (!settings?.allow_shared_wallets) {
      const { data: existingOwner } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('wallet_normalized', normalized)
        .neq('id', user.id)
        .maybeSingle();

      if (existingOwner) {
        return jsonResponse(
          req,
          {
            error:
              'This TON wallet address is already assigned to another ROXEN account. Duplicate wallets are blocked by platform policy.',
          },
          409,
        );
      }
    }

    const now = new Date().toISOString();
    const { data: updatedProfile, error: updateErr } = await supabaseAdmin
      .from('profiles')
      .update({
        wallet_address: friendlyAddress.slice(0, 100),
        wallet_normalized: normalized,
        wallet_public_key: publicKey.slice(0, 128),
        wallet_verified_at: now,
        updated_at: now,
      })
      .eq('id', user.id)
      .select('*')
      .single();

    if (updateErr || !updatedProfile) {
      throw new Error(updateErr?.message || 'Unable to update verified wallet.');
    }

    await supabaseAdmin.auth.admin.updateUserById(user.id, {
      app_metadata: {
        ...(user.app_metadata || {}),
        verified_wallet_raw: normalized,
        verified_wallet_friendly: friendlyAddress,
        verified_wallet_pubkey: publicKey,
      },
    });

    await writeActivityLog(supabaseAdmin, {
      actorUuid: user.id,
      actorEmail: user.email || friendlyAddress,
      action: 'BIND_VERIFIED_WALLET',
      targetType: 'profile',
      targetId: String(updatedProfile.user_id),
      summary: `Verified & bound TON wallet ${friendlyAddress} to User ID ${updatedProfile.user_id}.`,
    });

    return jsonResponse(req, { profile: updatedProfile });
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Unable to verify and bind TON wallet.' },
      400,
    );
  }
});
