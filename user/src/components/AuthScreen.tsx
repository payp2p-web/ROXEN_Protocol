import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Menu,
  Send,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type { TonWalletOption } from '@shared/blockchain';
import { RoxenMark } from '@shared/components/RoxenMark';
import {
  DUO_ACTIVATION_PRICE,
  getRewardTokenSymbol,
  GRAM_ACTIVATION_SPLIT,
  parseReferralParam,
} from '@shared/domain';
import { lookupReferralByUserId } from '@shared/services/userService';
import { openTelegramLink } from '@shared/telegram';
import type { PlatformConfig, ReferralCodeDoc } from '@shared/types';
import { ConnectWalletModal } from './ConnectWalletModal';

interface AuthScreenProps {
  platformConfig: PlatformConfig | null;
  walletModalOpen: boolean;
  busyWallet: TonWalletOption | null;
  error: string | null;
  errorSource?: 'wallet' | 'telegram' | null;
  onOpenWalletModal: () => void;
  onCloseWalletModal: () => void;
  onSelectTonWallet: (wallet: TonWalletOption) => Promise<void>;
}

export function AuthScreen({
  platformConfig,
  walletModalOpen,
  busyWallet,
  error,
  errorSource,
  onOpenWalletModal,
  onCloseWalletModal,
  onSelectTonWallet,
}: AuthScreenProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [refId] = useState<number | null>(() => parseReferralParam());
  const [resolvedReferrer, setResolvedReferrer] = useState<ReferralCodeDoc | null>(null);

  const brandName = platformConfig?.platformName || 'ROXEN';
  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const miningSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';
  const authBusy = busyWallet !== null;
  const botUsername = platformConfig?.telegramBotUsername?.trim().replace(/^@+/, '') || '';
  const telegramBotUrl = botUsername
    ? `https://t.me/${botUsername}?startapp=${refId ? `ref_${refId}` : 'home'}`
    : '';

  useEffect(() => {
    if (!refId) return;
    let cancelled = false;
    void lookupReferralByUserId(refId)
      .then((doc) => {
        if (!cancelled) setResolvedReferrer(doc);
      })
      .catch(() => {
        // Ignore preview error
      });
    return () => {
      cancelled = true;
    };
  }, [refId]);

  const scrollToOverview = () => {
    setMenuOpen(false);
    const el = document.getElementById('how-it-works');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const handlePrimaryAction = () => {
    setMenuOpen(false);
    onOpenWalletModal();
  };

  return (
    <div className="min-h-dvh flex flex-col text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-5 sm:px-8 border-b roxen-glass-bar">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <RoxenMark logoUrl={platformConfig?.logoUrl} size={30} />
            <span className="font-display text-xl font-bold tracking-tight text-white">
              {brandName}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <button
              type="button"
              onClick={scrollToOverview}
              className="hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              Overview
            </button>
            <a
              href="#duo-split"
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              DUO Program
            </a>
            <a
              href="#nft-levels"
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              NFT Mining
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              disabled={authBusy}
              className="hidden md:inline-flex roxen-btn-cyan min-h-[38px] px-4 rounded-full text-xs font-semibold text-white items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{authBusy ? 'Connecting...' : 'Connect TON Wallet'}</span>
            </button>
            <button
              type="button"
              aria-label="Toggle menu"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="md:hidden w-10 h-10 flex items-center justify-center text-white cursor-pointer"
            >
              {menuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Dropdown Menu */}
      {menuOpen && (
        <div className="md:hidden fixed inset-x-0 top-14 z-20 bg-[#05092A]/96 backdrop-blur-xl border-b border-cyan-400/25 px-6 py-5 space-y-3">
          <button
            type="button"
            onClick={scrollToOverview}
            className="block w-full text-left py-2 text-sm text-indigo-100 hover:text-white cursor-pointer"
          >
            See how it works
          </button>
          <a
            href="#duo-split"
            onClick={() => setMenuOpen(false)}
            className="block py-2 text-sm text-indigo-100 hover:text-white"
          >
            DUO Program ({DUO_ACTIVATION_PRICE} {gramSymbol})
          </a>
          <a
            href="#nft-levels"
            onClick={() => setMenuOpen(false)}
            className="block py-2 text-sm text-indigo-100 hover:text-white"
          >
            NFT Mining Levels
          </a>
          {telegramBotUrl && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                openTelegramLink(telegramBotUrl);
              }}
              className="w-full min-h-[42px] rounded-full border border-cyan-400/40 text-sm font-semibold text-cyan-200 hover:text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Continue in Telegram</span>
            </button>
          )}
          <button
            type="button"
            onClick={handlePrimaryAction}
            className="roxen-btn-cyan w-full min-h-[44px] mt-2 rounded-full text-sm font-semibold text-white cursor-pointer"
          >
            Connect TON Wallet
          </button>
        </div>
      )}

      {/* Centered Hero Section preserving ROXEN visual system */}
      <main className="flex-1 flex flex-col items-center px-5 sm:px-8 pt-14 sm:pt-24 pb-20">
        <section className="w-full max-w-2xl mx-auto text-center space-y-7">
          <div className="roxen-level-badge inline-flex items-center justify-center px-5 py-2 rounded-full text-xs sm:text-sm font-medium text-white">
            <span>{brandName} on TON · Web3 Referral &amp; NFT Mining</span>
          </div>

          <h1 className="font-display text-[36px] sm:text-[54px] lg:text-[62px] font-bold tracking-tight leading-[1.12] text-white drop-shadow-[0_4px_24px_rgba(0,212,255,0.22)]">
            <span className="block">Build your position.</span>
            <span className="block bg-gradient-to-r from-[#00F0FF] via-[#60A5FA] to-[#F048FF] bg-clip-text text-transparent">
              Grow your team.
            </span>
            <span className="block">Unlock more ways to earn.</span>
          </h1>

          <p className="text-[15px] sm:text-base text-indigo-100/80 leading-relaxed max-w-xl mx-auto">
            {brandName} combines cryptographic TON Connect sign-in, DUO activation on TON,
            30-day NFT Mining ({miningSymbol}), and automated {gramSymbol} referral distributions in
            one unified Web3 dashboard.
          </p>

          {refId && (
            <div className="inline-flex items-center gap-2 text-xs sm:text-sm text-[#00F0FF] font-mono tabular-nums">
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>
                Referral link active · Invited by{' '}
                {resolvedReferrer ? `${resolvedReferrer.displayName} (ID ${refId})` : `ID ${refId}`}
              </span>
            </div>
          )}

          {error && !walletModalOpen && (
            <div className="max-w-lg mx-auto rounded-2xl border border-rose-400/40 bg-rose-950/45 p-4 text-xs sm:text-sm text-rose-100 text-left flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-white">
                  {errorSource === 'telegram'
                    ? 'Telegram Mini App Verification'
                    : 'TON Wallet Verification'}
                </p>
                <p className="text-rose-100/90 leading-relaxed">{error}</p>
              </div>
            </div>
          )}

          {/* Dual CTA Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 sm:gap-4 pt-2 max-w-lg mx-auto">
            <button
              type="button"
              onClick={handlePrimaryAction}
              disabled={authBusy}
              className="roxen-btn-cyan flex-1 min-h-[50px] px-5 sm:px-7 rounded-full text-sm sm:text-[15px] font-semibold text-white whitespace-nowrap inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {authBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Wallet...</span>
                </>
              ) : (
                <>
                  <Wallet className="w-4 h-4" />
                  <span>Connect TON Wallet</span>
                </>
              )}
            </button>
            {telegramBotUrl && (
              <button
                type="button"
                onClick={() => openTelegramLink(telegramBotUrl)}
                className="min-h-[50px] px-5 sm:px-6 rounded-full border border-cyan-400/45 bg-[#061036]/80 hover:border-cyan-300 text-sm sm:text-[15px] font-semibold text-cyan-100 hover:text-white whitespace-nowrap inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4 text-[#00F0FF]" />
                <span>Continue in Telegram</span>
              </button>
            )}
            <button
              type="button"
              onClick={scrollToOverview}
              className="roxen-btn-magenta flex-1 min-h-[50px] px-5 sm:px-7 rounded-full text-sm sm:text-[15px] font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              See how it works
            </button>
          </div>
        </section>

        {/* Below-the-fold Ecosystem Overview Card */}
        <section
          id="how-it-works"
          className="w-full max-w-4xl mx-auto mt-16 sm:mt-24 roxen-glass rounded-[28px] p-6 sm:p-10 space-y-8"
        >
          <div className="text-center space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {brandName} Protocol Overview
            </h2>
            <p className="text-sm text-indigo-200/80 max-w-lg mx-auto">
              Verified on-chain TON mechanics with transparent split rules and real Cloudflare D1
              accounting.
            </p>
          </div>

          <div id="duo-split" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="roxen-subcard-cyan rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">DUO Activation</p>
              <p className="font-mono tabular-nums text-xl font-bold text-white">
                {DUO_ACTIVATION_PRICE} {gramSymbol}
              </p>
              <p className="text-xs text-cyan-200/75">Single membership · On-chain TON</p>
            </div>
            <div className="roxen-subcard-cyan rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">Direct Referrer</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#00F0FF]">
                {GRAM_ACTIVATION_SPLIT.directReferrer} {gramSymbol}
              </p>
              <p className="text-xs text-cyan-200/75">Active DUO required</p>
            </div>
            <div className="roxen-subcard-magenta rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">2nd-Level Upline</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#F048FF]">
                {GRAM_ACTIVATION_SPLIT.secondLevelUpline} {gramSymbol}
              </p>
              <p className="text-xs text-fuchsia-200/75">Active DUO required</p>
            </div>
            <div className="roxen-subcard-magenta rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">NFT Mining Pool</p>
              <p className="font-mono tabular-nums text-xl font-bold text-white">
                {GRAM_ACTIVATION_SPLIT.adminRewardPool} {gramSymbol}
              </p>
              <p className="text-xs text-fuchsia-200/75">Pool reserve &amp; rewards</p>
            </div>
          </div>

          <div
            id="nft-levels"
            className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-white/8 text-left"
          >
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-300">01.</p>
              <h3 className="font-display text-base font-semibold text-white">
                TON Wallet Web3 Identity
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Sign in securely on the web using Tonkeeper, MyTonWallet, or any TON Connect
                wallet to receive a permanent sequential Member ID (1, 2, 3...).
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-300">02.</p>
              <h3 className="font-display text-base font-semibold text-white">
                Activate DUO via TON Connect
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Send {DUO_ACTIVATION_PRICE} {gramSymbol} directly inside the DUO card using TON
                Connect. Automatic RPC verification activates DUO and unlocks your 30-day NFT Mining
                cycle.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-300">03.</p>
              <h3 className="font-display text-base font-semibold text-white">
                30-Day Mining &amp; Tasks
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Track your 30-day Asia/Dhaka mining countdown, complete verified tasks for extra{' '}
                {miningSymbol}, and invite direct partners to grow your NFT level.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="py-6 px-6 text-center text-xs text-indigo-200/60 border-t border-cyan-400/15 flex items-center justify-center gap-3">
        <span>{brandName} · Web3 TON Protocol</span>
        {import.meta.env.VITE_STANDALONE_USER !== 'true' && (
          <>
            <span aria-hidden="true">·</span>
            <a
              href="/admin/"
              className="text-cyan-300 hover:text-white transition-colors"
            >
              Open Admin Console
            </a>
          </>
        )}
      </footer>

      <ConnectWalletModal
        open={walletModalOpen}
        busyWallet={busyWallet}
        error={error}
        platformConfig={platformConfig}
        onClose={onCloseWalletModal}
        onSelectTonWallet={onSelectTonWallet}
      />
    </div>
  );
}
