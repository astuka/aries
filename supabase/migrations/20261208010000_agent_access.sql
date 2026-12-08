-- Agent access: personal access tokens for CLIs, scripts and MCP clients.
-- Only a SHA-256 hash of each token is stored. The app creates and revokes
-- tokens under RLS; the `agent` edge function looks hashes up with the
-- service role and then acts strictly on that token's owner.

create table public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix text not null check (char_length(token_prefix) <= 16),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index on public.agent_tokens (user_id);

alter table public.agent_tokens enable row level security;

create policy "own tokens: read" on public.agent_tokens for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own tokens: create" on public.agent_tokens for insert to authenticated
  with check (user_id = (select auth.uid()));
-- Owners may only revoke (set revoked_at); hashes and names are immutable.
create policy "own tokens: revoke" on public.agent_tokens for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own tokens: delete" on public.agent_tokens for delete to authenticated
  using (user_id = (select auth.uid()));

revoke update on public.agent_tokens from authenticated;
grant update (revoked_at) on public.agent_tokens to authenticated;

-- Live updates so the open app picks up changes agents make.
alter publication supabase_realtime add table public.skill_tree, public.todos, public.inbox, public.user_profile;

-- Every write to the skill tree bumps updated_at, which agents use for
-- optimistic concurrency (compare-and-swap) against the open app.
create function public.touch_skill_tree() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger skill_tree_touch before update on public.skill_tree
  for each row execute function public.touch_skill_tree();

-- Who made the latest write ("app:<tab id>" or "agent:<token name>"), so the
-- open app can ignore realtime echoes of its own saves.
alter table public.skill_tree add column last_writer text;
