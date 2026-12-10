import { useCallback, useEffect, useState } from 'react';
import { Home, Pickaxe, ShieldAlert, User as UserIcon, Users } from 'lucide-react';
import { getUserSessionToken, setUserSessionToken } from '@shared/api';
import {
  connectTonWalletForLogin,
  disconnectTonWallet,
  type TonWalletOption,
} from '@shared/blockchain';
import { RoxenMark, UserAvatar } from '@shared/components/RoxenMark';
import { buildReferralUrl, parseReferralParam } from '@shared/domain';
import {
  authenticateWithTelegram,
  authenticateWithWallet,
  fetchCurrentUserProfile,
  fetchDownstreamTeam,
  fetchDuoActivationStatus,
  fetchNftMiningStatus,
  fetchPublicPlatformData,
  fetchUserTasks,
  fetchUserTransactions,
  logoutUserSession,
} from '@shared/services/userService';
import { getTelegramInitData, initTelegramMiniApp } from '@shared/telegram';
import {
  AccountStatus,
  type AirdropCampaign,
  DuoStatus,
  type MiningRatesConfig,
  type NftMiningStatusPayload,
  type PlatformConfig,
  type RewardPayout,
  type RewardPoolConfig,
  type TaskItem,
  type TaskSubmissionItem,
  type TransactionRecord,
  type UserProfile,
} from '@shared/types';
import { AuthScreen } from './components/AuthScreen';
import { HomeView } from './components/HomeView';
import { MiningView } from './components/MiningView';
import { ProfileView } from './components/ProfileView';
import { TeamView } from './components/TeamView';

type UserTab = 'home' | 'team' | 'mining' | 'profile';

const NAV_ITEMS: Array<{ id: UserTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'mining', label: 'Mining', icon: Pickaxe },
  { id: 'profile', label: 'Profile', icon: UserIcon },
];

export function UserApp() {
  const [authReady, setAuthReady] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [busyWallet, setBusyWallet] = useState<TonWalletOption | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorSource, setAuthErrorSource] = useState<'wallet' | 'telegram' | null>(null);

  const [platformConfig, setPlatformConfig] = useState<PlatformConfig | null>(null);
  const [miningRates, setMiningRates] = useState<MiningRatesConfig | null>(null);
  const [rewardPool, setRewardPool] = useState<RewardPoolConfig | null>(null);
  const [activeCampaigns, setActiveCampaigns] = useState<AirdropCampaign[]>([]);

  const [downstreamMembers, setDownstreamMembers] = useState<UserProfile[]>([]);
  const [referralLink, setReferralLink] = useState('');
  const [teamLoading, setTeamLoading] = useState(false);

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [rewardPayouts, setRewardPayouts] = useState<RewardPayout[]>([]);
  const [miningStatus, setMiningStatus] = useState<NftMiningStatusPayload | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskSubmissions, setTaskSubmissions] = useState<TaskSubmissionItem[]>([]);

  const [activeTab, setActiveTab] = useState<UserTab>('home');

  useEffect(() => {
    let mounted = true;
    initTelegramMiniApp();

    void (async () => {
      try {
        const pub = await fetchPublicPlatformData();
        if (!mounted) return;
        if (pub.platformConfig) setPlatformConfig(pub.platformConfig);
        if (pub.miningRates) setMiningRates(pub.miningRates);
        if (pub.rewardPool) setRewardPool(pub.rewardPool);
        setActiveCampaigns(pub.activeCampaigns);
      } catch {
        // Default state stays active until settings load
      }

      const initData = getTelegramInitData();
      const existingToken = getUserSessionToken();
      let authenticated = false;

      if (existingToken) {
        try {
          const loaded = await fetchCurrentUserProfile();
          if (mounted) {
            setProfile(loaded);
            authenticated = true;
          }
        } catch {
          setUserSessionToken(null);
          if (mounted) setProfile(null);
        }
      }

      if (!authenticated && initData) {
        try {
          const res = await authenticateWithTelegram({
            initData,
            referralMemberId: parseReferralParam(),
          });
          if (mounted) {
            setProfile(res.profile);
          }
        } catch (err) {
          if (mounted) {
            const msg =
              err instanceof Error ? err.message : 'Unable to verify Telegram Mini App session.';
            setAuthErrorSource('telegram');
            setAuthError(
              msg.includes('TELEGRAM_BOT_TOKEN')
                ? `${msg} Add TELEGRAM_BOT_TOKEN to roxen-worker for Telegram Mini App login, or connect with TON Wallet below.`
                : msg,
            );
          }
        }
      }

      if (mounted) setAuthReady(true);
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const handleSelectTonWallet = async (wallet: TonWalletOption) => {
    setAuthError(null);
    setAuthErrorSource(null);
    setBusyWallet(wallet);
    try {
      const conn = await connectTonWalletForLogin(
        wallet,
        platformConfig?.walletConnectProjectId,
      );
      const res = await authenticateWithWallet({
        rawAddress: conn.rawAddress,
        friendlyAddress: conn.address,
        publicKey: conn.publicKey,
        chainId: conn.chainId,
        tonProof: conn.tonProof,
        referralMemberId: parseReferralParam(),
      });
      setProfile(res.profile);
      setWalletModalOpen(false);
    } catch (err) {
      setUserSessionToken(null);
      setAuthErrorSource('wallet');
      setAuthError(
        err instanceof Error ? err.message : 'Unable to verify TON wallet signature.',
      );
    } finally {
      setBusyWallet(null);
    }
  };

  const loadUserData = useCallback(async () => {
    if (!getUserSessionToken()) return;
    setTeamLoading(true);
    try {
      const [latestProfile, teamRes, txRes, pubData, miningRes, taskRes] = await Promise.all([
        fetchCurrentUserProfile(),
        fetchDownstreamTeam(),
        fetchUserTransactions(),
        fetchPublicPlatformData(),
        fetchNftMiningStatus(),
        fetchUserTasks(),
      ]);

      setProfile(latestProfile);
      setDownstreamMembers(teamRes.members);
      setReferralLink(
        teamRes.referralLink ||
          buildReferralUrl(latestProfile.userId, pubData.platformConfig?.telegramBotUsername),
      );
      setTransactions(txRes.transactions);
      setRewardPayouts(txRes.rewardPayouts);
      setMiningStatus(miningRes);
      setTasks(taskRes.tasks);
      setTaskSubmissions(taskRes.submissions);

      if (pubData.platformConfig) setPlatformConfig(pubData.platformConfig);
      if (pubData.miningRates) setMiningRates(pubData.miningRates);
      if (pubData.rewardPool) setRewardPool(pubData.rewardPool);
      setActiveCampaigns(pubData.activeCampaigns);
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes('authentication')) {
        setUserSessionToken(null);
        setProfile(null);
      }
    } finally {
      setTeamLoading(false);
    }
  }, []);

  useEffect(() => {
    if (profile?.uid) {
      void loadUserData();
    }
  }, [profile?.uid, loadUserData]);

  // Automatic polling while DUO verification is pending on-chain
  useEffect(() => {
    if (!profile || profile.duoStatus !== DuoStatus.PENDING) return;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const st = await fetchDuoActivationStatus();
          if (st.duoStatus === DuoStatus.ACTIVE || st.duoStatus === DuoStatus.INACTIVE) {
            await loadUserData();
          }
        } catch {
          // Retry next interval
        }
      })();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [profile?.duoStatus, loadUserData]);

  const handleSignOut = async () => {
    await logoutUserSession();
    await disconnectTonWallet();
    setProfile(null);
    setDownstreamMembers([]);
    setTransactions([]);
    setRewardPayouts([]);
    setMiningStatus(null);
    setTasks([]);
    setTaskSubmissions([]);
    setActiveTab('home');
  };

  const brandName = platformConfig?.platformName || 'ROXEN';

  if (!authReady) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 text-slate-200">
        <RoxenMark logoUrl={platformConfig?.logoUrl} size={48} />
        <p className="text-sm text-cyan-200/80">Loading {brandName}...</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <AuthScreen
        platformConfig={platformConfig}
        walletModalOpen={walletModalOpen}
        busyWallet={busyWallet}
        error={authError}
        errorSource={authErrorSource}
        onOpenWalletModal={() => {
          setAuthError(null);
          setAuthErrorSource(null);
          setWalletModalOpen(true);
        }}
        onCloseWalletModal={() => setWalletModalOpen(false)}
        onSelectTonWallet={handleSelectTonWallet}
      />
    );
  }

  if (profile.accountStatus === AccountStatus.SUSPENDED) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="roxen-glass rounded-2xl max-w-md w-full p-7 space-y-4 text-center">
          <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
          <h1 className="font-display text-2xl font-bold text-white">Account Suspended</h1>
          <p className="text-sm text-slate-200 leading-relaxed">
            Member ID <span className="font-mono text-cyan-300">{profile.userId}</span> (
            {profile.displayName}) has been suspended by an administrator. Please contact official{' '}
            {brandName} support.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[44px] rounded-full border border-cyan-400/30 text-sm font-medium text-white hover:bg-cyan-500/10 cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col text-[#F4F6FF]">
      {/* Desktop & Mobile Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-14 roxen-glass-bar border-b">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RoxenMark logoUrl={platformConfig?.logoUrl} size={28} />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              {brandName}
            </span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'text-white border-[#00F0FF] drop-shadow-[0_0_10px_rgba(0,240,255,0.65)]'
                      : 'text-indigo-200/75 border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-300 whitespace-nowrap">
              ID {profile.userId}
            </span>
            <UserAvatar
              photoUrl={profile.photoUrl}
              displayName={profile.displayName}
              userId={profile.userId}
              sizeClass="w-8 h-8"
              textClass="text-xs"
            />
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-28 md:pb-12">
        {activeTab === 'home' && (
          <HomeView
            profile={profile}
            platformConfig={platformConfig}
            miningRates={miningRates}
            transactions={transactions}
            activeCampaigns={activeCampaigns}
            referralLink={
              referralLink ||
              buildReferralUrl(profile.userId, platformConfig?.telegramBotUsername)
            }
            onNavigate={setActiveTab}
            onRefresh={loadUserData}
          />
        )}
        {activeTab === 'team' && (
          <TeamView
            profile={profile}
            platformConfig={platformConfig}
            referralLink={
              referralLink ||
              buildReferralUrl(profile.userId, platformConfig?.telegramBotUsername)
            }
            downstreamMembers={downstreamMembers}
            loading={teamLoading}
          />
        )}
        {activeTab === 'mining' && (
          <MiningView
            profile={profile}
            platformConfig={platformConfig}
            miningRates={miningRates}
            rewardPool={rewardPool}
            miningStatus={miningStatus}
            tasks={tasks}
            taskSubmissions={taskSubmissions}
            transactions={transactions}
            rewardPayouts={rewardPayouts}
            activeCampaigns={activeCampaigns}
            onNavigateHome={() => setActiveTab('home')}
            onRefresh={loadUserData}
          />
        )}
        {activeTab === 'profile' && (
          <ProfileView
            profile={profile}
            platformConfig={platformConfig}
            transactions={transactions}
            onSignOut={handleSignOut}
            onRefresh={loadUserData}
          />
        )}
      </main>

      {/* Floating Neon Mobile Bottom Navigation Dock */}
      <nav
        aria-label="Bottom navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-safe pointer-events-none"
      >
        <div className="roxen-nav-dock rounded-[22px] mb-2 pointer-events-auto">
          <div className="grid grid-cols-4 items-center h-[68px]">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative min-h-[48px] h-full flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    active ? 'text-white' : 'text-indigo-200/70 hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-[22px] h-[22px] transition-all ${
                      active
                        ? 'text-white drop-shadow-[0_0_12px_rgba(255,80,255,0.95)]'
                        : ''
                    }`}
                    strokeWidth={active ? 2.4 : 1.8}
                  />
                  <span
                    className={`text-[11px] font-semibold tracking-tight leading-none whitespace-nowrap ${
                      active ? 'text-white' : 'text-indigo-200/75'
                    }`}
                  >
                    {item.label}
                  </span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 w-10 h-[3px] rounded-full bg-gradient-to-r from-[#FF4DFF] via-[#FFFFFF] to-[#00F0FF] shadow-[0_0_12px_#FF4DFF]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </div>
  );
}
