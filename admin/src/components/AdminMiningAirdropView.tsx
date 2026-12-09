import { useState } from 'react';
import { Gift, Pickaxe, Play, Plus, RefreshCw, Save } from 'lucide-react';
import { formatTokenAmount, getNftLevelTable } from '@shared/domain';
import {
  recalculateAirdropAllocations,
  runMiningAccrualCycle,
  saveAirdropCampaign,
  saveMiningRates,
} from '@shared/services/adminService';
import {
  type AirdropCampaign,
  CampaignStatus,
  type MiningRatesConfig,
  type PlatformConfig,
  type UserProfile,
} from '@shared/types';

interface AdminMiningAirdropViewProps {
  users: UserProfile[];
  platformConfig: PlatformConfig | null;
  miningRates: MiningRatesConfig | null;
  campaigns: AirdropCampaign[];
  actor: { uid: string; email: string };
  onRefresh: () => Promise<void>;
}

export function AdminMiningAirdropView({
  users,
  platformConfig,
  miningRates,
  campaigns,
  actor,
  onRefresh,
}: AdminMiningAirdropViewProps) {
  const [levelCount, setLevelCount] = useState(10);
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (miningRates?.rates) {
      for (const [k, v] of Object.entries(miningRates.rates)) {
        initial[k] = String(v);
      }
    }
    return initial;
  });
  const [savingRates, setSavingRates] = useState(false);
  const [runningAccrual, setRunningAccrual] = useState(false);

  // New Airdrop campaign form (no invented fixed amounts)
  const [title, setTitle] = useState('');
  const [tokenSymbol, setTokenSymbol] = useState('');
  const [allocationPerReferral, setAllocationPerReferral] = useState('');
  const [minDirectReferrals, setMinDirectReferrals] = useState('1');
  const [requireDuoActive, setRequireDuoActive] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<CampaignStatus>(CampaignStatus.DRAFT);
  const [notes, setNotes] = useState('');
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [syncingCampaignId, setSyncingCampaignId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  const miningSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';
  const levelRows = getNftLevelTable(levelCount);

  const handleSaveRates = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsed: Record<string, number> = {};
    for (const [lvl, raw] of Object.entries(rateDrafts)) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const num = Number.parseFloat(cleaned);
      if (!Number.isFinite(num) || num < 0) {
        setFeedback({ type: 'error', text: `Invalid daily rate entered for Level ${lvl}.` });
        return;
      }
      parsed[lvl] = num;
    }
    setSavingRates(true);
    try {
      await saveMiningRates(parsed, actor);
      setFeedback({
        type: 'success',
        text: `Saved daily mining rates for ${Object.keys(parsed).length} NFT level(s).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save mining rates.',
      });
    } finally {
      setSavingRates(false);
    }
  };

  const handleRunAccrual = async () => {
    setFeedback(null);
    setRunningAccrual(true);
    try {
      const res = await runMiningAccrualCycle({
        users,
        miningRates,
        miningTokenSymbol: miningSymbol,
        actor,
      });
      setFeedback({
        type: 'success',
        text: `24-hour cycle complete: accrued ${formatTokenAmount(res.totalTokensAccrued)} ${miningSymbol} across ${res.accruedUsers} user(s); unlocked ${res.unlockedUsers} NFT level upgrade(s); skipped ${res.skippedUnconfigured} due to unconfigured level rate.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to run mining accrual cycle.',
      });
    } finally {
      setRunningAccrual(false);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!title.trim()) {
      setFeedback({ type: 'error', text: 'Campaign title is required.' });
      return;
    }
    const alloc = allocationPerReferral.trim()
      ? Number.parseFloat(allocationPerReferral.trim())
      : null;
    if (alloc !== null && (!Number.isFinite(alloc) || alloc < 0)) {
      setFeedback({ type: 'error', text: 'Allocation per referral must be a non-negative number.' });
      return;
    }
    setSavingCampaign(true);
    try {
      await saveAirdropCampaign(
        {
          title: title.trim(),
          tokenSymbol: tokenSymbol.trim(),
          allocationPerReferral: alloc,
          minDirectReferrals: Math.max(0, Number.parseInt(minDirectReferrals || '0', 10) || 0),
          requireDuoActive,
          startDate,
          endDate,
          status,
          notes,
        },
        actor,
      );
      setTitle('');
      setAllocationPerReferral('');
      setNotes('');
      setFeedback({ type: 'success', text: 'Airdrop campaign saved.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save airdrop campaign.',
      });
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleToggleCampaignStatus = async (c: AirdropCampaign, next: CampaignStatus) => {
    setFeedback(null);
    setSyncingCampaignId(c.campaignId);
    try {
      await saveAirdropCampaign({ ...c, status: next }, actor);
      setFeedback({ type: 'success', text: `Campaign "${c.title}" marked ${next}.` });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update campaign.',
      });
    } finally {
      setSyncingCampaignId(null);
    }
  };

  const handleSyncEntitlements = async (c: AirdropCampaign) => {
    setFeedback(null);
    setSyncingCampaignId(c.campaignId);
    try {
      const updated = await recalculateAirdropAllocations(c, users, actor);
      setFeedback({
        type: 'success',
        text: `Updated eligible airdrop balances for ${updated} member(s) under "${c.title}".`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync airdrop entitlements.',
      });
    } finally {
      setSyncingCampaignId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Mining Rates &amp; Airdrop Campaigns
        </h1>
        <p className="text-sm text-slate-400">
          Configure owner-supplied 24-hour NFT mining rates (no invented defaults) and manage
          referral-based airdrop campaigns separately from NFT mining.
        </p>
      </div>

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

      {/* NFT Level Daily Mining Rates */}
      <form onSubmit={(e) => void handleSaveRates(e)} className="roxen-glass rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
              <Pickaxe className="w-4 h-4 text-violet-400" />
              Daily Mining Rates ({miningSymbol} / 24h)
            </h2>
            <p className="text-xs text-slate-400">
              Leave blank for unconfigured levels. Scheduled Cloud Function also reads this exact
              table.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={runningAccrual}
              onClick={() => void handleRunAccrual()}
              className="min-h-[40px] px-4 rounded-xl border border-sky-400/30 text-xs font-medium text-sky-200 hover:bg-sky-500/15 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningAccrual ? 'Running cycle...' : 'Run 24h Accrual Now'}
            </button>
            <button
              type="submit"
              disabled={savingRates}
              className="roxen-primary-btn min-h-[40px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingRates ? 'Saving...' : 'Save Rates'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                <th className="py-2.5 pr-4 font-medium">NFT Level</th>
                <th className="py-2.5 pr-4 font-medium text-right">Additional Direct</th>
                <th className="py-2.5 pr-4 font-medium text-right">Total Direct</th>
                <th className="py-2.5 font-medium text-right">Daily Rate ({miningSymbol})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyan-400/10">
              {levelRows.map((row) => (
                <tr key={row.level}>
                  <td className="py-2 pr-4 font-mono text-white font-medium">Level {row.level}</td>
                  <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-400">
                    {row.level === 1 ? 'DUO activation' : `+${row.additionalDirectReferrals}`}
                  </td>
                  <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-300">
                    {row.totalDirectReferrals}
                  </td>
                  <td className="py-2 text-right">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={rateDrafts[String(row.level)] ?? ''}
                      onChange={(e) =>
                        setRateDrafts((prev) => ({ ...prev, [String(row.level)]: e.target.value }))
                      }
                      placeholder="Unconfigured"
                      className="w-36 px-3 py-1.5 rounded-lg bg-[#050824] border border-cyan-400/25 text-right font-mono tabular-nums text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-300"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          onClick={() => setLevelCount((c) => Math.min(50, c + 5))}
          className="text-xs font-medium text-violet-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Show 5 more NFT levels
        </button>
      </form>

      {/* Airdrop Campaigns */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleCreateCampaign(e)}
          className="lg:col-span-5 roxen-glass rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Gift className="w-4 h-4 text-sky-400" />
            Create Airdrop Campaign
          </h2>
          <div className="space-y-3 text-sm">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Campaign Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Community Referral Airdrop"
                className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Token Symbol</label>
                <input
                  type="text"
                  value={tokenSymbol}
                  onChange={(e) => setTokenSymbol(e.target.value)}
                  placeholder="Configured token"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Allocation / Referral</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={allocationPerReferral}
                  onChange={(e) => setAllocationPerReferral(e.target.value)}
                  placeholder="Optional"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Min Direct Referrals</label>
                <input
                  type="number"
                  min="0"
                  value={minDirectReferrals}
                  onChange={(e) => setMinDirectReferrals(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CampaignStatus)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
                >
                  <option value={CampaignStatus.DRAFT}>DRAFT</option>
                  <option value={CampaignStatus.ACTIVE}>ACTIVE</option>
                  <option value={CampaignStatus.ENDED}>ENDED</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-white"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={requireDuoActive}
                onChange={(e) => setRequireDuoActive(e.target.checked)}
                className="rounded border-violet-300/30 bg-[#050824]"
              />
              Require ACTIVE DUO membership for eligibility
            </label>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Eligibility details (no guaranteed monetary value)"
                className="w-full p-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-xs text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingCampaign}
            className="roxen-primary-btn w-full min-h-[44px] rounded-xl text-sm font-semibold text-white cursor-pointer"
          >
            {savingCampaign ? 'Saving...' : 'Create Campaign'}
          </button>
        </form>

        <div className="lg:col-span-7 roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Configured Campaigns ({campaigns.length})
          </h2>
          {campaigns.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              No airdrop campaigns created yet.
            </p>
          ) : (
            <div className="divide-y divide-cyan-400/15">
              {campaigns.map((c) => (
                <div key={c.campaignId} className="py-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">{c.title}</p>
                      <p className="text-xs text-slate-400">
                        Status: <span className="text-sky-300">{c.status}</span> ·{' '}
                        {c.allocationPerReferral !== null && c.allocationPerReferral !== undefined
                          ? `${formatTokenAmount(c.allocationPerReferral)} ${c.tokenSymbol || 'tokens'} / referral`
                          : 'Allocation unconfigured'}{' '}
                        · Min {c.minDirectReferrals} direct
                        {c.requireDuoActive ? ' · DUO required' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {c.status !== CampaignStatus.ACTIVE && (
                        <button
                          type="button"
                          disabled={syncingCampaignId === c.campaignId}
                          onClick={() => void handleToggleCampaignStatus(c, CampaignStatus.ACTIVE)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-xs font-medium text-white cursor-pointer"
                        >
                          Activate
                        </button>
                      )}
                      {c.status === CampaignStatus.ACTIVE && (
                        <button
                          type="button"
                          disabled={syncingCampaignId === c.campaignId}
                          onClick={() => void handleToggleCampaignStatus(c, CampaignStatus.ENDED)}
                          className="px-3 py-1.5 rounded-lg border border-cyan-400/25 text-xs text-slate-300 hover:text-white cursor-pointer"
                        >
                          End
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={syncingCampaignId === c.campaignId}
                        onClick={() => void handleSyncEntitlements(c)}
                        className="px-3 py-1.5 rounded-lg roxen-btn-magenta text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Sync Balances
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
