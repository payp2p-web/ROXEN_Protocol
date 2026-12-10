import { randomHex, randomUuid, timingSafeEqual } from './lib/crypto';
import {
  DUO_PRICE_GRAM,
  verifyAndProcessDuoRecord,
} from './lib/duoService';
import { computeMiningCountdown } from './lib/mining';
import {
  serializeMiningSession,
  serializeProtocolSettings,
  serializeUser,
} from './lib/protocolMapper';
import {
  allocateNextMemberId,
  authenticateRequest,
  checkRateLimit,
  createSignedSessionToken,
  writeAuditLog,
} from './lib/session';
import {
  parseReferralStartParam,
  sendTelegramBotMessage,
  verifyTelegramInitData,
} from './lib/telegramAuth';
import {
  extractMsgHashFromBoc,
  formatTonAddressFriendly,
  isValidTonAddressServer,
  normalizeTonAddress,
  resolveJettonWalletAddress,
  type TonProofInput,
  verifyOnChainJettonOrTonTransfer,
  verifyTonProofSignature,
} from './lib/tonVerify';
import {
  errorResponse,
  getProtocolSettings,
  handleAdminRequest,
  issueAdminBotLoginCode,
  jsonResponse,
  parseJsonBody,
} from './routes/adminRoutes';
import type { DbMiningSessionRow, DbUserRow, WorkerEnv } from './types';

function resolveClientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function parseOriginSafe(value?: string): string | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

function isOriginAllowed(request: Request, env: WorkerEnv): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Same-origin or non-browser client
  try {
    const reqUrl = new URL(request.url);
    const origUrl = new URL(origin);
    if (origUrl.protocol !== 'https:' && origUrl.protocol !== 'http:') {
      return false;
    }
    if (origUrl.origin === reqUrl.origin) return true;
    if (parseOriginSafe(env.APP_URL) === origUrl.origin) return true;
    if (parseOriginSafe(env.ADMIN_URL) === origUrl.origin) return true;

    if (env.ALLOWED_ORIGINS) {
      const extras = env.ALLOWED_ORIGINS.split(',')
        .map((item) => parseOriginSafe(item))
        .filter((item): item is string => Boolean(item));
      if (extras.includes(origUrl.origin)) return true;
    }

    // Allow Telegram WebApp hosts, Cloudflare Pages/Workers domains & local dev
    if (
      origUrl.hostname === 'telegram.org' ||
      origUrl.hostname.endsWith('.telegram.org') ||
      origUrl.hostname.endsWith('.t.me') ||
      origUrl.hostname.endsWith('.pages.dev') ||
      origUrl.hostname.endsWith('.workers.dev') ||
      origUrl.hostname === 'localhost' ||
      origUrl.hostname === '127.0.0.1'
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function withCorsHeaders(request: Request, env: WorkerEnv, response: Response): Response {
  const origin = request.headers.get('Origin');
  if (!origin || !isOriginAllowed(request, env)) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  headers.set('Access-Control-Max-Age', '86400');
  headers.append('Vary', 'Origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    if (!isOriginAllowed(request, env)) {
      return errorResponse('Origin not allowed.', 403);
    }
    return withCorsHeaders(request, env, new Response(null, { status: 204 }));
  }

  // Enforce foreign-origin check on state-changing requests
  if (method !== 'GET' && method !== 'HEAD' && path !== '/api/telegram/webhook') {
    if (!isOriginAllowed(request, env)) {
      return errorResponse('Origin not allowed.', 403);
    }
  }

  const response = await dispatchApiRequest(request, env, url, path, method);
  return withCorsHeaders(request, env, response);
}

async function dispatchApiRequest(
  request: Request,
  env: WorkerEnv,
  url: URL,
  path: string,
  method: string,
): Promise<Response> {
  try {
    // 1. Health Check
    if (path === '/api/health' && method === 'GET') {
      await env.DB.prepare('SELECT 1 AS ok').first();
      const settings = await getProtocolSettings(env);
      return jsonResponse({
        ok: true,
        database: 'cloudflare-d1',
        telegramConfigured: Boolean(env.TELEGRAM_BOT_TOKEN?.trim()),
        botUsername: settings.telegram_bot_username || env.TELEGRAM_BOT_USERNAME || '',
        tonNetwork: settings.ton_network || 'mainnet',
        serverTime: new Date().toISOString(),
      });
    }

    // 2. Public Settings & Campaigns
    if (path === '/api/public/settings' && method === 'GET') {
      const settings = await getProtocolSettings(env);
      const serialized = serializeProtocolSettings(settings, env.TELEGRAM_BOT_USERNAME || '');
      const campsRes = await env.DB.prepare(
        `SELECT * FROM airdrop_campaigns WHERE status = 'ACTIVE' ORDER BY created_at DESC LIMIT 20`,
      ).all();
      return jsonResponse({
        ...serialized,
        activeCampaigns: campsRes.results,
      });
    }

    // 3. Telegram Bot Webhook
    if (path === '/api/telegram/webhook' && method === 'POST') {
      const expectedSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';
      if (expectedSecret) {
        const provided = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
        if (!timingSafeEqual(provided, expectedSecret)) {
          return errorResponse('Invalid webhook secret token.', 401);
        }
      }

      const update = await parseJsonBody<{
        message?: {
          chat?: { id?: number | string };
          from?: { id?: number | string; first_name?: string; username?: string };
          text?: string;
        };
      }>(request);

      const msg = update.message;
      const chatId = msg?.chat?.id;
      const fromId = msg?.from?.id ? String(msg.from.id) : '';
      const text = (msg?.text || '').trim();
      const botToken = env.TELEGRAM_BOT_TOKEN?.trim() || '';
      const settings = await getProtocolSettings(env);
      const appUrl = (env.APP_URL || `${url.origin}`).replace(/\/+$/, '');

      if (chatId && text.startsWith('/start')) {
        const startPayload = text.split(/\s+/)[1] || '';
        const refId = parseReferralStartParam(startPayload);
        const launchUrl = refId ? `${appUrl}/?ref=${refId}` : appUrl;
        await sendTelegramBotMessage(
          botToken,
          chatId,
          `Welcome to <b>${settings.platform_name || 'ROXEN'}</b>!\n\nTap below to open your Telegram Mini App dashboard, connect your TON wallet, and manage DUO & NFT Mining.`,
          {
            inline_keyboard: [
              [{ text: `Open ${settings.platform_name || 'ROXEN'}`, web_app: { url: launchUrl } }],
            ],
          },
        );
      } else if (chatId && fromId && text.startsWith('/admin_login')) {
        const issued = await issueAdminBotLoginCode(env, fromId);
        if (issued) {
          await sendTelegramBotMessage(
            botToken,
            chatId,
            `<b>ROXEN Admin One-Time Code</b>\n\nTelegram ID: <code>${fromId}</code>\nCode: <code>${issued.code}</code>\n\nExpires in ${issued.expiresInMinutes} minutes.`,
          );
        } else {
          await sendTelegramBotMessage(
            botToken,
            chatId,
            'This Telegram account does not have authorized ROXEN Admin permissions.',
          );
        }
      }

      return jsonResponse({ ok: true });
    }

    // 4. Official Telegram WebApp Authentication
    if (path === '/api/auth/telegram' && method === 'POST') {
      const ip = resolveClientIp(request);
      const allowed = await checkRateLimit(env.DB, `tg_auth:${ip}`, 40, 60);
      if (!allowed) {
        return errorResponse('Too many authentication attempts. Please wait a moment.', 429);
      }

      if (!env.TELEGRAM_BOT_TOKEN?.trim()) {
        return errorResponse(
          'TELEGRAM_BOT_TOKEN is not configured on the Cloudflare Worker.',
          503,
        );
      }

      const body = await parseJsonBody<{ initData?: string; referralMemberId?: number | null }>(
        request,
      );
      const verified = await verifyTelegramInitData(body.initData || '', env.TELEGRAM_BOT_TOKEN);
      const nowIso = new Date().toISOString();

      let user = await env.DB.prepare(`SELECT * FROM users WHERE telegram_id = ? LIMIT 1`)
        .bind(verified.telegramId)
        .first<DbUserRow>();

      if (user) {
        // Keep read-only Telegram identity fields fresh; NEVER overwrite custom display_name or avatar_url
        await env.DB.prepare(
          `UPDATE users
           SET telegram_username = ?,
               telegram_first_name = ?,
               telegram_last_name = ?,
               telegram_photo_url = CASE WHEN ? != '' THEN ? ELSE telegram_photo_url END,
               updated_at = ?
           WHERE id = ?`,
        )
          .bind(
            verified.username,
            verified.firstName,
            verified.lastName,
            verified.photoUrl,
            verified.photoUrl,
            nowIso,
            user.id,
          )
          .run();

        user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(user.id)
          .first<DbUserRow>();
      } else {
        const userId = randomUuid();
        const memberId = await allocateNextMemberId(env.DB);
        const defaultUsername = `User${memberId}`;
        const initialName =
          [verified.firstName, verified.lastName].filter(Boolean).join(' ').trim() ||
          verified.username ||
          defaultUsername;

        // Resolve permanent referrer (startParam takes priority over client fallback)
        const candidateRefMemberId =
          verified.referrerMemberId ??
          (body.referralMemberId && Number.isInteger(Number(body.referralMemberId))
            ? Number(body.referralMemberId)
            : null);

        let directReferrer: DbUserRow | null = null;
        if (candidateRefMemberId && candidateRefMemberId !== memberId) {
          directReferrer = await env.DB.prepare(
            `SELECT * FROM users WHERE member_id = ? AND account_status = 'ACTIVE' LIMIT 1`,
          )
            .bind(candidateRefMemberId)
            .first<DbUserRow>();
        }

        const referredById = directReferrer ? directReferrer.id : null;
        const referredByMemberId = directReferrer ? directReferrer.member_id : 0;
        const secondUplineId = directReferrer?.referred_by_id || null;
        const secondUplineMemberId = directReferrer?.referred_by_member_id || 0;
        const networkDepth = directReferrer ? directReferrer.network_depth + 1 : 0;

        await env.DB.prepare(
          `INSERT INTO users (
            id, member_id, telegram_id, telegram_username, telegram_first_name, telegram_last_name,
            telegram_photo_url, display_name, default_username, avatar_url,
            referred_by_id, referred_by_member_id, second_upline_id, second_upline_member_id,
            network_depth, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            userId,
            memberId,
            verified.telegramId,
            verified.username,
            verified.firstName,
            verified.lastName,
            verified.photoUrl,
            initialName.slice(0, 40),
            defaultUsername,
            verified.photoUrl,
            referredById,
            referredByMemberId,
            secondUplineId,
            secondUplineMemberId,
            networkDepth,
            nowIso,
            nowIso,
          )
          .run();

        if (directReferrer) {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO referrals (id, referrer_user_id, referred_user_id, level, created_at)
             VALUES (?, ?, ?, 1, ?)`,
          )
            .bind(randomUuid(), directReferrer.id, userId, nowIso)
            .run();

          if (secondUplineId) {
            await env.DB.prepare(
              `INSERT OR IGNORE INTO referrals (id, referrer_user_id, referred_user_id, level, created_at)
               VALUES (?, ?, ?, 2, ?)`,
            )
              .bind(randomUuid(), secondUplineId, userId, nowIso)
              .run();
          }

          // Increment direct_partners_count for direct referrer & total_team_count
          await env.DB.prepare(
            `UPDATE users
             SET direct_partners_count = direct_partners_count + 1,
                 total_team_count = total_team_count + 1,
                 updated_at = ?
             WHERE id = ?`,
          )
            .bind(nowIso, directReferrer.id)
            .run();

          // Recompute exact NFT level on direct referrer if active
          const updatedDirect = await env.DB.prepare(`SELECT direct_partners_count, duo_status FROM users WHERE id = ?`)
            .bind(directReferrer.id)
            .first<{ direct_partners_count: number; duo_status: string }>();
          if (updatedDirect && updatedDirect.duo_status === 'ACTIVE') {
            const exactLvl = Math.max(1, Math.floor(Math.sqrt(updatedDirect.direct_partners_count + 1)));
            await env.DB.prepare(`UPDATE users SET nft_level = ? WHERE id = ?`)
              .bind(exactLvl, directReferrer.id)
              .run();
          }

          // Walk upstream ancestors for total_team_count (bounded 100 levels to prevent runaway)
          let ancestorId: string | null = directReferrer.referred_by_id;
          let hop = 0;
          const visited = new Set<string>([userId, directReferrer.id]);
          while (ancestorId && hop < 100 && !visited.has(ancestorId)) {
            visited.add(ancestorId);
            await env.DB.prepare(
              `UPDATE users SET total_team_count = total_team_count + 1, updated_at = ? WHERE id = ?`,
            )
              .bind(nowIso, ancestorId)
              .run();
            const parent = await env.DB.prepare(`SELECT referred_by_id FROM users WHERE id = ? LIMIT 1`)
              .bind(ancestorId)
              .first<{ referred_by_id: string | null }>();
            ancestorId = parent?.referred_by_id || null;
            hop += 1;
          }
        }

        user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(userId)
          .first<DbUserRow>();
      }

      if (!user) {
        return errorResponse('Failed to load or create user account.', 500);
      }

      const session = await createSignedSessionToken(env, user.id, 'telegram_webapp');
      return jsonResponse({
        token: session.token,
        expiresAt: session.expiresAt,
        profile: serializeUser(user),
      });
    }

    // Lookup public referrer preview by memberId
    const lookupMatch = /^\/api\/referrals\/lookup\/([0-9]{1,12})$/.exec(path);
    if (lookupMatch && method === 'GET') {
      const targetId = Number.parseInt(lookupMatch[1], 10);
      const row = await env.DB.prepare(
        `SELECT id, member_id, display_name, network_depth FROM users WHERE member_id = ? LIMIT 1`,
      )
        .bind(targetId)
        .first<{ id: string; member_id: number; display_name: string; network_depth: number }>();
      if (!row) return jsonResponse({ referrer: null });
      return jsonResponse({
        referrer: {
          uid: row.id,
          userId: row.member_id,
          displayName: row.display_name,
          networkDepth: row.network_depth,
        },
      });
    }

    // Authenticate session for user & admin routes
    const auth = await authenticateRequest(request, env);

    // Delegate Admin routes first if path starts with /api/admin
    if (path.startsWith('/api/admin')) {
      const adminResp = await handleAdminRequest(request, env, path, auth);
      if (adminResp) return adminResp;
      return errorResponse('Admin endpoint not found.', 404);
    }

    // Sign out / revoke session
    if (path === '/api/auth/logout' && method === 'POST') {
      if (auth) {
        await env.DB.prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`)
          .bind(new Date().toISOString(), auth.sessionId)
          .run();
      }
      return jsonResponse({ ok: true });
    }

    // Protected User Routes below require authenticated session
    if (!auth) {
      return errorResponse('Authentication required. Please open ROXEN inside Telegram.', 401);
    }

    if (auth.user.account_status === 'SUSPENDED') {
      return errorResponse('Account suspended by administrator.', 403);
    }

    // GET /api/user/profile
    if (path === '/api/user/profile' && method === 'GET') {
      return jsonResponse({ profile: serializeUser(auth.user) });
    }

    // PATCH /api/user/profile (only display_name & avatar_url editable)
    if (path === '/api/user/profile' && method === 'PATCH') {
      const body = await parseJsonBody<{ displayName?: string; avatarUrl?: string }>(request);
      const nowIso = new Date().toISOString();

      let nextName = auth.user.display_name;
      if (body.displayName !== undefined) {
        const cleaned = String(body.displayName).trim().slice(0, 40);
        if (!cleaned) {
          return errorResponse('Display name cannot be empty.', 400);
        }
        nextName = cleaned;
      }

      let nextAvatar = auth.user.avatar_url;
      if (body.avatarUrl !== undefined) {
        const cleanedUrl = String(body.avatarUrl).trim();
        if (cleanedUrl === '') {
          nextAvatar = '';
        } else if (
          /^https:\/\//i.test(cleanedUrl) ||
          /^data:image\/(png|jpeg|webp|gif);base64,/i.test(cleanedUrl)
        ) {
          if (cleanedUrl.length > 360_000) {
            return errorResponse('Profile image payload is too large (max ~250KB encoded).', 400);
          }
          nextAvatar = cleanedUrl;
        } else {
          return errorResponse('Profile image must be an HTTPS URL or PNG/JPEG/WebP image.', 400);
        }
      }

      await env.DB.prepare(
        `UPDATE users SET display_name = ?, avatar_url = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(nextName, nextAvatar, nowIso, auth.user.id)
        .run();

      const updated = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
        .bind(auth.user.id)
        .first<DbUserRow>();

      return jsonResponse({ profile: updated ? serializeUser(updated) : serializeUser(auth.user) });
    }

    // POST /api/wallet/nonce
    if (path === '/api/wallet/nonce' && method === 'POST') {
      const nonce = randomHex(24);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
      await env.DB.prepare(
        `INSERT INTO wallet_nonces (nonce, purpose, user_id, expires_at, created_at)
         VALUES (?, 'BIND_WALLET', ?, ?, ?)`,
      )
        .bind(nonce, auth.user.id, expiresAt, now.toISOString())
        .run();
      return jsonResponse({ nonce, expiresAt });
    }

    // POST /api/wallet/connect (verifies ton_proof Ed25519 signature + single unique wallet enforcement)
    if (path === '/api/wallet/connect' && method === 'POST') {
      const body = await parseJsonBody<{
        rawAddress?: string;
        friendlyAddress?: string;
        publicKey?: string;
        chainId?: string;
        tonProof?: TonProofInput;
      }>(request);

      const rawAddress = String(body.rawAddress || '').trim();
      const publicKey = String(body.publicKey || '').trim();
      const tonProof = body.tonProof;

      if (!rawAddress || !publicKey || !tonProof || !tonProof.payload || !tonProof.signature) {
        return errorResponse('Complete TON Connect ton_proof signature payload is required.', 400);
      }
      if (!isValidTonAddressServer(rawAddress)) {
        return errorResponse('Invalid TON wallet address format.', 400);
      }

      const settings = await getProtocolSettings(env);
      if (
        body.chainId &&
        settings.ton_chain_id &&
        body.chainId.trim() !== settings.ton_chain_id.trim()
      ) {
        return errorResponse(
          `Wallet is on the wrong TON network. Please switch to ${
            settings.ton_network === 'testnet' ? 'TON Testnet (-3)' : 'TON Mainnet (-239)'
          }.`,
          400,
        );
      }

      const nonceRow = await env.DB.prepare(
        `SELECT nonce, user_id, expires_at, used_at FROM wallet_nonces WHERE nonce = ? LIMIT 1`,
      )
        .bind(tonProof.payload)
        .first<{ nonce: string; user_id: string | null; expires_at: string; used_at: string | null }>();

      if (
        !nonceRow ||
        nonceRow.used_at ||
        (nonceRow.user_id && nonceRow.user_id !== auth.user.id) ||
        Date.parse(nonceRow.expires_at) <= Date.now()
      ) {
        return errorResponse('Wallet verification challenge expired or invalid. Try again.', 400);
      }

      const validSig = await verifyTonProofSignature({
        rawAddress,
        publicKeyHex: publicKey,
        tonProof,
        expectedNonce: nonceRow.nonce,
      });
      if (!validSig) {
        return errorResponse('TON wallet ownership signature verification failed.', 401);
      }

      const walletNormalized = normalizeTonAddress(rawAddress);
      const isTestnet = settings.ton_network === 'testnet';
      const friendlyAddress =
        body.friendlyAddress && isValidTonAddressServer(body.friendlyAddress)
          ? body.friendlyAddress.trim()
          : formatTonAddressFriendly(rawAddress, isTestnet);

      if (!settings.allow_shared_wallets) {
        const existingOwner = await env.DB.prepare(
          `SELECT id, member_id FROM users WHERE wallet_normalized = ? AND id != ? LIMIT 1`,
        )
          .bind(walletNormalized, auth.user.id)
          .first<{ id: string; member_id: number }>();
        if (existingOwner) {
          return errorResponse(
            'This TON wallet is already bound to another ROXEN Telegram account.',
            409,
          );
        }
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(`UPDATE wallet_nonces SET used_at = ? WHERE nonce = ?`)
        .bind(nowIso, nonceRow.nonce)
        .run();

      await env.DB.prepare(
        `UPDATE users
         SET wallet_address = ?,
             wallet_normalized = ?,
             wallet_public_key = ?,
             wallet_verified_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
        .bind(friendlyAddress, walletNormalized, publicKey, nowIso, nowIso, auth.user.id)
        .run();

      const updated = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
        .bind(auth.user.id)
        .first<DbUserRow>();

      await writeAuditLog(env.DB, {
        actorUserId: auth.user.id,
        actorLabel: `Member #${auth.user.member_id}`,
        actorRole: 'user',
        action: 'TON_WALLET_BOUND',
        targetType: 'users',
        targetId: auth.user.id,
        summary: `Verified and bound TON wallet ${friendlyAddress} to Member #${auth.user.member_id}.`,
      });

      return jsonResponse({ profile: updated ? serializeUser(updated) : serializeUser(auth.user) });
    }

    // GET /api/referrals
    if (path === '/api/referrals' && method === 'GET') {
      const settings = await getProtocolSettings(env);
      // Fetch downstream tree up to 500 members starting from auth.user
      const allUsersRes = await env.DB.prepare(
        `SELECT * FROM users WHERE referred_by_id IS NOT NULL ORDER BY member_id ASC LIMIT 1000`,
      ).all<DbUserRow>();

      const byParent = new Map<string, DbUserRow[]>();
      for (const row of allUsersRes.results) {
        if (!row.referred_by_id) continue;
        const arr = byParent.get(row.referred_by_id) || [];
        arr.push(row);
        byParent.set(row.referred_by_id, arr);
      }

      const team: DbUserRow[] = [];
      const visited = new Set<string>([auth.user.id]);
      const queue = [...(byParent.get(auth.user.id) || [])];
      while (queue.length > 0 && team.length < 500) {
        const next = queue.shift()!;
        if (visited.has(next.id)) continue;
        visited.add(next.id);
        team.push(next);
        for (const child of byParent.get(next.id) || []) {
          queue.push(child);
        }
      }

      const botUsername = (settings.telegram_bot_username || env.TELEGRAM_BOT_USERNAME || '').replace(
        /^@/,
        '',
      );
      const startParam = `ref_${auth.user.member_id}`;
      const telegramDeepLink = botUsername
        ? `https://t.me/${botUsername}?startapp=${startParam}`
        : `${url.origin}/?ref=${auth.user.member_id}`;

      return jsonResponse({
        members: team.map(serializeUser),
        referralLink: telegramDeepLink,
        webFallbackLink: `${url.origin}/?ref=${auth.user.member_id}`,
      });
    }

    // POST /api/duo/intent (prepares exact 0.25 GRAM payment intent without manual txHash input)
    if (path === '/api/duo/intent' && method === 'POST') {
      const settings = await getProtocolSettings(env);
      if (settings.duo_paused) {
        return errorResponse('DUO activations are temporarily paused by administrator.', 409);
      }
      if (auth.user.duo_status === 'ACTIVE') {
        return errorResponse('Your DUO membership is already ACTIVE.', 409);
      }
      if (!auth.user.wallet_address || !auth.user.wallet_normalized) {
        return errorResponse('Connect and verify your TON wallet first.', 400);
      }

      const receiver =
        settings.duo_contract_address?.trim() || settings.admin_protocol_wallet?.trim() || '';
      if (!receiver || !settings.gram_jetton_master?.trim() || settings.gram_decimals === null) {
        return errorResponse(
          'Admin Protocol Settings (Protocol Wallet, GRAM Jetton Master, Decimals) must be configured before activating DUO.',
          503,
        );
      }

      let existing = await env.DB.prepare(
        `SELECT id, activation_ref, status FROM duo_activations WHERE user_id = ? LIMIT 1`,
      )
        .bind(auth.user.id)
        .first<{ id: string; activation_ref: string; status: string }>();

      const nowIso = new Date().toISOString();
      if (!existing) {
        const id = randomUuid();
        const activationRef = `ROXEN_DUO_${auth.user.member_id}_${randomHex(4).toUpperCase()}`;
        await env.DB.prepare(
          `INSERT INTO duo_activations (
            id, activation_ref, user_id, member_id, wallet_address, wallet_normalized,
            amount, token_symbol, status, chain_network, receiver_address, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'GRAM', 'PENDING', ?, ?, ?, ?)`,
        )
          .bind(
            id,
            activationRef,
            auth.user.id,
            auth.user.member_id,
            auth.user.wallet_address,
            auth.user.wallet_normalized,
            Number(settings.duo_activation_price || DUO_PRICE_GRAM),
            settings.ton_network || 'mainnet',
            receiver,
            nowIso,
            nowIso,
          )
          .run();
        existing = { id, activation_ref: activationRef, status: 'PENDING' };
      }

      // Include active upline addresses if smart contract is deployed
      const direct = auth.user.referred_by_id
        ? await env.DB.prepare(
            `SELECT wallet_address, duo_status FROM users WHERE id = ? LIMIT 1`,
          )
            .bind(auth.user.referred_by_id)
            .first<{ wallet_address: string; duo_status: string }>()
        : null;
      const second = auth.user.second_upline_id
        ? await env.DB.prepare(
            `SELECT wallet_address, duo_status FROM users WHERE id = ? LIMIT 1`,
          )
            .bind(auth.user.second_upline_id)
            .first<{ wallet_address: string; duo_status: string }>()
        : null;

      const senderJettonWallet =
        settings.gram_jetton_master.trim().toUpperCase() === 'TON'
          ? ''
          : await resolveJettonWalletAddress({
              settings,
              ownerAddress: auth.user.wallet_normalized,
              jettonMasterAddress: settings.gram_jetton_master.trim(),
              tonApiKey: env.TON_API_KEY,
            });

      return jsonResponse({
        activationId: existing.id,
        activationRef: existing.activation_ref,
        amount: Number(settings.duo_activation_price || DUO_PRICE_GRAM),
        assetSymbol: 'GRAM',
        gramJettonMaster: settings.gram_jetton_master.trim(),
        gramDecimals: settings.gram_decimals,
        senderJettonWallet,
        receiverAddress: receiver,
        isSmartContract: Boolean(settings.duo_contract_address?.trim()),
        directReferrerWallet:
          direct && direct.duo_status === 'ACTIVE' ? direct.wallet_address : null,
        secondUplineWallet:
          second && second.duo_status === 'ACTIVE' ? second.wallet_address : null,
        tonNetwork: settings.ton_network,
        tonChainId: settings.ton_chain_id,
      });
    }

    // POST /api/duo/activate (records signed BOC from TON Connect & immediately verifies on-chain)
    if (path === '/api/duo/activate' && method === 'POST') {
      const allowed = await checkRateLimit(env.DB, `duo_act:${auth.user.id}`, 15, 60);
      if (!allowed) {
        return errorResponse('Too many activation verification checks. Please wait.', 429);
      }

      if (auth.user.duo_status === 'ACTIVE') {
        return jsonResponse({ status: 'ACTIVE', message: 'DUO is already active.' });
      }
      if (!auth.user.wallet_normalized) {
        return errorResponse('Connected TON wallet is required.', 400);
      }

      const settings = await getProtocolSettings(env);
      if (settings.duo_paused) {
        return errorResponse('DUO activations are currently paused.', 409);
      }

      const body = await parseJsonBody<{ activationRef?: string; boc?: string }>(request);
      const act = await env.DB.prepare(
        `SELECT * FROM duo_activations WHERE user_id = ? LIMIT 1`,
      )
        .bind(auth.user.id)
        .first<{ id: string; activation_ref: string; status: string }>();

      if (!act) {
        return errorResponse('Prepare DUO payment intent before activating.', 400);
      }
      if (body.activationRef && body.activationRef !== act.activation_ref) {
        return errorResponse('Activation reference mismatch.', 400);
      }

      const nowIso = new Date().toISOString();
      const bocHash = body.boc ? extractMsgHashFromBoc(body.boc) : '';
      if (bocHash) {
        await env.DB.prepare(
          `UPDATE duo_activations SET boc_hash = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(bocHash, nowIso, act.id)
          .run();
      }
      await env.DB.prepare(
        `UPDATE users SET duo_status = 'PENDING', updated_at = ? WHERE id = ? AND duo_status = 'INACTIVE'`,
      )
        .bind(nowIso, auth.user.id)
        .run();

      const result = await verifyAndProcessDuoRecord({
        env,
        user: auth.user,
        settings,
        activationId: act.id,
        activationRef: act.activation_ref,
        bocBase64: body.boc,
      });

      return jsonResponse({
        activationRef: act.activation_ref,
        ...result,
      });
    }

    // GET /api/duo/status (polls & auto-verifies pending DUO payment on-chain)
    if (path === '/api/duo/status' && method === 'GET') {
      const settings = await getProtocolSettings(env);
      const act = await env.DB.prepare(
        `SELECT * FROM duo_activations WHERE user_id = ? LIMIT 1`,
      )
        .bind(auth.user.id)
        .first<{ id: string; activation_ref: string; status: string; tx_hash: string; notes: string }>();

      if (auth.user.duo_status === 'PENDING' && act && act.status === 'PENDING') {
        const check = await verifyAndProcessDuoRecord({
          env,
          user: auth.user,
          settings,
          activationId: act.id,
          activationRef: act.activation_ref,
        });
        const refreshed = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(auth.user.id)
          .first<DbUserRow>();
        return jsonResponse({
          duoStatus: refreshed?.duo_status || auth.user.duo_status,
          ...check,
          smartContractDeployed: Boolean(settings.duo_contract_address?.trim()),
        });
      }

      return jsonResponse({
        duoStatus: auth.user.duo_status,
        activationRef: act?.activation_ref || '',
        txHash: act?.tx_hash || '',
        notes: act?.notes || '',
        smartContractDeployed: Boolean(settings.duo_contract_address?.trim()),
      });
    }

    // GET /api/nft-mining/status (server-authoritative 4-stage Asia/Dhaka countdown)
    if (path === '/api/nft-mining/status' && method === 'GET') {
      const settings = await getProtocolSettings(env);
      const session = await env.DB.prepare(
        `SELECT * FROM nft_mining_sessions WHERE user_id = ? ORDER BY cycle_number DESC LIMIT 1`,
      )
        .bind(auth.user.id)
        .first<DbMiningSessionRow>();

      const claimsRes = await env.DB.prepare(
        `SELECT * FROM nft_claims WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`,
      )
        .bind(auth.user.id)
        .all();

      const nowMs = Date.now();
      return jsonResponse({
        ...serializeMiningSession(session, settings, nowMs),
        claims: claimsRes.results,
      });
    }

    // POST /api/nft-mining/claim (strict eligibility, duplicate/early claim guard, on-chain check)
    if (path === '/api/nft-mining/claim' && method === 'POST') {
      const settings = await getProtocolSettings(env);
      if (settings.mining_paused) {
        return errorResponse('NFT Mining claims are currently paused by administrator.', 409);
      }
      if (auth.user.duo_status !== 'ACTIVE') {
        return errorResponse('Active DUO membership is required to claim NFT mining rewards.', 403);
      }
      if (!auth.user.wallet_normalized || !auth.user.wallet_address) {
        return errorResponse('Connect and verify your TON wallet before claiming.', 400);
      }

      const session = await env.DB.prepare(
        `SELECT * FROM nft_mining_sessions WHERE user_id = ? ORDER BY cycle_number DESC LIMIT 1`,
      )
        .bind(auth.user.id)
        .first<DbMiningSessionRow>();

      if (!session) {
        return errorResponse('No active NFT mining cycle found.', 404);
      }
      if (session.status === 'CLAIMED') {
        return errorResponse('Reward for this mining cycle has already been claimed.', 409);
      }

      const countdown = computeMiningCountdown(session, Date.now(), Boolean(settings.mining_paused));
      if (!countdown.claimable) {
        return errorResponse(
          `Mining cycle is still active (${countdown.displayText}). Claims unlock after completion.`,
          409,
        );
      }

      const rewardAmount = Number(session.reward_amount || settings.mining_reward_amount || 0);
      if (rewardAmount <= 0) {
        return errorResponse('Mining reward amount is not configured by Admin yet.', 503);
      }
      if (
        settings.mining_max_reward_per_user > 0 &&
        rewardAmount > settings.mining_max_reward_per_user
      ) {
        return errorResponse('Claim exceeds configured max reward limit.', 400);
      }

      const body = await parseJsonBody<{ boc?: string; action?: string }>(request);

      // Step A: Prepare claim intent
      if (body.action === 'intent' || !body.boc) {
        if (
          !settings.admin_protocol_wallet?.trim() ||
          !settings.roxen_jetton_master?.trim() ||
          settings.roxen_decimals === null
        ) {
          return errorResponse(
            'Admin must configure Protocol Wallet, ROXEN Jetton Master, and Decimals before on-chain claim verification.',
            503,
          );
        }
        return jsonResponse({
          eligible: true,
          sessionId: session.id,
          amount: rewardAmount,
          assetSymbol: settings.roxen_symbol || 'ROXEN',
          roxenJettonMaster: settings.roxen_jetton_master.trim(),
          roxenDecimals: settings.roxen_decimals,
          protocolWallet: settings.admin_protocol_wallet.trim(),
          claimMemo: `ROXEN_CLAIM_${auth.user.member_id}_${session.cycle_number}`,
        });
      }

      // Step B: Verify on-chain claim tx
      const nowIso = new Date().toISOString();
      const bocHash = extractMsgHashFromBoc(body.boc);
      const claimId = randomUuid();

      await env.DB.prepare(
        `INSERT INTO nft_claims (
          id, session_id, user_id, member_id, wallet_address, amount, token_symbol,
          status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_ONCHAIN', ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET updated_at = excluded.updated_at`,
      )
        .bind(
          claimId,
          session.id,
          auth.user.id,
          auth.user.member_id,
          auth.user.wallet_address,
          rewardAmount,
          settings.roxen_symbol || 'ROXEN',
          'Claim transaction submitted; verifying on-chain...',
          nowIso,
          nowIso,
        )
        .run();

      await env.DB.prepare(
        `UPDATE nft_mining_sessions SET status = 'CLAIM_PENDING', updated_at = ? WHERE id = ? AND status != 'CLAIMED'`,
      )
        .bind(nowIso, session.id)
        .run();

      const onChain = await verifyOnChainJettonOrTonTransfer({
        settings,
        tonApiKey: env.TON_API_KEY,
        senderWalletNormalized: auth.user.wallet_normalized,
        expectedRecipient: settings.admin_protocol_wallet,
        expectedAmountDecimal: 0.01,
        assetMode: 'TON',
        activationMemo: `ROXEN_CLAIM_${auth.user.member_id}_${session.cycle_number}`,
        txHashOrBocHash: bocHash || undefined,
      });

      if (onChain.verified && onChain.txHash) {
        await env.DB.prepare(
          `UPDATE nft_claims
           SET status = 'VERIFIED', tx_hash = ?, verified_on_chain = 1, notes = ?, updated_at = ?
           WHERE session_id = ?`,
        )
          .bind(onChain.txHash, onChain.message, nowIso, session.id)
          .run();

        await env.DB.prepare(
          `UPDATE nft_mining_sessions
           SET status = 'CLAIMED', claimed_amount = ?, claim_tx_hash = ?, claimed_at = ?, updated_at = ?
           WHERE id = ?`,
        )
          .bind(rewardAmount, onChain.txHash, nowIso, nowIso, session.id)
          .run();

        await env.DB.prepare(
          `INSERT OR IGNORE INTO transactions (
            id, tx_code, user_id, member_id, type, amount, token_symbol, status,
            tx_hash, wallet_address, notes, idempotency_key, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'NFT_MINING_CLAIM', ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            randomUuid(),
            `CLM-${auth.user.member_id}-${session.cycle_number}`,
            auth.user.id,
            auth.user.member_id,
            rewardAmount,
            settings.roxen_symbol || 'ROXEN',
            onChain.txHash,
            auth.user.wallet_address,
            `Verified 30-day NFT mining claim`,
            `claim:${session.id}`,
            nowIso,
            nowIso,
          )
          .run();

        return jsonResponse({
          status: 'CLAIMED',
          txHash: onChain.txHash,
          amount: rewardAmount,
          message: 'NFT Mining reward verified and claimed.',
        });
      }

      return jsonResponse({
        status: 'CLAIM_PENDING',
        message: onChain.message || 'Claim submitted. Verifying on-chain confirmation.',
      });
    }

    // GET /api/tasks (User views active tasks + their own submissions)
    if (path === '/api/tasks' && method === 'GET') {
      const tasksRes = await env.DB.prepare(
        `SELECT * FROM tasks WHERE status = 'ACTIVE' ORDER BY created_at DESC LIMIT 100`,
      ).all();
      const subsRes = await env.DB.prepare(
        `SELECT * FROM task_submissions WHERE user_id = ?`,
      )
        .bind(auth.user.id)
        .all();
      return jsonResponse({
        tasks: tasksRes.results,
        submissions: subsRes.results,
      });
    }

    // POST /api/tasks/:id/submit
    const taskSubmitMatch = /^\/api\/tasks\/([^/]+)\/submit$/.exec(path);
    if (taskSubmitMatch && method === 'POST') {
      const taskId = decodeURIComponent(taskSubmitMatch[1]);
      const task = await env.DB.prepare(`SELECT * FROM tasks WHERE id = ? LIMIT 1`)
        .bind(taskId)
        .first<{
          id: string;
          status: string;
          reward_roxen: number;
          max_completions: number;
          current_completions: number;
          requires_duo: number;
        }>();

      if (!task || task.status !== 'ACTIVE') {
        return errorResponse('Task is not active.', 404);
      }
      if (task.requires_duo && auth.user.duo_status !== 'ACTIVE') {
        return errorResponse('Active DUO membership is required for this task.', 403);
      }
      if (task.max_completions > 0 && task.current_completions >= task.max_completions) {
        return errorResponse('This task has reached its maximum completion limit.', 409);
      }

      const existing = await env.DB.prepare(
        `SELECT id, status FROM task_submissions WHERE task_id = ? AND user_id = ? LIMIT 1`,
      )
        .bind(taskId, auth.user.id)
        .first<{ id: string; status: string }>();
      if (existing) {
        return errorResponse(`You already submitted this task (${existing.status}).`, 409);
      }

      const body = await parseJsonBody<{ proofText?: string }>(request);
      const proof = String(body.proofText || '').trim().slice(0, 300);
      const nowIso = new Date().toISOString();
      const subId = randomUuid();

      await env.DB.prepare(
        `INSERT INTO task_submissions (
          id, task_id, user_id, member_id, proof_text, status, reward_roxen, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`,
      )
        .bind(
          subId,
          taskId,
          auth.user.id,
          auth.user.member_id,
          proof || 'Completed via Telegram Mini App',
          task.reward_roxen,
          nowIso,
          nowIso,
        )
        .run();

      return jsonResponse({ id: subId, status: 'PENDING' }, 201);
    }

    // GET /api/transactions
    if (path === '/api/transactions' && method === 'GET') {
      const txs = await env.DB.prepare(
        `SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
      )
        .bind(auth.user.id)
        .all();
      const payouts = await env.DB.prepare(
        `SELECT * FROM reward_payouts WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
      )
        .bind(auth.user.id)
        .all();
      return jsonResponse({
        transactions: txs.results,
        rewardPayouts: payouts.results,
      });
    }

    return errorResponse('API endpoint not found.', 404);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Internal server error.';
    const status = msg.startsWith('Invalid JSON') ? 400 : 500;
    return errorResponse(msg, status);
  }
}
