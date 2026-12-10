import { useMemo, useState } from 'react';
import { Ban, CheckCircle2, Search, Users, X } from 'lucide-react';
import { UserAvatar } from '@shared/components/RoxenMark';
import {
  collectDownstreamDescendants,
  formatTimestamp,
  formatTokenAmount,
  shortenAddress,
} from '@shared/domain';
import { toggleUserSuspension } from '@shared/services/adminService';
import { AccountStatus, type UserProfile } from '@shared/types';

interface AdminUsersViewProps {
  users: UserProfile[];
  onRefresh: () => Promise<void>;
}

export function AdminUsersView({ users, onRefresh }: AdminUsersViewProps) {
  const [search, setSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        String(u.userId) === q ||
        u.displayName.toLowerCase().includes(q) ||
        u.defaultUsername.toLowerCase().includes(q) ||
        u.telegramUsername.toLowerCase().includes(q) ||
        u.telegramId.toLowerCase().includes(q) ||
        u.walletAddress.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q),
    );
  }, [users, search]);

  const { direct: inspectedDirect, indirect: inspectedIndirect } = useMemo(() => {
    if (!selectedUser) return { direct: [], indirect: [] };
    return collectDownstreamDescendants(selectedUser.uid, users);
  }, [users, selectedUser]);

  const handleToggleSuspend = async (target: UserProfile) => {
    setMessage(null);
    setBusyUid(target.uid);
    try {
      const next = await toggleUserSuspension(
        target,
        suspendReason.trim() || 'Administrative review',
      );
      setSuspendReason('');
      setMessage(`User ID ${target.userId} (${target.displayName}) is now ${next}. Audit log recorded.`);
      await onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to update user status.');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Users &amp; Referral Networks
          </h1>
          <p className="text-sm text-slate-400">
            Search members by permanent serial Member ID, Telegram username/ID, display name, or TON
            wallet address.
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, @telegram, name, or TON wallet..."
            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300"
          />
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-sky-400/30 bg-sky-950/25 p-3.5 text-sm text-sky-100">
          {message}
        </div>
      )}

      <div className="roxen-glass rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-400">
            {users.length === 0
              ? 'No registered users yet.'
              : 'No users match your search query.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                  <th className="py-3 px-4 font-medium">Member</th>
                  <th className="py-3 px-4 font-medium">ID / Ref</th>
                  <th className="py-3 px-4 font-medium">Wallet</th>
                  <th className="py-3 px-4 font-medium">DUO / NFT</th>
                  <th className="py-3 px-4 font-medium text-right">Direct / Team</th>
                  <th className="py-3 px-4 font-medium text-right">Mining / GRAM</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {filtered.map((u) => (
                  <tr key={u.uid} className="hover:bg-cyan-400/5">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          photoUrl={u.photoUrl}
                          displayName={u.displayName}
                          userId={u.userId}
                          sizeClass="w-8 h-8"
                          textClass="text-xs"
                        />
                        <div>
                          <p className="font-medium text-white">{u.displayName}</p>
                          <p className="text-xs font-mono text-slate-500">
                            {u.defaultUsername} · Member #{u.userId}
                            {u.telegramUsername
                              ? ` · @${u.telegramUsername.replace(/^@+/, '')}`
                              : u.telegramId && !/^wallet:|^email:/i.test(u.telegramId)
                                ? ` · TG ${u.telegramId}`
                                : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                      <p className="text-violet-200">ID {u.userId}</p>
                      <p className="text-slate-500">
                        {u.referredByUserId > 0 ? `Ref #${u.referredByUserId}` : 'Root'}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300 whitespace-nowrap">
                      {shortenAddress(u.walletAddress)}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <p className={u.duoStatus === 'ACTIVE' ? 'text-emerald-300' : 'text-slate-400'}>
                        DUO {u.duoStatus}
                      </p>
                      <p className="font-mono text-slate-500">NFT L{u.nftLevel}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-200 whitespace-nowrap">
                      {u.directPartnersCount} / {u.totalTeamCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      <p className="text-white">{formatTokenAmount(u.miningTokenBalance)}</p>
                      <p className="text-sky-300">{formatTokenAmount(u.xrockBalance)} GRAM</p>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          u.accountStatus === AccountStatus.ACTIVE
                            ? 'text-emerald-300'
                            : 'text-rose-300'
                        }
                      >
                        {u.accountStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedUser(u)}
                        className="px-3 py-1.5 rounded-lg border border-cyan-400/25 hover:border-cyan-300/55 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Users className="w-3.5 h-3.5" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Member Referral & Suspension Drawer */}
      {selectedUser && (
        <div className="roxen-glass rounded-2xl p-6 space-y-5 border-violet-400/30">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <UserAvatar
                photoUrl={selectedUser.photoUrl}
                displayName={selectedUser.displayName}
                userId={selectedUser.userId}
                sizeClass="w-12 h-12"
              />
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  {selectedUser.displayName} · ID {selectedUser.userId}
                </h2>
                <p className="text-xs font-mono text-slate-400">
                  {selectedUser.telegramUsername
                    ? `@${selectedUser.telegramUsername.replace(/^@+/, '')} · `
                    : selectedUser.telegramId && !/^wallet:|^email:/i.test(selectedUser.telegramId)
                      ? `TG ${selectedUser.telegramId} · `
                      : ''}
                  {selectedUser.walletAddress ? shortenAddress(selectedUser.walletAddress) : 'No wallet'} · Joined{' '}
                  {formatTimestamp(selectedUser.createdAt)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUser(null)}
              className="p-2 rounded-lg text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-cyan-400/15">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-white">
                Direct Partners ({inspectedDirect.length})
              </h3>
              {inspectedDirect.length === 0 ? (
                <p className="text-xs text-slate-500">No direct partners.</p>
              ) : (
                <div className="divide-y divide-cyan-400/10 text-xs max-h-48 overflow-y-auto">
                  {inspectedDirect.map((d) => (
                    <div key={d.uid} className="py-2 flex items-center justify-between">
                      <span className="text-slate-200">
                        {d.displayName} (ID {d.userId})
                      </span>
                      <span className="font-mono text-slate-400">DUO {d.duoStatus}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-white">
                Downstream Team ({inspectedIndirect.length})
              </h3>
              {inspectedIndirect.length === 0 ? (
                <p className="text-xs text-slate-500">No indirect downstream members.</p>
              ) : (
                <div className="divide-y divide-cyan-400/10 text-xs max-h-48 overflow-y-auto">
                  {inspectedIndirect.map((d) => (
                    <div key={d.uid} className="py-2 flex items-center justify-between">
                      <span className="text-slate-200">
                        {d.displayName} (ID {d.userId}) · Inv by #{d.referredByUserId}
                      </span>
                      <span className="font-mono text-slate-400">
                        L{d.networkDepth - selectedUser.networkDepth}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-cyan-400/15 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="Audit reason for suspension / reactivation..."
              className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-500"
            />
            <button
              type="button"
              disabled={busyUid === selectedUser.uid}
              onClick={() => void handleToggleSuspend(selectedUser)}
              className={`min-h-[42px] px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                selectedUser.accountStatus === AccountStatus.ACTIVE
                  ? 'bg-rose-600/80 hover:bg-rose-600 text-white'
                  : 'bg-emerald-600/80 hover:bg-emerald-600 text-white'
              }`}
            >
              {selectedUser.accountStatus === AccountStatus.ACTIVE ? (
                <>
                  <Ban className="w-4 h-4" />
                  Suspend Account
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Reactivate Account
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
