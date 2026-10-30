-- Run once in Supabase (SQL Editor) for the SEVENS player registry.
create table if not exists public.players (
  id          text primary key,
  nickname    text not null,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  names       jsonb not null default '[]'::jsonb,
  lang        text not null default ''
);
-- Only the server (service role key, in Vercel env) may read or write; the public anon key gets nothing.
alter table public.players enable row level security;
