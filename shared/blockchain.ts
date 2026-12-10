import './polyfills';
import { Address, beginCell, toNano } from '@ton/core';
import {
  CHAIN,
  THEME,
  TonConnectUI,
  toUserFriendlyAddress,
  type Wallet,
} from '@tonconnect/ui';
import { apiRequest } from './api';
import type { TonProofPayload } from './types';

export type TonWalletOption = 'telegram-wallet' | 'tonkeeper' | 'mytonwallet' | 'tonhub' | 'all';

export interface WalletConnectionResult {
  address: string;
  rawAddress: string;
  publicKey: string;
  chainId: string;
  providerLabel: string;
  tonProof: TonProofPayload;
  message: string;
  signature: string;
}

export interface DuoPaymentIntent {
  activationId: string;
  activationRef: string;
  amount: number;
  assetSymbol: string;
  gramJettonMaster: string;
  gramDecimals: number;
  senderJettonWallet: string;
  receiverAddress: string;
  isSmartContract: boolean;
  directReferrerWallet: string | null;
  secondUplineWallet: string | null;
  tonNetwork: 'mainnet' | 'testnet';
  tonChainId: string;
}

const TON_MAINNET_CHAIN = CHAIN.MAINNET; // '-239'
const TON_TESTNET_CHAIN = CHAIN.TESTNET; // '-3'

let tonConnectInstance: TonConnectUI | null = null;
let activeManifestUrl: string | null = null;

export function isPrivatePreviewOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host.startsWith('ais-dev-');
}

const DEFAULT_USER_MANIFEST_URL = 'https://roxen-protocol.pages.dev/tonconnect-manifest.json';
const DEFAULT_ADMIN_MANIFEST_URL = 'https://roxen-admin.pages.dev/tonconnect-manifest.json';

function isLegacyIncorrectManifestUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'roxen.com' || host.endsWith('.roxen.com');
  } catch {
    return false;
  }
}

function isAdminRuntimeContext(): boolean {
  if (import.meta.env.VITE_STANDALONE_ADMIN === 'true') return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  const pathname = window.location.pathname;
  return (
    host === 'roxen-admin.pages.dev' ||
    host.endsWith('.roxen-admin.pages.dev') ||
    host.startsWith('admin.') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}

function resolveManifestUrl(customManifestUrl?: string | null): string {
  const trimmed = customManifestUrl?.trim();
  if (
    trimmed &&
    /^https:\/\/.+\.json(\?.*)?$/i.test(trimmed) &&
    !isLegacyIncorrectManifestUrl(trimmed)
  ) {
    return trimmed;
  }
  const configuredAppUrl = (import.meta.env.VITE_APP_URL || '').trim().replace(/\/+$/, '');
  const fallbackUserManifest = /^https:\/\/.+/i.test(configuredAppUrl)
    ? `${configuredAppUrl}/tonconnect-manifest.json`
    : DEFAULT_USER_MANIFEST_URL;

  if (typeof window === 'undefined') {
    return fallbackUserManifest;
  }

  if (isAdminRuntimeContext()) {
    const host = window.location.hostname.toLowerCase();
    if (isPrivatePreviewOrigin() || host.endsWith('.roxen-admin.pages.dev')) {
      return DEFAULT_ADMIN_MANIFEST_URL;
    }
    return `${window.location.origin}/tonconnect-manifest.json`;
  }

  const host = window.location.hostname.toLowerCase();
  if (
    isPrivatePreviewOrigin() ||
    host === 'roxen-protocol.pages.dev' ||
    host.endsWith('.roxen-protocol.pages.dev')
  ) {
    return fallbackUserManifest;
  }

  return `${window.location.origin}/tonconnect-manifest.json`;
}

function formatTonConnectError(err: unknown): Error {
  const rawName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const combined = `${rawName} ${rawMsg}`.toLowerCase();

  if (
    combined.includes('manifestcontent') ||
    combined.includes('manifest content') ||
    combined.includes('manifestnotfound') ||
    combined.includes('manifest not found')
  ) {
    if (isPrivatePreviewOrigin()) {
      return new Error(
        'TON wallet could not read tonconnect-manifest.json from a private localhost/preview origin. Open the deployed HTTPS website or configure a public Manifest URL in Admin Settings.',
      );
    }
    return new Error(
      'TON wallet rejected tonconnect-manifest.json. Ensure it is reachable over HTTPS with Access-Control-Allow-Origin: *.',
    );
  }

  if (combined.includes('userrejects') || combined.includes('reject') || combined.includes('cancel')) {
    return new Error('TON wallet request was cancelled in your wallet.');
  }

  return err instanceof Error ? err : new Error(rawMsg || 'Unable to connect TON wallet.');
}

export function getTonConnectUI(customManifestUrl?: string | null): TonConnectUI {
  if (typeof window === 'undefined') {
    throw new Error('TON Connect can only be initialized in a browser environment.');
  }
  const targetManifest = resolveManifestUrl(customManifestUrl);
  if (!tonConnectInstance || activeManifestUrl !== targetManifest) {
    activeManifestUrl = targetManifest;
    tonConnectInstance = new TonConnectUI({
      manifestUrl: targetManifest,
      restoreConnection: true,
      uiPreferences: {
        theme: THEME.DARK,
        borderRadius: 'm',
        colorsSet: {
          [THEME.DARK]: {
            connectButton: {
              background: '#0098EA',
              foreground: '#FFFFFF',
            },
            accent: '#00E5FF',
            background: {
              primary: '#060A2B',
              secondary: '#0B113D',
              segment: '#111952',
              qr: '#FFFFFF',
            },
            text: {
              primary: '#F4F6FF',
              secondary: '#A5B4FC',
            },
          },
        },
      },
    });
  }
  return tonConnectInstance;
}

function buildVerifiedWalletResult(wallet: Wallet, expectedNonce: string): WalletConnectionResult {
  const chain = wallet.account.chain;
  if (chain !== TON_MAINNET_CHAIN && chain !== TON_TESTNET_CHAIN) {
    throw new Error('Only The Open Network (TON) wallets are supported.');
  }
  const publicKey = wallet.account.publicKey?.trim() || '';
  if (!publicKey) {
    throw new Error('Connected TON wallet did not provide an Ed25519 public key.');
  }

  const tonProofItem = wallet.connectItems?.tonProof;
  if (!tonProofItem || !('proof' in tonProofItem) || !tonProofItem.proof) {
    throw new Error(
      'Wallet did not return a cryptographic tonProof signature. Reconnect and approve ownership verification.',
    );
  }
  if (tonProofItem.proof.payload !== expectedNonce) {
    throw new Error('Signed tonProof nonce mismatch. Please reconnect your TON wallet.');
  }

  const isTestnet = chain === TON_TESTNET_CHAIN;
  const friendlyAddress = toUserFriendlyAddress(wallet.account.address, isTestnet);
  const providerLabel = wallet.device?.appName || 'TON Wallet';
  const proof: TonProofPayload = {
    timestamp: tonProofItem.proof.timestamp,
    domain: {
      lengthBytes: tonProofItem.proof.domain.lengthBytes,
      value: tonProofItem.proof.domain.value,
    },
    signature: tonProofItem.proof.signature,
    payload: tonProofItem.proof.payload,
  };

  return {
    address: friendlyAddress,
    rawAddress: wallet.account.address,
    publicKey,
    chainId: chain,
    providerLabel,
    tonProof: proof,
    message: `TON Proof Verified\nDomain: ${proof.domain.value}\nTimestamp: ${proof.timestamp}\nPayload: ${proof.payload}\nWallet: ${friendlyAddress}`,
    signature: proof.signature,
  };
}

export function isValidTonAddress(address: string): boolean {
  const clean = address.trim();
  if (!clean) return false;
  try {
    Address.parse(clean);
    return true;
  } catch {
    return false;
  }
}

async function connectTonWalletInternal(params: {
  preferredWallet: TonWalletOption;
  forceReconnect: boolean;
  customManifestUrl?: string | null;
  nonceEndpoint: '/api/auth/wallet/nonce' | '/api/wallet/nonce';
  nonceScope: 'public' | 'user';
  nonceBody?: Record<string, unknown>;
}): Promise<WalletConnectionResult> {
  const {
    preferredWallet,
    forceReconnect,
    customManifestUrl,
    nonceEndpoint,
    nonceScope,
    nonceBody,
  } = params;

  const ui = getTonConnectUI(customManifestUrl);

  if (ui.connected || forceReconnect) {
    try {
      await ui.disconnect();
    } catch {
      // Ignore stale disconnect errors
    }
  }

  const { nonce } = await apiRequest<{ nonce: string; expiresAt: string }>(nonceEndpoint, {
    method: 'POST',
    body: nonceBody,
    scope: nonceScope,
  });

  if (!nonce) {
    throw new Error('Unable to obtain a verification challenge from server.');
  }

  ui.setConnectRequestParameters({
    state: 'ready',
    value: { tonProof: nonce },
  });

  return new Promise<WalletConnectionResult>((resolve, reject) => {
    let settled = false;
    let unsubStatus: (() => void) | null = null;
    let unsubModal: (() => void) | null = null;

    const cleanup = () => {
      if (unsubStatus) {
        unsubStatus();
        unsubStatus = null;
      }
      if (unsubModal) {
        unsubModal();
        unsubModal = null;
      }
    };

    unsubStatus = ui.onStatusChange(
      (wallet) => {
        if (settled || !wallet) return;
        settled = true;
        cleanup();
        try {
          resolve(buildVerifiedWalletResult(wallet, nonce));
        } catch (err) {
          void ui.disconnect();
          reject(formatTonConnectError(err));
        }
      },
      (tonErr) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          ui.closeModal();
        } catch {
          // Ignore modal close errors
        }
        reject(formatTonConnectError(tonErr));
      },
    );

    unsubModal = ui.onModalStateChange((state) => {
      if (settled) return;
      if (state.status === 'closed' && !ui.connected) {
        settled = true;
        cleanup();
        if (state.closeReason && state.closeReason !== 'action-cancelled') {
          reject(new Error(`TON wallet connection closed (${state.closeReason}).`));
        } else {
          reject(new Error('TON wallet connection was cancelled.'));
        }
      }
    });

    const openPromise =
      preferredWallet !== 'all' && typeof ui.openSingleWalletModal === 'function'
        ? ui.openSingleWalletModal(preferredWallet).catch(() => ui.openModal())
        : ui.openModal();

    openPromise.catch((err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(formatTonConnectError(err));
    });
  });
}

export async function connectTonWallet(
  preferredWallet: TonWalletOption = 'all',
  forceReconnect = false,
  customManifestUrl?: string | null,
): Promise<WalletConnectionResult> {
  return connectTonWalletInternal({
    preferredWallet,
    forceReconnect,
    customManifestUrl,
    nonceEndpoint: '/api/wallet/nonce',
    nonceScope: 'user',
    nonceBody: { purpose: 'BIND_WALLET' },
  });
}

export async function connectTonWalletForLogin(
  preferredWallet: TonWalletOption = 'all',
  customManifestUrl?: string | null,
): Promise<WalletConnectionResult> {
  return connectTonWalletInternal({
    preferredWallet,
    forceReconnect: true,
    customManifestUrl,
    nonceEndpoint: '/api/auth/wallet/nonce',
    nonceScope: 'public',
  });
}

async function ensureConnectedWalletForTx(
  expectedChainId?: string,
  customManifestUrl?: string | null,
): Promise<{ ui: TonConnectUI; senderAddress: string }> {
  const ui = getTonConnectUI(customManifestUrl);
  if (!ui.connected || !ui.wallet) {
    await connectTonWallet('all', false, customManifestUrl);
  }
  const wallet = ui.wallet;
  if (!wallet) {
    throw new Error('TON wallet is not connected.');
  }
  if (
    expectedChainId &&
    (expectedChainId === TON_MAINNET_CHAIN || expectedChainId === TON_TESTNET_CHAIN) &&
    wallet.account.chain !== expectedChainId
  ) {
    throw new Error(
      `Connected TON wallet is on the wrong network. Please switch to ${
        expectedChainId === TON_TESTNET_CHAIN ? 'TON Testnet' : 'TON Mainnet'
      }.`,
    );
  }
  return { ui, senderAddress: wallet.account.address };
}

export async function disconnectTonWallet(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const ui = getTonConnectUI();
    if (ui.connected) {
      await ui.disconnect();
    }
  } catch {
    // Ignore errors when disconnected
  }
}

function buildTextCommentBoc(comment: string): string {
  return beginCell().storeUint(0, 32).storeStringTail(comment).endCell().toBoc().toString('base64');
}

function toBaseUnits(amount: number, decimals: number): bigint {
  const factor = 10n ** BigInt(Math.max(0, Math.min(18, decimals)));
  const scaled = BigInt(Math.round(amount * 1_000_000));
  return (scaled * factor) / 1_000_000n;
}

/**
 * Initiates the 0.25 GRAM DUO activation transfer directly from the connected TON Connect wallet.
 * Supports both TEP-74 Jetton transfers (GRAM Jetton Master) and native TON test mode ('TON').
 */
export async function sendDuoActivationTransaction(
  intent: DuoPaymentIntent,
  customManifestUrl?: string | null,
): Promise<string> {
  if (!isValidTonAddress(intent.receiverAddress)) {
    throw new Error('Configured Protocol receiver address is not a valid TON address.');
  }

  const { ui, senderAddress } = await ensureConnectedWalletForTx(
    intent.tonChainId,
    customManifestUrl,
  );

  const isNativeTon = intent.gramJettonMaster.trim().toUpperCase() === 'TON';

  if (isNativeTon) {
    const amountNano = toBaseUnits(intent.amount, 9);
    const result = await ui.sendTransaction({
      validUntil: Math.floor(Date.now() / 1000) + 300,
      messages: [
        {
          address: intent.receiverAddress,
          amount: amountNano.toString(),
          payload: buildTextCommentBoc(intent.activationRef),
        },
      ],
    });
    if (!result?.boc) {
      throw new Error('TON wallet did not return a signed transaction BOC.');
    }
    return result.boc;
  }

  if (!intent.senderJettonWallet || !isValidTonAddress(intent.senderJettonWallet)) {
    throw new Error(
      `Your connected TON wallet does not have an active ${intent.assetSymbol} Jetton wallet on-chain yet. Deposit at least ${intent.amount} ${intent.assetSymbol} to your TON wallet and try again.`,
    );
  }

  const jettonAmount = toBaseUnits(intent.amount, intent.gramDecimals ?? 9);
  const forwardPayload = beginCell()
    .storeUint(0, 32)
    .storeStringTail(intent.activationRef)
    .endCell();

  const jettonTransferBody = beginCell()
    .storeUint(0x0f8a7ea5, 32) // TEP-74 Jetton transfer op
    .storeUint(0, 64) // query_id
    .storeCoins(jettonAmount)
    .storeAddress(Address.parse(intent.receiverAddress))
    .storeAddress(Address.parse(senderAddress))
    .storeBit(0) // no custom_payload
    .storeCoins(toNano('0.01')) // forward_ton_amount
    .storeBit(1) // store forward_payload as ref
    .storeRef(forwardPayload)
    .endCell()
    .toBoc()
    .toString('base64');

  const result = await ui.sendTransaction({
    validUntil: Math.floor(Date.now() / 1000) + 300,
    messages: [
      {
        address: intent.senderJettonWallet,
        amount: toNano('0.06').toString(),
        payload: jettonTransferBody,
      },
    ],
  });

  if (!result?.boc) {
    throw new Error('TON wallet did not return a signed transaction BOC.');
  }
  return result.boc;
}

/**
 * Sends the 0.01 TON on-chain claim verification message to the Protocol Wallet with the unique claimMemo.
 */
export async function sendNftMiningClaimTransaction(params: {
  protocolWallet: string;
  claimMemo: string;
  tonChainId?: string;
  customManifestUrl?: string | null;
}): Promise<string> {
  if (!isValidTonAddress(params.protocolWallet)) {
    throw new Error('Configured Admin Protocol Wallet is not a valid TON address.');
  }

  const { ui } = await ensureConnectedWalletForTx(params.tonChainId, params.customManifestUrl);
  const result = await ui.sendTransaction({
    validUntil: Math.floor(Date.now() / 1000) + 300,
    messages: [
      {
        address: params.protocolWallet.trim(),
        amount: toNano('0.01').toString(),
        payload: buildTextCommentBoc(params.claimMemo),
      },
    ],
  });

  if (!result?.boc) {
    throw new Error('TON wallet did not return a signed claim transaction BOC.');
  }
  return result.boc;
}

/**
 * Admin direct Jetton / TON payout trigger via TON Connect.
 */
export async function sendXrockDirectPayout(
  toAddress: string,
  amount: number,
  tonChainId?: string,
  customManifestUrl?: string | null,
): Promise<string> {
  if (!isValidTonAddress(toAddress)) {
    throw new Error('Recipient wallet is not a valid TON network address.');
  }
  const { ui } = await ensureConnectedWalletForTx(tonChainId, customManifestUrl);
  const amountNano = toBaseUnits(amount, 9);
  const result = await ui.sendTransaction({
    validUntil: Math.floor(Date.now() / 1000) + 300,
    messages: [
      {
        address: toAddress.trim(),
        amount: amountNano.toString(),
      },
    ],
  });
  if (!result?.boc) {
    throw new Error('TON wallet did not return a signed transaction BOC.');
  }
  return result.boc;
}
