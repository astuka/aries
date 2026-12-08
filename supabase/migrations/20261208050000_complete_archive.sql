-- Agents can complete and archive (2026-12-08, Jacob): both are undoable.
-- Todos: archived_at hides a todo from the app without deleting it; completed_at / prev_due_date make
-- completion undoable (prev_due_date = the due date a recurring todo had before completion moved it on).
alter table public.todos add column archived_at text;
alter table public.todos add column completed_at text;
alter table public.todos add column prev_due_date text;
create index todos_user_archived on public.todos (user_id) where archived_at is null;

-- Skill-tree nodes removed by "archive": the node and its edges are kept here and can be restored.
create table public.skill_tree_archive (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  node_id text not null,
  label text not null,
  node jsonb not null,
  edges jsonb not null default '[]'::jsonb,
  archived_by text,
  archived_at timestamptz not null default now(),
  restored_at timestamptz
);
create index on public.skill_tree_archive (user_id, archived_at desc);
alter table public.skill_tree_archive enable row level security;
create policy "own rows" on public.skill_tree_archive for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- search_todos skips archived todos.
create or replace function public.search_todos(
  q text, p_include_completed boolean default false, p_limit integer default 20, p_user_id uuid default null
) returns table (id text, title text, description text, due_date text, context text, completed integer, rank real)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (select coalesce(auth.uid(), case when auth.role() = 'service_role' then p_user_id end) as uid),
  query as (select websearch_to_tsquery('english', coalesce(q, '')) as tsq, trim(coalesce(q, '')) as raw,
                    to_tsquery('english', coalesce(nullif(regexp_replace(websearch_to_tsquery('english', coalesce(q, ''))::text, ' & (?!!)', ' | ', 'g'), ''), '')) as tsq_any),
  docs as (select t.*, to_tsvector('english', t.title || ' ' || coalesce(t.description, '') || ' ' || coalesce(t.context, '')) as doc
           from public.todos t where t.archived_at is null)
  select t.id, t.title, t.description, t.due_date, t.context, t.completed,
         (ts_rank_cd(t.doc, query.tsq) + 0.3 * ts_rank_cd(t.doc, query.tsq_any) + word_similarity(query.raw, t.title))::real
  from docs t, me, query
  where t.user_id = me.uid
    and (p_include_completed or t.completed = 0)
    and (t.doc @@ query.tsq or t.doc @@ query.tsq_any or (query.raw <> '' and query.raw <% t.title))
  order by 7 desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;
