import {
  hashPasswordPbkdf2,
  randomUuid,
  sha256Hex,
  timingSafeEqual,
  verifyPasswordPbkdf2,
} from '../lib/crypto';
import { verifyAndProcessDuoRecord } from '../lib/duoService';
import { computeMiningCountdown } from '../lib/mining';
import { serializeProtocolSettings, serializeUser } from '../lib/protocolMapper';
import {
  allocateNextMemberId,
  type AuthContext,
  checkRateLimit,
  createSignedSessionToken,
  writeAuditLog,
} from '../lib/session';
import { ensureDatabaseSchema } from '../lib/schemaBootstrap';
import { verifyTelegramInitData } from '../lib/telegramAuth';
import {
  fetchLiveProtocolWalletBalances,
  formatTonAddressFriendly,
  isValidTonAddressServer,
  normalizeTonAddress,
  type TonProofInput,
  validateSafeHttpsRpcUrl,
  verifyTonProofSignature,
} from '../lib/tonVerify';
import type {
  AdminPermissionRole,
  D1Database,
  DbMiningSessionRow,
  DbProtocolSettingsRow,
  DbUserRow,
  WorkerEnv,
} from '../types';

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

export async function parseJsonBody<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new Error('Invalid JSON request body.');
  }
}

export function hasAdminRole(
  auth: AuthContext | null,
  allowed: AdminPermissionRole[],
): auth is AuthContext & { adminRole: AdminPermissionRole } {
  return Boolean(auth && auth.adminRole && allowed.includes(auth.adminRole));
}

const ADMIN_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveAdminClientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

async function ensureAdminCredentialsTable(db: D1Database): Promise<void> {
  await ensureDatabaseSchema(db);
}

export async function getProtocolSettings(env: WorkerEnv): Promise<DbProtocolSettingsRow> {
  const row = await env.DB.prepare(`SELECT * FROM protocol_settings WHERE id = 'global' LIMIT 1`).first<DbProtocolSettingsRow>();
  if (!row) {
    throw new Error('Protocol settings record missing. Run D1 migrations first.');
  }
  return row;
}

export async function handleAdminRequest(
  request: Request,
  env: WorkerEnv,
  path: string,
  auth: AuthContext | null,
): Promise<Response | null> {
  const method = request.method.toUpperCase();

  // 1. Bootstrap status (public check, reveals only locked & secret requirement)
  if (path === '/api/admin/bootstrap-status' && method === 'GET') {
    const lock = await env.DB.prepare(
      `SELECT locked FROM bootstrap_lock WHERE id = 'admin_bootstrap' LIMIT 1`,
    ).first<{ locked: number }>();
    const hasSuperAdmin = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM admin_roles WHERE role = 'super_admin'`,
    ).first<{ cnt: number }>();
    return jsonResponse({
      bootstrapAvailable: !lock?.locked && Number(hasSuperAdmin?.cnt || 0) === 0,
      locked: Boolean(lock?.locked),
      bootstrapSecretRequired: Boolean(env.ADMIN_BOOTSTRAP_SECRET?.trim()),
    });
  }

  // 2. One-time Super Admin Bootstrap (permanently locks after first execution)
  if (path === '/api/admin/bootstrap' && method === 'POST') {
    const ip = resolveAdminClientIp(request);
    const allowed = await checkRateLimit(env.DB, `admin_bootstrap:${ip}`, 15, 60);
    if (!allowed) {
      return errorResponse('Too many bootstrap attempts. Please wait a moment.', 429);
    }

    const bootstrapSecret = env.ADMIN_BOOTSTRAP_SECRET?.trim() || '';
    const body = await parseJsonBody<{
      bootstrapSecret?: string;
      email?: string;
      password?: string;
      telegramId?: string;
      displayName?: string;
    }>(request);

    if (bootstrapSecret) {
      if (!body.bootstrapSecret || !timingSafeEqual(body.bootstrapSecret.trim(), bootstrapSecret)) {
        return errorResponse('Invalid bootstrap secret.', 403);
      }
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const telegramIdRaw = String(body.telegramId || '').trim().replace(/^@+/, '');
    const displayName = String(body.displayName || 'Super Admin').trim().slice(0, 40) || 'Super Admin';

    if (!email && !telegramIdRaw) {
      return errorResponse('Provide either an administrator Email + Password or a Telegram ID.', 400);
    }
    if (email && !ADMIN_EMAIL_REGEX.test(email)) {
      return errorResponse('A valid administrator email address is required.', 400);
    }
    if (email && (password.length < 8 || password.length > 128)) {
      return errorResponse('Password must be between 8 and 128 characters.', 400);
    }
    if (telegramIdRaw && !/^[0-9]{3,20}$/.test(telegramIdRaw)) {
      return errorResponse('Telegram ID must be numeric (3 to 20 digits).', 400);
    }

    await ensureAdminCredentialsTable(env.DB);

    const lock = await env.DB.prepare(
      `SELECT locked FROM bootstrap_lock WHERE id = 'admin_bootstrap' LIMIT 1`,
    ).first<{ locked: number }>();
    const existingSuperAdmins = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM admin_roles WHERE role = 'super_admin'`,
    ).first<{ cnt: number }>();
    if (lock?.locked || Number(existingSuperAdmins?.cnt || 0) > 0) {
      return errorResponse('Super Admin bootstrap is already permanently locked.', 409);
    }

    if (email) {
      const existingEmail = await env.DB.prepare(
        `SELECT user_id FROM admin_credentials WHERE email = ? LIMIT 1`,
      )
        .bind(email)
        .first<{ user_id: string }>();
      if (existingEmail) {
        return errorResponse('An administrator account with this email already exists.', 409);
      }
    }

    const accountIdentifier = telegramIdRaw || `email:${email}`;
    const nowIso = new Date().toISOString();
    const creds = email ? await hashPasswordPbkdf2(password) : null;

    const lockRes = await env.DB.prepare(
      `UPDATE bootstrap_lock SET locked = 1, bootstrapped_at = ? WHERE id = 'admin_bootstrap' AND locked = 0`,
    )
      .bind(nowIso)
      .run();
    if (!lockRes.meta.changes) {
      return errorResponse('Super Admin bootstrap is already permanently locked.', 409);
    }

    let user = await env.DB.prepare(`SELECT * FROM users WHERE telegram_id = ? LIMIT 1`)
      .bind(accountIdentifier)
      .first<DbUserRow>();

    if (!user) {
      const userId = randomUuid();
      const memberId = await allocateNextMemberId(env.DB);
      const defaultUsername = `User${memberId}`;
      await env.DB.prepare(
        `INSERT INTO users (
          id, member_id, telegram_id, telegram_username, telegram_first_name, telegram_last_name,
          telegram_photo_url, display_name, default_username, avatar_url, created_at, updated_at
        ) VALUES (?, ?, ?, '', ?, '', '', ?, ?, '', ?, ?)`,
      )
        .bind(
          userId,
          memberId,
          accountIdentifier,
          displayName,
          displayName,
          defaultUsername,
          nowIso,
          nowIso,
        )
        .run();
      user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
        .bind(userId)
        .first<DbUserRow>();
    }

    if (!user) {
      return errorResponse('Unable to initialize Super Admin user.', 500);
    }

    if (email && creds) {
      await env.DB.prepare(
        `INSERT INTO admin_credentials (user_id, email, password_hash, password_salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           email = excluded.email,
           password_hash = excluded.password_hash,
           password_salt = excluded.password_salt,
           updated_at = excluded.updated_at`,
      )
        .bind(user.id, email, creds.hash, creds.salt, nowIso, nowIso)
        .run();
    }

    await env.DB.prepare(
      `INSERT INTO admin_roles (id, user_id, telegram_id, role, granted_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, 'super_admin', ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET role = 'super_admin', updated_at = excluded.updated_at`,
    )
      .bind(randomUuid(), user.id, accountIdentifier, user.id, nowIso, nowIso)
      .run();

    await env.DB.prepare(
      `UPDATE bootstrap_lock SET bootstrapped_user_id = ? WHERE id = 'admin_bootstrap'`,
    )
      .bind(user.id)
      .run();

    const session = await createSignedSessionToken(env, user.id, 'admin_bootstrap');
    await writeAuditLog(env.DB, {
      actorUserId: user.id,
      actorLabel: `Member #${user.member_id} (${email || `TG:${accountIdentifier}`})`,
      actorRole: 'super_admin',
      action: 'SUPER_ADMIN_BOOTSTRAPPED',
      targetType: 'admin_roles',
      targetId: user.id,
      summary: `Initial Super Admin (${email || `TG:${accountIdentifier}`}, Member #${user.member_id}) bootstrapped and bootstrap permanently locked.`,
    });

    return jsonResponse({
      token: session.token,
      expiresAt: session.expiresAt,
      role: 'super_admin',
      user: serializeUser(user),
    });
  }

  // 3. Admin Login via Email + Password
  if (path === '/api/admin/auth/login' && method === 'POST') {
    const ip = resolveAdminClientIp(request);
    const body = await parseJsonBody<{ email?: string; password?: string }>(request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const allowed = await checkRateLimit(env.DB, `admin_login:${ip}:${email || 'anon'}`, 20, 60);
    if (!allowed) {
      return errorResponse('Too many login attempts. Please wait a minute and try again.', 429);
    }

    if (!ADMIN_EMAIL_REGEX.test(email) || !password) {
      return errorResponse('Valid email and password are required.', 400);
    }

    await ensureAdminCredentialsTable(env.DB);

    const cred = await env.DB.prepare(
      `SELECT c.user_id, c.email, c.password_hash, c.password_salt, r.role
       FROM admin_credentials c
       JOIN admin_roles r ON r.user_id = c.user_id
       WHERE c.email = ?
       LIMIT 1`,
    )
      .bind(email)
      .first<{
        user_id: string;
        email: string;
        password_hash: string;
        password_salt: string;
        role: AdminPermissionRole;
      }>();

    if (!cred) {
      return errorResponse('Invalid administrator email or password.', 401);
    }

    const passwordValid = await verifyPasswordPbkdf2(
      password,
      cred.password_hash,
      cred.password_salt,
    );
    if (!passwordValid) {
      return errorResponse('Invalid administrator email or password.', 401);
    }

    const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
      .bind(cred.user_id)
      .first<DbUserRow>();
    if (!user) {
      return errorResponse('Administrator account record not found.', 404);
    }
    if (user.account_status === 'SUSPENDED') {
      return errorResponse('This administrator account is currently suspended.', 403);
    }

    const session = await createSignedSessionToken(env, user.id, 'admin_email');
    return jsonResponse({
      token: session.token,
      expiresAt: session.expiresAt,
      role: cred.role,
      user: serializeUser(user),
    });
  }

  // 4. Admin Login via TON Connect ton_proof signature
  if (path === '/api/admin/auth/wallet' && method === 'POST') {
    const ip = resolveAdminClientIp(request);
    const allowed = await checkRateLimit(env.DB, `admin_wallet:${ip}`, 25, 60);
    if (!allowed) {
      return errorResponse('Too many wallet sign-in attempts. Please wait a moment.', 429);
    }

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
      return errorResponse('Wallet sign-in challenge expired or invalid. Try again.', 400);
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
    const user = await env.DB.prepare(`SELECT * FROM users WHERE wallet_normalized = ? LIMIT 1`)
      .bind(walletNormalized)
      .first<DbUserRow>();
    if (!user) {
      return errorResponse('Connected TON wallet is not registered to any authorized Admin.', 403);
    }
    if (user.account_status === 'SUSPENDED') {
      return errorResponse('This administrator account is currently suspended.', 403);
    }

    const adminRow = await env.DB.prepare(`SELECT role FROM admin_roles WHERE user_id = ? LIMIT 1`)
      .bind(user.id)
      .first<{ role: AdminPermissionRole }>();
    if (!adminRow) {
      return errorResponse('This TON wallet does not hold an authorized Admin role.', 403);
    }

    const friendly = formatTonAddressFriendly(rawAddress, settings.ton_network === 'testnet');
    await env.DB.prepare(
      `UPDATE users SET wallet_address = ?, wallet_public_key = ?, wallet_verified_at = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(friendly, publicKey, nowIso, nowIso, user.id)
      .run();

    const updatedUser = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
      .bind(user.id)
      .first<DbUserRow>();

    const session = await createSignedSessionToken(env, user.id, 'admin_wallet');
    return jsonResponse({
      token: session.token,
      expiresAt: session.expiresAt,
      role: adminRow.role,
      user: serializeUser(updatedUser || user),
    });
  }

  // 4b. Admin Login via Telegram Mini App initData
  if (path === '/api/admin/auth/telegram' && method === 'POST') {
    const ip = resolveAdminClientIp(request);
    const allowed = await checkRateLimit(env.DB, `admin_tg:${ip}`, 25, 60);
    if (!allowed) {
      return errorResponse('Too many Telegram admin sign-in attempts. Please wait a moment.', 429);
    }

    const body = await parseJsonBody<{ initData?: string }>(request);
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

    const user = await env.DB.prepare(`SELECT * FROM users WHERE telegram_id = ? LIMIT 1`)
      .bind(telegramId)
      .first<DbUserRow>();
    if (!user) {
      return errorResponse('This Telegram account does not hold an authorized Admin role.', 403);
    }
    if (user.account_status === 'SUSPENDED') {
      return errorResponse('This administrator account is currently suspended.', 403);
    }

    const adminRow = await env.DB.prepare(`SELECT role FROM admin_roles WHERE user_id = ? LIMIT 1`)
      .bind(user.id)
      .first<{ role: AdminPermissionRole }>();
    if (!adminRow) {
      return errorResponse('This Telegram account does not hold an authorized Admin role.', 403);
    }

    const session = await createSignedSessionToken(env, user.id, 'telegram_webapp');
    return jsonResponse({
      token: session.token,
      expiresAt: session.expiresAt,
      role: adminRow.role,
      user: serializeUser(user),
    });
  }

  // 4c. Admin Login via 6-digit one-time Telegram Bot code (/admincode)
  if (path === '/api/admin/auth/code' && method === 'POST') {
    const ip = resolveAdminClientIp(request);
    const allowed = await checkRateLimit(env.DB, `admin_code:${ip}`, 15, 60);
    if (!allowed) {
      return errorResponse('Too many code verification attempts. Please wait a minute.', 429);
    }

    const body = await parseJsonBody<{ code?: string }>(request);
    const code = String(body.code || '').trim();
    if (!/^[0-9]{6}$/.test(code)) {
      return errorResponse('Enter the 6-digit verification code from the ROXEN Telegram bot.', 400);
    }

    const codeHash = await sha256Hex(code);
    const codeRow = await env.DB.prepare(
      `SELECT code_hash, telegram_id, user_id, expires_at, used_at
       FROM admin_login_codes
       WHERE code_hash = ?
       LIMIT 1`,
    )
      .bind(codeHash)
      .first<{
        code_hash: string;
        telegram_id: string;
        user_id: string;
        expires_at: string;
        used_at: string | null;
      }>();

    if (!codeRow || codeRow.used_at || Date.parse(codeRow.expires_at) <= Date.now()) {
      return errorResponse('Verification code is invalid or expired. Request a new /admincode in Telegram.', 401);
    }

    const nowIso = new Date().toISOString();
    const markRes = await env.DB.prepare(
      `UPDATE admin_login_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL`,
    )
      .bind(nowIso, codeHash)
      .run();
    if (!markRes.meta.changes) {
      return errorResponse('Verification code has already been used.', 401);
    }

    const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
      .bind(codeRow.user_id)
      .first<DbUserRow>();
    if (!user || user.account_status === 'SUSPENDED') {
      return errorResponse('Administrator account is unavailable or suspended.', 403);
    }

    const adminRow = await env.DB.prepare(`SELECT role FROM admin_roles WHERE user_id = ? LIMIT 1`)
      .bind(user.id)
      .first<{ role: AdminPermissionRole }>();
    if (!adminRow) {
      return errorResponse('This user no longer holds an authorized Admin role.', 403);
    }

    const session = await createSignedSessionToken(env, user.id, 'admin_bot_code');
    return jsonResponse({
      token: session.token,
      expiresAt: session.expiresAt,
      role: adminRow.role,
      user: serializeUser(user),
    });
  }

  // All remaining /api/admin/* endpoints require an authenticated Admin session
  if (!auth || !auth.adminRole) {
    return errorResponse('Administrator authentication required.', 401);
  }

  // Session self check
  if (path === '/api/admin/me' && method === 'GET') {
    return jsonResponse({
      role: auth.adminRole,
      user: serializeUser(auth.user),
    });
  }

  // GET /api/admin/settings
  if (path === '/api/admin/settings' && method === 'GET') {
    const settings = await getProtocolSettings(env);
    return jsonResponse(serializeProtocolSettings(settings, env.TELEGRAM_BOT_USERNAME || ''));
  }

  // PATCH /api/admin/settings (super_admin ONLY)
  if (path === '/api/admin/settings' && method === 'PATCH') {
    if (!hasAdminRole(auth, ['super_admin'])) {
      return errorResponse('Only Super Admin may modify Protocol Settings.', 403);
    }
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const current = await getProtocolSettings(env);

    const tonNetwork =
      body.tonNetwork === 'testnet' || body.chainId === '-3' ? 'testnet' : 'mainnet';
    const tonChainId = tonNetwork === 'testnet' ? '-3' : '-239';

    const rpcRaw = String(body.rpcUrl ?? current.ton_api_endpoint ?? '').trim();
    const safeRpc = rpcRaw ? validateSafeHttpsRpcUrl(rpcRaw) : '';

    const protocolWallet = String(
      body.treasuryWalletAddress ?? body.adminProtocolWallet ?? current.admin_protocol_wallet ?? '',
    ).trim();
    if (protocolWallet && !isValidTonAddressServer(protocolWallet)) {
      return errorResponse('Admin Protocol Wallet must be a valid TON address.', 400);
    }

    const duoContract = String(
      body.duoContractAddress ?? current.duo_contract_address ?? '',
    ).trim();
    if (duoContract && !isValidTonAddressServer(duoContract)) {
      return errorResponse('DUO Smart Contract Address must be a valid TON address.', 400);
    }

    const gramMaster = String(
      body.xrockContractAddress ?? body.gramJettonMaster ?? current.gram_jetton_master ?? '',
    ).trim();
    if (gramMaster && gramMaster.toUpperCase() !== 'TON' && !isValidTonAddressServer(gramMaster)) {
      return errorResponse('GRAM Jetton Master must be a valid TON address or "TON".', 400);
    }

    const roxenMaster = String(
      body.miningTokenContractAddress ?? body.roxenJettonMaster ?? current.roxen_jetton_master ?? '',
    ).trim();
    if (roxenMaster && roxenMaster.toUpperCase() !== 'TON' && !isValidTonAddressServer(roxenMaster)) {
      return errorResponse('ROXEN Jetton Master must be a valid TON address or "TON".', 400);
    }

    const fallbackPolicy =
      body.referralFallbackPolicy === 'unallocated_hold' ? 'unallocated_hold' : 'protocol_pool';

    const logoUrl = String(body.logoUrl ?? current.logo_url ?? '').trim();
    if (
      logoUrl &&
      !/^https:\/\//i.test(logoUrl) &&
      !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(logoUrl)
    ) {
      return errorResponse('Logo URL must be HTTPS or an approved image data URI.', 400);
    }
    if (logoUrl.length > 260_000) {
      return errorResponse('Logo payload exceeds maximum allowed size.', 400);
    }

    const telegramUrl = String(body.telegramUrl ?? current.telegram_url ?? '').trim().slice(0, 300);
    if (telegramUrl && !/^https:\/\/(t\.me|telegram\.me)\//i.test(telegramUrl) && !/^https:\/\//i.test(telegramUrl)) {
      return errorResponse('Telegram Community URL must start with https://', 400);
    }

    const telegramBotUsername = String(
      body.telegramBotUsername ?? current.telegram_bot_username ?? env.TELEGRAM_BOT_USERNAME ?? '',
    )
      .trim()
      .replace(/^@+/, '')
      .slice(0, 64);
    if (telegramBotUsername && !/^[a-zA-Z0-9_]{3,64}$/.test(telegramBotUsername)) {
      return errorResponse('Telegram Bot Username may only contain letters, numbers, and underscores.', 400);
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE protocol_settings
       SET platform_name = ?,
           logo_url = ?,
           telegram_url = ?,
           telegram_bot_username = ?,
           ton_network = ?,
           ton_chain_id = ?,
           ton_api_endpoint = ?,
           ton_explorer_url = ?,
           tonconnect_manifest_url = ?,
           admin_protocol_wallet = ?,
           duo_contract_address = ?,
           gram_jetton_master = ?,
           gram_decimals = ?,
           duo_paused = ?,
           referral_fallback_policy = ?,
           allow_shared_wallets = ?,
           roxen_name = ?,
           roxen_symbol = ?,
           roxen_jetton_master = ?,
           roxen_decimals = ?,
           roxen_total_supply = ?,
           updated_at = ?,
           updated_by_user_id = ?
       WHERE id = 'global'`,
    )
      .bind(
        String(body.platformName ?? current.platform_name ?? 'ROXEN').trim().slice(0, 60) || 'ROXEN',
        logoUrl,
        telegramUrl,
        telegramBotUsername,
        tonNetwork,
        tonChainId,
        safeRpc,
        String(body.explorerUrl ?? current.ton_explorer_url ?? 'https://tonviewer.com').trim().slice(0, 300),
        String(body.walletConnectProjectId ?? current.tonconnect_manifest_url ?? '').trim().slice(0, 400),
        protocolWallet,
        duoContract,
        gramMaster,
        body.xrockDecimals === null || body.xrockDecimals === undefined || body.xrockDecimals === ''
          ? null
          : Math.max(0, Math.min(18, Number(body.xrockDecimals))),
        body.duoPaused ? 1 : 0,
        fallbackPolicy,
        body.allowSharedWallets ? 1 : 0,
        String(body.miningTokenName ?? current.roxen_name ?? 'ROXEN Coin').trim().slice(0, 60),
        String(body.miningTokenSymbol ?? current.roxen_symbol ?? 'ROXEN').trim().slice(0, 16) || 'ROXEN',
        roxenMaster,
        body.miningTokenDecimals === null ||
        body.miningTokenDecimals === undefined ||
        body.miningTokenDecimals === ''
          ? null
          : Math.max(0, Math.min(18, Number(body.miningTokenDecimals))),
        String(body.miningTokenSupply ?? current.roxen_total_supply ?? '').trim().slice(0, 60),
        nowIso,
        auth.user.id,
      )
      .run();

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'PROTOCOL_SETTINGS_UPDATED',
      targetType: 'protocol_settings',
      targetId: 'global',
      summary: String(body.summary || 'Updated TON protocol, Telegram, wallet, and Jetton settings.'),
    });

    const updated = await getProtocolSettings(env);
    return jsonResponse(serializeProtocolSettings(updated, env.TELEGRAM_BOT_USERNAME || ''));
  }

  // GET /api/admin/nft-mining
  if (path === '/api/admin/nft-mining' && method === 'GET') {
    const settings = await getProtocolSettings(env);
    const liveWallet = await fetchLiveProtocolWalletBalances(settings, env.TON_API_KEY);
    const sessionsRes = await env.DB.prepare(
      `SELECT s.*, u.member_id, u.display_name, u.telegram_id, u.wallet_address
       FROM nft_mining_sessions s
       JOIN users u ON u.id = s.user_id
       ORDER BY s.updated_at DESC
       LIMIT 200`,
    ).all<DbMiningSessionRow & { member_id: number; display_name: string; telegram_id: string; wallet_address: string }>();

    const claimsRes = await env.DB.prepare(
      `SELECT * FROM nft_claims ORDER BY created_at DESC LIMIT 200`,
    ).all<Record<string, unknown>>();

    const agg = await env.DB.prepare(
      `SELECT
        COALESCE(SUM(reward_amount), 0) AS total_allocated,
        COALESCE(SUM(claimed_amount), 0) AS total_claimed,
        COUNT(*) AS active_sessions
       FROM nft_mining_sessions`,
    ).first<{ total_allocated: number; total_claimed: number; active_sessions: number }>();

    const nowMs = Date.now();
    const totalMinedUsers = await env.DB.prepare(
      `SELECT COALESCE(SUM(mining_token_balance), 0) AS total_mined FROM users`,
    ).first<{ total_mined: number }>();

    const poolAllocation = Number(settings.mining_pool_allocation || 0);
    const totalClaimed = Number(agg?.total_claimed || 0);

    return jsonResponse({
      liveProtocolWallet: liveWallet,
      accounting: {
        miningPoolAllocation: poolAllocation,
        miningRewardAmount: Number(settings.mining_reward_amount || 0),
        miningDurationDays: Number(settings.mining_duration_days || 30),
        miningPaused: Boolean(settings.mining_paused),
        maxRewardPerUser: Number(settings.mining_max_reward_per_user || 0),
        totalMined: Number(totalMinedUsers?.total_mined || 0),
        totalClaimed,
        remainingPool: Math.max(0, poolAllocation - totalClaimed),
        activeSessions: Number(agg?.active_sessions || 0),
      },
      sessions: sessionsRes.results.map((s) => ({
        id: s.id,
        userId: s.user_id,
        memberId: s.member_id,
        displayName: s.display_name,
        telegramId: s.telegram_id,
        walletAddress: s.wallet_address,
        cycleNumber: s.cycle_number,
        startAt: s.start_at,
        endAt: s.end_at,
        durationDays: s.duration_days,
        rewardAmount: Number(s.reward_amount || 0),
        claimedAmount: Number(s.claimed_amount || 0),
        status: s.status,
        claimTxHash: s.claim_tx_hash || '',
        claimedAt: s.claimed_at || null,
        countdown: computeMiningCountdown(s, nowMs, Boolean(settings.mining_paused)),
      })),
      claims: claimsRes.results,
    });
  }

  // POST /api/admin/nft-mining/settings
  if (path === '/api/admin/nft-mining/settings' && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'finance_admin'])) {
      return errorResponse('Super Admin or Finance Admin role required.', 403);
    }
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const current = await getProtocolSettings(env);
    const nowIso = new Date().toISOString();

    let nextRatesJson = current.mining_rates_json || '{}';
    if (body.rates && typeof body.rates === 'object') {
      const sanitized: Record<string, number> = {};
      for (const [k, v] of Object.entries(body.rates as Record<string, unknown>)) {
        const num = Number(v);
        if (/^[0-9]+$/.test(k) && Number.isFinite(num) && num >= 0) {
          sanitized[k] = num;
        }
      }
      nextRatesJson = JSON.stringify(sanitized);
    }

    const poolAllocation =
      body.miningPoolAllocation !== undefined
        ? Math.max(0, Number(body.miningPoolAllocation) || 0)
        : Number(current.mining_pool_allocation || 0);
    const rewardAmount =
      body.miningRewardAmount !== undefined
        ? Math.max(0, Number(body.miningRewardAmount) || 0)
        : Number(current.mining_reward_amount || 0);
    const durationDays =
      body.miningDurationDays !== undefined
        ? Math.max(1, Math.min(365, Math.floor(Number(body.miningDurationDays) || 30)))
        : Number(current.mining_duration_days || 30);
    const maxReward =
      body.miningMaxRewardPerUser !== undefined
        ? Math.max(0, Number(body.miningMaxRewardPerUser) || 0)
        : Number(current.mining_max_reward_per_user || 0);
    const miningPaused =
      body.miningPaused !== undefined ? (body.miningPaused ? 1 : 0) : Number(current.mining_paused || 0);

    await env.DB.prepare(
      `UPDATE protocol_settings
       SET mining_pool_allocation = ?,
           mining_reward_amount = ?,
           mining_duration_days = ?,
           mining_max_reward_per_user = ?,
           mining_paused = ?,
           mining_rates_json = ?,
           updated_at = ?,
           updated_by_user_id = ?
       WHERE id = 'global'`,
    )
      .bind(
        poolAllocation,
        rewardAmount,
        durationDays,
        maxReward,
        miningPaused,
        nextRatesJson,
        nowIso,
        auth.user.id,
      )
      .run();

    if (body.miningRewardAmount !== undefined) {
      await env.DB.prepare(
        `UPDATE nft_mining_sessions SET reward_amount = ?, updated_at = ? WHERE status IN ('ACTIVE', 'PAUSED')`,
      )
        .bind(rewardAmount, nowIso)
        .run();
    }

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'NFT_MINING_SETTINGS_UPDATED',
      targetType: 'protocol_settings',
      targetId: 'global',
      summary: `Updated NFT mining settings (pool=${poolAllocation}, reward=${rewardAmount}, duration=${durationDays}d, paused=${Boolean(miningPaused)}).`,
    });

    return jsonResponse({ ok: true });
  }

  // POST /api/admin/nft-mining/accrue (runs 24h accrual by NFT level rates)
  if (path === '/api/admin/nft-mining/accrue' && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'finance_admin'])) {
      return errorResponse('Super Admin or Finance Admin role required.', 403);
    }
    const settings = await getProtocolSettings(env);
    if (settings.mining_paused) {
      return errorResponse('NFT Mining is currently paused in Protocol Settings.', 409);
    }
    const rates = JSON.parse(settings.mining_rates_json || '{}') as Record<string, number>;
    const usersRes = await env.DB.prepare(
      `SELECT * FROM users WHERE duo_status = 'ACTIVE' AND account_status = 'ACTIVE'`,
    ).all<DbUserRow>();

    const nowIso = new Date().toISOString();
    let accruedUsers = 0;
    let unlockedUsers = 0;
    let totalTokensAccrued = 0;
    let skippedUnconfigured = 0;

    for (const u of usersRes.results) {
      const targetLevel = Math.max(1, Math.floor(Math.sqrt(Math.max(0, u.direct_partners_count) + 1)));
      if (targetLevel > u.nft_level) {
        await env.DB.prepare(`UPDATE users SET nft_level = ?, updated_at = ? WHERE id = ?`)
          .bind(targetLevel, nowIso, u.id)
          .run();
        unlockedUsers += 1;
      }
      const rate = rates[String(targetLevel)];
      if (!Number.isFinite(rate) || rate <= 0) {
        skippedUnconfigured += 1;
        continue;
      }
      await env.DB.prepare(
        `UPDATE users SET mining_token_balance = mining_token_balance + ?, last_mining_accrual_at = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(rate, nowIso, nowIso, u.id)
        .run();

      await env.DB.prepare(
        `INSERT INTO transactions (
          id, tx_code, user_id, member_id, type, amount, token_symbol, status,
          tx_hash, wallet_address, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'MINING_ACCRUAL', ?, ?, 'COMPLETED', '', ?, ?, ?, ?)`,
      )
        .bind(
          randomUuid(),
          `MIN-${u.member_id}-${Date.now().toString(36)}`,
          u.id,
          u.member_id,
          rate,
          settings.roxen_symbol || 'ROXEN',
          u.wallet_address,
          `24h NFT Level ${targetLevel} accrual`,
          nowIso,
          nowIso,
        )
        .run();

      accruedUsers += 1;
      totalTokensAccrued += rate;
    }

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'MINING_ACCRUAL_RUN',
      targetType: 'nft_mining',
      targetId: 'cycle',
      summary: `Accrued ${totalTokensAccrued} ${settings.roxen_symbol} across ${accruedUsers} user(s).`,
    });

    return jsonResponse({ accruedUsers, unlockedUsers, totalTokensAccrued, skippedUnconfigured });
  }

  // GET /api/admin/users
  if (path === '/api/admin/users' && method === 'GET') {
    const res = await env.DB.prepare(`SELECT * FROM users ORDER BY member_id ASC LIMIT 500`).all<DbUserRow>();
    return jsonResponse({ users: res.results.map(serializeUser) });
  }

  // POST /api/admin/users/:id/status
  const userStatusMatch = /^\/api\/admin\/users\/([^/]+)\/status$/.exec(path);
  if (userStatusMatch && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'moderator'])) {
      return errorResponse('Super Admin or Moderator role required.', 403);
    }
    const targetId = decodeURIComponent(userStatusMatch[1]);
    if (targetId === auth.user.id) {
      return errorResponse('You cannot suspend your own administrator account.', 400);
    }
    const target = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
      .bind(targetId)
      .first<DbUserRow>();
    if (!target) return errorResponse('Target user not found.', 404);
    const body = await parseJsonBody<{ reason?: string }>(request);
    const nextStatus = target.account_status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`UPDATE users SET account_status = ?, updated_at = ? WHERE id = ?`)
      .bind(nextStatus, nowIso, target.id)
      .run();

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'USER_STATUS_CHANGED',
      targetType: 'users',
      targetId: target.id,
      summary: `Changed Member #${target.member_id} status to ${nextStatus}: ${String(body.reason || 'Administrative review')}`,
    });

    return jsonResponse({ status: nextStatus });
  }

  // GET /api/admin/duo
  if (path === '/api/admin/duo' && method === 'GET') {
    const activations = await env.DB.prepare(
      `SELECT * FROM duo_activations ORDER BY created_at DESC LIMIT 300`,
    ).all<Record<string, unknown>>();
    const distributions = await env.DB.prepare(
      `SELECT * FROM duo_distributions ORDER BY created_at DESC LIMIT 500`,
    ).all<Record<string, unknown>>();
    return jsonResponse({
      duos: activations.results,
      distributions: distributions.results,
    });
  }

  // POST /api/admin/duo/:id/reconcile
  const duoRecMatch = /^\/api\/admin\/duo\/([^/]+)\/reconcile$/.exec(path);
  if (duoRecMatch && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'finance_admin'])) {
      return errorResponse('Super Admin or Finance Admin role required.', 403);
    }
    const activationId = decodeURIComponent(duoRecMatch[1]);
    const act = await env.DB.prepare(`SELECT * FROM duo_activations WHERE id = ? LIMIT 1`)
      .bind(activationId)
      .first<{ id: string; user_id: string; activation_ref: string; boc_hash: string; status: string }>();
    if (!act) return errorResponse('DUO activation record not found.', 404);
    if (act.status === 'VERIFIED') {
      return jsonResponse({ status: 'ACTIVE', message: 'Already verified on-chain.' });
    }
    const targetUser = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
      .bind(act.user_id)
      .first<DbUserRow>();
    if (!targetUser) return errorResponse('User not found.', 404);
    const settings = await getProtocolSettings(env);
    const result = await verifyAndProcessDuoRecord({
      env,
      user: targetUser,
      settings,
      activationId: act.id,
      activationRef: act.activation_ref,
    });
    return jsonResponse(result);
  }

  // GET /api/admin/tasks & POST /api/admin/tasks
  if (path === '/api/admin/tasks' && method === 'GET') {
    const tasks = await env.DB.prepare(`SELECT * FROM tasks ORDER BY created_at DESC LIMIT 100`).all();
    const submissions = await env.DB.prepare(
      `SELECT s.*, t.title AS task_title, u.display_name, u.telegram_username
       FROM task_submissions s
       JOIN tasks t ON t.id = s.task_id
       JOIN users u ON u.id = s.user_id
       ORDER BY s.created_at DESC
       LIMIT 300`,
    ).all();
    return jsonResponse({ tasks: tasks.results, submissions: submissions.results });
  }

  if (path === '/api/admin/tasks' && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'moderator'])) {
      return errorResponse('Super Admin or Moderator role required.', 403);
    }
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const title = String(body.title || '').trim().slice(0, 120);
    if (!title) return errorResponse('Task title is required.', 400);
    const rewardRoxen = Math.max(0, Number(body.rewardRoxen ?? 0) || 0);
    const maxCompletions = Math.max(0, Math.floor(Number(body.maxCompletions ?? 0) || 0));
    const taskType = ['telegram_join', 'link_visit', 'social', 'custom'].includes(String(body.taskType))
      ? String(body.taskType)
      : 'link_visit';
    const actionUrl = String(body.actionUrl || '').trim().slice(0, 400);
    if (actionUrl && !/^https:\/\//i.test(actionUrl)) {
      return errorResponse('Task action URL must start with https://', 400);
    }
    const nowIso = new Date().toISOString();
    const id = randomUuid();
    await env.DB.prepare(
      `INSERT INTO tasks (
        id, title, description, task_type, action_url, reward_roxen, max_completions,
        current_completions, requires_duo, status, created_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        title,
        String(body.description || '').trim().slice(0, 400),
        taskType,
        actionUrl,
        rewardRoxen,
        maxCompletions,
        body.requiresDuo ? 1 : 0,
        body.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE',
        auth.user.id,
        nowIso,
        nowIso,
      )
      .run();

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'TASK_CREATED',
      targetType: 'tasks',
      targetId: id,
      summary: `Created task "${title}" (${rewardRoxen} ROXEN reward).`,
    });

    return jsonResponse({ id }, 201);
  }

  const taskPatchMatch = /^\/api\/admin\/tasks\/([^/]+)$/.exec(path);
  if (taskPatchMatch && method === 'PATCH') {
    if (!hasAdminRole(auth, ['super_admin', 'moderator'])) {
      return errorResponse('Super Admin or Moderator role required.', 403);
    }
    const taskId = decodeURIComponent(taskPatchMatch[1]);
    const body = await parseJsonBody<{ status?: string }>(request);
    const nextStatus = ['ACTIVE', 'PAUSED', 'ENDED'].includes(String(body.status))
      ? String(body.status)
      : 'PAUSED';
    await env.DB.prepare(`UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?`)
      .bind(nextStatus, new Date().toISOString(), taskId)
      .run();
    return jsonResponse({ ok: true, status: nextStatus });
  }

  const subReviewMatch = /^\/api\/admin\/tasks\/submissions\/([^/]+)\/review$/.exec(path);
  if (subReviewMatch && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'moderator'])) {
      return errorResponse('Super Admin or Moderator role required.', 403);
    }
    const submissionId = decodeURIComponent(subReviewMatch[1]);
    const body = await parseJsonBody<{ decision?: string; reviewNotes?: string }>(request);
    const decision = body.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';

    const sub = await env.DB.prepare(`SELECT * FROM task_submissions WHERE id = ? LIMIT 1`)
      .bind(submissionId)
      .first<{
        id: string;
        task_id: string;
        user_id: string;
        member_id: number;
        status: string;
        reward_roxen: number;
      }>();
    if (!sub) return errorResponse('Task submission not found.', 404);
    if (sub.status !== 'PENDING') {
      return errorResponse(`Submission already reviewed (${sub.status}).`, 409);
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE task_submissions
       SET status = ?, reviewed_by_user_id = ?, review_notes = ?, updated_at = ?
       WHERE id = ? AND status = 'PENDING'`,
    )
      .bind(decision, auth.user.id, String(body.reviewNotes || '').slice(0, 300), nowIso, sub.id)
      .run();

    if (decision === 'APPROVED') {
      const settings = await getProtocolSettings(env);
      const roxenSymbol = settings.roxen_symbol || 'ROXEN';
      await env.DB.prepare(
        `UPDATE users
         SET task_roxen_balance = task_roxen_balance + ?,
             mining_token_balance = mining_token_balance + ?,
             updated_at = ?
         WHERE id = ?`,
      )
        .bind(sub.reward_roxen, sub.reward_roxen, nowIso, sub.user_id)
        .run();

      await env.DB.prepare(
        `UPDATE tasks SET current_completions = current_completions + 1, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, sub.task_id)
        .run();

      await env.DB.prepare(
        `INSERT OR IGNORE INTO transactions (
          id, tx_code, user_id, member_id, type, amount, token_symbol, status,
          tx_hash, wallet_address, notes, idempotency_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'TASK_REWARD', ?, ?, 'COMPLETED', '', '', ?, ?, ?, ?)`,
      )
        .bind(
          randomUuid(),
          `TSK-${sub.member_id}-${Date.now().toString(36)}`,
          sub.user_id,
          sub.member_id,
          sub.reward_roxen,
          roxenSymbol,
          `Approved task submission reward`,
          `task_sub:${sub.id}`,
          nowIso,
          nowIso,
        )
        .run();
    }

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: `TASK_SUBMISSION_${decision}`,
      targetType: 'task_submissions',
      targetId: sub.id,
      summary: `${decision} task submission for Member #${sub.member_id} (${sub.reward_roxen} ROXEN).`,
    });

    return jsonResponse({ ok: true, status: decision });
  }

  // Transactions & Audit Logs
  if (path === '/api/admin/transactions' && method === 'GET') {
    const res = await env.DB.prepare(
      `SELECT * FROM transactions ORDER BY created_at DESC LIMIT 500`,
    ).all();
    return jsonResponse({ transactions: res.results });
  }

  if (path === '/api/admin/audit-logs' && method === 'GET') {
    const res = await env.DB.prepare(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 300`,
    ).all();
    return jsonResponse({ logs: res.results });
  }

  // Admin Roles Management
  if (path === '/api/admin/roles' && method === 'GET') {
    await ensureAdminCredentialsTable(env.DB);
    const res = await env.DB.prepare(
      `SELECT r.*, u.member_id, u.display_name, u.wallet_address, c.email AS admin_email
       FROM admin_roles r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN admin_credentials c ON c.user_id = r.user_id
       ORDER BY r.created_at ASC`,
    ).all();
    return jsonResponse({ admins: res.results });
  }

  if (path === '/api/admin/roles' && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin'])) {
      return errorResponse('Only Super Admin can grant administrator roles.', 403);
    }
    const body = await parseJsonBody<{
      memberId?: number;
      walletAddress?: string;
      telegramId?: string;
      email?: string;
      password?: string;
      displayName?: string;
      role?: string;
    }>(request);
    const validRoles: AdminPermissionRole[] = ['super_admin', 'finance_admin', 'moderator', 'auditor'];
    const targetRole = validRoles.includes(body.role as AdminPermissionRole)
      ? (body.role as AdminPermissionRole)
      : 'moderator';

    await ensureAdminCredentialsTable(env.DB);

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const walletInput = String(body.walletAddress || '').trim();
    const telegramIdInput = String(body.telegramId || '').trim().replace(/^@+/, '');
    const nowIso = new Date().toISOString();

    let targetUser: DbUserRow | null = null;

    if (body.memberId && Number.isInteger(Number(body.memberId))) {
      targetUser = await env.DB.prepare(`SELECT * FROM users WHERE member_id = ? LIMIT 1`)
        .bind(Number(body.memberId))
        .first<DbUserRow>();
    } else if (telegramIdInput) {
      if (!/^[0-9]{3,20}$/.test(telegramIdInput)) {
        return errorResponse('Telegram ID must be numeric (3 to 20 digits).', 400);
      }
      targetUser = await env.DB.prepare(`SELECT * FROM users WHERE telegram_id = ? LIMIT 1`)
        .bind(telegramIdInput)
        .first<DbUserRow>();
    } else if (walletInput) {
      if (!isValidTonAddressServer(walletInput)) {
        return errorResponse('Invalid TON wallet address.', 400);
      }
      const normWallet = normalizeTonAddress(walletInput);
      targetUser = await env.DB.prepare(`SELECT * FROM users WHERE wallet_normalized = ? LIMIT 1`)
        .bind(normWallet)
        .first<DbUserRow>();
    } else if (email) {
      if (!ADMIN_EMAIL_REGEX.test(email)) {
        return errorResponse('Valid email address is required.', 400);
      }
      const credMatch = await env.DB.prepare(
        `SELECT user_id FROM admin_credentials WHERE email = ? LIMIT 1`,
      )
        .bind(email)
        .first<{ user_id: string }>();
      if (credMatch) {
        targetUser = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
          .bind(credMatch.user_id)
          .first<DbUserRow>();
      }
    }

    if (!targetUser && (email || telegramIdInput)) {
      if (email && !telegramIdInput && (password.length < 8 || password.length > 128)) {
        return errorResponse(
          'Password (8-128 chars) is required when creating a new email administrator.',
          400,
        );
      }
      const userId = randomUuid();
      const memberId = await allocateNextMemberId(env.DB);
      const defaultUsername = `User${memberId}`;
      const displayName = String(body.displayName || '').trim().slice(0, 40) || defaultUsername;
      const accountIdentifier = telegramIdInput || `email:${email}`;

      await env.DB.prepare(
        `INSERT INTO users (
          id, member_id, telegram_id, telegram_username, telegram_first_name, telegram_last_name,
          telegram_photo_url, display_name, default_username, avatar_url, created_at, updated_at
        ) VALUES (?, ?, ?, '', ?, '', '', ?, ?, '', ?, ?)`,
      )
        .bind(
          userId,
          memberId,
          accountIdentifier,
          displayName,
          displayName,
          defaultUsername,
          nowIso,
          nowIso,
        )
        .run();

      targetUser = await env.DB.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
        .bind(userId)
        .first<DbUserRow>();
    }

    if (!targetUser) {
      return errorResponse(
        'Target user not found. Provide Member ID, Telegram ID, TON Wallet, or Email + Password.',
        404,
      );
    }

    if (email) {
      if (!ADMIN_EMAIL_REGEX.test(email)) {
        return errorResponse('Valid email address is required.', 400);
      }
      const existingOwner = await env.DB.prepare(
        `SELECT user_id FROM admin_credentials WHERE email = ? LIMIT 1`,
      )
        .bind(email)
        .first<{ user_id: string }>();
      if (existingOwner && existingOwner.user_id !== targetUser.id) {
        return errorResponse('That email is already linked to another administrator.', 409);
      }
      if (password) {
        if (password.length < 8 || password.length > 128) {
          return errorResponse('Password must be between 8 and 128 characters.', 400);
        }
        const { hash: hashHex, salt: saltHex } = await hashPasswordPbkdf2(password);
        await env.DB.prepare(
          `INSERT INTO admin_credentials (user_id, email, password_hash, password_salt, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             email = excluded.email,
             password_hash = excluded.password_hash,
             password_salt = excluded.password_salt,
             updated_at = excluded.updated_at`,
        )
          .bind(targetUser.id, email, hashHex, saltHex, nowIso, nowIso)
          .run();
      } else if (!existingOwner) {
        return errorResponse(
          'Password (8-128 chars) is required when assigning an email login to this administrator.',
          400,
        );
      }
    }

    await env.DB.prepare(
      `INSERT INTO admin_roles (id, user_id, telegram_id, role, granted_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, updated_at = excluded.updated_at`,
    )
      .bind(
        randomUuid(),
        targetUser.id,
        targetUser.telegram_id,
        targetRole,
        auth.user.id,
        nowIso,
        nowIso,
      )
      .run();

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'ADMIN_ROLE_GRANTED',
      targetType: 'admin_roles',
      targetId: targetUser.id,
      summary: `Granted ${targetRole} role to Member #${targetUser.member_id}${email ? ` (${email})` : ''}.`,
    });

    return jsonResponse({ ok: true });
  }

  const delRoleMatch = /^\/api\/admin\/roles\/([^/]+)$/.exec(path);
  if (delRoleMatch && method === 'DELETE') {
    if (!hasAdminRole(auth, ['super_admin'])) {
      return errorResponse('Only Super Admin can revoke administrator roles.', 403);
    }
    const targetUserId = decodeURIComponent(delRoleMatch[1]);
    if (targetUserId === auth.user.id) {
      return errorResponse('You cannot revoke your own Super Admin access.', 400);
    }
    await env.DB.prepare(`DELETE FROM admin_roles WHERE user_id = ?`).bind(targetUserId).run();
    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'ADMIN_ROLE_REVOKED',
      targetType: 'admin_roles',
      targetId: targetUserId,
      summary: `Revoked administrator role for user ${targetUserId}.`,
    });
    return jsonResponse({ ok: true });
  }

  // Airdrop Campaigns & 30-Day Proportional Rewards
  if (path === '/api/admin/campaigns' && method === 'GET') {
    const res = await env.DB.prepare(`SELECT * FROM airdrop_campaigns ORDER BY created_at DESC LIMIT 100`).all();
    return jsonResponse({ campaigns: res.results });
  }

  if (path === '/api/admin/campaigns' && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'moderator', 'finance_admin'])) {
      return errorResponse('Insufficient permissions to manage campaigns.', 403);
    }
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const title = String(body.title || '').trim().slice(0, 100);
    if (!title) return errorResponse('Campaign title is required.', 400);
    const nowIso = new Date().toISOString();
    const id = randomUuid();
    const code = String(body.campaignId || `CMP-${Date.now().toString(36)}`).slice(0, 60);

    await env.DB.prepare(
      `INSERT INTO airdrop_campaigns (
        id, campaign_code, title, token_symbol, allocation_per_referral, min_direct_referrals,
        require_duo_active, start_date, end_date, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(campaign_code) DO UPDATE SET
        title = excluded.title,
        token_symbol = excluded.token_symbol,
        allocation_per_referral = excluded.allocation_per_referral,
        min_direct_referrals = excluded.min_direct_referrals,
        require_duo_active = excluded.require_duo_active,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        status = excluded.status,
        notes = excluded.notes,
        updated_at = excluded.updated_at`,
    )
      .bind(
        id,
        code,
        title,
        String(body.tokenSymbol || '').trim().slice(0, 20),
        body.allocationPerReferral === null || body.allocationPerReferral === undefined
          ? null
          : Number(body.allocationPerReferral),
        Math.max(0, Math.floor(Number(body.minDirectReferrals || 0))),
        body.requireDuoActive ? 1 : 0,
        String(body.startDate || '').slice(0, 20),
        String(body.endDate || '').slice(0, 20),
        ['DRAFT', 'ACTIVE', 'ENDED'].includes(String(body.status)) ? String(body.status) : 'DRAFT',
        String(body.notes || '').slice(0, 400),
        nowIso,
        nowIso,
      )
      .run();

    return jsonResponse({ campaignId: code });
  }

  const syncCampMatch = /^\/api\/admin\/campaigns\/([^/]+)\/sync$/.exec(path);
  if (syncCampMatch && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'finance_admin', 'moderator'])) {
      return errorResponse('Insufficient permissions.', 403);
    }
    const code = decodeURIComponent(syncCampMatch[1]);
    const cmp = await env.DB.prepare(`SELECT * FROM airdrop_campaigns WHERE campaign_code = ? LIMIT 1`)
      .bind(code)
      .first<{
        allocation_per_referral: number | null;
        min_direct_referrals: number;
        require_duo_active: number;
      }>();
    if (!cmp) return errorResponse('Campaign not found.', 404);
    const perRef = Number(cmp.allocation_per_referral || 0);
    const users = await env.DB.prepare(`SELECT id, direct_partners_count, duo_status FROM users`).all<{
      id: string;
      direct_partners_count: number;
      duo_status: string;
    }>();
    let updatedCount = 0;
    const nowIso = new Date().toISOString();
    for (const u of users.results) {
      const ok =
        u.direct_partners_count >= cmp.min_direct_referrals &&
        (!cmp.require_duo_active || u.duo_status === 'ACTIVE');
      if (ok && perRef > 0) {
        const eligible = u.direct_partners_count * perRef;
        await env.DB.prepare(`UPDATE users SET airdrop_eligible_balance = ?, updated_at = ? WHERE id = ?`)
          .bind(eligible, nowIso, u.id)
          .run();
        updatedCount += 1;
      }
    }
    return jsonResponse({ updatedCount });
  }

  if (path === '/api/admin/rewards' && method === 'GET') {
    const periods = await env.DB.prepare(
      `SELECT * FROM reward_periods ORDER BY created_at DESC LIMIT 100`,
    ).all();
    return jsonResponse({ periods: periods.results });
  }

  if (path === '/api/admin/rewards/periods' && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'finance_admin'])) {
      return errorResponse('Super Admin or Finance Admin role required.', 403);
    }
    const body = await parseJsonBody<{
      label?: string;
      startDate?: string;
      endDate?: string;
      availableDistributionAmount?: number;
    }>(request);
    const label = String(body.label || '').trim().slice(0, 80);
    const amount = Number(body.availableDistributionAmount || 0);
    const settings = await getProtocolSettings(env);
    if (!label || !Number.isFinite(amount) || amount <= 0) {
      return errorResponse('Valid period label and positive GRAM distribution amount required.', 400);
    }
    if (amount > settings.available_pool_balance) {
      return errorResponse('Distribution amount cannot exceed verified Available Pool Balance.', 400);
    }

    const users = await env.DB.prepare(
      `SELECT id, member_id, display_name, mining_token_balance FROM users WHERE mining_token_balance > 0 AND account_status = 'ACTIVE'`,
    ).all<{ id: string; member_id: number; display_name: string; mining_token_balance: number }>();
    const totalMining = users.results.reduce((s, u) => s + Number(u.mining_token_balance || 0), 0);
    if (totalMining <= 0) {
      return errorResponse('No users currently have positive mined ROXEN balance.', 400);
    }

    const periodId = randomUuid();
    const periodCode = `PER-${Date.now().toString(36).toUpperCase()}`;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO reward_periods (
        id, period_code, label, start_date, end_date, available_distribution_amount,
        total_eligible_mining_tokens, participating_users_count, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CALCULATED', ?, ?)`,
    )
      .bind(
        periodId,
        periodCode,
        label,
        String(body.startDate || '').slice(0, 20),
        String(body.endDate || '').slice(0, 20),
        amount,
        totalMining,
        users.results.length,
        nowIso,
        nowIso,
      )
      .run();

    for (const u of users.results) {
      const share = Math.floor(((u.mining_token_balance / totalMining) * amount) * 1_000_000) / 1_000_000;
      await env.DB.prepare(
        `INSERT INTO reward_payouts (
          id, payout_code, period_id, period_code, period_label, user_id, member_id, display_name,
          eligible_mining_tokens, total_pool_mining_tokens, available_gram_pool,
          calculated_gram_reward, status, tx_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CALCULATED', '', ?, ?)`,
      )
        .bind(
          randomUuid(),
          `PAY-${u.member_id}-${Date.now().toString(36)}`,
          periodId,
          periodCode,
          label,
          u.id,
          u.member_id,
          u.display_name,
          u.mining_token_balance,
          totalMining,
          amount,
          share,
          nowIso,
          nowIso,
        )
        .run();
    }

    return jsonResponse({ periodId: periodCode, payoutsCount: users.results.length, totalMiningTokens: totalMining });
  }

  const payoutsMatch = /^\/api\/admin\/rewards\/periods\/([^/]+)\/payouts$/.exec(path);
  if (payoutsMatch && method === 'GET') {
    const code = decodeURIComponent(payoutsMatch[1]);
    const res = await env.DB.prepare(
      `SELECT * FROM reward_payouts WHERE period_code = ? ORDER BY calculated_gram_reward DESC LIMIT 500`,
    )
      .bind(code)
      .all();
    return jsonResponse({ payouts: res.results });
  }

  const distMatch = /^\/api\/admin\/rewards\/periods\/([^/]+)\/distribute$/.exec(path);
  if (distMatch && method === 'POST') {
    if (!hasAdminRole(auth, ['super_admin', 'finance_admin'])) {
      return errorResponse('Super Admin or Finance Admin role required.', 403);
    }
    const code = decodeURIComponent(distMatch[1]);
    const body = await parseJsonBody<{ txHash?: string }>(request);
    const period = await env.DB.prepare(`SELECT * FROM reward_periods WHERE period_code = ? LIMIT 1`)
      .bind(code)
      .first<{ id: string; available_distribution_amount: number; status: string }>();
    if (!period) return errorResponse('Reward period not found.', 404);
    if (period.status === 'DISTRIBUTED') {
      return errorResponse('Period already distributed and locked.', 409);
    }
    const nowIso = new Date().toISOString();
    const txHash = String(body.txHash || '').trim();
    await env.DB.prepare(
      `UPDATE reward_periods SET status = 'DISTRIBUTED', approved_by_user_id = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(auth.user.id, nowIso, period.id)
      .run();
    await env.DB.prepare(
      `UPDATE reward_payouts SET status = 'PAID', tx_hash = ?, updated_at = ? WHERE period_id = ?`,
    )
      .bind(txHash, nowIso, period.id)
      .run();
    await env.DB.prepare(
      `UPDATE protocol_settings
       SET available_pool_balance = MAX(0, available_pool_balance - ?),
           total_gram_distributed = total_gram_distributed + ?,
           updated_at = ?
       WHERE id = 'global'`,
    )
      .bind(period.available_distribution_amount, period.available_distribution_amount, nowIso)
      .run();

    await writeAuditLog(env.DB, {
      actorUserId: auth.user.id,
      actorLabel: `Member #${auth.user.member_id}`,
      actorRole: auth.adminRole,
      action: 'REWARD_PERIOD_DISTRIBUTED',
      targetType: 'reward_periods',
      targetId: code,
      summary: `Distributed ${period.available_distribution_amount} GRAM for period ${code}.`,
    });
    return jsonResponse({ ok: true });
  }

  return null;
}
