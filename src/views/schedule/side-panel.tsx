// Right-hand rail: the Overdue scroll (dated, past, not done) and the Unscheduled drawer (undated
// todos, i.e. the Deck's cards). Drag from either onto the calendar; drop a dated token on the
// drawer to take its date away again.
import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { differenceInCalendarDays, format, startOfDay } from 'date-fns';
import { hasDueTime } from '@/lib/recurrence';
import { AlertTriangle, ChevronRight, Inbox, Search } from 'lucide-react';
import type { Todo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { EventToken } from './token';
import { useDrag } from './drag';

const PRI: Record<string, number> = { high: 0, medium: 1, low: 2 };
const lateLabel = (d: Date, today: Date) => {
  const days = differenceInCalendarDays(today, d);
  return days > 0 ? `${days}d late` : `late since ${format(d, 'h:mm a')}`;
};

export function SidePanel({ todos, open, onToggle, onOpen }: {
  todos: Todo[]; open: boolean; onToggle: () => void; onOpen: (todo: Todo, rect: DOMRect) => void;
}) {
  const { target, drag } = useDrag();
  const [q, setQ] = useState('');
  const today = startOfDay(new Date());
  // Past days, plus today's timed todos whose time has gone by (the app moves past-day todos to
  // today on load, so "late today" is where most overdue work actually sits).
  const now = new Date();
  const overdue = useMemo(() => todos
    .filter((t) => !t.completed && t.dueDate && (new Date(t.dueDate) < today || (hasDueTime(t.dueDate) && new Date(t.dueDate) < now)))
    .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime()), [todos, today.getTime(), Math.floor(now.getTime() / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const loose = useMemo(() => todos
    .filter((t) => !t.completed && !t.dueDate && (!q || t.title.toLowerCase().includes(q.toLowerCase()) || (t.context ?? '').toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (PRI[a.priority ?? ''] ?? 3) - (PRI[b.priority ?? ''] ?? 3) || a.title.localeCompare(b.title)), [todos, q]);

  if (!open) {
    return (
      <button onClick={onToggle} className="sched-rail-closed flex w-9 shrink-0 flex-col items-center gap-3 py-3" title="Show Overdue and Unscheduled (U)">
        <Inbox className="h-4 w-4" />
        {overdue.length > 0 && <span className="sched-badge">{overdue.length}</span>}
        <span className="font-display text-[12px] tracking-widest [writing-mode:vertical-rl]">Unscheduled · {loose.length}</span>
      </button>
    );
  }

  return (
    <aside className="flex w-[264px] shrink-0 flex-col gap-3" data-testid="side-panel">
      {overdue.length > 0 && (
        <section className="sched-scroll flex max-h-[38%] min-h-0 flex-col">
          <header className="flex items-center gap-1.5 px-3 pt-2.5 pb-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-[hsl(4_60%_42%)]" />
            <h3 className="font-display text-[15px]">Overdue</h3>
            <span className="ml-auto text-[11px] opacity-70">{overdue.length}</span>
          </header>
          <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-2.5 pb-2.5" data-testid="overdue-list">
            {overdue.map((t) => (
              <div key={t.id} className="flex flex-col gap-0.5">
                <EventToken todo={t} variant="card" source="overdue" onOpen={onOpen} />
                <span className="pl-1 text-[10.5px] text-[hsl(4_55%_38%)]">{lateLabel(new Date(t.dueDate!), today)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <section
        data-drop="unscheduled"
        data-testid="unscheduled"
        className={cn('sched-drawer flex min-h-0 flex-1 flex-col', target?.kind === 'unscheduled' && 'sched-drawer-hot', drag && drag.source !== 'drawer' && 'sched-drawer-armed')}
      >
        <header className="flex items-center gap-1.5 px-3 pt-2.5 pb-1">
          <Inbox className="h-3.5 w-3.5 opacity-80" />
          <h3 className="font-display text-[15px]">Unscheduled</h3>
          <span className="ml-auto text-[11px] opacity-70">{loose.length}</span>
          <button onClick={onToggle} className="rounded p-0.5 opacity-60 hover:opacity-100" title="Hide (U)"><ChevronRight className="h-4 w-4" /></button>
        </header>
        <p className="px-3 text-[11px] leading-snug opacity-65">Undated cards from the Deck. Drag one onto a day or an hour to give it a date.</p>
        <label className="mx-2.5 mt-1.5 flex items-center gap-1.5 rounded-md border border-[hsl(var(--paper-edge))] bg-[hsl(var(--paper)/0.6)] px-2 py-1">
          <Search className="h-3.5 w-3.5 opacity-50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-[hsl(var(--paper-ink)/0.45)]" />
        </label>
        <div className="mt-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 pb-2.5" data-testid="unscheduled-list">
          <AnimatePresence initial={false}>
            {loose.map((t) => (
              <motion.div key={t.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9 }}>
                <EventToken todo={t} variant="card" source="drawer" onOpen={onOpen} />
              </motion.div>
            ))}
          </AnimatePresence>
          {loose.length === 0 && <div className="sched-empty mt-4 text-center text-[12px]">{q ? 'No match' : 'Every card has a date'}</div>}
          {drag && drag.source !== 'drawer' && <div className="sched-drop-hint mt-1 text-center text-[12px]">Drop here to remove the date</div>}
        </div>
      </section>
    </aside>
  );
}
