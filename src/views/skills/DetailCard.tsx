// Side card for the selected node: level, XP bar, sharpness, sparkline, quick practice log, milestones, history.
import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { X, Flame, Clock, Gem, Trash2, Plus, Lock, Star, Check, Anchor, Play, Square, ChevronDown, Timer } from 'lucide-react';
import { elapsedMs, fmtClock, patchTimer, sessionMinutes, startTimer, useSkillTimer, useTick } from '@/lib/skill-timer';
import {
  FRAMEWORKS, INTENSITY_HINTS, INTENSITY_LABELS, intensityMult, dailyCredit, dayKey, fmtAgo, fmtHours, nodeColour, sharpnessLabel, xpForLevel,
  type ComputedNode, type SkillEvent, type SkillParams,
} from '@/lib/skills';
import { iconFor } from './icons';
import { MapSheet } from './MapSheet';

type Props = {
  node: ComputedNode;
  nodes: Record<string, ComputedNode>;
  events: (SkillEvent & { id: string })[];
  params: SkillParams;
  editing: boolean;
  /** Render as a draggable bottom sheet (phones / iPad portrait) instead of the right-hand card. */
  sheet?: boolean;
  width?: number;
  onClose: () => void;
  onLog: (minutes: number, intensity: number, note: string) => Promise<void>;
  onMilestone: (name: string, framework: string | null, level: string | null, unlock: number | null, achieved: boolean) => Promise<void>;
  onAchieve: (id: string) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onSelect: (id: string) => void;
  onUpdate: (patch: Record<string, unknown>) => Promise<void>;
  onAddChild: (name: string) => Promise<void>;
  onArchive: () => Promise<void>;
  onAdjust: (hours: number, note: string) => Promise<void>;
  /** Stop the running timer and log it (the parent handles the long-session check and level-up). */
  onTimerStop: () => void;
  /** Discard the running timer (no XP). */
  onTimerCancel: () => void;
};

const MINUTES = [15, 30, 45, 60, 90, 120];

export function DetailCard(p: Props) {
  const n = p.node; const s = n.stats; const hue = n.hueResolved;
  const col = nodeColour(s, hue, p.params);
  const root = (() => { let cur = n; let g = 0; while (cur.parent_id && p.nodes[cur.parent_id] && !cur.icon && g++ < 30) cur = p.nodes[cur.parent_id]; return cur; })();
  const Icon = iconFor(root.name, root.icon);
  const accent = `oklch(0.82 0.13 ${hue})`;
  const [minutes, setMinutes] = useState(30);
  const timer = useSkillTimer();
  const mine = timer?.skillId === n.id ? timer : null;
  useTick(!!mine, 1000);
  const [pickIntensity, setPickIntensity] = useState(() => Number(localStorage.getItem('aries.skills.intensity')) || 3);
  // While this skill's timer runs, the attention chips edit the running timer.
  const intensity = mine ? mine.intensity : pickIntensity;
  const setIntensity = (i: number) => {
    setPickIntensity(i);
    try { localStorage.setItem('aries.skills.intensity', String(i)); } catch { /* preference only */ }
    if (mine) patchTimer({ intensity: i });
  };
  const [pastOpen, setPastOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msOpen, setMsOpen] = useState(false);
  const [ms, setMs] = useState({ name: '', framework: '', level: '', unlock: '', achieved: false });
  const [childName, setChildName] = useState('');
  const [prior, setPrior] = useState('');

  const ids = useMemo(() => {
    const out = new Set<string>([n.id]); const stack = [...n.childIds];
    while (stack.length && out.size < 500) { const c = stack.pop()!; if (out.has(c)) continue; out.add(c); stack.push(...(p.nodes[c]?.childIds ?? [])); }
    return out;
  }, [n.id, n.childIds, p.nodes]);
  const history = useMemo(() => p.events.filter((e) => ids.has(e.skill_id)).slice(-12).reverse(), [p.events, ids]);
  const spark = useMemo(() => {
    const out: { k: string; v: number }[] = [];
    for (let i = 29; i >= 0; i--) { const k = dayKey(new Date(Date.now() - i * 86400000).toISOString()); out.push({ k, v: s.daily[k] ?? 0 }); }
    return out;
  }, [s.daily]);
  const sparkMax = Math.max(30, ...spark.map((d) => d.v));
  const thirty = spark.reduce((a, d) => a + d.v, 0);
  const milestones = n.childIds.map((c) => p.nodes[c]).filter((c) => c && c.kind === 'milestone');
  const subskills = n.childIds.map((c) => p.nodes[c]).filter((c) => c && c.kind !== 'milestone');
  const parent = n.parent_id ? p.nodes[n.parent_id] : null;
  const preview = Math.round(dailyCredit(minutes * intensityMult(intensity, p.params), p.params));
  const runMs = mine ? elapsedMs(mine) : 0;
  const runMin = mine ? sessionMinutes(mine) : 0;
  const runXp = Math.round(dailyCredit(runMin * intensityMult(intensity, p.params), p.params));

  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };

  const log = (m: number) => run(() => p.onLog(m, intensity, note).then(() => setNote('')));
  const frame = { borderColor: `oklch(0.6 0.1 ${hue} / 0.5)`, background: 'linear-gradient(180deg, oklch(0.19 0.03 285), oklch(0.14 0.02 285))' };

  const chip = (on: boolean) => ({ background: on ? `oklch(0.7 0.13 ${hue})` : 'oklch(0.25 0.02 285)', color: on ? 'oklch(0.15 0.02 285)' : undefined });
  const attention = (
              <div className="mb-2 grid grid-cols-4 gap-1" role="radiogroup" aria-label="Attention level">
                {INTENSITY_LABELS.map((l, i) => (
                  <button key={l} role="radio" aria-checked={intensity === i + 1} title={INTENSITY_HINTS[i]} onClick={() => setIntensity(i + 1)} data-testid={`attention-${i + 1}`}
                    className="sk-chip tactile rounded-md px-1 py-1.5 text-[11px] leading-tight"
                    style={{ background: intensity === i + 1 ? `oklch(${0.45 + i * 0.1} 0.13 ${hue})` : 'oklch(0.22 0.02 285)', color: intensity === i + 1 && i >= 2 ? 'oklch(0.14 0.02 285)' : undefined }}>
                    <span className="block">{'◆'.repeat(i + 1)}</span>{l}
                  </button>
                ))}
              </div>
  );
  const otherTimer = timer && !mine ? timer : null;
  const logBlock = n.kind === 'milestone' ? null : (
            <div className="rounded-lg border p-3" data-testid="practice-timer" style={{ borderColor: mine ? `oklch(0.7 0.13 ${hue} / 0.8)` : `oklch(0.5 0.08 ${hue} / 0.35)`, background: 'oklch(0.12 0.02 285 / 0.6)', boxShadow: mine ? `0 0 24px -8px oklch(0.7 0.15 ${hue} / 0.7)` : undefined }}>
              <div className="mb-2 flex items-center gap-2 font-display text-base" style={{ color: accent }}>
                <Timer size={16} /> {mine ? 'Practising' : 'Practice timer'}
                <span className="ml-auto font-sans text-[11px] text-muted-foreground">attention</span>
              </div>
              {attention}
              <div className="mb-2 text-[11px] text-muted-foreground">{INTENSITY_HINTS[intensity - 1]}</div>
              {mine ? (<>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <motion.div className="font-display text-4xl tabular-nums leading-none" data-testid="timer-clock" style={{ color: `oklch(0.93 0.08 ${hue})`, textShadow: `0 0 14px oklch(0.75 0.15 ${hue} / 0.6)` }}
                    animate={{ opacity: [1, 0.82, 1] }} transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}>{fmtClock(runMs)}</motion.div>
                  <div className="text-right text-[11px] text-muted-foreground">{runMin > 0 ? <>{runMin} min · <span style={{ color: accent }}>+{runXp} XP</span></> : 'under a minute'}</div>
                </div>
                <input value={mine.note} onChange={(e) => patchTimer({ note: e.target.value })} placeholder="What are you working on? (optional)"
                  className="mb-2 w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs" aria-label="Note" />
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <button onClick={p.onTimerStop} data-testid="timer-stop"
                    className="tactile flex min-h-11 items-center justify-center gap-2 rounded-md py-2 font-display text-base"
                    style={{ background: `linear-gradient(180deg, oklch(0.78 0.14 ${hue}), oklch(0.6 0.13 ${hue}))`, color: 'oklch(0.14 0.02 285)', boxShadow: `0 4px 14px -4px oklch(0.7 0.15 ${hue} / 0.6)` }}>
                    <Square size={14} fill="currentColor" /> Stop &amp; log
                  </button>
                  <button onClick={p.onTimerCancel} data-testid="timer-cancel" title="Discard this session: no XP"
                    className="tactile min-h-11 rounded-md border border-white/15 px-3 text-sm text-muted-foreground hover:bg-white/10 hover:text-foreground">
                    Cancel
                  </button>
                </div>
                <div className="mt-1.5 text-[10.5px] leading-snug text-muted-foreground">Keeps running while you use other tabs of Aries or other apps. Closing this browser tab cancels it.</div>
              </>) : (<>
                <button disabled={!!otherTimer} data-testid="timer-start"
                  onClick={() => startTimer({ skillId: n.id, skillName: n.name, hue, intensity })}
                  className="tactile flex min-h-12 w-full items-center justify-center gap-2 rounded-md py-2 font-display text-lg disabled:opacity-45"
                  style={{ background: `linear-gradient(180deg, oklch(0.78 0.14 ${hue}), oklch(0.6 0.13 ${hue}))`, color: 'oklch(0.14 0.02 285)', boxShadow: `0 4px 14px -4px oklch(0.7 0.15 ${hue} / 0.6)` }}>
                  <Play size={16} fill="currentColor" /> Start timer
                </button>
                {otherTimer && (
                  <div className="mt-1.5 text-[11px] text-muted-foreground">
                    A timer is running on <button className="underline" style={{ color: accent }} onClick={() => p.onSelect(otherTimer.skillId)}>{otherTimer.skillName}</button>. Stop or cancel it first.
                  </div>
                )}
              </>)}

              {/* secondary: log practice that already happened (no timer) */}
              <button onClick={() => setPastOpen((v) => !v)} aria-expanded={pastOpen} data-testid="log-past-toggle"
                className="sk-row mt-2 flex w-full items-center gap-1 text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground">
                <ChevronDown size={13} className={`transition-transform ${pastOpen ? 'rotate-180' : ''}`} /> Log past practice
              </button>
              {pastOpen && (
                <div className="mt-1.5">
                  <div className="mb-2 flex flex-wrap gap-1">
                    {MINUTES.map((m) => (
                      <button key={m} onClick={() => setMinutes(m)} className="sk-chip tactile rounded-md px-2 py-1 text-xs" style={chip(minutes === m)}>{m}m</button>
                    ))}
                    <input type="number" inputMode="numeric" min={1} max={720} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(720, Number(e.target.value) || 1)))}
                      className="w-16 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-xs" aria-label="Minutes" />
                  </div>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you work on? (optional)" enterKeyHint="send"
                    className="mb-2 w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs" onKeyDown={(e) => { if (e.key === 'Enter') { log(minutes); (e.target as HTMLInputElement).blur(); } }} />
                  <button disabled={busy} onClick={() => log(minutes)}
                    className="tactile min-h-11 w-full rounded-md border py-2 font-display text-base disabled:opacity-50" data-testid="log-practice"
                    style={{ borderColor: `oklch(0.6 0.1 ${hue} / 0.5)`, background: `oklch(0.3 0.06 ${hue})`, color: `oklch(0.95 0.06 ${hue})` }}>
                    Log {minutes} min · +{preview} XP
                  </button>
                </div>
              )}
            </div>
  );

  const content = (<>
      {/* header */}
      <div data-sheet-drag={p.sheet ? '' : undefined} className={`relative flex items-start gap-3 border-b px-4 pb-3 ${p.sheet ? 'touch-none pt-1' : 'pt-4'}`} style={{ borderColor: `oklch(0.5 0.08 ${hue} / 0.3)` }}>
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg" style={{ background: col.fill, boxShadow: `inset 0 1px 0 oklch(1 0 0 / 0.3), 0 0 ${8 + 18 * s.glow}px oklch(0.75 0.15 ${hue} / ${0.2 + 0.5 * s.glow})` }}>
          {n.kind === 'milestone' ? (n.status === 'achieved' ? <Star size={22} color={col.text} /> : <Lock size={20} color="oklch(0.8 0.02 280)" />) : <Icon size={22} color={col.text} />}
        </div>
        <div className="min-w-0 flex-1">
          {parent && <button className="text-[11px] uppercase tracking-widest opacity-60 hover:opacity-100" style={{ color: accent }} onClick={() => p.onSelect(parent.id)}>{parent.name} ›</button>}
          <h2 className="font-display truncate text-2xl leading-tight" style={{ color: `oklch(0.95 0.05 ${hue})` }}>{n.name}</h2>
          <div className="text-xs text-muted-foreground">
            {n.kind === 'milestone' ? (n.status === 'achieved' ? 'Milestone achieved' : n.status === 'available' ? 'Milestone available' : `Locked until ${parent?.name ?? 'parent'} Lv ${n.unlock_level}`) : `${s.stage}${s.anchorLabel ? ` · anchored by ${s.anchorLabel}` : ''}`}
          </div>
        </div>
        <button onClick={p.onClose} className="sk-close rounded p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground" aria-label="Close"><X size={18} /></button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3" style={p.sheet ? { paddingBottom: 24 } : undefined}>
        {n.kind !== 'milestone' && (
          <>
            {/* level + xp bar */}
            <div className="flex items-end gap-3">
              <motion.div key={s.level} className="font-display text-5xl leading-none" style={{ color: accent, textShadow: `0 0 ${12 * s.glow}px oklch(0.8 0.15 ${hue})` }}
                initial={{ scale: 1.6, filter: 'brightness(2)' }} animate={{ scale: 1, filter: 'brightness(1)' }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}>
                {s.xp > 0 ? s.level : '—'}
              </motion.div>
              <div className="flex-1 pb-1">
                <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
                  <span>{Math.round(s.xp).toLocaleString()} XP</span>
                  <span>Lv {s.level + 1} at {Math.round(xpForLevel(s.level + 1, p.params)).toLocaleString()}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-black/50 ring-1 ring-white/5">
                  <motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg, oklch(0.6 0.12 ${hue}), oklch(0.88 0.14 ${hue}))` }}
                    initial={false} animate={{ width: `${Math.max(2, s.progress * 100)}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">{Math.round(s.xpForNext - s.xpIntoLevel).toLocaleString()} XP to go · {fmtHours(s.hours)} total</div>
              </div>
            </div>

            {/* phones: the practice form sits right under the level so the half-height sheet shows it */}
            {p.sheet && logBlock}

            {/* stat chips */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat icon={<Gem size={14} />} label={s.xp > 0 ? sharpnessLabel(s.sharpness) : 'Unpractised'} value={s.xp > 0 ? `${Math.round(s.sharpness * 100)}%` : '—'} title={`Sharpness: forgetting curve since last practice. Stability ${Math.round(s.stabilityDays)} days (time until it drops to 90%). Rust never removes XP.`} hue={hue} bar={s.sharpness} />
              <Stat icon={<Flame size={14} />} label="Streak" value={`${s.streak}d`} title={`Best ${s.bestStreak} days · ${s.practiceDays} practice days`} hue={hue} />
              <Stat icon={<Clock size={14} />} label="Last" value={fmtAgo(s.daysSince)} title={s.lastPracticed ?? ''} hue={hue} />
            </div>

            {/* sparkline */}
            <div>
              <div className="mb-1 flex justify-between text-[11px] uppercase tracking-wider text-muted-foreground"><span>Last 30 days</span><span>{fmtHours(thirty / 60)} credited</span></div>
              <svg viewBox="0 0 300 44" className="h-11 w-full" aria-label="Practice over the last 30 days">
                {spark.map((d, i) => {
                  const h = d.v > 0 ? Math.max(3, (d.v / sparkMax) * 40) : 1.5;
                  return <rect key={d.k} x={i * 10 + 1} y={44 - h} width={8} height={h} rx={1.5} fill={d.v > 0 ? `oklch(${0.55 + 0.35 * (d.v / sparkMax)} 0.13 ${hue})` : 'oklch(0.3 0.01 280)'}><title>{`${d.k}: ${Math.round(d.v)} XP`}</title></rect>;
                })}
              </svg>
            </div>

            {!p.sheet && logBlock}

            {/* sub-skills */}
            {subskills.length > 0 && (
              <Section title="Sub-skills">
                {subskills.map((c) => (
                  <button key={c.id} onClick={() => p.onSelect(c.id)} className="sk-row flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-white/5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: nodeColour(c.stats, c.hueResolved, p.params).fill }} />
                    <span className="flex-1 truncate">{c.name}</span>
                    <span className="font-display text-xs" style={{ color: accent }}>{c.stats.xp > 0 ? `Lv ${c.stats.level}` : '—'}</span>
                  </button>
                ))}
              </Section>
            )}

            {/* milestones */}
            <Section title="Milestones" action={<button className="sk-chip text-xs opacity-70 hover:opacity-100" style={{ color: accent }} onClick={() => setMsOpen((v) => !v)}><Plus size={12} className="inline" /> Add</button>}>
              {milestones.length === 0 && !msOpen && <div className="text-xs text-muted-foreground">Gates on this branch: exams, finished pieces, shipped work.</div>}
              {milestones.map((m) => (
                <div key={m.id} className="flex items-center gap-2 py-0.5">
                  {m.status === 'achieved' ? <Star size={13} color={accent} fill={accent} /> : m.status === 'available' ? <span className="ml-0.5 h-2.5 w-2.5 rotate-45 border" style={{ borderColor: accent }} /> : <Lock size={13} className="text-muted-foreground" />}
                  <button className="flex-1 truncate text-left hover:underline" onClick={() => p.onSelect(m.id)}>{m.name}</button>
                  {m.framework && <span className="rounded bg-white/5 px-1 text-[10px] text-muted-foreground"><Anchor size={9} className="inline" /> {m.framework} {m.framework_level}</span>}
                  {m.status !== 'achieved' && (
                    <button disabled={busy} className="sk-chip rounded px-1.5 py-0.5 text-[11px] hover:bg-white/10" style={{ color: accent }} onClick={() => run(() => p.onAchieve(m.id))} title="Mark achieved"><Check size={12} className="inline" /> Done</button>
                  )}
                </div>
              ))}
              {msOpen && (
                <div className="mt-2 space-y-1.5 rounded-md bg-black/20 p-2">
                  <input value={ms.name} onChange={(e) => setMs({ ...ms, name: e.target.value })} placeholder="e.g. Pass HSK 3, Finish a full illustration" className="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs" />
                  <div className="flex gap-1">
                    <select value={ms.framework} onChange={(e) => setMs({ ...ms, framework: e.target.value, level: '' })} className="flex-1 rounded border border-white/10 bg-black/30 px-1 py-1 text-xs" aria-label="Framework">
                      <option value="">No framework</option>
                      {Object.entries(FRAMEWORKS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                    </select>
                    {ms.framework && (
                      <select value={ms.level} onChange={(e) => setMs({ ...ms, level: e.target.value })} className="w-20 rounded border border-white/10 bg-black/30 px-1 py-1 text-xs" aria-label="Framework level">
                        <option value="">Level</option>
                        {Object.keys(FRAMEWORKS[ms.framework].levels).map((l) => <option key={l} value={l}>{l}</option>)}
                      </select>
                    )}
                    <input value={ms.unlock} onChange={(e) => setMs({ ...ms, unlock: e.target.value.replace(/\D/g, '') })} placeholder="unlock Lv" className="w-20 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs" />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={ms.achieved} onChange={(e) => setMs({ ...ms, achieved: e.target.checked })} /> Already achieved</label>
                  {ms.framework && ms.level && <div className="text-[11px] text-muted-foreground">Achieving it anchors {n.name} to at least {FRAMEWORKS[ms.framework].levels[ms.level]} h (published study-hour estimate).</div>}
                  <button disabled={busy || !ms.name.trim()} className="tactile w-full rounded py-1 text-xs disabled:opacity-40" style={{ background: `oklch(0.4 0.1 ${hue})` }}
                    onClick={() => run(async () => { await p.onMilestone(ms.name.trim(), ms.framework || null, ms.level || null, ms.unlock ? Number(ms.unlock) : null, ms.achieved); setMs({ name: '', framework: '', level: '', unlock: '', achieved: false }); setMsOpen(false); })}>
                    Place milestone
                  </button>
                </div>
              )}
            </Section>
          </>
        )}

        {n.kind === 'milestone' && (
          <div className="space-y-3">
            {n.framework && <div className="rounded-md bg-black/20 p-2 text-xs text-muted-foreground"><Anchor size={12} className="inline" /> {FRAMEWORKS[n.framework.toUpperCase()]?.label ?? n.framework} {n.framework_level}: achieving it anchors {parent?.name} to at least {FRAMEWORKS[n.framework.toUpperCase()]?.levels[n.framework_level ?? ''] ?? '?'} h.</div>}
            {n.unlock_level ? <div className="text-xs text-muted-foreground">Unlocks at {parent?.name} Lv {n.unlock_level} (now Lv {parent?.stats.level ?? '?'}).</div> : null}
            {n.status !== 'achieved' && (
              <button disabled={busy} onClick={() => run(() => p.onAchieve(n.id))} className="tactile w-full rounded-md py-2 font-display text-base"
                style={{ background: `linear-gradient(180deg, oklch(0.8 0.14 ${hue}), oklch(0.62 0.13 ${hue}))`, color: 'oklch(0.14 0.02 285)' }}>
                {n.status === 'locked' ? 'Achieved anyway' : 'Mark achieved'}
              </button>
            )}
            {n.status === 'achieved' && <div className="font-display text-lg" style={{ color: accent }}>★ Achieved</div>}
          </div>
        )}

        {/* edit */}
        {p.editing && (
          <Section title="Edit">
            <div className="space-y-2">
              <input defaultValue={n.name} onBlur={(e) => e.target.value.trim() && e.target.value !== n.name && p.onUpdate({ name: e.target.value.trim() })} className="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs" aria-label="Name" />
              {n.kind === 'category' && (
                <label className="block text-xs text-muted-foreground">Hue
                  <input type="range" min={0} max={360} defaultValue={n.hue ?? hue} onPointerUp={(e) => p.onUpdate({ hue: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => p.onUpdate({ hue: Number((e.target as HTMLInputElement).value) })}
                    className="w-full" style={{ accentColor: accent }} />
                </label>
              )}
              {n.kind !== 'milestone' && (
                <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground" title="Rust speed: 0.5 = motor skill that fades slowly, 1.5 = fragile knowledge">Rust speed
                  <select defaultValue={String(n.decay ?? 1)} onChange={(e) => p.onUpdate({ decay: Number(e.target.value) })} className="rounded border border-white/10 bg-black/30 px-1 py-0.5">
                    {[0.5, 0.6, 0.8, 1, 1.2, 1.5, 2].map((d) => <option key={d} value={d}>{d}×</option>)}
                  </select>
                </label>
              )}
              {n.kind !== 'milestone' && (
                <div className="flex gap-1">
                  <input value={childName} onChange={(e) => setChildName(e.target.value)} placeholder="New sub-skill" className="flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs" />
                  <button disabled={!childName.trim() || busy} onClick={() => run(async () => { await p.onAddChild(childName.trim()); setChildName(''); })} className="rounded bg-white/10 px-2 text-xs disabled:opacity-40">Add</button>
                </div>
              )}
              {n.kind !== 'milestone' && (
                <div className="flex gap-1" title="Prior experience before you started logging. Recorded as an adjust event.">
                  <input value={prior} onChange={(e) => setPrior(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Prior experience (hours)" className="flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs" />
                  <button disabled={!prior || busy} onClick={() => run(async () => { await p.onAdjust(Number(prior), 'Prior experience'); setPrior(''); })} className="rounded bg-white/10 px-2 text-xs disabled:opacity-40">Add</button>
                </div>
              )}
              <button onClick={() => { if (confirm(`Archive "${n.name}"? Its events are kept; children move up a level.`)) void p.onArchive(); }} className="flex items-center gap-1 text-xs text-red-300/80 hover:text-red-300"><Trash2 size={12} /> Archive node</button>
            </div>
          </Section>
        )}

        {/* history */}
        <Section title="Recent">
          {history.length === 0 && <div className="text-xs text-muted-foreground">Nothing logged yet.</div>}
          {history.map((e) => {
            const on = p.nodes[e.skill_id];
            return (
              <div key={e.id} className="group flex items-start gap-2 border-b border-white/5 py-1 text-xs last:border-0">
                <span className="w-14 shrink-0 text-muted-foreground">{new Date(e.occurred_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                <span className="flex-1">
                  {e.kind === 'practice' ? <>{e.minutes}m <span className="text-muted-foreground">{INTENSITY_LABELS[(e.intensity ?? 2) - 1]}</span></> : e.kind === 'adjust' ? <>{Math.round((e.xp ?? 0) / 60)} h prior</> : <>★ {on?.name ?? 'milestone'}</>}
                  {on && on.id !== n.id && e.kind === 'practice' && <span className="text-muted-foreground"> · {on.name}</span>}
                  {e.note && <span className="block text-muted-foreground">{e.note}</span>}
                </span>
                <span className="text-[10px] text-muted-foreground/70">{e.source?.replace(/^agent:/, '⟡ ')}</span>
                <button className="sk-hover-reveal sk-close -my-2 opacity-0 transition group-hover:opacity-70 hover:!opacity-100" title="Delete entry" aria-label="Delete entry" onClick={() => { if (confirm('Delete this entry?')) void p.onDeleteEvent(e.id); }}><Trash2 size={11} /></button>
              </div>
            );
          })}
        </Section>
      </div>
  </>);

  if (p.sheet) {
    return (
      <MapSheet label={`Skill: ${n.name}`} onClose={p.onClose} className="border border-b-0 text-sm"
        style={{ ...frame, boxShadow: `0 -12px 40px -8px oklch(0.05 0.02 280), 0 0 30px -14px oklch(0.7 0.15 ${hue} / 0.5)` }}>
        <div className="flex min-h-0 flex-1 flex-col" data-testid="skill-card">{content}</div>
      </MapSheet>
    );
  }
  return (
    <motion.aside
      key={n.id}
      initial={{ x: 40, opacity: 0, rotate: 1.5 }} animate={{ x: 0, opacity: 1, rotate: 0 }} exit={{ x: 40, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="absolute right-3 top-3 bottom-3 z-20 flex w-[360px] flex-col overflow-hidden rounded-xl border text-sm shadow-2xl"
      style={{ ...frame, width: p.width ?? 360, top: 'max(12px, env(safe-area-inset-top, 0px))', bottom: 'calc(12px + var(--app-bottom-inset, env(safe-area-inset-bottom, 0px)))', boxShadow: `0 0 0 1px oklch(0.1 0.01 280), 0 20px 60px -10px oklch(0.05 0.02 280), 0 0 40px -12px oklch(0.7 0.15 ${hue} / 0.5)` }}
      data-testid="skill-card"
    >
      {content}
    </motion.aside>
  );
}

function Stat({ icon, label, value, title, hue, bar }: { icon: React.ReactNode; label: string; value: string; title: string; hue: number; bar?: number }) {
  return (
    <div className="rounded-md bg-black/25 px-1 py-1.5 ring-1 ring-white/5" title={title}>
      <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">{icon}{label}</div>
      <div className="font-display text-lg leading-tight" style={{ color: `oklch(0.9 0.06 ${hue})` }}>{value}</div>
      {bar !== undefined && <div className="mx-2 mt-0.5 h-1 rounded bg-black/50"><div className="h-full rounded" style={{ width: `${bar * 100}%`, background: `oklch(0.75 ${0.03 + 0.14 * bar} ${hue})` }} /></div>}
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] uppercase tracking-wider text-muted-foreground"><span>{title}</span>{action}</div>
      {children}
    </div>
  );
}

/** Group inspector for multi-selected skill nodes: edit shared fields (hue, rust speed) or archive together. */
export function MultiDetailCard({
  selectedNodes, editing, sheet, width, onClose, onSelectOne, onUpdateMany, onArchiveMany,
}: {
  selectedNodes: ComputedNode[];
  editing: boolean;
  sheet?: boolean;
  width?: number;
  onClose: () => void;
  onSelectOne: (id: string) => void;
  onUpdateMany: (patch: Record<string, unknown>, filter?: (n: ComputedNode) => boolean) => Promise<void>;
  onArchiveMany: () => void;
}) {
  const count = selectedNodes.length;
  const hue = selectedNodes[0]?.hueResolved ?? 285;
  const accent = `oklch(0.78 0.14 ${hue})`;
  const categories = selectedNodes.filter((n) => n.kind === 'category');
  const skills = selectedNodes.filter((n) => n.kind !== 'milestone');
  const sharedDecay = (() => {
    if (!skills.length) return '';
    const vals = new Set(skills.map((n) => String(n.decay ?? 1)));
    return vals.size === 1 ? [...vals][0] : '';
  })();
  const frame = {
    background: `linear-gradient(160deg, oklch(0.19 0.04 ${hue}), oklch(0.12 0.02 285))`,
    borderColor: `oklch(0.6 0.1 ${hue} / 0.4)`,
  };
  const content = (<>
    <div data-sheet-drag={sheet ? '' : undefined} className={`relative flex items-start gap-3 border-b px-4 pb-3 ${sheet ? 'touch-none pt-1' : 'pt-4'}`} style={{ borderColor: `oklch(0.5 0.08 ${hue} / 0.3)` }}>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-widest text-muted-foreground">Group selection</div>
        <h2 className="font-display text-2xl leading-tight" style={{ color: `oklch(0.95 0.04 ${hue})` }}>{count} nodes selected</h2>
        <div className="mt-1.5 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
          {selectedNodes.map((n) => (
            <button
              key={n.id}
              onClick={() => onSelectOne(n.id)}
              title="Click to inspect just this node"
              className="max-w-[150px] truncate rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[11px] text-foreground/85 hover:bg-white/10"
            >
              {n.name}
            </button>
          ))}
        </div>
      </div>
      <button onClick={onClose} className="sk-close rounded p-1 text-muted-foreground hover:bg-white/10" aria-label="Clear selection (Esc)"><X size={16} /></button>
    </div>

    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
      {editing && (
        <Section title={`Edit all (${count})`}>
          <div className="space-y-3">
            {categories.length > 0 && (
              <label className="block text-xs text-muted-foreground">Hue ({categories.length} categor{categories.length === 1 ? 'y' : 'ies'})
                <input
                  type="range" min={0} max={360} defaultValue={categories[0].hue ?? hue}
                  data-testid="skills-group-hue"
                  onPointerUp={(e) => void onUpdateMany({ hue: Number((e.target as HTMLInputElement).value) }, (n) => n.kind === 'category')}
                  onKeyUp={(e) => void onUpdateMany({ hue: Number((e.target as HTMLInputElement).value) }, (n) => n.kind === 'category')}
                  className="w-full" style={{ accentColor: accent }}
                />
              </label>
            )}
            {skills.length > 0 && (
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground" title="Rust speed: 0.5 = motor skill that fades slowly, 1.5 = fragile knowledge">
                <span>Rust speed ({skills.length} skill{skills.length === 1 ? '' : 's'})</span>
                <select
                  aria-label="Group rust speed"
                  data-testid="skills-group-decay"
                  value={sharedDecay}
                  onChange={(e) => { if (e.target.value) void onUpdateMany({ decay: Number(e.target.value) }, (n) => n.kind !== 'milestone'); }}
                  className="rounded border border-white/10 bg-black/30 px-1.5 py-1 text-foreground"
                >
                  {!sharedDecay && <option value="">Mixed…</option>}
                  {[0.5, 0.6, 0.8, 1, 1.2, 1.5, 2].map((d) => <option key={d} value={d}>{d}×</option>)}
                </select>
              </label>
            )}
            <div className="border-t border-white/10 pt-3">
              <button
                onClick={onArchiveMany}
                data-testid="archive-selected-skills"
                className="tactile flex w-full items-center justify-center gap-1.5 rounded-md border border-red-400/50 bg-red-500/10 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20"
              >
                <Trash2 size={13} /> Archive {count} nodes
              </button>
            </div>
          </div>
        </Section>
      )}
    </div>
  </>);

  if (sheet) {
    return (
      <MapSheet label={`${count} nodes selected`} onClose={onClose} className="border border-b-0 text-sm"
        style={{ ...frame, boxShadow: `0 -12px 40px -8px oklch(0.05 0.02 280), 0 0 30px -14px oklch(0.7 0.15 ${hue} / 0.5)` }}>
        <div className="flex min-h-0 flex-1 flex-col" data-testid="multi-skill-card">{content}</div>
      </MapSheet>
    );
  }
  return (
    <motion.aside
      key="multi-skill-card"
      initial={{ x: 40, opacity: 0, rotate: 1.5 }} animate={{ x: 0, opacity: 1, rotate: 0 }} exit={{ x: 40, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="absolute right-3 top-3 bottom-3 z-20 flex w-[360px] flex-col overflow-hidden rounded-xl border text-sm shadow-2xl"
      style={{ ...frame, width: width ?? 360, top: 'max(12px, env(safe-area-inset-top, 0px))', bottom: 'calc(12px + var(--app-bottom-inset, env(safe-area-inset-bottom, 0px)))', boxShadow: `0 0 0 1px oklch(0.1 0.01 280), 0 20px 60px -10px oklch(0.05 0.02 280), 0 0 40px -12px oklch(0.7 0.15 ${hue} / 0.5)` }}
      data-testid="multi-skill-card"
    >
      {content}
    </motion.aside>
  );
}
