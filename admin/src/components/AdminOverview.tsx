import { AlertCircle, ExternalLink } from 'lucide-react';
import {
  buildExplorerTxUrl,
  formatTimestamp,
  formatTokenAmount,
  formatTransactionType,
  getMissingBlockchainConfig,
  getRewardTokenSymbol,
  shortenHash,
} from '@shared/domain';
import {
  DuoStatus,
  type PlatformConfig,
  type RewardPoolConfig,
  type TransactionRecord,
  TransactionStatus,
  TransactionType,
  type UserProfile,
} from '@shared/types';

interface AdminOverviewProps {
  users: UserProfile[];
  transactions: TransactionRecord[];
  rewardPool: RewardPoolConfig | null;
  platformConfig: PlatformConfig | null;
  onNavigate: (
    section: 'users' | 'ledger' | 'mining' | 'tasks' | 'rewards' | 'settings' | 'audit',
  ) => void;
}

export function AdminOverview({
  users,
  transactions,
  rewardPool,
  platformConfig,
  onNavigate,
}: AdminOverviewProps) {
  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const miningSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';
  const missingConfig = getMissingBlockchainConfig(platformConfig);

  const totalUsers = users.length;
  const duoActiveUsers = users.filter((u) => u.duoStatus === DuoStatus.ACTIVE).length;
  const totalDirectPartners = users.reduce((sum, u) => sum + (u.directPartnersCount || 0), 0);
  const totalTeamMembers = users.reduce(
    (sum, u) => sum + Math.max(0, (u.totalTeamCount || 0) - (u.directPartnersCount || 0)),
    0,
  );
  const totalMiningAccrued = users.reduce((sum, u) => sum + (u.miningTokenBalance || 0), 0);
  const pendingDuoCount = transactions.filter(
    (t) => t.type === TransactionType.DUO_ACTIVATION && t.status === TransactionStatus.PENDING,
  ).length;
  const autoReferralPayouts = transactions.filter(
    (t) =>
      t.type === TransactionType.DIRECT_REFERRAL_COMMISSION ||
      t.type === TransactionType.SECOND_LEVEL_COMMISSION,
  );
  const autoReferralAmount = autoReferralPayouts.reduce((sum, t) => sum + t.amount, 0);

  const metrics = [
    { label: 'Total Registered Users', value: String(totalUsers), sub: 'Sequential serial IDs' },
    { label: 'DUO Active Users', value: String(duoActiveUsers), sub: `${pendingDuoCount} pending verification` },
    { label: 'Total Direct Partners', value: String(totalDirectPartners), sub: 'Level 1 referral links' },
    { label: 'Total Team Members', value: String(totalTeamMembers), sub: 'Indirect downstream links' },
    {
      label: 'Total Mining Accrued',
      value: formatTokenAmount(totalMiningAccrued),
      sub: miningSymbol,
    },
    {
      label: `Total ${gramSymbol} Received`,
      value: formatTokenAmount(rewardPool?.totalXrockReceived ?? 0),
      sub: 'From verified DUO activations',
    },
    {
      label: 'Available Reward Pool',
      value: formatTokenAmount(rewardPool?.availablePoolBalance ?? 0),
      sub: `${gramSymbol} ready for 30-day pool`,
    },
    {
      label: 'Unallocated Upline Hold',
      value: formatTokenAmount(rewardPool?.unallocatedUplineBalance ?? 0),
      sub: `${gramSymbol} held by fallback policy`,
    },
    {
      label: `Total ${gramSymbol} Distributed`,
      value: formatTokenAmount(rewardPool?.totalXrockDistributed ?? 0),
      sub: 'Completed 30-day payouts',
    },
    {
      label: `Auto ${gramSymbol} Payouts`,
      value: `${formatTokenAmount(autoReferralAmount)} ${gramSymbol}`,
      sub: `${autoReferralPayouts.length} direct wallet payout(s)`,
    },
  ];

  const recent = transactions.slice(0, 12);

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Operations Overview
        </h1>
        <p className="text-sm text-slate-400">
          Live metrics synchronized from Cloudflare D1 and on-chain TON verification.
        </p>
      </div>

      {missingConfig.length > 0 && (
        <div className="roxen-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-amber-400/25">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-200">
                Blockchain Configuration Incomplete
              </p>
              <p className="text-xs text-slate-300">
                Missing owner-supplied values: {missingConfig.join(', ')}. Live on-chain DUO
                activation stays disabled on the User Website until these are configured.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="min-h-[40px] px-4 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-xs font-semibold text-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Configure Network
          </button>
        </div>
      )}

      {/* 10 Core Admin KPI Grid */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        {metrics.map((m) => (
          <div key={m.label} className="roxen-glass rounded-2xl p-5 space-y-1.5">
            <p className="text-xs text-slate-400">{m.label}</p>
            <p className="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-white truncate">
              {m.value}
            </p>
            <p className="text-xs text-slate-500 truncate">{m.sub}</p>
          </div>
        ))}
      </section>

      {/* Pending Action Shortcuts */}
      {pendingDuoCount > 0 && (
        <section className="roxen-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-slate-200">
            Pending items requiring verification:{' '}
            <span className="font-mono tabular-nums text-amber-300 font-semibold">
              {pendingDuoCount} DUO activation(s)
            </span>
          </p>
          <button
            type="button"
            onClick={() => onNavigate('ledger')}
            className="min-h-[40px] px-4 rounded-xl roxen-btn-magenta text-xs font-semibold text-white cursor-pointer"
          >
            Review Pending Queue
          </button>
        </section>
      )}

      {/* Recent Transactions Table */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Recent Transactions</h2>
          <button
            type="button"
            onClick={() => onNavigate('ledger')}
            className="text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
          >
            Open Complete Ledger ({transactions.length})
          </button>
        </div>

        {recent.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            No transactions recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">User ID</th>
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Tx Hash</th>
                  <th className="py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {recent.map((tx) => {
                  const link = buildExplorerTxUrl(platformConfig?.explorerUrl, tx.txHash);
                  return (
                    <tr key={tx.txId} className="hover:bg-cyan-400/5">
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-violet-200 whitespace-nowrap">
                        {tx.userId > 0 ? `#${tx.userId}` : 'POOL'}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-100 whitespace-nowrap">
                        {formatTransactionType(tx.type)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-white whitespace-nowrap">
                        {formatTokenAmount(tx.amount)} {tx.tokenSymbol}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-300 whitespace-nowrap">
                        {tx.status}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                        {link ? (
                          <a
                            href={link}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                          >
                            {shortenHash(tx.txHash)}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          shortenHash(tx.txHash)
                        )}
                      </td>
                      <td className="py-2.5 text-right text-xs text-slate-400 whitespace-nowrap">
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
