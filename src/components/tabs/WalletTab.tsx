import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, ShieldCheck } from 'lucide-react';
import { api } from '../../api';
import type { TabId, WalletSummary } from '../../types';

interface WalletTabProps {
  onStateChange: () => void;
  onNavigateTab: (tab: TabId) => void;
}

function formatMoney(amount: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount);
}

export function WalletTab({ onStateChange, onNavigateTab }: WalletTabProps) {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [queueingId, setQueueingId] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ taskId: number; alreadyQueued: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadWallet();
  }, []);

  async function loadWallet() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getWallet();
      setWallet(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load wallet');
    } finally {
      setLoading(false);
    }
  }

  async function handleQueuePayment(billId: number) {
    setQueueingId(billId);
    setError(null);
    try {
      const res = await api.queueBillPayment(billId);
      setBanner({ taskId: res.task.id, alreadyQueued: res.already_queued });
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue bill payment');
    } finally {
      setQueueingId(null);
    }
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Simulated Wallet & Bill Ledger</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Live balance is computed strictly from SQLite starting balance minus approved paid bills.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          Payments require Approval Queue authorization
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      {banner && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-amber-200 bg-amber-950/35 border border-amber-500/30 rounded-lg">
          <span>
            {banner.alreadyQueued
              ? `Payment is already awaiting authorization in Task #${banner.taskId}.`
              : `Staged payment as Task #${banner.taskId} in the Approval Queue.`}
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab('approvals')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-md cursor-pointer"
          >
            Open Approval Queue
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading || !wallet ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-[#121A2B] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-xl bg-[#121A2B] border border-white/[0.08]">
              <div className="text-xs text-slate-400">Starting Balance</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-100">
                {formatMoney(wallet.starting_balance)}
              </div>
            </div>
            <div className="p-5 rounded-xl bg-[#121A2B] border border-white/[0.08]">
              <div className="text-xs text-slate-400">Paid Bills Total</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-300">
                -{formatMoney(wallet.paid_total)}
              </div>
            </div>
            <div className="p-5 rounded-xl bg-[#121A2B] border border-blue-500/35">
              <div className="text-xs text-blue-300 font-medium">Live Available Balance</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-400">
                {formatMoney(wallet.live_balance)}
              </div>
            </div>
            <div className="p-5 rounded-xl bg-[#121A2B] border border-white/[0.08]">
              <div className="text-xs text-slate-400">Unpaid Liabilities</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-amber-400">
                {formatMoney(wallet.unpaid_total)}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#121A2B] border border-white/[0.08] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Bill Ledger</h2>
              <span className="text-xs text-slate-400 tabular-nums">
                {wallet.bills.filter((b) => b.status === 'paid').length} paid /{' '}
                {wallet.bills.filter((b) => b.status === 'unpaid').length} unpaid
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                    <th className="py-3 px-5 font-medium">Vendor</th>
                    <th className="py-3 px-4 font-medium">Category</th>
                    <th className="py-3 px-4 font-medium">Invoice Ref</th>
                    <th className="py-3 px-4 font-medium">Due Date</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-sm">
                  {wallet.bills.map((bill) => {
                    const isPaid = bill.status === 'paid';
                    return (
                      <tr key={bill.id} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3.5 px-5 font-medium text-slate-100">{bill.vendor}</td>
                        <td className="py-3.5 px-4 text-slate-400 text-xs">{bill.category}</td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-400">
                          {bill.invoice_ref}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300">
                          {bill.due_date}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-slate-100">
                          {formatMoney(bill.amount)}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Paid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                              <Clock className="w-3.5 h-3.5" />
                              Unpaid
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {isPaid ? (
                            <span className="font-mono tabular-nums text-xs text-slate-500">
                              {bill.paid_at ? `Settled ${bill.paid_at.slice(0, 10)}` : 'Settled'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={queueingId === bill.id}
                              onClick={() => handleQueuePayment(bill.id)}
                              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              {queueingId === bill.id ? 'Staging...' : 'Queue Payment'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
