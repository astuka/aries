-- Review processing: agents close the loop on Jacob's reviews.
--   processed = an agent made the changes a reviewed image asked for (or confirmed an approval needs nothing) and
--               wrote down what it did in `resolution`. It leaves the Reviewed pile (the agents' to-do list) for a
--               small "Processed" drawer on the desk; Jacob can reopen it (back to reviewed).
--   gold_paid  = gold the desk paid for finishing this review (thrown north). Set once with a conditional update
--               (gold_paid = 0 -> N) so a review never pays twice; undo resets it to 0 and refunds.
-- Additive: new columns, a widened status check and a replaced trigger function. Nothing is dropped.

alter table public.reviews
  add column if not exists processed_at timestamptz,
  add column if not exists processed_by text check (char_length(processed_by) <= 300),
  add column if not exists resolution text check (char_length(resolution) <= 20000),
  add column if not exists gold_paid smallint not null default 0 check (gold_paid between 0 and 100);

alter table public.reviews drop constraint if exists reviews_status_check;
alter table public.reviews add constraint reviews_status_check
  check (status in ('inbox', 'reviewed', 'archived', 'processed'));
-- A processed review always says what was done.
alter table public.reviews add constraint reviews_processed_has_resolution
  check (status <> 'processed' or char_length(btrim(coalesce(resolution, ''))) > 0);

create index if not exists reviews_user_processed on public.reviews (user_id, processed_at desc) where status = 'processed';

create or replace function public.reviews_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
    if new.status is distinct from old.status then
      if new.status in ('reviewed', 'processed') and old.status in ('reviewed', 'processed') then
        new.reviewed_at := old.reviewed_at;          -- processing / reopening keeps the review time
      else
        new.reviewed_at := case when new.status = 'inbox' then null else now() end;
      end if;
      if new.status = 'processed' then
        new.processed_at := now();
      else
        new.processed_at := null;                    -- reopened / back on the table: on the to-do list again
        new.processed_by := null;                    -- (resolution text is kept as the previous attempt)
      end if;
    end if;
  else
    if new.status <> 'inbox' and new.reviewed_at is null then
      new.reviewed_at := now();
    end if;
    if new.status = 'processed' and new.processed_at is null then
      new.processed_at := now();
    end if;
  end if;
  return new;
end $$;
