-- Rootwire gardens: one row per garden document, owned by the person who saved it.
-- Applied by hand to the self-hosted instance (the browser talks to it through PostgREST).
-- The table is namespaced because that database is shared with other apps.

create table if not exists public.rootwire_gardens (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'My garden',
  doc jsonb not null,
  updated_at bigint not null,
  synced_at timestamptz not null default now()
);

create index if not exists rootwire_gardens_user_idx on public.rootwire_gardens (user_id, updated_at desc);

alter table public.rootwire_gardens enable row level security;

-- one policy for everything: you can only touch your own rows
drop policy if exists rootwire_own on public.rootwire_gardens;
create policy rootwire_own on public.rootwire_gardens for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on public.rootwire_gardens to authenticated;

-- without this default an insert that omits user_id fails the policy's with-check
alter table public.rootwire_gardens alter column user_id set default auth.uid();
