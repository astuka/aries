// Compact detail card for a token: title, when, context, recurrence, description and quick actions.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import { format } from 'date-fns';
import { CalendarX, Check, Clock, ExternalLink, Repeat, X, ZoomIn } from 'lucide-react';
import type { Todo } from '@/lib/types';
import { hasDueTime, isRecurring, recurrenceLabel } from '@/lib/recurrence';
import { contextStyle, type Item } from './lib';
import { Emblem } from './token';

export type PopoverState = { todo: Todo; rect: DOMRect; item?: Item };

export function DetailPopover({ state, sheet = false, onClose, onComplete, onClearTime, onUnschedule, onOpenDay }: {
  state: PopoverState; sheet?: boolean; onClose: () => void; onComplete: (t: Todo) => void; onClearTime: (t: Todo) => void;
  onUnschedule: (t: Todo) => void; onOpenDay: (d: Date) => void;
}) {
  const { todo, rect, item } = state;
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const W = 296;
  const left = rect.right + 10 + W < window.innerWidth ? rect.right + 10 : Math.max(8, rect.left - W - 10);
  const top = Math.max(8, Math.min(rect.top - 8, window.innerHeight - 330));
  const when = item?.date ?? (todo.dueDate ? new Date(todo.dueDate) : null);
  const timed = item ? item.timed : hasDueTime(todo.dueDate);
  const ghost = !!item?.ghost;
  const { label } = contextStyle(todo.context);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        if (sheet) e.stopPropagation(); // a tap outside the sheet only closes it (no stray zoom/open underneath)
        onClose();
      }
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const t = setTimeout(() => window.addEventListener('pointerdown', down, true), 0);
    window.addEventListener('keydown', key, true);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [onClose, sheet]);

  // Portalled to <body> so a transformed ancestor in the app shell can never re-anchor `position: fixed`.
  return createPortal(
    <div data-view="schedule" className="sched-root-vars">
    {sheet && <div className="sched-sheet-scrim fixed inset-0 z-[69]" aria-hidden />}
    <motion.div
      ref={ref}
      role="dialog"
      aria-label={todo.title}
      data-testid="detail-popover"
      className={`sched-popover fixed z-[70] flex flex-col gap-2 p-3.5 ${sheet ? 'is-sheet' : ''}`}
      style={sheet ? undefined : { left, top, width: W, transformOrigin: left > rect.left ? 'left top' : 'right top' }}
      initial={reduce ? false : sheet ? { y: 260, opacity: 0.6 } : { opacity: 0, scale: 0.92, rotate: -1.5 }}
      animate={sheet ? { y: 0, opacity: 1 } : { opacity: 1, scale: 1, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 460, damping: sheet ? 36 : 26 }}
    >
      {sheet && <div className="sched-sheet-handle" aria-hidden />}
      <div className="flex items-start gap-2">
        <Emblem ctx={todo.context} size={30} />
        <div className="min-w-0 flex-1">
          <h4 className="font-display text-[17px] leading-tight">{todo.title}</h4>
          <div className="text-[12px] opacity-70">{label}{todo.priority ? ` · ${todo.priority} priority` : ''}{todo.difficulty ? ` · ${todo.difficulty}` : ''}</div>
        </div>
        <button onClick={onClose} className="sched-close rounded p-0.5 opacity-60 hover:opacity-100" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex flex-col gap-1 text-[13px]">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 opacity-60" />
          {when ? <span>{format(when, 'EEEE, MMM d')}{timed ? ` · ${format(when, 'h:mm a')}` : ' · all day'}</span> : <span className="opacity-60">No date</span>}
        </div>
        {isRecurring(todo.recurrence) && (
          <div className="flex items-center gap-1.5"><Repeat className="h-3.5 w-3.5 opacity-60" />{recurrenceLabel(todo.recurrence)}{ghost && <span className="opacity-60">· projected</span>}</div>
        )}
        {todo.url && (
          <a href={todo.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 truncate underline decoration-dotted"><ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60" /><span className="truncate">{todo.url}</span></a>
        )}
      </div>
      {todo.description && <p className="max-h-28 overflow-y-auto whitespace-pre-wrap border-t border-[hsl(var(--paper-edge))] pt-2 text-[12.5px] leading-snug">{todo.description}</p>}
      {ghost ? (
        <p className="border-t border-[hsl(var(--paper-edge))] pt-2 text-[12px] opacity-70">A future repeat. Only the next real occurrence can be moved or completed.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5 border-t border-[hsl(var(--paper-edge))] pt-2.5">
          <button data-testid="popover-complete" className="sched-btn sched-btn-primary" onClick={() => onComplete(todo)}>
            <Check className="h-3.5 w-3.5" />{todo.completed ? 'Reopen' : isRecurring(todo.recurrence) ? 'Done, next' : 'Complete'}
          </button>
          {when && timed && <button className="sched-btn" onClick={() => onClearTime(todo)} title="Keep the day, drop the time"><Clock className="h-3.5 w-3.5" />All day</button>}
          {when && !isRecurring(todo.recurrence) && <button className="sched-btn" onClick={() => onUnschedule(todo)} title="Back to the Unscheduled drawer"><CalendarX className="h-3.5 w-3.5" />Unschedule</button>}
          {when && <button className="sched-btn" onClick={() => onOpenDay(when)} title="Zoom to this day"><ZoomIn className="h-3.5 w-3.5" />Day</button>}
        </div>
      )}
    </motion.div>
    </div>,
    document.body,
  );
}
