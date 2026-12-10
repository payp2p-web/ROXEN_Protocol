import { useCallback, useEffect, useState } from 'react';
import {
  Coins,
  Crown,
  FileText,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Pickaxe,
  ReceiptText,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { connectTonWalletForLogin, disconnectTonWallet } from '@shared/blockchain';
import { RoxenMark } from '@shared/components/RoxenMark';
import { formatTimestamp, shortenAddress } from '@shared/domain';
import {
  type AdminMiningDashboardData,
  authenticateAdminWithTelegram,
  bootstrapSuperAdmin,
  checkCurrentAdminSession,
  fetchAdminBootstrapStatus,
  fetchAdminMiningDashboard,
  fetchAdminSettingsBundle,
  fetchAllAdmins,
  fetchAllAuditLogsAdmin,
  fetchAllCampaignsAdmin,
  fetchAllDuosAdmin,
  fetchAllRewardPeriodsAdmin,
  fetchAllTasksAdmin,
  fetchAllTransactionsAdmin,
  fetchAllUsersAdmin,
  loginAdminWithCode,
  loginAdminWithEmail,
  loginAdminWithWallet,
  logoutAdminSession,
} from '@shared/services/adminService';
import { getTelegramInitData, initTelegramMiniApp } from '@shared/telegram';
import {
  type AdminRecord,
  AdminRole,
  type AirdropCampaign,
  type AuditLogRecord,
  type DuoDistributionRecord,
  type DuoRecord,
  type MiningRatesConfig,
  type PlatformConfig,
  type RewardPeriod,
  type RewardPoolConfig,
  type TaskItem,
  type TaskSubmissionItem,
  type TransactionRecord,
  type UserProfile,
} from '@shared/types';
import { AdminLedgerView } from './components/AdminLedgerView';
import { AdminLoginScreen } from './components/AdminLoginScreen';
import { AdminMiningAirdropView } from './components/AdminMiningAirdropView';
import { AdminOverview } from './components/AdminOverview';
import { AdminRewardsView } from './components/AdminRewardsView';
import { AdminSettingsView } from './components/AdminSettingsView';
import { AdminTasksView } from './components/AdminTasksView';
import { AdminUsersView } from './components/AdminUsersView';

type AdminSection =
  | 'overview'
  | 'users'
  | 'ledger'
  | 'mining'
  | 'tasks'
  | 'rewards'
  | 'settings'
  | 'audit';

const SIDEBAR_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users & Referrals', icon: Users },
  { id: 'ledger', label: 'Transactions & DUO', icon: ReceiptText },
  { id: 'mining', label: 'Mining & Airdrops', icon: Pickaxe },
  { id: 'tasks', label: 'Task Rewards', icon: ListChecks },
  { id: 'rewards', label: '30-Day Rewards', icon: Coins },
  { id: 'settings', label: 'Settings & Roles', icon: Settings },
  { id: 'audit', label: 'Activity Logs', icon: FileText },
];

export function AdminApp() {
  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);
  const [authorizedRole, setAuthorizedRole] = useState<AdminRole | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [bootstrapSecretRequired, setBootstrapSecretRequired] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [duos, setDuos] = useState<DuoRecord[]>([]);
  const [duoDistributions, setDuoDistributions] = useState<DuoDistributionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig | null>(null);
  const [miningRates, setMiningRates] = useState<MiningRatesConfig | null>(null);
  const [rewardPool, setRewardPool] = useState<RewardPoolConfig | null>(null);
  const [miningDashboard, setMiningDashboard] = useState<AdminMiningDashboardData | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskSubmissions, setTaskSubmissions] = useState<TaskSubmissionItem[]>([]);
  const [campaigns, setCampaigns] = useState<AirdropCampaign[]>([]);
  const [rewardPeriods, setRewardPeriods] = useState<RewardPeriod[]>([]);

  useEffect(() => {
    let mounted = true;
    initTelegramMiniApp();

    async function bootstrapAuth() {
      try {
        const [boot, existingSession] = await Promise.all([
          fetchAdminBootstrapStatus().catch(() => ({
            bootstrapAvailable: false,
            locked: true,
            bootstrapSecretRequired: false,
          })),
          checkCurrentAdminSession(),
        ]);

        if (!mounted) return;
        setBootstrapAvailable(boot.bootstrapAvailable);
        setBootstrapSecretRequired(boot.bootstrapSecretRequired);

        if (existingSession) {
          setAdminUser(existingSession.user);
          setAuthorizedRole(existingSession.role);
          return;
        }

        const initData = getTelegramInitData();
        if (initData) {
          try {
            const tgSession = await authenticateAdminWithTelegram(initData);
            if (mounted) {
              setAdminUser(tgSession.user);
              setAuthorizedRole(tgSession.role);
            }
          } catch (err) {
            if (mounted) {
              setAuthError(
                err instanceof Error
                  ? err.message
                  : 'Telegram account is not authorized as an administrator.',
              );
            }
          }
        }
      } finally {
        if (mounted) setAuthReady(true);
      }
    }

    void bootstrapAuth();
    return () => {
      mounted = false;
    };
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!adminUser || !authorizedRole) return;
    setRefreshing(true);
    try {
      const [
        allUsers,
        allTxs,
        duoBundle,
        allLogs,
        allAdmins,
        settingsBundle,
        miningBundle,
        taskBundle,
        allCampaigns,
        allPeriods,
      ] = await Promise.all([
        fetchAllUsersAdmin(),
        fetchAllTransactionsAdmin(),
        fetchAllDuosAdmin(),
        fetchAllAuditLogsAdmin(),
        fetchAllAdmins(),
        fetchAdminSettingsBundle(),
        fetchAdminMiningDashboard(),
        fetchAllTasksAdmin(),
        fetchAllCampaignsAdmin(),
        fetchAllRewardPeriodsAdmin(),
      ]);

      setUsers(allUsers);
      setTransactions(allTxs);
      setDuos(duoBundle.duos);
      setDuoDistributions(duoBundle.distributions);
      setAuditLogs(allLogs);
      setAdmins(allAdmins);
      setPlatformConfig(settingsBundle.platformConfig);
      setMiningRates(settingsBundle.miningRates);
      setRewardPool(settingsBundle.rewardPool);
      setMiningDashboard(miningBundle);
      setTasks(taskBundle.tasks);
      setTaskSubmissions(taskBundle.submissions);
      setCampaigns(allCampaigns);
      setRewardPeriods(allPeriods);
    } finally {
      setRefreshing(false);
    }
  }, [adminUser, authorizedRole]);

  useEffect(() => {
    if (authorizedRole) {
      void loadAdminData();
    }
  }, [authorizedRole, loadAdminData]);

  // Lightweight polling while DUO activations are pending on-chain
  useEffect(() => {
    if (!authorizedRole) return;
    const hasPendingDuo = duos.some((d) => d.status === 'PENDING');
    if (!hasPendingDuo) return;
    const timer = window.setInterval(() => {
      void loadAdminData();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [authorizedRole, duos, loadAdminData]);

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setAccessDenied(false);
    setAuthBusy(true);
    try {
      const res = await loginAdminWithEmail({ email, password });
      setAdminUser(res.user);
      setAuthorizedRole(res.role);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid administrator email or password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleWalletSignIn = async () => {
    setAuthError(null);
    setAccessDenied(false);
    setAuthBusy(true);
    try {
      const conn = await connectTonWalletForLogin('all', platformConfig?.walletConnectProjectId);
      const res = await loginAdminWithWallet({
        rawAddress: conn.rawAddress,
        friendlyAddress: conn.address,
        publicKey: conn.publicKey,
        chainId: conn.chainId,
        tonProof: conn.tonProof,
      });
      setAdminUser(res.user);
      setAuthorizedRole(res.role);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with TON wallet.';
      if (msg.toLowerCase().includes('not registered') || msg.toLowerCase().includes('authorized admin role')) {
        setAccessDenied(true);
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTelegramCodeSignIn = async (code: string) => {
    setAuthError(null);
    setAccessDenied(false);
    setAuthBusy(true);
    try {
      const res = await loginAdminWithCode(code);
      setAdminUser(res.user);
      setAuthorizedRole(res.role);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid or expired Telegram bot code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleBootstrapSuperAdmin = async (params: {
    email?: string;
    password?: string;
    telegramId?: string;
    displayName?: string;
    bootstrapSecret?: string;
  }) => {
    setAuthError(null);
    setAccessDenied(false);
    setAuthBusy(true);
    try {
      const res = await bootstrapSuperAdmin(params);
      setBootstrapAvailable(false);
      setAdminUser(res.user);
      setAuthorizedRole(res.role);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Super Admin bootstrap failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await logoutAdminSession();
    await disconnectTonWallet();
    setAdminUser(null);
    setAuthorizedRole(null);
    setAccessDenied(false);
    setSection('overview');
  };

  if (!authReady) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3 text-cyan-200/80">
        <RoxenMark logoUrl={platformConfig?.logoUrl} size={44} />
        <p className="text-sm">Verifying administrator session...</p>
      </div>
    );
  }

  if (!adminUser || !authorizedRole) {
    return (
      <AdminLoginScreen
        bootstrapAvailable={bootstrapAvailable}
        bootstrapSecretRequired={bootstrapSecretRequired}
        accessDenied={accessDenied}
        busy={authBusy}
        error={authError}
        logoUrl={platformConfig?.logoUrl}
        onEmailSignIn={handleEmailSignIn}
        onWalletSignIn={handleWalletSignIn}
        onTelegramCodeSignIn={handleTelegramCodeSignIn}
        onBootstrapSuperAdmin={handleBootstrapSuperAdmin}
        onSignOut={handleSignOut}
      />
    );
  }

  const actor = {
    uid: adminUser.uid,
    telegramId: adminUser.telegramId,
    memberId: adminUser.userId,
    role: authorizedRole,
  };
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
            <p className="text-xs font-medium text-white truncate">
              {adminUser.displayName} · #{adminUser.userId}
            </p>
            {adminUser.walletAddress && (
              <p className="text-[11px] font-mono text-slate-400 truncate">
                {shortenAddress(adminUser.walletAddress)}
              </p>
            )}
            <p className="text-[11px] font-mono inline-flex items-center gap-1.5 text-[#00F0FF]">
              {authorizedRole === AdminRole.SUPER_ADMIN && (
                <Crown className="w-3.5 h-3.5 text-[#FFD43B] fill-[#FFD43B] shrink-0" />
              )}
              <span className={authorizedRole === AdminRole.SUPER_ADMIN ? 'text-[#FFD43B]' : ''}>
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
              duoDistributions={duoDistributions}
              platformConfig={platformConfig}
              onRefresh={loadAdminData}
            />
          )}
          {section === 'mining' && (
            <AdminMiningAirdropView
              platformConfig={platformConfig}
              miningRates={miningRates}
              miningDashboard={miningDashboard}
              campaigns={campaigns}
              onRefresh={loadAdminData}
            />
          )}
          {section === 'tasks' && (
            <AdminTasksView
              tasks={tasks}
              submissions={taskSubmissions}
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
                  Append-only administrative security record stored in Cloudflare D1.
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
