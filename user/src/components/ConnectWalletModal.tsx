import { useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, QrCode, X } from 'lucide-react';
import type { TonWalletOption } from '@shared/blockchain';
import { DUO_ACTIVATION_PRICE, getRewardTokenSymbol } from '@shared/domain';
import type { PlatformConfig } from '@shared/types';

interface ConnectWalletModalProps {
  open: boolean;
  busyWallet: TonWalletOption | null;
  error: string | null;
  platformConfig: PlatformConfig | null;
  onClose: () => void;
  onSelectTonWallet: (wallet: TonWalletOption) => Promise<void>;
}

function TonDiamondIcon({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="16" cy="16" r="15" fill="#0098EA" />
      <path
        d="M21.9 10.2H10.1C8.3 10.2 7.2 12.1 8.1 13.7L14.9 25.1C15.4 25.9 16.6 25.9 17.1 25.1L23.9 13.7C24.8 12.1 23.7 10.2 21.9 10.2ZM15 21.8L13.5 18.9L9.8 12.7C9.6 12.4 9.8 12 10.2 12H15V21.8ZM22.2 12.7L18.5 18.9L17 21.8V12H21.8C22.2 12 22.4 12.4 22.2 12.7Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function TonkeeperIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="9" fill="#10161F" />
      <path d="M16 7L6.5 11.4L16 15.8L25.5 11.4L16 7Z" fill="#45AEF5" />
      <path d="M6.5 11.4L16 25.5V15.8L6.5 11.4Z" fill="#2B89D6" />
      <path d="M25.5 11.4L16 25.5V15.8L25.5 11.4Z" fill="#1B66B2" />
    </svg>
  );
}

function TelegramWalletIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="9" fill="#0098EA" />
      <path
        d="M8.5 11.5C8.5 10.4 9.4 9.5 10.5 9.5H21.5C22.6 9.5 23.5 10.4 23.5 11.5V20.5C23.5 21.6 22.6 22.5 21.5 22.5H10.5C9.4 22.5 8.5 21.6 8.5 20.5V11.5Z"
        stroke="#FFFFFF"
        strokeWidth="1.8"
      />
      <rect x="17.5" y="14" width="6" height="4" rx="1.5" fill="#FFFFFF" />
      <circle cx="19.5" cy="16" r="1" fill="#0098EA" />
    </svg>
  );
}

function MyTonWalletIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="9" fill="#1E66F5" />
      <path
        d="M16 7.5L8.2 12.2L16 24.5L23.8 12.2L16 7.5ZM16 10.1L20.8 13L16 20.5L11.2 13L16 10.1Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function ConnectWalletModal({
  open,
  busyWallet,
  error,
  platformConfig,
  onClose,
  onSelectTonWallet,
}: ConnectWalletModalProps) {
  const [showTerms, setShowTerms] = useState(false);

  if (!open) return null;

  const brandName = platformConfig?.platformName || 'ROXEN';
  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const isBusy = busyWallet !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-wallet-title"
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
    >
      {/* Deep midnight navy blurred backdrop */}
      <div
        className="fixed inset-0 bg-[#030519]/85 backdrop-blur-md"
        onClick={() => {
          if (!isBusy) {
            setShowTerms(false);
            onClose();
          }
        }}
      />

      {/* Centered TON-Only Connect Wallet Card */}
      <div className="relative z-10 w-full max-w-[420px] roxen-glass rounded-[24px] p-6 sm:p-7 text-white">
        <button
          type="button"
          aria-label="Close modal"
          disabled={isBusy}
          onClick={() => {
            setShowTerms(false);
            onClose();
          }}
          className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center text-cyan-100/80 hover:text-white hover:bg-cyan-400/15 transition-colors cursor-pointer disabled:opacity-40"
        >
          <X className="w-5 h-5" />
        </button>

        {!showTerms ? (
          <div className="space-y-5">
            <div className="flex flex-col items-center text-center space-y-2 pt-1">
              <TonDiamondIcon size={40} />
              <h2
                id="connect-wallet-title"
                className="font-display text-[22px] font-bold text-white tracking-tight"
              >
                Connect TON Wallet
              </h2>
              <p className="text-xs text-cyan-200/80">
                The Open Network (TON) wallets only · Powered by TON Connect
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSelectTonWallet('tonkeeper')}
                className="roxen-subcard-cyan w-full min-h-[54px] px-4 rounded-2xl hover:brightness-115 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <TonkeeperIcon />
                  <span>
                    <span className="block text-[15px] font-semibold text-white leading-tight">
                      Tonkeeper
                    </span>
                    <span className="block text-[11px] text-cyan-200/75">Popular TON wallet</span>
                  </span>
                </span>
                {busyWallet === 'tonkeeper' && (
                  <Loader2 className="w-4 h-4 text-[#00F0FF] animate-spin shrink-0" />
                )}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSelectTonWallet('telegram-wallet')}
                className="roxen-subcard-cyan w-full min-h-[54px] px-4 rounded-2xl hover:brightness-115 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <TelegramWalletIcon />
                  <span>
                    <span className="block text-[15px] font-semibold text-white leading-tight">
                      Wallet in Telegram
                    </span>
                    <span className="block text-[11px] text-cyan-200/75">Built-in TON wallet</span>
                  </span>
                </span>
                {busyWallet === 'telegram-wallet' && (
                  <Loader2 className="w-4 h-4 text-[#00F0FF] animate-spin shrink-0" />
                )}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSelectTonWallet('mytonwallet')}
                className="roxen-subcard-magenta w-full min-h-[54px] px-4 rounded-2xl hover:brightness-115 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <MyTonWalletIcon />
                  <span>
                    <span className="block text-[15px] font-semibold text-white leading-tight">
                      MyTonWallet
                    </span>
                    <span className="block text-[11px] text-fuchsia-200/75">Web &amp; mobile TON</span>
                  </span>
                </span>
                {busyWallet === 'mytonwallet' && (
                  <Loader2 className="w-4 h-4 text-[#F048FF] animate-spin shrink-0" />
                )}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSelectTonWallet('all')}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-[#050824]/90 border border-cyan-400/30 hover:border-cyan-300/65 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <QrCode className="w-5 h-5 text-[#00F0FF] shrink-0" />
                  <span className="text-sm font-medium text-cyan-100">
                    All TON Wallets &amp; QR Code
                  </span>
                </span>
                {busyWallet === 'all' && (
                  <Loader2 className="w-4 h-4 text-[#00F0FF] animate-spin shrink-0" />
                )}
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-950/45 p-3.5 text-xs text-rose-100 leading-relaxed flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <p className="break-words min-w-0">{error}</p>
              </div>
            )}

            <p className="text-center text-xs sm:text-[13px] text-indigo-100/75 leading-relaxed pt-1">
              By connecting your TON wallet, I agree to the
              <br />
              <button
                type="button"
                onClick={() => setShowTerms(true)}
                className="text-[#00F0FF] font-semibold hover:underline cursor-pointer mt-0.5"
              >
                Terms of Service
              </button>
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setShowTerms(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-200 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Connect TON Wallet
            </button>
            <h2 className="font-display text-lg font-semibold text-white">
              {brandName} Terms of Service
            </h2>
            <div className="space-y-2.5 text-xs text-indigo-100/80 leading-relaxed max-h-60 overflow-y-auto pr-1">
              <p>
                1. Only The Open Network (TON) wallets (such as Tonkeeper, Wallet in Telegram,
                MyTonWallet, and Tonhub) are supported via TON Connect 2.0. No gas fee or transfer
                occurs during sign-in.
              </p>
              <p>
                2. Every account receives a permanent sequential User ID. Referral relationships are
                permanent once registered and cannot be reassigned.
              </p>
              <p>
                3. DUO Program activation requires a real verified on-chain transfer of{' '}
                {DUO_ACTIVATION_PRICE} {gramSymbol} on the TON network. Referral {gramSymbol} rewards
                require an active DUO membership and are routed directly to your connected TON wallet
                with no manual withdrawal step.
              </p>
              <p>
                4. NFT Mining accrues ROXEN coin. ROXEN mining rates, airdrop campaigns, and 30-day{' '}
                {gramSymbol} pool distributions carry no guaranteed fixed exchange rate or monetary
                value.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
