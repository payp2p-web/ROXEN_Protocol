import { useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Edit3,
  ExternalLink,
  LogOut,
  Save,
  Send,
  Wallet,
  X,
} from 'lucide-react';
import { connectTonWallet } from '@shared/blockchain';
import { UserAvatar } from '@shared/components/RoxenMark';
import {
  buildExplorerTxUrl,
  DUO_ACTIVATION_PRICE,
  formatTimestamp,
  formatTokenAmount,
  formatTransactionType,
  getRewardTokenSymbol,
  GRAM_ACTIVATION_SPLIT,
  shortenHash,
  validateImageFile,
} from '@shared/domain';
import {
  bindVerifiedWallet,
  compressAvatarFileToDataUrl,
  updateUserProfile,
} from '@shared/services/userService';
import { openExternalSafe } from '@shared/telegram';
import {
  type PlatformConfig,
  type TransactionRecord,
  TransactionType,
  type UserProfile,
  VALIDATION_LIMITS,
} from '@shared/types';

interface ProfileViewProps {
  profile: UserProfile;
  platformConfig: PlatformConfig | null;
  transactions: TransactionRecord[];
  onSignOut: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

type TxFilter = 'ALL' | 'DUO' | 'COMMISSIONS' | 'MINING' | 'REWARDS';

export function ProfileView({
  profile,
  platformConfig,
  transactions,
  onSignOut,
  onRefresh,
}: ProfileViewProps) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.displayName);
  const [savingName, setSavingName] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [walletBusy, setWalletBusy] = useState(false);
  const [txFilter, setTxFilter] = useState<TxFilter>('ALL');

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  const gramSymbol = getRewardTokenSymbol(platformConfig);
  const miningSymbol = platformConfig?.miningTokenSymbol?.trim() || 'ROXEN';
  const telegramUrl = platformConfig?.telegramUrl?.trim() || '';

  const filteredTx = useMemo(() => {
    if (txFilter === 'ALL') return transactions;
    if (txFilter === 'DUO') {
      return transactions.filter((t) => t.type === TransactionType.DUO_ACTIVATION);
    }
    if (txFilter === 'COMMISSIONS') {
      return transactions.filter(
        (t) =>
          t.type === TransactionType.DIRECT_REFERRAL_COMMISSION ||
          t.type === TransactionType.SECOND_LEVEL_COMMISSION,
      );
    }
    if (txFilter === 'MINING') {
      return transactions.filter(
        (t) =>
          t.type === TransactionType.MINING_ACCRUAL ||
          t.type === TransactionType.NFT_LEVEL_UNLOCK ||
          t.type === TransactionType.NFT_MINING_CLAIM,
      );
    }
    return transactions.filter(
      (t) =>
        t.type === TransactionType.XROCK_REWARD ||
        t.type === TransactionType.TASK_REWARD ||
        t.type === TransactionType.AIRDROP_ALLOCATION ||
        t.type === TransactionType.AIRDROP_CLAIM,
    );
  }, [transactions, txFilter]);

  const handleSaveName = async () => {
    setFeedback(null);
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', text: 'Display name cannot be empty.' });
      return;
    }
    setSavingName(true);
    try {
      await updateUserProfile({ displayName: trimmed });
      setEditingName(false);
      setFeedback({
        type: 'success',
        text: `Display name updated to "${trimmed}". Telegram ID and Member ID remain unchanged.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save display name.',
      });
    } finally {
      setSavingName(false);
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFeedback(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const err = validateImageFile(file);
    if (err) {
      setFeedback({ type: 'error', text: err });
      e.target.value = '';
      return;
    }
    setPendingFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  };

  const handleUploadPhoto = async () => {
    if (!pendingFile) return;
    setFeedback(null);
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressAvatarFileToDataUrl(pendingFile);
      await updateUserProfile({ avatarUrl: dataUrl });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setPendingFile(null);
      setFeedback({ type: 'success', text: 'Profile picture saved to your ROXEN account.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? `Upload failed: ${err.message}`
            : 'Unable to save profile picture.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleConnectAndVerifyWallet = async () => {
    setFeedback(null);
    setWalletBusy(true);
    try {
      const conn = await connectTonWallet(
        'all',
        true,
        platformConfig?.walletConnectProjectId,
      );
      await bindVerifiedWallet({
        rawAddress: conn.rawAddress,
        friendlyAddress: conn.address,
        publicKey: conn.publicKey,
        chainId: conn.chainId,
        tonProof: conn.tonProof,
      });
      setFeedback({
        type: 'success',
        text: `Verified and bound unique TON wallet ${conn.address} via ${conn.providerLabel}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'TON wallet connection was not completed.',
      });
    } finally {
      setWalletBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Profile</h1>
          <p className="text-sm text-slate-400">
            Manage your display name, avatar, verified TON wallet, and transaction ledger.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-cyan-400/25 hover:border-rose-400/40 text-sm font-medium text-slate-200 hover:text-rose-200 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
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

      {/* Identity + Profile Picture + Edit Name */}
      <section className="roxen-glass rounded-2xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="flex flex-col items-start sm:items-center gap-3">
            <div className="relative">
              <UserAvatar
                photoUrl={previewUrl || profile.photoUrl}
                displayName={profile.displayName}
                userId={profile.userId}
                sizeClass="w-20 h-20"
                textClass="text-2xl"
              />
              <button
                type="button"
                aria-label="Upload profile picture"
                onClick={() => fileInputRef.current?.click()}
                className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full roxen-btn-magenta text-white flex items-center justify-center border-2 border-[#04061E] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleFileSelected}
                className="hidden"
              />
            </div>
            {pendingFile && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => void handleUploadPhoto()}
                  className="px-3 py-1.5 rounded-lg roxen-btn-magenta text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                >
                  {uploadingPhoto ? 'Saving...' : 'Save Photo'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                    setPendingFile(null);
                  }}
                  className="p-1.5 rounded-lg border border-cyan-400/25 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-3">
            {!editingName ? (
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display text-2xl font-bold text-white truncate">
                  {profile.displayName}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(profile.displayName);
                    setEditingName(true);
                  }}
                  className="min-h-[38px] px-3.5 rounded-lg border border-cyan-400/25 hover:border-cyan-300/55 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Name
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 max-w-md">
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  aria-label="New display name"
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#050824] border border-violet-400/40 text-sm text-white focus:outline-none focus:border-cyan-300"
                />
                <button
                  type="button"
                  disabled={savingName}
                  onClick={() => void handleSaveName()}
                  className="min-h-[44px] px-4 rounded-xl roxen-btn-magenta text-sm font-medium text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {savingName ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingName(false)}
                  className="min-h-[44px] px-3 rounded-xl border border-cyan-400/25 text-sm text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
              <div>
                <p className="text-slate-400">Permanent Member ID</p>
                <p className="font-mono tabular-nums text-sm text-white font-semibold mt-0.5">
                  #{profile.userId} ({profile.defaultUsername})
                </p>
              </div>
              <div>
                <p className="text-slate-400">Telegram ID (Read-Only)</p>
                <p className="font-mono tabular-nums text-sm text-cyan-200 mt-0.5">
                  {profile.telegramId}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Telegram Handle</p>
                <p className="text-sm text-slate-200 truncate mt-0.5">
                  {profile.telegramUsername ? `@${profile.telegramUsername}` : 'Verified TG Account'}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Custom display name &amp; avatar are saved separately from your verified Telegram
              identity.
            </p>
          </div>
        </div>
      </section>

      {/* Wallet Connection & Withdrawal Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="roxen-glass rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#00F0FF]" />
              TON Wallet Connection
            </h2>
            <span className="text-xs text-cyan-200/80">
              {platformConfig?.networkName || 'The Open Network (TON)'}
            </span>
          </div>

          {profile.walletAddress ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[#050824] border border-cyan-400/20">
                <p className="text-xs text-slate-400 mb-1">Verified &amp; Bound TON Address</p>
                <p className="font-mono text-xs sm:text-sm text-white break-all">
                  {profile.walletAddress}
                </p>
              </div>
              <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Verified via TON Connect ton_proof
                {profile.walletVerifiedAt
                  ? ` · ${formatTimestamp(profile.walletVerifiedAt)}`
                  : ''}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-slate-300">No TON wallet bound to your account.</p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Bind your unique TON wallet (Tonkeeper, Wallet in Telegram, MyTonWallet, or Tonhub)
                via TON Connect to activate DUO and claim rewards.
              </p>
            </div>
          )}

          <button
            type="button"
            disabled={walletBusy}
            onClick={() => void handleConnectAndVerifyWallet()}
            className="roxen-btn-cyan w-full min-h-[46px] px-4 py-2.5 rounded-full text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {walletBusy
              ? 'Waiting for TON wallet...'
              : profile.walletAddress
                ? 'Switch TON Wallet'
                : 'Connect TON Wallet'}
          </button>
        </div>

        <div className="roxen-glass rounded-2xl p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-white">
                Automatic {gramSymbol} Payouts
              </h2>
              <span
                className={`text-xs font-semibold ${
                  profile.walletAddress ? 'text-[#34F5B5]' : 'text-amber-300'
                }`}
              >
                {profile.walletAddress ? 'Wallet Ready' : 'Wallet Required'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-indigo-100/80 leading-relaxed">
              Whenever a member joins via your Telegram referral link and completes a verified{' '}
              {DUO_ACTIVATION_PRICE} {gramSymbol} DUO activation, referral shares are tracked and
              routed per protocol split rules (active DUO required).
            </p>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="roxen-subcard-cyan rounded-xl p-3.5">
                <p className="text-xs text-slate-300">Total {gramSymbol} Earned</p>
                <p className="font-mono tabular-nums text-lg font-bold text-[#00F0FF] mt-0.5">
                  {formatTokenAmount(profile.xrockBalance)} {gramSymbol}
                </p>
              </div>
              <div className="roxen-subcard-magenta rounded-xl p-3.5">
                <p className="text-xs text-slate-300">NFT Mining ({miningSymbol})</p>
                <p className="font-mono tabular-nums text-lg font-bold text-[#F048FF] mt-0.5">
                  {formatTokenAmount(profile.miningTokenBalance)} {miningSymbol}
                </p>
              </div>
            </div>
          </div>
          <p className="text-xs text-cyan-200/75 pt-2 border-t border-cyan-400/15">
            Direct referral: {GRAM_ACTIVATION_SPLIT.directReferrer} {gramSymbol} · 2nd-level
            upline: {GRAM_ACTIVATION_SPLIT.secondLevelUpline} {gramSymbol} · Mining Pool:{' '}
            {GRAM_ACTIVATION_SPLIT.adminRewardPool} {gramSymbol}
          </p>
        </div>
      </section>

      {/* Join Our TG Community */}
      <section className="roxen-glass rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-400/25 flex items-center justify-center text-sky-400 shrink-0">
            <Send className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Join Our TG Community
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              {telegramUrl
                ? 'Connect with official ROXEN announcements and community updates on Telegram.'
                : 'Official Telegram channel URL has not yet been configured by Admin.'}
            </p>
          </div>
        </div>
        {telegramUrl ? (
          <button
            type="button"
            onClick={() => openExternalSafe(telegramUrl)}
            className="roxen-primary-btn min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Join Community</span>
            <ExternalLink className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled
            className="min-h-[44px] px-5 py-2.5 rounded-xl border border-cyan-400/20 text-sm font-medium text-slate-500 whitespace-nowrap shrink-0 cursor-not-allowed"
          >
            Join Community
          </button>
        )}
      </section>

      {/* Complete Transaction History */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-white">
            Complete Transaction History
          </h2>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#050824] border border-cyan-400/15 overflow-x-auto">
            {(
              [
                ['ALL', 'All'],
                ['DUO', 'DUO'],
                ['COMMISSIONS', `Auto ${gramSymbol}`],
                ['MINING', 'Mining'],
                ['REWARDS', 'Tasks & Rewards'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTxFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  txFilter === key
                    ? 'roxen-btn-magenta text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredTx.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            No transactions match this filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Record ID</th>
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Tx Hash</th>
                  <th className="py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {filteredTx.map((tx) => {
                  const link = buildExplorerTxUrl(platformConfig?.explorerUrl, tx.txHash);
                  return (
                    <tr key={tx.txId} className="hover:bg-cyan-400/5">
                      <td className="py-3 pr-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                        {tx.txId}
                      </td>
                      <td className="py-3 pr-4 font-medium text-slate-100 whitespace-nowrap">
                        {formatTransactionType(tx.type)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-white whitespace-nowrap">
                        {formatTokenAmount(tx.amount)} {tx.tokenSymbol}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-200 whitespace-nowrap">
                        {tx.status}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-400 whitespace-nowrap">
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
                      <td className="py-3 text-right text-xs text-slate-400 whitespace-nowrap">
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
