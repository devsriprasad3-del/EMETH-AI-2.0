import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Lock, Search } from 'lucide-react';
import { api } from '../../api';
import type { NoteRecord } from '../../types';

export function NotesTab() {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getNotes()
      .then((res) => setNotes(res.notes))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load notes'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q),
    );
  }, [notes, search]);

  async function handleCopy(note: NoteRecord) {
    try {
      await navigator.clipboard.writeText(`${note.title}\n\n${note.content}`);
      setCopiedId(note.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Read-Only Task Scratchpad</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Automated working memory and execution notes recorded by EMETH(AI) across triage and approval steps.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
          <Lock className="w-3.5 h-3.5 text-slate-500" />
          Read-only view
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search scratchpad notes..."
          className="w-full pl-9 pr-3 py-2 text-xs bg-[#121A2B] border border-white/[0.08] rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
        />
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-28 rounded-xl bg-[#121A2B] border border-white/[0.06] animate-pulse" />
          <div className="h-28 rounded-xl bg-[#121A2B] border border-white/[0.06] animate-pulse" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-400 bg-[#121A2B] border border-white/[0.08] rounded-xl">
          No scratchpad notes found.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((note) => (
            <div
              key={note.id}
              className="p-5 rounded-xl bg-[#121A2B] border border-white/[0.08] space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
                    <span className="text-sky-400 font-medium">{note.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      Note #{note.id}
                    </span>
                    {note.related_task_id && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-amber-400">
                          Task #{note.related_task_id}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {new Date(note.created_at).toLocaleString()}
                    </span>
                  </div>
                  <h2 className="text-sm font-semibold text-slate-100">{note.title}</h2>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(note)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-100 bg-[#0B111E] border border-white/[0.08] rounded-md cursor-pointer shrink-0"
                >
                  {copiedId === note.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>

              <pre className="text-xs text-slate-300 font-mono leading-relaxed whitespace-pre-wrap break-words bg-[#0B111E] border border-white/[0.06] rounded-lg p-3.5">
                {note.content}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
