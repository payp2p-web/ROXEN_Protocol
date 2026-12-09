import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  createServiceClient,
  getAuthenticatedUser,
  writeActivityLog,
} from '../_shared/supabaseAdmin.ts';

function generateCode(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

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
      txHash?: string;
      notes?: string;
    };

    const cleanHash = String(body.txHash || '').trim();
    if (cleanHash.length < 10 || cleanHash.length > 140) {
      return jsonResponse(
        req,
        { error: 'Please provide a valid TON transaction hash (10–140 characters).' },
        400,
      );
    }

    const { data: profile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (profErr || !profile) {
      return jsonResponse(req, { error: 'User profile not found.' }, 404);
    }
    if (profile.account_status === 'SUSPENDED') {
      return jsonResponse(req, { error: 'Account is suspended.' }, 403);
    }
    if (profile.duo_status === 'ACTIVE') {
      return jsonResponse(req, { error: 'DUO Program is already ACTIVE on this account.' }, 409);
    }
    if (profile.duo_status === 'PENDING') {
      return jsonResponse(
        req,
        { error: 'A DUO activation transaction is already pending on-chain verification.' },
        409,
      );
    }

    const { data: dupHash } = await supabaseAdmin
      .from('duos')
      .select('id')
      .eq('tx_hash', cleanHash)
      .in('status', ['PENDING', 'VERIFIED'])
      .maybeSingle();

    if (dupHash) {
      return jsonResponse(
        req,
        { error: 'This transaction hash has already been submitted for another DUO activation.' },
        409,
      );
    }

    const { data: settings } = await supabaseAdmin
      .from('app_settings')
      .select('reward_token_symbol, duo_activation_price')
      .eq('id', 'global')
      .maybeSingle();

    const price = Number(settings?.duo_activation_price ?? 0.25);
    const symbol = (settings?.reward_token_symbol || 'GRAM').trim().toUpperCase() === 'XROCK'
      ? 'GRAM'
      : (settings?.reward_token_symbol || 'GRAM').trim();

    const txCode = generateCode('duo');
    const noteText = (
      String(body.notes || '').trim() || 'Awaiting server-side on-chain transaction verification'
    ).slice(0, 300);

    const { error: duoErr } = await supabaseAdmin.from('duos').insert({
      user_uuid: profile.id,
      numeric_user_id: profile.user_id,
      wallet_address: profile.wallet_address || '',
      amount: price,
      token_symbol: symbol,
      status: 'PENDING',
      tx_hash: cleanHash,
      verified_on_chain: false,
      notes: noteText,
    });

    if (duoErr) {
      throw new Error(duoErr.message);
    }

    const { error: txErr } = await supabaseAdmin.from('transactions').insert({
      tx_code: txCode,
      user_uuid: profile.id,
      numeric_user_id: profile.user_id,
      type: 'DUO_ACTIVATION',
      amount: price,
      token_symbol: symbol,
      status: 'PENDING',
      tx_hash: cleanHash,
      wallet_address: profile.wallet_address || '',
      related_user_id: null,
      notes: noteText,
    });

    if (txErr) {
      throw new Error(txErr.message);
    }

    await supabaseAdmin
      .from('profiles')
      .update({
        duo_status: 'PENDING',
        updated_at: new Date().toISOString(),
      })
      .eq('id', profile.id);

    await writeActivityLog(supabaseAdmin, {
      actorUuid: profile.id,
      actorEmail: profile.email || profile.wallet_address || `User${profile.user_id}`,
      action: 'SUBMIT_DUO_ACTIVATION',
      targetType: 'duo',
      targetId: txCode,
      summary: `User ID ${profile.user_id} submitted ${price} ${symbol} DUO activation tx (${cleanHash.slice(0, 20)}...).`,
    });

    return jsonResponse(req, { txCode, status: 'PENDING' });
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Unable to submit DUO activation.' },
      400,
    );
  }
});
