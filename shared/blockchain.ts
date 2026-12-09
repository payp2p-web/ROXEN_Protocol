import {
  CHAIN,
  THEME,
  TonConnectUI,
  toUserFriendlyAddress,
  type Wallet,
} from '@tonconnect/ui';
import { DUO_ACTIVATION_PRICE, getMissingBlockchainConfig } from './domain';
import { invokeEdgeFunction } from './supabase';
import type { PlatformConfig, TonProofPayload } from './types';

export type TonWalletOption = 'tonkeeper' | 'telegram-wallet' | 'mytonwallet' | 'tonhub' | 'all';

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

export interface OnChainVerificationResult {
  verified: boolean;
  status: 'VERIFIED' | 'PENDING' | 'FAILED' | 'UNCONFIGURED' | 'INVALID';
  message: string;
  blockNumber?: number;
  fromAddress?: string;
  toAddress?: string;
  transferAmountRaw?: string;
}

const TON_MAINNET_CHAIN = CHAIN.MAINNET; // '-239'
const TON_TESTNET_CHAIN = CHAIN.TESTNET; // '-3'

let tonConnectInstance: TonConnectUI | null = null;
let activeManifestUrl: string | null = null;

export function isPrivatePreviewOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-')
  );
}

function resolveManifestUrl(customManifestUrl?: string | null): string {
  const trimmed = customManifestUrl?.trim();
  if (trimmed && /^https:\/\/.+\.json(\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
  if (typeof window === 'undefined') {
    return 'https://roxen.com/tonconnect-manifest.json';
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
        'TON wallet could not read tonconnect-manifest.json because this dev preview URL is private (returns 403 to external wallet apps). Publish the app to a public URL, or set a public HTTPS TON Connect Manifest URL in Admin Settings.',
      );
    }
    return new Error(
      'TON wallet rejected tonconnect-manifest.json. Ensure the file is publicly reachable over HTTPS with valid JSON and Access-Control-Allow-Origin: *.',
    );
  }

  if (combined.includes('userrejects') || combined.includes('reject') || combined.includes('cancel')) {
    return new Error('TON wallet connection was cancelled in your wallet.');
  }

  return err instanceof Error ? err : new Error(rawMsg || 'Unable to connect TON wallet.');
}

/**
 * Lazily initializes the singleton official TON Connect 2.0 UI client.
 * Exclusively supports The Open Network (TON) wallets.
 */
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
      'Wallet did not return a cryptographic tonProof signature. Reconnect and approve ownership verification in your TON wallet.',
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
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(clean)) return true;
  if (/^-?[0-9]+:[0-9a-fA-F]{64}$/.test(clean)) return true;
  return false;
}

/**
 * Connects a TON wallet and enforces signing a fresh single-use backend nonce (`wallet-nonce` Edge Function)
 * via TON Connect `ton_proof` so wallet ownership is cryptographically verified server-side.
 */
export async function connectTonWallet(
  preferredWallet: TonWalletOption = 'all',
  forceReconnect = false,
  customManifestUrl?: string | null,
  noncePurpose: 'LOGIN' | 'BIND_WALLET' = 'LOGIN',
): Promise<WalletConnectionResult> {
  const ui = getTonConnectUI(customManifestUrl);

  // Always disconnect an unverified or stale restored session when authenticating/binding
  // so the wallet produces a fresh Ed25519 signature over our backend nonce.
  if (ui.connected || forceReconnect) {
    try {
      await ui.disconnect();
    } catch {
      // Ignore disconnect cleanup error
    }
  }

  const { nonce } = await invokeEdgeFunction<{ nonce: string; expiresAt: string }>(
    'wallet-nonce',
    { purpose: noncePurpose },
  );

  if (!nonce) {
    throw new Error('Unable to obtain a verification challenge from Supabase.');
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

async function ensureConnectedForTx(customManifestUrl?: string | null): Promise<TonConnectUI> {
  const ui = getTonConnectUI(customManifestUrl);
  if (ui.connected && ui.wallet) {
    return ui;
  }
  await connectTonWallet('all', false, customManifestUrl, 'LOGIN');
  return ui;
}

export async function disconnectTonWallet(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const ui = getTonConnectUI();
    if (ui.connected) {
      await ui.disconnect();
    }
  } catch {
    // Ignore disconnect errors when no active wallet session exists
  }
}

export async function sendDuoActivationTransaction(
  _fromAddress: string,
  config: PlatformConfig | null,
): Promise<string> {
  const missing = getMissingBlockchainConfig(config);
  if (missing.length > 0 || !config) {
    throw new Error(
      `Cannot initiate TON transaction. Missing Admin configuration: ${missing.join(', ')}.`,
    );
  }
  const treasury = config.treasuryWalletAddress!.trim();
  if (!isValidTonAddress(treasury)) {
    throw new Error(
      'Configured treasury receiver wallet is not a valid TON address (expected EQ.../UQ... or 0:...). Update it in Admin Settings.',
    );
  }

  const ui = await ensureConnectedForTx(config.walletConnectProjectId);

  const expectedChain = config.chainId?.trim();
  if (
    expectedChain &&
    (expectedChain === TON_MAINNET_CHAIN || expectedChain === TON_TESTNET_CHAIN) &&
    ui.wallet?.account.chain !== expectedChain
  ) {
    throw new Error(
      `Connected TON wallet is on the wrong network. Please switch to ${
        expectedChain === TON_TESTNET_CHAIN ? 'TON Testnet' : 'TON Mainnet'
      }.`,
    );
  }

  const decimals = config.xrockDecimals ?? 9;
  const isNativeTon = config.xrockContractAddress!.trim().toUpperCase() === 'TON';
  const amountNano = isNativeTon
    ? (BigInt(Math.round(DUO_ACTIVATION_PRICE * 1_000_000)) * 10n ** BigInt(decimals)) / 1_000_000n
    : 50_000_000n;

  const result = await ui.sendTransaction({
    validUntil: Math.floor(Date.now() / 1000) + 300,
    messages: [
      {
        address: treasury,
        amount: amountNano.toString(),
      },
    ],
  });

  if (!result?.boc) {
    throw new Error('TON wallet did not return a signed transaction BOC.');
  }
  return result.boc.slice(0, 128);
}

export async function sendXrockDirectPayout(
  toAddress: string,
  amount: number,
  config: PlatformConfig | null,
): Promise<string> {
  if (!isValidTonAddress(toAddress)) {
    throw new Error('Recipient wallet is not a valid TON network address (EQ.../UQ...).');
  }
  if (!config?.xrockContractAddress?.trim()) {
    throw new Error('GRAM Jetton master address is not configured in Admin Settings.');
  }

  const ui = await ensureConnectedForTx(config.walletConnectProjectId);

  const decimals = config.xrockDecimals ?? 9;
  const isNativeTon = config.xrockContractAddress.trim().toUpperCase() === 'TON';
  const amountNano = isNativeTon
    ? (BigInt(Math.round(amount * 1_000_000)) * 10n ** BigInt(decimals)) / 1_000_000n
    : 50_000_000n;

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
  return result.boc.slice(0, 128);
}
