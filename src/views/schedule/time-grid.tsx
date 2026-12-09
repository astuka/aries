// Week and day: an hour timeline per day. Dropping on a column sets the time (15-minute snap,
// marked by a glowing slot while hovering); the all-day strip / "no time yet" tray makes it date-only.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { format, isSameDay, isToday } from 'date-fns';
import type { Todo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { HOUR_PX, TOKEN_MIN, dayKey, itemsOn, layoutLanes, type Item } from './lib';
import { EventToken } from './token';
import { targetKey, useDrag } from './drag';
import { useDoubleActivate } from './dbl';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => (h === 0 ? '' : format(new Date(2000, 0, 1, h), 'h a'));

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

export function TimeGrid({ days, items, focus, mode, onFocus, onZoomDay, onOpen, compact = false }: {
  days: Date[]; items: Item[]; focus: Date; mode: 'week' | 'day'; compact?: boolean;
  onFocus: (d: Date) => void; onZoomDay: (d: Date, el?: HTMLElement) => void;
  onOpen: (todo: Todo, rect: DOMRect, item?: Item) => void;
}) {
  const { target } = useDrag();
  const hot = targetKey(target);
  const scroller = useRef<HTMLDivElement>(null);
  const now = useNow();
  // Week: click a day (header or column) to select it, double-click / double-tap to open it.
  const dblDay = useDoubleActivate((el, d: Date) => { if (mode === 'week') onZoomDay(d, el); });

  // Open on the morning (or an hour before now when today is visible).
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const showsToday = days.some((d) => isToday(d));
    const h = showsToday ? Math.max(0, Math.min(now.getHours() - 1.5, 7)) : 7;
    el.scrollTop = h * HOUR_PX;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey(days[0]), days.length]);

  const cols = `${compact ? 38 : 56}px repeat(${days.length}, minmax(0, 1fr))`;
  const allDay = (d: Date) => itemsOn(items, d).filter((i) => !i.timed);

  return (
    <div className={cn('flex h-full min-h-0', mode === 'day' && (compact ? 'flex-col gap-2' : 'gap-3'))}>
      {mode === 'day' && (
        // Phone: a short strip above the hours (cards scroll sideways); otherwise a column on the left.
        <div
          data-drop="allday"
          data-date={dayKey(days[0])}
          data-testid={`allday-${dayKey(days[0])}`}
          className={cn('sched-tray flex shrink-0 gap-1.5 p-2', compact ? 'sched-tray-strip flex-col' : 'w-56 flex-col overflow-y-auto',
            hot === `allday:${dayKey(days[0])}` && 'sched-tile-hot')}
        >
          <div className="flex items-baseline gap-2">
            <div className="font-display text-[13px] tracking-wide text-[hsl(var(--paper-ink))]">No time yet</div>
            {compact && <span className="text-[11px] opacity-65">hold a card, drag it onto an hour</span>}
          </div>
          {!compact && <p className="-mt-1 text-[11px] leading-snug opacity-70">Due today, any time. Drag onto an hour to slot it in; drop here to clear its time.</p>}
          <div className={cn(compact ? 'sched-tray-row flex gap-1.5 overflow-x-auto' : 'contents')}>
            {allDay(days[0]).map((it) => <EventToken key={it.key} item={it} variant="card" onOpen={onOpen} className={compact ? 'w-[176px] shrink-0' : undefined} />)}
            {allDay(days[0]).length === 0 && <div className={cn('sched-empty text-center text-[12px]', compact ? 'py-1' : 'mt-2')}>Nothing loose today</div>}
          </div>
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Day headers */}
        <div className="grid shrink-0 gap-x-[4px] pb-1" style={{ gridTemplateColumns: cols }}>
          <span />
          {days.map((d) => (
            <button
              key={dayKey(d)}
              data-testid={`dayhead-${dayKey(d)}`}
              disabled={mode === 'day'}
              onClick={() => onFocus(d)}
              {...dblDay(`h:${dayKey(d)}`, d)}
              className={cn('sched-dayhead flex items-baseline justify-center gap-1.5', isToday(d) && 'sched-dayhead-today', isSameDay(d, focus) && mode === 'week' && 'sched-dayhead-focus')}
              title={mode === 'week' ? format(d, "'Double-click to open' EEEE") : undefined}
            >
              <span className="font-display text-[13px] tracking-wider opacity-80">{format(d, mode === 'day' && !compact ? 'EEEE' : 'EEE')}</span>
              <motion.span layoutId={`daynum-${dayKey(d)}`} className={cn('font-display leading-none', compact ? 'text-[19px]' : 'text-[22px]')}>{format(d, 'd')}</motion.span>
              {mode === 'day' && (() => {
                const real = itemsOn(items, d).filter((i) => !i.ghost && !i.done);
                const loose = real.filter((i) => !i.timed).length;
                return <span className="text-[12.5px] opacity-75">· {real.length} due{loose ? (compact ? `, ${loose} untimed` : `, ${loose} without a time`) : ''}</span>;
              })()}
            </button>
          ))}
        </div>
        {/* All-day strip (week) */}
        {mode === 'week' && (
          <div className="grid shrink-0 gap-x-[4px] pb-1.5" style={{ gridTemplateColumns: cols }}>
            <span className="self-center pr-1 text-right text-[10px] uppercase leading-tight tracking-wider text-muted-foreground">all day</span>
            {days.map((d) => (
              <div
                key={dayKey(d)}
                data-drop="allday"
                data-date={dayKey(d)}
                data-testid={`allday-${dayKey(d)}`}
                onClick={() => onFocus(d)}
                {...dblDay(`a:${dayKey(d)}`, d)}
                className={cn('sched-strip flex max-h-[84px] min-h-[30px] flex-col gap-[3px] overflow-y-auto p-[3px]', hot === `allday:${dayKey(d)}` && 'sched-tile-hot')}
              >
                {allDay(d).map((it) => <EventToken key={it.key} item={it} variant="chip" onOpen={onOpen} />)}
              </div>
            ))}
          </div>
        )}
        {/* Hours */}
        <div ref={scroller} data-autoscroll className="sched-hours relative min-h-0 flex-1 overflow-y-auto">
          <div className="grid gap-x-[4px]" style={{ gridTemplateColumns: cols, height: 24 * HOUR_PX }}>
            <div className="relative">
              {HOURS.map((h) => (
                <span key={h} className={cn('absolute -translate-y-1/2 whitespace-nowrap text-[10.5px] tabular-nums text-muted-foreground', compact ? 'right-1' : 'right-2')} style={{ top: h * HOUR_PX }}>
                  {hourLabel(h)}
                </span>
              ))}
            </div>
            {days.map((d) => {
              const k = dayKey(d);
              const timed = itemsOn(items, d).filter((i) => i.timed);
              const lanes = layoutLanes(timed);
              const preview = target?.kind === 'col' && target.date === k ? target.minutes : null;
              const nowMin = now.getHours() * 60 + now.getMinutes();
              return (
                <div
                  key={k}
                  data-drop="col"
                  data-date={k}
                  data-testid={`col-${k}`}
                  onClick={() => onFocus(d)}
                  {...dblDay(`c:${k}`, d)}
                  className={cn('sched-col relative', isToday(d) && 'sched-col-today', hot === `col:${k}` && 'sched-col-hot')}
                  style={{ backgroundSize: `100% ${HOUR_PX}px` }}
                >
                  {preview != null && (
                    <div className="sched-slot pointer-events-none absolute inset-x-1 z-10" style={{ top: (preview / 60) * HOUR_PX, height: (TOKEN_MIN / 60) * HOUR_PX }}>
                      <span className="sched-slot-label">{format(new Date(2000, 0, 1, Math.floor(Math.max(15, preview) / 60), Math.max(15, preview) % 60), 'h:mm a')}</span>
                    </div>
                  )}
                  {timed.map((it) => {
                    const m = it.date.getHours() * 60 + it.date.getMinutes();
                    const L = lanes.get(it.key) ?? { lane: 0, lanes: 1 };
                    return (
                      <EventToken
                        key={it.key}
                        item={it}
                        variant="block"
                        onOpen={onOpen}
                        className="absolute z-[5] p-[1px]"
                        style={{
                          top: (m / 60) * HOUR_PX,
                          height: (TOKEN_MIN / 60) * HOUR_PX,
                          left: `calc(${(L.lane / L.lanes) * 100}% + 2px)`,
                          width: `calc(${100 / L.lanes}% - 4px)`,
                        }}
                      />
                    );
                  })}
                  {isToday(d) && (
                    <div className="sched-now pointer-events-none absolute inset-x-0 z-20" style={{ top: (nowMin / 60) * HOUR_PX }} data-testid="now-line" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
