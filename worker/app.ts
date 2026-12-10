import { randomHex, randomUuid, sha256Hex, timingSafeEqual } from './lib/crypto';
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
import { ensureDatabaseSchema, getMigrationStatus } from './lib/schemaBootstrap';
import {
  allocateNextMemberId,
  authenticateRequest,
  checkRateLimit,
  createSignedSessionToken,
  writeAuditLog,
} from './lib/session';
import {
  extractReferralMemberIdFromParam,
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

    // Allow configured Cloudflare Pages/Workers domains, Telegram WebApp & local dev
    if (
      origUrl.hostname.endsWith('.pages.dev') ||
      origUrl.hostname.endsWith('.workers.dev') ||
      origUrl.hostname === 'web.telegram.org' ||
      origUrl.hostname === 't.me' ||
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

async function createMemberWithReferrals(params: {
  env: WorkerEnv;
  accountIdentifier: string;
  telegramUsername?: string;
  telegramFirstName?: string;
  telegramLastName?: string;
  telegramPhotoUrl?: string;
  displayName?: string;
  friendlyAddress?: string;
  walletNormalized?: string;
  publicKey?: string;
  walletVerifiedAt?: string | null;
  referralMemberId?: number | null;
}): Promise<DbUserRow | null> {
  const { env } = params;
  const nowIso = new Date().toISOString();
  const userId = randomUuid();
  const memberId = await allocateNextMemberId(env.DB);
  const defaultUsername = `User${memberId}`;
  const customName = String(params.displayName || '').trim().slice(0, 40);
  const initialName = customName || defaultUsername;

  const candidateRefMemberId =
    params.referralMemberId && Number.isInteger(Number(params.referralMemberId))
      ? Number(params.referralMemberId)
      : null;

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
      network_depth, wallet_address, wallet_normalized, wallet_public_key, wallet_verified_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      userId,
      memberId,
      params.accountIdentifier,
      String(params.telegramUsername || '').slice(0, 64),
      String(params.telegramFirstName || '').slice(0, 64),
      String(params.telegramLastName || '').slice(0, 64),
      String(params.telegramPhotoUrl || '').slice(0, 400),
      initialName,
      defaultUsername,
      String(params.telegramPhotoUrl || '').slice(0, 400),
      referredById,
      referredByMemberId,
      secondUplineId,
      secondUplineMemberId,
      networkDepth,
      params.friendlyAddress || '',
      params.walletNormalized || '',
      params.publicKey || '',
      params.walletVerifiedAt ?? null,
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

    await env.DB.prepare(
      `UPDATE users
       SET direct_partners_count = direct_partners_count + 1,
           total_team_count = total_team_count + 1,
           updated_at = ?
       WHERE id = ?`,
    )
      .bind(nowIso, directReferrer.id)
      .run();

    const updatedDirect = await env.DB.prepare(
      `SELECT direct_partners_count, duo_status FROM users WHERE id = ?`,
    )
      .bind(directReferrer.id)
      .first<{ direct_partners_count: number; duo_status: string }>();
    if (updatedDirect && updatedDirect.duo_status === 'ACTIVE') {
      const exactLvl = Math.max(
        1,
        Math.floor(Math.sqrt(updatedDirect.direct_partners_count + 1)),
      );
      await env.DB.prepare(`UPDATE users SET nft_level = ? WHERE id = ?`)
        .bind(exactLvl, directReferrer.id)
        .run();
    }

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
      const parent = await env.DB.prepare(
        `SELECT referred_by_id FROM users WHERE id = ? LIMIT 1`,
      )
        .bind(ancestorId)
        .first<{ referred_by_id: string | null }>();
      ancestorId = parent?.referred_by_id || null;
      hop += 1;
    }
  }

  return env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
    .bind(userId)
    .first<DbUserRow>();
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
  if (method !== 'GET' && method !== 'HEAD') {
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
    if (!env?.DB) {
      return errorResponse(
        'Cloudflare D1 database binding (DB) is not configured on this deployment.',
        503,
      );
    }

    await ensureDatabaseSchema(env.DB);

    // 1. Health Check & Migration Ledger Status
    if (path === '/api/health' && method === 'GET') {
      await env.DB.prepare('SELECT 1 AS ok').first();
      const [settings, migrationStatus] = await Promise.all([
        getProtocolSettings(env),
        getMigrationStatus(env.DB),
      ]);
      return jsonResponse({
        ok: true,
        database: 'cloudflare-d1',
        schemaVersion: migrationStatus.schemaVersion,
        tableCount: migrationStatus.tableCount,
        migrationsApplied: migrationStatus.migrationsApplied,
        authMode: 'hybrid_telegram_and_web3',
        telegramBotConfigured: Boolean(env.TELEGRAM_BOT_TOKEN?.trim()),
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

    // 2b. Telegram Mini App Login / Registration via HMAC-SHA256 initData
    if (path === '/api/auth/telegram' && method === 'POST') {
      const ip = resolveClientIp(request);
      const allowed = await checkRateLimit(env.DB, `tg_auth:${ip}`, 40, 60);
      if (!allowed) {
        return errorResponse('Too many authentication attempts. Please wait a moment.', 429);
      }

      const body = await parseJsonBody<{
        initData?: string;
        referralMemberId?: number | null;
      }>(request);

      let verified;
      try {
        verified = await verifyTelegramInitData(
          String(body.initData || ''),
          env.TELEGRAM_BOT_TOKEN || '',
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Telegram WebApp verification failed.';
        const status = msg.includes('TELEGRAM_BOT_TOKEN') ? 503 : 401;
        return errorResponse(msg, status);
      }

      const telegramId = String(verified.user.id);
      const tgUsername = String(verified.user.username || '').trim().slice(0, 64);
      const tgFirstName = String(verified.user.first_name || '').trim().slice(0, 64);
      const tgLastName = String(verified.user.last_name || '').trim().slice(0, 64);
      const tgPhotoUrl = String(verified.user.photo_url || '').trim().slice(0, 400);
      const fullTgName = [tgFirstName, tgLastName].filter(Boolean).join(' ').trim();
      const nowIso = new Date().toISOString();

      let user = await env.DB.prepare(`SELECT * FROM users WHERE telegram_id = ? LIMIT 1`)
        .bind(telegramId)
        .first<DbUserRow>();

      let isNewAccount = false;

      if (user) {
        await env.DB.prepare(
          `UPDATE users
           SET telegram_username = ?,
               telegram_first_name = ?,
               telegram_last_name = ?,
               telegram_photo_url = ?,
               avatar_url = CASE WHEN avatar_url = '' THEN ? ELSE avatar_url END,
               updated_at = ?
           WHERE id = ?`,
        )
          .bind(tgUsername, tgFirstName, tgLastName, tgPhotoUrl, tgPhotoUrl, nowIso, user.id)
          .run();

        user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(user.id)
          .first<DbUserRow>();
      } else {
        isNewAccount = true;
        const candidateRef =
          body.referralMemberId ?? extractReferralMemberIdFromParam(verified.startParam);
        user = await createMemberWithReferrals({
          env,
          accountIdentifier: telegramId,
          telegramUsername: tgUsername,
          telegramFirstName: tgFirstName,
          telegramLastName: tgLastName,
          telegramPhotoUrl: tgPhotoUrl,
          displayName: fullTgName || (tgUsername ? `@${tgUsername}` : ''),
          referralMemberId: candidateRef,
        });
      }

      if (!user) {
        return errorResponse('Failed to load or create Telegram member account.', 500);
      }
      if (user.account_status === 'SUSPENDED') {
        return errorResponse('Account suspended by administrator.', 403);
      }

      const session = await createSignedSessionToken(env, user.id, 'telegram_webapp');
      return jsonResponse({
        token: session.token,
        expiresAt: session.expiresAt,
        isNewAccount,
        profile: serializeUser(user),
      });
    }

    // 2c. Telegram Bot Webhook (unified with roxen-db)
    if (path === '/api/telegram/webhook' && method === 'POST') {
      const configuredSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';
      if (configuredSecret) {
        const providedSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
        if (!providedSecret || !timingSafeEqual(providedSecret, configuredSecret)) {
          return errorResponse('Unauthorized Telegram webhook request.', 401);
        }
      }

      const botToken = env.TELEGRAM_BOT_TOKEN?.trim() || '';
      const update = await parseJsonBody<{
        message?: {
          text?: string;
          chat?: { id?: number; type?: string };
          from?: {
            id?: number;
            is_bot?: boolean;
            first_name?: string;
            last_name?: string;
            username?: string;
          };
        };
      }>(request);

      const msg = update.message;
      const from = msg?.from;
      const chatId = msg?.chat?.id;
      const text = String(msg?.text || '').trim();

      if (!msg || !from || !from.id || from.is_bot || !chatId || !text) {
        return jsonResponse({ ok: true, ignored: true });
      }

      const settings = await getProtocolSettings(env);
      const botUsername = (settings.telegram_bot_username || env.TELEGRAM_BOT_USERNAME || '')
        .trim()
        .replace(/^@+/, '');
      const appBase = (env.APP_URL || url.origin).replace(/\/+$/, '');
      const telegramId = String(from.id);
      const tgUsername = String(from.username || '').trim().slice(0, 64);
      const tgFirst = String(from.first_name || '').trim().slice(0, 64);
      const tgLast = String(from.last_name || '').trim().slice(0, 64);
      const fullTgName = [tgFirst, tgLast].filter(Boolean).join(' ').trim();

      let user = await env.DB.prepare(`SELECT * FROM users WHERE telegram_id = ? LIMIT 1`)
        .bind(telegramId)
        .first<DbUserRow>();

      const parts = text.split(/\s+/);
      const command = parts[0].split('@')[0].toLowerCase();
      const commandArg = parts[1] || '';

      if (!user) {
        const refId = command === '/start' ? extractReferralMemberIdFromParam(commandArg) : null;
        user = await createMemberWithReferrals({
          env,
          accountIdentifier: telegramId,
          telegramUsername: tgUsername,
          telegramFirstName: tgFirst,
          telegramLastName: tgLast,
          displayName: fullTgName || (tgUsername ? `@${tgUsername}` : ''),
          referralMemberId: refId,
        });
      }

      if (!user) {
        return jsonResponse({ ok: false });
      }

      const launchWebUrl = appBase.startsWith('https://') ? appBase : '';
      const botAppLink = botUsername
        ? `https://t.me/${botUsername}?startapp=ref_${user.member_id}`
        : `${appBase}/?ref=${user.member_id}`;

      if (command === '/admincode') {
        const adminRow = await env.DB.prepare(`SELECT role FROM admin_roles WHERE user_id = ? LIMIT 1`)
          .bind(user.id)
          .first<{ role: string }>();

        if (!adminRow) {
          await sendTelegramBotMessage({
            botToken,
            chatId,
            text: `Your Telegram ID (${telegramId}) does not hold an active ROXEN Admin role.`,
          });
          return jsonResponse({ ok: true });
        }

        const randomBytes = new Uint32Array(1);
        crypto.getRandomValues(randomBytes);
        const sixDigitCode = String(100000 + (randomBytes[0] % 900000));
        const codeHash = await sha256Hex(sixDigitCode);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

        await env.DB.prepare(
          `INSERT INTO admin_login_codes (code_hash, telegram_id, user_id, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
          .bind(codeHash, telegramId, user.id, expiresAt, now.toISOString())
          .run();

        await sendTelegramBotMessage({
          botToken,
          chatId,
          text: `ROXEN Admin Login Code: ${sixDigitCode}\n\nRole: ${adminRow.role}\nValid for 10 minutes (single use). Never share this code.`,
        });
        return jsonResponse({ ok: true });
      }

      if (command === '/status') {
        await sendTelegramBotMessage({
          botToken,
          chatId,
          text:
            `ROXEN Protocol Account (#${user.member_id})\n` +
            `• DUO Status: ${user.duo_status}\n` +
            `• Direct Partners: ${user.direct_partners_count}\n` +
            `• GRAM Balance: ${Number(user.gram_balance || 0).toFixed(4)}\n` +
            `• Mined ROXEN: ${Number(user.mining_token_balance || 0).toFixed(2)}\n` +
            `• TON Wallet: ${user.wallet_address || 'Not connected'}`,
          inlineKeyboard: launchWebUrl
            ? [[{ text: 'Open ROXEN Mini App', web_app: { url: launchWebUrl } }]]
            : undefined,
        });
        return jsonResponse({ ok: true });
      }

      if (command === '/referral') {
        const webLink = `${appBase}/?ref=${user.member_id}`;
        await sendTelegramBotMessage({
          botToken,
          chatId,
          text:
            `Your ROXEN Referral Links (Member #${user.member_id}):\n\n` +
            `Telegram Mini App:\n${botAppLink}\n\n` +
            `Website Link:\n${webLink}`,
        });
        return jsonResponse({ ok: true });
      }

      // Default /start or fallback command
      await sendTelegramBotMessage({
        botToken,
        chatId,
        text:
          `Welcome to ROXEN Protocol, ${user.display_name} (Member #${user.member_id})!\n\n` +
          `Your account is synchronized across Telegram and the ROXEN Web Portal.\n` +
          `• DUO Status: ${user.duo_status}\n` +
          `• Commands: /status, /referral, /admincode`,
        inlineKeyboard: launchWebUrl
          ? [[{ text: 'Launch ROXEN Portal', web_app: { url: launchWebUrl } }]]
          : undefined,
      });
      return jsonResponse({ ok: true });
    }

    // 3. Public TON Connect Login Challenge Nonce
    if (path === '/api/auth/wallet/nonce' && method === 'POST') {
      const ip = resolveClientIp(request);
      const allowed = await checkRateLimit(env.DB, `wallet_nonce:${ip}`, 60, 60);
      if (!allowed) {
        return errorResponse('Too many wallet verification requests. Please wait a moment.', 429);
      }
      const nonce = randomHex(24);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
      await env.DB.prepare(
        `INSERT INTO wallet_nonces (nonce, purpose, user_id, expires_at, created_at)
         VALUES (?, 'LOGIN', NULL, ?, ?)`,
      )
        .bind(nonce, expiresAt, now.toISOString())
        .run();
      return jsonResponse({ nonce, expiresAt });
    }

    // 4. Website User Login / Registration via TON Connect ton_proof
    if (path === '/api/auth/wallet/verify' && method === 'POST') {
      const ip = resolveClientIp(request);
      const allowed = await checkRateLimit(env.DB, `wallet_auth:${ip}`, 40, 60);
      if (!allowed) {
        return errorResponse('Too many authentication attempts. Please wait a moment.', 429);
      }

      const body = await parseJsonBody<{
        rawAddress?: string;
        friendlyAddress?: string;
        publicKey?: string;
        chainId?: string;
        tonProof?: TonProofInput;
        referralMemberId?: number | null;
        displayName?: string;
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
        `SELECT nonce, purpose, expires_at, used_at FROM wallet_nonces WHERE nonce = ? LIMIT 1`,
      )
        .bind(tonProof.payload)
        .first<{ nonce: string; purpose: string; expires_at: string; used_at: string | null }>();

      if (
        !nonceRow ||
        nonceRow.purpose !== 'LOGIN' ||
        nonceRow.used_at ||
        Date.parse(nonceRow.expires_at) <= Date.now()
      ) {
        return errorResponse('Wallet login challenge expired or invalid. Try again.', 400);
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

      const nowIso = new Date().toISOString();
      await env.DB.prepare(`UPDATE wallet_nonces SET used_at = ? WHERE nonce = ?`)
        .bind(nowIso, nonceRow.nonce)
        .run();

      const walletNormalized = normalizeTonAddress(rawAddress);
      const isTestnet = settings.ton_network === 'testnet';
      const friendlyAddress =
        body.friendlyAddress && isValidTonAddressServer(body.friendlyAddress)
          ? body.friendlyAddress.trim()
          : formatTonAddressFriendly(rawAddress, isTestnet);

      let user = await env.DB.prepare(`SELECT * FROM users WHERE wallet_normalized = ? LIMIT 1`)
        .bind(walletNormalized)
        .first<DbUserRow>();

      let isNewAccount = false;

      if (user) {
        await env.DB.prepare(
          `UPDATE users
           SET wallet_address = ?,
               wallet_public_key = ?,
               wallet_verified_at = ?,
               updated_at = ?
           WHERE id = ?`,
        )
          .bind(friendlyAddress, publicKey, nowIso, nowIso, user.id)
          .run();

        user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(user.id)
          .first<DbUserRow>();
      } else {
        isNewAccount = true;
        const customName = String(body.displayName || '').trim().slice(0, 40);
        const accountIdentifier = `wallet:${walletNormalized}`;
        const candidateRefMemberId =
          body.referralMemberId && Number.isInteger(Number(body.referralMemberId))
            ? Number(body.referralMemberId)
            : null;

        user = await createMemberWithReferrals({
          env,
          accountIdentifier,
          displayName: customName,
          friendlyAddress,
          walletNormalized,
          publicKey,
          walletVerifiedAt: nowIso,
          referralMemberId: candidateRefMemberId,
        });
      }

      if (!user) {
        return errorResponse('Failed to load or create user account.', 500);
      }
      if (user.account_status === 'SUSPENDED') {
        return errorResponse('Account suspended by administrator.', 403);
      }

      const session = await createSignedSessionToken(env, user.id, 'ton_wallet');
      return jsonResponse({
        token: session.token,
        expiresAt: session.expiresAt,
        isNewAccount,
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
      return errorResponse('Authentication required. Connect your TON wallet to continue.', 401);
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
            'This TON wallet is already bound to another ROXEN account.',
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

      const settings = await getProtocolSettings(env);
      const botUsername = (settings.telegram_bot_username || env.TELEGRAM_BOT_USERNAME || '')
        .trim()
        .replace(/^@+/, '');
      const appBase = (env.APP_URL || url.origin).replace(/\/+$/, '');
      const websiteReferralLink = `${appBase}/?ref=${auth.user.member_id}`;
      const telegramReferralLink = botUsername
        ? `https://t.me/${botUsername}?startapp=ref_${auth.user.member_id}`
        : websiteReferralLink;

      return jsonResponse({
        members: team.map(serializeUser),
        referralLink: telegramReferralLink,
        webFallbackLink: websiteReferralLink,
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
          proof || 'Completed on ROXEN Web',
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
