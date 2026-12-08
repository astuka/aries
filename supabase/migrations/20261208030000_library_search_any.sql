-- Search: also match notes/todos containing ANY of the words (ranked below ALL-word matches),
-- so one misspelt word in a multi-word query no longer returns nothing.

create or replace function public.search_notes(
  q text default '', p_kind text default null, p_tags text[] default null,
  p_include_archived boolean default false, p_limit integer default 20, p_user_id uuid default null
) returns table (
  id uuid, slug text, title text, kind text, tags text[], context text, visibility text, pinned boolean,
  archived boolean, updated_at timestamptz, version integer, snippet text, rank real
)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (select coalesce(auth.uid(), case when auth.role() = 'service_role' then p_user_id end) as uid),
  query as (select nullif(trim(coalesce(q, '')), '') as raw, websearch_to_tsquery('english', coalesce(q, '')) as tsq,
                    to_tsquery('english', coalesce(nullif(regexp_replace(websearch_to_tsquery('english', coalesce(q, ''))::text, ' & (?!!)', ' | ', 'g'), ''), '')) as tsq_any)
  select n.id, n.slug, n.title, n.kind, n.tags, n.context, n.visibility, n.pinned, n.archived_at is not null,
         n.updated_at, n.version,
         case when query.raw is null then left(regexp_replace(n.body, '\s+', ' ', 'g'), 200)
              else ts_headline('english', n.body, query.tsq, 'MaxFragments=2,MaxWords=25,MinWords=8,StartSel=**,StopSel=**') end,
         (case when query.raw is null then 0 else ts_rank_cd(n.search, query.tsq) + 0.3 * ts_rank_cd(n.search, query.tsq_any) + word_similarity(query.raw, n.title) end)::real
  from public.notes n, me, query
  where n.user_id = me.uid
    and (p_include_archived or n.archived_at is null)
    and (p_kind is null or n.kind = p_kind)
    and (p_tags is null or n.tags @> p_tags)
    and (query.raw is null or n.search @@ query.tsq or n.search @@ query.tsq_any or query.raw <% n.title or n.slug = lower(query.raw))
  order by n.pinned desc, 13 desc, n.updated_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

-- Same idea for todos (no stored tsvector: todo lists are small).
create or replace function public.search_todos(
  q text, p_include_completed boolean default false, p_limit integer default 20, p_user_id uuid default null
) returns table (id text, title text, description text, due_date text, context text, completed integer, rank real)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (select coalesce(auth.uid(), case when auth.role() = 'service_role' then p_user_id end) as uid),
  query as (select websearch_to_tsquery('english', coalesce(q, '')) as tsq, trim(coalesce(q, '')) as raw,
                    to_tsquery('english', coalesce(nullif(regexp_replace(websearch_to_tsquery('english', coalesce(q, ''))::text, ' & (?!!)', ' | ', 'g'), ''), '')) as tsq_any),
  docs as (select t.*, to_tsvector('english', t.title || ' ' || coalesce(t.description, '') || ' ' || coalesce(t.context, '')) as doc from public.todos t)
  select t.id, t.title, t.description, t.due_date, t.context, t.completed,
         (ts_rank_cd(t.doc, query.tsq) + 0.3 * ts_rank_cd(t.doc, query.tsq_any) + word_similarity(query.raw, t.title))::real
  from docs t, me, query
  where t.user_id = me.uid
    and (p_include_completed or t.completed = 0)
    and (t.doc @@ query.tsq or t.doc @@ query.tsq_any or (query.raw <> '' and query.raw <% t.title))
  order by 7 desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

