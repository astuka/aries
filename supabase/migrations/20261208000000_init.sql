-- Aries initial schema.
-- Mirrors the desktop (SQLite) schema so the same React data layer works,
-- with every row owned by a Supabase Auth user and protected by RLS.
-- Booleans stay as 0/1 integers and timestamps as ISO text, exactly like the
-- desktop build, so the hooks' row <-> model mappers work unchanged.

create table public.user_profile (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'Adventurer',
  email text not null default '',
  avatar_url text not null default '',
  gold_count double precision not null default 0,
  health double precision not null default 100,
  general_context_order integer,
  damage_taken double precision not null default 0,
  daily_potion_purchases integer not null default 0,
  last_potion_reset_date text
);

create table public.todos (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  difficulty text,
  priority text,
  skill text,
  skill_id text,
  context text,
  context_id text,
  previous_context text,
  quest_id text,
  completed integer not null default 0,
  atomic_completed integer not null default 0,
  due_date text,
  recurrence text default 'none',
  url text,
  description text,
  created_at text,
  delayed_at text,
  urgent integer not null default 0,
  current_streak integer not null default 0,
  last_streak_update text
);

create table public.habits (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  description text not null,
  difficulty text not null default 'medium',
  skill text,
  skill_id text,
  last_completed_at text
);

create table public.break_activities (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  description text not null,
  time text not null,
  cost double precision not null,
  url text
);

create table public.contexts (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  "order" integer
);

create table public.activity_logs (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type text not null,
  action text not null,
  timestamp text not null,
  gold_change double precision not null default 0,
  xp_change double precision not null default 0,
  skill_id text,
  difficulty text,
  metadata text
);

create table public.daily_questions (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question text not null,
  created_at text not null
);

create table public.daily_notes (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question text not null,
  answer text not null,
  date text not null,
  timestamp text not null
);

create table public.life_compass (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  summary text not null,
  created_at text not null,
  notes_count integer not null default 0
);

create table public.inbox (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  url text,
  node_category text,
  created_at text not null
);

create table public.skill_tree (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{"nodes":{},"edges":{},"textBoxes":{},"resetCount":0}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.skill_tree_snapshots (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reset_count integer not null,
  timestamp text not null,
  data jsonb not null,
  health double precision,
  node_count integer,
  edge_count integer
);

-- Indexes for the per-user lookups every query does.
create index on public.todos (user_id);
create index on public.habits (user_id);
create index on public.break_activities (user_id);
create index on public.contexts (user_id);
create index on public.activity_logs (user_id, timestamp);
create index on public.daily_questions (user_id);
create index on public.daily_notes (user_id, date);
create index on public.life_compass (user_id);
create index on public.inbox (user_id);
create index on public.skill_tree_snapshots (user_id, timestamp desc);

-- Row level security: a user only ever sees and writes their own rows.
do $$
declare t text;
begin
  foreach t in array array[
    'user_profile','todos','habits','break_activities','contexts','activity_logs',
    'daily_questions','daily_notes','life_compass','inbox','skill_tree','skill_tree_snapshots'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- New sign-ups get their profile and empty skill tree automatically.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_profile (user_id, email) values (new.id, coalesce(new.email, ''))
    on conflict do nothing;
  insert into public.skill_tree (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Atomic counter bump used for gold, health, damage and potion purchases.
create function public.increment_profile_field(field text, amount double precision)
returns double precision
language plpgsql security invoker set search_path = '' as $$
declare result double precision;
begin
  if field not in ('gold_count', 'health', 'damage_taken', 'daily_potion_purchases') then
    raise exception 'field % cannot be incremented', field;
  end if;
  execute format(
    'update public.user_profile set %I = %I + $1 where user_id = (select auth.uid()) returning %I',
    field, field, field)
    into result using amount;
  return result;
end $$;

revoke execute on function public.increment_profile_field(text, double precision) from public, anon;
grant execute on function public.increment_profile_field(text, double precision) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
