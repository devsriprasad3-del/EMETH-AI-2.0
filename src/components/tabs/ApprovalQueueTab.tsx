import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type { TaskRecord } from '../../types';

interface ApprovalQueueTabProps {
  onStateChange: () => void;
}

export function ApprovalQueueTab({ onStateChange }: ApprovalQueueTabProps) {
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [draftPayloads, setDraftPayloads] = useState<Record<number, string>>({});
  const [taskFeedback, setTaskFeedback] = useState<
    Record<number, { type: 'success' | 'error'; message: string }>
  >({});
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);
  const [viewFilter, setViewFilter] = useState<'pending' | 'all'>('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadTasks();
  }, []);

  async function loadTasks() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTasks();
      setTasks(res.tasks);
      const drafts: Record<number, string> = {};
      for (const t of res.tasks) {
        drafts[t.id] = t.payload_json;
      }
      setDraftPayloads(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approval queue');
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveEdit(taskId: number) {
    const raw = draftPayloads[taskId] ?? '';
    setBusyTaskId(taskId);
    setTaskFeedback((prev) => {
      const next = { ...prev };
      delete next[taskId];
      return next;
    });

    try {
      JSON.parse(raw);
    } catch (err) {
      setBusyTaskId(null);
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: {
          type: 'error',
          message: `Client JSON check failed: ${err instanceof Error ? err.message : 'Invalid JSON'}`,
        },
      }));
      return;
    }

    try {
      const res = await api.updateTaskPayload(taskId, raw);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setDraftPayloads((prev) => ({ ...prev, [taskId]: res.task.payload_json }));
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: { type: 'success', message: 'Payload validated and saved to SQLite.' },
      }));
      onStateChange();
    } catch (err) {
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Validation failed',
        },
      }));
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleApprove(taskId: number) {
    setBusyTaskId(taskId);
    try {
      const res = await api.approveTask(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: { type: 'success', message: res.result_message },
      }));
      onStateChange();
    } catch (err) {
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Approval failed',
        },
      }));
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleReject(taskId: number) {
    setBusyTaskId(taskId);
    try {
      const res = await api.rejectTask(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: { type: 'success', message: 'Task rejected; no external or wallet state changed.' },
      }));
      onStateChange();
    } catch (err) {
      setTaskFeedback((prev) => ({
        ...prev,
        [taskId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Rejection failed',
        },
      }));
    } finally {
      setBusyTaskId(null);
    }
  }

  const visibleTasks =
    viewFilter === 'pending' ? tasks.filter((t) => t.status === 'pending_approval') : tasks;

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Human-in-the-Loop Approval Queue</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Inspect, edit, and validate JSON arguments before authorizing any financial or external action.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#121A2B] border border-white/[0.08] rounded-lg">
          <button
            type="button"
            onClick={() => setViewFilter('pending')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewFilter === 'pending' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Pending Only ({tasks.filter((t) => t.status === 'pending_approval').length})
          </button>
          <button
            type="button"
            onClick={() => setViewFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewFilter === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All Tasks ({tasks.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 rounded-xl bg-[#121A2B] border border-white/[0.06] animate-pulse" />
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="p-12 text-center border border-white/[0.08] rounded-xl bg-[#121A2B]">
          <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto mb-3" />
          <div className="text-base font-medium text-slate-100">Approval Queue Clear</div>
          <p className="text-sm text-slate-400 mt-1">
            No pending high-risk actions require authorization right now.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleTasks.map((task) => {
            const isPending = task.status === 'pending_approval';
            const isBusy = busyTaskId === task.id;
            const draft = draftPayloads[task.id] ?? task.payload_json;
            const isDirty = draft !== task.payload_json;
            const feedback = taskFeedback[task.id];

            return (
              <div
                key={task.id}
                className="p-5 rounded-xl bg-[#121A2B] border border-white/[0.08] space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
                      <span className="font-mono tabular-nums text-slate-200 font-semibold">
                        Task #{task.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-sky-400">{task.action_type}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          task.risk_level === 'high'
                            ? 'text-red-400 font-medium'
                            : 'text-amber-400 font-medium'
                        }
                      >
                        {task.risk_level === 'high' ? 'High Risk' : 'Medium Risk'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Origin: {task.origin}</span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-100">{task.summary}</h2>
                  </div>

                  <div className="text-xs font-medium">
                    {task.status === 'pending_approval' && (
                      <span className="text-amber-400">Awaiting Human Approval</span>
                    )}
                    {task.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approved & Executed
                      </span>
                    )}
                    {task.status === 'rejected' && (
                      <span className="text-red-400">Rejected</span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                    <span>Action Arguments Payload (JSON)</span>
                    {isPending && isDirty && (
                      <span className="text-amber-400">Unsaved edits — click Save Edit before approving</span>
                    )}
                  </div>
                  <textarea
                    rows={6}
                    readOnly={!isPending}
                    value={draft}
                    onChange={(e) =>
                      setDraftPayloads((prev) => ({ ...prev, [task.id]: e.target.value }))
                    }
                    className={`w-full p-3.5 font-mono text-xs leading-relaxed rounded-lg border focus:outline-none ${
                      isPending
                        ? 'bg-[#0B111E] border-white/[0.12] text-slate-100 focus:border-blue-500'
                        : 'bg-[#0B111E]/60 border-white/[0.06] text-slate-400 cursor-not-allowed'
                    }`}
                  />
                </div>

                {feedback && (
                  <div
                    className={`flex items-start gap-2 px-3.5 py-2.5 text-xs rounded-lg border ${
                      feedback.type === 'error'
                        ? 'bg-red-950/40 border-red-500/30 text-red-200'
                        : 'bg-emerald-950/35 border-emerald-500/30 text-emerald-200'
                    }`}
                  >
                    {feedback.type === 'error' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{feedback.message}</span>
                  </div>
                )}

                {task.result_message && !feedback && (
                  <div className="text-xs text-slate-300 bg-[#0B111E] border border-white/[0.06] rounded-lg px-3.5 py-2.5">
                    Outcome: {task.result_message}
                  </div>
                )}

                {isPending && (
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSaveEdit(task.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0B111E] border border-white/[0.12] hover:border-blue-500/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save Edit
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReject(task.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-300 bg-red-950/40 border border-red-500/30 hover:bg-red-950/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || isDirty}
                      title={isDirty ? 'Save your JSON edits first' : 'Approve and execute task'}
                      onClick={() => handleApprove(task.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
