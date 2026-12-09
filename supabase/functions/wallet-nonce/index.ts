import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createServiceClient } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      purpose?: 'LOGIN' | 'BIND_WALLET';
      walletAddress?: string;
    };
    const purpose = body.purpose === 'BIND_WALLET' ? 'BIND_WALLET' : 'LOGIN';
    const walletAddress = typeof body.walletAddress === 'string' ? body.walletAddress.trim().slice(0, 100) : '';

    const randomBytes = new Uint8Array(24);
    crypto.getRandomValues(randomBytes);
    const nonce = `roxen_${Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')}`;

    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const supabaseAdmin = createServiceClient();

    let userUuid: string | null = null;
    if (purpose === 'BIND_WALLET') {
      const authHeader = req.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        return jsonResponse(req, { error: 'Authentication required to bind a wallet.' }, 401);
      }
      const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
      if (authErr || !userData?.user) {
        return jsonResponse(req, { error: 'Invalid session token.' }, 401);
      }
      userUuid = userData.user.id;
    }

    // Clean up stale expired nonces opportunistically
    await supabaseAdmin
      .from('wallet_nonces')
      .delete()
      .lt('expires_at', new Date(Date.now() - 60 * 60 * 1000).toISOString());

    const { error: insertErr } = await supabaseAdmin.from('wallet_nonces').insert({
      nonce,
      wallet_address: walletAddress,
      purpose,
      user_uuid: userUuid,
      expires_at: expiresAt,
    });

    if (insertErr) {
      throw new Error(insertErr.message);
    }

    return jsonResponse(req, { nonce, expiresAt });
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Unable to issue wallet nonce.' },
      400,
    );
  }
});
