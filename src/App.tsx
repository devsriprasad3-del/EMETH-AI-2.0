import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CalendarRange,
  FileText,
  Inbox,
  MessageSquare,
  ScrollText,
  ShieldAlert,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { api } from './api';
import { ApprovalQueueTab } from './components/tabs/ApprovalQueueTab';
import { AuditLogTab } from './components/tabs/AuditLogTab';
import { CalendarTab } from './components/tabs/CalendarTab';
import { ChatTab } from './components/tabs/ChatTab';
import { InboxTab } from './components/tabs/InboxTab';
import { NotesTab } from './components/tabs/NotesTab';
import { OrdersTab } from './components/tabs/OrdersTab';
import { WalletTab } from './components/tabs/WalletTab';
import { WeeklyPlanTab } from './components/tabs/WeeklyPlanTab';
import type { LlmPreference, SystemStatusResponse, TabId } from './types';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'approvals', label: 'Approval Queue', icon: ShieldAlert },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'weekly-plan', label: 'Weekly Plan', icon: CalendarRange },
  { id: 'notes', label: 'Notes', icon: FileText },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'audit', label: 'Audit Log', icon: ScrollText },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [preference, setPreference] = useState<LlmPreference>('auto');
  const [status, setStatus] = useState<SystemStatusResponse | null>(null);

  const refreshStatus = useCallback(() => {
    api
      .getStatus()
      .then((res) => setStatus(res))
      .catch(() => {
        // Keep previous status if transient error occurs
      });
  }, []);

  useEffect(() => {
    refreshStatus();
    api
      .getSettings()
      .then((res) => setPreference(res.llm_preference))
      .catch(() => {
        // Keep default preference if offline
      });
  }, [refreshStatus]);

  function handlePreferenceChange(nextPref: LlmPreference) {
    setPreference(nextPref);
    api.updateSettings(nextPref).catch(() => {
      // Non-fatal UI fallback
    });
  }

  const activeLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Chat';

  const activeEngineLabel =
    preference === 'mock'
      ? 'Mock LLM Fallback'
      : status?.groq_configured
        ? `Groq (${status.model})`
        : 'Mock LLM Fallback';

  return (
    <div className="min-h-screen bg-[#0B111E] text-slate-100 flex flex-col lg:flex-row">
      {/* Left Navigation Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 bg-[#0F172A] border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col justify-between">
        <div>
          <div className="px-5 py-5 border-b border-white/[0.08]">
            <div className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
              EMETH(AI)
            </div>
            <div className="text-xs text-slate-400 mt-0.5">Personal AI Chief of Staff</div>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              let count: number | null = null;
              if (status) {
                if (item.id === 'inbox' && status.counts.untriaged_inbox > 0) {
                  count = status.counts.untriaged_inbox;
                } else if (item.id === 'approvals' && status.counts.pending_approvals > 0) {
                  count = status.counts.pending_approvals;
                } else if (item.id === 'calendar' && status.counts.active_reminders > 0) {
                  count = status.counts.active_reminders;
                } else if (item.id === 'wallet' && status.counts.unpaid_bills > 0) {
                  count = status.counts.unpaid_bills;
                }
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-blue-600/15 text-white border border-blue-500/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-4 h-4 ${isActive ? 'text-blue-400' : 'text-slate-500'}`}
                    />
                    {item.label}
                  </span>
                  {count !== null && (
                    <span
                      className={`font-mono tabular-nums text-xs ${
                        item.id === 'approvals' ? 'text-amber-400 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-white/[0.08] space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-400">LLM Inference Mode</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B111E] border border-white/[0.08] rounded-lg">
              <button
                type="button"
                onClick={() => handlePreferenceChange('auto')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  preference === 'auto'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Groq Auto
              </button>
              <button
                type="button"
                onClick={() => handlePreferenceChange('mock')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  preference === 'mock'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Mock LLM
              </button>
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {activeEngineLabel}
            </div>
          </div>

          <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
            <span className="text-slate-400">Live Balance</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-400">
              {status
                ? new Intl.NumberFormat('en-US', {
                    style: 'currency',
                    currency: 'USD',
                  }).format(status.live_balance)
                : '—'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-6 border-b border-white/[0.08] bg-[#0B111E] flex items-center justify-between gap-8 shrink-0">
          <div className="text-sm text-slate-400 whitespace-nowrap truncate">
            <span className="text-slate-200 font-medium">EMETH(AI)</span>
            <span className="mx-2 text-slate-600">/</span>
            <span className="text-slate-100">{activeLabel}</span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs font-mono text-slate-400 whitespace-nowrap">
              {activeEngineLabel}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('approvals')}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-100 bg-[#121A2B] border border-white/[0.1] hover:border-amber-400/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              Approvals ({status?.counts.pending_approvals ?? 0})
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto">
          {activeTab === 'chat' && (
            <ChatTab
              preference={preference}
              onStateChange={refreshStatus}
              onNavigateTab={setActiveTab}
            />
          )}
          {activeTab === 'inbox' && (
            <InboxTab
              preference={preference}
              onStateChange={refreshStatus}
              onNavigateTab={setActiveTab}
            />
          )}
          {activeTab === 'approvals' && <ApprovalQueueTab onStateChange={refreshStatus} />}
          {activeTab === 'calendar' && <CalendarTab onStateChange={refreshStatus} />}
          {activeTab === 'wallet' && (
            <WalletTab onStateChange={refreshStatus} onNavigateTab={setActiveTab} />
          )}
          {activeTab === 'weekly-plan' && (
            <WeeklyPlanTab preference={preference} onStateChange={refreshStatus} />
          )}
          {activeTab === 'notes' && <NotesTab />}
          {activeTab === 'orders' && <OrdersTab onStateChange={refreshStatus} />}
          {activeTab === 'audit' && <AuditLogTab />}
        </main>
      </div>
    </div>
  );
}
