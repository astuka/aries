-- Reviews: images Jacob marks up on the review desk (replaces the Google Drive "Reviews" folder).
--   inbox    = on the stack to the east (waiting for him)
--   reviewed = thrown north. No annotations and no note = approved (same rule as Drive).
--   archived = thrown west (Drive ".Archive": covered by another comment, archived on purpose, not approved).
-- Images live in the PRIVATE storage bucket "reviews" under '<user_id>/...'. Rows are never deleted by agents.

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  batch text check (char_length(batch) <= 200),
  source text check (char_length(source) <= 300),
  image_path text not null check (char_length(image_path) <= 500),
  mime text not null default 'image/png' check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  width integer check (width > 0 and width <= 30000),
  height integer check (height > 0 and height <= 30000),
  status text not null default 'inbox' check (status in ('inbox', 'reviewed', 'archived')),
  verdict text check (char_length(verdict) <= 20000),
  annotations jsonb not null default '[]'::jsonb check (jsonb_typeof(annotations) = 'array'),
  annotated_path text check (char_length(annotated_path) <= 500),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  -- Files must sit in the owner's own folder of the bucket.
  constraint reviews_image_in_own_folder check (image_path like user_id::text || '/%'),
  constraint reviews_annotated_in_own_folder check (annotated_path is null or annotated_path like user_id::text || '/%')
);

create index reviews_user_status on public.reviews (user_id, status, created_at);
create index reviews_user_batch on public.reviews (user_id, batch) where batch is not null;

create function public.reviews_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
    if new.status is distinct from old.status then
      new.reviewed_at := case when new.status = 'inbox' then null else now() end;
    end if;
  elsif new.status <> 'inbox' and new.reviewed_at is null then
    new.reviewed_at := now();
  end if;
  return new;
end $$;

create trigger reviews_before_write before insert or update on public.reviews
  for each row execute function public.reviews_before_write();

alter table public.reviews enable row level security;
create policy "own rows" on public.reviews for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Private bucket; 25 MB cap; raster images only (no SVG: it can carry scripts).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reviews', 'reviews', false, 26214400, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "reviews: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'reviews' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "reviews: own folder insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'reviews' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "reviews: own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'reviews' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'reviews' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "reviews: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'reviews' and (storage.foldername(name))[1] = (select auth.uid())::text);

alter publication supabase_realtime add table public.reviews;
