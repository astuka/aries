// Right-hand rail: the Overdue scroll (dated, past, not done) and the Unscheduled drawer (undated
// todos, i.e. the Deck's cards). Drag from either onto the calendar; drop a dated token on the
// drawer to take its date away again. On narrow screens (iPad portrait, phones) the same content is
// a bottom sheet: it ducks down to a drop strip while a token is lifted, so the calendar stays reachable.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { differenceInCalendarDays, format, startOfDay } from 'date-fns';
import { hasDueTime, isRecurring } from '@/lib/recurrence';
import { AlertTriangle, ChevronRight, Inbox, Plus, Search, X } from 'lucide-react';
import { useTodos } from '@/hooks/use-todos';
import type { Todo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { EventToken } from './token';
import { useDrag } from './drag';

const PRI: Record<string, number> = { high: 0, medium: 1, low: 2 };
const lateLabel = (d: Date, today: Date) => {
  const days = differenceInCalendarDays(today, d);
  return days > 0 ? `${days}d late` : `late since ${format(d, 'h:mm a')}`;
};

export function SidePanel({ todos, open, sheet = false, onToggle, onClose, onOpen }: {
  todos: Todo[]; open: boolean; sheet?: boolean; onToggle: () => void; onClose: () => void; onOpen: (todo: Todo, rect: DOMRect) => void;
}) {
  const { target, drag, settled } = useDrag();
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

  // Sheet: a card dragged out of it and placed on the calendar closes the sheet, so you see where it landed.
  const prevDrag = useRef(drag);
  useEffect(() => {
    const p = prevDrag.current;
    prevDrag.current = drag;
    if (sheet && open && p && !drag && p.source !== 'grid' && settled === p.todo.id) onClose();
  }, [drag, settled, sheet, open, onClose]);

  const overdueSection = overdue.length > 0 && (
    <section className={cn('sched-scroll flex min-h-0 flex-col', sheet ? 'shrink-0' : 'max-h-[38%]')}>
      <header className="flex items-center gap-1.5 px-3 pt-2.5 pb-1.5">
        <AlertTriangle className="h-3.5 w-3.5 text-[hsl(4_60%_42%)]" />
        <h3 className="font-display text-[15px]">Overdue</h3>
        <span className="ml-auto text-[11px] opacity-70">{overdue.length}</span>
      </header>
      <div className={cn('flex min-h-0 flex-col gap-1.5 px-2.5 pb-2.5', !sheet && 'overflow-y-auto')} data-testid="overdue-list">
        {overdue.map((t) => (
          <div key={t.id} className="flex flex-col gap-0.5">
            <EventToken todo={t} variant="card" source="overdue" onOpen={onOpen} />
            <span className="pl-1 text-[10.5px] text-[hsl(4_55%_38%)]">{lateLabel(new Date(t.dueDate!), today)}</span>
          </div>
        ))}
      </div>
    </section>
  );

  const list = (
    <>
      <QuickAdd />
      <p className="px-3 text-[11px] leading-snug opacity-65">
        {sheet ? 'Undated cards from the Deck. Hold one, then drag it onto a day or an hour.' : 'Undated cards from the Deck. Drag one onto a day or an hour to give it a date.'}
      </p>
      <label className="sched-filter mx-2.5 mt-1.5 flex items-center gap-1.5 rounded-md border border-[hsl(var(--paper-edge))] bg-[hsl(var(--paper)/0.6)] px-2 py-1">
        <Search className="h-3.5 w-3.5 opacity-50" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" aria-label="Filter unscheduled" className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-[hsl(var(--paper-ink)/0.45)]" />
      </label>
      <div className={cn('mt-2 flex min-h-0 flex-col gap-1.5 px-2.5 pb-2.5', !sheet && 'flex-1 overflow-y-auto')} data-testid="unscheduled-list">
        <AnimatePresence initial={false}>
          {loose.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9 }}>
              <EventToken todo={t} variant="card" source="drawer" onOpen={onOpen} />
            </motion.div>
          ))}
        </AnimatePresence>
        {loose.length === 0 && <div className="sched-empty mt-4 text-center text-[12px]">{q ? 'No match' : 'Every card has a date'}</div>}
        {drag && drag.source !== 'drawer' && !sheet && <div className="sched-drop-hint mt-1 text-center text-[12px]">Drop here to remove the date</div>}
      </div>
    </>
  );

  if (sheet) {
    const hot = target?.kind === 'unscheduled';
    const canUndate = !!drag && !!drag.todo.dueDate && !isRecurring(drag.todo.recurrence);
    // Closed sheet + a dated token lifted from the calendar: a drop strip rises from the bottom edge.
    const strip = !open && !!drag && drag.source === 'grid' && canUndate;
    const collapsed = open && !!drag;
    return createPortal(
      <div data-view="schedule" className="sched-root-vars">
        {open && !drag && <div className="sched-sheet-scrim fixed inset-0 z-[60]" onClick={onClose} aria-hidden />}
        {open && (
          <aside
            data-drop="unscheduled"
            data-testid="unscheduled"
            role="dialog"
            aria-label="Unscheduled and overdue"
            className={cn('sched-sheet sched-drawer fixed inset-x-0 z-[61] flex flex-col', collapsed && 'is-collapsed', hot && 'sched-drawer-hot')}
          >
            <SheetHandle onClose={onClose} />
            <header className="flex shrink-0 items-center gap-1.5 px-3 pb-1">
              <Inbox className="h-4 w-4 opacity-80" />
              <h3 className="font-display text-[16px]">{collapsed && canUndate ? 'Drop here to remove the date' : 'Unscheduled'}</h3>
              <span className="ml-1 text-[12px] opacity-70">{loose.length}</span>
              <button onClick={onClose} className="sched-close ml-auto grid place-items-center rounded opacity-70" aria-label="Close drawer"><X className="h-5 w-5" /></button>
            </header>
            <div className="sched-sheet-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-2">
              {overdueSection}
              <div className="flex flex-col">{list}</div>
            </div>
          </aside>
        )}
        {strip && (
          <div data-drop="unscheduled" data-testid="unscheduled-strip"
            className={cn('sched-drop-strip font-display fixed inset-x-2 z-[61] grid place-items-center', hot && 'is-hot')}>
            <span className="flex items-center gap-2"><Inbox className="h-4 w-4" /> Drop here to remove the date</span>
          </div>
        )}
      </div>,
      document.body,
    );
  }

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
      {overdueSection}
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
        {list}
      </section>
    </aside>
  );
}

/** Write a new undated card straight into the drawer (same defaults as the Deck's blank card). */
function QuickAdd() {
  const { addTodo } = useTodos();
  const [title, setTitle] = useState('');
  const save = () => {
    const t = title.trim();
    if (!t) return;
    addTodo(t, undefined, false, { recurrence: 'none', priority: 'medium', difficulty: 'easy', timesCompleted: 0 });
    setTitle('');
  };
  return (
    <form
      className="sched-filter mx-2.5 mb-1.5 flex items-center gap-1.5 rounded-md border border-dashed border-[hsl(var(--paper-edge))] bg-[hsl(var(--paper)/0.6)] px-2 py-1"
      onSubmit={(e) => { e.preventDefault(); save(); }}
      data-testid="unscheduled-add"
    >
      <input
        value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300}
        onKeyDown={(e) => { if (e.key === 'Escape') { setTitle(''); e.currentTarget.blur(); } }}
        placeholder="Add a card…" aria-label="New unscheduled card"
        className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-[hsl(var(--paper-ink)/0.45)] pointer-coarse:min-h-10 pointer-coarse:text-[16px]"
      />
      <button type="submit" disabled={!title.trim()} aria-label="Add card" title="Add (Enter)"
        className="grid h-6 w-6 shrink-0 place-items-center rounded opacity-70 hover:opacity-100 disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11">
        <Plus className="h-4 w-4" />
      </button>
    </form>
  );
}

/** Grab bar at the top of a bottom sheet: drag it down (or tap it) to close. */
function SheetHandle({ onClose }: { onClose: () => void }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className="sched-sheet-grab shrink-0"
      onPointerDown={(e) => { start.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerUp={(e) => { const s = start.current; start.current = null; if (s != null && (e.clientY - s > 50 || Math.abs(e.clientY - s) < 6)) onClose(); }}
      onPointerCancel={() => { start.current = null; }}
      aria-hidden
    >
      <div className="sched-sheet-handle" />
    </div>
  );
}
