// Schedule: a WoW-event-calendar style board for dated todos. Month / week / day with a zoom
// transition between them, Hearthstone-like drag and drop to reschedule, an Unscheduled drawer
// (undated todos) and an Overdue scroll. All changes go through useTodos().updateTodo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { addDays, eachDayOfInterval, endOfWeek, format, getWeek, isSameDay, isSameMonth, isSameWeek, startOfDay, startOfWeek } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Inbox, Minus, Plus, Undo2, X } from 'lucide-react';
import { hasDueTime } from '@/lib/recurrence';
import { useTodos } from '@/hooks/use-todos';
import { useTodoActions } from '@/hooks/use-todo-actions';
import type { Todo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { isRecurring } from '@/lib/recurrence';
import { ZOOMS, buildItems, describeDue, dropDate, parseDayKey, stepAnchor, visibleRange, type Item, type Zoom } from './lib';
import { DragProvider, dragGesture, type DropTarget } from './drag';
import { useMedia, PHONE_QUERY, NARROW_QUERY, TOUCH_QUERY } from './use-media';
import { MonthView } from './month-view';
import { TimeGrid } from './time-grid';
import { SidePanel } from './side-panel';
import { DetailPopover, type PopoverState } from './popover';
import './schedule.css';

type Anim = { kind: 'in' | 'out' | 'page'; dir: number; ox: number; oy: number };
type Undo = { id: string; title: string; prev: string | null; next: string | null; msg: string; n: number };

const store = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const variants = {
  enter: (a: Anim) => a.kind === 'page' ? { opacity: 0, x: a.dir * 70, scale: 1 } : { opacity: 0, x: 0, scale: a.kind === 'in' ? 0.55 : 1.35 },
  center: { opacity: 1, x: 0, scale: 1 },
  exit: (a: Anim) => a.kind === 'page' ? { opacity: 0, x: -a.dir * 70, scale: 1 } : { opacity: 0, x: 0, scale: a.kind === 'in' ? 1.6 : 0.6 },
};

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

export function ScheduleView() {
  const { todos, updateTodo, isLoading } = useTodos();
  const { handleCheckChange } = useTodoActions();
  const reduce = useReducedMotion();
  const phone = useMedia(PHONE_QUERY); // iPhone portrait: day-first, 3-day week, dot month, bottom sheets
  const narrow = useMedia(NARROW_QUERY); // iPad portrait and below: the drawer becomes a bottom sheet
  const touch = useMedia(TOUCH_QUERY);
  // Phones remember their own zoom (day by default), so the desktop's month choice doesn't follow you.
  const zoomKey = phone ? 'aries.schedule.zoom.phone' : 'aries.schedule.zoom';
  const [zoom, setZoom] = useState<Zoom>(() => (window.matchMedia(PHONE_QUERY).matches
    ? store.get<Zoom>('aries.schedule.zoom.phone', 'day') : store.get<Zoom>('aries.schedule.zoom', 'month')));
  const [focus, setFocus] = useState<Date>(() => startOfDay(new Date()));
  const [anim, setAnim] = useState<Anim>({ kind: 'page', dir: 0, ox: 50, oy: 50 });
  const [panel, setPanel] = useState<boolean>(() => store.get('aries.schedule.panel', true));
  const [sheet, setSheet] = useState(false); // narrow screens: drawer bottom sheet, closed by default
  const drawerOpen = narrow ? sheet : panel;
  const toggleDrawer = useCallback(() => (narrow ? setSheet((s) => !s) : setPanel((p) => !p)), [narrow]);
  const [pop, setPop] = useState<PopoverState | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const undoStack = useRef<Undo[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const lastWheel = useRef(0);

  useEffect(() => store.set(zoomKey, zoom), [zoom, zoomKey]);
  useEffect(() => store.set('aries.schedule.panel', panel), [panel]);

  // On a phone the week zoom is a 3-day strip starting at the focused day (7 columns don't fit).
  const threeDay = phone && zoom === 'week';
  const range = threeDay ? { start: focus, end: addDays(focus, 3) } : visibleRange(zoom, focus);
  const items = useMemo(() => buildItems(todos, range.start, range.end), [todos, range.start.getTime(), range.end.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const looseCount = useMemo(() => todos.filter((t) => !t.completed && !t.dueDate).length, [todos]);
  const overdueCount = useMemo(() => {
    const now = new Date(), today = startOfDay(now);
    return todos.filter((t) => !t.completed && t.dueDate && (new Date(t.dueDate) < today || (hasDueTime(t.dueDate) && new Date(t.dueDate) < now))).length;
  }, [todos]);
  const todayCount = useMemo(() => buildItems(todos, startOfDay(new Date()), addDays(startOfDay(new Date()), 1)).filter((i) => !i.done && !i.ghost).length, [todos]);

  // ── navigation ──
  const originOf = (el?: HTMLElement | null) => {
    const b = bodyRef.current?.getBoundingClientRect();
    if (!el || !b) return { ox: 50, oy: 50 };
    const r = el.getBoundingClientRect();
    return { ox: ((r.left + r.width / 2 - b.left) / b.width) * 100, oy: ((r.top + r.height / 2 - b.top) / b.height) * 100 };
  };
  const zoomTo = useCallback((z: Zoom, date?: Date, el?: HTMLElement | null) => {
    setPop(null);
    const from = ZOOMS.indexOf(zoom), to = ZOOMS.indexOf(z);
    if (date) setFocus(startOfDay(date));
    if (from === to) return;
    setAnim({ kind: to > from ? 'in' : 'out', dir: 0, ...originOf(el) });
    setZoom(z);
  }, [zoom]);
  const zoomStep = useCallback((delta: number, date?: Date, el?: HTMLElement | null) => {
    const i = Math.max(0, Math.min(2, ZOOMS.indexOf(zoom) + delta));
    zoomTo(ZOOMS[i], date, el);
  }, [zoom, zoomTo]);
  const page = useCallback((dir: number) => {
    setPop(null);
    setAnim({ kind: 'page', dir, ox: 50, oy: 50 });
    setFocus((f) => (threeDay ? addDays(f, dir * 3) : stepAnchor(zoom, f, dir)));
  }, [zoom, threeDay]);
  const moveFocus = useCallback((days: number) => {
    setPop(null);
    setFocus((f) => {
      const n = addDays(f, days);
      const crosses = zoom === 'month' ? !isSameMonth(n, f) : zoom === 'week' && !threeDay ? !isSameWeek(n, f) : true;
      if (crosses) setAnim({ kind: 'page', dir: Math.sign(days), ox: 50, oy: 50 });
      return n;
    });
  }, [zoom, threeDay]);
  const goToday = useCallback(() => {
    const t = startOfDay(new Date());
    setPop(null);
    setAnim({ kind: 'page', dir: t > focus ? 1 : -1, ox: 50, oy: 50 });
    setFocus(t);
  }, [focus]);

  // ── moves + undo ──
  const commit = useCallback((todo: Todo, next: Date | null, verb = 'Moved') => {
    const prev = todo.dueDate ?? null;
    const nextIso = next ? next.toISOString() : null;
    if (prev && nextIso && new Date(prev).getTime() === next!.getTime()) return;
    updateTodo(todo.id, { dueDate: nextIso });
    const u: Undo = { id: todo.id, title: todo.title, prev, next: nextIso, msg: next ? `${verb} to ${describeDue(next)}` : 'Back in Unscheduled', n: Date.now() };
    undoStack.current = [...undoStack.current.slice(-19), u];
    setUndo(u);
  }, [updateTodo]);
  const doUndo = useCallback(() => {
    const u = undoStack.current.pop();
    if (!u) return;
    updateTodo(u.id, { dueDate: u.prev });
    if (u.prev) setFocus(startOfDay(new Date(u.prev)));
    setUndo(null);
  }, [updateTodo]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo((c) => (c === undo ? null : c)), 7000); return () => clearTimeout(t); }, [undo]);

  const onDrop = useCallback((todo: Todo, t: DropTarget): boolean => {
    if (t.kind === 'flip') return false;
    if (t.kind === 'unscheduled') {
      if (!todo.dueDate || isRecurring(todo.recurrence)) return false; // repeats need a date to repeat from
      commit(todo, null);
      return true;
    }
    const day = parseDayKey(t.date);
    const next = dropDate(todo.dueDate, day, t.kind === 'day' ? 'keep' : t.kind === 'allday' ? 'allday' : t.minutes);
    commit(todo, next, todo.dueDate ? 'Moved' : 'Scheduled');
    return true;
  }, [commit]);

  const onOpen = useCallback((todo: Todo, rect: DOMRect, item?: Item) => setPop({ todo, rect, item }), []);

  // ── keyboard ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.altKey) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { if (undoStack.current.length) { e.preventDefault(); doUndo(); } return; }
      if (e.ctrlKey || e.metaKey) return;
      const k = e.key;
      const map: Record<string, () => void> = {
        ArrowLeft: () => moveFocus(-1), ArrowRight: () => moveFocus(1),
        ArrowUp: () => moveFocus(zoom === 'day' ? -1 : -7), ArrowDown: () => moveFocus(zoom === 'day' ? 1 : 7),
        m: () => zoomTo('month'), w: () => zoomTo('week'), d: () => zoomTo('day'), t: goToday,
        '+': () => zoomStep(1), '=': () => zoomStep(1), '-': () => zoomStep(-1), Enter: () => zoomStep(1),
        Escape: () => zoomStep(-1), PageUp: () => page(-1), PageDown: () => page(1), u: toggleDrawer,
      };
      const fn = map[k.length === 1 ? k.toLowerCase() : k];
      if (!fn) return;
      if (pop && k !== 'Escape') setPop(null);
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom, pop, moveFocus, zoomTo, zoomStep, goToday, page, doUndo, toggleDrawer]);

  // ── Ctrl/pinch wheel zoom (pinch on a trackpad arrives as ctrl+wheel) ──
  useEffect(() => {
    const el = rootRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel.current < 420 || Math.abs(e.deltaY) < 2) return;
      lastWheel.current = now;
      const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-date]');
      zoomStep(e.deltaY < 0 ? 1 : -1, cell?.dataset.date ? parseDayKey(cell.dataset.date) : undefined, cell);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomStep]);

  // ── touch: swipe sideways to page, pinch to zoom; Safari trackpad pinch (gesture events) too ──
  const gestureFns = useRef({ page, zoomStep });
  gestureFns.current = { page, zoomStep };
  const lastPinch = useRef(0);
  useEffect(() => {
    const el = bodyRef.current, root = rootRef.current; if (!el || !root) return;
    type P = { x0: number; y0: number; x: number; y: number; t: number };
    const pts = new Map<number, P>();
    let multi = false, pinched = false, d0 = 0;
    const cellAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-date]') ?? null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      pts.set(e.pointerId, { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: performance.now() });
      if (pts.size === 2) { const [a, b] = [...pts.values()]; d0 = Math.hypot(a.x - b.x, a.y - b.y); multi = true; pinched = false; }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId); if (!p) return;
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size !== 2 || pinched || d0 < 10 || dragGesture.active) return;
      const [a, b] = [...pts.values()];
      const r = Math.hypot(a.x - b.x, a.y - b.y) / d0;
      if (r > 1.35 || r < 0.72) {
        pinched = true; lastPinch.current = Date.now();
        const cell = cellAt((a.x + b.x) / 2, (a.y + b.y) / 2);
        gestureFns.current.zoomStep(r > 1 ? 1 : -1, cell?.dataset.date ? parseDayKey(cell.dataset.date) : undefined, cell);
      }
    };
    const up = (e: PointerEvent) => {
      const p = pts.get(e.pointerId); if (!p) return;
      pts.delete(e.pointerId);
      if (e.type === 'pointerup' && !multi && !dragGesture.active && pts.size === 0) {
        const dx = p.x - p.x0, dy = p.y - p.y0, dt = performance.now() - p.t;
        if (Math.abs(dx) > 56 && Math.abs(dx) > 1.6 * Math.abs(dy) && dt < 800) gestureFns.current.page(dx < 0 ? 1 : -1);
      }
      if (pts.size === 0) { multi = false; pinched = false; }
    };
    const gStart = (e: Event) => e.preventDefault();
    const gEnd = (e: Event) => {
      e.preventDefault();
      if (Date.now() - lastPinch.current < 900) return; // a touch pinch already zoomed (iOS sends both)
      const s = (e as Event & { scale?: number }).scale ?? 1;
      if (s > 1.25 || s < 0.8) gestureFns.current.zoomStep(s > 1 ? 1 : -1);
    };
    el.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    root.addEventListener('gesturestart', gStart);
    root.addEventListener('gesturechange', gStart);
    root.addEventListener('gestureend', gEnd);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      root.removeEventListener('gesturestart', gStart);
      root.removeEventListener('gesturechange', gStart);
      root.removeEventListener('gestureend', gEnd);
    };
  }, []);

  // ── labels ──
  const weekStart = startOfWeek(focus), weekEnd = endOfWeek(focus);
  const title = zoom === 'month' ? format(focus, 'MMMM yyyy')
    : threeDay ? `${format(focus, 'MMM d')} – ${format(addDays(focus, 2), isSameMonth(focus, addDays(focus, 2)) ? 'd' : 'MMM d')}`
    : zoom === 'week' ? `${format(weekStart, 'MMM d')} – ${format(weekEnd, isSameMonth(weekStart, weekEnd) ? 'd' : 'MMM d')}`
    : format(focus, 'EEEE, MMMM d');
  const viewKey = `${zoom}:${format(range.start, 'yyyy-MM-dd')}`;
  const weekDays = threeDay ? [focus, addDays(focus, 1), addDays(focus, 2)] : eachDayOfInterval({ start: weekStart, end: weekEnd });

  return (
    <div ref={rootRef} data-view="schedule" data-testid="schedule-view"
      className={cn('sched-root workshop-surface flex h-full w-full flex-col', phone ? 'is-phone gap-2 p-2' : 'gap-3 p-4')}>
      {/* Toolbar */}
      <div className="sched-toolbar flex shrink-0 flex-wrap items-center gap-2 sm:gap-3">
        <nav aria-label="Zoom level" className="sched-crumbs font-display hidden items-center gap-1 text-[15px] sm:flex">
          <CalendarDays className="mr-1 h-4 w-4 view-accent" />
          <button className={cn('sched-crumb', zoom === 'month' && 'is-current')} onClick={() => zoomTo('month')} data-testid="crumb-month">{format(focus, 'MMMM yyyy')}</button>
          {zoom !== 'month' && <>
            <ChevronRight className="h-3.5 w-3.5 opacity-40" />
            <button className={cn('sched-crumb', zoom === 'week' && 'is-current')} onClick={() => zoomTo('week')} data-testid="crumb-week">Week {getWeek(focus)}</button>
          </>}
          {zoom === 'day' && <>
            <ChevronRight className="h-3.5 w-3.5 opacity-40" />
            <span className="sched-crumb is-current">{format(focus, 'EEE d')}</span>
          </>}
        </nav>
        <span className="hidden text-[12px] text-muted-foreground sm:inline">{todayCount} due today</span>
        <div className="sched-toolbar-right flex items-center gap-2 sm:ml-auto">
          <button className="sched-tool font-display" onClick={goToday} title="Today (T)" data-testid="btn-today">Today</button>
          <div className="sched-zoom flex items-center" role="group" aria-label="Zoom">
            <button className="sched-zoom-step hidden sm:block" onClick={() => zoomStep(-1)} disabled={zoom === 'month'} title="Zoom out (−, Esc, Ctrl+wheel)" aria-label="Zoom out"><Minus className="h-3.5 w-3.5" /></button>
            {ZOOMS.map((z) => (
              <button key={z} data-testid={`zoom-${z}`} className={cn('sched-zoom-btn font-display', zoom === z && 'is-on')} onClick={() => zoomTo(z)} title={`${z[0].toUpperCase()}${z.slice(1)} (${z[0].toUpperCase()})`}>
                {zoom === z && <motion.span layoutId="zoom-pill" className="sched-zoom-pill" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
                <span className="relative">{z === 'week' && phone ? '3 days' : z[0].toUpperCase() + z.slice(1)}</span>
              </button>
            ))}
            <button className="sched-zoom-step hidden sm:block" onClick={() => zoomStep(1)} disabled={zoom === 'day'} title="Zoom in (+, Enter, Ctrl+wheel)" aria-label="Zoom in"><Plus className="h-3.5 w-3.5" /></button>
          </div>
          {narrow && (
            <button className={cn('sched-tool sched-drawer-btn font-display', sheet && 'is-on')} onClick={toggleDrawer} data-testid="btn-drawer"
              aria-label={`Unscheduled (${looseCount})${overdueCount ? `, ${overdueCount} overdue` : ''}`} title="Unscheduled and Overdue (U)">
              <Inbox className="h-4 w-4" /><span>{looseCount}</span>
              {overdueCount > 0 && <span className="sched-badge">{overdueCount}</span>}
            </button>
          )}
        </div>
      </div>

      <DragProvider onDrop={onDrop} onFlip={page}>
        <div className="flex min-h-0 flex-1 gap-3">
          {/* The ornate frame */}
          <section className="sched-frame relative flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Calendar">
            <i className="sched-corner tl" /><i className="sched-corner tr" /><i className="sched-corner bl" /><i className="sched-corner br" />
            <header className="relative flex shrink-0 items-center justify-center gap-2 px-6 pt-3 pb-2">
              <button data-drop="flip" data-dir="-1" className="sched-flip" onClick={() => page(-1)} aria-label="Previous" title="Previous (PgUp). Hold a card here to flip back."><ChevronLeft className="h-5 w-5" /></button>
              <div className="sched-banner font-display" data-testid="sched-title">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={title} initial={reduce ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={reduce ? undefined : { y: -12, opacity: 0 }} transition={{ duration: 0.18 }} className="inline-block">
                    {title}
                  </motion.span>
                </AnimatePresence>
              </div>
              <button data-drop="flip" data-dir="1" className="sched-flip" onClick={() => page(1)} aria-label="Next" title="Next (PgDn). Hold a card here to flip forward."><ChevronRight className="h-5 w-5" /></button>
            </header>
            <div ref={bodyRef} className="sched-body relative min-h-0 flex-1 overflow-hidden px-1 pb-1 sm:px-3 sm:pb-3">
              {isLoading && <div className="absolute inset-0 grid place-items-center text-muted-foreground">Unrolling the calendar…</div>}
              <LayoutGroup>
                <AnimatePresence initial={false} custom={anim}>
                  <motion.div
                    key={viewKey}
                    custom={anim}
                    variants={variants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 30, opacity: { duration: 0.22 } }}
                    style={{ transformOrigin: `${anim.ox}% ${anim.oy}%` }}
                    className="absolute inset-0 px-1 pb-1 sm:px-3 sm:pb-3"
                  >
                    {zoom === 'month' && (
                      <MonthView
                        anchor={focus} focus={focus} items={items} onOpen={onOpen} compact={phone} touch={touch}
                        onFocus={(d) => setFocus(d)}
                        onZoomDay={(d, el) => zoomTo('day', d, el)}
                        onZoomWeek={(d, el) => zoomTo('week', isSameWeek(d, focus) ? focus : d, el)}
                      />
                    )}
                    {zoom === 'week' && (
                      <TimeGrid mode="week" compact={phone} days={weekDays} items={items} focus={focus} onOpen={onOpen} onFocus={setFocus} onZoomDay={(d, el) => zoomTo('day', d, el)} />
                    )}
                    {zoom === 'day' && (
                      <TimeGrid mode="day" compact={phone} days={[focus]} items={items} focus={focus} onOpen={onOpen} onFocus={setFocus} onZoomDay={() => {}} />
                    )}
                  </motion.div>
                </AnimatePresence>
              </LayoutGroup>
            </div>
          </section>
          <SidePanel todos={todos} open={drawerOpen} sheet={narrow} onToggle={toggleDrawer} onClose={() => (narrow ? setSheet(false) : setPanel(false))}
            onOpen={(t, r) => onOpen(t, r)} />
        </div>
      </DragProvider>

      <div className="sched-footer flex shrink-0 items-center gap-3 text-[11px] text-muted-foreground">
        {touch ? (
          <span className="truncate">{zoom === 'day' ? 'Hold a task to pick it up · swipe to flip · pinch to zoom' : `Double-tap a day to open ${zoom === 'month' ? 'its week' : 'it'} · hold a task to pick it up · swipe · pinch`}</span>
        ) : (
          <>
            {zoom !== 'day' && <span>Double-click a day: {zoom === 'month' ? 'its week' : 'open it'}</span>}
            <span><kbd>←→↑↓</kbd> move</span><span><kbd>M</kbd><kbd>W</kbd><kbd>D</kbd> zoom</span><span><kbd>T</kbd> today</span>
            <span><kbd>Ctrl</kbd>+wheel zoom</span><span><kbd>Ctrl</kbd><kbd>Z</kbd> undo</span><span><kbd>U</kbd> drawer</span>
          </>
        )}
        <span className="ml-auto shrink-0">{format(focus, 'EEE MMM d')} {isSameDay(focus, new Date()) && '· today'}</span>
      </div>

      {pop && (
        <DetailPopover
          state={pop}
          sheet={phone}
          onClose={() => setPop(null)}
          onComplete={(t) => { handleCheckChange(t); setPop(null); }}
          onClearTime={(t) => { if (t.dueDate) commit(t, dropDate(t.dueDate, new Date(t.dueDate), 'allday')); setPop(null); }}
          onUnschedule={(t) => { commit(t, null); setPop(null); }}
          onOpenDay={(d) => zoomTo('day', d)}
        />
      )}

      <AnimatePresence>
        {undo && (
          <motion.div
            key={undo.n}
            role="status"
            data-testid="undo-toast"
            className="sched-toast fixed left-1/2 z-[75] flex max-w-[calc(100vw-16px)] items-center gap-3 px-4 py-2.5"
            initial={reduce ? false : { y: 30, x: '-50%', opacity: 0, rotate: -1 }}
            animate={{ y: 0, x: '-50%', opacity: 1, rotate: 0 }}
            exit={reduce ? { opacity: 0 } : { y: 20, x: '-50%', opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
          >
            <span className="min-w-0 max-w-[340px] truncate text-[13px]"><b className="font-semibold">{undo.title}</b> · {undo.msg}</span>
            <button className="sched-btn sched-btn-primary" onClick={doUndo} data-testid="undo-btn"><Undo2 className="h-3.5 w-3.5" />Undo</button>
            <button className="opacity-60 hover:opacity-100" onClick={() => setUndo(null)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
