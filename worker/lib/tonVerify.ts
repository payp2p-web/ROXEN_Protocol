import { Address, Cell } from '@ton/core';
import { base64ToBytes, hexToBytes, sha256Bytes, verifyEd25519Raw } from './crypto';
import type { DbProtocolSettingsRow } from '../types';

export interface TonProofInput {
  timestamp: number;
  domain: {
    lengthBytes: number;
    value: string;
  };
  signature: string;
  payload: string;
}

export interface OnChainCheckResult {
  verified: boolean;
  status: 'VERIFIED' | 'PENDING' | 'FAILED' | 'UNCONFIGURED' | 'INVALID';
  message: string;
  txHash?: string;
  txLt?: string;
  fromAddress?: string;
  toAddress?: string;
  amountRaw?: string;
}

export interface ProtocolWalletLiveBalance {
  configured: boolean;
  endpointUrl: string;
  walletAddress: string;
  tonBalance: number | null;
  gramBalance: number | null;
  roxenBalance: number | null;
  error?: string;
}

const encoder = new TextEncoder();

export function normalizeTonAddress(address: string): string {
  const parsed = Address.parse(address.trim());
  return parsed.toRawString().toLowerCase();
}

export function formatTonAddressFriendly(address: string, testOnly = false): string {
  const parsed = Address.parse(address.trim());
  return parsed.toString({ bounceable: false, testOnly, urlSafe: true });
}

export function isValidTonAddressServer(address: string): boolean {
  try {
    Address.parse(address.trim());
    return true;
  } catch {
    return false;
  }
}

export function validateSafeHttpsRpcUrl(rawUrl: string, allowHttpLocal = false): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('TON API Endpoint must be a valid URL.');
  }

  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (parsed.protocol !== 'https:' && !(allowHttpLocal && isLocal && parsed.protocol === 'http:')) {
    throw new Error('TON API Endpoint must use HTTPS.');
  }

  // Block SSRF against private/link-local/metadata IP ranges
  if (
    !isLocal &&
    (host === '169.254.169.254' ||
      host.endsWith('.internal') ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^127\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host))
  ) {
    throw new Error('Private or internal network addresses are not allowed for TON API Endpoint.');
  }

  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Cryptographically verifies a TON Connect 2.0 `ton_proof` payload per TON Connect spec:
 * message = utf8("ton-proof-item-v2/") || int32be(wc) || bytes32(addrHash) || uint32le(domainLen) || utf8(domain) || uint64le(timestamp) || utf8(payload)
 * fullMsg = 0xffff || utf8("ton-connect") || sha256(message)
 * verify Ed25519(publicKey, signature, sha256(fullMsg))
 */
export async function verifyTonProofSignature(params: {
  rawAddress: string;
  publicKeyHex: string;
  tonProof: TonProofInput;
  expectedNonce: string;
  nowSeconds?: number;
}): Promise<boolean> {
  if (params.tonProof.payload !== params.expectedNonce) {
    return false;
  }
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(params.tonProof.timestamp) ||
    Math.abs(nowSec - params.tonProof.timestamp) > 900
  ) {
    return false;
  }

  const parsedAddr = Address.parse(params.rawAddress.trim());
  const pubKeyBytes = hexToBytes(params.publicKeyHex);
  const sigBytes = base64ToBytes(params.tonProof.signature);
  if (pubKeyBytes.length !== 32 || sigBytes.length !== 64) {
    return false;
  }

  const prefix = encoder.encode('ton-proof-item-v2/');
  const domainBytes = encoder.encode(params.tonProof.domain.value);
  const payloadBytes = encoder.encode(params.tonProof.payload);

  const message = new Uint8Array(
    prefix.length + 4 + 32 + 4 + domainBytes.length + 8 + payloadBytes.length,
  );
  const view = new DataView(message.buffer);
  let offset = 0;

  message.set(prefix, offset);
  offset += prefix.length;

  view.setInt32(offset, parsedAddr.workChain, false); // big-endian
  offset += 4;

  message.set(parsedAddr.hash, offset);
  offset += 32;

  view.setUint32(offset, domainBytes.length, true); // little-endian
  offset += 4;

  message.set(domainBytes, offset);
  offset += domainBytes.length;

  view.setBigUint64(offset, BigInt(Math.floor(params.tonProof.timestamp)), true); // little-endian
  offset += 8;

  message.set(payloadBytes, offset);

  const msgHash = await sha256Bytes(message);
  const tonConnectPrefix = encoder.encode('ton-connect');
  const fullMsg = new Uint8Array(2 + tonConnectPrefix.length + msgHash.length);
  fullMsg[0] = 0xff;
  fullMsg[1] = 0xff;
  fullMsg.set(tonConnectPrefix, 2);
  fullMsg.set(msgHash, 2 + tonConnectPrefix.length);

  const finalDigest = await sha256Bytes(fullMsg);
  return verifyEd25519Raw(pubKeyBytes, sigBytes, finalDigest);
}

function buildRpcHeaders(endpoint: string, apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const cleanKey = apiKey?.trim();
  if (!cleanKey) return headers;
  if (endpoint.toLowerCase().includes('tonapi')) {
    headers.Authorization = `Bearer ${cleanKey}`;
  } else {
    headers['X-API-Key'] = cleanKey;
  }
  return headers;
}

export function extractMsgHashFromBoc(bocBase64: string): string {
  try {
    const cell = Cell.fromBase64(bocBase64.trim());
    return cell.hash().toString('hex');
  } catch {
    return '';
  }
}

export function toBaseUnits(amountDecimal: number, decimals: number): bigint {
  const factor = 10n ** BigInt(Math.max(0, Math.min(18, decimals)));
  const scaled = BigInt(Math.round(amountDecimal * 1_000_000));
  return (scaled * factor) / 1_000_000n;
}

export async function fetchLiveProtocolWalletBalances(
  settings: DbProtocolSettingsRow,
  tonApiKey?: string,
): Promise<ProtocolWalletLiveBalance> {
  const wallet = settings.admin_protocol_wallet?.trim() || '';
  const rawEndpoint = settings.ton_api_endpoint?.trim() || '';
  if (!wallet || !rawEndpoint || !isValidTonAddressServer(wallet)) {
    return {
      configured: false,
      endpointUrl: rawEndpoint,
      walletAddress: wallet,
      tonBalance: null,
      gramBalance: null,
      roxenBalance: null,
      error: !wallet
        ? 'Admin Protocol Wallet is not configured.'
        : !rawEndpoint
          ? 'TON API Endpoint is not configured.'
          : 'Admin Protocol Wallet is not a valid TON address.',
    };
  }

  let endpoint: string;
  try {
    endpoint = validateSafeHttpsRpcUrl(rawEndpoint);
  } catch (err) {
    return {
      configured: false,
      endpointUrl: rawEndpoint,
      walletAddress: wallet,
      tonBalance: null,
      gramBalance: null,
      roxenBalance: null,
      error: err instanceof Error ? err.message : 'Invalid TON API URL.',
    };
  }

  const headers = buildRpcHeaders(endpoint, tonApiKey);
  const rawWallet = normalizeTonAddress(wallet);
  const gramMasterNorm =
    settings.gram_jetton_master &&
    settings.gram_jetton_master.trim().toUpperCase() !== 'TON' &&
    isValidTonAddressServer(settings.gram_jetton_master)
      ? normalizeTonAddress(settings.gram_jetton_master)
      : '';
  const roxenMasterNorm =
    settings.roxen_jetton_master &&
    settings.roxen_jetton_master.trim().toUpperCase() !== 'TON' &&
    isValidTonAddressServer(settings.roxen_jetton_master)
      ? normalizeTonAddress(settings.roxen_jetton_master)
      : '';

  try {
    if (endpoint.toLowerCase().includes('tonapi')) {
      const [accRes, jetRes] = await Promise.all([
        fetch(`${endpoint}/v2/accounts/${encodeURIComponent(rawWallet)}`, { headers }),
        fetch(`${endpoint}/v2/accounts/${encodeURIComponent(rawWallet)}/jettons`, { headers }),
      ]);
      if (!accRes.ok) {
        return {
          configured: true,
          endpointUrl: endpoint,
          walletAddress: wallet,
          tonBalance: null,
          gramBalance: null,
          roxenBalance: null,
          error: `TonAPI returned HTTP ${accRes.status}`,
        };
      }
      const accJson = (await accRes.json()) as { balance?: string | number };
      const tonBalance = Number(accJson.balance ?? 0) / 1e9;
      let gramBalance: number | null = null;
      let roxenBalance: number | null = null;

      if (jetRes.ok) {
        const jetJson = (await jetRes.json()) as {
          balances?: Array<{
            balance?: string;
            jetton?: { address?: string; decimals?: number; symbol?: string };
          }>;
        };
        for (const item of jetJson.balances || []) {
          const jAddr = item.jetton?.address;
          if (!jAddr || !isValidTonAddressServer(jAddr)) continue;
          const normJ = normalizeTonAddress(jAddr);
          const decimals = Number(item.jetton?.decimals ?? 9);
          const human = Number(item.balance ?? 0) / 10 ** decimals;
          if (gramMasterNorm && normJ === gramMasterNorm) gramBalance = human;
          if (roxenMasterNorm && normJ === roxenMasterNorm) roxenBalance = human;
        }
      }
      return {
        configured: true,
        endpointUrl: endpoint,
        walletAddress: wallet,
        tonBalance,
        gramBalance,
        roxenBalance,
      };
    }

    // TonCenter v2/v3 fallback
    const base = endpoint.replace(/\/api\/v[23]\/?$/i, '');
    const res = await fetch(
      `${base}/api/v3/account?address=${encodeURIComponent(rawWallet)}`,
      { headers },
    );
    if (!res.ok) {
      return {
        configured: true,
        endpointUrl: endpoint,
        walletAddress: wallet,
        tonBalance: null,
        gramBalance: null,
        roxenBalance: null,
        error: `TonCenter returned HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as { balance?: string };
    const tonBalance = Number(json.balance ?? 0) / 1e9;

    let gramBalance: number | null = null;
    let roxenBalance: number | null = null;
    const jwRes = await fetch(
      `${base}/api/v3/jetton/wallets?owner_address=${encodeURIComponent(rawWallet)}&limit=50`,
      { headers },
    );
    if (jwRes.ok) {
      const jwJson = (await jwRes.json()) as {
        jetton_wallets?: Array<{ address?: string; balance?: string; jetton?: string }>;
      };
      for (const w of jwJson.jetton_wallets || []) {
        if (!w.jetton || !isValidTonAddressServer(w.jetton)) continue;
        const normJ = normalizeTonAddress(w.jetton);
        if (gramMasterNorm && normJ === gramMasterNorm) {
          const dec = settings.gram_decimals ?? 9;
          gramBalance = Number(w.balance ?? 0) / 10 ** dec;
        }
        if (roxenMasterNorm && normJ === roxenMasterNorm) {
          const dec = settings.roxen_decimals ?? 9;
          roxenBalance = Number(w.balance ?? 0) / 10 ** dec;
        }
      }
    }

    return {
      configured: true,
      endpointUrl: endpoint,
      walletAddress: wallet,
      tonBalance,
      gramBalance,
      roxenBalance,
    };
  } catch (err) {
    return {
      configured: true,
      endpointUrl: endpoint,
      walletAddress: wallet,
      tonBalance: null,
      gramBalance: null,
      roxenBalance: null,
      error: err instanceof Error ? err.message : 'Unable to reach TON RPC.',
    };
  }
}

export async function resolveJettonWalletAddress(params: {
  settings: DbProtocolSettingsRow;
  ownerAddress: string;
  jettonMasterAddress: string;
  tonApiKey?: string;
}): Promise<string> {
  const rawEndpoint = params.settings.ton_api_endpoint?.trim() || '';
  if (!rawEndpoint) return '';
  if (!isValidTonAddressServer(params.ownerAddress) || !isValidTonAddressServer(params.jettonMasterAddress)) {
    return '';
  }
  let endpoint: string;
  try {
    endpoint = validateSafeHttpsRpcUrl(rawEndpoint);
  } catch {
    return '';
  }

  const headers = buildRpcHeaders(endpoint, params.tonApiKey);
  const ownerNorm = normalizeTonAddress(params.ownerAddress);
  const masterNorm = normalizeTonAddress(params.jettonMasterAddress);

  try {
    if (endpoint.toLowerCase().includes('tonapi')) {
      const res = await fetch(
        `${endpoint}/v2/accounts/${encodeURIComponent(ownerNorm)}/jettons/${encodeURIComponent(masterNorm)}`,
        { headers },
      );
      if (!res.ok) return '';
      const json = (await res.json()) as { wallet_address?: { address?: string } };
      return json.wallet_address?.address?.trim() || '';
    }

    const base = endpoint.replace(/\/api\/v[23]\/?$/i, '');
    const res = await fetch(
      `${base}/api/v3/jetton/wallets?owner_address=${encodeURIComponent(ownerNorm)}&jetton_address=${encodeURIComponent(masterNorm)}&limit=5`,
      { headers },
    );
    if (!res.ok) return '';
    const json = (await res.json()) as { jetton_wallets?: Array<{ address?: string }> };
    return json.jetton_wallets?.[0]?.address?.trim() || '';
  } catch {
    return '';
  }
}

export async function verifyOnChainJettonOrTonTransfer(params: {
  settings: DbProtocolSettingsRow;
  tonApiKey?: string;
  senderWalletNormalized: string;
  expectedRecipient: string;
  expectedAmountDecimal: number;
  assetMode: 'TON' | 'GRAM' | 'ROXEN';
  activationMemo?: string;
  txHashOrBocHash?: string;
}): Promise<OnChainCheckResult> {
  const rawEndpoint = params.settings.ton_api_endpoint?.trim() || '';
  if (!rawEndpoint) {
    return {
      verified: false,
      status: 'UNCONFIGURED',
      message: 'TON API Endpoint is not configured in Admin Protocol Settings.',
    };
  }
  if (!params.expectedRecipient || !isValidTonAddressServer(params.expectedRecipient)) {
    return {
      verified: false,
      status: 'UNCONFIGURED',
      message: 'Expected recipient TON wallet or contract address is not configured.',
    };
  }

  let endpoint: string;
  try {
    endpoint = validateSafeHttpsRpcUrl(rawEndpoint);
  } catch (err) {
    return {
      verified: false,
      status: 'INVALID',
      message: err instanceof Error ? err.message : 'Invalid TON API URL.',
    };
  }

  const assetMaster =
    params.assetMode === 'TON'
      ? 'TON'
      : params.assetMode === 'GRAM'
        ? params.settings.gram_jetton_master.trim()
        : params.settings.roxen_jetton_master.trim();
  const assetDecimals =
    params.assetMode === 'TON'
      ? 9
      : params.assetMode === 'GRAM'
        ? (params.settings.gram_decimals ?? 9)
        : (params.settings.roxen_decimals ?? 9);
  if (!assetMaster) {
    return {
      verified: false,
      status: 'UNCONFIGURED',
      message: `${params.assetMode} Jetton Master address is not configured in Protocol Settings.`,
    };
  }

  const isNativeTon = assetMaster.toUpperCase() === 'TON';
  const expectedAmountRaw = toBaseUnits(params.expectedAmountDecimal, assetDecimals);
  const expectedRecipientNorm = normalizeTonAddress(params.expectedRecipient);
  const headers = buildRpcHeaders(endpoint, params.tonApiKey);

  try {
    if (endpoint.toLowerCase().includes('tonapi')) {
      // Look up recent events for sender or specific txHash
      const eventUrl = params.txHashOrBocHash
        ? `${endpoint}/v2/events/${encodeURIComponent(params.txHashOrBocHash)}`
        : `${endpoint}/v2/accounts/${encodeURIComponent(params.senderWalletNormalized)}/events?limit=15`;

      const res = await fetch(eventUrl, { headers });
      if (res.status === 404) {
        return {
          verified: false,
          status: 'PENDING',
          message: 'Transaction not yet indexed on TON. Waiting for confirmation...',
        };
      }
      if (!res.ok) {
        return {
          verified: false,
          status: 'PENDING',
          message: `TON indexer returned HTTP ${res.status}. Retrying...`,
        };
      }

      const json = (await res.json()) as {
        event_id?: string;
        in_progress?: boolean;
        actions?: Array<Record<string, unknown>>;
        events?: Array<{
          event_id?: string;
          in_progress?: boolean;
          actions?: Array<Record<string, unknown>>;
        }>;
      };

      const events = json.events ? json.events : [json];
      for (const ev of events) {
        if (ev.in_progress) continue;
        for (const action of ev.actions || []) {
          if (action.status !== 'ok') continue;
          if (isNativeTon && action.type === 'TonTransfer' && action.TonTransfer) {
            const tt = action.TonTransfer as {
              sender?: { address?: string };
              recipient?: { address?: string };
              amount?: string | number;
              comment?: string;
            };
            if (!tt.sender?.address || !tt.recipient?.address) continue;
            const fromNorm = normalizeTonAddress(tt.sender.address);
            const toNorm = normalizeTonAddress(tt.recipient.address);
            const amt = BigInt(String(tt.amount ?? '0'));
            const memoOk =
              !params.activationMemo ||
              !tt.comment ||
              tt.comment.includes(params.activationMemo);
            if (
              fromNorm === params.senderWalletNormalized &&
              toNorm === expectedRecipientNorm &&
              amt >= expectedAmountRaw &&
              memoOk
            ) {
              return {
                verified: true,
                status: 'VERIFIED',
                message: `Verified on-chain ${params.expectedAmountDecimal} TON transfer.`,
                txHash: ev.event_id || params.txHashOrBocHash || '',
                fromAddress: fromNorm,
                toAddress: toNorm,
                amountRaw: amt.toString(),
              };
            }
          }

          if (!isNativeTon && action.type === 'JettonTransfer' && action.JettonTransfer) {
            const jt = action.JettonTransfer as {
              sender?: { address?: string };
              recipient?: { address?: string };
              amount?: string;
              comment?: string;
              jetton?: { address?: string };
            };
            if (!jt.sender?.address || !jt.recipient?.address || !jt.jetton?.address) continue;
            const fromNorm = normalizeTonAddress(jt.sender.address);
            const toNorm = normalizeTonAddress(jt.recipient.address);
            const jettonNorm = normalizeTonAddress(jt.jetton.address);
            const masterNorm = normalizeTonAddress(assetMaster);
            const amt = BigInt(String(jt.amount ?? '0'));
            const memoOk =
              !params.activationMemo ||
              !jt.comment ||
              jt.comment.includes(params.activationMemo);

            if (
              jettonNorm === masterNorm &&
              fromNorm === params.senderWalletNormalized &&
              toNorm === expectedRecipientNorm &&
              amt >= expectedAmountRaw &&
              memoOk
            ) {
              return {
                verified: true,
                status: 'VERIFIED',
                message: `Verified on-chain ${params.expectedAmountDecimal} ${params.assetMode} Jetton transfer.`,
                txHash: ev.event_id || params.txHashOrBocHash || '',
                fromAddress: fromNorm,
                toAddress: toNorm,
                amountRaw: amt.toString(),
              };
            }
          }
        }
      }

      return {
        verified: false,
        status: 'PENDING',
        message: 'Awaiting finalized matching TON transfer on-chain.',
      };
    }

    // TonCenter v3 API verification
    const base = endpoint.replace(/\/api\/v[23]\/?$/i, '');
    if (!isNativeTon) {
      const masterNorm = normalizeTonAddress(assetMaster);
      const url = `${base}/api/v3/jetton/transfers?owner_address=${encodeURIComponent(
        params.senderWalletNormalized,
      )}&jetton_master=${encodeURIComponent(masterNorm)}&direction=out&limit=15`;
      const res = await fetch(url, { headers });
      if (!res.ok) {
        return {
          verified: false,
          status: 'PENDING',
          message: `TonCenter returned HTTP ${res.status}. Retrying...`,
        };
      }
      const data = (await res.json()) as {
        jetton_transfers?: Array<{
          transaction_hash?: string;
          transaction_lt?: string;
          transaction_aborted?: boolean;
          source?: string;
          destination?: string;
          amount?: string;
          jetton_master?: string;
          decoded_forward_payload?: { text?: string };
        }>;
      };
      for (const tr of data.jetton_transfers || []) {
        if (tr.transaction_aborted) continue;
        if (!tr.source || !tr.destination) continue;
        const fromNorm = normalizeTonAddress(tr.source);
        const toNorm = normalizeTonAddress(tr.destination);
        const amt = BigInt(String(tr.amount ?? '0'));
        const memo = tr.decoded_forward_payload?.text || '';
        const memoOk = !params.activationMemo || !memo || memo.includes(params.activationMemo);

        if (
          fromNorm === params.senderWalletNormalized &&
          toNorm === expectedRecipientNorm &&
          amt >= expectedAmountRaw &&
          memoOk
        ) {
          return {
            verified: true,
            status: 'VERIFIED',
            message: `Verified on-chain ${params.expectedAmountDecimal} ${params.assetMode} transfer via TonCenter.`,
            txHash: tr.transaction_hash || '',
            txLt: tr.transaction_lt || '',
            fromAddress: fromNorm,
            toAddress: toNorm,
            amountRaw: amt.toString(),
          };
        }
      }
      return {
        verified: false,
        status: 'PENDING',
        message: 'Transaction not finalized on TonCenter yet.',
      };
    }

    // Native TON via TonCenter v3 messages/transactions
    const txUrl = `${base}/api/v3/transactions?account=${encodeURIComponent(
      expectedRecipientNorm,
    )}&limit=15`;
    const res = await fetch(txUrl, { headers });
    if (!res.ok) {
      return {
        verified: false,
        status: 'PENDING',
        message: `TonCenter returned HTTP ${res.status}. Retrying...`,
      };
    }
    const txData = (await res.json()) as {
      transactions?: Array<{
        hash?: string;
        lt?: string;
        description?: { aborted?: boolean };
        in_msg?: {
          source?: string;
          destination?: string;
          value?: string;
          message_content?: { decoded?: { comment?: string } };
        };
      }>;
    };
    for (const tx of txData.transactions || []) {
      if (tx.description?.aborted) continue;
      const inMsg = tx.in_msg;
      if (!inMsg?.source || !inMsg.destination) continue;
      const fromNorm = normalizeTonAddress(inMsg.source);
      const toNorm = normalizeTonAddress(inMsg.destination);
      const amt = BigInt(String(inMsg.value ?? '0'));
      const comment = inMsg.message_content?.decoded?.comment || '';
      const memoOk = !params.activationMemo || !comment || comment.includes(params.activationMemo);

      if (
        fromNorm === params.senderWalletNormalized &&
        toNorm === expectedRecipientNorm &&
        amt >= expectedAmountRaw &&
        memoOk
      ) {
        return {
          verified: true,
          status: 'VERIFIED',
          message: `Verified on-chain ${params.expectedAmountDecimal} TON transfer via TonCenter.`,
          txHash: tx.hash || '',
          txLt: tx.lt || '',
          fromAddress: fromNorm,
          toAddress: toNorm,
          amountRaw: amt.toString(),
        };
      }
    }

    return {
      verified: false,
      status: 'PENDING',
      message: 'Awaiting finalized matching TON transfer.',
    };
  } catch (err) {
    return {
      verified: false,
      status: 'PENDING',
      message: err instanceof Error ? err.message : 'Unable to verify on-chain transfer yet.',
    };
  }
}
