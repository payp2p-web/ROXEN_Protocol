import { useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Gift,
  Link2,
  Pickaxe,
  Settings,
  ShieldCheck,
  User as UserIcon,
  Users,
  Wallet,
} from 'lucide-react';
import { sendDuoActivationTransaction } from '@shared/blockchain';
import { UserAvatar } from '@shared/components/RoxenMark';
import {
  buildExplorerTxUrl,
  buildReferralUrl,
  DUO_ACTIVATION_PRICE,
  formatTimestamp,
  formatTokenAmount,
  formatTransactionType,
  getMissingBlockchainConfig,
  getNftProgressionSummary,
  getRewardTokenSymbol,
  GRAM_ACTIVATION_SPLIT,
  shortenAddress,
  shortenHash,
} from '@shared/domain';
import { submitPendingDuoActivation } from '@shared/services/userService';
import {
  type AirdropCampaign,
  DuoStatus,
  type MiningRatesConfig,
  type PlatformConfig,
  type TransactionRecord,
  TransactionStatus,
  type UserProfile,
} from '@shared/types';

interface HomeViewProps {
  profile: UserProfile;
  platformConfig: PlatformConfig | null;
  miningRates: MiningRatesConfig | null;
  transactions: TransactionRecord[];
  activeCampaigns: AirdropCampaign[];
  onNavigate: (tab: 'home' | 'team' | 'mining' | 'profile') => void;
  onRefresh: () => Promise<void>;
}

function NeonCrystalArtwork() {
  return (
    <svg
      viewBox="0 0 180 140"
      fill="none"
      aria-hidden="true"
      className="w-28 h-24 sm:w-40 sm:h-32 shrink-0 select-none drop-shadow-[0_0_22px_rgba(0,229,255,0.6)]"
    >
      <defs>
        <linearGradient id="crystalLeft" x1="90" y1="14" x2="48" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F7FF" />
          <stop offset="48%" stopColor="#6D7BFF" />
          <stop offset="100%" stopColor="#B829FF" />
        </linearGradient>
        <linearGradient id="crystalRight" x1="90" y1="14" x2="132" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="42%" stopColor="#00E5FF" />
          <stop offset="100%" stopColor="#0066FF" />
        </linearGradient>
        <linearGradient id="crystalBottomLeft" x1="48" y1="72" x2="90" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9B3BFF" />
          <stop offset="100%" stopColor="#1D2BFF" />
        </linearGradient>
        <linearGradient id="crystalBottomRight" x1="132" y1="72" x2="90" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00D9FF" />
          <stop offset="100%" stopColor="#0044CC" />
        </linearGradient>
        <linearGradient id="orbitMagenta" x1="16" y1="50" x2="164" y2="95" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3BFF" />
          <stop offset="50%" stopColor="#8B2CFF" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
        <linearGradient id="orbitCyan" x1="158" y1="42" x2="22" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00F5FF" />
          <stop offset="50%" stopColor="#3B82F6" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#FF3BFF" />
        </linearGradient>
      </defs>

      {/* Ambient Back Glow */}
      <ellipse cx="90" cy="72" rx="60" ry="38" fill="#00D4FF" fillOpacity="0.16" />
      <ellipse cx="82" cy="74" rx="46" ry="26" fill="#E92CFF" fillOpacity="0.16" />

      {/* Orbiting Neon Rings */}
      <ellipse
        cx="90"
        cy="76"
        rx="74"
        ry="26"
        transform="rotate(-14 90 76)"
        stroke="url(#orbitMagenta)"
        strokeWidth="2"
        strokeOpacity="0.9"
      />
      <ellipse
        cx="90"
        cy="74"
        rx="62"
        ry="21"
        transform="rotate(14 90 74)"
        stroke="url(#orbitCyan)"
        strokeWidth="1.6"
        strokeOpacity="0.85"
      />
      <ellipse
        cx="90"
        cy="78"
        rx="52"
        ry="15"
        transform="rotate(-5 90 78)"
        stroke="#FF70FF"
        strokeWidth="1"
        strokeOpacity="0.55"
      />

      {/* Faceted Diamond / Crystal */}
      <polygon points="90,12 46,72 90,72" fill="url(#crystalLeft)" />
      <polygon points="90,12 134,72 90,72" fill="url(#crystalRight)" />
      <polygon points="46,72 90,128 90,72" fill="url(#crystalBottomLeft)" />
      <polygon points="134,72 90,128 90,72" fill="url(#crystalBottomRight)" />

      {/* Inner Luminous Facets */}
      <polygon points="90,26 62,72 90,72" fill="#FFFFFF" fillOpacity="0.24" />
      <polygon points="90,26 118,72 90,72" fill="#00F5FF" fillOpacity="0.28" />
      <polygon points="62,72 90,112 90,72" fill="#FF3BFF" fillOpacity="0.22" />
      <polygon points="118,72 90,112 90,72" fill="#00C8FF" fillOpacity="0.24" />

      {/* Crisp Crystal Edge Highlights */}
      <polygon
        points="90,12 134,72 90,128 46,72"
        stroke="#E0F9FF"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <line x1="90" y1="12" x2="90" y2="128" stroke="#FFFFFF" strokeWidth="1.4" strokeOpacity="0.85" />
      <line x1="46" y1="72" x2="134" y2="72" stroke="#A5F3FC" strokeWidth="1.3" strokeOpacity="0.8" />

      {/* Sparkle Stars */}
      <circle cx="28" cy="40" r="1.8" fill="#FF8AFF" />
      <circle cx="152" cy="36" r="2" fill="#00F5FF" />
      <circle cx="145" cy="108" r="1.5" fill="#7DD3FC" />
      <circle cx="36" cy="106" r="1.6" fill="#E92CFF" />
      <path d="M90 66 L93 72 L90 78 L87 72 Z" fill="#FFFFFF" />
    </svg>
  );
}

function ReferralNetworkArtwork() {
  return (
    <svg
      viewBox="0 0 132 118"
      fill="none"
      aria-hidden="true"
      className="w-24 h-22 sm:w-28 sm:h-24 shrink-0 select-none drop-shadow-[0_0_16px_rgba(0,224,255,0.55)]"
    >
      <defs>
        <linearGradient id="nodeCyan" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#E0FBFF" />
          <stop offset="45%" stopColor="#00E5FF" />
          <stop offset="100%" stopColor="#006EFF" />
        </linearGradient>
        <linearGradient id="ringGlow" x1="12" y1="58" x2="120" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3BFF" />
          <stop offset="50%" stopColor="#8B2CFF" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
      </defs>

      {/* Orbital Base Rings */}
      <ellipse cx="66" cy="76" rx="54" ry="22" stroke="url(#ringGlow)" strokeWidth="1.5" strokeOpacity="0.7" />
      <ellipse cx="66" cy="78" rx="40" ry="15" stroke="#00F0FF" strokeWidth="1.1" strokeOpacity="0.55" />
      <ellipse cx="66" cy="60" rx="48" ry="30" fill="#8B2CFF" fillOpacity="0.14" />

      {/* Network Connection Lines */}
      <line x1="66" y1="30" x2="28" y2="54" stroke="#7DF9FF" strokeWidth="1.5" strokeOpacity="0.85" />
      <line x1="66" y1="30" x2="104" y2="54" stroke="#7DF9FF" strokeWidth="1.5" strokeOpacity="0.85" />
      <line x1="28" y1="54" x2="66" y2="78" stroke="#E879F9" strokeWidth="1.5" strokeOpacity="0.85" />
      <line x1="104" y1="54" x2="66" y2="78" stroke="#00E5FF" strokeWidth="1.5" strokeOpacity="0.85" />
      <line x1="28" y1="54" x2="104" y2="54" stroke="#A78BFA" strokeWidth="1" strokeDasharray="3 3" strokeOpacity="0.65" />

      {/* Top Avatar Node */}
      <circle cx="66" cy="22" r="8" fill="url(#nodeCyan)" />
      <path d="M52 40 C52 33 58 29 66 29 C74 29 80 33 80 40 Z" fill="url(#nodeCyan)" />

      {/* Left Avatar Node */}
      <circle cx="28" cy="48" r="6" fill="url(#nodeCyan)" />
      <path d="M18 62 C18 57 22 54 28 54 C34 54 38 57 38 62 Z" fill="url(#nodeCyan)" />

      {/* Right Avatar Node */}
      <circle cx="104" cy="48" r="6" fill="url(#nodeCyan)" />
      <path d="M94 62 C94 57 98 54 104 54 C110 54 114 57 114 62 Z" fill="url(#nodeCyan)" />

      {/* Front Center Avatar Node */}
      <circle cx="66" cy="70" r="8.5" fill="url(#nodeCyan)" stroke="#FFFFFF" strokeWidth="0.9" />
      <path
        d="M50 91 C50 83 57 78 66 78 C75 78 82 83 82 91 Z"
        fill="url(#nodeCyan)"
        stroke="#E0FBFF"
        strokeWidth="0.9"
      />

      {/* Sparkles */}
      <circle cx="18" cy="30" r="1.4" fill="#FF70FF" />
      <circle cx="114" cy="28" r="1.6" fill="#00F5FF" />
      <circle cx="96" cy="96" r="1.3" fill="#7DD3FC" />
    </svg>
  );
}

export function HomeView({
  profile,
  platformConfig,
  miningRates,
  transactions,
  activeCampaigns,
  onNavigate,
  onRefresh,
}: HomeViewProps) {
  const [copied, setCopied] = useState(false);
  const [hideBalance, setHideBalance] = useState(false);
  const [activating, setActivating] = useState(false);
  const [showDuoPanel, setShowDuoPanel] = useState(false);
  const [manualTxHash, setManualTxHash] = useState('');
  const [showManualHash, setShowManualHash] = useState(false);
  const [duoMessage, setDuoMessage] = useState<{ type: 'error' | 'info'; text: string } | null>(
    null,
  );

  const missingConfig = getMissingBlockchainConfig(platformConfig);
  const isBlockchainReady = missingConfig.length === 0;
  const referralUrl = buildReferralUrl(profile.userId);
  const miningSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';
  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const progression = getNftProgressionSummary(profile.duoStatus, profile.directPartnersCount);
  const currentDailyRate =
    progression.currentLevel > 0 ? miningRates?.rates?.[String(progression.currentLevel)] : undefined;

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleWalletDuoActivation = async () => {
    setDuoMessage(null);
    setShowDuoPanel(true);
    if (!profile.walletAddress) {
      setDuoMessage({
        type: 'error',
        text: 'Connect and verify your wallet in Profile before activating DUO.',
      });
      return;
    }
    if (!isBlockchainReady) {
      setDuoMessage({
        type: 'error',
        text: `Blockchain network details are not fully configured by Admin yet: ${missingConfig.join(', ')}.`,
      });
      return;
    }
    setActivating(true);
    try {
      const txHash = await sendDuoActivationTransaction(profile.walletAddress, platformConfig);
      await submitPendingDuoActivation({
        uid: profile.uid,
        userId: profile.userId,
        walletAddress: profile.walletAddress,
        txHash,
        notes: 'Submitted from connected wallet. Awaiting on-chain receipt verification.',
      });
      setDuoMessage({
        type: 'info',
        text: `Transaction ${shortenHash(txHash)} submitted. DUO status is now PENDING until on-chain verification completes.`,
      });
      await onRefresh();
    } catch (err) {
      setDuoMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send DUO activation transaction.',
      });
    } finally {
      setActivating(false);
    }
  };

  const handleManualTxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDuoMessage(null);
    const cleaned = manualTxHash.trim();
    if (cleaned.length < 10) {
      setDuoMessage({
        type: 'error',
        text: `Enter a valid on-chain transaction hash (txHash) for your ${DUO_ACTIVATION_PRICE} ${gramSymbol} transfer.`,
      });
      return;
    }
    setActivating(true);
    try {
      await submitPendingDuoActivation({
        uid: profile.uid,
        userId: profile.userId,
        walletAddress: profile.walletAddress || '',
        txHash: cleaned,
        notes: 'Manual transaction hash submitted for Admin on-chain verification.',
      });
      setManualTxHash('');
      setShowManualHash(false);
      setDuoMessage({
        type: 'info',
        text: 'Transaction hash recorded as PENDING. DUO will activate only after on-chain verification succeeds.',
      });
      await onRefresh();
    } catch (err) {
      setDuoMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit transaction hash.',
      });
    } finally {
      setActivating(false);
    }
  };

  const statusTone = (status: DuoStatus | TransactionStatus) => {
    if (status === 'ACTIVE' || status === 'VERIFIED' || status === 'COMPLETED') {
      return 'text-emerald-300';
    }
    if (status === 'PENDING') return 'text-cyan-300';
    return 'text-slate-400';
  };

  const recentTransactions = transactions.slice(0, 6);
  const unclaimedAirdrop = Math.max(
    0,
    profile.airdropEligibleBalance - profile.airdropClaimedBalance,
  );
  const isVerifiedAccount = Boolean(profile.walletAddress) || profile.duoStatus === DuoStatus.ACTIVE;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Member Identity Header matching reference design */}
      <section className="flex items-center justify-between gap-4 pt-1">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <UserAvatar
            photoUrl={profile.photoUrl}
            displayName={profile.displayName}
            userId={profile.userId}
            sizeClass="w-16 h-16 sm:w-20 sm:h-20"
            textClass="text-xl sm:text-2xl"
          />
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate tracking-tight">
                {profile.displayName}
              </h1>
              {isVerifiedAccount && (
                <BadgeCheck className="w-5 h-5 text-[#00D4FF] fill-[#009DFF]/25 shrink-0 drop-shadow-[0_0_8px_rgba(0,212,255,0.65)]" />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('mining')}
                className="roxen-level-badge inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold text-white cursor-pointer hover:brightness-110 transition-all"
              >
                <Crown className="w-3.5 h-3.5 text-[#FFD43B] fill-[#FFD43B] drop-shadow-[0_0_6px_rgba(255,212,59,0.75)]" />
                <span>
                  {profile.duoStatus === DuoStatus.ACTIVE
                    ? `Level ${progression.currentLevel}`
                    : 'Level 0 · Locked'}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-fuchsia-200" />
              </button>
              <span className="text-[11px] font-mono tabular-nums text-cyan-200/80">
                ID {profile.userId}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs">
              {profile.walletAddress ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#34F5B5]">
                  <span className="w-2 h-2 rounded-full bg-[#34F5B5] shadow-[0_0_8px_#34F5B5]" />
                  <span>Wallet Connected</span>
                  <span className="hidden sm:inline font-mono text-cyan-200/75 font-normal">
                    · {shortenAddress(profile.walletAddress)}
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  className="inline-flex items-center gap-1.5 font-medium text-cyan-300 hover:text-white transition-colors cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Connect Wallet</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('profile')}
          aria-label="Account Settings"
          className="w-11 h-11 rounded-2xl border border-cyan-400/25 bg-[#091038]/80 hover:border-cyan-300/60 hover:bg-[#101A56] flex items-center justify-center text-slate-100 shadow-[0_0_16px_-6px_rgba(0,224,255,0.45)] transition-all shrink-0 cursor-pointer"
        >
          <Settings className="w-5 h-5" />
        </button>
      </section>

      {/* Hero Balance Card (.roxen-hero-card) */}
      <section className="roxen-hero-card rounded-[24px] p-5 sm:p-7 relative overflow-hidden">
        <div className="flex items-center justify-between gap-4 relative z-10">
          <div className="min-w-0 space-y-2">
            <button
              type="button"
              onClick={() => setHideBalance((prev) => !prev)}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-cyan-100/90 hover:text-white transition-colors cursor-pointer"
            >
              {hideBalance ? (
                <EyeOff className="w-4 h-4 text-cyan-300" />
              ) : (
                <Eye className="w-4 h-4 text-cyan-300" />
              )}
              <span>Your Balance</span>
            </button>

            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <p className="font-display tabular-nums text-[32px] sm:text-[44px] font-bold tracking-tight leading-none text-white drop-shadow-[0_2px_14px_rgba(0,229,255,0.3)]">
                {hideBalance ? '••••••' : formatTokenAmount(profile.xrockBalance)}
              </p>
              <span className="font-display text-lg sm:text-2xl font-semibold text-cyan-100 tracking-wide">
                {gramSymbol}
              </span>
            </div>

            <p className="text-xs sm:text-sm text-[#34F5B5] font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>
                NFT Mining: {hideBalance ? '••••' : formatTokenAmount(profile.miningTokenBalance)}{' '}
                {miningSymbol}
              </span>
              {currentDailyRate !== undefined && (
                <span className="text-cyan-200/80 text-xs">
                  · {formatTokenAmount(currentDailyRate)} {miningSymbol} / 24h
                </span>
              )}
            </p>
            <p className="text-[11px] text-cyan-200/75">
              Referral {gramSymbol} rewards auto-send to your connected wallet · Active DUO required
            </p>
          </div>

          <NeonCrystalArtwork />
        </div>
      </section>

      {/* Referral Program Card (.roxen-glass) */}
      <section className="roxen-glass rounded-[24px] p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:flex w-10 h-10 rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/35 items-center justify-center text-white shrink-0">
              <Users className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-bold text-white leading-tight flex items-center gap-2">
                <Users className="w-5 h-5 text-white sm:hidden shrink-0" />
                <span>Referral Program</span>
              </h2>
              <p className="text-xs sm:text-sm text-indigo-200/80">
                Refer &amp; earn {GRAM_ACTIVATION_SPLIT.directReferrer} {gramSymbol} direct ·{' '}
                {GRAM_ACTIVATION_SPLIT.secondLevelUpline} {gramSymbol} 2nd-level (active DUO required)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('team')}
            aria-label="Open Team Network"
            className="w-9 h-9 rounded-full roxen-btn-magenta flex items-center justify-center text-white shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-4">
          <ReferralNetworkArtwork />

          <div className="flex-1 w-full grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('team')}
              className="roxen-subcard-cyan rounded-2xl p-3.5 sm:p-4 text-left hover:brightness-110 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-400/15 border border-cyan-300/35 flex items-center justify-center shrink-0">
                  <UserIcon className="w-5 h-5 text-[#00F0FF] drop-shadow-[0_0_8px_rgba(0,240,255,0.7)]" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-slate-200 leading-tight truncate">
                    Direct Referrals
                  </p>
                  <p className="font-display tabular-nums text-2xl font-bold text-[#00F0FF] leading-tight mt-0.5 drop-shadow-[0_0_10px_rgba(0,240,255,0.5)]">
                    {profile.directPartnersCount}
                  </p>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('team')}
              className="roxen-subcard-magenta rounded-2xl p-3.5 sm:p-4 text-left hover:brightness-110 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-fuchsia-500/20 border border-fuchsia-400/40 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5 text-[#F048FF] drop-shadow-[0_0_8px_rgba(240,72,255,0.7)]" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-slate-200 leading-tight truncate">
                    Total Team
                  </p>
                  <p className="font-display tabular-nums text-2xl font-bold text-[#F048FF] leading-tight mt-0.5 drop-shadow-[0_0_10px_rgba(240,72,255,0.5)]">
                    {profile.totalTeamCount}
                  </p>
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Referral Link Pill Bar + Glowing Copy Button */}
        <div className="flex items-center gap-2.5">
          <div className="flex-1 min-w-0 flex items-center gap-2.5 bg-[#050824]/90 border border-cyan-400/25 rounded-full px-3.5 py-2.5">
            <Link2 className="w-4 h-4 text-cyan-300 shrink-0" />
            <span className="text-xs font-mono text-indigo-100 truncate">{referralUrl}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyRef()}
            className="roxen-btn-magenta min-h-[42px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-200" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </section>

      {/* Membership Plan Card — Golden Yellow reserved strictly for Crown & Membership Highlights */}
      <section className="roxen-glass rounded-[24px] p-5 sm:p-6 space-y-5 relative overflow-hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="roxen-crown-ring w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center shrink-0">
              <Crown className="w-6 h-6 sm:w-7 sm:h-7 text-[#FFD43B] fill-[#FFD43B] drop-shadow-[0_0_10px_rgba(255,212,59,0.85)]" />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white leading-tight">
                Membership Plan
              </h2>
              <p className="text-xs text-[#FFE066]/90 font-medium">
                {profile.duoStatus === DuoStatus.ACTIVE
                  ? 'DUO Active · Eligible for GRAM Referral Rewards'
                  : `Single ${DUO_ACTIVATION_PRICE} ${gramSymbol} Activation · Active DUO required for referrals`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowDuoPanel((prev) => !prev)}
            className="text-xs font-medium text-cyan-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showDuoPanel ? 'Hide Split' : 'Split Details'}
          </button>
        </div>

        {/* 2-Column Split: DUO + NFT Mining */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          {/* DUO Sub-Card (.roxen-subcard-cyan) */}
          <div className="roxen-subcard-cyan rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-white">DUO</h3>
                <p className="text-xs text-cyan-100/80 mt-0.5">
                  {DUO_ACTIVATION_PRICE} {gramSymbol} · Single Membership
                </p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#00F0FF]/25 to-[#0066FF]/35 border border-cyan-300/45 flex items-center justify-center shrink-0 shadow-[0_0_16px_-4px_rgba(0,224,255,0.6)]">
                <Users className="w-6 h-6 text-[#00F0FF]" />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span
                className={`text-xs font-semibold ${
                  profile.duoStatus === DuoStatus.ACTIVE
                    ? 'text-[#FFD43B]'
                    : statusTone(profile.duoStatus)
                }`}
              >
                {profile.duoStatus}
              </span>

              {profile.duoStatus === DuoStatus.ACTIVE ? (
                <button
                  type="button"
                  onClick={() => setShowDuoPanel((prev) => !prev)}
                  className="roxen-btn-cyan min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Active</span>
                </button>
              ) : profile.duoStatus === DuoStatus.PENDING ? (
                <button
                  type="button"
                  onClick={() => setShowDuoPanel((prev) => !prev)}
                  className="min-h-[40px] px-4 rounded-full bg-cyan-500/20 border border-cyan-300/45 text-xs sm:text-sm font-semibold text-cyan-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>Pending Review</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={activating}
                  onClick={() => {
                    if (isBlockchainReady && profile.walletAddress) {
                      void handleWalletDuoActivation();
                    } else {
                      setShowDuoPanel(true);
                    }
                  }}
                  className="roxen-btn-cyan min-h-[40px] px-5 rounded-full text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <span>{activating ? 'Confirming...' : 'Activate'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* NFT Mining Sub-Card (.roxen-subcard-magenta) */}
          <div className="roxen-subcard-magenta rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-white">NFT Mining</h3>
                <p className="text-xs text-fuchsia-100/80 mt-0.5">
                  {profile.duoStatus === DuoStatus.ACTIVE
                    ? `Mine ${miningSymbol} · Level ${progression.currentLevel} (${progression.directReferralsRemaining} to L${progression.nextLevel})`
                    : `Mine ${miningSymbol} Coin · Unlock via DUO`}
                </p>
              </div>
              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#00E5FF] to-[#005EFF] border border-cyan-200/70 flex items-center justify-center shrink-0 shadow-[0_0_20px_-2px_rgba(0,224,255,0.75)]">
                <Pickaxe className="w-5 h-5 text-white" />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs font-mono tabular-nums text-cyan-200/90 truncate">
                {currentDailyRate !== undefined
                  ? `${formatTokenAmount(currentDailyRate)} / 24h`
                  : '24h Schedule'}
              </span>

              <button
                type="button"
                onClick={() => onNavigate('mining')}
                className="roxen-btn-magenta min-h-[40px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>Start Mining</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Inline DUO Allocation & On-Chain Activation Controls */}
        {(showDuoPanel || duoMessage !== null || profile.duoStatus === DuoStatus.PENDING) && (
          <div className="pt-4 border-t border-cyan-400/20 space-y-4">
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3 text-center">
              <div className="rounded-xl bg-[#050824]/85 border border-cyan-400/20 p-3">
                <p className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#00F0FF]">
                  {GRAM_ACTIVATION_SPLIT.directReferrer} {gramSymbol}
                </p>
                <p className="text-[11px] text-slate-300 mt-0.5">Direct referrer (Active DUO)</p>
              </div>
              <div className="rounded-xl bg-[#050824]/85 border border-fuchsia-400/20 p-3">
                <p className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#F048FF]">
                  {GRAM_ACTIVATION_SPLIT.secondLevelUpline} {gramSymbol}
                </p>
                <p className="text-[11px] text-slate-300 mt-0.5">2nd-level upline (Active DUO)</p>
              </div>
              <div className="rounded-xl bg-[#050824]/85 border border-indigo-400/25 p-3">
                <p className="font-mono tabular-nums text-base sm:text-lg font-bold text-white">
                  {GRAM_ACTIVATION_SPLIT.adminRewardPool} {gramSymbol}
                </p>
                <p className="text-[11px] text-slate-300 mt-0.5">NFT Mining Pool</p>
              </div>
            </div>

            {!isBlockchainReady && profile.duoStatus === DuoStatus.INACTIVE && (
              <div className="rounded-xl border border-amber-400/30 bg-amber-950/25 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 text-amber-300 text-xs sm:text-sm font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Awaiting blockchain configuration from Admin</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  On-chain DUO activation requires the owner to configure:{' '}
                  <span className="text-amber-200">{missingConfig.join(', ')}</span>. Simulated
                  payments are disabled.
                </p>
              </div>
            )}

            {duoMessage && (
              <div
                className={`rounded-xl p-3.5 text-xs sm:text-sm border ${
                  duoMessage.type === 'error'
                    ? 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                    : 'border-cyan-400/40 bg-cyan-950/35 text-cyan-100'
                }`}
              >
                {duoMessage.text}
              </div>
            )}

            {profile.duoStatus === DuoStatus.PENDING && (
              <div className="rounded-xl border border-cyan-400/35 bg-cyan-950/25 p-3.5 text-xs sm:text-sm text-cyan-100">
                Your {DUO_ACTIVATION_PRICE} {gramSymbol} activation transaction is pending on-chain
                verification. Duplicate activation charges are locked until review finishes.
              </div>
            )}

            {profile.duoStatus === DuoStatus.INACTIVE && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    disabled={activating || !isBlockchainReady || !profile.walletAddress}
                    onClick={() => void handleWalletDuoActivation()}
                    className="roxen-btn-cyan flex-1 min-h-[44px] px-5 rounded-full text-sm font-semibold text-white disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    {activating
                      ? 'Awaiting wallet confirmation...'
                      : `Activate DUO (${DUO_ACTIVATION_PRICE} ${gramSymbol})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualHash((prev) => !prev)}
                    className="min-h-[44px] px-4 rounded-full border border-cyan-400/30 hover:border-cyan-300/60 bg-[#050824]/80 text-xs sm:text-sm font-medium text-cyan-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {showManualHash ? 'Hide txHash form' : 'Submit txHash'}
                  </button>
                </div>

                {showManualHash && (
                  <form
                    onSubmit={(e) => void handleManualTxSubmit(e)}
                    className="pt-2 space-y-2.5"
                  >
                    <label htmlFor="duo-tx-hash" className="block text-xs text-slate-300">
                      Already sent {DUO_ACTIVATION_PRICE} {gramSymbol} to the official treasury
                      wallet? Submit your real transaction hash for verification:
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="duo-tx-hash"
                        type="text"
                        value={manualTxHash}
                        onChange={(e) => setManualTxHash(e.target.value)}
                        placeholder="TON txHash (64-char hex or base64)"
                        className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/30 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300"
                      />
                      <button
                        type="submit"
                        disabled={activating || manualTxHash.trim().length < 10}
                        className="roxen-btn-magenta min-h-[44px] px-5 rounded-xl text-sm font-semibold text-white disabled:opacity-45 whitespace-nowrap cursor-pointer"
                      >
                        Verify Hash
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Bottom 3-Card Real KPI Strip matching reference layout */}
      <section className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('team')}
          className="roxen-subcard-cyan rounded-2xl p-3 sm:p-4 text-center sm:text-left space-y-1.5 hover:brightness-110 transition-all cursor-pointer"
        >
          <div className="flex flex-col sm:flex-row items-center sm:items-center gap-1.5">
            <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[#00F0FF] shrink-0" />
            <p className="text-[10px] sm:text-xs text-slate-200 leading-tight font-medium">
              Your Team Referrals
            </p>
          </div>
          <p className="font-display tabular-nums text-lg sm:text-2xl font-bold text-[#00F0FF] truncate">
            {profile.totalTeamCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('mining')}
          className="roxen-subcard-cyan rounded-2xl p-3 sm:p-4 text-center sm:text-left space-y-1.5 hover:brightness-110 transition-all cursor-pointer"
        >
          <div className="flex flex-col sm:flex-row items-center sm:items-center gap-1.5">
            <Pickaxe className="w-4 h-4 sm:w-5 sm:h-5 text-[#34F5B5] shrink-0" />
            <p className="text-[10px] sm:text-xs text-slate-200 leading-tight font-medium">
              {miningSymbol} Mined
            </p>
          </div>
          <p className="font-display tabular-nums text-sm sm:text-xl font-bold text-[#34F5B5] truncate">
            {formatTokenAmount(profile.miningTokenBalance)}{' '}
            <span className="text-[10px] sm:text-xs font-medium">{miningSymbol}</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => setShowDuoPanel((prev) => !prev)}
          className="roxen-subcard-magenta rounded-2xl p-3 sm:p-4 text-center sm:text-left space-y-1.5 hover:brightness-110 transition-all cursor-pointer"
        >
          <div className="flex flex-col sm:flex-row items-center sm:items-center gap-1.5">
            <Crown
              className={`w-4 h-4 sm:w-5 sm:h-5 shrink-0 ${
                profile.duoStatus === DuoStatus.ACTIVE
                  ? 'text-[#FFD43B] fill-[#FFD43B]'
                  : 'text-fuchsia-300'
              }`}
            />
            <p className="text-[10px] sm:text-xs text-slate-200 leading-tight font-medium">
              DUO Status
            </p>
          </div>
          <p
            className={`font-display text-sm sm:text-xl font-bold truncate ${
              profile.duoStatus === DuoStatus.ACTIVE
                ? 'text-[#FFD43B] drop-shadow-[0_0_8px_rgba(255,212,59,0.55)]'
                : profile.duoStatus === DuoStatus.PENDING
                  ? 'text-cyan-300'
                  : 'text-slate-300'
            }`}
          >
            {profile.duoStatus === DuoStatus.ACTIVE
              ? 'Active'
              : profile.duoStatus === DuoStatus.PENDING
                ? 'Pending'
                : 'Inactive'}
          </p>
        </button>
      </section>

      {/* Referral Airdrop Summary (Separate from NFT Mining) */}
      <section className="roxen-glass rounded-2xl p-5 sm:p-6 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Gift className="w-4 h-4 text-[#00F0FF]" />
            <span>Referral Airdrop</span>
          </h2>
          <span className="text-[11px] text-indigo-200/75">Separate from NFT Mining</span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-[#050824]/80 border border-cyan-400/20 p-3.5">
            <p className="text-xs text-slate-300">Eligible Balance</p>
            <p className="font-mono tabular-nums text-lg sm:text-xl font-bold text-white mt-0.5">
              {formatTokenAmount(profile.airdropEligibleBalance)}
            </p>
          </div>
          <div className="rounded-xl bg-[#050824]/80 border border-fuchsia-400/20 p-3.5">
            <p className="text-xs text-slate-300">Claimed / Unclaimed</p>
            <p className="font-mono tabular-nums text-sm sm:text-base font-semibold text-cyan-200 mt-1">
              {formatTokenAmount(profile.airdropClaimedBalance)} /{' '}
              {formatTokenAmount(unclaimedAirdrop)}
            </p>
          </div>
        </div>

        {activeCampaigns.length > 0 ? (
          <div className="pt-2 border-t border-cyan-400/15 space-y-0.5">
            <p className="text-xs text-white font-semibold">{activeCampaigns[0].title}</p>
            <p className="text-xs text-slate-300">
              {activeCampaigns[0].allocationPerReferral !== null &&
              activeCampaigns[0].allocationPerReferral !== undefined
                ? `${formatTokenAmount(activeCampaigns[0].allocationPerReferral)} ${activeCampaigns[0].tokenSymbol || 'tokens'} per eligible referral`
                : 'Allocation per referral pending Admin setup'}
              {' · '}Min {activeCampaigns[0].minDirectReferrals} direct
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-400 pt-2 border-t border-cyan-400/15">
            No active airdrop campaign configured yet. No fixed reward value is guaranteed.
          </p>
        )}
      </section>

      {/* Recent Transaction History */}
      <section className="roxen-glass rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Recent Transaction History
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="text-xs font-semibold text-[#00F0FF] hover:text-white whitespace-nowrap transition-colors cursor-pointer"
          >
            Full Ledger ({transactions.length})
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <p className="text-sm text-slate-200">No ledger transactions recorded yet.</p>
            <p className="text-xs text-slate-400">
              DUO activations, referral commissions, mining accruals, and payouts appear here once
              verified.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-indigo-200/75">
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Tx Hash</th>
                  <th className="py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {recentTransactions.map((tx) => {
                  const explorerLink = buildExplorerTxUrl(platformConfig?.explorerUrl, tx.txHash);
                  return (
                    <tr key={tx.txId} className="hover:bg-cyan-400/5 transition-colors">
                      <td className="py-3 pr-4 font-medium text-white whitespace-nowrap">
                        {formatTransactionType(tx.type)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-cyan-100 whitespace-nowrap">
                        {formatTokenAmount(tx.amount)} {tx.tokenSymbol}
                      </td>
                      <td
                        className={`py-3 pr-4 text-xs font-semibold whitespace-nowrap ${statusTone(tx.status)}`}
                      >
                        {tx.status}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-300 whitespace-nowrap">
                        {explorerLink ? (
                          <a
                            href={explorerLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#00F0FF] hover:underline"
                          >
                            {shortenHash(tx.txHash)}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          shortenHash(tx.txHash)
                        )}
                      </td>
                      <td className="py-3 text-right text-xs text-slate-400 whitespace-nowrap">
                        {formatTimestamp(tx.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
