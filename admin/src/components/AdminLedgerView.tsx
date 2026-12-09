import { useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, Send } from 'lucide-react';
import { sendXrockDirectPayout } from '@shared/blockchain';
import {
  buildExplorerTxUrl,
  DUO_ACTIVATION_PRICE,
  formatTimestamp,
  formatTokenAmount,
  formatTransactionType,
  getRewardTokenSymbol,
  GRAM_ACTIVATION_SPLIT,
  shortenAddress,
  shortenHash,
} from '@shared/domain';
import { reconcileDuoOnChainAdmin } from '@shared/services/adminService';
import type {
  DuoDistributionRecord,
  DuoRecord,
  PlatformConfig,
  TransactionRecord,
} from '@shared/types';

interface AdminLedgerViewProps {
  transactions: TransactionRecord[];
  duos: DuoRecord[];
  duoDistributions: DuoDistributionRecord[];
  platformConfig: PlatformConfig | null;
  onRefresh: () => Promise<void>;
}

type LedgerTab = 'DUOS' | 'SPLITS' | 'ALL';

export function AdminLedgerView({
  transactions,
  duos,
  duoDistributions,
  platformConfig,
  onRefresh,
}: AdminLedgerViewProps) {
  const [tab, setTab] = useState<LedgerTab>('DUOS');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );
  const gramSymbol = getRewardTokenSymbol(platformConfig);

  const pendingCount = useMemo(
    () => duos.filter((d) => d.status === 'PENDING').length,
    [duos],
  );

  const handleReconcile = async (duo: DuoRecord) => {
    setFeedback(null);
    setBusyId(duo.id);
    try {
      const res = await reconcileDuoOnChainAdmin(duo.id);
      setFeedback({
        type: 'success',
        text: res.verifiedOnChain
          ? `Verified DUO ${duo.activationRef} on TON blockchain (${shortenHash(res.txHash)}). Split processed.`
          : res.message || `Reconciliation status: ${res.status}`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'On-chain reconciliation failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendDirectGram = async (dist: DuoDistributionRecord) => {
    setFeedback(null);
    if (!dist.recipientWallet) {
      setFeedback({
        type: 'error',
        text: `Member #${dist.recipientMemberId} has no bound TON wallet address.`,
      });
      return;
    }
    setBusyId(dist.id);
    try {
      const boc = await sendXrockDirectPayout(
        dist.recipientWallet,
        dist.amount,
        platformConfig?.chainId,
        platformConfig?.walletConnectProjectId,
      );
      setFeedback({
        type: 'success',
        text: `Submitted TON Connect payout of ${formatTokenAmount(dist.amount)} ${dist.tokenSymbol} to ${shortenAddress(dist.recipientWallet)} (BOC: ${shortenHash(boc)}).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Direct TON Connect payout failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Transactions &amp; Automatic DUO Verification
          </h1>
          <p className="text-sm text-slate-400">
            All {DUO_ACTIVATION_PRICE} {gramSymbol} DUO payments are verified strictly on TON RPC.
            Split ledger tracks {GRAM_ACTIVATION_SPLIT.directReferrer} direct /{' '}
            {GRAM_ACTIVATION_SPLIT.secondLevelUpline} 2nd-level /{' '}
            {GRAM_ACTIVATION_SPLIT.adminRewardPool} NFT pool honestly without manual overrides.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#050824] border border-cyan-400/20 overflow-x-auto">
          {(
            [
              ['DUOS', `DUO Activations (${duos.length}${pendingCount > 0 ? ` · ${pendingCount} pending` : ''})`],
              ['SPLITS', `Split Distributions (${duoDistributions.length})`],
              ['ALL', `Full Ledger (${transactions.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                tab === key ? 'roxen-btn-magenta text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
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

      {tab === 'DUOS' && (
        <div className="roxen-glass rounded-2xl overflow-hidden">
          {duos.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">
              No DUO activation records found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                    <th className="py-3 px-4 font-medium">Member</th>
                    <th className="py-3 px-4 font-medium">Ref</th>
                    <th className="py-3 px-4 font-medium">Wallet</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Tx Hash</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cyan-400/10">
                  {duos.map((d) => {
                    const link = buildExplorerTxUrl(platformConfig?.explorerUrl, d.txHash);
                    return (
                      <tr key={d.id} className="hover:bg-cyan-400/5">
                        <td className="py-2.5 px-4 font-mono text-xs text-violet-200 whitespace-nowrap">
                          #{d.numericUserId}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                          {d.activationRef || d.id.slice(0, 10)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-300 whitespace-nowrap">
                          {shortenAddress(d.walletAddress)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-white whitespace-nowrap">
                          {formatTokenAmount(d.amount)} {d.tokenSymbol}
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          <span
                            className={
                              d.status === 'VERIFIED'
                                ? 'text-emerald-300'
                                : d.status === 'PENDING'
                                  ? 'text-cyan-300'
                                  : 'text-rose-300'
                            }
                          >
                            {d.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                          {link ? (
                            <a
                              href={link}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                            >
                              {shortenHash(d.txHash)}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            shortenHash(d.txHash)
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {d.status === 'VERIFIED' ? (
                            <span className="text-xs text-emerald-300">On-Chain Confirmed</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => void handleReconcile(d)}
                              className="px-3 py-1.5 rounded-lg border border-cyan-400/30 hover:border-cyan-300/60 text-xs font-medium text-cyan-200 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${busyId === d.id ? 'animate-spin' : ''}`}
                              />
                              Reconcile On-Chain
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'SPLITS' && (
        <div className="roxen-glass rounded-2xl overflow-hidden">
          {duoDistributions.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">
              No DUO split distribution records yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium">Recipient</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Settlement Status</th>
                    <th className="py-3 px-4 font-medium">Notes</th>
                    <th className="py-3 px-4 font-medium text-right">Direct Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cyan-400/10">
                  {duoDistributions.map((dist) => (
                    <tr key={dist.id} className="hover:bg-cyan-400/5">
                      <td className="py-2.5 px-4 font-mono text-xs text-cyan-200 whitespace-nowrap">
                        {dist.recipientRole}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono text-slate-300 whitespace-nowrap">
                        {dist.recipientMemberId > 0 ? `#${dist.recipientMemberId} · ` : ''}
                        {shortenAddress(dist.recipientWallet)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-white whitespace-nowrap">
                        {formatTokenAmount(dist.amount)} {dist.tokenSymbol}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            dist.status === 'COMPLETED'
                              ? 'text-emerald-300'
                              : dist.status === 'UNDEPLOYED_CONTRACT'
                                ? 'text-amber-300'
                                : 'text-slate-300'
                          }
                        >
                          {dist.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-400 max-w-xs truncate">
                        {dist.notes}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {dist.recipientWallet && dist.status !== 'COMPLETED' ? (
                          <button
                            type="button"
                            disabled={busyId === dist.id}
                            onClick={() => void handleSendDirectGram(dist)}
                            className="px-3 py-1.5 rounded-lg roxen-btn-cyan text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            Send
                          </button>
                        ) : (
                          <span className="text-xs text-slate-500">
                            {formatTimestamp(dist.createdAt)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'ALL' && (
        <div className="roxen-glass rounded-2xl overflow-hidden">
          {transactions.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">Ledger is empty.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                    <th className="py-3 px-4 font-medium">Record ID</th>
                    <th className="py-3 px-4 font-medium">User</th>
                    <th className="py-3 px-4 font-medium">Type</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Tx Hash</th>
                    <th className="py-3 px-4 font-medium text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cyan-400/10">
                  {transactions.map((tx) => {
                    const link = buildExplorerTxUrl(platformConfig?.explorerUrl, tx.txHash);
                    return (
                      <tr key={tx.txId} className="hover:bg-cyan-400/5">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                          {tx.txId}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-violet-200 whitespace-nowrap">
                          {tx.userId > 0 ? `#${tx.userId}` : 'POOL'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-100 whitespace-nowrap">
                          {formatTransactionType(tx.type)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-white whitespace-nowrap">
                          {formatTokenAmount(tx.amount)} {tx.tokenSymbol}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {tx.status}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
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
                        <td className="py-2.5 px-4 text-right text-xs text-slate-400 whitespace-nowrap">
                          {formatTimestamp(tx.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
