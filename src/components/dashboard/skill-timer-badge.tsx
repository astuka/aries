// Compact "a practice timer is running" indicator for the app shell (sidebar rail / phone More sheet), so a
// timer started in the Skill Tree stays visible from every other view of the same tab. It is a real link to
// the skill (middle click opens it in a new tab, which will NOT carry the timer: sessionStorage is per tab).
import { Timer } from 'lucide-react';
import { viewLink } from '@/lib/app-nav';
import { elapsedMs, fmtClock, fmtShort, useSkillTimer, useTick } from '@/lib/skill-timer';
import { INTENSITY_LABELS } from '@/lib/skills';
import { cn } from '@/lib/utils';

export function useRunningTimer() {
  const t = useSkillTimer();
  useTick(!!t, 1000);
  return t ? { t, ms: elapsedMs(t) } : null;
}

/** Sidebar item: icon + short elapsed time in the collapsed rail, name + clock when expanded. */
export function SkillTimerRailItem({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const run = useRunningTimer();
  if (!run) return null;
  const { t, ms } = run;
  return (
    <a
      {...viewLink('skills', { skill: t.skillId }, onNavigate)}
      data-testid="skill-timer-rail"
      data-view="skills"
      title={`${t.skillName} timer · ${fmtClock(ms)} · ${INTENSITY_LABELS[t.intensity - 1]}. Open the Skill Tree to stop or cancel it.`}
      className={cn(
        'skill-timer-rail relative flex items-center rounded-md text-[hsl(var(--view-accent))] ring-1 ring-[hsl(var(--view-accent)/0.45)] bg-[hsl(var(--view-accent)/0.12)] hover:bg-[hsl(var(--view-accent)/0.22)]',
        collapsed ? 'h-11 w-9 flex-col justify-center gap-0.5 pointer-coarse:w-11' : 'h-9 w-full gap-2 px-2 pointer-coarse:h-11',
      )}
    >
      <span aria-hidden className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-[hsl(var(--view-accent))] motion-reduce:animate-none" />
      <Timer className="h-4 w-4 shrink-0" />
      {collapsed
        ? <span className="text-[9.5px] font-semibold leading-none tabular-nums">{fmtShort(ms)}</span>
        : <><span className="min-w-0 flex-1 truncate text-sm">{t.skillName}</span><span className="text-xs tabular-nums">{fmtClock(ms)}</span></>}
    </a>
  );
}

/** More-sheet row on phones. */
export function SkillTimerSheetRow({ onNavigate }: { onNavigate?: () => void }) {
  const run = useRunningTimer();
  if (!run) return null;
  const { t, ms } = run;
  return (
    <a
      {...viewLink('skills', { skill: t.skillId }, onNavigate)}
      data-view="skills"
      data-testid="skill-timer-sheet"
      className="flex min-h-[52px] items-center gap-3 rounded-xl border border-[hsl(var(--view-accent)/0.5)] bg-[hsl(var(--view-accent)/0.12)] px-4 text-[15px] text-foreground active:bg-white/5"
    >
      <Timer className="h-5 w-5 shrink-0 view-accent" />
      <span className="min-w-0 flex-1 truncate">{t.skillName} <span className="text-muted-foreground">· {INTENSITY_LABELS[t.intensity - 1]}</span></span>
      <span className="font-display text-lg tabular-nums view-accent">{fmtClock(ms)}</span>
    </a>
  );
}
