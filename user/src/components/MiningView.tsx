import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Gift,
  ListChecks,
  Loader2,
  Lock,
  Pickaxe,
  Send,
} from 'lucide-react';
import { sendNftMiningClaimTransaction } from '@shared/blockchain';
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
import { computeClientMiningCountdown } from '@shared/miningCountdown';
import {
  prepareNftMiningClaimIntent,
  submitNftMiningClaimBoc,
  submitTaskCompletion,
} from '@shared/services/userService';
import { openTelegramLink } from '@shared/telegram';
import {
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
  TransactionType,
  type UserProfile,
} from '@shared/types';

interface MiningViewProps {
  profile: UserProfile;
  platformConfig: PlatformConfig | null;
  miningRates: MiningRatesConfig | null;
  rewardPool: RewardPoolConfig | null;
  miningStatus: NftMiningStatusPayload | null;
  tasks: TaskItem[];
  taskSubmissions: TaskSubmissionItem[];
  transactions: TransactionRecord[];
  rewardPayouts: RewardPayout[];
  activeCampaigns: AirdropCampaign[];
  onNavigateHome: () => void;
  onRefresh: () => Promise<void>;
}

export function MiningView({
  profile,
  platformConfig,
  miningRates,
  rewardPool,
  miningStatus,
  tasks,
  taskSubmissions,
  transactions,
  rewardPayouts,
  activeCampaigns,
  onNavigateHome,
  onRefresh,
}: MiningViewProps) {
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimFeedback, setClaimFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  const [submittingTaskId, setSubmittingTaskId] = useState<string | null>(null);
  const [proofMap, setProofMap] = useState<Record<string, string>>({});
  const [taskFeedback, setTaskFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (miningStatus?.serverNow) {
      const srv = Date.parse(miningStatus.serverNow);
      if (Number.isFinite(srv)) {
        setServerOffsetMs(srv - Date.now());
      }
    }
  }, [miningStatus?.serverNow]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const liveCountdown = useMemo(() => {
    if (!miningStatus?.session) return null;
    return computeClientMiningCountdown(
      miningStatus.session,
      nowMs + serverOffsetMs,
      miningStatus.miningConfig.paused,
    );
  }, [miningStatus, nowMs, serverOffsetMs]);

  const submissionByTaskId = useMemo(() => {
    const map = new Map<string, TaskSubmissionItem>();
    for (const s of taskSubmissions) {
      map.set(s.taskId, s);
    }
    return map;
  }, [taskSubmissions]);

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
      tx.type === TransactionType.NFT_LEVEL_UNLOCK ||
      tx.type === TransactionType.NFT_MINING_CLAIM ||
      tx.type === TransactionType.TASK_REWARD,
  );

  const unclaimedAirdrop = Math.max(
    0,
    profile.airdropEligibleBalance - profile.airdropClaimedBalance,
  );

  const handleClaimReward = async () => {
    setClaimFeedback(null);
    if (!profile.walletAddress) {
      setClaimFeedback({
        type: 'error',
        text: 'Connect and verify your TON wallet in Profile before claiming.',
      });
      return;
    }
    setClaimBusy(true);
    try {
      const intent = await prepareNftMiningClaimIntent();
      const boc = await sendNftMiningClaimTransaction({
        protocolWallet: intent.protocolWallet,
        claimMemo: intent.claimMemo,
        tonChainId: platformConfig?.chainId,
        customManifestUrl: platformConfig?.walletConnectProjectId,
      });
      const res = await submitNftMiningClaimBoc(boc);
      setClaimFeedback({
        type: 'success',
        text: res.message || 'Claim transaction sent and verified on TON.',
      });
      await onRefresh();
    } catch (err) {
      setClaimFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete NFT Mining claim.',
      });
    } finally {
      setClaimBusy(false);
    }
  };

  const handleTaskSubmit = async (task: TaskItem) => {
    setTaskFeedback(null);
    setSubmittingTaskId(task.id);
    try {
      const proof = (proofMap[task.id] || '').trim() || 'Completed on ROXEN Web';
      await submitTaskCompletion(task.id, proof);
      setTaskFeedback({
        type: 'success',
        text: `Submitted "${task.title}" for Admin review (${formatTokenAmount(task.rewardRoxen)} ${miningTokenSymbol}).`,
      });
      await onRefresh();
    } catch (err) {
      setTaskFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit task completion.',
      });
    } finally {
      setSubmittingTaskId(null);
    }
  };

  const session = miningStatus?.session ?? null;
  const stageDisplay = liveCountdown?.displayText ?? miningStatus?.countdown?.displayText ?? 'LOCKED';
  const stageSubLabel = !session
    ? 'Activate DUO to begin your 30-day cycle'
    : session.status === 'CLAIMED'
      ? `Claimed ${formatTokenAmount(session.claimedAmount)} ${miningTokenSymbol}`
      : liveCountdown?.claimable
        ? `30-Day cycle complete · ${formatTokenAmount(session.rewardAmount)} ${miningTokenSymbol} ready`
        : liveCountdown?.stage === 1
          ? `Day counter advances at 00:00 Asia/Dhaka (${liveCountdown.dhakaDate})`
          : liveCountdown?.stage === 2
            ? 'Final 24 hours · Hours & Minutes countdown'
            : 'Final hour · Live Seconds countdown';

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            NFT Mining &amp; Tasks
          </h1>
          <p className="text-sm text-slate-400">
            30-Day Asia/Dhaka (UTC+6) {miningTokenName} mining cycle, on-chain reward claims, and
            verified Web3 tasks.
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

      {/* Authoritative 4-Stage Asia/Dhaka 30-Day Countdown Card */}
      <section className="roxen-hero-card rounded-[24px] p-6 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-cyan-200/90">
              <Clock className="w-4 h-4 text-[#00F0FF]" />
              <span>
                30-Day NFT Mining Countdown · Asia/Dhaka (UTC+6)
                {miningStatus?.miningConfig.paused ? ' · PAUSED' : ''}
              </span>
            </div>
            <p className="font-display tabular-nums text-3xl sm:text-5xl font-bold tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,229,255,0.35)]">
              {isMiningActive ? stageDisplay : 'DUO REQUIRED'}
            </p>
            <p className="text-xs sm:text-sm text-indigo-100/85">{stageSubLabel}</p>
          </div>

          <div className="flex flex-col sm:items-end gap-3">
            {session && (
              <div className="text-left sm:text-right">
                <p className="text-xs text-slate-300">Cycle #{session.cycleNumber} Reward</p>
                <p className="font-mono tabular-nums text-xl font-bold text-[#34F5B5]">
                  {session.rewardAmount > 0
                    ? `${formatTokenAmount(session.rewardAmount)} ${miningTokenSymbol}`
                    : 'Pending Admin config'}
                </p>
              </div>
            )}

            {session && session.status === 'CLAIMED' ? (
              <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-xs sm:text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                <span>Reward Claimed</span>
              </div>
            ) : (
              <button
                type="button"
                disabled={
                  claimBusy ||
                  !isMiningActive ||
                  !session ||
                  !liveCountdown?.claimable ||
                  miningStatus?.miningConfig.paused
                }
                onClick={() => void handleClaimReward()}
                className="roxen-btn-cyan min-h-[46px] px-6 rounded-full text-sm font-semibold text-white inline-flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                {claimBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Confirming TON Claim...</span>
                  </>
                ) : (
                  <span>CLAIM REWARD</span>
                )}
              </button>
            )}
          </div>
        </div>

        {claimFeedback && (
          <div
            className={`rounded-xl p-3.5 text-xs sm:text-sm border ${
              claimFeedback.type === 'error'
                ? 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                : 'border-emerald-400/40 bg-emerald-950/25 text-emerald-200'
            }`}
          >
            {claimFeedback.text}
          </div>
        )}
      </section>

      {/* Top 4 Mining KPI Cards */}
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
                ? 'Configure rates in Admin'
                : 'Requires DUO activation'}
          </p>
        </div>

        <div className="roxen-glass rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-slate-400">{miningTokenSymbol} Balance</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {formatTokenAmount(profile.miningTokenBalance)}
          </p>
          <p className="text-xs text-slate-400 truncate">
            Task earned: {formatTokenAmount(profile.taskRoxenBalance)} {miningTokenSymbol}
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
              : `Requires ${DUO_ACTIVATION_PRICE} ${gramSymbol} DUO`}
          </p>
        </div>
      </section>

      {/* Tasks & Rewards Section */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
              <ListChecks className="w-5 h-5 text-[#00F0FF]" />
              <span>Tasks &amp; {miningTokenSymbol} Rewards</span>
            </h2>
            <p className="text-xs text-slate-400">
              Complete official ROXEN tasks and submit verification for admin approval.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-cyan-200">
            {tasks.length} active task(s)
          </span>
        </div>

        {taskFeedback && (
          <div
            className={`rounded-xl p-3.5 text-xs border ${
              taskFeedback.type === 'error'
                ? 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                : 'border-emerald-400/40 bg-emerald-950/25 text-emerald-200'
            }`}
          >
            {taskFeedback.text}
          </div>
        )}

        {tasks.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">
            No active tasks published by Admin right now.
          </p>
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const sub = submissionByTaskId.get(task.id);
              const blockedByDuo = task.requiresDuo && !isMiningActive;
              return (
                <div
                  key={task.id}
                  className="rounded-xl bg-[#050824]/85 border border-cyan-400/20 p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-white">{task.title}</p>
                        {task.requiresDuo && (
                          <span className="text-[11px] font-mono text-amber-300">DUO Required</span>
                        )}
                      </div>
                      {task.description && (
                        <p className="text-xs text-slate-300">{task.description}</p>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-[#34F5B5] shrink-0">
                      +{formatTokenAmount(task.rewardRoxen)} {miningTokenSymbol}
                    </span>
                  </div>

                  {sub ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-cyan-400/10">
                      <span
                        className={`font-semibold ${
                          sub.status === 'APPROVED'
                            ? 'text-emerald-300'
                            : sub.status === 'REJECTED'
                              ? 'text-rose-300'
                              : 'text-cyan-300'
                        }`}
                      >
                        Submission Status: {sub.status}
                      </span>
                      {sub.reviewNotes && <span className="text-slate-400">{sub.reviewNotes}</span>}
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-cyan-400/10">
                      {task.actionUrl && /^https:\/\//i.test(task.actionUrl) && (
                        task.taskType === 'telegram_join' ||
                        /^https:\/\/(t\.me|telegram\.me)\//i.test(task.actionUrl) ? (
                          <button
                            type="button"
                            onClick={() => openTelegramLink(task.actionUrl)}
                            className="min-h-[38px] px-3.5 rounded-lg border border-cyan-400/30 text-xs font-medium text-cyan-200 hover:text-white inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                          >
                            <span>Open Telegram</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <a
                            href={task.actionUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3.5 rounded-lg border border-cyan-400/30 text-xs font-medium text-cyan-200 hover:text-white inline-flex items-center justify-center gap-1.5 shrink-0"
                          >
                            <span>Open Link</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )
                      )}
                      <input
                        type="text"
                        placeholder={
                          task.taskType === 'telegram_join'
                            ? '@username or proof note'
                            : 'Optional handle or note'
                        }
                        value={proofMap[task.id] || ''}
                        onChange={(e) =>
                          setProofMap((prev) => ({ ...prev, [task.id]: e.target.value }))
                        }
                        className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#04061E] border border-cyan-400/20 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300"
                      />
                      <button
                        type="button"
                        disabled={blockedByDuo || submittingTaskId === task.id}
                        onClick={() => void handleTaskSubmit(task)}
                        className="roxen-btn-magenta min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {submittingTaskId === task.id
                            ? 'Submitting...'
                            : blockedByDuo
                              ? 'DUO Required'
                              : 'Submit'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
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
          <span>Only direct referrals count toward NFT Mining levels.</span>
          <span>
            {platformConfig?.miningTokenNetwork
              ? `${miningTokenSymbol} Network: ${platformConfig.miningTokenNetwork}`
              : `${miningTokenSymbol} Jetton Master pending Admin configuration`}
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

      {/* Mining & Claim History */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Mining &amp; Task History</h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {miningHistory.length} record(s)
          </span>
        </div>

        {miningHistory.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            No mining accruals, claims, or task rewards recorded yet.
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
              {miningTokenSymbol}) × Available {gramSymbol} distribution.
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

      {/* Referral Airdrop Entitlements */}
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
            No active referral airdrop campaigns right now.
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
