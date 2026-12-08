// Schedule view helpers: date math (local time; the app runs in America/Los_Angeles), recurring
// projections, context emblems and the lane layout for timed tokens.
import {
  addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, isSameDay, startOfDay, startOfMonth,
  startOfWeek, subMonths, subWeeks,
} from 'date-fns';
import {
  Briefcase, Coins, Dumbbell, Gamepad2, Gem, Gift, Home, Hourglass, Laptop, Phone, Scroll, ShoppingCart,
  Sword, Shield, Flame, Feather, Compass, Leaf, BookOpen, Users, Car, type LucideIcon,
} from 'lucide-react';
import type { Todo } from '@/lib/types';
import { isRecurring, nextDueDate, hasDueTime } from '@/lib/recurrence';

export type Zoom = 'month' | 'week' | 'day';
export const ZOOMS: Zoom[] = ['month', 'week', 'day'];
export const HOUR_PX = 52;
export const TOKEN_MIN = 45; // a timed token covers 45 minutes visually (todos carry no duration)
export const SNAP_MIN = 15;

export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
export const parseDayKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };

export type Item = {
  key: string;
  todo: Todo;
  date: Date;
  timed: boolean;
  ghost: boolean;   // projected future occurrence of a recurring todo (not draggable)
  done: boolean;
  overdue: boolean;
};

export function visibleRange(zoom: Zoom, anchor: Date): { start: Date; end: Date } {
  if (zoom === 'month') return { start: startOfWeek(startOfMonth(anchor)), end: endOfWeek(endOfMonth(anchor)) };
  if (zoom === 'week') return { start: startOfWeek(anchor), end: endOfWeek(anchor) };
  return { start: startOfDay(anchor), end: addDays(startOfDay(anchor), 1) };
}

export function stepAnchor(zoom: Zoom, anchor: Date, dir: number): Date {
  if (zoom === 'month') return dir > 0 ? addMonths(anchor, 1) : subMonths(anchor, 1);
  if (zoom === 'week') return dir > 0 ? addWeeks(anchor, 1) : subWeeks(anchor, 1);
  return addDays(anchor, dir);
}

/** Real occurrences plus ghosted projections of recurring todos (today onward) inside [start, end]. */
export function buildItems(todos: Todo[], start: Date, end: Date, now = new Date()): Item[] {
  const today = startOfDay(now);
  const out: Item[] = [];
  for (const t of todos) {
    if (!t.dueDate) continue;
    const due = new Date(t.dueDate);
    if (isNaN(due.getTime())) continue;
    const timed = hasDueTime(t.dueDate);
    const done = !!t.completed && !isRecurring(t.recurrence);
    if (t.completed && isRecurring(t.recurrence)) continue;
    if (due >= start && due < end) {
      out.push({ key: t.id, todo: t, date: due, timed, ghost: false, done, overdue: !done && (due < today || (timed && due < now)) });
    }
    if (!done && isRecurring(t.recurrence)) {
      let cur = due;
      for (let i = 0; i < 400; i++) {
        const nx = nextDueDate(cur, t.recurrence);
        if (nx.getTime() <= cur.getTime()) break; // 'repeatable' and unknown values don't advance
        cur = nx;
        if (cur >= end) break;
        if (cur < start || cur < today) continue;
        out.push({ key: `${t.id}@${cur.getTime()}`, todo: t, date: cur, timed, ghost: true, done: false, overdue: false });
      }
    }
  }
  return out.sort(compareItems);
}

const PRI: Record<string, number> = { high: 0, medium: 1, low: 2 };
export function compareItems(a: Item, b: Item) {
  if (a.done !== b.done) return a.done ? 1 : -1;
  if (a.timed !== b.timed) return a.timed ? 1 : -1; // all-day first
  if (a.timed && a.date.getTime() !== b.date.getTime()) return a.date.getTime() - b.date.getTime();
  if (a.ghost !== b.ghost) return a.ghost ? 1 : -1;
  return (PRI[a.todo.priority ?? ''] ?? 3) - (PRI[b.todo.priority ?? ''] ?? 3) || a.todo.title.localeCompare(b.todo.title);
}

export function itemsOn(items: Item[], d: Date) { return items.filter((i) => isSameDay(i.date, d)); }

// ── Context emblems: an icon + heraldic tint per context (stable hash for unknown ones). ──
const KNOWN: Record<string, LucideIcon> = {
  home: Home, work: Briefcase, office: Briefcase, finance: Coins, money: Coins, bills: Coins, phone: Phone,
  calls: Phone, errands: ShoppingCart, shopping: ShoppingCart, computer: Laptop, laptop: Laptop, health: Dumbbell,
  gym: Dumbbell, fitness: Dumbbell, fun: Gamepad2, games: Gamepad2, wishlist: Gift, delay: Hourglass,
  'general context': Scroll, reading: BookOpen, study: BookOpen, social: Users, family: Users, car: Car, garden: Leaf,
};
const SPARE: LucideIcon[] = [Sword, Shield, Gem, Flame, Feather, Compass, Leaf, BookOpen];
// Muted heraldic hues (HSL triplets) that read on parchment and on the dark panel.
const TINTS = ['214 52% 50%', '18 60% 48%', '150 34% 38%', '352 44% 44%', '44 70% 44%', '268 36% 52%', '188 38% 40%', '30 40% 42%'];

function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

export function contextStyle(ctx?: string | null): { icon: LucideIcon; tint: string; label: string } {
  const label = ctx || 'General Context';
  const k = label.toLowerCase();
  const h = hash(k);
  return { icon: KNOWN[k] ?? SPARE[h % SPARE.length], tint: TINTS[h % TINTS.length], label };
}

export function timeLabel(d: Date) { return d.getMinutes() ? format(d, 'h:mmaaa') : format(d, 'haaa'); }

/** Lane layout for timed items in one day column (items overlapping within TOKEN_MIN share the width). */
export function layoutLanes(items: Item[]): Map<string, { lane: number; lanes: number }> {
  const res = new Map<string, { lane: number; lanes: number }>();
  const sorted = [...items].sort((a, b) => a.date.getTime() - b.date.getTime());
  let cluster: Item[] = []; let clusterEnd = -1; let laneEnds: number[] = [];
  const flush = () => { const n = laneEnds.length; for (const it of cluster) res.get(it.key)!.lanes = n; cluster = []; laneEnds = []; };
  for (const it of sorted) {
    const s = it.date.getHours() * 60 + it.date.getMinutes(); const e = s + TOKEN_MIN;
    if (cluster.length && s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane < 0) { lane = laneEnds.length; laneEnds.push(e); } else laneEnds[lane] = e;
    res.set(it.key, { lane, lanes: 1 }); cluster.push(it); clusterEnd = Math.max(clusterEnd, e);
  }
  flush();
  return res;
}

/** New due date for a drop: on a day (keep time), on an all-day strip (date only), at minutes (timed). */
export function dropDate(prev: string | null | undefined, day: Date, mode: 'keep' | 'allday' | number): Date {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  if (mode === 'keep') {
    if (prev && hasDueTime(prev)) { const p = new Date(prev); d.setHours(p.getHours(), p.getMinutes(), 0, 0); }
  } else if (typeof mode === 'number') {
    const m = Math.max(SNAP_MIN, Math.min(24 * 60 - SNAP_MIN, mode)); // 00:00 would mean "no time"
    d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  }
  return d;
}

export function describeDue(d: Date | null): string {
  if (!d) return 'no date';
  const t = d.getHours() || d.getMinutes() ? `, ${format(d, 'h:mm a')}` : ' (all day)';
  return format(d, 'EEE MMM d') + t;
}
