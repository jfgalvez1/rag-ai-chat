-- Manual Mentor — run this once in the Supabase SQL Editor.
-- Dashboard → SQL Editor → New query → paste → Run.

create extension if not exists vector;

create table if not exists public.documents (
  id text primary key,
  filename text not null,
  pages integer,
  created_at timestamptz not null default now()
);

create table if not exists public.chunks (
  id text primary key,
  doc_id text not null references public.documents (id) on delete cascade,
  content text not null,
  page integer,
  embedding vector(768) not null
);

create index if not exists chunks_embedding_idx
  on public.chunks
  using hnsw (embedding vector_cosine_ops);

create index if not exists chunks_doc_id_idx
  on public.chunks (doc_id);

-- Cosine similarity search used by /api/chat
create or replace function public.match_chunks (
  query_embedding vector(768),
  match_count int default 4
)
returns table (
  id text,
  content text,
  page integer,
  filename text,
  similarity float
)
language sql
stable
as $$
  select
    c.id,
    c.content,
    c.page,
    d.filename,
    (1 - (c.embedding <=> query_embedding))::float as similarity
  from public.chunks c
  join public.documents d on d.id = c.doc_id
  order by c.embedding <=> query_embedding
  limit greatest(match_count, 1);
$$;

alter table public.documents enable row level security;
alter table public.chunks enable row level security;

-- API routes use the service role key (bypasses RLS).
-- No anon policies on purpose — the browser never talks to these tables.
grant execute on function public.match_chunks(vector, int) to service_role;

-- Original PDFs for the source viewer. Also created automatically on first upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('manuals', 'manuals', false, 52428800, array['application/pdf']::text[])
on conflict (id) do nothing;

-- App accounts for RBAC. Passwords are bcrypt hashes written by the Next.js
-- seed script / API — never store plaintext. Service role bypasses RLS.
create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  role text not null check (role in ('admin', 'user')),
  created_at timestamptz not null default now()
);

create index if not exists app_users_role_idx on public.app_users (role);

alter table public.app_users enable row level security;

grant all on table public.app_users to service_role;

-- Fixed-window counters shared across Vercel isolates (login + Gemini budget).
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count integer not null default 0
);

alter table public.rate_limits enable row level security;

grant all on table public.rate_limits to service_role;

create or replace function public.consume_rate_limit (
  p_key text,
  p_window_sec int,
  p_max int
)
returns table (
  allowed boolean,
  retry_after_sec integer,
  current_count integer
)
language plpgsql
set search_path = public
as $$
declare
  now_ts timestamptz := clock_timestamp();
  win timestamptz;
  cnt integer;
  elapsed integer;
  retry integer;
begin
  if p_window_sec < 1 or p_max < 1 or p_key is null or length(p_key) = 0 then
    return query select false, p_window_sec, 0;
    return;
  end if;

  win := to_timestamp(
    floor(extract(epoch from now_ts) / p_window_sec) * p_window_sec
  );

  insert into public.rate_limits as rl (key, window_start, count)
  values (p_key, win, 1)
  on conflict (key) do update
    set count = case
      when rl.window_start = excluded.window_start then rl.count + 1
      else 1
    end,
    window_start = excluded.window_start
  returning rl.count into cnt;

  elapsed := floor(extract(epoch from now_ts) - extract(epoch from win))::integer;
  retry := greatest(1, p_window_sec - elapsed);

  if cnt > p_max then
    return query select false, retry, cnt;
  else
    return query select true, 0, cnt;
  end if;
end;
$$;

grant execute on function public.consume_rate_limit(text, int, int) to service_role;

-- Admin-editable Gemini budgets (chat + ingest). Login caps stay in app code.
create table if not exists public.rate_limit_settings (
  id smallint primary key default 1 check (id = 1),
  chat_user_max integer not null default 40
    check (chat_user_max between 10 and 200),
  chat_ip_max integer not null default 60
    check (chat_ip_max between 10 and 300),
  ingest_admin_max integer not null default 6
    check (ingest_admin_max between 1 and 30),
  updated_at timestamptz not null default now()
);

alter table public.rate_limit_settings enable row level security;

grant all on table public.rate_limit_settings to service_role;

insert into public.rate_limit_settings (id)
values (1)
on conflict (id) do nothing;
