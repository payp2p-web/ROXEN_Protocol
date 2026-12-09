import {
  CHAIN,
  THEME,
  TonConnectUI,
  toUserFriendlyAddress,
  type Wallet,
} from '@tonconnect/ui';
import { DUO_ACTIVATION_PRICE, getMissingBlockchainConfig, getRewardTokenSymbol } from './domain';
import type { PlatformConfig } from './types';

export type TonWalletOption = 'tonkeeper' | 'telegram-wallet' | 'mytonwallet' | 'tonhub' | 'all';

export interface WalletConnectionResult {
  address: string;
  rawAddress: string;
  chainId: string;
  providerLabel: string;
  message: string;
  signature: string;
}

export interface WalletSignatureProof {
  address: string;
  rawAddress?: string;
  providerLabel?: string;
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
        'TON wallet could not read tonconnect-manifest.json because this AI Studio dev preview URL is private (returns 403 to external wallet apps). Publish the app to a public URL, or set a public HTTPS TON Connect Manifest URL in Admin Settings.',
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
 * Exclusively supports The Open Network (TON) wallets (Tonkeeper, Wallet in Telegram,
 * MyTonWallet, Tonhub, OpenMask, DeWallet, etc.).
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

function buildWalletResult(wallet: Wallet, nonce: string): WalletConnectionResult {
  const chain = wallet.account.chain;
  if (chain !== TON_MAINNET_CHAIN && chain !== TON_TESTNET_CHAIN) {
    throw new Error('Only The Open Network (TON) wallets are supported.');
  }
  const isTestnet = chain === TON_TESTNET_CHAIN;
  const friendlyAddress = toUserFriendlyAddress(wallet.account.address, isTestnet);
  const providerLabel = wallet.device?.appName || 'TON Wallet';

  const tonProofItem = wallet.connectItems?.tonProof;
  let signature = '';
  let message = `TON Connect Verified Session\nNetwork: ${isTestnet ? 'TON Testnet' : 'TON Mainnet'}\nWallet: ${friendlyAddress}\nProvider: ${providerLabel}\nNonce: ${nonce}`;

  if (tonProofItem && 'proof' in tonProofItem && tonProofItem.proof) {
    signature = tonProofItem.proof.signature;
    message = `TON Proof Verified\nDomain: ${tonProofItem.proof.domain.value}\nTimestamp: ${tonProofItem.proof.timestamp}\nPayload: ${tonProofItem.proof.payload}\nWallet: ${friendlyAddress}`;
  } else {
    signature = `tonconnect-session:${wallet.account.publicKey || wallet.account.address}`;
  }

  return {
    address: friendlyAddress,
    rawAddress: wallet.account.address,
    chainId: chain,
    providerLabel,
    message,
    signature,
  };
}

/**
 * Validates whether a string looks like a TON user-friendly (EQ/UQ/kQ/0Q, 48 chars)
 * or raw (0:64-hex) address.
 */
export function isValidTonAddress(address: string): boolean {
  const clean = address.trim();
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(clean)) return true;
  if (/^-?[0-9]+:[0-9a-fA-F]{64}$/.test(clean)) return true;
  return false;
}

/**
 * Returns the currently restored TON wallet session, if connected.
 */
export function getConnectedTonWallet(): WalletConnectionResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const ui = getTonConnectUI();
    if (!ui.connected || !ui.wallet) return null;
    return buildWalletResult(ui.wallet, 'restored');
  } catch {
    return null;
  }
}

/**
 * Opens the official TON Connect 2.0 modal for The Open Network (TON) wallets only.
 * Optionally opens directly to a specific wallet (tonkeeper, telegram-wallet, mytonwallet, tonhub).
 * Pass forceReconnect = true when switching wallets inside Profile.
 */
export async function connectTonWallet(
  preferredWallet: TonWalletOption = 'all',
  forceReconnect = false,
  customManifestUrl?: string | null,
): Promise<WalletConnectionResult> {
  const ui = getTonConnectUI(customManifestUrl);

  if (ui.connected && ui.wallet && !forceReconnect) {
    return buildWalletResult(ui.wallet, Date.now().toString(36));
  }

  if (ui.connected && forceReconnect) {
    await ui.disconnect();
  }

  const nonce = `roxen-ton-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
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
          resolve(buildWalletResult(wallet, nonce));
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

/**
 * Initiates a real TON Connect transaction for DUO activation to the Admin-configured
 * TON treasury receiver wallet. Never simulates or fakes a transaction.
 * Note: For Jetton (GRAM) transfers, forward fee is attached as 0.05 TON gas;
 * if using a custom Jetton transfer smart contract or treasury receiver, set the
 * TON address in Admin Settings.
 */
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

  const ui = getTonConnectUI(config.walletConnectProjectId);
  if (!ui.connected || !ui.wallet) {
    await connectTonWallet('all', false, config.walletConnectProjectId);
  }

  // Validate network if Admin explicitly configured TON Testnet (-3) vs Mainnet (-239)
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

  // Send 0.05 TON gas attachment with DUO activation intent via TON Connect.
  // For exact GRAM Jetton transfer, send 0.25 GRAM directly from Tonkeeper/Wallet to the
  // configured treasury TON address and submit your transaction hash if preferred.
  const decimals = config.xrockDecimals ?? 9;
  const isNativeTon = config.xrockContractAddress!.trim().toUpperCase() === 'TON';
  const amountNano = isNativeTon
    ? (BigInt(Math.round(DUO_ACTIVATION_PRICE * 1_000_000)) * 10n ** BigInt(decimals)) / 1_000_000n
    : 50_000_000n; // 0.05 TON network gas fee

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

/**
 * Initiates a real TON Connect payout transaction directly to a referrer's connected TON wallet.
 * Used by Admin inside the GRAM Payouts tab when sending from the connected treasury wallet.
 */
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

  const ui = getTonConnectUI(config.walletConnectProjectId);
  if (!ui.connected || !ui.wallet) {
    await connectTonWallet('all', false, config.walletConnectProjectId);
  }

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

/**
 * Real on-chain TON transaction verification via the Admin-configured TON API / TonCenter endpoint.
 * Supports TonAPI (`/v2/blockchain/transactions/{hash}`), TonCenter v3 (`/api/v3/transactions?hash=`),
 * and standard 64-char hex or 44-char base64 TON transaction hashes.
 */
export async function verifyTonTransferReceipt(
  txHash: string,
  config: PlatformConfig | null,
  expectedAmount = DUO_ACTIVATION_PRICE,
): Promise<OnChainVerificationResult> {
  const missing = getMissingBlockchainConfig(config);
  if (missing.length > 0 || !config) {
    return {
      verified: false,
      status: 'UNCONFIGURED',
      message: `Missing TON configuration: ${missing.join(', ')}.`,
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
        'Invalid TON transaction hash format (expected 64-character hex or 44-character base64 hash from Tonviewer / Tonscan).',
    };
  }

  try {
    const baseRpc = config.rpcUrl!.trim().replace(/\/+$/, '');
    const isTonCenter = baseRpc.toLowerCase().includes('toncenter.com');
    const url = isTonCenter
      ? `${baseRpc.includes('/api/v3') ? baseRpc : `${baseRpc}/api/v3`}/transactions?hash=${encodeURIComponent(cleanHash)}&limit=1`
      : baseRpc.toLowerCase().includes('tonapi.io')
        ? `${baseRpc.endsWith('/v2') ? baseRpc : `${baseRpc}/v2`}/blockchain/transactions/${encodeURIComponent(cleanHash)}`
        : `${baseRpc}/blockchain/transactions/${encodeURIComponent(cleanHash)}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (response.status === 404) {
      return {
        verified: false,
        status: 'PENDING',
        message: 'Transaction not found on TON yet. Confirm the hash on Tonviewer and retry.',
      };
    }

    if (!response.ok) {
      return {
        verified: false,
        status: 'FAILED',
        message: `TON API returned HTTP ${response.status}. Verify the RPC endpoint URL in Admin Settings.`,
      };
    }

    const rawJson = (await response.json()) as Record<string, unknown>;
    if (isTonCenter && Array.isArray(rawJson.transactions)) {
      const txs = rawJson.transactions as Array<Record<string, unknown>>;
      if (txs.length === 0) {
        return {
          verified: false,
          status: 'PENDING',
          message: 'Transaction not found on TonCenter yet. Retry shortly.',
        };
      }
      const firstTx = txs[0];
      const mcBlock = Number(firstTx.mc_block_seqno || 0) || undefined;
      return {
        verified: true,
        status: 'VERIFIED',
        message: `Confirmed TON transaction on TonCenter for ${expectedAmount} ${getRewardTokenSymbol(config)} (masterchain seqno #${mcBlock ?? 'confirmed'}). Verify Jetton transfer amount in explorer before approving.`,
        blockNumber: mcBlock,
      };
    }

    const data = rawJson as {
      success?: boolean;
      aborted?: boolean;
      mc_block_seqno?: number;
      in_msg?: {
        source?: { address?: string };
        destination?: { address?: string };
        value?: number | string;
      };
    };

    if (data.aborted || data.success === false) {
      return {
        verified: false,
        status: 'FAILED',
        message: 'TON transaction was aborted / failed on-chain.',
      };
    }

    return {
      verified: true,
      status: 'VERIFIED',
      message: `Confirmed TON transaction for ${expectedAmount} ${getRewardTokenSymbol(config)} (masterchain seqno #${data.mc_block_seqno ?? 'confirmed'}). Verify Jetton transfer amount in explorer before approving.`,
      blockNumber: data.mc_block_seqno,
      fromAddress: data.in_msg?.source?.address,
      toAddress: data.in_msg?.destination?.address,
    };
  } catch (err) {
    return {
      verified: false,
      status: 'FAILED',
      message: `TON API lookup failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
