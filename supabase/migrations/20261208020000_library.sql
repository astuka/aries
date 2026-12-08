-- Library: notes with revisions, links and ranked full-text search.
-- One table; `kind` decides the shelf. Agents and the app share the same search functions.

create extension if not exists pg_trgm with schema extensions;

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  body text not null default '' check (char_length(body) <= 200000),
  slug text check (slug ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
  kind text not null default 'note' check (kind in ('note', 'doc', 'reference', 'skill', 'log')),
  tags text[] not null default '{}',
  context text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  source text,
  pinned boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  version integer not null default 1,
  search tsvector
);

create unique index notes_user_slug on public.notes (user_id, slug) where slug is not null;
create index notes_user_updated on public.notes (user_id, updated_at desc);
create index notes_search on public.notes using gin (search);
create index notes_title_trgm on public.notes using gin (title extensions.gin_trgm_ops);
create index notes_tags on public.notes using gin (tags);

create table public.note_revisions (
  id bigint generated always as identity primary key,
  note_id uuid not null references public.notes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null,
  title text not null,
  body text not null,
  tags text[] not null default '{}',
  edited_by text,
  edited_at timestamptz not null
);
create index on public.note_revisions (note_id, version desc);

create table public.note_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id uuid not null references public.notes (id) on delete cascade,
  target_type text not null check (target_type in ('todo', 'node', 'note', 'url')),
  target_id text not null check (char_length(target_id) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique (note_id, target_type, target_id)
);
create index on public.note_links (user_id, target_type, target_id);

-- Keep search, version, timestamps and history up to date on every write.
create function public.notes_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.search :=
    setweight(to_tsvector('english', coalesce(new.title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(array_to_string(new.tags, ' '), '') || ' ' || replace(coalesce(new.slug, ''), '-', ' ')), 'B') ||
    setweight(to_tsvector('english', coalesce(new.body, '')), 'C');
  if tg_op = 'UPDATE' then
    if new.title is distinct from old.title or new.body is distinct from old.body or new.tags is distinct from old.tags then
      insert into public.note_revisions (note_id, user_id, version, title, body, tags, edited_by, edited_at)
        values (old.id, old.user_id, old.version, old.title, old.body, old.tags, old.updated_by, old.updated_at);
      new.version := old.version + 1;
    else
      new.version := old.version;
    end if;
    new.updated_at := now();
    new.created_at := old.created_at;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;

create trigger notes_before_write before insert or update on public.notes
  for each row execute function public.notes_before_write();

alter table public.notes enable row level security;
alter table public.note_links enable row level security;
alter table public.note_revisions enable row level security;
create policy "own rows" on public.notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.note_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- History is written only by the trigger; owners may read it.
create policy "own rows: read" on public.note_revisions for select to authenticated
  using (user_id = (select auth.uid()));

-- Ranked search. Signed-in callers always search their own notes (auth.uid());
-- p_user_id is only honoured for the service role (the agent edge function).
create function public.search_notes(
  q text default '', p_kind text default null, p_tags text[] default null,
  p_include_archived boolean default false, p_limit integer default 20, p_user_id uuid default null
) returns table (
  id uuid, slug text, title text, kind text, tags text[], context text, visibility text, pinned boolean,
  archived boolean, updated_at timestamptz, version integer, snippet text, rank real
)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (select coalesce(auth.uid(), case when auth.role() = 'service_role' then p_user_id end) as uid),
  query as (select nullif(trim(coalesce(q, '')), '') as raw, websearch_to_tsquery('english', coalesce(q, '')) as tsq)
  select n.id, n.slug, n.title, n.kind, n.tags, n.context, n.visibility, n.pinned, n.archived_at is not null,
         n.updated_at, n.version,
         case when query.raw is null then left(regexp_replace(n.body, '\s+', ' ', 'g'), 200)
              else ts_headline('english', n.body, query.tsq, 'MaxFragments=2,MaxWords=25,MinWords=8,StartSel=**,StopSel=**') end,
         (case when query.raw is null then 0 else ts_rank_cd(n.search, query.tsq) + word_similarity(query.raw, n.title) end)::real
  from public.notes n, me, query
  where n.user_id = me.uid
    and (p_include_archived or n.archived_at is null)
    and (p_kind is null or n.kind = p_kind)
    and (p_tags is null or n.tags @> p_tags)
    and (query.raw is null or n.search @@ query.tsq or query.raw <% n.title or n.slug = lower(query.raw))
  order by n.pinned desc, 13 desc, n.updated_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

-- Same idea for todos (no stored tsvector: todo lists are small).
create function public.search_todos(
  q text, p_include_completed boolean default false, p_limit integer default 20, p_user_id uuid default null
) returns table (id text, title text, description text, due_date text, context text, completed integer, rank real)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (select coalesce(auth.uid(), case when auth.role() = 'service_role' then p_user_id end) as uid),
  query as (select websearch_to_tsquery('english', coalesce(q, '')) as tsq, trim(coalesce(q, '')) as raw)
  select t.id, t.title, t.description, t.due_date, t.context, t.completed,
         (ts_rank_cd(to_tsvector('english', t.title || ' ' || coalesce(t.description, '') || ' ' || coalesce(t.context, '')), query.tsq)
           + word_similarity(query.raw, t.title))::real
  from public.todos t, me, query
  where t.user_id = me.uid
    and (p_include_completed or t.completed = 0)
    and (to_tsvector('english', t.title || ' ' || coalesce(t.description, '') || ' ' || coalesce(t.context, '')) @@ query.tsq
         or (query.raw <> '' and query.raw <% t.title))
  order by 7 desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

revoke execute on function public.search_notes(text, text, text[], boolean, integer, uuid) from public, anon;
revoke execute on function public.search_todos(text, boolean, integer, uuid) from public, anon;
grant execute on function public.search_notes(text, text, text[], boolean, integer, uuid) to authenticated, service_role;
grant execute on function public.search_todos(text, boolean, integer, uuid) to authenticated, service_role;
revoke execute on function public.notes_before_write() from public, anon, authenticated;

alter publication supabase_realtime add table public.notes;
