// Month: parchment day tiles inside the ornate frame. Day number zooms to the day, the week rune
// on the left zooms to that week. Tiles are drop targets that keep the token's time of day.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { eachDayOfInterval, format, getWeek, isSameDay, isSameMonth, isToday } from 'date-fns';
import type { Todo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { contextStyle, dayKey, itemsOn, visibleRange, type Item } from './lib';
import { EventToken } from './token';
import { targetKey, useDrag } from './drag';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_DOTS = 6;

export function MonthView({ anchor, focus, items, onFocus, onZoomDay, onZoomWeek, onOpen, compact = false, touch = false }: {
  anchor: Date; focus: Date; items: Item[]; compact?: boolean; touch?: boolean;
  onFocus: (d: Date) => void; onZoomDay: (d: Date, el?: HTMLElement) => void; onZoomWeek: (d: Date, el?: HTMLElement) => void;
  onOpen: (todo: Todo, rect: DOMRect, item?: Item) => void;
}) {
  const { start, end } = visibleRange('month', anchor);
  const days = eachDayOfInterval({ start, end: new Date(end.getTime() - 1) });
  const weeks: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const { target, drag } = useDrag();
  const hot = targetKey(target);
  const gridRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(3);
  // Touch double-tap (dblclick is unreliable on iOS): two taps on the same tile within 320ms.
  const lastTap = useRef<{ k: string; t: number } | null>(null);
  useEffect(() => {
    const el = gridRef.current; if (!el) return;
    const ro = new ResizeObserver(() => {
      const cellH = el.clientHeight / weeks.length;
      setFit(Math.max(1, Math.floor((cellH - 30) / 24)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [weeks.length]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn('grid gap-[5px] px-1 pb-1.5', compact ? 'grid-cols-[18px_repeat(7,minmax(0,1fr))] gap-[3px] px-0' : 'grid-cols-[28px_repeat(7,minmax(0,1fr))]')}>
        <span />
        {WEEKDAYS.map((d) => (
          <div key={d} className="font-display text-center text-[13px] tracking-wider text-[hsl(var(--brass))]">{compact ? d[0] : d}</div>
        ))}
      </div>
      <div ref={gridRef} className={cn('grid min-h-0 flex-1', compact ? 'gap-[3px] px-0' : 'gap-[5px] px-1')} style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((week) => (
          <div key={dayKey(week[0])} className={cn('grid min-h-0', compact ? 'grid-cols-[18px_repeat(7,minmax(0,1fr))] gap-[3px]' : 'grid-cols-[28px_repeat(7,minmax(0,1fr))] gap-[5px]')}>
            <button
              className="sched-week-rune font-display"
              title={`Zoom to week ${getWeek(week[0])}`}
              data-testid={`week-${dayKey(week[0])}`}
              onClick={(e) => onZoomWeek(week[0], e.currentTarget.parentElement as HTMLElement)}
            >
              {getWeek(week[0])}
            </button>
            {week.map((day) => {
              const k = dayKey(day);
              const list = itemsOn(items, day);
              const shown = list.slice(0, list.length > fit ? fit - 1 : fit);
              const more = list.length - shown.length;
              const inMonth = isSameMonth(day, anchor);
              return (
                <div
                  key={k}
                  data-drop="day"
                  data-date={k}
                  data-testid={`cell-${k}`}
                  role={compact ? 'button' : undefined}
                  aria-label={compact ? `${format(day, 'EEEE, MMM d')}: ${list.length} task${list.length === 1 ? '' : 's'}. Open the day.` : undefined}
                  onClick={(e) => (compact ? onZoomDay(day, e.currentTarget) : onFocus(day))}
                  onDoubleClick={(e) => { if (!compact) onZoomDay(day, e.currentTarget); }}
                  onPointerUp={(e) => {
                    if (compact || !touch || e.pointerType === 'mouse') return;
                    const now = performance.now(), L = lastTap.current;
                    if (L && L.k === k && now - L.t < 320) { lastTap.current = null; onZoomDay(day, e.currentTarget); }
                    else lastTap.current = { k, t: now };
                  }}
                  className={cn(
                    'sched-tile group relative flex min-h-0 flex-col overflow-hidden',
                    compact ? 'sched-tile-compact items-center gap-[2px] px-0.5 py-1' : 'gap-[3px] p-1',
                    !inMonth && 'sched-tile-out',
                    isToday(day) && 'sched-tile-today',
                    isSameDay(day, focus) && 'sched-tile-focus',
                    hot === `day:${k}` && 'sched-tile-hot',
                    drag && 'sched-tile-armed',
                  )}
                >
                  {compact ? (
                    <>
                      <motion.span layoutId={`daynum-${k}`} className="sched-daynum font-display">{format(day, 'd')}</motion.span>
                      {list.length > 0 && (
                        <div className="sched-dots" aria-hidden>
                          {list.slice(0, MAX_DOTS).map((it) => (
                            <i key={it.key} className={cn('sched-dot', it.ghost && 'is-ghost', it.done && 'is-done', it.overdue && 'is-late')}
                              style={{ ['--tint' as string]: contextStyle(it.todo.context).tint }} />
                          ))}
                        </div>
                      )}
                      {list.length > MAX_DOTS && <span className="sched-dot-count">+{list.length - MAX_DOTS}</span>}
                    </>
                  ) : (<>
                  <div className="flex items-center justify-between">
                    <motion.button
                      layoutId={`daynum-${k}`}
                      className="sched-daynum font-display"
                      title={format(day, "'Open' EEEE, MMM d")}
                      onClick={(e) => { e.stopPropagation(); onZoomDay(day, e.currentTarget.closest('[data-drop]') as HTMLElement); }}
                    >
                      {format(day, 'd')}
                    </motion.button>
                    {isToday(day) && <span className="sched-today-flag font-display">Today</span>}
                  </div>
                  {shown.map((it) => <EventToken key={it.key} item={it} variant="chip" onOpen={onOpen} />)}
                  {more > 0 && (
                    <button
                      className="sched-more text-left text-[11px] font-semibold"
                      onClick={(e) => { e.stopPropagation(); onZoomDay(day, e.currentTarget.closest('[data-drop]') as HTMLElement); }}
                    >
                      +{more} more
                    </button>
                  )}
                  </>)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
