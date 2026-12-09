import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Coins,
  Crown,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Pickaxe,
  ReceiptText,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { RoxenMark } from '@shared/components/RoxenMark';
import { SupabaseSetupScreen } from '@shared/components/SupabaseSetupScreen';
import { formatTimestamp } from '@shared/domain';
import {
  checkIsAuthorizedAdmin,
  fetchAdminSettingsBundle,
  fetchAllAdmins,
  fetchAllAuditLogsAdmin,
  fetchAllCampaignsAdmin,
  fetchAllDuosAdmin,
  fetchAllRewardPeriodsAdmin,
  fetchAllTransactionsAdmin,
  fetchAllUsersAdmin,
} from '@shared/services/adminService';
import { isSupabaseConfigured, supabase } from '@shared/supabase';
import type {
  AdminRecord,
  AdminRole,
  AirdropCampaign,
  AuditLogRecord,
  DuoRecord,
  MiningRatesConfig,
  PlatformConfig,
  RewardPeriod,
  RewardPoolConfig,
  TransactionRecord,
  UserProfile,
} from '@shared/types';
import { AdminLedgerView } from './components/AdminLedgerView';
import { AdminLoginScreen } from './components/AdminLoginScreen';
import { AdminMiningAirdropView } from './components/AdminMiningAirdropView';
import { AdminOverview } from './components/AdminOverview';
import { AdminRewardsView } from './components/AdminRewardsView';
import { AdminSettingsView } from './components/AdminSettingsView';
import { AdminUsersView } from './components/AdminUsersView';

type AdminSection = 'overview' | 'users' | 'ledger' | 'mining' | 'rewards' | 'settings' | 'audit';

const SIDEBAR_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users & Referrals', icon: Users },
  { id: 'ledger', label: 'Transactions & DUO', icon: ReceiptText },
  { id: 'mining', label: 'Mining & Airdrops', icon: Pickaxe },
  { id: 'rewards', label: '30-Day Rewards', icon: Coins },
  { id: 'settings', label: 'Settings & Roles', icon: Settings },
  { id: 'audit', label: 'Activity Logs', icon: FileText },
];

export function AdminApp() {
  if (!isSupabaseConfigured || !supabase) {
    return <SupabaseSetupScreen scopeLabel="Admin Website" />;
  }

  return <ConfiguredAdminApp />;
}

function ConfiguredAdminApp() {
  const client = supabase!;
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [checkingRole, setCheckingRole] = useState(false);
  const [authorizedRole, setAuthorizedRole] = useState<AdminRole | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [duos, setDuos] = useState<DuoRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig | null>(null);
  const [miningRates, setMiningRates] = useState<MiningRatesConfig | null>(null);
  const [rewardPool, setRewardPool] = useState<RewardPoolConfig | null>(null);
  const [campaigns, setCampaigns] = useState<AirdropCampaign[]>([]);
  const [rewardPeriods, setRewardPeriods] = useState<RewardPeriod[]>([]);

  const verifyUserRole = useCallback(async (user: User | null) => {
    setAuthUser(user);
    setAuthReady(true);
    if (!user) {
      setAuthorizedRole(null);
      setCheckingRole(false);
      return;
    }
    setCheckingRole(true);
    const res = await checkIsAuthorizedAdmin();
    setAuthorizedRole(res.authorized ? res.role : null);
    setCheckingRole(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    void client.auth.getSession().then(({ data }) => {
      if (mounted) {
        void verifyUserRole(data.session?.user ?? null);
      }
    });

    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      void verifyUserRole(session?.user ?? null);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [client, verifyUserRole]);

  const loadAdminData = useCallback(async () => {
    if (!authUser || !authorizedRole) return;
    setRefreshing(true);
    try {
      const [
        allUsers,
        allTxs,
        allDuos,
        allLogs,
        allAdmins,
        settingsBundle,
        allCampaigns,
        allPeriods,
      ] = await Promise.all([
        fetchAllUsersAdmin(),
        fetchAllTransactionsAdmin(),
        fetchAllDuosAdmin(),
        fetchAllAuditLogsAdmin(),
        fetchAllAdmins(),
        fetchAdminSettingsBundle(),
        fetchAllCampaignsAdmin(),
        fetchAllRewardPeriodsAdmin(),
      ]);

      setUsers(allUsers);
      setTransactions(allTxs);
      setDuos(allDuos);
      setAuditLogs(allLogs);
      setAdmins(allAdmins);
      setPlatformConfig(settingsBundle.platformConfig);
      setMiningRates(settingsBundle.miningRates);
      setRewardPool(settingsBundle.rewardPool);
      setCampaigns(allCampaigns);
      setRewardPeriods(allPeriods);
    } finally {
      setRefreshing(false);
    }
  }, [authUser, authorizedRole]);

  useEffect(() => {
    if (authorizedRole) {
      void loadAdminData();
    }
  }, [authorizedRole, loadAdminData]);

  // Supabase Realtime updates for admin operations
  useEffect(() => {
    if (!authorizedRole) return;
    const channel = client
      .channel('roxen-admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        void fetchAllUsersAdmin().then(setUsers).catch(() => undefined);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'duos' }, () => {
        void fetchAllDuosAdmin().then(setDuos).catch(() => undefined);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
        void fetchAllTransactionsAdmin().then(setTransactions).catch(() => undefined);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_logs' }, () => {
        void fetchAllAuditLogsAdmin().then(setAuditLogs).catch(() => undefined);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, () => {
        void fetchAdminSettingsBundle()
          .then((b) => {
            setPlatformConfig(b.platformConfig);
            setMiningRates(b.miningRates);
            setRewardPool(b.rewardPool);
          })
          .catch(() => undefined);
      })
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [client, authorizedRole]);

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.href,
        },
      });
      if (error) throw new Error(error.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start Google OAuth sign-in.');
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await client.auth.signOut();
    setAuthorizedRole(null);
    setSection('overview');
  };

  if (!authReady || checkingRole) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3 text-cyan-200/80">
        <RoxenMark logoUrl={platformConfig?.logoUrl} size={44} />
        <p className="text-sm">Verifying administrator authorization...</p>
      </div>
    );
  }

  if (!authUser || !authorizedRole) {
    return (
      <AdminLoginScreen
        authUser={authUser}
        accessDenied={Boolean(authUser && !authorizedRole)}
        busy={authBusy}
        error={authError}
        logoUrl={platformConfig?.logoUrl}
        onEmailSignIn={handleEmailSignIn}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
      />
    );
  }

  const actor = { uid: authUser.id, email: authUser.email || '' };
  const activeItem = SIDEBAR_ITEMS.find((i) => i.id === section)!;

  return (
    <div className="min-h-dvh flex text-[#F4F6FF]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 shrink-0 border-r border-cyan-400/20 bg-[#050929]/90 backdrop-blur-xl">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-cyan-400/15">
          <RoxenMark logoUrl={platformConfig?.logoUrl} size={28} />
          <span className="font-display text-base font-bold text-white whitespace-nowrap">
            ROXEN Admin
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1.5">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full min-h-[42px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-all cursor-pointer ${
                  active
                    ? 'roxen-primary-btn text-white'
                    : 'text-indigo-200/75 hover:text-white hover:bg-cyan-400/10 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-cyan-400/15 space-y-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-white truncate">{authUser.email}</p>
            <p className="text-[11px] font-mono inline-flex items-center gap-1.5 text-[#00F0FF]">
              {authorizedRole === 'SUPER_ADMIN' && (
                <Crown className="w-3.5 h-3.5 text-[#FFD43B] fill-[#FFD43B] shrink-0" />
              )}
              <span className={authorizedRole === 'SUPER_ADMIN' ? 'text-[#FFD43B]' : ''}>
                {authorizedRole}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[38px] px-3 rounded-xl border border-cyan-400/25 hover:border-rose-400/50 text-xs font-medium text-indigo-100 hover:text-rose-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#030519]/80 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-[#050929]/95 backdrop-blur-xl border-r border-cyan-400/25 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-cyan-400/15">
              <div className="flex items-center gap-2">
                <RoxenMark logoUrl={platformConfig?.logoUrl} size={26} />
                <span className="font-display text-base font-bold text-white">ROXEN Admin</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-indigo-200 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1.5">
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 cursor-pointer ${
                      active ? 'roxen-primary-btn text-white' : 'text-indigo-200/75 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-cyan-400/15">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full min-h-[42px] rounded-xl border border-cyan-400/25 text-xs font-medium text-indigo-100 flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 roxen-glass-bar border-b flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 text-slate-300 hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-sm text-slate-400 truncate">
              <span>Admin</span>
              <span className="mx-2 text-slate-600">/</span>
              <span className="text-white font-medium">{activeItem.label}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAdminData()}
            className="min-h-[36px] px-3.5 rounded-full border border-cyan-400/30 hover:border-cyan-300/60 bg-[#060B2E]/80 text-xs font-medium text-cyan-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#00F0FF] ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Syncing...' : 'Refresh'}
          </button>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {section === 'overview' && (
            <AdminOverview
              users={users}
              transactions={transactions}
              rewardPool={rewardPool}
              platformConfig={platformConfig}
              onNavigate={(s) => setSection(s)}
            />
          )}
          {section === 'users' && (
            <AdminUsersView users={users} onRefresh={loadAdminData} />
          )}
          {section === 'ledger' && (
            <AdminLedgerView
              transactions={transactions}
              duos={duos}
              platformConfig={platformConfig}
              onRefresh={loadAdminData}
            />
          )}
          {section === 'mining' && (
            <AdminMiningAirdropView
              platformConfig={platformConfig}
              miningRates={miningRates}
              campaigns={campaigns}
              onRefresh={loadAdminData}
            />
          )}
          {section === 'rewards' && (
            <AdminRewardsView
              rewardPool={rewardPool}
              rewardPeriods={rewardPeriods}
              platformConfig={platformConfig}
              onRefresh={loadAdminData}
            />
          )}
          {section === 'settings' && (
            <AdminSettingsView
              platformConfig={platformConfig}
              admins={admins}
              actor={actor}
              onRefresh={loadAdminData}
            />
          )}
          {section === 'audit' && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Immutable Activity Logs
                </h1>
                <p className="text-sm text-slate-400">
                  Append-only administrative security record. Cannot be edited or deleted even by
                  administrators.
                </p>
              </div>
              <div className="roxen-glass rounded-2xl overflow-hidden">
                {auditLogs.length === 0 ? (
                  <p className="py-12 text-center text-sm text-slate-400">
                    No administrative actions recorded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead>
                        <tr className="border-b border-violet-300/10 text-xs text-slate-400">
                          <th className="py-3 px-4 font-medium">Timestamp</th>
                          <th className="py-3 px-4 font-medium">Actor</th>
                          <th className="py-3 px-4 font-medium">Action</th>
                          <th className="py-3 px-4 font-medium">Summary</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-violet-300/8">
                        {auditLogs.map((log) => (
                          <tr key={log.logId} className="hover:bg-violet-500/5">
                            <td className="py-2.5 px-4 text-xs text-slate-400 whitespace-nowrap">
                              {formatTimestamp(log.createdAt)}
                            </td>
                            <td className="py-2.5 px-4 text-xs font-mono text-slate-300 whitespace-nowrap">
                              {log.actorEmail}
                            </td>
                            <td className="py-2.5 px-4 text-xs font-mono text-sky-300 whitespace-nowrap">
                              {log.action}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-200">{log.summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
