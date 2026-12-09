import { ExternalLink, Gift, Lock, Pickaxe } from 'lucide-react';
import {
  buildExplorerTxUrl,
  DUO_ACTIVATION_PRICE,
  formatTimestamp,
  formatTokenAmount,
  formatTransactionType,
  getNftLevelTable,
  getNftProgressionSummary,
  getRewardTokenSymbol,
  shortenHash,
} from '@shared/domain';
import {
  type AirdropCampaign,
  DuoStatus,
  type MiningRatesConfig,
  type PlatformConfig,
  type RewardPayout,
  type RewardPoolConfig,
  type TransactionRecord,
  TransactionType,
  type UserProfile,
} from '@shared/types';

interface MiningViewProps {
  profile: UserProfile;
  platformConfig: PlatformConfig | null;
  miningRates: MiningRatesConfig | null;
  rewardPool: RewardPoolConfig | null;
  transactions: TransactionRecord[];
  rewardPayouts: RewardPayout[];
  activeCampaigns: AirdropCampaign[];
  onNavigateHome: () => void;
}

export function MiningView({
  profile,
  platformConfig,
  miningRates,
  rewardPool,
  transactions,
  rewardPayouts,
  activeCampaigns,
  onNavigateHome,
}: MiningViewProps) {
  const progression = getNftProgressionSummary(profile.duoStatus, profile.directPartnersCount);
  const isMiningActive = profile.duoStatus === DuoStatus.ACTIVE;
  const miningTokenName = platformConfig?.miningTokenName?.trim() || 'ROXEN Coin';
  const miningTokenSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';
  const gramSymbol = getRewardTokenSymbol(platformConfig);

  const currentDailyRate =
    isMiningActive && miningRates?.rates?.[String(progression.currentLevel)] !== undefined
      ? miningRates.rates[String(progression.currentLevel)]
      : null;

  const levelTable = getNftLevelTable(Math.max(8, progression.currentLevel + 2));

  const miningHistory = transactions.filter(
    (tx) =>
      tx.type === TransactionType.MINING_ACCRUAL ||
      tx.type === TransactionType.NFT_LEVEL_UNLOCK,
  );

  const unclaimedAirdrop = Math.max(
    0,
    profile.airdropEligibleBalance - profile.airdropClaimedBalance,
  );

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            NFT Mining
          </h1>
          <p className="text-sm text-slate-400">
            Separate from DUO. {miningTokenName} accrues on a 24-hour server-verified schedule
            based on your unlocked NFT Mining Level.
          </p>
        </div>
        {!isMiningActive && (
          <button
            type="button"
            onClick={onNavigateHome}
            className="roxen-primary-btn min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Activate DUO to Unlock Level 1
          </button>
        )}
      </section>

      {/* Top 4 Required Mining Indicators */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="roxen-glass rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">Current NFT Level</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {isMiningActive ? `Level ${progression.currentLevel}` : 'Level 0'}
          </p>
          <p className={`text-xs font-medium ${isMiningActive ? 'text-emerald-300' : 'text-slate-400'}`}>
            Status: {isMiningActive ? 'ACTIVE' : profile.duoStatus === DuoStatus.PENDING ? 'DUO PENDING' : 'LOCKED'}
          </p>
        </div>

        <div className="roxen-glass rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">Daily Mining Rate</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {currentDailyRate !== null ? formatTokenAmount(currentDailyRate) : '—'}
          </p>
          <p className="text-xs text-slate-400">
            {currentDailyRate !== null
              ? `${miningTokenSymbol} per 24 hours`
              : isMiningActive
                ? 'Not yet configured by Admin'
                : 'Requires DUO activation'}
          </p>
        </div>

        <div className="roxen-glass rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">{miningTokenSymbol} Mining Balance</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {formatTokenAmount(profile.miningTokenBalance)}
          </p>
          <p className="text-xs text-slate-400 truncate">
            {miningTokenSymbol} Coin · Separate from {gramSymbol}
          </p>
        </div>

        <div className="roxen-glass rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">Next NFT Level</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            Level {progression.nextLevel}
          </p>
          <p className="text-xs text-slate-400">
            {isMiningActive
              ? `${progression.directReferralsRemaining} more direct partner(s)`
              : `Requires ${DUO_ACTIVATION_PRICE} ${gramSymbol} DUO activation`}
          </p>
        </div>
      </section>

      {/* Direct Referral Progress Card */}
      <section className="roxen-glass rounded-2xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {isMiningActive ? (
              <Pickaxe className="w-5 h-5 text-violet-400 shrink-0" />
            ) : (
              <Lock className="w-5 h-5 text-slate-400 shrink-0" />
            )}
            <h2 className="font-display text-lg font-semibold text-white">
              Direct Referral Progress
            </h2>
          </div>
          <p className="text-xs sm:text-sm font-mono tabular-nums text-violet-200">
            {profile.directPartnersCount} / {progression.nextLevelTotalRequired} direct referrals
            {isMiningActive ? ` (${progression.progressPercent}%)` : ''}
          </p>
        </div>

        <div className="w-full h-2.5 rounded-full bg-[#050824] border border-cyan-400/20 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all duration-300"
            style={{ width: `${isMiningActive ? progression.progressPercent : 0}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Only direct referrals count. Indirect team members do not count toward NFT Mining
            levels.
          </span>
          <span>
            {platformConfig?.miningTokenNetwork
              ? `${miningTokenSymbol} Coin Network: ${platformConfig.miningTokenNetwork}`
              : `${miningTokenSymbol} Coin contract pending Admin configuration`}
          </span>
        </div>

        {/* Progression Schedule Table */}
        <div className="overflow-x-auto pt-2">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                <th className="py-2.5 pr-4 font-medium">NFT Level</th>
                <th className="py-2.5 pr-4 font-medium text-right">Additional Direct</th>
                <th className="py-2.5 pr-4 font-medium text-right">Total Direct Required</th>
                <th className="py-2.5 pr-4 font-medium text-right">Daily Rate (24h)</th>
                <th className="py-2.5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyan-400/10">
              {levelTable.map((row) => {
                const unlocked = isMiningActive && progression.currentLevel >= row.level;
                const configuredRate = miningRates?.rates?.[String(row.level)];
                return (
                  <tr
                    key={row.level}
                    className={
                      isMiningActive && progression.currentLevel === row.level
                        ? 'bg-violet-500/10'
                        : 'hover:bg-cyan-400/5'
                    }
                  >
                    <td className="py-2.5 pr-4 font-mono tabular-nums font-medium text-white">
                      Level {row.level}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-300">
                      {row.level === 1 ? 'DUO activation' : `+${row.additionalDirectReferrals}`}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-200">
                      {row.totalDirectReferrals}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-300">
                      {configuredRate !== undefined
                        ? `${formatTokenAmount(configuredRate)} ${miningTokenSymbol}`
                        : 'Unconfigured'}
                    </td>
                    <td
                      className={`py-2.5 text-right text-xs font-medium ${
                        unlocked ? 'text-emerald-300' : 'text-slate-500'
                      }`}
                    >
                      {unlocked
                        ? progression.currentLevel === row.level
                          ? 'Current'
                          : 'Unlocked'
                        : 'Locked'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mining History */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Mining History</h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {miningHistory.length} record(s)
          </span>
        </div>

        {miningHistory.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            No mining accruals or NFT level unlocks recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Event</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount / Level</th>
                  <th className="py-2.5 pr-4 font-medium">Notes</th>
                  <th className="py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {miningHistory.map((tx) => (
                  <tr key={tx.txId}>
                    <td className="py-3 pr-4 text-slate-100 font-medium whitespace-nowrap">
                      {formatTransactionType(tx.type)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums text-white whitespace-nowrap">
                      {tx.type === TransactionType.NFT_LEVEL_UNLOCK
                        ? `Level ${tx.amount}`
                        : `${formatTokenAmount(tx.amount)} ${tx.tokenSymbol}`}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-400 max-w-xs truncate">
                      {tx.notes}
                    </td>
                    <td className="py-3 text-right text-xs text-slate-400 whitespace-nowrap">
                      {formatTimestamp(tx.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 30-Day GRAM Reward History */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              30-Day {gramSymbol} Reward History
            </h2>
            <p className="text-xs text-slate-400">
              Proportional pool share: (Your eligible {miningTokenSymbol} ÷ Total eligible{' '}
              {miningTokenSymbol}) × Available {gramSymbol} distribution. No fixed exchange rate is
              guaranteed.
            </p>
          </div>
          {rewardPool && (
            <div className="text-left sm:text-right shrink-0">
              <p className="text-xs text-slate-400">Verified Pool Balance</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-sky-300">
                {formatTokenAmount(rewardPool.availablePoolBalance)} {gramSymbol}
              </p>
            </div>
          )}
        </div>

        {rewardPayouts.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            No 30-day {gramSymbol} reward distributions recorded for your account yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Period</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Eligible Mining</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Pool ({gramSymbol})</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Calculated Reward</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Tx Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {rewardPayouts.map((payout) => {
                  const link = buildExplorerTxUrl(platformConfig?.explorerUrl, payout.txHash);
                  return (
                    <tr key={payout.payoutId}>
                      <td className="py-3 pr-4 font-medium text-white whitespace-nowrap">
                        {payout.periodLabel}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {formatTokenAmount(payout.eligibleMiningTokens)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {formatTokenAmount(payout.availableXrockPool)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-emerald-300 font-medium whitespace-nowrap">
                        {formatTokenAmount(payout.calculatedXrockReward, 6)} {gramSymbol}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-200 whitespace-nowrap">
                        {payout.status}
                      </td>
                      <td className="py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                        {link ? (
                          <a
                            href={link}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                          >
                            {shortenHash(payout.txHash)}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          shortenHash(payout.txHash)
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Referral Airdrop Entitlements (Clearly Separate from NFT Mining) */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Gift className="w-4 h-4 text-sky-400" />
            Referral Airdrop Progress
          </h2>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-300">
            <span>Eligible: {formatTokenAmount(profile.airdropEligibleBalance)}</span>
            <span aria-hidden="true">·</span>
            <span>Claimed: {formatTokenAmount(profile.airdropClaimedBalance)}</span>
            <span aria-hidden="true">·</span>
            <span className="text-sky-300">Unclaimed: {formatTokenAmount(unclaimedAirdrop)}</span>
          </div>
        </div>
        {activeCampaigns.length === 0 ? (
          <p className="text-xs text-slate-400">
            No active referral airdrop campaigns right now. Campaign eligibility rules and per-referral
            allocations are configured strictly by Admin.
          </p>
        ) : (
          <div className="divide-y divide-cyan-400/15">
            {activeCampaigns.map((c) => {
              const meetsCount = profile.directPartnersCount >= c.minDirectReferrals;
              const meetsDuo = !c.requireDuoActive || profile.duoStatus === DuoStatus.ACTIVE;
              const qualified = meetsCount && meetsDuo;
              return (
                <div
                  key={c.campaignId}
                  className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-medium text-white">{c.title}</p>
                    <p className="text-xs text-slate-400">
                      {c.startDate || 'TBD'} to {c.endDate || 'TBD'} · Min {c.minDirectReferrals}{' '}
                      direct{c.requireDuoActive ? ' · DUO Active required' : ''}
                    </p>
                  </div>
                  <div className="text-left sm:text-right text-xs">
                    <p className={qualified ? 'text-emerald-300 font-medium' : 'text-slate-400'}>
                      {qualified ? 'Eligible' : `${profile.directPartnersCount} / ${c.minDirectReferrals} direct`}
                    </p>
                    <p className="font-mono tabular-nums text-slate-300">
                      {c.allocationPerReferral !== null && c.allocationPerReferral !== undefined
                        ? `${formatTokenAmount(c.allocationPerReferral)} ${c.tokenSymbol || 'tokens'} / referral`
                        : 'Rate unconfigured'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
