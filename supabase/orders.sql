-- EMETH(AI) Website Order Form schema for Supabase
-- Run this in your Supabase Dashboard -> SQL Editor -> New Query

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

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_customer_email_idx on public.orders (customer_email);

alter table public.orders enable row level security;

-- Insert-only policy for website order submissions when using the publishable key.
-- Keeps existing customer orders private (no public SELECT access).
drop policy if exists "Allow website order inserts" on public.orders;
create policy "Allow website order inserts"
  on public.orders
  for insert
  to anon, authenticated
  with check (true);
