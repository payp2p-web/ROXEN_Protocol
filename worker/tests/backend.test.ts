import { createHmac, generateKeyPairSync, sign as ed25519Sign } from 'node:crypto';
import { Address } from '@ton/core';
// @ts-expect-error Bun test runner built-in module
import { describe, expect, it } from 'bun:test';
import { handleApiRequest } from '../app';
import { finalizeVerifiedDuoActivation } from '../lib/duoService';
import { computeMiningCountdown } from '../lib/mining';
import { validateSafeHttpsRpcUrl } from '../lib/tonVerify';
import { createLocalD1Database, LocalSqliteD1 } from '../localD1';
import type { DbProtocolSettingsRow, DbUserRow, WorkerEnv } from '../types';

const TEST_SESSION_SECRET = 'test_session_secret_for_roxen_d1_suite_32chars';
const TEST_BOOTSTRAP_SECRET = 'test_bootstrap_secret_998877';
const TEST_BOT_TOKEN = '123456789:TEST_TELEGRAM_BOT_TOKEN_FOR_ROXEN';
const TEST_WEBHOOK_SECRET = 'test_webhook_secret_token_abc';

function buildSignedTelegramInitData(params: {
  botToken: string;
  user: {
    id: number;
    first_name?: string;
    last_name?: string;
    username?: string;
  };
  authDate?: number;
  startParam?: string;
}) {
  const authDate = params.authDate ?? Math.floor(Date.now() / 1000);
  const search = new URLSearchParams();
  search.set('auth_date', String(authDate));
  if (params.startParam) {
    search.set('start_param', params.startParam);
  }
  search.set('user', JSON.stringify(params.user));

  const pairs: string[] = [];
  search.forEach((value, key) => {
    pairs.push(`${key}=${value}`);
  });
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(params.botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  search.set('hash', hash);
  return search.toString();
}

async function buildSignedTonProof(params: {
  rawAddress: string;
  nonce: string;
  domain?: string;
  timestamp?: number;
}) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const rawPubKey = spkiDer.subarray(spkiDer.length - 32);

  const addr = Address.parse(params.rawAddress);
  const domain = params.domain || 'roxen-protocol.pages.dev';
  const timestamp = params.timestamp ?? Math.floor(Date.now() / 1000);

  const enc = new TextEncoder();
  const prefix = enc.encode('ton-proof-item-v2/');
  const domainBytes = enc.encode(domain);
  const payloadBytes = enc.encode(params.nonce);

  const msg = new Uint8Array(
    prefix.length + 4 + 32 + 4 + domainBytes.length + 8 + payloadBytes.length,
  );
  const view = new DataView(msg.buffer);
  let offset = 0;
  msg.set(prefix, offset);
  offset += prefix.length;
  view.setInt32(offset, addr.workChain, false);
  offset += 4;
  msg.set(addr.hash, offset);
  offset += 32;
  view.setUint32(offset, domainBytes.length, true);
  offset += 4;
  msg.set(domainBytes, offset);
  offset += domainBytes.length;
  view.setBigUint64(offset, BigInt(timestamp), true);
  offset += 8;
  msg.set(payloadBytes, offset);

  const msgHash = new Uint8Array(await crypto.subtle.digest('SHA-256', msg));
  const tc = enc.encode('ton-connect');
  const fullMsg = new Uint8Array(2 + tc.length + msgHash.length);
  fullMsg[0] = 0xff;
  fullMsg[1] = 0xff;
  fullMsg.set(tc, 2);
  fullMsg.set(msgHash, 2 + tc.length);

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', fullMsg));
  const signature = ed25519Sign(null, Buffer.from(digest), privateKey);

  return {
    publicKeyHex: Buffer.from(rawPubKey).toString('hex'),
    tonProof: {
      timestamp,
      domain: { lengthBytes: domainBytes.length, value: domain },
      signature: signature.toString('base64'),
      payload: params.nonce,
    },
  };
}

async function createTestEnv(withTelegram = false): Promise<WorkerEnv> {
  const DB = await createLocalD1Database(':memory:');
  return {
    DB,
    APP_URL: 'https://roxen-protocol.pages.dev',
    ADMIN_URL: 'https://roxen-admin.pages.dev',
    SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_BOOTSTRAP_SECRET: TEST_BOOTSTRAP_SECRET,
    ...(withTelegram
      ? {
          TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
          TELEGRAM_BOT_USERNAME: 'RoxenTestBot',
          TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        }
      : {}),
  };
}

async function callApi(
  env: WorkerEnv,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    origin?: string;
    extraHeaders?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.extraHeaders || {}) };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.origin) {
    headers.Origin = options.origin;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const req = new Request(`https://roxen-protocol.pages.dev${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res = await handleApiRequest(req, env);
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json, headers: res.headers };
}

async function loginWalletUser(
  env: WorkerEnv,
  rawAddress: string,
  opts: { referralMemberId?: number | null; displayName?: string; domain?: string } = {},
) {
  const nonceRes = await callApi(env, '/api/auth/wallet/nonce', { method: 'POST' });
  expect(nonceRes.status).toBe(200);
  const nonce = String(nonceRes.json.nonce);
  const proof = await buildSignedTonProof({
    rawAddress,
    nonce,
    domain: opts.domain,
  });
  const res = await callApi(env, '/api/auth/wallet/verify', {
    method: 'POST',
    body: {
      rawAddress,
      friendlyAddress: Address.parse(rawAddress).toString({ bounceable: false, urlSafe: true }),
      publicKey: proof.publicKeyHex,
      chainId: '-239',
      tonProof: proof.tonProof,
      referralMemberId: opts.referralMemberId ?? null,
      displayName: opts.displayName,
    },
  });
  return { res, nonce, proof };
}

describe('ROXEN Web3 Cloudflare D1 Backend & Cryptography', () => {
  it('initializes schema and serves health + public settings in hybrid_telegram_and_web3 mode', async () => {
    const env = await createTestEnv(true);
    const health = await callApi(env, '/api/health');
    expect(health.status).toBe(200);
    expect(health.json.ok).toBe(true);
    expect(health.json.database).toBe('cloudflare-d1');
    expect(health.json.schemaVersion).toBe('0003_telegram_and_schema_parity');
    expect(health.json.authMode).toBe('hybrid_telegram_and_web3');
    expect(health.json.telegramBotConfigured).toBe(true);
    expect(Array.isArray(health.json.migrationsApplied)).toBe(true);

    const pub = await callApi(env, '/api/public/settings');
    expect(pub.status).toBe(200);
    const cfg = pub.json.platformConfig as Record<string, unknown>;
    expect(cfg.xrockSymbol).toBe('GRAM');
    expect(cfg.duoActivationPrice).toBe(0.25);
    expect(cfg.telegramBotUsername).toBe('RoxenTestBot');
  });

  it('verifies TON ton_proof Ed25519 signatures, rejects tampered signatures, and blocks nonce replay', async () => {
    const env = await createTestEnv();
    const rawAddr = `0:${'12'.repeat(32)}`;

    const nonceRes = await callApi(env, '/api/auth/wallet/nonce', { method: 'POST' });
    expect(nonceRes.status).toBe(200);
    const nonce = String(nonceRes.json.nonce);
    const proof = await buildSignedTonProof({ rawAddress: rawAddr, nonce });

    // Tampered signature must fail with 401
    const badRes = await callApi(env, '/api/auth/wallet/verify', {
      method: 'POST',
      body: {
        rawAddress: rawAddr,
        friendlyAddress: Address.parse(rawAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof.publicKeyHex,
        chainId: '-239',
        tonProof: {
          ...proof.tonProof,
          signature: Buffer.from(new Uint8Array(64).fill(7)).toString('base64'),
        },
      },
    });
    expect(badRes.status).toBe(401);

    // Valid signature succeeds and issues memberId=1
    const okRes = await callApi(env, '/api/auth/wallet/verify', {
      method: 'POST',
      body: {
        rawAddress: rawAddr,
        friendlyAddress: Address.parse(rawAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof.publicKeyHex,
        chainId: '-239',
        tonProof: proof.tonProof,
        displayName: 'Alice Web3',
      },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.json.isNewAccount).toBe(true);
    const profile = okRes.json.profile as Record<string, unknown>;
    expect(profile.userId).toBe(1);
    expect(profile.displayName).toBe('Alice Web3');

    // Replaying the same nonce must fail with 400
    const replayRes = await callApi(env, '/api/auth/wallet/verify', {
      method: 'POST',
      body: {
        rawAddress: rawAddr,
        friendlyAddress: Address.parse(rawAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof.publicKeyHex,
        chainId: '-239',
        tonProof: proof.tonProof,
      },
    });
    expect(replayRes.status).toBe(400);
  });

  it('assigns permanent sequential member_ids, builds 2-level web referral trees, and blocks immutable field spoofing', async () => {
    const env = await createTestEnv();
    const addr1 = `0:${'a1'.repeat(32)}`;
    const addr2 = `0:${'a2'.repeat(32)}`;
    const addr3 = `0:${'a3'.repeat(32)}`;

    const u1Login = await loginWalletUser(env, addr1, { displayName: 'Root' });
    expect(u1Login.res.status).toBe(200);
    expect((u1Login.res.json.profile as Record<string, unknown>).userId).toBe(1);

    // Returning login keeps same member_id=1
    const u1Again = await loginWalletUser(env, addr1);
    expect(u1Again.res.status).toBe(200);
    expect(u1Again.res.json.isNewAccount).toBe(false);
    expect((u1Again.res.json.profile as Record<string, unknown>).userId).toBe(1);

    // Referral link uses website origin + ?ref=<memberId>
    const refRes = await callApi(env, '/api/referrals', {
      token: String(u1Login.res.json.token),
    });
    expect(refRes.status).toBe(200);
    expect(refRes.json.referralLink).toBe('https://roxen-protocol.pages.dev/?ref=1');

    // User 2 via referral #1
    const u2Login = await loginWalletUser(env, addr2, {
      referralMemberId: 1,
      displayName: 'Bob',
    });
    const u2 = u2Login.res.json.profile as Record<string, unknown>;
    expect(u2.userId).toBe(2);
    expect(u2.referredByUserId).toBe(1);

    // User 3 via referral #2
    const u3Login = await loginWalletUser(env, addr3, {
      referralMemberId: 2,
      displayName: 'Carol',
    });
    const u3 = u3Login.res.json.profile as Record<string, unknown>;
    expect(u3.userId).toBe(3);
    expect(u3.referredByUserId).toBe(2);
    expect(u3.secondUplineUserId).toBe(1);

    // Profile edit changes displayName only, ignoring spoofed userId/referredByUserId
    const token2 = String(u2Login.res.json.token);
    const patchRes = await callApi(env, '/api/user/profile', {
      method: 'PATCH',
      token: token2,
      body: {
        displayName: 'Bob Custom',
        userId: 999,
        referredByUserId: 999,
      },
    });
    expect(patchRes.status).toBe(200);
    const updatedU2 = patchRes.json.profile as Record<string, unknown>;
    expect(updatedU2.displayName).toBe('Bob Custom');
    expect(updatedU2.userId).toBe(2);
    expect(updatedU2.referredByUserId).toBe(1);
  });

  it('blocks binding another user wallet via /api/wallet/connect (409 conflict)', async () => {
    const env = await createTestEnv();
    const u1Login = await loginWalletUser(env, `0:${'21'.repeat(32)}`, { displayName: 'W1' });
    const u2Login = await loginWalletUser(env, `0:${'22'.repeat(32)}`, { displayName: 'W2' });
    const token2 = String(u2Login.res.json.token);

    const sharedAddr = `0:${'11'.repeat(32)}`;
    const token1 = String(u1Login.res.json.token);

    const nonce1 = await callApi(env, '/api/wallet/nonce', {
      method: 'POST',
      token: token1,
    });
    const proof1 = await buildSignedTonProof({
      rawAddress: sharedAddr,
      nonce: String(nonce1.json.nonce),
    });
    const bind1 = await callApi(env, '/api/wallet/connect', {
      method: 'POST',
      token: token1,
      body: {
        rawAddress: sharedAddr,
        friendlyAddress: Address.parse(sharedAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof1.publicKeyHex,
        chainId: '-239',
        tonProof: proof1.tonProof,
      },
    });
    expect(bind1.status).toBe(200);

    // User 2 tries to bind the same TON wallet -> 409 conflict
    const nonce2 = await callApi(env, '/api/wallet/nonce', {
      method: 'POST',
      token: token2,
    });
    const proof2 = await buildSignedTonProof({
      rawAddress: sharedAddr,
      nonce: String(nonce2.json.nonce),
    });
    const bind2 = await callApi(env, '/api/wallet/connect', {
      method: 'POST',
      token: token2,
      body: {
        rawAddress: sharedAddr,
        friendlyAddress: Address.parse(sharedAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof2.publicKeyHex,
        chainId: '-239',
        tonProof: proof2.tonProof,
      },
    });
    expect(bind2.status).toBe(409);
  });

  it('enforces DUO 0.25 GRAM split (0.10 / 0.05 / 0.10), active DUO requirement, UNDEPLOYED_CONTRACT status, and fallback policy', async () => {
    const env = await createTestEnv();

    const r1 = await loginWalletUser(env, `0:${'71'.repeat(32)}`, { displayName: 'M1' });
    const r2 = await loginWalletUser(env, `0:${'72'.repeat(32)}`, {
      referralMemberId: 1,
      displayName: 'M2',
    });
    const r3 = await loginWalletUser(env, `0:${'73'.repeat(32)}`, {
      referralMemberId: 2,
      displayName: 'M3',
    });

    const u1 = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
      .bind((r1.res.json.profile as Record<string, unknown>).uid)
      .first<DbUserRow>();
    const u2 = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
      .bind((r2.res.json.profile as Record<string, unknown>).uid)
      .first<DbUserRow>();
    const u3 = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
      .bind((r3.res.json.profile as Record<string, unknown>).uid)
      .first<DbUserRow>();
    const settings = await env.DB.prepare(`SELECT * FROM protocol_settings WHERE id = 'global'`)
      .first<DbProtocolSettingsRow>();

    expect(u1 && u2 && u3 && settings).toBeTruthy();

    await env.DB.prepare(
      `INSERT INTO duo_activations (id, activation_ref, user_id, member_id, wallet_address, wallet_normalized, amount, token_symbol, status, created_at, updated_at)
       VALUES ('act_1', 'ROXEN_DUO_1_A', ?, 1, 'UQ_M1', ?, 0.25, 'GRAM', 'PENDING', datetime('now'), datetime('now'))`,
    )
      .bind(u1!.id, u1!.wallet_normalized)
      .run();

    await finalizeVerifiedDuoActivation({
      env,
      user: u1!,
      activationId: 'act_1',
      activationRef: 'ROXEN_DUO_1_A',
      txHash: 'hash_m1_tx',
      settings: settings!,
      notes: 'verified',
    });

    const dup = await finalizeVerifiedDuoActivation({
      env,
      user: u1!,
      activationId: 'act_1',
      activationRef: 'ROXEN_DUO_1_A',
      txHash: 'hash_m1_tx',
      settings: settings!,
      notes: 'dup',
    });
    expect(dup.alreadyActive).toBe(true);

    const settingsUpdated = await env.DB.prepare(
      `SELECT * FROM protocol_settings WHERE id = 'global'`,
    ).first<DbProtocolSettingsRow>();
    await env.DB.prepare(
      `INSERT INTO duo_activations (id, activation_ref, user_id, member_id, wallet_address, wallet_normalized, amount, token_symbol, status, created_at, updated_at)
       VALUES ('act_3', 'ROXEN_DUO_3_A', ?, 3, 'UQ_M3', ?, 0.25, 'GRAM', 'PENDING', datetime('now'), datetime('now'))`,
    )
      .bind(u3!.id, u3!.wallet_normalized)
      .run();

    await finalizeVerifiedDuoActivation({
      env,
      user: u3!,
      activationId: 'act_3',
      activationRef: 'ROXEN_DUO_3_A',
      txHash: 'hash_m3_tx',
      settings: settingsUpdated!,
      notes: 'verified',
    });

    const u1After = await env.DB.prepare(`SELECT gram_balance FROM users WHERE id = ?`)
      .bind(u1!.id)
      .first<{ gram_balance: number }>();
    const u2After = await env.DB.prepare(`SELECT gram_balance FROM users WHERE id = ?`)
      .bind(u2!.id)
      .first<{ gram_balance: number }>();
    expect(u2After?.gram_balance).toBe(0);
    expect(u1After?.gram_balance).toBeCloseTo(0.05, 6);

    const distRow = await env.DB.prepare(
      `SELECT status, recipient_role, amount FROM duo_distributions WHERE activation_id = 'act_3' AND recipient_role = 'second_upline'`,
    ).first<{ status: string; recipient_role: string; amount: number }>();
    expect(distRow?.status).toBe('UNDEPLOYED_CONTRACT');
    expect(distRow?.amount).toBe(0.05);

    const poolAfter = await env.DB.prepare(
      `SELECT available_pool_balance, total_gram_received FROM protocol_settings WHERE id = 'global'`,
    ).first<{ available_pool_balance: number; total_gram_received: number }>();
    expect(poolAfter?.total_gram_received).toBeCloseTo(0.5, 6);
    expect(poolAfter?.available_pool_balance).toBeCloseTo(0.45, 6);
  });

  it('computes the exact 4-stage Asia/Dhaka NFT Mining countdown and blocks early claims', async () => {
    const startMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const endMs = startMs + 30 * 24 * 60 * 60 * 1000;
    const session = {
      start_at: new Date(startMs).toISOString(),
      end_at: new Date(endMs).toISOString(),
      duration_days: 30,
      status: 'ACTIVE' as const,
    };

    const s1 = computeMiningCountdown(session, startMs + 60_000, false);
    expect(s1.stage).toBe(1);
    expect(s1.displayText).toBe('DAY 01 / 30');
    expect(s1.claimable).toBe(false);

    const s2 = computeMiningCountdown(session, endMs - (12 * 3600 + 34 * 60) * 1000, false);
    expect(s2.stage).toBe(2);
    expect(s2.displayText).toBe('12H : 34M');

    const s3 = computeMiningCountdown(session, endMs - (15 * 60 + 9) * 1000, false);
    expect(s3.stage).toBe(3);
    expect(s3.displayText).toBe('15M : 09S');

    const s4 = computeMiningCountdown(session, endMs + 1000, false);
    expect(s4.stage).toBe(4);
    expect(s4.claimable).toBe(true);
    expect(s4.displayText).toBe('READY TO CLAIM');
  });

  it('enforces one-time Email Super Admin bootstrap, PBKDF2 login, Wallet Admin login, RBAC, SSRF checks, and Task guard', async () => {
    const env = await createTestEnv();

    const statusBefore = await callApi(env, '/api/admin/bootstrap-status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.json.bootstrapAvailable).toBe(true);
    expect(statusBefore.json.bootstrapSecretRequired).toBe(true);

    // 1. Bootstrap Super Admin once with Email + Password
    const boot1 = await callApi(env, '/api/admin/bootstrap', {
      method: 'POST',
      body: {
        bootstrapSecret: TEST_BOOTSTRAP_SECRET,
        email: 'owner@roxen.protocol',
        password: 'SuperSecurePassword123!',
        displayName: 'Owner',
      },
    });
    expect(boot1.status).toBe(200);
    expect(boot1.json.role).toBe('super_admin');
    const superToken = String(boot1.json.token);

    // 2. Second bootstrap is permanently locked (409)
    const boot2 = await callApi(env, '/api/admin/bootstrap', {
      method: 'POST',
      body: {
        bootstrapSecret: TEST_BOOTSTRAP_SECRET,
        email: 'attacker@roxen.protocol',
        password: 'AnotherPassword123!',
      },
    });
    expect(boot2.status).toBe(409);

    // 3. Super Admin email+password login works & wrong password fails
    const badLogin = await callApi(env, '/api/admin/auth/login', {
      method: 'POST',
      body: { email: 'owner@roxen.protocol', password: 'WrongPassword!' },
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await callApi(env, '/api/admin/auth/login', {
      method: 'POST',
      body: { email: 'owner@roxen.protocol', password: 'SuperSecurePassword123!' },
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.json.role).toBe('super_admin');

    // 4. Non-admin wallet login on admin portal is rejected (403)
    const randomWalletAddr = `0:${'88'.repeat(32)}`;
    const randomUser = await loginWalletUser(env, randomWalletAddr, { displayName: 'ModUser' });
    expect(randomUser.res.status).toBe(200);

    const adminNonce1 = await callApi(env, '/api/auth/wallet/nonce', { method: 'POST' });
    const deniedProof = await buildSignedTonProof({
      rawAddress: randomWalletAddr,
      nonce: String(adminNonce1.json.nonce),
      domain: 'roxen-admin.pages.dev',
    });
    const deniedWalletAdmin = await callApi(env, '/api/admin/auth/wallet', {
      method: 'POST',
      body: {
        rawAddress: randomWalletAddr,
        friendlyAddress: Address.parse(randomWalletAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: deniedProof.publicKeyHex,
        chainId: '-239',
        tonProof: deniedProof.tonProof,
      },
    });
    expect(deniedWalletAdmin.status).toBe(403);

    // 5. Grant moderator role by walletAddress, then authenticate Moderator via TON wallet
    const modGrant = await callApi(env, '/api/admin/roles', {
      method: 'POST',
      token: superToken,
      body: { walletAddress: randomWalletAddr, role: 'moderator' },
    });
    expect(modGrant.status).toBe(200);

    const adminNonce2 = await callApi(env, '/api/auth/wallet/nonce', { method: 'POST' });
    const modProof = await buildSignedTonProof({
      rawAddress: randomWalletAddr,
      nonce: String(adminNonce2.json.nonce),
      domain: 'roxen-admin.pages.dev',
    });
    const modAdminLogin = await callApi(env, '/api/admin/auth/wallet', {
      method: 'POST',
      body: {
        rawAddress: randomWalletAddr,
        friendlyAddress: Address.parse(randomWalletAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: modProof.publicKeyHex,
        chainId: '-239',
        tonProof: modProof.tonProof,
      },
    });
    expect(modAdminLogin.status).toBe(200);
    expect(modAdminLogin.json.role).toBe('moderator');
    const modToken = String(modAdminLogin.json.token);

    // 6. Moderator CANNOT modify Protocol Settings (only super_admin allowed)
    const modSettingsAttempt = await callApi(env, '/api/admin/settings', {
      method: 'PATCH',
      token: modToken,
      body: { platformName: 'Hacked' },
    });
    expect(modSettingsAttempt.status).toBe(403);

    // 7. SSRF protection blocks private IPs on TON API Endpoint
    expect(() => validateSafeHttpsRpcUrl('https://169.254.169.254/latest')).toThrow();
    expect(() => validateSafeHttpsRpcUrl('https://10.0.0.1/rpc')).toThrow();

    // 8. Moderator creates a website task; user submits once; duplicate submission blocked (409)
    const createTask = await callApi(env, '/api/admin/tasks', {
      method: 'POST',
      token: modToken,
      body: {
        title: 'Visit ROXEN Portal',
        taskType: 'link_visit',
        actionUrl: 'https://roxen-protocol.pages.dev',
        rewardRoxen: 15,
        maxCompletions: 100,
        requiresDuo: false,
      },
    });
    expect(createTask.status).toBe(201);
    const taskId = String(createTask.json.id);

    const userToken = String(randomUser.res.json.token);
    const sub1 = await callApi(env, `/api/tasks/${taskId}/submit`, {
      method: 'POST',
      token: userToken,
      body: { proofText: 'Done' },
    });
    expect(sub1.status).toBe(201);

    const sub2 = await callApi(env, `/api/tasks/${taskId}/submit`, {
      method: 'POST',
      token: userToken,
      body: { proofText: 'Duplicate' },
    });
    expect(sub2.status).toBe(409);
  });

  it('handles CORS preflight and allows User and Admin website origins while blocking unknown origins', async () => {
    const env = await createTestEnv();

    const preflightAdmin = await handleApiRequest(
      new Request('https://roxen-protocol.pages.dev/api/admin/bootstrap-status', {
        method: 'OPTIONS',
        headers: { Origin: 'https://roxen-admin.pages.dev' },
      }),
      env,
    );
    expect(preflightAdmin.status).toBe(204);
    expect(preflightAdmin.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://roxen-admin.pages.dev',
    );

    const healthUser = await handleApiRequest(
      new Request('https://roxen-protocol.pages.dev/api/health', {
        method: 'GET',
        headers: { Origin: 'https://roxen-protocol.pages.dev' },
      }),
      env,
    );
    expect(healthUser.status).toBe(200);
    expect(healthUser.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://roxen-protocol.pages.dev',
    );

    const blockedEvil = await handleApiRequest(
      new Request('https://roxen-protocol.pages.dev/api/auth/wallet/nonce', {
        method: 'POST',
        headers: {
          Origin: 'https://evil-phishing.example',
          'Content-Type': 'application/json',
        },
      }),
      env,
    );
    expect(blockedEvil.status).toBe(403);

    const tgWebPreflight = await handleApiRequest(
      new Request('https://roxen-protocol.pages.dev/api/auth/telegram', {
        method: 'OPTIONS',
        headers: { Origin: 'https://web.telegram.org' },
      }),
      env,
    );
    expect(tgWebPreflight.status).toBe(204);
    expect(tgWebPreflight.headers.get('Access-Control-Allow-Origin')).toBe('https://web.telegram.org');
  });

  it('verifies Telegram Mini App initData, enforces expiry/tamper checks, handles Bot webhook & /admincode single-use login', async () => {
    const env = await createTestEnv(true);

    // 1. Tampered initData fails (401)
    const validInit1 = buildSignedTelegramInitData({
      botToken: TEST_BOT_TOKEN,
      user: { id: 777001, first_name: 'Alice', username: 'alice_tg' },
    });
    const badInit = validInit1.replace(/hash=[0-9a-f]{64}/, `hash=${'0'.repeat(64)}`);
    const badTgRes = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: badInit },
    });
    expect(badTgRes.status).toBe(401);

    // 2. Expired auth_date fails (401)
    const expiredInit = buildSignedTelegramInitData({
      botToken: TEST_BOT_TOKEN,
      user: { id: 777001, first_name: 'Alice', username: 'alice_tg' },
      authDate: Math.floor(Date.now() / 1000) - 200_000,
    });
    const expiredRes = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: expiredInit },
    });
    expect(expiredRes.status).toBe(401);

    // 3. Valid Telegram initData registers Member #1 & builds t.me referral link
    const tgUser1Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: validInit1 },
    });
    expect(tgUser1Res.status).toBe(200);
    expect(tgUser1Res.json.isNewAccount).toBe(true);
    const tgProfile1 = tgUser1Res.json.profile as Record<string, unknown>;
    expect(tgProfile1.userId).toBe(1);
    expect(tgProfile1.telegramId).toBe('777001');
    expect(tgProfile1.telegramUsername).toBe('alice_tg');

    const refRes = await callApi(env, '/api/referrals', {
      token: String(tgUser1Res.json.token),
    });
    expect(refRes.status).toBe(200);
    expect(refRes.json.referralLink).toBe('https://t.me/RoxenTestBot?startapp=ref_1');
    expect(refRes.json.webFallbackLink).toBe('https://roxen-protocol.pages.dev/?ref=1');

    // 4. Second Telegram user joins with start_param=ref_1
    const validInit2 = buildSignedTelegramInitData({
      botToken: TEST_BOT_TOKEN,
      user: { id: 777002, first_name: 'Bob', username: 'bob_tg' },
      startParam: 'ref_1',
    });
    const tgUser2Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: validInit2 },
    });
    expect(tgUser2Res.status).toBe(200);
    const tgProfile2 = tgUser2Res.json.profile as Record<string, unknown>;
    expect(tgProfile2.userId).toBe(2);
    expect(tgProfile2.referredByUserId).toBe(1);

    // 5. Telegram webhook rejects wrong secret token (401)
    const badWebhook = await callApi(env, '/api/telegram/webhook', {
      method: 'POST',
      extraHeaders: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong_secret' },
      body: { message: { text: '/start', chat: { id: 10 }, from: { id: 10 } } },
    });
    expect(badWebhook.status).toBe(401);

    // 6. Telegram webhook /start ref_1 registers Member #3 under Member #1, and /admincode issues 6-digit login code for Super Admin
    const sentMessages: Array<{ chat_id: number | string; text: string }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === 'string' ? input : input.toString();
      if (target.startsWith('https://api.telegram.org/')) {
        if (init?.body && typeof init.body === 'string') {
          sentMessages.push(JSON.parse(init.body) as { chat_id: number | string; text: string });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const startRes = await callApi(env, '/api/telegram/webhook', {
        method: 'POST',
        extraHeaders: { 'X-Telegram-Bot-Api-Secret-Token': TEST_WEBHOOK_SECRET },
        body: {
          message: {
            text: '/start ref_1',
            chat: { id: 777003, type: 'private' },
            from: { id: 777003, first_name: 'Carol', username: 'carol_bot' },
          },
        },
      });
      expect(startRes.status).toBe(200);

      const botUser = await env.DB.prepare(
        `SELECT member_id, referred_by_member_id FROM users WHERE telegram_id = '777003'`,
      ).first<{ member_id: number; referred_by_member_id: number }>();
      expect(botUser?.member_id).toBe(3);
      expect(botUser?.referred_by_member_id).toBe(1);

      // Bootstrap Super Admin with Telegram ID 777001, then authenticate via Telegram Mini App AND /admincode
      const bootTg = await callApi(env, '/api/admin/bootstrap', {
        method: 'POST',
        body: {
          bootstrapSecret: TEST_BOOTSTRAP_SECRET,
          telegramId: '777001',
          displayName: 'TG Owner',
        },
      });
      expect(bootTg.status).toBe(200);
      expect(bootTg.json.role).toBe('super_admin');

      const adminTgAuth = await callApi(env, '/api/admin/auth/telegram', {
        method: 'POST',
        body: { initData: validInit1 },
      });
      expect(adminTgAuth.status).toBe(200);
      expect(adminTgAuth.json.role).toBe('super_admin');

      const codeWebhookRes = await callApi(env, '/api/telegram/webhook', {
        method: 'POST',
        extraHeaders: { 'X-Telegram-Bot-Api-Secret-Token': TEST_WEBHOOK_SECRET },
        body: {
          message: {
            text: '/admincode',
            chat: { id: 777001, type: 'private' },
            from: { id: 777001, first_name: 'Alice', username: 'alice_tg' },
          },
        },
      });
      expect(codeWebhookRes.status).toBe(200);

      const codeMsg = sentMessages.find((m) => m.text.includes('ROXEN Admin Login Code:'));
      expect(codeMsg).toBeTruthy();
      const match = /ROXEN Admin Login Code:\s*([0-9]{6})/.exec(codeMsg!.text);
      expect(match?.[1]).toBeTruthy();
      const sixDigitCode = match![1];

      // Exchange 6-digit code once -> succeeds
      const codeLogin1 = await callApi(env, '/api/admin/auth/code', {
        method: 'POST',
        body: { code: sixDigitCode },
      });
      expect(codeLogin1.status).toBe(200);
      expect(codeLogin1.json.role).toBe('super_admin');

      // Replaying same 6-digit code fails -> 401
      const codeLoginReplay = await callApi(env, '/api/admin/auth/code', {
        method: 'POST',
        body: { code: sixDigitCode },
      });
      expect(codeLoginReplay.status).toBe(401);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('auto-migrates partially initialized D1 databases and preserves pre-existing rows', async () => {
    const partialDb = new LocalSqliteD1(':memory:');
    // Simulate a partially initialized DB with rate_limits + an older users table missing newer columns
    await partialDb.exec(
      `CREATE TABLE IF NOT EXISTS rate_limits (
        bucket_key TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        count INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        member_id INTEGER NOT NULL UNIQUE,
        telegram_id TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        default_username TEXT NOT NULL,
        referred_by_id TEXT,
        referred_by_member_id INTEGER NOT NULL DEFAULT 0,
        second_upline_id TEXT,
        second_upline_member_id INTEGER NOT NULL DEFAULT 0,
        network_depth INTEGER NOT NULL DEFAULT 0,
        wallet_address TEXT NOT NULL DEFAULT '',
        wallet_normalized TEXT NOT NULL DEFAULT '',
        duo_status TEXT NOT NULL DEFAULT 'INACTIVE',
        duo_activated_at TEXT,
        nft_level INTEGER NOT NULL DEFAULT 0,
        direct_partners_count INTEGER NOT NULL DEFAULT 0,
        total_team_count INTEGER NOT NULL DEFAULT 0,
        gram_balance REAL NOT NULL DEFAULT 0,
        mining_token_balance REAL NOT NULL DEFAULT 0,
        task_roxen_balance REAL NOT NULL DEFAULT 0,
        airdrop_eligible_balance REAL NOT NULL DEFAULT 0,
        airdrop_claimed_balance REAL NOT NULL DEFAULT 0,
        account_status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO users (
        id, member_id, telegram_id, display_name, default_username, gram_balance, created_at, updated_at
      ) VALUES (
        'legacy_user_1', 1, '900123', 'Legacy Pioneer', 'User1', 12.5, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
      );`,
    );

    const env: WorkerEnv = {
      DB: partialDb,
      APP_URL: 'https://roxen-protocol.pages.dev',
      ADMIN_URL: 'https://roxen-admin.pages.dev',
      SESSION_SECRET: TEST_SESSION_SECRET,
    };

    const health = await callApi(env, '/api/health');
    expect(health.status).toBe(200);
    expect(health.json.schemaVersion).toBe('0003_telegram_and_schema_parity');
    expect(Number(health.json.tableCount)).toBeGreaterThanOrEqual(23);

    // Pre-existing user row and balance are intact and additive columns were added
    const preserved = await partialDb
      .prepare(
        `SELECT member_id, display_name, gram_balance, telegram_username, avatar_url FROM users WHERE id = 'legacy_user_1'`,
      )
      .first<{
        member_id: number;
        display_name: string;
        gram_balance: number;
        telegram_username: string;
        avatar_url: string;
      }>();
    expect(preserved?.member_id).toBe(1);
    expect(preserved?.display_name).toBe('Legacy Pioneer');
    expect(preserved?.gram_balance).toBe(12.5);
    expect(preserved?.telegram_username).toBe('');
    expect(preserved?.avatar_url).toBe('');

    const nonceRes = await callApi(env, '/api/auth/wallet/nonce', { method: 'POST' });
    expect(nonceRes.status).toBe(200);
    expect(typeof nonceRes.json.nonce).toBe('string');

    const bootStatus = await callApi(env, '/api/admin/bootstrap-status');
    expect(bootStatus.status).toBe(200);
    expect(bootStatus.json.bootstrapAvailable).toBe(true);

    const pub = await callApi(env, '/api/public/settings');
    expect(pub.status).toBe(200);
    expect((pub.json.platformConfig as Record<string, unknown>).platformName).toBe('ROXEN');

    const newUser = await loginWalletUser(env, `0:${'55'.repeat(32)}`, { displayName: 'New User' });
    expect(newUser.res.status).toBe(200);
    expect((newUser.res.json.profile as Record<string, unknown>).userId).toBe(2);
  });
});
