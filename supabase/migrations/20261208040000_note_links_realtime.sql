-- Live updates for note links, so the app's link chips and badges follow agent edits.
alter publication supabase_realtime add table public.note_links;
