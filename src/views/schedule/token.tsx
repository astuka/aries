// Event tokens: little parchment tabs with a coloured context emblem (WoW calendar event icons).
import { motion, useReducedMotion } from 'motion/react';
import { Check, Repeat } from 'lucide-react';
import type { Todo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { hasDueTime, isRecurring } from '@/lib/recurrence';
import { contextStyle, timeLabel, type Item } from './lib';
import { useDrag } from './drag';

type Variant = 'chip' | 'block' | 'card';

export function Emblem({ ctx, size = 18 }: { ctx?: string | null; size?: number }) {
  const { icon: Icon, tint } = contextStyle(ctx);
  return (
    <span
      className="sched-emblem grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, ['--tint' as string]: tint }}
    >
      <Icon style={{ width: size * 0.58, height: size * 0.58 }} strokeWidth={2.4} />
    </span>
  );
}

export function TokenFace({ todo, variant, date, lifted, ghost, done, overdue }: {
  todo: Todo; variant: Variant; date?: Date; lifted?: boolean; ghost?: boolean; done?: boolean; overdue?: boolean;
}) {
  const d = date ?? (todo.dueDate ? new Date(todo.dueDate) : null);
  const timed = d ? (date ? d.getHours() + d.getMinutes() > 0 : hasDueTime(todo.dueDate)) : false;
  const { tint, label } = contextStyle(todo.context);
  return (
    <div
      className={cn(
        'sched-token relative flex min-w-0 items-center gap-1.5 overflow-hidden',
        variant === 'chip' && 'h-[22px] rounded-[5px] pl-0.5 pr-1.5 text-[12px]',
        variant === 'block' && 'h-full items-start rounded-[6px] px-1.5 py-1 text-[12px]',
        variant === 'card' && 'rounded-[8px] px-2 py-1.5 text-[13px]',
        lifted && 'sched-token-lifted',
        ghost && 'sched-token-ghost',
        done && 'opacity-55',
        overdue && 'sched-token-overdue',
      )}
      style={{ ['--tint' as string]: tint }}
    >
      <Emblem ctx={todo.context} size={variant === 'card' ? 22 : 18} />
      <div className="min-w-0 flex-1 leading-tight">
        <div className={cn('truncate font-semibold', done && 'line-through')}>{todo.title}</div>
        {variant !== 'chip' && (
          <div className="truncate text-[11px] opacity-70">
            {timed && d ? timeLabel(d) : variant === 'card' && d ? 'all day' : null}
            {variant === 'card' && <>{timed || d ? ' · ' : ''}{label}</>}
          </div>
        )}
      </div>
      {variant === 'chip' && timed && d && <span className="sched-chip-time shrink-0 text-[10.5px] tabular-nums opacity-70">{timeLabel(d)}</span>}
      {isRecurring(todo.recurrence) && <Repeat className="h-3 w-3 shrink-0 opacity-60" aria-label="recurring" />}
      {done && <Check className="h-3 w-3 shrink-0" />}
    </div>
  );
}

/** A token on the board. Real occurrences can be picked up; ghosts (projections) only open details. */
export function EventToken({ item, todo, variant, source = 'grid', onOpen, className, style }: {
  item?: Item; todo?: Todo; variant: Variant; source?: 'grid' | 'drawer' | 'overdue';
  onOpen: (todo: Todo, rect: DOMRect, item?: Item) => void; className?: string; style?: React.CSSProperties;
}) {
  const t = item?.todo ?? todo!;
  const key = item?.key ?? `${source}:${t.id}`;
  const { drag, begin, settled, arming } = useDrag();
  const reduce = useReducedMotion();
  const draggable = !item || (!item.ghost && !item.done);
  const lifting = drag && drag.ghostKey === key;
  const landing = settled === t.id && !item?.ghost && source === 'grid';
  return (
    <motion.div
      data-token={t.id}
      data-ghost={item?.ghost ? '1' : undefined}
      role="button"
      tabIndex={-1}
      aria-label={t.title}
      className={cn('sched-token-wrap', draggable ? 'sched-draggable cursor-grab' : 'cursor-pointer', lifting && 'sched-token-hole', arming === key && 'sched-token-arming', className)}
      style={style}
      initial={landing && !reduce ? { scale: 1.14, y: -10 } : false}
      animate={{ scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 520, damping: 13 }}
      whileHover={reduce || drag ? undefined : { y: -1.5 }}
      onPointerDown={(e) => {
        e.stopPropagation();
        const open = (r: DOMRect) => onOpen(t, r, item);
        if (draggable) begin(e, t, { source, itemKey: key, onClick: open });
        else {
          // Ghosts only open details, and only on a real tap (not the end of a scroll or swipe).
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
          const done = (ev: PointerEvent) => {
            if (ev.pointerId !== pid) return;
            window.removeEventListener('pointerup', done); window.removeEventListener('pointercancel', done);
            if (ev.type === 'pointerup' && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 10) open(r);
          };
          window.addEventListener('pointerup', done); window.addEventListener('pointercancel', done);
        }
      }}
    >
      <TokenFace todo={t} variant={variant} date={item?.date} ghost={item?.ghost} done={item?.done} overdue={item?.overdue} />
    </motion.div>
  );
}
