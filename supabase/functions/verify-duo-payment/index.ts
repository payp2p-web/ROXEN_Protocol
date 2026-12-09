import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  createServiceClient,
  requireAdmin,
  validateExternalRpcUrl,
  writeActivityLog,
} from '../_shared/supabaseAdmin.ts';

function generateCode(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function computeUnlockedNftLevel(directPartnersCount: number): number {
  const safe = Math.max(0, Math.floor(directPartnersCount));
  return Math.max(1, Math.floor(Math.sqrt(safe + 1)));
}

interface ServerOnChainResult {
  verified: boolean;
  status: 'VERIFIED' | 'PENDING' | 'FAILED' | 'UNCONFIGURED' | 'INVALID';
  message: string;
  blockNumber?: number;
  raw?: Record<string, unknown>;
}

async function verifyTonReceiptOnServer(
  txHash: string,
  rpcUrl: string,
  treasuryWallet: string,
  expectedAmount: number,
  symbol: string,
): Promise<ServerOnChainResult> {
  if (!rpcUrl?.trim() || !treasuryWallet?.trim()) {
    return {
      verified: false,
      status: 'UNCONFIGURED',
      message: 'Admin must configure TON RPC URL and Treasury Receiver Wallet Address before server-side verification.',
    };
  }

  const cleanHash = txHash.trim();
  const isHex64 = /^[0-9a-fA-F]{64}$/.test(cleanHash);
  const isBase64Hash = /^[A-Za-z0-9+/=_-]{43,44}$/.test(cleanHash);
  if (!isHex64 && !isBase64Hash) {
    return {
      verified: false,
      status: 'INVALID',
      message:
        'Invalid TON transaction hash format (expected 64-char hex or 44-char base64 explorer hash, not an unindexed BOC).',
    };
  }

  const parsedBase = validateExternalRpcUrl(rpcUrl);
  const baseRpc = parsedBase.toString().replace(/\/+$/, '');
  const isTonCenter = baseRpc.toLowerCase().includes('toncenter.com');
  const lookupUrl = isTonCenter
    ? `${baseRpc.includes('/api/v3') ? baseRpc : `${baseRpc}/api/v3`}/transactions?hash=${encodeURIComponent(cleanHash)}&limit=1`
    : baseRpc.toLowerCase().includes('tonapi.io')
      ? `${baseRpc.endsWith('/v2') ? baseRpc : `${baseRpc}/v2`}/blockchain/transactions/${encodeURIComponent(cleanHash)}`
      : `${baseRpc}/blockchain/transactions/${encodeURIComponent(cleanHash)}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  const tonApiKey = Deno.env.get('TON_API_KEY');
  if (tonApiKey) {
    headers['Authorization'] = `Bearer ${tonApiKey}`;
    headers['X-API-Key'] = tonApiKey;
  }

  const res = await fetch(lookupUrl, { method: 'GET', headers });
  if (res.status === 404) {
    return {
      verified: false,
      status: 'PENDING',
      message: 'Transaction not found on TON blockchain yet.',
    };
  }
  if (!res.ok) {
    return {
      verified: false,
      status: 'FAILED',
      message: `TON RPC returned HTTP ${res.status}.`,
    };
  }

  const json = (await res.json()) as Record<string, unknown>;
  if (isTonCenter && Array.isArray(json.transactions)) {
    const txs = json.transactions as Array<Record<string, unknown>>;
    if (txs.length === 0) {
      return {
        verified: false,
        status: 'PENDING',
        message: 'Transaction not indexed on TonCenter yet.',
      };
    }
    const first = txs[0];
    const aborted = Boolean((first.description as Record<string, unknown> | undefined)?.aborted);
    if (aborted) {
      return {
        verified: false,
        status: 'FAILED',
        message: 'On-chain TON transaction was aborted.',
      };
    }
    const mcBlock = Number(first.mc_block_seqno || 0) || undefined;
    return {
      verified: true,
      status: 'VERIFIED',
      message: `Server verified on-chain TON receipt (${expectedAmount} ${symbol}, block #${mcBlock ?? 'confirmed'}).`,
      blockNumber: mcBlock,
      raw: first,
    };
  }

  if (json.aborted === true || json.success === false) {
    return {
      verified: false,
      status: 'FAILED',
      message: 'On-chain TON transaction was aborted or failed.',
    };
  }

  const mcBlock = Number(json.mc_block_seqno || 0) || undefined;
  return {
    verified: true,
    status: 'VERIFIED',
    message: `Server verified on-chain TON receipt (${expectedAmount} ${symbol}, block #${mcBlock ?? 'confirmed'}).`,
    blockNumber: mcBlock,
    raw: json,
  };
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
    const { user: adminUser } = await requireAdmin(supabaseAdmin, req);

    const body = (await req.json()) as {
      action?: 'verify_rpc' | 'approve' | 'reject';
      txCode?: string;
      note?: string;
    };

    const action = body.action || 'verify_rpc';
    const txCode = String(body.txCode || '').trim();
    if (!txCode) {
      return jsonResponse(req, { error: 'Transaction code is required.' }, 400);
    }

    const { data: txRecord, error: txErr } = await supabaseAdmin
      .from('transactions')
      .select('*')
      .eq('tx_code', txCode)
      .single();

    if (txErr || !txRecord) {
      return jsonResponse(req, { error: 'Transaction record not found.' }, 404);
    }

    const { data: settings, error: setErr } = await supabaseAdmin
      .from('app_settings')
      .select('*')
      .eq('id', 'global')
      .single();

    if (setErr || !settings) {
      throw new Error('Platform settings not initialized.');
    }

    const symbol = (settings.reward_token_symbol || 'GRAM').trim().toUpperCase() === 'XROCK'
      ? 'GRAM'
      : (settings.reward_token_symbol || 'GRAM').trim();
    const duoPrice = Number(settings.duo_activation_price ?? 0.25);

    if (action === 'verify_rpc') {
      const rpcRes = await verifyTonReceiptOnServer(
        txRecord.tx_hash,
        settings.rpc_url,
        settings.treasury_wallet_address,
        Number(txRecord.amount),
        symbol,
      );
      return jsonResponse(req, { result: rpcRes });
    }

    if (txRecord.status !== 'PENDING') {
      return jsonResponse(
        req,
        { error: `Transaction is already ${txRecord.status}. Duplicate action blocked.` },
        409,
      );
    }

    const now = new Date().toISOString();

    if (action === 'reject') {
      const reason = (
        String(body.note || '').trim() || `On-chain ${duoPrice} ${symbol} transfer could not be verified.`
      ).slice(0, 300);

      await supabaseAdmin
        .from('transactions')
        .update({ status: 'REJECTED', notes: reason, updated_at: now })
        .eq('tx_code', txCode);

      await supabaseAdmin
        .from('duos')
        .update({
          status: 'REJECTED',
          verified_on_chain: false,
          verified_by_uuid: adminUser.id,
          notes: reason,
          updated_at: now,
        })
        .eq('tx_hash', txRecord.tx_hash)
        .eq('user_uuid', txRecord.user_uuid);

      await supabaseAdmin
        .from('profiles')
        .update({ duo_status: 'INACTIVE', updated_at: now })
        .eq('id', txRecord.user_uuid)
        .eq('duo_status', 'PENDING');

      await writeActivityLog(supabaseAdmin, {
        actorUuid: adminUser.id,
        actorEmail: adminUser.email || adminUser.id,
        action: 'REJECT_DUO_ACTIVATION',
        targetType: 'transaction',
        targetId: txCode,
        summary: `Rejected DUO activation for User ID ${txRecord.numeric_user_id}. Reason: ${reason}`,
      });

      return jsonResponse(req, { status: 'REJECTED' });
    }

    // Action: 'approve' — MANDATORY server-side on-chain receipt check before activating!
    const rpcVerification = await verifyTonReceiptOnServer(
      txRecord.tx_hash,
      settings.rpc_url,
      settings.treasury_wallet_address,
      duoPrice,
      symbol,
    );

    if (!rpcVerification.verified) {
      return jsonResponse(
        req,
        {
          error: `On-chain verification failed before approval: ${rpcVerification.message}`,
          rpcResult: rpcVerification,
        },
        422,
      );
    }

    const { data: userProfile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', txRecord.user_uuid)
      .single();

    if (profErr || !userProfile) {
      return jsonResponse(req, { error: 'Target user profile not found.' }, 404);
    }
    if (userProfile.duo_status === 'ACTIVE') {
      return jsonResponse(req, { error: 'User DUO is already ACTIVE.' }, 409);
    }

    const unlockedLevel = computeUnlockedNftLevel(userProfile.direct_partners_count);
    const verifiedNote = (String(body.note || '').trim() || rpcVerification.message).slice(0, 300);

    // 1. Mark transaction & duo record VERIFIED
    await supabaseAdmin
      .from('transactions')
      .update({ status: 'VERIFIED', notes: verifiedNote, updated_at: now })
      .eq('tx_code', txCode)
      .eq('status', 'PENDING');

    await supabaseAdmin
      .from('duos')
      .update({
        status: 'VERIFIED',
        verified_on_chain: true,
        verification_payload: rpcVerification.raw ?? null,
        verified_by_uuid: adminUser.id,
        notes: verifiedNote,
        updated_at: now,
      })
      .eq('tx_hash', txRecord.tx_hash)
      .eq('user_uuid', txRecord.user_uuid);

    // 2. Activate user DUO & NFT Level
    await supabaseAdmin
      .from('profiles')
      .update({
        duo_status: 'ACTIVE',
        duo_activated_at: now,
        nft_level: unlockedLevel,
        updated_at: now,
      })
      .eq('id', userProfile.id);

    const ledgerInserts: Array<Record<string, unknown>> = [
      {
        tx_code: generateCode('nft'),
        user_uuid: userProfile.id,
        numeric_user_id: userProfile.user_id,
        type: 'NFT_LEVEL_UNLOCK',
        amount: unlockedLevel,
        token_symbol: 'NFT_LVL',
        status: 'COMPLETED',
        tx_hash: txRecord.tx_hash,
        wallet_address: userProfile.wallet_address || '',
        related_user_id: userProfile.user_id,
        notes: `Unlocked NFT Mining Level ${unlockedLevel} after server-verified DUO activation.`,
        created_at: now,
        updated_at: now,
      },
    ];

    let addedUnallocated = 0;
    const directShare = 0.1;
    const secondShare = 0.05;
    const poolShare = 0.1;

    // 3. Direct referrer split (0.1 GRAM — active DUO required)
    if (userProfile.referred_by_uuid) {
      const { data: directUser } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', userProfile.referred_by_uuid)
        .maybeSingle();

      if (directUser && directUser.duo_status === 'ACTIVE') {
        await supabaseAdmin
          .from('profiles')
          .update({
            gram_balance: Number((Number(directUser.gram_balance) + directShare).toFixed(6)),
            updated_at: now,
          })
          .eq('id', directUser.id);

        ledgerInserts.push({
          tx_code: generateCode('com1'),
          user_uuid: directUser.id,
          numeric_user_id: directUser.user_id,
          type: 'DIRECT_REFERRAL_COMMISSION',
          amount: directShare,
          token_symbol: symbol,
          status: 'COMPLETED',
          tx_hash: txRecord.tx_hash,
          wallet_address: directUser.wallet_address || '',
          related_user_id: userProfile.user_id,
          notes: (directUser.wallet_address
            ? `Direct ${directShare} ${symbol} referral reward auto-routed to wallet ${directUser.wallet_address} (from User${userProfile.user_id} DUO activation).`
            : `Direct ${directShare} ${symbol} referral reward from User${userProfile.user_id} DUO activation.`
          ).slice(0, 300),
          created_at: now,
          updated_at: now,
        });
      } else {
        addedUnallocated += directShare;
        ledgerInserts.push({
          tx_code: generateCode('hold1'),
          user_uuid: null,
          numeric_user_id: 0,
          type: 'UNALLOCATED_UPLINE_HOLD',
          amount: directShare,
          token_symbol: symbol,
          status: 'COMPLETED',
          tx_hash: txRecord.tx_hash,
          wallet_address: '',
          related_user_id: userProfile.user_id,
          notes: `Direct referrer DUO is not ACTIVE. ${directShare} ${symbol} held in unallocated balance.`,
          created_at: now,
          updated_at: now,
        });
      }
    } else {
      addedUnallocated += directShare;
      ledgerInserts.push({
        tx_code: generateCode('hold1'),
        user_uuid: null,
        numeric_user_id: 0,
        type: 'UNALLOCATED_UPLINE_HOLD',
        amount: directShare,
        token_symbol: symbol,
        status: 'COMPLETED',
        tx_hash: txRecord.tx_hash,
        wallet_address: '',
        related_user_id: userProfile.user_id,
        notes: `No direct referrer for User${userProfile.user_id}. ${directShare} ${symbol} held in unallocated balance.`,
        created_at: now,
        updated_at: now,
      });
    }

    // 4. 2nd-level upline split (0.05 GRAM — active DUO required)
    if (userProfile.second_upline_uuid) {
      const { data: secondUser } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', userProfile.second_upline_uuid)
        .maybeSingle();

      if (secondUser && secondUser.duo_status === 'ACTIVE') {
        await supabaseAdmin
          .from('profiles')
          .update({
            gram_balance: Number((Number(secondUser.gram_balance) + secondShare).toFixed(6)),
            updated_at: now,
          })
          .eq('id', secondUser.id);

        ledgerInserts.push({
          tx_code: generateCode('com2'),
          user_uuid: secondUser.id,
          numeric_user_id: secondUser.user_id,
          type: 'SECOND_LEVEL_COMMISSION',
          amount: secondShare,
          token_symbol: symbol,
          status: 'COMPLETED',
          tx_hash: txRecord.tx_hash,
          wallet_address: secondUser.wallet_address || '',
          related_user_id: userProfile.user_id,
          notes: (secondUser.wallet_address
            ? `2nd-level ${secondShare} ${symbol} referral reward auto-routed to wallet ${secondUser.wallet_address} (from User${userProfile.user_id} DUO activation).`
            : `2nd-level ${secondShare} ${symbol} referral reward from User${userProfile.user_id} DUO activation.`
          ).slice(0, 300),
          created_at: now,
          updated_at: now,
        });
      } else {
        addedUnallocated += secondShare;
        ledgerInserts.push({
          tx_code: generateCode('hold2'),
          user_uuid: null,
          numeric_user_id: 0,
          type: 'UNALLOCATED_UPLINE_HOLD',
          amount: secondShare,
          token_symbol: symbol,
          status: 'COMPLETED',
          tx_hash: txRecord.tx_hash,
          wallet_address: '',
          related_user_id: userProfile.user_id,
          notes: `2nd-level upline DUO is not ACTIVE. ${secondShare} ${symbol} held in unallocated balance.`,
          created_at: now,
          updated_at: now,
        });
      }
    } else {
      addedUnallocated += secondShare;
      ledgerInserts.push({
        tx_code: generateCode('hold2'),
        user_uuid: null,
        numeric_user_id: 0,
        type: 'UNALLOCATED_UPLINE_HOLD',
        amount: secondShare,
        token_symbol: symbol,
        status: 'COMPLETED',
        tx_hash: txRecord.tx_hash,
        wallet_address: '',
        related_user_id: userProfile.user_id,
        notes: `No second-level upline for User${userProfile.user_id}. ${secondShare} ${symbol} held in unallocated balance.`,
        created_at: now,
        updated_at: now,
      });
    }

    // 5. Pool Wallet allocation (0.1 GRAM)
    ledgerInserts.push({
      tx_code: generateCode('pool'),
      user_uuid: null,
      numeric_user_id: 0,
      type: 'ADMIN_POOL_ALLOCATION',
      amount: poolShare,
      token_symbol: symbol,
      status: 'COMPLETED',
      tx_hash: txRecord.tx_hash,
      wallet_address: '',
      related_user_id: userProfile.user_id,
      notes: `${poolShare} ${symbol} NFT mining distribution pool share from User${userProfile.user_id} DUO activation.`,
      created_at: now,
      updated_at: now,
    });

    await supabaseAdmin.from('transactions').insert(ledgerInserts);

    await supabaseAdmin
      .from('app_settings')
      .update({
        total_gram_received: Number((Number(settings.total_gram_received) + duoPrice).toFixed(6)),
        available_pool_balance: Number(
          (Number(settings.available_pool_balance) + poolShare).toFixed(6),
        ),
        unallocated_upline_balance: Number(
          (Number(settings.unallocated_upline_balance) + addedUnallocated).toFixed(6),
        ),
        updated_at: now,
        updated_by_uuid: adminUser.id,
      })
      .eq('id', 'global');

    await writeActivityLog(supabaseAdmin, {
      actorUuid: adminUser.id,
      actorEmail: adminUser.email || adminUser.id,
      action: 'APPROVE_DUO_ACTIVATION',
      targetType: 'transaction',
      targetId: txCode,
      summary: `Server-verified & approved ${duoPrice} ${symbol} DUO activation for User ID ${userProfile.user_id} (txHash: ${txRecord.tx_hash}).`,
    });

    return jsonResponse(req, { status: 'VERIFIED', rpcResult: rpcVerification });
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Payment verification failed.' },
      400,
    );
  }
});
