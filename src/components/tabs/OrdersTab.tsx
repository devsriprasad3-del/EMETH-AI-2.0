import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  RefreshCw,
  ShoppingBag,
} from 'lucide-react';
import { api } from '../../api';
import type { OrderRecord, SupabasePublicStatus } from '../../types';

interface OrdersTabProps {
  onStateChange: () => void;
}

const SUPABASE_SCHEMA_SQL = `create table if not exists public.orders (
  id bigint generated always as identity primary key,
  order_ref text not null unique,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_email text not null,
  product_name text not null,
  quantity integer not null check (quantity between 1 and 1000),
  unit_price numeric(10, 2) not null check (unit_price > 0),
  total_amount numeric(10, 2) not null check (total_amount > 0),
  company text,
  notes text,
  status text not null default 'submitted',
  created_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_customer_email_idx on public.orders (customer_email);

alter table public.orders enable row level security;

drop policy if exists "Allow website order inserts" on public.orders;
create policy "Allow website order inserts"
  on public.orders
  for insert
  to anon, authenticated
  with check (true);`;

function formatMoney(amount: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount);
}

export function OrdersTab({ onStateChange }: OrdersTabProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [catalog, setCatalog] = useState<Array<{ name: string; unit_price: number }>>([]);
  const [supabaseStatus, setSupabaseStatus] = useState<SupabasePublicStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [syncingOrderId, setSyncingOrderId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitBanner, setSubmitBanner] = useState<{
    synced: boolean;
    message: string;
  } | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [productName, setProductName] = useState('EMETH(AI) Executive Concierge');
  const [quantity, setQuantity] = useState(1);
  const [company, setCompany] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    loadOrders();
  }, []);

  async function loadOrders() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOrders();
      setOrders(res.orders);
      setCatalog(res.catalog);
      setSupabaseStatus(res.supabase);
      if (res.catalog.length > 0) {
        setProductName((prev) =>
          res.catalog.some((c) => c.name === prev) ? prev : res.catalog[0].name,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }

  const selectedUnitPrice =
    catalog.find((c) => c.name === productName)?.unit_price ?? 299;
  const computedTotal = Number((selectedUnitPrice * Math.max(1, quantity)).toFixed(2));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSubmitBanner(null);

    try {
      const res = await api.submitOrder({
        customer_name: customerName,
        customer_email: customerEmail,
        product_name: productName,
        quantity,
        company,
        notes,
      });
      setOrders((prev) => [res.order, ...prev]);
      setSubmitBanner({
        synced: res.supabase_synced,
        message: res.supabase_synced
          ? `Order ${res.order.order_ref} submitted and synced to Supabase (ID: ${res.order.supabase_record_id ?? 'recorded'}).`
          : `Order ${res.order.order_ref} saved to SQLite. Supabase sync pending: ${res.supabase_error ?? 'Configure secrets and orders table.'}`,
      });
      setCustomerName('');
      setCustomerEmail('');
      setQuantity(1);
      setCompany('');
      setNotes('');
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit order');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleRetrySync(orderId: number) {
    setSyncingOrderId(orderId);
    setError(null);
    try {
      const res = await api.syncOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      setSubmitBanner({
        synced: res.supabase_synced,
        message: res.supabase_synced
          ? `Order ${res.order.order_ref} synced to Supabase.`
          : `Sync failed for ${res.order.order_ref}: ${res.supabase_error ?? 'Check Secrets and table schema.'}`,
      });
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync order');
    } finally {
      setSyncingOrderId(null);
    }
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Website Order Form</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Validated server-side order intake synced to your Supabase <span className="font-mono text-slate-300">orders</span> table with SQLite audit fallback.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Database
            className={`w-4 h-4 ${
              supabaseStatus?.configured ? 'text-emerald-400' : 'text-amber-400'
            }`}
          />
          <span className={supabaseStatus?.configured ? 'text-emerald-300' : 'text-amber-300'}>
            {supabaseStatus?.configured
              ? 'Supabase Env Ready'
              : 'Supabase Env Missing (Local Fallback Active)'}
          </span>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      {submitBanner && (
        <div
          className={`flex items-start gap-2.5 px-4 py-3 text-sm rounded-lg border ${
            submitBanner.synced
              ? 'bg-emerald-950/35 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-950/35 border-amber-500/30 text-amber-200'
          }`}
        >
          {submitBanner.synced ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          )}
          <span>{submitBanner.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 p-6 rounded-xl bg-[#121A2B] border border-white/[0.08] space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100 pb-2 border-b border-white/[0.06]">
            <ShoppingBag className="w-4 h-4 text-blue-400" />
            Submit New Order
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Customer Name</label>
            <input
              type="text"
              required
              maxLength={120}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Alex Rivera"
              className="w-full px-3.5 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Customer Email</label>
            <input
              type="email"
              required
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="alex@company.com"
              className="w-full px-3.5 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">Plan / Product</label>
              <select
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
              >
                {(catalog.length > 0
                  ? catalog
                  : [{ name: 'EMETH(AI) Executive Concierge', unit_price: 299 }]
                ).map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name} ({formatMoney(item.unit_price)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">Quantity</label>
              <input
                type="number"
                required
                min={1}
                max={1000}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Company / Billing Reference (Optional)
            </label>
            <input
              type="text"
              maxLength={160}
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Northstar Operations Inc."
              className="w-full px-3.5 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Delivery / Setup Notes (Optional)
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Onboarding notes or deployment preferences..."
              className="w-full px-3.5 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">Calculated Total</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-emerald-400">
                {formatMoney(computedTotal)}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Submitting Order...' : 'Submit Order'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-7 space-y-4">
          <div className="p-4 rounded-xl bg-[#121A2B] border border-white/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-300">
                <span className="font-semibold text-slate-100">Supabase Target:</span>{' '}
                <span className="font-mono text-slate-400">
                  {supabaseStatus?.supabase_url || 'Set SUPABASE_URL in Settings → Secrets'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSql((v) => !v)}
                className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                {showSql ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                Supabase Table SQL
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <span>
                Publishable Key:{' '}
                <span className={supabaseStatus?.has_publishable_key ? 'text-emerald-400' : 'text-amber-400'}>
                  {supabaseStatus?.has_publishable_key ? 'Configured' : 'Missing'}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Secret Key:{' '}
                <span className={supabaseStatus?.has_secret_key ? 'text-emerald-400' : 'text-slate-400'}>
                  {supabaseStatus?.has_secret_key ? 'Configured (Admin Sync)' : 'Optional'}
                </span>
              </span>
            </div>

            {showSql && (
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Run once in Supabase SQL Editor if public.orders does not exist yet:</span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-200 bg-[#0B111E] border border-white/[0.08] rounded-md cursor-pointer"
                  >
                    {copiedSql ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy SQL
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3.5 rounded-lg bg-[#0B111E] border border-white/[0.06] font-mono text-[11px] text-slate-300 overflow-x-auto">
                  {SUPABASE_SCHEMA_SQL}
                </pre>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#121A2B] border border-white/[0.08] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Submitted Orders</h2>
              <span className="text-xs text-slate-400 tabular-nums">{orders.length} total</span>
            </div>

            {loading ? (
              <div className="p-5 h-40 animate-pulse" />
            ) : orders.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-400">
                No website orders submitted yet. Use the form on the left to create and sync an order.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                      <th className="py-3 px-4 font-medium">Order</th>
                      <th className="py-3 px-4 font-medium">Customer</th>
                      <th className="py-3 px-4 font-medium">Item</th>
                      <th className="py-3 px-4 font-medium text-right">Total</th>
                      <th className="py-3 px-4 font-medium">Supabase Sync</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-xs">
                    {orders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-white/[0.02]">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-medium text-slate-200">
                            {ord.order_ref}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {new Date(ord.created_at).toLocaleDateString()}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-100">{ord.customer_name}</div>
                          <div className="text-slate-400">{ord.customer_email}</div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-200">
                          <span className="font-mono tabular-nums text-slate-400">
                            {ord.quantity}×
                          </span>{' '}
                          {ord.product_name}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-slate-100">
                          {formatMoney(ord.total_amount)}
                        </td>
                        <td className="py-3.5 px-4">
                          {ord.supabase_synced === 1 ? (
                            <span className="text-emerald-400 font-medium">
                              Synced{ord.supabase_record_id ? ` (#${ord.supabase_record_id})` : ''}
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span
                                className="text-amber-400"
                                title={ord.supabase_error ?? 'Saved locally'}
                              >
                                Local Only
                              </span>
                              <button
                                type="button"
                                disabled={syncingOrderId === ord.id}
                                onClick={() => handleRetrySync(ord.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 bg-[#0B111E] border border-white/[0.1] hover:border-blue-500/50 rounded cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`w-3 h-3 ${syncingOrderId === ord.id ? 'animate-spin' : ''}`}
                                />
                                Sync
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
