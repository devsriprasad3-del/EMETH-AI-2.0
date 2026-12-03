import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Database, Lock, RefreshCw, Search } from 'lucide-react';
import { api } from '../../api';
import type { AuditLogRecord, TaskRecord } from '../../types';

export function AuditLogTab() {
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [subView, setSubView] = useState<'events' | 'tasks'>('events');
  const [eventFilter, setEventFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncBanner, setSyncBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadAudit();
  }, []);

  function loadAudit() {
    setLoading(true);
    api
      .getAudit()
      .then((res) => {
        setAuditLogs(res.audit_logs);
        setTasks(res.tasks);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load audit log'))
      .finally(() => setLoading(false));
  }

  async function handleSyncAll() {
    setSyncingAll(true);
    setError(null);
    setSyncBanner(null);
    try {
      const res = await api.syncAllToSupabase();
      if (res.ok) {
        setSyncBanner({
          ok: true,
          text: `All ${res.total_rows_synced} rows across 12 tables are stored in SQLite and synced to Supabase.`,
        });
      } else {
        const firstErr = res.errors[0]?.error ?? 'Check Settings -> Secrets and supabase/schema.sql.';
        setSyncBanner({
          ok: false,
          text: `Stored locally in SQLite (${res.total_rows_synced} rows synced to Supabase). Pending: ${firstErr}`,
        });
      }
      loadAudit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run full Supabase sync');
    } finally {
      setSyncingAll(false);
    }
  }

  const eventTypes = useMemo(() => {
    const set = new Set(auditLogs.map((l) => l.event_type));
    return ['ALL', ...Array.from(set).sort()];
  }, [auditLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (eventFilter !== 'ALL' && l.event_type !== eventFilter) return false;
      if (q) {
        return (
          l.summary.toLowerCase().includes(q) ||
          l.event_type.toLowerCase().includes(q) ||
          l.actor.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [auditLogs, eventFilter, search]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter(
      (t) =>
        t.summary.toLowerCase().includes(q) ||
        t.action_type.toLowerCase().includes(q) ||
        t.status.toLowerCase().includes(q),
    );
  }, [tasks, search]);

  function eventTextColor(type: string) {
    if (type.includes('BLOCKED') || type.includes('REJECTED')) return 'text-red-400';
    if (type.includes('APPROVED') || type.includes('PAID') || type.includes('CREATED')) {
      return 'text-emerald-400';
    }
    if (type.includes('QUEUED') || type.includes('EDITED')) return 'text-amber-400';
    return 'text-sky-400';
  }

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Task Records & Append-Only Audit Log</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Immutable SQLite audit trail protected against UPDATE/DELETE triggers alongside full Supabase backup sync.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            Append-only SQLite active
          </div>
          <button
            type="button"
            disabled={syncingAll}
            onClick={handleSyncAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {syncingAll ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Database className="w-3.5 h-3.5" />
            )}
            {syncingAll ? 'Syncing All...' : 'Sync All to Supabase'}
          </button>
        </div>
      </div>

      {syncBanner && (
        <div
          className={`px-4 py-3 text-sm rounded-lg border ${
            syncBanner.ok
              ? 'bg-emerald-950/35 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-950/35 border-amber-500/30 text-amber-200'
          }`}
        >
          {syncBanner.text}
        </div>
      )}

      {error && (
        <div className="px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#121A2B] border border-white/[0.08] rounded-lg">
          <button
            type="button"
            onClick={() => setSubView('events')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              subView === 'events' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Audit Events ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('tasks')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              subView === 'tasks' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All Task Records ({tasks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {subView === 'events' && (
            <select
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono bg-[#121A2B] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-blue-500"
            >
              {eventTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          )}
          <div className="relative w-60">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search logs or tasks..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#121A2B] border border-white/[0.08] rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="h-56 rounded-xl bg-[#121A2B] border border-white/[0.06] animate-pulse" />
      ) : subView === 'events' ? (
        <div className="rounded-xl bg-[#121A2B] border border-white/[0.08] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                  <th className="py-3 px-4 font-medium">Seq</th>
                  <th className="py-3 px-4 font-medium">Timestamp</th>
                  <th className="py-3 px-4 font-medium">Event Type</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                  <th className="py-3 px-4 font-medium">Summary</th>
                  <th className="py-3 px-4 font-medium text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {filteredLogs.map((log) => {
                  const isOpen = Boolean(expanded[log.id]);
                  return (
                    <Fragment key={log.id}>
                      <tr className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                          #{log.id}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className={`py-3 px-4 font-mono font-medium whitespace-nowrap ${eventTextColor(log.event_type)}`}>
                          {log.event_type}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">
                          {log.actor}
                        </td>
                        <td className="py-3 px-4 text-slate-200">{log.summary}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpanded((prev) => ({ ...prev, [log.id]: !prev[log.id] }))
                            }
                            className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            JSON
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#0B111E]">
                          <td colSpan={6} className="px-4 py-3">
                            <pre className="font-mono text-[11px] text-slate-300 whitespace-pre-wrap break-all">
                              {log.details_json}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-[#121A2B] border border-white/[0.08] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                  <th className="py-3 px-4 font-medium">Task ID</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                  <th className="py-3 px-4 font-medium">Origin</th>
                  <th className="py-3 px-4 font-medium">Summary</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {filteredTasks.map((t) => (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-200 font-medium">
                      #{t.id}
                    </td>
                    <td className="py-3 px-4 font-mono text-sky-400">{t.action_type}</td>
                    <td className="py-3 px-4 text-slate-400">{t.origin}</td>
                    <td className="py-3 px-4 text-slate-200">{t.summary}</td>
                    <td className="py-3 px-4 font-medium">
                      <span
                        className={
                          t.status === 'approved'
                            ? 'text-emerald-400'
                            : t.status === 'rejected'
                              ? 'text-red-400'
                              : 'text-amber-400'
                        }
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {new Date(t.updated_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
