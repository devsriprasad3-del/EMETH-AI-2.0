import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  RotateCcw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../api';
import type { AgentState, ChatMessageRecord, LlmPreference, TabId } from '../../types';

interface ChatTabProps {
  preference: LlmPreference;
  onStateChange: () => void;
  onNavigateTab: (tab: TabId) => void;
}

const STARTER_PROMPTS = [
  'Check my live wallet balance and list unpaid bills',
  'Pay Pacific Grid Power electricity bill',
  'Schedule Q4 Finance Review tomorrow at 15:00',
  'Draft an email to maya.lin@northstar-ops.example confirming Dec 1',
];

function formatStateMeta(state: AgentState | null) {
  switch (state) {
    case 'done':
      return { label: 'Done', color: 'text-emerald-400', icon: CheckCircle2 };
    case 'pending_approval':
      return { label: 'Pending Approval', color: 'text-amber-400', icon: ShieldAlert };
    case 'needs_info':
      return { label: 'Needs Clarification', color: 'text-sky-400', icon: HelpCircle };
    case 'error':
      return { label: 'Blocked / Error', color: 'text-red-400', icon: AlertTriangle };
    default:
      return null;
  }
}

export function ChatTab({ preference, onStateChange, onNavigateTab }: ChatTabProps) {
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<number, boolean>>({});
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getChatHistory()
      .then((res) => {
        if (active) setMessages(res.messages);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load chat history');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function handleSend(text?: string) {
    const content = (text ?? input).trim();
    if (!content || sending) return;
    setError(null);
    if (!text) setInput('');
    setSending(true);
    try {
      const res = await api.sendChat(content, preference);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run agent step');
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    if (sending) return;
    setError(null);
    try {
      const res = await api.clearChatHistory();
      setMessages(res.messages);
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset session');
    }
  }

  function toggleTrace(id: number) {
    setExpandedTraces((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[540px] max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Chief of Staff Agent</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Read tools execute automatically; financial and external mutations stage into the Approval Queue.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 bg-[#121A2B] border border-white/[0.08] rounded-lg hover:bg-white/[0.05] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          New Session
        </button>
      </div>

      {error && (
        <div className="mt-4 px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-5 space-y-4 pr-1">
        {loading ? (
          <div className="space-y-4">
            <div className="h-20 rounded-lg bg-[#121A2B] border border-white/[0.06] animate-pulse" />
            <div className="h-24 rounded-lg bg-[#121A2B] border border-white/[0.06] animate-pulse" />
          </div>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            No messages yet. Ask EMETH(AI) to inspect your wallet, triage emails, or schedule work.
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const stateMeta = formatStateMeta(msg.agent_state);
            const StateIcon = stateMeta?.icon;
            const traceOpen = Boolean(expandedTraces[msg.id]);

            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3.5 border ${
                    isUser
                      ? 'bg-blue-600/15 border-blue-500/30 text-slate-100'
                      : 'bg-[#121A2B] border-white/[0.08] text-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-2">
                    <span className="font-medium text-slate-300">
                      {isUser ? 'Executive' : 'EMETH(AI)'}
                    </span>
                    {stateMeta && StateIcon && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={`inline-flex items-center gap-1 font-medium ${stateMeta.color}`}>
                          <StateIcon className="w-3.5 h-3.5" />
                          {stateMeta.label}
                        </span>
                      </>
                    )}
                    {msg.llm_provider && !isUser && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {msg.llm_provider}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>

                  {msg.pending_task_ids.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-amber-300 font-mono tabular-nums">
                        Queued Approval Task IDs:{' '}
                        {msg.pending_task_ids.map((tid) => `#${tid}`).join(', ')}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('approvals')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Review in Approval Queue
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {msg.tool_trace.length > 0 && (
                    <div className="mt-3 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => toggleTrace(msg.id)}
                        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                      >
                        {traceOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        Agent trace ({msg.tool_trace.length} step{msg.tool_trace.length === 1 ? '' : 's'})
                      </button>
                      {traceOpen && (
                        <div className="mt-2 space-y-1.5 text-xs font-mono text-slate-400">
                          {msg.tool_trace.map((t, idx) => (
                            <div key={idx} className="flex items-start gap-2">
                              <span className="text-slate-500 tabular-nums">{t.step}.</span>
                              <span
                                className={
                                  t.kind === 'guardrail'
                                    ? 'text-red-400'
                                    : t.kind === 'gated'
                                      ? 'text-amber-400'
                                      : 'text-sky-400'
                                }
                              >
                                {t.tool}
                              </span>
                              <span className="text-slate-400 font-sans">— {t.summary}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-xl px-4 py-3 bg-[#121A2B] border border-white/[0.08] text-sm text-slate-400">
              Reasoning across workspace state and guardrails...
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      <div className="pt-3 border-t border-white/[0.08] space-y-3">
        <div className="flex flex-wrap gap-2">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={sending}
              onClick={() => handleSend(prompt)}
              className="px-3 py-1.5 text-xs text-slate-300 bg-[#121A2B] border border-white/[0.08] rounded-md hover:border-blue-500/40 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Instruct EMETH(AI) — e.g., Pay Pacific Grid Power, Check balance, or Schedule a sync..."
            className="flex-1 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-[#121A2B] border border-white/[0.1] rounded-lg focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
