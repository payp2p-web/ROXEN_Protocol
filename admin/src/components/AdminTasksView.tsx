import { useState } from 'react';
import { Check, ExternalLink, ListChecks, PauseCircle, PlayCircle, Plus, X } from 'lucide-react';
import { formatTimestamp, formatTokenAmount } from '@shared/domain';
import {
  createTaskAdmin,
  reviewTaskSubmissionAdmin,
  updateTaskStatusAdmin,
} from '@shared/services/adminService';
import type { TaskItem, TaskSubmissionItem } from '@shared/types';

interface AdminTasksViewProps {
  tasks: TaskItem[];
  submissions: TaskSubmissionItem[];
  onRefresh: () => Promise<void>;
}

export function AdminTasksView({ tasks, submissions, onRefresh }: AdminTasksViewProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskType, setTaskType] = useState<'telegram_join' | 'link_visit' | 'social' | 'custom'>(
    'telegram_join',
  );
  const [actionUrl, setActionUrl] = useState('');
  const [rewardRoxen, setRewardRoxen] = useState('10');
  const [maxCompletions, setMaxCompletions] = useState('500');
  const [requiresDuo, setRequiresDuo] = useState(false);
  const [status, setStatus] = useState<'ACTIVE' | 'PAUSED'>('ACTIVE');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewNotesById, setReviewNotesById] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  const pendingSubmissions = submissions.filter((s) => s.status === 'PENDING');
  const reviewedSubmissions = submissions.filter((s) => s.status !== 'PENDING');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!title.trim()) {
      setFeedback({ type: 'error', text: 'Task title is required.' });
      return;
    }
    const reward = Number.parseFloat(rewardRoxen || '0');
    const maxCap = Number.parseInt(maxCompletions || '0', 10);
    if (!Number.isFinite(reward) || reward < 0) {
      setFeedback({ type: 'error', text: 'Enter a valid non-negative ROXEN reward amount.' });
      return;
    }
    if (!Number.isFinite(maxCap) || maxCap < 0) {
      setFeedback({ type: 'error', text: 'Enter a valid non-negative completion limit.' });
      return;
    }
    setCreating(true);
    try {
      await createTaskAdmin({
        title: title.trim(),
        description: description.trim(),
        taskType,
        actionUrl: actionUrl.trim(),
        rewardRoxen: reward,
        maxCompletions: maxCap,
        requiresDuo,
        status,
      });
      setTitle('');
      setDescription('');
      setActionUrl('');
      setFeedback({ type: 'success', text: 'Task created and published to D1.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create task.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleTaskStatus = async (task: TaskItem, nextStatus: 'ACTIVE' | 'PAUSED' | 'ENDED') => {
    setFeedback(null);
    setBusyId(task.id);
    try {
      await updateTaskStatusAdmin(task.id, nextStatus);
      setFeedback({ type: 'success', text: `Task "${task.title}" updated to ${nextStatus}.` });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update task status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReview = async (sub: TaskSubmissionItem, decision: 'APPROVED' | 'REJECTED') => {
    setFeedback(null);
    setBusyId(sub.id);
    try {
      await reviewTaskSubmissionAdmin(sub.id, decision, reviewNotesById[sub.id] || '');
      setFeedback({
        type: 'success',
        text:
          decision === 'APPROVED'
            ? `Approved submission for Member #${sub.memberId} (+${formatTokenAmount(sub.rewardRoxen)} ROXEN).`
            : `Rejected submission for Member #${sub.memberId}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to review submission.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const inputClass =
    'w-full min-h-[40px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300';

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Task Rewards &amp; Submission Review
        </h1>
        <p className="text-sm text-slate-400">
          Create community or Telegram tasks that award ROXEN Coin rewards and verify user
          submissions before crediting balances.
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="lg:col-span-5 roxen-glass rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#00F0FF]" />
            Create ROXEN Task
          </h2>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Task Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Join Official ROXEN Telegram Channel"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Task Type</label>
                <select
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as typeof taskType)}
                  className={inputClass}
                >
                  <option value="telegram_join">Telegram Join</option>
                  <option value="link_visit">Link Visit</option>
                  <option value="social">Social Action</option>
                  <option value="custom">Custom Proof</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Initial Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'PAUSED')}
                  className={inputClass}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PAUSED">PAUSED</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Action URL (must start with https://)
              </label>
              <input
                type="url"
                value={actionUrl}
                onChange={(e) => setActionUrl(e.target.value)}
                placeholder="https://t.me/roxen_official"
                className={`${inputClass} font-mono text-xs`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Reward (ROXEN)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={rewardRoxen}
                  onChange={(e) => setRewardRoxen(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Max Completions (0 = unlimited)
                </label>
                <input
                  type="number"
                  min="0"
                  value={maxCompletions}
                  onChange={(e) => setMaxCompletions(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Description / Proof Guide</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Instructions for members completing this task"
                className="w-full p-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-xs text-white focus:outline-none focus:border-cyan-300"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={requiresDuo}
                onChange={(e) => setRequiresDuo(e.target.checked)}
              />
              Require ACTIVE DUO membership to submit
            </label>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="roxen-primary-btn w-full min-h-[44px] rounded-xl text-sm font-semibold text-white cursor-pointer"
          >
            {creating ? 'Creating Task...' : 'Publish Task'}
          </button>
        </form>

        <div className="lg:col-span-7 roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-[#00F0FF]" />
            Configured Tasks ({tasks.length})
          </h2>

          {tasks.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              No tasks configured yet. Create your first ROXEN task on the left.
            </p>
          ) : (
            <div className="divide-y divide-cyan-400/15">
              {tasks.map((task) => (
                <div key={task.id} className="py-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-white">{task.title}</p>
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded-md ${
                            task.status === 'ACTIVE'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : task.status === 'PAUSED'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-slate-500/20 text-slate-400'
                          }`}
                        >
                          {task.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        +{formatTokenAmount(task.rewardRoxen)} ROXEN · {task.taskType} ·{' '}
                        {task.currentCompletions}
                        {task.maxCompletions > 0 ? ` / ${task.maxCompletions}` : ''} approved
                        {task.requiresDuo ? ' · DUO required' : ''}
                      </p>
                      {task.actionUrl && (
                        <a
                          href={task.actionUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-mono text-cyan-300 hover:underline inline-flex items-center gap-1"
                        >
                          {task.actionUrl}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {task.status !== 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void handleTaskStatus(task, 'ACTIVE')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          Activate
                        </button>
                      )}
                      {task.status === 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void handleTaskStatus(task, 'PAUSED')}
                          className="px-3 py-1.5 rounded-lg border border-amber-400/35 text-xs text-amber-200 hover:bg-amber-500/10 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          Pause
                        </button>
                      )}
                      {task.status !== 'ENDED' && (
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void handleTaskStatus(task, 'ENDED')}
                          className="px-3 py-1.5 rounded-lg border border-cyan-400/20 text-xs text-slate-300 hover:text-white cursor-pointer"
                        >
                          End
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pending Task Submissions */}
      <section className="roxen-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-white">
            Pending Submissions ({pendingSubmissions.length})
          </h2>
          <p className="text-xs text-slate-400">
            Approving credits task ROXEN balance and updates mining balance server-side.
          </p>
        </div>

        {pendingSubmissions.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            No pending user task submissions awaiting review.
          </p>
        ) : (
          <div className="space-y-3">
            {pendingSubmissions.map((sub) => (
              <div
                key={sub.id}
                className="rounded-xl border border-cyan-400/20 bg-[#050824]/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {sub.taskTitle || sub.taskId} · +{formatTokenAmount(sub.rewardRoxen)} ROXEN
                    </p>
                    <p className="text-xs text-slate-400 font-mono">
                      Member #{sub.memberId} ({sub.displayName || 'Member'}
                      {sub.telegramUsername ? ` · @${sub.telegramUsername}` : ''}) ·{' '}
                      {formatTimestamp(sub.createdAt)}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-amber-300">PENDING</span>
                </div>

                {sub.proofText && (
                  <p className="text-xs text-cyan-100/90 bg-[#080D36] rounded-lg px-3 py-2 font-mono break-all">
                    Proof: {sub.proofText}
                  </p>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={reviewNotesById[sub.id] || ''}
                    onChange={(e) =>
                      setReviewNotesById((prev) => ({ ...prev, [sub.id]: e.target.value }))
                    }
                    placeholder="Optional moderator note..."
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#050824] border border-cyan-400/25 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busyId === sub.id}
                    onClick={() => void handleReview(sub, 'APPROVED')}
                    className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === sub.id}
                    onClick={() => void handleReview(sub, 'REJECTED')}
                    className="min-h-[38px] px-4 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Reviewed Submissions */}
      {reviewedSubmissions.length > 0 && (
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Reviewed History ({reviewedSubmissions.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-cyan-400/15 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Member</th>
                  <th className="py-2.5 pr-4 font-medium">Task</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Reward</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-400/10">
                {reviewedSubmissions.slice(0, 40).map((sub) => (
                  <tr key={sub.id}>
                    <td className="py-2.5 pr-4 text-xs font-mono text-violet-200 whitespace-nowrap">
                      #{sub.memberId} ({sub.displayName || 'Member'})
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-slate-200">
                      {sub.taskTitle || sub.taskId}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-white whitespace-nowrap">
                      +{formatTokenAmount(sub.rewardRoxen)} ROXEN
                    </td>
                    <td className="py-2.5 pr-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          sub.status === 'APPROVED' ? 'text-emerald-300' : 'text-rose-300'
                        }
                      >
                        {sub.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right text-xs text-slate-400 whitespace-nowrap">
                      {formatTimestamp(sub.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
