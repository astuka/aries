-- Library: a sixth note kind, 'fiction' (Jacob's manuscripts; the top shelf of the bookcase).
-- Additive: widens the kind check; existing rows and search_notes (p_kind is free text) are unaffected.

alter table public.notes drop constraint if exists notes_kind_check;
alter table public.notes add constraint notes_kind_check
  check (kind in ('note', 'doc', 'reference', 'skill', 'log', 'fiction'));
