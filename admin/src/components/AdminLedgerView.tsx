import { useMemo, useState } from 'react';
import { Check, ExternalLink, SearchCheck, Send, X } from 'lucide-react';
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
import {
  approveDuoActivationTransaction,
  recordCommissionPayoutHash,
  rejectDuoActivationTransaction,
  type ServerOnChainVerificationResult,
  verifyDuoPaymentRpcOnServer,
} from '@shared/services/adminService';
import {
  type DuoRecord,
  type PlatformConfig,
  type TransactionRecord,
  TransactionStatus,
  TransactionType,
} from '@shared/types';

interface AdminLedgerViewProps {
  transactions: TransactionRecord[];
  duos: DuoRecord[];
  platformConfig: PlatformConfig | null;
  onRefresh: () => Promise<void>;
}

type LedgerTab = 'PENDING_DUO' | 'DUOS' | 'AUTO_PAYOUTS' | 'ALL';

export function AdminLedgerView({
  transactions,
  duos,
  platformConfig,
  onRefresh,
}: AdminLedgerViewProps) {
  const [tab, setTab] = useState<LedgerTab>('PENDING_DUO');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rpcResults, setRpcResults] = useState<Record<string, ServerOnChainVerificationResult>>({});
  const [payoutHashByTx, setPayoutHashByTx] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );
  const gramSymbol = getRewardTokenSymbol(platformConfig);

  const pendingDuo = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.type === TransactionType.DUO_ACTIVATION &&
          t.status === TransactionStatus.PENDING,
      ),
    [transactions],
  );

  const referralPayouts = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.type === TransactionType.DIRECT_REFERRAL_COMMISSION ||
          t.type === TransactionType.SECOND_LEVEL_COMMISSION,
      ),
    [transactions],
  );

  const handleVerifyRpc = async (tx: TransactionRecord) => {
    setFeedback(null);
    setBusyId(tx.txId);
    try {
      const res = await verifyDuoPaymentRpcOnServer(tx.txId);
      setRpcResults((prev) => ({ ...prev, [tx.txId]: res }));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Server RPC verification failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveDuo = async (tx: TransactionRecord) => {
    setFeedback(null);
    setBusyId(tx.txId);
    try {
      const rpc = rpcResults[tx.txId];
      const note = rpc?.verified
        ? rpc.message
        : 'Server-verified on-chain and approved by authorized Admin.';
      const verifiedRes = await approveDuoActivationTransaction(tx, note);
      setRpcResults((prev) => ({ ...prev, [tx.txId]: verifiedRes }));
      setFeedback({
        type: 'success',
        text: `Server-verified & approved ${DUO_ACTIVATION_PRICE} ${gramSymbol} DUO activation for User ID ${tx.userId}. ${GRAM_ACTIVATION_SPLIT.directReferrer}/${GRAM_ACTIVATION_SPLIT.secondLevelUpline}/${GRAM_ACTIVATION_SPLIT.adminRewardPool} allocation & NFT Level unlock recorded.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Approval failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectDuo = async (tx: TransactionRecord) => {
    setFeedback(null);
    setBusyId(tx.txId);
    try {
      await rejectDuoActivationTransaction(
        tx,
        `On-chain ${DUO_ACTIVATION_PRICE} ${gramSymbol} transfer could not be verified.`,
      );
      setFeedback({
        type: 'success',
        text: `Rejected DUO activation ${tx.txId}. User DUO status reset to INACTIVE.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Rejection failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendDirectXrock = async (tx: TransactionRecord) => {
    setFeedback(null);
    if (!tx.walletAddress) {
      setFeedback({
        type: 'error',
        text: `User ID ${tx.userId} does not have a connected wallet address yet.`,
      });
      return;
    }
    setBusyId(tx.txId);
    try {
      const hash = await sendXrockDirectPayout(tx.walletAddress, tx.amount, platformConfig);
      await recordCommissionPayoutHash(tx, hash);
      setFeedback({
        type: 'success',
        text: `Sent ${formatTokenAmount(tx.amount)} ${tx.tokenSymbol} directly to ${tx.walletAddress} (tx: ${shortenHash(hash)}).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Direct wallet payout failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePayoutHash = async (tx: TransactionRecord) => {
    setFeedback(null);
    const hash = payoutHashByTx[tx.txId] || '';
    if (hash.trim().length < 8) {
      setFeedback({
        type: 'error',
        text: `Enter the real on-chain ${gramSymbol} payout transaction hash.`,
      });
      return;
    }
    setBusyId(tx.txId);
    try {
      await recordCommissionPayoutHash(tx, hash);
      setPayoutHashByTx((prev) => ({ ...prev, [tx.txId]: '' }));
      setFeedback({
        type: 'success',
        text: `Saved on-chain payout hash for ${tx.txId}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save payout hash.',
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
            Transactions &amp; DUO Verification
          </h1>
          <p className="text-sm text-slate-400">
            Verify on-chain {DUO_ACTIVATION_PRICE} {gramSymbol} DUO activations server-side,
            manage DUO records, and track direct-to-wallet {gramSymbol} referral payouts.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#050824] border border-cyan-400/20 overflow-x-auto">
          {(
            [
              ['PENDING_DUO', `Pending DUO (${pendingDuo.length})`],
              ['DUOS', `DUO Registry (${duos.length})`],
              ['AUTO_PAYOUTS', `${gramSymbol} Payouts (${referralPayouts.length})`],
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

      {tab === 'PENDING_DUO' && (
        <div className="space-y-4">
          {pendingDuo.length === 0 ? (
            <div className="roxen-glass rounded-2xl p-12 text-center text-sm text-slate-400">
              No pending DUO activation transactions awaiting review.
            </div>
          ) : (
            pendingDuo.map((tx) => {
              const rpc = rpcResults[tx.txId];
              const link = buildExplorerTxUrl(platformConfig?.explorerUrl, tx.txHash);
              return (
                <div key={tx.txId} className="roxen-glass rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-semibold text-white">
                        User ID {tx.userId} · {formatTokenAmount(tx.amount)} {tx.tokenSymbol} DUO
                        Activation
                      </p>
                      <p className="text-xs font-mono text-slate-400 break-all">
                        Tx Hash:{' '}
                        {link ? (
                          <a
                            href={link}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-300 hover:underline inline-flex items-center gap-1"
                          >
                            {tx.txHash}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          tx.txHash
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        Submitted {formatTimestamp(tx.createdAt)} · Record {tx.txId}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === tx.txId}
                        onClick={() => void handleVerifyRpc(tx)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-sky-400/30 text-xs font-medium text-sky-200 hover:bg-sky-500/15 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <SearchCheck className="w-4 h-4" />
                        Verify On-Chain (RPC)
                      </button>
                      <button
                        type="button"
                        disabled={busyId === tx.txId}
                        onClick={() => void handleApproveDuo(tx)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        Approve ({GRAM_ACTIVATION_SPLIT.directReferrer}/
                        {GRAM_ACTIVATION_SPLIT.secondLevelUpline}/
                        {GRAM_ACTIVATION_SPLIT.adminRewardPool})
                      </button>
                      <button
                        type="button"
                        disabled={busyId === tx.txId}
                        onClick={() => void handleRejectDuo(tx)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                        Reject
                      </button>
                    </div>
                  </div>

                  {rpc && (
                    <div
                      className={`rounded-xl p-3 text-xs border ${
                        rpc.verified
                          ? 'border-emerald-400/30 bg-emerald-950/25 text-emerald-200'
                          : 'border-amber-400/30 bg-amber-950/25 text-amber-200'
                      }`}
                    >
                      RPC Result ({rpc.status}): {rpc.message}
                    </div>
                  )}
                </div>
              );
            })
          )}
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
                    <th className="py-3 px-4 font-medium">User ID</th>
                    <th className="py-3 px-4 font-medium">Wallet</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">On-Chain</th>
                    <th className="py-3 px-4 font-medium">Tx Hash</th>
                    <th className="py-3 px-4 font-medium text-right">Updated</th>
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
                        <td className="py-2.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {d.verifiedOnChain ? 'Server Confirmed' : 'Unverified'}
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
                        <td className="py-2.5 px-4 text-right text-xs text-slate-400 whitespace-nowrap">
                          {formatTimestamp(d.updatedAt)}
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

      {tab === 'AUTO_PAYOUTS' && (
        <div className="space-y-4">
          {referralPayouts.length === 0 ? (
            <div className="roxen-glass rounded-2xl p-12 text-center text-sm text-slate-400">
              No direct-to-wallet {gramSymbol} referral payouts recorded yet.
            </div>
          ) : (
            referralPayouts.map((tx) => {
              const link = buildExplorerTxUrl(platformConfig?.explorerUrl, tx.txHash);
              return (
                <div key={tx.txId} className="roxen-glass rounded-2xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">
                      User ID {tx.userId} · {formatTokenAmount(tx.amount)} {tx.tokenSymbol} ·{' '}
                      <span className="text-cyan-300 font-normal">
                        {formatTransactionType(tx.type)}
                      </span>
                    </p>
                    <p className="text-xs text-slate-400">{formatTimestamp(tx.createdAt)}</p>
                  </div>
                  <p className="text-xs font-mono text-slate-300 break-all">
                    Connected wallet: {tx.walletAddress || 'No wallet linked yet'}
                  </p>
                  <p className="text-xs font-mono text-slate-400 break-all">
                    Tx Hash:{' '}
                    {link ? (
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        className="text-cyan-300 hover:underline inline-flex items-center gap-1"
                      >
                        {shortenHash(tx.txHash)}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      shortenHash(tx.txHash)
                    )}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={busyId === tx.txId || !tx.walletAddress}
                      onClick={() => void handleSendDirectXrock(tx)}
                      className="roxen-btn-cyan min-h-[40px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send {tx.tokenSymbol} to Wallet
                    </button>
                    <input
                      type="text"
                      value={payoutHashByTx[tx.txId] || ''}
                      onChange={(e) =>
                        setPayoutHashByTx((prev) => ({ ...prev, [tx.txId]: e.target.value }))
                      }
                      placeholder="Or attach TON payout txHash"
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-xs font-mono text-white"
                    />
                    <button
                      type="button"
                      disabled={busyId === tx.txId}
                      onClick={() => void handleSavePayoutHash(tx)}
                      className="min-h-[40px] px-4 rounded-xl border border-cyan-400/30 hover:border-cyan-300/60 text-xs font-semibold text-cyan-100 whitespace-nowrap cursor-pointer"
                    >
                      Save Hash
                    </button>
                  </div>
                </div>
              );
            })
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
