// Hearthstone-style pick-up/drop for event tokens. Pointer events (mouse, pen, touch). Mouse and pen
// pick up after a 5px threshold so a plain click still opens the detail popover; a finger has to
// press and hold (LONG_PRESS_MS) so a swipe over a token still scrolls the hour grid or pages. The lifted token follows the cursor
// through a spring (a little lag), tilts with horizontal velocity, and returns home on a miss.
// Drop targets are plain DOM elements carrying data-drop (see resolveTarget).
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue, useSpring, useTransform, useVelocity, useReducedMotion } from 'motion/react';
import { format } from 'date-fns';
import type { Todo } from '@/lib/types';
import { hasDueTime, isRecurring } from '@/lib/recurrence';
import { HOUR_PX, SNAP_MIN, parseDayKey } from './lib';
import { TokenFace } from './token';

export type DropTarget =
  | { kind: 'day'; date: string }
  | { kind: 'allday'; date: string }
  | { kind: 'col'; date: string; minutes: number }
  | { kind: 'unscheduled' }
  | { kind: 'flip'; dir: number };

/** What the drop will do, shown on a tag above the lifted card. `bad` = the drop will be refused. */
function destination(todo: Todo, t: DropTarget | null): { text: string; bad?: boolean } | null {
  if (!t) return null;
  if (t.kind === 'flip') return { text: t.dir > 0 ? 'Hold to flip forward…' : 'Hold to flip back…' };
  if (t.kind === 'unscheduled') {
    if (!todo.dueDate) return null;
    return isRecurring(todo.recurrence) ? { text: 'Repeats need a date', bad: true } : { text: 'Remove the date' };
  }
  const day = format(parseDayKey(t.date), 'EEE MMM d');
  if (t.kind === 'allday') return { text: `${day} · all day` };
  if (t.kind === 'day') {
    const keep = todo.dueDate && hasDueTime(todo.dueDate) ? format(new Date(todo.dueDate), 'h:mm a') : 'all day';
    return { text: `${day} · ${keep}` };
  }
  const m = Math.max(SNAP_MIN, t.minutes);
  return { text: `${day} · ${format(new Date(2000, 0, 1, Math.floor(m / 60), m % 60), 'h:mm a')}` };
}

export const targetKey = (t: DropTarget | null) =>
  !t ? '' : t.kind === 'col' ? `col:${t.date}` : t.kind === 'flip' ? `flip:${t.dir}` : t.kind === 'unscheduled' ? 'unscheduled' : `${t.kind}:${t.date}`;

type Source = 'grid' | 'drawer' | 'overdue';

const LONG_PRESS_MS = 300;
const TOUCH_SLOP = 10;
/** Read by the swipe / pinch gestures in index.tsx so they never fire during a token drag. */
export const dragGesture = { active: false, pending: false };
type DragState = { todo: Todo; source: Source; width: number; ghostKey: string };

type Ctx = {
  drag: DragState | null;
  target: DropTarget | null;
  settled: string | null; // todo id that just landed (plays the settle bounce)
  begin: (e: React.PointerEvent, todo: Todo, opts: { source: Source; itemKey: string; onClick: (r: DOMRect) => void }) => void;
  arming: string | null; // item key being long-pressed (touch): plays the pick-up wobble
};
const DragCtx = createContext<Ctx | null>(null);
export function useDrag() {
  const c = useContext(DragCtx);
  if (!c) throw new Error('useDrag outside DragProvider');
  return c;
}

function resolveTarget(x: number, y: number, grabY: number): DropTarget | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]');
  if (!el) return null;
  const kind = el.dataset.drop;
  const date = el.dataset.date ?? '';
  if (kind === 'day' || kind === 'allday') return { kind, date };
  if (kind === 'unscheduled') return { kind };
  if (kind === 'flip') return { kind, dir: Number(el.dataset.dir) || 1 };
  if (kind === 'col') {
    const r = el.getBoundingClientRect();
    const top = y - Math.min(grabY, 14); // the token's top edge marks the time
    const raw = ((top - r.top) / HOUR_PX) * 60;
    const minutes = Math.max(0, Math.min(24 * 60 - SNAP_MIN, Math.round(raw / SNAP_MIN) * SNAP_MIN));
    return { kind, date, minutes };
  }
  return null;
}

export function DragProvider({ children, onDrop, onFlip }: {
  children: ReactNode;
  onDrop: (todo: Todo, target: DropTarget) => boolean; // false = rejected (token flies home)
  onFlip: (dir: number) => void;
}) {
  const reduce = useReducedMotion();
  const [drag, setDrag] = useState<DragState | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const [arming, setArming] = useState<string | null>(null);
  const x = useMotionValue(0), y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 520, damping: 34, mass: 0.7 });
  const sy = useSpring(y, { stiffness: 520, damping: 34, mass: 0.7 });
  const vx = useVelocity(sx);
  const tiltRaw = useTransform(vx, (v) => Math.max(-14, Math.min(14, v / 80)) - 2);
  const tilt = useSpring(tiltRaw, { stiffness: 260, damping: 22 });
  const handlers = useRef({ onDrop, onFlip });
  handlers.current = { onDrop, onFlip };
  const live = useRef<{ targetK: string; flipTimer: number | null; raf: number | null; px: number; py: number; grabY: number } | null>(null);

  const begin: Ctx['begin'] = useCallback((e, todo, opts) => {
    if (e.button !== 0 || !e.isPrimary || live.current || dragGesture.pending) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const sx0 = e.clientX, sy0 = e.clientY;
    const grabX = Math.min(sx0 - rect.left, 60), grabY = sy0 - rect.top;
    const pid = e.pointerId;
    const touch = e.pointerType === 'touch';
    let started = false;
    let armed = !touch; // a finger must hold still first
    let holdTimer: number | null = null;
    let lastX = sx0, lastY = sy0;
    const width = Math.max(150, Math.min(240, rect.width));
    dragGesture.pending = true;

    const setT = (t: DropTarget | null) => {
      const L = live.current; if (!L) return;
      const k = targetKey(t) + (t?.kind === 'col' ? `@${t.minutes}` : '');
      if (k === L.targetK) return;
      L.targetK = k;
      setTarget(t);
      if (L.flipTimer) { clearTimeout(L.flipTimer); L.flipTimer = null; }
      if (t?.kind === 'flip') {
        const arm = () => { L.flipTimer = window.setTimeout(() => { handlers.current.onFlip(t.dir); arm(); }, 750); };
        arm();
      }
    };
    const autoscroll = () => {
      const L = live.current; if (!L) return;
      const under = document.elementFromPoint(L.px, L.py)?.closest<HTMLElement>('[data-autoscroll]');
      if (under) {
        const r = under.getBoundingClientRect(); const edge = 48;
        const dy = L.py < r.top + edge ? -(r.top + edge - L.py) / 3 : L.py > r.bottom - edge ? (L.py - (r.bottom - edge)) / 3 : 0;
        if (dy) { under.scrollTop += dy; setT(resolveTarget(L.px, L.py, L.grabY)); }
      }
      L.raf = requestAnimationFrame(autoscroll);
    };
    const start = (px: number, py: number) => {
      started = true;
      dragGesture.active = true;
      setArming(null);
      live.current = { targetK: '', flipTimer: null, raf: null, px, py, grabY };
      x.jump(rect.left); y.jump(rect.top); sx.jump(rect.left); sy.jump(rect.top);
      setReturning(false);
      setDrag({ todo, source: opts.source, width, ghostKey: opts.itemKey });
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
      live.current.raf = requestAnimationFrame(autoscroll);
      x.set(px - grabX); y.set(py - grabY);
      setT(resolveTarget(px, py, grabY));
    };
    if (touch) {
      setArming(opts.itemKey);
      holdTimer = window.setTimeout(() => {
        holdTimer = null;
        armed = true;
        try { navigator.vibrate?.(12); } catch { /* not supported (iOS) */ }
        start(lastX, lastY); // lift in place; the finger then carries it
      }, LONG_PRESS_MS);
    }
    // While a finger drag is live, swallow touchmove so the page/hour grid does not scroll under it.
    const touchMove = (ev: TouchEvent) => { if (started && ev.cancelable) ev.preventDefault(); };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      lastX = ev.clientX; lastY = ev.clientY;
      if (!armed) {
        // Moved before the long-press fired: it's a scroll or a swipe, not a pick-up.
        if (Math.hypot(ev.clientX - sx0, ev.clientY - sy0) > TOUCH_SLOP) finish(null, true);
        return;
      }
      if (!started) {
        if (Math.hypot(ev.clientX - sx0, ev.clientY - sy0) < 5) return;
        start(ev.clientX, ev.clientY);
      }
      ev.preventDefault();
      const L = live.current!; L.px = ev.clientX; L.py = ev.clientY;
      x.set(ev.clientX - grabX); y.set(ev.clientY - grabY);
      if (reduce) { sx.jump(ev.clientX - grabX); sy.jump(ev.clientY - grabY); }
      setT(resolveTarget(ev.clientX, ev.clientY, grabY));
    };
    const finish = (ev: PointerEvent | null, cancelled: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('touchmove', touchMove);
      el.removeEventListener('contextmenu', noMenu);
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      setArming(null);
      dragGesture.pending = false;
      dragGesture.active = false;
      if (!started) { if (!cancelled && ev) opts.onClick(rect); return; }
      const L = live.current; live.current = null;
      if (L?.flipTimer) clearTimeout(L.flipTimer);
      if (L?.raf) cancelAnimationFrame(L.raf);
      document.body.style.userSelect = ''; document.body.style.cursor = '';
      const t = cancelled || !ev ? null : resolveTarget(ev.clientX, ev.clientY, grabY);
      setTarget(null);
      const ok = t && t.kind !== 'flip' ? handlers.current.onDrop(todo, t) : false;
      if (ok) {
        setDrag(null);
        setSettled(todo.id);
        window.setTimeout(() => setSettled((s) => (s === todo.id ? null : s)), 700);
      } else {
        // Miss: the card flies back to where it was picked up, then disappears into its slot.
        setReturning(true);
        x.set(rect.left); y.set(rect.top);
        window.setTimeout(() => { setDrag(null); setReturning(false); }, reduce ? 0 : 260);
      }
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === pid) finish(ev, false); };
    // A browser pan steals the pointer before the long-press: just forget the press. After pick-up we
    // swallow touchmove, so a cancel then means the OS took the touch (call, notification): fly home.
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pid) finish(null, true); };
    const noMenu = (ev: Event) => ev.preventDefault(); // long-press must not open a context menu
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && started) { ev.stopPropagation(); finish(null, true); } };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    window.addEventListener('touchmove', touchMove, { passive: false });
    el.addEventListener('contextmenu', noMenu);
  }, [reduce, x, y, sx, sy]);

  useEffect(() => () => { document.body.style.userSelect = ''; document.body.style.cursor = ''; }, []);

  const value = useMemo(() => ({ drag, target, settled, begin, arming }), [drag, target, settled, begin, arming]);
  return (
    <DragCtx.Provider value={value}>
      {children}
      {drag && createPortal(
        <div data-view="schedule" className="pointer-events-none fixed inset-0 z-[80]" aria-hidden>
          <motion.div
            data-testid="drag-overlay"
            className="absolute left-0 top-0"
            style={{ x: sx, y: sy, rotate: reduce ? 0 : tilt, width: drag.width, transformOrigin: '30% 20%' }}
            initial={reduce ? false : { scale: 1 }}
            animate={reduce ? undefined : { scale: returning ? 1 : 1.08 }}
            transition={{ type: 'spring', stiffness: 420, damping: 22 }}
          >
            {(() => {
              const d = returning ? null : destination(drag.todo, target);
              return d && (
                <motion.div
                  key={d.text}
                  data-testid="drag-destination"
                  className={`sched-dest font-display ${d.bad ? 'is-bad' : ''}`}
                  initial={reduce ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.12 }}
                >
                  {d.text}
                </motion.div>
              );
            })()}
            <TokenFace todo={drag.todo} variant="card" lifted />
          </motion.div>
        </div>,
        document.body,
      )}
    </DragCtx.Provider>
  );
}
