// Running practice timer inside the Skill Tree view: a compact pill (visible from the map and the ledger,
// whichever skill is selected) and the long-session dialog that asks to confirm or trim a forgotten timer.
import { useState } from 'react';
import { motion } from 'motion/react';
import { Square, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { INTENSITY_LABELS } from '@/lib/skills';
import { MAX_SESSION_MIN, elapsedMs, fmtClock, useSkillTimer, useTick } from '@/lib/skill-timer';

export function TimerPill({ narrow, top, rightInset = 0, onOpen, onStop, onCancel }: {
  narrow: boolean; top: number; rightInset?: number; onOpen: (id: string) => void; onStop: () => void; onCancel: () => void;
}) {
  const t = useSkillTimer();
  useTick(!!t, 1000);
  if (!t) return null;
  const hue = t.hue;
  return (
    <motion.div
      data-testid="timer-pill"
      initial={{ y: -16, opacity: 0, scale: 0.96 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -16, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      className={`absolute z-[15] flex items-center gap-1 rounded-full border py-1 pl-3 pr-1 text-sm ${narrow ? 'left-3 right-3' : '-translate-x-1/2'}`}
      style={{ top, left: narrow ? undefined : `calc(50% - ${rightInset / 2}px)`, borderColor: `oklch(0.7 0.13 ${hue} / 0.7)`, background: 'oklch(0.13 0.025 285 / 0.92)', boxShadow: `0 6px 24px -8px oklch(0.05 0.02 280), 0 0 18px -6px oklch(0.7 0.15 ${hue} / 0.7)` }}
    >
      <span aria-hidden className="mr-1 h-2 w-2 shrink-0 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: `oklch(0.8 0.15 ${hue})`, boxShadow: `0 0 8px oklch(0.8 0.15 ${hue})` }} />
      <button className="sk-row flex min-w-0 flex-1 items-baseline gap-2 text-left" onClick={() => onOpen(t.skillId)} title="Show this skill">
        <span className="min-w-0 truncate" style={{ color: `oklch(0.92 0.06 ${hue})` }}>{t.skillName}</span>
        <span className="hidden text-[11px] text-muted-foreground sm:inline">{INTENSITY_LABELS[t.intensity - 1]}</span>
        <span className="font-display text-lg tabular-nums" style={{ color: `oklch(0.9 0.1 ${hue})` }}>{fmtClock(elapsedMs(t))}</span>
      </button>
      <button onClick={onStop} data-testid="pill-stop" title="Stop and log" aria-label="Stop and log"
        className="sk-btn tactile ml-1 flex h-8 items-center gap-1 rounded-full px-3 font-display text-sm"
        style={{ background: `oklch(0.72 0.14 ${hue})`, color: 'oklch(0.14 0.02 285)' }}>
        <Square size={11} fill="currentColor" /> Stop
      </button>
      <button onClick={onCancel} data-testid="pill-cancel" title="Cancel: discard, no XP" aria-label="Cancel timer (no XP)"
        className="sk-btn tactile grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-white/10 hover:text-foreground">
        <X size={15} />
      </button>
    </motion.div>
  );
}

/** Shown on Stop when a session ran longer than LONG_SESSION_MIN: confirm, trim, discard or keep going. */
export function LongSessionDialog({ open, minutes, skill, onLog, onDiscard, onKeep }: {
  open: boolean; minutes: number; skill: string;
  onLog: (minutes: number) => void; onDiscard: () => void; onKeep: () => void;
}) {
  const [value, setValue] = useState('');
  const max = Math.min(minutes, MAX_SESSION_MIN);
  const n = value === '' ? max : Math.max(1, Math.min(MAX_SESSION_MIN, Math.round(Number(value) || 0)));
  const h = (m: number) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setValue(''); onKeep(); } }}>
      <DialogContent className="grid-cols-1 sm:max-w-md" data-testid="long-session">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">That was a long one</DialogTitle>
          <DialogDescription>
            The {skill} timer ran for {h(minutes)}. If you forgot it, log only the time you actually practised.
            {minutes > MAX_SESSION_MIN && ` One entry holds at most ${MAX_SESSION_MIN / 60} hours.`}
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 text-sm">
          Log
          <input type="number" inputMode="numeric" min={1} max={MAX_SESSION_MIN} value={value === '' ? String(max) : value}
            onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ''))} data-testid="long-minutes"
            className="w-24 rounded-md border border-white/15 bg-black/30 px-2 py-1.5 text-base sm:text-sm" aria-label="Minutes to log" />
          minutes
        </label>
        <div className="flex flex-wrap gap-2">
          {[30, 60, 90, 120].filter((m) => m < max).map((m) => (
            <button key={m} onClick={() => setValue(String(m))} className="sk-chip rounded-md bg-white/5 px-2.5 py-1 text-xs hover:bg-white/10">{m} min</button>
          ))}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button onClick={() => { setValue(''); onKeep(); }} className="min-h-11 rounded-md px-3 text-sm text-muted-foreground hover:bg-white/5">Keep running</button>
          <button onClick={() => { setValue(''); onDiscard(); }} className="min-h-11 rounded-md border border-white/15 px-3 text-sm hover:bg-white/5" data-testid="long-discard">Discard (no XP)</button>
          <button onClick={() => { setValue(''); onLog(n); }} data-testid="long-log"
            className="min-h-11 rounded-md bg-[hsl(var(--view-accent))] px-4 font-display text-base text-[oklch(0.14_0.02_285)]">Log {n} min</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
