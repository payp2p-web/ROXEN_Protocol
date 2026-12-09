import { useState } from 'react';
import { Calculator, CheckCircle2, Coins } from 'lucide-react';
import { formatTokenAmount, getRewardTokenSymbol, GRAM_ACTIVATION_SPLIT } from '@shared/domain';
import {
  approveAndDistributeRewardPeriod,
  createAndCalculateRewardPeriod,
  fetchPayoutsForPeriod,
} from '@shared/services/adminService';
import {
  type PlatformConfig,
  type RewardPayout,
  type RewardPeriod,
  RewardPeriodStatus,
  type RewardPoolConfig,
  type UserProfile,
} from '@shared/types';

interface AdminRewardsViewProps {
  users: UserProfile[];
  rewardPool: RewardPoolConfig | null;
  rewardPeriods: RewardPeriod[];
  platformConfig: PlatformConfig | null;
  actor: { uid: string; email: string };
  onRefresh: () => Promise<void>;
}

export function AdminRewardsView({
  users,
  rewardPool,
  rewardPeriods,
  platformConfig,
  actor,
  onRefresh,
}: AdminRewardsViewProps) {
  const [label, setLabel] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [distributionAmount, setDistributionAmount] = useState('');
  const [creating, setCreating] = useState(false);

  const [selectedPeriod, setSelectedPeriod] = useState<RewardPeriod | null>(null);
  const [payouts, setPayouts] = useState<RewardPayout[]>([]);
  const [loadingPayouts, setLoadingPayouts] = useState(false);
  const [payoutTxHash, setPayoutTxHash] = useState('');
  const [distributing, setDistributing] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const availablePool = rewardPool?.availablePoolBalance ?? 0;
  const unallocatedPool = rewardPool?.unallocatedUplineBalance ?? 0;

  const handleCalculatePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amount = Number.parseFloat(distributionAmount);
    if (!label.trim() || !Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: 'error', text: `Enter a period label and valid positive ${gramSymbol} amount.` });
      return;
    }
    if (!rewardPool || amount > rewardPool.availablePoolBalance) {
      setFeedback({
        type: 'error',
        text: `Cannot exceed verified available Admin Reward Pool (${formatTokenAmount(availablePool)} ${gramSymbol}).`,
      });
      return;
    }

    setCreating(true);
    try {
      const res = await createAndCalculateRewardPeriod({
        label: label.trim(),
        startDate,
        endDate,
        availableDistributionAmount: amount,
        pool: rewardPool,
        users,
        actor,
      });
      setLabel('');
      setDistributionAmount('');
      setFeedback({
        type: 'success',
        text: `Calculated proportional distribution across ${res.payoutsCount} participating user(s) (total eligible ROXEN: ${formatTokenAmount(res.totalMiningTokens)}). Review below before approving.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to calculate reward period.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleInspectPeriod = async (period: RewardPeriod) => {
    setSelectedPeriod(period);
    setLoadingPayouts(true);
    try {
      const rows = await fetchPayoutsForPeriod(period.periodId);
      setPayouts(rows);
    } finally {
      setLoadingPayouts(false);
    }
  };

  const handleApproveAndDistribute = async () => {
    if (!selectedPeriod) return;
    setFeedback(null);
    setDistributing(true);
    try {
      await approveAndDistributeRewardPeriod({
        period: selectedPeriod,
        payouts,
        txHash: payoutTxHash.trim(),
        actor,
      });
      setPayoutTxHash('');
      setFeedback({
        type: 'success',
        text: `Period "${selectedPeriod.label}" approved and distributed. Period is now permanently locked against double payments.`,
      });
      setSelectedPeriod({ ...selectedPeriod, status: RewardPeriodStatus.DISTRIBUTED });
      await onRefresh();
      const updatedRows = await fetchPayoutsForPeriod(selectedPeriod.periodId);
      setPayouts(updatedRows);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Distribution failed.',
      });
    } finally {
      setDistributing(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          30-Day {gramSymbol} Reward Distribution
        </h1>
        <p className="text-sm text-slate-400">
          Proportional formula: (User Eligible ROXEN ÷ Total Eligible ROXEN) × Available
          Distribution Amount. Never distributes more than the verified pool.
        </p>
      </div>

      {/* Pool Accounting Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="roxen-glass rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Available Admin Reward Pool</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-300">
            {formatTokenAmount(availablePool)} {gramSymbol}
          </p>
          <p className="text-xs text-slate-500">
            Verified {GRAM_ACTIVATION_SPLIT.adminRewardPool} {gramSymbol} per DUO activation (NFT mining pool)
          </p>
        </div>
        <div className="roxen-glass rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Unallocated Upline Hold Balance</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-amber-300">
            {formatTokenAmount(unallocatedPool)} {gramSymbol}
          </p>
          <p className="text-xs text-slate-500">Held when 1st/2nd upline is missing or DUO inactive</p>
        </div>
        <div className="roxen-glass rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Total {gramSymbol} Distributed</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-white">
            {formatTokenAmount(rewardPool?.totalXrockDistributed ?? 0)} {gramSymbol}
          </p>
          <p className="text-xs text-slate-500">Across completed 30-day periods</p>
        </div>
      </section>

      {feedback && (
        <div
          className={`rounded-xl p-4 text-sm border ${
            feedback.type === 'error'
              ? 'border-rose-500/30 bg-rose-950/30 text-rose-200'
              : 'border-emerald-400/30 bg-emerald-950/25 text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleCalculatePeriod(e)}
          className="lg:col-span-5 roxen-glass rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Calculator className="w-4 h-4 text-violet-400" />
            New 30-Day Period
          </h2>
          <div className="space-y-3 text-sm">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Period Label</label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Cycle 1 — Jan 2027"
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Distribution Amount ({gramSymbol}) — Max {formatTokenAmount(availablePool)}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                max={availablePool}
                required
                value={distributionAmount}
                onChange={(e) => setDistributionAmount(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 font-mono text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={creating || availablePool <= 0}
            className="roxen-primary-btn w-full min-h-[44px] rounded-xl text-sm font-semibold text-white disabled:opacity-45 cursor-pointer"
          >
            {creating ? 'Calculating...' : 'Calculate Proportional Shares'}
          </button>
        </form>

        <div className="lg:col-span-7 roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Coins className="w-4 h-4 text-sky-400" />
            Distribution Periods ({rewardPeriods.length})
          </h2>
          {rewardPeriods.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              No 30-day reward periods created yet.
            </p>
          ) : (
            <div className="divide-y divide-cyan-400/15">
              {rewardPeriods.map((p) => (
                <div
                  key={p.periodId}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">{p.label}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      {formatTokenAmount(p.availableDistributionAmount)} {gramSymbol} ·{' '}
                      {p.participatingUsersCount} user(s) · {p.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleInspectPeriod(p)}
                    className="px-3.5 py-1.5 rounded-lg border border-cyan-400/25 hover:border-cyan-300/55 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Review Calculation
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Selected Period Calculation Review & Approval */}
      {selectedPeriod && (
        <section className="roxen-glass rounded-2xl p-6 space-y-5 border-violet-400/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-white">
                {selectedPeriod.label} · {selectedPeriod.status}
              </h2>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                Pool: {formatTokenAmount(selectedPeriod.availableDistributionAmount)} {gramSymbol}{' '}
                · Total Eligible Mining Tokens:{' '}
                {formatTokenAmount(selectedPeriod.totalEligibleMiningTokens)}
              </p>
            </div>
            {selectedPeriod.status !== RewardPeriodStatus.DISTRIBUTED && payouts.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={payoutTxHash}
                  onChange={(e) => setPayoutTxHash(e.target.value)}
                  placeholder="Optional TON batch txHash"
                  className="min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  disabled={distributing}
                  onClick={() => void handleApproveAndDistribute()}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {distributing ? 'Distributing...' : 'Approve & Distribute'}
                </button>
              </div>
            )}
          </div>

          {loadingPayouts ? (
            <p className="py-6 text-center text-sm text-slate-400">Loading calculation...</p>
          ) : payouts.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              No eligible users had a positive Mining Token balance for this period.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">User</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Eligible Mining Tokens</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Share %</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Calculated {gramSymbol}</th>
                    <th className="py-2.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cyan-400/10">
                  {payouts.map((row) => {
                    const pct =
                      row.totalPoolMiningTokens > 0
                        ? (row.eligibleMiningTokens / row.totalPoolMiningTokens) * 100
                        : 0;
                    return (
                      <tr key={row.payoutId}>
                        <td className="py-2.5 pr-4 text-white">
                          {row.displayName}{' '}
                          <span className="font-mono text-xs text-slate-400">(ID {row.userId})</span>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-300">
                          {formatTokenAmount(row.eligibleMiningTokens)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-400">
                          {pct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-emerald-300 font-medium">
                          {formatTokenAmount(row.calculatedXrockReward, 6)} {gramSymbol}
                        </td>
                        <td className="py-2.5 text-right text-xs text-slate-300">{row.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
