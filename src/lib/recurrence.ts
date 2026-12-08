import { addDays, addMonths, addWeeks, addYears } from 'date-fns';

// Recurrence values stored in todos.recurrence (text):
//   'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'
//   'monthly-nth:<n>:<dow>'  n = 1..4 or -1 (last), dow = 0 (Sun) .. 6 (Sat)
//   e.g. 'monthly-nth:1:6' = every first Saturday of the month.
//   'repeatable'  = do it as often as you like (Deck "Fun" cards, habits). No due date; completing never
//                   closes it: times_completed +1 and completed_at = now.
// Keep in sync with supabase/functions/agent/tools.ts (validRecurrence).

export const SIMPLE_RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'repeatable'] as const;
export const REPEATABLE = 'repeatable';
const NTH_RE = /^monthly-nth:(-1|[1-4]):([0-6])$/;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORD: Record<string, string> = { '1': '1st', '2': '2nd', '3': '3rd', '4': '4th', '-1': 'last' };

/** Any recurrence at all (including 'repeatable'). */
export function isRecurring(rec?: string | null): boolean {
  return !!rec && rec !== 'none';
}

/** 'repeatable': completing it counts a play and never closes it. */
export function isRepeatable(rec?: string | null): boolean {
  return rec === REPEATABLE;
}

/** A date-driven recurrence (daily..yearly, monthly-nth): completing moves the due date forward. */
export function isScheduledRecurrence(rec?: string | null): boolean {
  return isRecurring(rec) && !isRepeatable(rec);
}

export function isValidRecurrence(rec: string): boolean {
  return (SIMPLE_RECURRENCES as readonly string[]).includes(rec) || NTH_RE.test(rec);
}

/** The nth weekday of `month` (local time), keeping the time of day of `timeFrom`. */
function nthWeekday(year: number, month: number, n: number, dow: number, timeFrom: Date): Date {
  const h = timeFrom.getHours(), m = timeFrom.getMinutes();
  if (n === -1) {
    const last = new Date(year, month + 1, 0, h, m);
    return addDays(last, -((last.getDay() - dow + 7) % 7));
  }
  const first = new Date(year, month, 1, h, m);
  return addDays(first, ((dow - first.getDay() + 7) % 7) + (n - 1) * 7);
}

/** Next due date after `current` for the given recurrence. Time of day is preserved. ('repeatable' has none: returns current.) */
export function nextDueDate(current: Date, rec?: string | null): Date {
  switch (rec) {
    case 'daily': return addDays(current, 1);
    case 'weekly': return addWeeks(current, 1);
    case 'monthly': return addMonths(current, 1);
    case 'yearly': return addYears(current, 1);
  }
  const m = rec ? NTH_RE.exec(rec) : null;
  if (m) {
    const n = Number(m[1]), dow = Number(m[2]);
    let next = nthWeekday(current.getFullYear(), current.getMonth(), n, dow, current);
    if (next <= current) next = nthWeekday(current.getFullYear(), current.getMonth() + 1, n, dow, current);
    return next;
  }
  return current;
}

/** 'monthly-nth:<n>:<dow>' for the weekday `date` falls on (e.g. the 1st Saturday). 5th weeks map to 'last'. */
export function nthRecurrenceFor(date: Date): string {
  const n = Math.ceil(date.getDate() / 7);
  return `monthly-nth:${n >= 5 ? -1 : n}:${date.getDay()}`;
}

export function recurrenceLabel(rec?: string | null): string {
  if (!rec || rec === 'none') return 'None';
  if (rec === REPEATABLE) return 'Repeatable';
  const m = NTH_RE.exec(rec);
  if (m) return `Monthly (${ORD[m[1]]} ${DAYS[Number(m[2])]})`;
  return rec.charAt(0).toUpperCase() + rec.slice(1);
}

/** True when the due date carries a time of day (anything but local midnight). */
export function hasDueTime(iso?: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return d.getHours() !== 0 || d.getMinutes() !== 0;
}

/** `date` with the time of day set from 'HH:mm' (empty = local midnight, i.e. no time). */
export function withTime(date: Date, hhmm: string): Date {
  const d = new Date(date);
  const [h, m] = hhmm ? hhmm.split(':').map(Number) : [0, 0];
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}
