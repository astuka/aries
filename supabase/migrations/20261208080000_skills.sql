-- Skill Tree (2026-12-08): skill nodes, practice/milestone events, extra links and per-user model parameters.
-- XP/level/sharpness are computed from events (supabase/functions/agent/skills-model.ts), never stored.

create table public.skill_tracks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid references public.skill_tracks (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  kind text not null default 'skill' check (kind in ('category', 'skill', 'milestone')),
  hue smallint check (hue between 0 and 360),
  icon text check (char_length(icon) <= 40),
  description text check (char_length(description) <= 4000),
  x real,
  y real,
  framework text check (char_length(framework) <= 40),
  framework_level text check (char_length(framework_level) <= 20),
  unlock_level smallint check (unlock_level between 0 and 200),
  xp_reward integer check (xp_reward between 0 and 1000000),
  decay real not null default 1 check (decay > 0 and decay <= 10),
  sort integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index skill_tracks_user on public.skill_tracks (user_id) where archived_at is null;
create unique index skill_tracks_user_name on public.skill_tracks (user_id, lower(name)) where archived_at is null;

create table public.skill_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  skill_id uuid not null references public.skill_tracks (id) on delete cascade,
  kind text not null default 'practice' check (kind in ('practice', 'milestone', 'assessment', 'adjust')),
  minutes integer check (minutes between 0 and 1440),
  intensity smallint check (intensity between 1 and 4),
  xp integer check (xp between -10000000 and 10000000),
  framework text check (char_length(framework) <= 40),
  framework_level text check (char_length(framework_level) <= 20),
  note text check (char_length(note) <= 4000),
  source text check (char_length(source) <= 120),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index skill_events_user_skill on public.skill_events (user_id, skill_id, occurred_at desc);
create index skill_events_user_time on public.skill_events (user_id, occurred_at desc);

-- Extra connections drawn in edit mode (the parent link is implicit).
create table public.skill_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  a uuid not null references public.skill_tracks (id) on delete cascade,
  b uuid not null references public.skill_tracks (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (a <> b),
  unique (user_id, a, b)
);

-- Editable model parameters (partial SkillParams JSON; missing keys use the defaults in skills-model.ts).
create table public.skill_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  params jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  updated_at timestamptz not null default now()
);

-- A row's parent/skill must belong to the same user (RLS alone would let a user reference someone else's id).
create function public.skill_same_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'skill_tracks' then
    if new.parent_id is not null and not exists (select 1 from public.skill_tracks t where t.id = new.parent_id and t.user_id = new.user_id) then
      raise exception 'parent skill not found';
    end if;
    if tg_op = 'UPDATE' then new.user_id := old.user_id; new.created_at := old.created_at; end if;
    new.updated_at := now();
  elsif tg_table_name = 'skill_events' then
    if not exists (select 1 from public.skill_tracks t where t.id = new.skill_id and t.user_id = new.user_id) then
      raise exception 'skill not found';
    end if;
  elsif tg_table_name = 'skill_links' then
    if (select count(*) from public.skill_tracks t where t.id in (new.a, new.b) and t.user_id = new.user_id) <> 2 then
      raise exception 'skill not found';
    end if;
  end if;
  return new;
end $$;

create trigger skill_tracks_owner before insert or update on public.skill_tracks for each row execute function public.skill_same_owner();
create trigger skill_events_owner before insert or update on public.skill_events for each row execute function public.skill_same_owner();
create trigger skill_links_owner before insert or update on public.skill_links for each row execute function public.skill_same_owner();

alter table public.skill_tracks enable row level security;
alter table public.skill_events enable row level security;
alter table public.skill_links enable row level security;
alter table public.skill_settings enable row level security;
create policy "own rows" on public.skill_tracks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.skill_events for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.skill_links for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.skill_settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

alter publication supabase_realtime add table public.skill_tracks, public.skill_events;
