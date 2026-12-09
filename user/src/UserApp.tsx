import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInAnonymously,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { Home, Pickaxe, ShieldAlert, User as UserIcon, Users } from 'lucide-react';
import {
  connectTonWallet,
  disconnectTonWallet,
  type TonWalletOption,
  type WalletSignatureProof,
} from '@shared/blockchain';
import { RoxenMark, UserAvatar } from '@shared/components/RoxenMark';
import { auth, db, handleFirestoreError } from '@shared/firebase';
import {
  fetchDownstreamTeam,
  fetchUserPrivate,
  fetchUserRewardPayouts,
  fetchUserTransactions,
  registerUserAtomically,
} from '@shared/services/userService';
import {
  AccountStatus,
  type AirdropCampaign,
  CampaignStatus,
  type MiningRatesConfig,
  OperationType,
  type PlatformConfig,
  type RewardPayout,
  type RewardPoolConfig,
  type TransactionRecord,
  type UserPrivate,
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
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [userPrivate, setUserPrivate] = useState<UserPrivate | null>(null);
  const [walletProof, setWalletProof] = useState<WalletSignatureProof | null>(null);

  const [platformConfig, setPlatformConfig] = useState<PlatformConfig | null>(null);
  const [miningRates, setMiningRates] = useState<MiningRatesConfig | null>(null);
  const [rewardPool, setRewardPool] = useState<RewardPoolConfig | null>(null);
  const [activeCampaigns, setActiveCampaigns] = useState<AirdropCampaign[]>([]);

  const [downstreamMembers, setDownstreamMembers] = useState<UserProfile[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [rewardPayouts, setRewardPayouts] = useState<RewardPayout[]>([]);

  const [activeTab, setActiveTab] = useState<UserTab>('home');
  const [busyWallet, setBusyWallet] = useState<TonWalletOption | null>(null);
  const [registerBusy, setRegisterBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Load public platform branding/config once on boot
  useEffect(() => {
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'config', 'platform'));
        if (snap.exists()) {
          setPlatformConfig(snap.data() as PlatformConfig);
        }
      } catch {
        // Unconfigured platform doc defaults cleanly
      }
    })();
  }, []);

  // Auth state subscription
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setUserPrivate(null);
        setDownstreamMembers([]);
        setTransactions([]);
        setRewardPayouts([]);
        setProfileLoading(false);
      } else {
        setProfileLoading(true);
      }
    });
    return unsub;
  }, []);

  // Live listener on the signed-in user's own profile (strictly single doc, gated on authReady)
  const uid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    const unsub = onSnapshot(
      doc(db, 'userProfiles', uid),
      (snap) => {
        setProfile(snap.exists() ? (snap.data() as UserProfile) : null);
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, `userProfiles/${uid}`);
      },
    );
    return unsub;
  }, [authReady, uid]);

  const loadUserData = useCallback(async () => {
    if (!uid || !profile) return;
    setTeamLoading(true);
    try {
      const [priv, team, txs, payouts, platSnap, ratesSnap, poolSnap, campSnap] =
        await Promise.all([
          fetchUserPrivate(uid),
          fetchDownstreamTeam(uid),
          fetchUserTransactions(uid),
          fetchUserRewardPayouts(uid),
          getDoc(doc(db, 'config', 'platform')),
          getDoc(doc(db, 'config', 'miningRates')),
          getDoc(doc(db, 'config', 'rewardPool')),
          getDocs(
            query(
              collection(db, 'airdropCampaigns'),
              where('status', '==', CampaignStatus.ACTIVE),
              limit(20),
            ),
          ),
        ]);
      setUserPrivate(priv);
      setDownstreamMembers(team);
      setTransactions(txs);
      setRewardPayouts(payouts);
      if (platSnap.exists()) setPlatformConfig(platSnap.data() as PlatformConfig);
      if (ratesSnap.exists()) setMiningRates(ratesSnap.data() as MiningRatesConfig);
      if (poolSnap.exists()) setRewardPool(poolSnap.data() as RewardPoolConfig);
      setActiveCampaigns(campSnap.docs.map((d) => d.data() as AirdropCampaign));
    } finally {
      setTeamLoading(false);
    }
  }, [uid, profile?.uid]);

  useEffect(() => {
    if (profile) {
      void loadUserData();
    }
  }, [profile?.uid, loadUserData]);

  const handleConnectTonWallet = async (preferredWallet: TonWalletOption) => {
    setAuthError(null);
    setBusyWallet(preferredWallet);
    try {
      const conn = await connectTonWallet(
        preferredWallet,
        false,
        platformConfig?.walletConnectProjectId,
      );
      setWalletProof({
        address: conn.address,
        rawAddress: conn.rawAddress,
        providerLabel: conn.providerLabel,
        message: conn.message,
        signature: conn.signature,
      });

      if (!auth.currentUser) {
        try {
          await signInAnonymously(auth);
        } catch (firebaseErr) {
          const msg = firebaseErr instanceof Error ? firebaseErr.message : String(firebaseErr);
          if (
            msg.includes('operation-not-allowed') ||
            msg.includes('admin-restricted-operation')
          ) {
            throw new Error(
              'TON wallet verified, but Anonymous Auth is not enabled in Firebase Console yet. Enable Authentication → Sign-in method → Anonymous to complete TON wallet sign-in.',
            );
          }
          throw firebaseErr;
        }
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to connect TON wallet.',
      );
    } finally {
      setBusyWallet(null);
    }
  };

  const handleCompleteRegistration = async (refUserId: number | null) => {
    if (!firebaseUser) return;
    setAuthError(null);
    setRegisterBusy(true);
    try {
      const created = await registerUserAtomically({
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        referralUserId: refUserId,
        walletAddress: walletProof?.address || '',
        walletSignatureMessage: walletProof?.message || '',
        walletSignature: walletProof?.signature || '',
        allowSharedWallets: Boolean(platformConfig?.allowSharedWallets),
      });
      setProfile(created);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Registration failed. Please try again.',
      );
    } finally {
      setRegisterBusy(false);
    }
  };

  const handleSignOut = async () => {
    await disconnectTonWallet();
    await signOut(auth);
    setWalletProof(null);
    setActiveTab('home');
  };

  const brandName = platformConfig?.platformName || 'ROXEN';

  if (!authReady || (firebaseUser && profileLoading)) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 text-slate-200">
        <RoxenMark logoUrl={platformConfig?.logoUrl} size={48} />
        <p className="text-sm text-cyan-200/80">Loading {brandName}...</p>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <AuthScreen
        connectedWalletAddress={walletProof?.address ?? null}
        needsRegistration={Boolean(firebaseUser && !profile)}
        isAuthenticated={Boolean(firebaseUser)}
        currentUid={firebaseUser?.uid ?? null}
        platformConfig={platformConfig}
        busyWallet={busyWallet}
        registerBusy={registerBusy}
        error={authError}
        onClearError={() => setAuthError(null)}
        onConnectTonWallet={handleConnectTonWallet}
        onCompleteRegistration={handleCompleteRegistration}
        onDisconnect={handleSignOut}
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
            User ID <span className="font-mono text-cyan-300">{profile.userId}</span> ({profile.displayName}) has
            been suspended by an administrator. Please contact official {brandName} support.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[44px] rounded-full border border-cyan-400/30 text-sm font-medium text-white hover:bg-cyan-500/10 cursor-pointer"
          >
            Disconnect Wallet
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col text-[#F4F6FF]">
      {/* Desktop & Mobile Top Navigation Bar (Strict 3-zone contract, <= 56px height) */}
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
            onNavigate={setActiveTab}
            onRefresh={loadUserData}
          />
        )}
        {activeTab === 'team' && (
          <TeamView
            profile={profile}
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
            transactions={transactions}
            rewardPayouts={rewardPayouts}
            activeCampaigns={activeCampaigns}
            onNavigateHome={() => setActiveTab('home')}
          />
        )}
        {activeTab === 'profile' && (
          <ProfileView
            profile={profile}
            userPrivate={userPrivate}
            platformConfig={platformConfig}
            transactions={transactions}
            onSignOut={handleSignOut}
            onRefresh={loadUserData}
          />
        )}
      </main>

      {/* Floating Neon Mobile Bottom Navigation Dock — EXACTLY 4 items: Home, Team, Mining, Profile */}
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
                    active
                      ? 'text-white'
                      : 'text-indigo-200/70 hover:text-white'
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
