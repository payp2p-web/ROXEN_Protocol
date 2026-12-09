import { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Copy, Users } from 'lucide-react';
import { UserAvatar } from '@shared/components/RoxenMark';
import { buildReferralUrl } from '@shared/domain';
import type { UserProfile } from '@shared/types';

interface TeamViewProps {
  profile: UserProfile;
  downstreamMembers: UserProfile[];
  loading: boolean;
}

export function TeamView({ profile, downstreamMembers, loading }: TeamViewProps) {
  const [copied, setCopied] = useState(false);
  const [drillStack, setDrillStack] = useState<UserProfile[]>([]);

  const activeRoot = drillStack.length > 0 ? drillStack[drillStack.length - 1] : profile;
  const referralUrl = buildReferralUrl(profile.userId);

  const memberByUid = useMemo(() => {
    const map = new Map<string, UserProfile>();
    map.set(profile.uid, profile);
    for (const m of downstreamMembers) {
      map.set(m.uid, m);
    }
    return map;
  }, [profile, downstreamMembers]);

  // Direct Partners of the currently inspected member (Network Level 1 relative to activeRoot)
  const directPartners = useMemo(() => {
    return downstreamMembers
      .filter((m) => m.referredByUid === activeRoot.uid)
      .sort((a, b) => a.userId - b.userId);
  }, [downstreamMembers, activeRoot.uid]);

  // Indirect downstream Team Members (Network Level 2+ relative to activeRoot)
  const myTeam = useMemo(() => {
    return downstreamMembers
      .filter(
        (m) =>
          m.uid !== activeRoot.uid &&
          m.referredByUid !== activeRoot.uid &&
          m.uplineChain.includes(activeRoot.uid),
      )
      .sort((a, b) => a.networkDepth - b.networkDepth || a.userId - b.userId);
  }, [downstreamMembers, activeRoot.uid]);

  const totalDirectCount =
    drillStack.length === 0 ? profile.directPartnersCount : directPartners.length;
  const totalIndirectCount =
    drillStack.length === 0
      ? Math.max(0, profile.totalTeamCount - profile.directPartnersCount)
      : myTeam.length;
  const totalTeamCount =
    drillStack.length === 0 ? profile.totalTeamCount : directPartners.length + myTeam.length;

  const getRelativeNetworkLevel = (member: UserProfile): number => {
    const diff = member.networkDepth - activeRoot.networkDepth;
    return diff >= 1 ? diff : 1;
  };

  const getInviterLabel = (member: UserProfile): string => {
    const inviter = memberByUid.get(member.referredByUid);
    if (inviter) return `${inviter.displayName} (ID ${inviter.userId})`;
    if (member.referredByUserId > 0) return `User${member.referredByUserId} (ID ${member.referredByUserId})`;
    return 'Root';
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const renderMemberRow = (member: UserProfile, isDirect: boolean) => {
    const relLevel = getRelativeNetworkLevel(member);
    const hasDownstream = member.totalTeamCount > 0;
    return (
      <button
        key={member.uid}
        type="button"
        onClick={() => setDrillStack((prev) => [...prev, member])}
        className="w-full min-h-[68px] py-3.5 px-4 flex items-center justify-between gap-4 text-left hover:bg-violet-500/8 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <UserAvatar
            photoUrl={member.photoUrl}
            displayName={member.displayName}
            userId={member.userId}
            sizeClass="w-10 h-10"
          />
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-white truncate">
              {member.displayName}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
              <span className="font-mono tabular-nums text-violet-200">
                ID {member.userId}
              </span>
              <span aria-hidden="true">·</span>
              <span className={isDirect ? 'text-sky-300' : 'text-slate-300'}>
                {isDirect ? 'Direct Partner' : 'Team Member'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Network Level {relLevel}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">Invited by {getInviterLabel(member)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right hidden sm:block">
            <p className="text-xs font-mono tabular-nums text-slate-200">
              {member.directPartnersCount} direct
            </p>
            <p className="text-xs text-slate-500">
              {hasDownstream ? `${member.totalTeamCount} total` : 'No team yet'}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-8">
      {/* Header + Referral Link */}
      <section className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Team &amp; Referral Network
          </h1>
          <p className="text-sm text-slate-400">
            Direct referrals count toward NFT Mining progression as soon as they register via your
            link. Network Level reflects tree depth and is separate from NFT Mining Level.
          </p>
        </div>
        <div className="flex items-center gap-2 bg-[#050824] border border-cyan-400/25 rounded-xl p-1.5 pl-3.5 max-w-full lg:w-[390px]">
          <span className="text-xs font-mono text-slate-200 truncate flex-1">{referralUrl}</span>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[38px] px-3.5 rounded-lg roxen-btn-magenta text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Link'}
          </button>
        </div>
      </section>

      {/* Drill-down Breadcrumb */}
      {drillStack.length > 0 && (
        <div className="roxen-glass rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            <button
              type="button"
              onClick={() => setDrillStack([])}
              className="text-sky-300 hover:underline cursor-pointer"
            >
              {profile.displayName} (ID {profile.userId})
            </button>
            {drillStack.map((node, idx) => (
              <span key={node.uid} className="flex items-center gap-2">
                <span className="text-slate-500">/</span>
                <button
                  type="button"
                  onClick={() => setDrillStack(drillStack.slice(0, idx + 1))}
                  className={
                    idx === drillStack.length - 1
                      ? 'text-white font-medium'
                      : 'text-sky-300 hover:underline cursor-pointer'
                  }
                >
                  {node.displayName} (ID {node.userId})
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setDrillStack((prev) => prev.slice(0, -1))}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        </div>
      )}

      {/* Totals Strip */}
      <section className="grid grid-cols-3 gap-4">
        <div className="roxen-glass rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Total Direct Partners</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {totalDirectCount}
          </p>
        </div>
        <div className="roxen-glass rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Total Team Members</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {totalIndirectCount}
          </p>
        </div>
        <div className="roxen-glass rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Total Team</p>
          <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white">
            {totalTeamCount}
          </p>
        </div>
      </section>

      {/* Top Section: Direct Partners */}
      <section className="roxen-glass rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-cyan-400/15 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Direct Partners</h2>
            <p className="text-xs text-slate-400">
              Directly invited by {activeRoot.displayName} · Network Level 1
            </p>
          </div>
          <span className="font-mono tabular-nums text-sm text-sky-300">
            {directPartners.length}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-violet-300/5 animate-pulse" />
            ))}
          </div>
        ) : directPartners.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <Users className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-sm text-slate-300">
              No Direct Partners yet for {activeRoot.displayName}.
            </p>
            <p className="text-xs text-slate-500">
              Share your referral link so new members join permanently under User ID{' '}
              <span className="font-mono">{profile.userId}</span>.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-cyan-400/10">
            {directPartners.map((member) => renderMemberRow(member, true))}
          </div>
        )}
      </section>

      {/* Bottom Section: My Team (Downstream Level 2+) */}
      <section className="roxen-glass rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-cyan-400/15 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">My Team</h2>
            <p className="text-xs text-slate-400">
              Members invited by downstream partners · Network Level 2+
            </p>
          </div>
          <span className="font-mono tabular-nums text-sm text-slate-300">{myTeam.length}</span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-violet-300/5 animate-pulse" />
            ))}
          </div>
        ) : myTeam.length === 0 ? (
          <div className="py-10 px-6 text-center space-y-1.5">
            <p className="text-sm text-slate-300">No indirect Team Members yet.</p>
            <p className="text-xs text-slate-500">
              When your Direct Partners invite new members, they appear here with their inviter and
              network level.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-cyan-400/10">
            {myTeam.map((member) => renderMemberRow(member, false))}
          </div>
        )}
      </section>
    </div>
  );
}
