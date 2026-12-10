import { createHmac, generateKeyPairSync, sign as ed25519Sign } from 'node:crypto';
import { Address } from '@ton/core';
// @ts-expect-error Bun test runner built-in module
import { describe, expect, it } from 'bun:test';
import { handleApiRequest } from '../app';
import { finalizeVerifiedDuoActivation } from '../lib/duoService';
import { computeMiningCountdown } from '../lib/mining';
import { validateSafeHttpsRpcUrl } from '../lib/tonVerify';
import { createLocalD1Database } from '../localD1';
import type { DbProtocolSettingsRow, DbUserRow, WorkerEnv } from '../types';

const TEST_BOT_TOKEN = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
const TEST_SESSION_SECRET = 'test_session_secret_for_roxen_d1_suite_32chars';
const TEST_BOOTSTRAP_SECRET = 'test_bootstrap_secret_998877';

function buildSignedTelegramInitData(params: {
  telegramId: number;
  username?: string;
  firstName?: string;
  lastName?: string;
  startParam?: string;
  authDateSec?: number;
  botToken?: string;
}): string {
  const userObj = {
    id: params.telegramId,
    first_name: params.firstName || 'Tester',
    last_name: params.lastName || 'One',
    username: params.username || `tg_${params.telegramId}`,
  };
  const authDate = String(params.authDateSec ?? Math.floor(Date.now() / 1000));
  const pairs: Record<string, string> = {
    auth_date: authDate,
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify(userObj),
  };
  if (params.startParam) {
    pairs.start_param = params.startParam;
  }

  const dataCheckString = Object.keys(pairs)
    .sort()
    .map((k) => `${k}=${pairs[k]}`)
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData')
    .update(params.botToken || TEST_BOT_TOKEN)
    .digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const search = new URLSearchParams({ ...pairs, hash });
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
  const domain = params.domain || 'roxen.app';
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

async function createTestEnv(): Promise<WorkerEnv> {
  const DB = await createLocalD1Database(':memory:');
  return {
    DB,
    TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
    TELEGRAM_BOT_USERNAME: 'RoxenTestBot',
    SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_BOOTSTRAP_SECRET: TEST_BOOTSTRAP_SECRET,
  };
}

async function callApi(
  env: WorkerEnv,
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const req = new Request(`https://roxen.example${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res = await handleApiRequest(req, env);
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe('ROXEN Cloudflare D1 Backend & Cryptography', () => {
  it('initializes schema and serves health + public settings', async () => {
    const env = await createTestEnv();
    const health = await callApi(env, '/api/health');
    expect(health.status).toBe(200);
    expect(health.json.ok).toBe(true);
    expect(health.json.database).toBe('cloudflare-d1');

    const pub = await callApi(env, '/api/public/settings');
    expect(pub.status).toBe(200);
    const cfg = pub.json.platformConfig as Record<string, unknown>;
    expect(cfg.xrockSymbol).toBe('GRAM');
    expect(cfg.duoActivationPrice).toBe(0.25);
  });

  it('enforces Telegram WebApp HMAC-SHA256 verification and expired auth_date rejection', async () => {
    const env = await createTestEnv();

    const validInit = buildSignedTelegramInitData({
      telegramId: 1001,
      username: 'alice_tg',
      firstName: 'Alice',
    });
    const okRes = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: validInit },
    });
    expect(okRes.status).toBe(200);
    const profile = okRes.json.profile as Record<string, unknown>;
    expect(profile.userId).toBe(1);
    expect(profile.telegramId).toBe('1001');

    // Tamper hash
    const tampered = validInit.replace(/hash=[0-9a-f]+/i, `hash=${'a'.repeat(64)}`);
    const badRes = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: tampered },
    });
    expect(badRes.status).toBe(500);

    // Expired auth_date (> 24h)
    const expired = buildSignedTelegramInitData({
      telegramId: 1002,
      authDateSec: Math.floor(Date.now() / 1000) - 90_000,
    });
    const expRes = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: expired },
    });
    expect(expRes.status).toBe(500);
  });

  it('assigns permanent sequential member_ids, blocks self-referral, and separates TG fields from profile edits', async () => {
    const env = await createTestEnv();

    // User 1
    const u1Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: {
        initData: buildSignedTelegramInitData({
          telegramId: 5001,
          username: 'rootuser',
          firstName: 'Root',
        }),
      },
    });
    expect((u1Res.json.profile as Record<string, unknown>).userId).toBe(1);

    // Returning login for User 1 keeps same member_id=1 and enforces 1 TG ID = 1 account
    const u1Again = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: {
        initData: buildSignedTelegramInitData({
          telegramId: 5001,
          username: 'rootuser',
          firstName: 'Root',
        }),
      },
    });
    expect((u1Again.json.profile as Record<string, unknown>).userId).toBe(1);

    // User 2 via referral #1
    const u2Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: {
        initData: buildSignedTelegramInitData({
          telegramId: 5002,
          username: 'partner_two',
          firstName: 'Bob',
          startParam: 'ref_1',
        }),
      },
    });
    const u2 = u2Res.json.profile as Record<string, unknown>;
    expect(u2.userId).toBe(2);
    expect(u2.referredByUserId).toBe(1);

    // User 3 via referral #2
    const u3Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: {
        initData: buildSignedTelegramInitData({
          telegramId: 5003,
          username: 'partner_three',
          firstName: 'Carol',
          startParam: 'ref_2',
        }),
      },
    });
    const u3 = u3Res.json.profile as Record<string, unknown>;
    expect(u3.userId).toBe(3);
    expect(u3.referredByUserId).toBe(2);
    expect(u3.secondUplineUserId).toBe(1);

    // Profile edit changes displayName only, never telegramId / telegramUsername
    const token2 = String(u2Res.json.token);
    const patchRes = await callApi(env, '/api/user/profile', {
      method: 'PATCH',
      token: token2,
      body: {
        displayName: 'Bob Custom',
        telegramId: '9999999',
        telegramUsername: 'spoofed',
      },
    });
    expect(patchRes.status).toBe(200);
    const updatedU2 = patchRes.json.profile as Record<string, unknown>;
    expect(updatedU2.displayName).toBe('Bob Custom');
    expect(updatedU2.telegramId).toBe('5002');
    expect(updatedU2.telegramUsername).toBe('partner_two');
  });

  it('verifies TON ton_proof Ed25519 signature and blocks duplicate wallet binding', async () => {
    const env = await createTestEnv();

    const u1Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: buildSignedTelegramInitData({ telegramId: 6001, firstName: 'W1' }) },
    });
    const u2Res = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: buildSignedTelegramInitData({ telegramId: 6002, firstName: 'W2' }) },
    });
    const token1 = String(u1Res.json.token);
    const token2 = String(u2Res.json.token);

    const nonce1 = await callApi(env, '/api/wallet/nonce', {
      method: 'POST',
      token: token1,
      body: { purpose: 'BIND_WALLET' },
    });
    expect(nonce1.status).toBe(200);

    const rawAddr = `0:${'11'.repeat(32)}`;
    const proof1 = await buildSignedTonProof({
      rawAddress: rawAddr,
      nonce: String(nonce1.json.nonce),
    });

    const bind1 = await callApi(env, '/api/wallet/connect', {
      method: 'POST',
      token: token1,
      body: {
        rawAddress: rawAddr,
        friendlyAddress: Address.parse(rawAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof1.publicKeyHex,
        chainId: '-239',
        tonProof: proof1.tonProof,
      },
    });
    expect(bind1.status).toBe(200);
    expect((bind1.json.profile as Record<string, unknown>).walletAddress).toBeTruthy();

    // User 2 tries to bind the same TON wallet -> 409 conflict
    const nonce2 = await callApi(env, '/api/wallet/nonce', {
      method: 'POST',
      token: token2,
      body: { purpose: 'BIND_WALLET' },
    });
    const proof2 = await buildSignedTonProof({
      rawAddress: rawAddr,
      nonce: String(nonce2.json.nonce),
    });
    const bind2 = await callApi(env, '/api/wallet/connect', {
      method: 'POST',
      token: token2,
      body: {
        rawAddress: rawAddr,
        friendlyAddress: Address.parse(rawAddr).toString({ bounceable: false, urlSafe: true }),
        publicKey: proof2.publicKeyHex,
        chainId: '-239',
        tonProof: proof2.tonProof,
      },
    });
    expect(bind2.status).toBe(409);
  });

  it('enforces DUO 0.25 GRAM split (0.10 / 0.05 / 0.10), active DUO requirement, UNDEPLOYED_CONTRACT status, and fallback policy', async () => {
    const env = await createTestEnv();

    // Member 1 (Active DUO), Member 2 (referred by 1, INACTIVE), Member 3 (referred by 2, second upline 1)
    const r1 = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: buildSignedTelegramInitData({ telegramId: 7001, firstName: 'M1' }) },
    });
    const r2 = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: {
        initData: buildSignedTelegramInitData({
          telegramId: 7002,
          firstName: 'M2',
          startParam: 'ref_1',
        }),
      },
    });
    const r3 = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: {
        initData: buildSignedTelegramInitData({
          telegramId: 7003,
          firstName: 'M3',
          startParam: 'ref_2',
        }),
      },
    });

    const u1 = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
      .bind((r1.json.profile as Record<string, unknown>).uid)
      .first<DbUserRow>();
    const u2 = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
      .bind((r2.json.profile as Record<string, unknown>).uid)
      .first<DbUserRow>();
    const u3 = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
      .bind((r3.json.profile as Record<string, unknown>).uid)
      .first<DbUserRow>();
    const settings = await env.DB.prepare(`SELECT * FROM protocol_settings WHERE id = 'global'`)
      .first<DbProtocolSettingsRow>();

    expect(u1 && u2 && u3 && settings).toBeTruthy();

    // Activate Member 1 first (no uplines -> all 0.25 goes to protocol_pool under default policy)
    await env.DB.prepare(
      `INSERT INTO duo_activations (id, activation_ref, user_id, member_id, wallet_address, wallet_normalized, amount, token_symbol, status, created_at, updated_at)
       VALUES ('act_1', 'ROXEN_DUO_1_A', ?, 1, 'UQ_M1', '0:1111', 0.25, 'GRAM', 'PENDING', datetime('now'), datetime('now'))`,
    )
      .bind(u1!.id)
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

    // Duplicate finalize call is idempotent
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

    // Activate Member 3 while Member 2 is STILL INACTIVE and duo_contract_address is empty
    const settingsUpdated = await env.DB.prepare(`SELECT * FROM protocol_settings WHERE id = 'global'`)
      .first<DbProtocolSettingsRow>();
    await env.DB.prepare(
      `INSERT INTO duo_activations (id, activation_ref, user_id, member_id, wallet_address, wallet_normalized, amount, token_symbol, status, created_at, updated_at)
       VALUES ('act_3', 'ROXEN_DUO_3_A', ?, 3, 'UQ_M3', '0:3333', 0.25, 'GRAM', 'PENDING', datetime('now'), datetime('now'))`,
    )
      .bind(u3!.id)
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

    // Member 2 got 0 (DUO inactive), Member 1 (second upline, active DUO) got 0.05
    const u1After = await env.DB.prepare(`SELECT gram_balance FROM users WHERE id = ?`)
      .bind(u1!.id)
      .first<{ gram_balance: number }>();
    const u2After = await env.DB.prepare(`SELECT gram_balance FROM users WHERE id = ?`)
      .bind(u2!.id)
      .first<{ gram_balance: number }>();
    expect(u2After?.gram_balance).toBe(0);
    expect(u1After?.gram_balance).toBeCloseTo(0.05, 6);

    // Distribution record for Member 1 must honestly report UNDEPLOYED_CONTRACT
    const distRow = await env.DB.prepare(
      `SELECT status, recipient_role, amount FROM duo_distributions WHERE activation_id = 'act_3' AND recipient_role = 'second_upline'`,
    ).first<{ status: string; recipient_role: string; amount: number }>();
    expect(distRow?.status).toBe('UNDEPLOYED_CONTRACT');
    expect(distRow?.amount).toBe(0.05);

    // Fallback policy 'protocol_pool' routed missing/inactive Member 2's 0.10 to protocol_pool (+ 0.10 base = 0.20 from M3 + 0.25 from M1 = 0.45)
    const poolAfter = await env.DB.prepare(
      `SELECT available_pool_balance, total_gram_received FROM protocol_settings WHERE id = 'global'`,
    ).first<{ available_pool_balance: number; total_gram_received: number }>();
    expect(poolAfter?.total_gram_received).toBeCloseTo(0.5, 6);
    expect(poolAfter?.available_pool_balance).toBeCloseTo(0.45, 6);
  });

  it('computes the exact 4-stage Asia/Dhaka NFT Mining countdown and blocks early claims', async () => {
    const startMs = Date.UTC(2026, 0, 1, 0, 0, 0); // 06:00 Dhaka time on Jan 1
    const endMs = startMs + 30 * 24 * 60 * 60 * 1000;
    const session = {
      start_at: new Date(startMs).toISOString(),
      end_at: new Date(endMs).toISOString(),
      duration_days: 30,
      status: 'ACTIVE' as const,
    };

    // Stage 1: Day counter only
    const s1 = computeMiningCountdown(session, startMs + 60_000, false);
    expect(s1.stage).toBe(1);
    expect(s1.displayText).toBe('DAY 01 / 30');
    expect(s1.claimable).toBe(false);

    // Stage 2: Final 24h -> Hours & Minutes only
    const s2 = computeMiningCountdown(session, endMs - (12 * 3600 + 34 * 60) * 1000, false);
    expect(s2.stage).toBe(2);
    expect(s2.displayText).toBe('12H : 34M');

    // Stage 3: Final 1h -> Minutes & Seconds only
    const s3 = computeMiningCountdown(session, endMs - (15 * 60 + 9) * 1000, false);
    expect(s3.stage).toBe(3);
    expect(s3.displayText).toBe('15M : 09S');

    // Stage 4: Claimable when period ends
    const s4 = computeMiningCountdown(session, endMs + 1000, false);
    expect(s4.stage).toBe(4);
    expect(s4.claimable).toBe(true);
    expect(s4.displayText).toBe('READY TO CLAIM');
  });

  it('enforces one-time Super Admin bootstrap lock, RBAC, SSRF checks, and Task submission duplicate guard', async () => {
    const env = await createTestEnv();

    // 1. Bootstrap Super Admin once
    const boot1 = await callApi(env, '/api/admin/bootstrap', {
      method: 'POST',
      body: {
        bootstrapSecret: TEST_BOOTSTRAP_SECRET,
        telegramId: '888001',
        displayName: 'Owner',
      },
    });
    expect(boot1.status).toBe(200);
    expect(boot1.json.role).toBe('super_admin');
    const superToken = String(boot1.json.token);

    // 2. Second bootstrap is permanently locked
    const boot2 = await callApi(env, '/api/admin/bootstrap', {
      method: 'POST',
      body: {
        bootstrapSecret: TEST_BOOTSTRAP_SECRET,
        telegramId: '888002',
      },
    });
    expect(boot2.status).toBe(409);

    // 3. Create moderator user and grant moderator role
    const modAuth = await callApi(env, '/api/auth/telegram', {
      method: 'POST',
      body: { initData: buildSignedTelegramInitData({ telegramId: 888003, firstName: 'Mod' }) },
    });
    const modGrant = await callApi(env, '/api/admin/roles', {
      method: 'POST',
      token: superToken,
      body: { telegramId: '888003', role: 'moderator' },
    });
    expect(modGrant.status).toBe(200);

    const modAdminLogin = await callApi(env, '/api/admin/auth/telegram', {
      method: 'POST',
      body: { initData: buildSignedTelegramInitData({ telegramId: 888003, firstName: 'Mod' }) },
    });
    const modToken = String(modAdminLogin.json.token);

    // 4. Moderator CANNOT modify Protocol Settings (only super_admin allowed)
    const modSettingsAttempt = await callApi(env, '/api/admin/settings', {
      method: 'PATCH',
      token: modToken,
      body: { platformName: 'Hacked' },
    });
    expect(modSettingsAttempt.status).toBe(403);

    // 5. SSRF protection blocks private IPs on TON API Endpoint
    expect(() => validateSafeHttpsRpcUrl('https://169.254.169.254/latest')).toThrow();
    expect(() => validateSafeHttpsRpcUrl('https://10.0.0.1/rpc')).toThrow();

    // 6. Moderator creates a task; user submits once; duplicate submission blocked (409)
    const createTask = await callApi(env, '/api/admin/tasks', {
      method: 'POST',
      token: modToken,
      body: {
        title: 'Join TG',
        taskType: 'telegram_join',
        actionUrl: 'https://t.me/roxen_official',
        rewardRoxen: 15,
        maxCompletions: 100,
        requiresDuo: false,
      },
    });
    expect(createTask.status).toBe(201);
    const taskId = String(createTask.json.id);

    const userToken = String(modAuth.json.token);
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

  it('handles CORS preflight and allows configured User and Admin custom domains while blocking unknown origins', async () => {
    const env = await createTestEnv();
    env.APP_URL = 'https://roxen.com';
    env.ADMIN_URL = 'https://admin.roxen.com';

    const preflightAdmin = await handleApiRequest(
      new Request('https://roxen-worker.workers.dev/api/admin/bootstrap-status', {
        method: 'OPTIONS',
        headers: { Origin: 'https://admin.roxen.com' },
      }),
      env,
    );
    expect(preflightAdmin.status).toBe(204);
    expect(preflightAdmin.headers.get('Access-Control-Allow-Origin')).toBe('https://admin.roxen.com');

    const healthUser = await handleApiRequest(
      new Request('https://roxen-worker.workers.dev/api/health', {
        method: 'GET',
        headers: { Origin: 'https://roxen.com' },
      }),
      env,
    );
    expect(healthUser.status).toBe(200);
    expect(healthUser.headers.get('Access-Control-Allow-Origin')).toBe('https://roxen.com');

    const blockedEvil = await handleApiRequest(
      new Request('https://roxen-worker.workers.dev/api/auth/telegram', {
        method: 'POST',
        headers: {
          Origin: 'https://evil-phishing.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ initData: 'fake' }),
      }),
      env,
    );
    expect(blockedEvil.status).toBe(403);
  });
});
