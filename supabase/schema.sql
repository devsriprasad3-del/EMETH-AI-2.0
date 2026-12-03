-- EMETH(AI) Complete Persistent Schema for Supabase (PostgreSQL)
-- Run this in your Supabase Dashboard -> SQL Editor -> New Query
-- Stores all EMETH(AI) tables: settings, wallet, bills, emails, calendar, reminders,
-- approval tasks, weekly plans, notes, chat history, immutable audit log, and orders.

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_config (
  local_id integer primary key,
  starting_balance numeric(12, 2) not null,
  currency text not null default 'USD',
  updated_at timestamptz not null default now()
);

create table if not exists public.bills (
  local_id integer primary key,
  vendor text not null,
  category text not null,
  invoice_ref text not null,
  amount numeric(12, 2) not null,
  due_date text not null,
  status text not null check (status in ('unpaid', 'paid')),
  paid_at timestamptz
);

create table if not exists public.emails (
  local_id integer primary key,
  sender text not null,
  sender_email text not null,
  subject text not null,
  body text not null,
  received_at timestamptz not null,
  folder text not null default 'inbox' check (folder in ('inbox', 'sent')),
  triaged boolean not null default false,
  triage_category text,
  triage_summary text,
  risk_flag text not null default 'none',
  blocked boolean not null default false
);

create table if not exists public.calendar_events (
  local_id integer primary key,
  title text not null,
  event_date text not null,
  event_time text not null,
  duration_mins integer not null default 30,
  location text,
  notes text,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists public.reminders (
  local_id integer primary key,
  title text not null,
  due_date text not null,
  category text not null default 'general',
  status text not null default 'active' check (status in ('active', 'completed')),
  source_email_id integer,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  local_id integer primary key,
  action_type text not null,
  summary text not null,
  risk_level text not null,
  origin text not null,
  payload_json text not null,
  status text not null,
  result_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.weekly_plans (
  local_id integer primary key,
  week_label text not null,
  generated_by text not null,
  executive_summary text not null,
  plan_json text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.notes (
  local_id integer primary key,
  title text not null,
  category text not null,
  content text not null,
  related_task_id integer,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  local_id integer primary key,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  agent_state text,
  pending_task_ids_json text,
  tool_trace_json text,
  llm_provider text,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  local_id integer primary key,
  event_type text not null,
  actor text not null,
  entity_type text,
  entity_id integer,
  summary text not null,
  details_json text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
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

-- Enable Row Level Security on every table
alter table public.app_settings enable row level security;
alter table public.wallet_config enable row level security;
alter table public.bills enable row level security;
alter table public.emails enable row level security;
alter table public.calendar_events enable row level security;
alter table public.reminders enable row level security;
alter table public.tasks enable row level security;
alter table public.weekly_plans enable row level security;
alter table public.notes enable row level security;
alter table public.chat_messages enable row level security;
alter table public.audit_log enable row level security;
alter table public.orders enable row level security;

-- Private workspace tables above have no public anon policy:
-- only the server using SUPABASE_SECRET_KEY can read/write them.
-- Website order form allows insert-only submissions via publishable key:
drop policy if exists "Allow website order inserts" on public.orders;
create policy "Allow website order inserts"
  on public.orders
  for insert
  to anon, authenticated
  with check (true);
