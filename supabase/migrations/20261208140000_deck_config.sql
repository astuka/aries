-- Deck view settings per user (synced between iPhone / iPad / desktop).
--   config = {"piles": [{"id": "...", "label": "...", "contexts": ["General", "Observed"], "special": "fun"?}]}
-- A pile is a view-only grouping of todo contexts (merged decks). Todos keep their own context value.
-- Contexts not listed in any pile get a pile of their own. The pile with special = 'fun' costs gold to
-- draw from and pays nothing on completion (contexts merged into it inherit both rules).

create table public.deck_config (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  config jsonb not null default '{"piles": []}'::jsonb
    check (jsonb_typeof(config) = 'object' and pg_column_size(config) < 65536),
  updated_at timestamptz not null default now(),
  last_writer text check (char_length(last_writer) <= 100)
);

create function public.deck_config_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger deck_config_before_write before insert or update on public.deck_config
  for each row execute function public.deck_config_before_write();

alter table public.deck_config enable row level security;
create policy "own rows" on public.deck_config for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter publication supabase_realtime add table public.deck_config;
