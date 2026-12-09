import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  LogOut,
  Menu,
  UserPlus,
  X,
} from 'lucide-react';
import { RoxenMark } from '@shared/components/RoxenMark';
import {
  DUO_ACTIVATION_PRICE,
  getRewardTokenSymbol,
  GRAM_ACTIVATION_SPLIT,
  parseReferralParam,
  shortenAddress,
} from '@shared/domain';
import { lookupReferralByUserId } from '@shared/services/userService';
import type { TonWalletOption } from '@shared/blockchain';
import type { PlatformConfig, ReferralCodeDoc } from '@shared/types';
import { ConnectWalletModal } from './ConnectWalletModal';

interface AuthScreenProps {
  connectedWalletAddress: string | null;
  needsRegistration: boolean;
  isAuthenticated: boolean;
  currentUid: string | null;
  platformConfig: PlatformConfig | null;
  busyWallet: TonWalletOption | null;
  registerBusy: boolean;
  error: string | null;
  onClearError: () => void;
  onConnectTonWallet: (wallet: TonWalletOption) => Promise<void>;
  onCompleteRegistration: (refUserId: number | null) => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export function AuthScreen({
  connectedWalletAddress,
  needsRegistration,
  isAuthenticated,
  currentUid,
  platformConfig,
  busyWallet,
  registerBusy,
  error,
  onClearError,
  onConnectTonWallet,
  onCompleteRegistration,
  onDisconnect,
}: AuthScreenProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [refInput, setRefInput] = useState<string>(() => {
    const param = parseReferralParam();
    return param ? String(param) : '';
  });
  const [resolvedReferrer, setResolvedReferrer] = useState<ReferralCodeDoc | null>(null);
  const [refLookupState, setRefLookupState] = useState<'idle' | 'checking' | 'found' | 'not_found'>(
    'idle',
  );

  const brandName = platformConfig?.platformName || 'ROXEN';
  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const miningSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';

  // Close connect modal automatically once wallet connects & moves to registration
  useEffect(() => {
    if (needsRegistration && connectedWalletAddress) {
      setModalOpen(false);
    }
  }, [needsRegistration, connectedWalletAddress]);

  useEffect(() => {
    if (!isAuthenticated || !currentUid) return;
    const cleaned = refInput.trim();
    if (!cleaned || !/^[0-9]{1,12}$/.test(cleaned)) {
      setResolvedReferrer(null);
      setRefLookupState('idle');
      return;
    }

    const parsed = Number.parseInt(cleaned, 10);
    let cancelled = false;
    setRefLookupState('checking');

    const timer = window.setTimeout(async () => {
      try {
        const doc = await lookupReferralByUserId(parsed);
        if (cancelled) return;
        if (doc && doc.uid !== currentUid) {
          setResolvedReferrer(doc);
          setRefLookupState('found');
        } else {
          setResolvedReferrer(null);
          setRefLookupState('not_found');
        }
      } catch {
        if (!cancelled) {
          setResolvedReferrer(null);
          setRefLookupState('not_found');
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isAuthenticated, currentUid, refInput]);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = refInput.trim();
    const parsed =
      cleaned && /^[0-9]{1,12}$/.test(cleaned) ? Number.parseInt(cleaned, 10) : null;
    await onCompleteRegistration(parsed);
  };

  const scrollToOverview = () => {
    setMenuOpen(false);
    const el = document.getElementById('how-it-works');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const openConnectModal = () => {
    onClearError();
    setMenuOpen(false);
    setModalOpen(true);
  };

  // Step 2: Connected wallet completing first-time permanent User ID registration
  if (needsRegistration && isAuthenticated) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-5 text-[#F4F6FF]">
        <div className="w-full max-w-md roxen-glass rounded-[28px] p-7 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <RoxenMark logoUrl={platformConfig?.logoUrl} size={34} />
            <span className="font-display text-xl font-bold text-white">{brandName}</span>
          </div>

          <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-5">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold text-white">
                Complete registration
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                Verified wallet{' '}
                <span className="font-mono text-sky-300">
                  {shortenAddress(connectedWalletAddress)}
                </span>
                . Confirm your referrer User ID below — referral links are permanent once saved.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="referrer-id"
                className="block text-sm font-medium text-slate-200"
              >
                Referrer User ID (optional for root account)
              </label>
              <input
                id="referrer-id"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={refInput}
                onChange={(e) =>
                  setRefInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))
                }
                placeholder="e.g. 1 or 2"
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#050824] border border-cyan-400/30 text-white font-mono tabular-nums placeholder:text-slate-500 focus:outline-none focus:border-cyan-300"
              />
              {refLookupState === 'checking' && (
                <p className="text-xs text-slate-400">Verifying referrer User ID...</p>
              )}
              {refLookupState === 'found' && resolvedReferrer && (
                <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Verified referrer: {resolvedReferrer.displayName} · User ID{' '}
                    <span className="font-mono tabular-nums">{resolvedReferrer.userId}</span>
                  </span>
                </p>
              )}
              {refLookupState === 'not_found' && (
                <p className="text-xs text-amber-300">
                  No account found for User ID {refInput}. Clear this field to continue without a
                  referrer.
                </p>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/35 p-3.5 text-sm text-rose-200">
                {error}
              </div>
            )}

            <div className="space-y-3 pt-1">
              <button
                type="submit"
                disabled={
                  registerBusy ||
                  refLookupState === 'checking' ||
                  (refInput.trim().length > 0 && refLookupState === 'not_found')
                }
                className="roxen-btn-cyan w-full min-h-[48px] px-5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <span>
                  {registerBusy ? 'Assigning permanent User ID...' : `Create ${brandName} Account`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void onDisconnect()}
                className="w-full min-h-[44px] px-4 rounded-full border border-white/15 hover:border-white/30 text-sm text-slate-300 hover:text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Disconnect wallet
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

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
              onClick={openConnectModal}
              className="hidden md:inline-flex roxen-btn-cyan min-h-[38px] px-4 rounded-full text-xs font-semibold text-white items-center justify-center whitespace-nowrap cursor-pointer"
            >
              Connect Wallet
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
          <button
            type="button"
            onClick={openConnectModal}
            className="roxen-btn-cyan w-full min-h-[44px] mt-2 rounded-full text-sm font-semibold text-white cursor-pointer"
          >
            Connect Wallet
          </button>
        </div>
      )}

      {/* Centered Hero Section matching mobile-first reference */}
      <main className="flex-1 flex flex-col items-center px-5 sm:px-8 pt-14 sm:pt-24 pb-20">
        <section className="w-full max-w-2xl mx-auto text-center space-y-7">
          <div className="roxen-level-badge inline-flex items-center justify-center px-5 py-2 rounded-full text-xs sm:text-sm font-medium text-white">
            <span>{brandName} on TON · The Open Network referral &amp; mining</span>
          </div>

          <h1 className="font-display text-[36px] sm:text-[54px] lg:text-[62px] font-bold tracking-tight leading-[1.12] text-white drop-shadow-[0_4px_24px_rgba(0,212,255,0.22)]">
            <span className="block">Build your position.</span>
            <span className="block bg-gradient-to-r from-[#00F0FF] via-[#60A5FA] to-[#F048FF] bg-clip-text text-transparent">
              Grow your team.
            </span>
            <span className="block">Unlock more ways to earn.</span>
          </h1>

          <p className="text-[15px] sm:text-base text-indigo-100/80 leading-relaxed max-w-xl mx-auto">
            {brandName} combines DUO activation, direct referral networking, NFT Mining, and a
            30-day {gramSymbol} reward pool in one platform. Receive your permanent serial User ID
            and track every verified transaction directly from your dashboard.
          </p>

          {refInput && (
            <div className="inline-flex items-center gap-2 text-xs sm:text-sm text-[#00F0FF] font-mono tabular-nums">
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Referral link active · Invited by User ID {refInput}</span>
            </div>
          )}

          {/* Dual CTA Row */}
          <div className="flex flex-row items-center justify-center gap-3 sm:gap-4 pt-2 max-w-md mx-auto">
            <button
              type="button"
              onClick={openConnectModal}
              className="roxen-btn-cyan flex-1 min-h-[50px] px-5 sm:px-7 rounded-full text-sm sm:text-[15px] font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              Connect Wallet
            </button>
            <button
              type="button"
              onClick={scrollToOverview}
              className="roxen-btn-magenta flex-1 min-h-[50px] px-5 sm:px-7 rounded-full text-sm sm:text-[15px] font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              See how it works
            </button>
          </div>

          <p className="text-xs text-indigo-200/60 leading-relaxed max-w-md mx-auto">
            Connecting your wallet gives access to your {brandName} account. Transactions are
            confirmed separately in your wallet.
          </p>
        </section>

        {/* Below-the-fold Ecosystem Overview Card (NO fake stats, real protocol specs) */}
        <section
          id="how-it-works"
          className="w-full max-w-4xl mx-auto mt-16 sm:mt-24 roxen-glass rounded-[28px] p-6 sm:p-10 space-y-8"
        >
          <div className="text-center space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {brandName} Protocol Overview
            </h2>
            <p className="text-sm text-indigo-200/80 max-w-lg mx-auto">
              Verified on-chain mechanics with transparent allocation rules and zero simulated
              balances.
            </p>
          </div>

          <div id="duo-split" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="roxen-subcard-cyan rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">DUO Activation</p>
              <p className="font-mono tabular-nums text-xl font-bold text-white">
                {DUO_ACTIVATION_PRICE} {gramSymbol}
              </p>
              <p className="text-xs text-cyan-200/75">Single membership · No levels</p>
            </div>
            <div className="roxen-subcard-cyan rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">Direct Referrer</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#00F0FF]">
                {GRAM_ACTIVATION_SPLIT.directReferrer} {gramSymbol}
              </p>
              <p className="text-xs text-cyan-200/75">Active DUO required · Auto-sent</p>
            </div>
            <div className="roxen-subcard-magenta rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">2nd-Level Upline</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#F048FF]">
                {GRAM_ACTIVATION_SPLIT.secondLevelUpline} {gramSymbol}
              </p>
              <p className="text-xs text-fuchsia-200/75">Active DUO required · Auto-sent</p>
            </div>
            <div className="roxen-subcard-magenta rounded-2xl p-5 space-y-1.5">
              <p className="text-xs text-indigo-200/80">NFT Mining Pool</p>
              <p className="font-mono tabular-nums text-xl font-bold text-white">
                {GRAM_ACTIVATION_SPLIT.adminRewardPool} {gramSymbol}
              </p>
              <p className="text-xs text-fuchsia-200/75">Token price &amp; pool distribution</p>
            </div>
          </div>

          <div
            id="nft-levels"
            className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-white/8 text-left"
          >
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-300">01.</p>
              <h3 className="font-display text-base font-semibold text-white">
                Connect &amp; get your User ID
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Connect your TON wallet (Tonkeeper, Wallet in Telegram, or MyTonWallet) via TON
                Connect 2.0 to receive a permanent sequential User ID (User1, User2, User3...).
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-300">02.</p>
              <h3 className="font-display text-base font-semibold text-white">
                Activate DUO &amp; unlock Mining
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Verify your {DUO_ACTIVATION_PRICE} {gramSymbol} transfer to unlock NFT Mining
                Level 1 and accrue {miningSymbol} on a 24-hour schedule.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-300">03.</p>
              <h3 className="font-display text-base font-semibold text-white">
                Advance via direct partners
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Invite direct partners using your referral link to unlock higher NFT Mining levels
                (3, 8, 15, 24, 35, 48...) and participate in 30-day proportional {gramSymbol}{' '}
                distributions.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="py-6 px-6 text-center text-xs text-indigo-200/60 border-t border-cyan-400/15 flex items-center justify-center gap-3">
        <span>{brandName} · User Website</span>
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
        open={modalOpen}
        busyWallet={busyWallet}
        error={error}
        platformConfig={platformConfig}
        onClose={() => setModalOpen(false)}
        onSelectTonWallet={onConnectTonWallet}
      />
    </div>
  );
}
