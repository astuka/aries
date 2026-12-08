-- Public bridge: Aries -> jacob-robinson.com (and any other site a user owns).
-- Stealth by default: nothing is exposed until a user BOTH enables a feed (public_feeds.enabled)
-- AND marks individual notes visibility = 'public'. Only safe fields ever leave the database:
-- slug, title, body, kind, tags, updated_at. Never ids, user ids, links, sources or revisions.

create table public.public_feeds (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- URL segment: /functions/v1/public-feed/<handle>/notes
  handle text not null unique check (handle ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  enabled boolean not null default false,
  -- Optional per-site shared secret: sha256 hex of the token the site sends as `x-feed-token`.
  token_hash text check (token_hash ~ '^[0-9a-f]{64}$'),
  -- The site this feed feeds (its sitemap.xml is what Aries reads back to know what is live).
  site_url text check (site_url ~ '^https?://[^\s/]+(/.*)?$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.public_feeds enable row level security;
create policy "own rows" on public.public_feeds for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Fast lookup of a user's public notes.
create index notes_public on public.notes (user_id, updated_at) where visibility = 'public' and archived_at is null and slug is not null;

-- The ONLY read path for the public feed. Returns nothing unless the feed exists, is enabled and the
-- token (when the feed has one) matches. Called by the public-feed edge function with the service role.
create function public.public_feed_notes(
  p_handle text, p_token_hash text default null, p_since timestamptz default null,
  p_slug text default null, p_limit integer default 100
) returns table (slug text, title text, body text, kind text, tags text[], updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.slug, n.title, n.body, n.kind, n.tags, n.updated_at
  from public.public_feeds f
  join public.notes n on n.user_id = f.user_id
  where f.handle = lower(p_handle)
    and f.enabled
    and (f.token_hash is null or f.token_hash = p_token_hash)
    and n.visibility = 'public'
    and n.archived_at is null
    and n.slug is not null
    and (p_since is null or n.updated_at > p_since)
    and (p_slug is null or n.slug = lower(p_slug))
  order by n.updated_at asc, n.slug asc
  limit least(greatest(coalesce(p_limit, 100), 1), 200)
$$;

revoke execute on function public.public_feed_notes(text, text, timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.public_feed_notes(text, text, timestamptz, text, integer) to service_role;
