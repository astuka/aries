-- Redesign foundation (2026-12-08).
-- Repeatable todos: recurrence = 'repeatable' means "do it as often as you like" (fun cards, habits).
-- Completing one never closes it: times_completed goes up and completed_at records the last time.
alter table public.todos add column if not exists times_completed integer not null default 0;
comment on column public.todos.times_completed is 'How many times a repeatable todo (recurrence=repeatable) has been done.';
