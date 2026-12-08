// Skill Tree growth model: pure functions, no imports. Shared by the web app (src/lib/skills.ts re-exports it)
// and the agent API (tools-skills.ts), so a level shown in the app is the level an agent reports.
// Research and rationale: agent-workspace/projects/aries/redesign/SKILLS_RESEARCH.md
//
// Model in one paragraph:
//   XP = effective practice minutes. Each practice event's minutes are weighted by intensity (light 0.5 ..
//   deliberate 1.5), then summed per skill per local day and passed through a soft cap (full credit up to
//   `softCapMin`, then exponentially diminishing, asymptote 2x softCapMin ~ Ericsson's ~4 h/day ceiling).
//   Level follows a power curve on hours: hours(L) = hoursCoef * (L-1)^exponent (default 0.08 * (L-1)^3,
//   so Lv 10 ~ 58 h, 20 ~ 550 h, 30 ~ 1950 h, 40 ~ 4750 h, 50 ~ 9400 h). Each decade of levels is a Dreyfus stage
//   (1-9 Novice, 10s Advanced Beginner, 20s Competent, 30s Proficient, 40s Expert, 50+ Master).
//   Assessments (HSK 3 passed, JLPT N4, ...) anchor a level floor from published study-hour estimates.
//   Sharpness is separate from XP: a power forgetting curve (FSRS shape) since the last practice, with
//   stability that grows with total hours and with how spread out practice was. Rust never removes XP.

export type SkillKind = 'category' | 'skill' | 'milestone';
export type EventKind = 'practice' | 'milestone' | 'assessment' | 'adjust';

export type SkillTrack = {
  id: string;
  parent_id: string | null;
  name: string;
  kind: SkillKind;
  hue: number | null;          // OKLCH hue 0..360; null = inherit from parent category
  icon: string | null;
  x: number | null;
  y: number | null;
  description?: string | null;
  framework?: string | null;   // 'HSK' | 'JLPT' | 'CEFR' | free text
  framework_level?: string | null; // '3', 'N4', 'B2', ...
  unlock_level?: number | null;    // milestone: parent level that makes it available
  xp_reward?: number | null;       // milestone: XP granted when achieved (null = params.milestoneXp)
  decay?: number | null;           // forgetting multiplier (1 = normal, 0.5 = motor skill, slower rust)
  sort?: number | null;
  archived_at?: string | null;
};

export type SkillEvent = {
  id?: string;
  skill_id: string;
  kind: EventKind;
  minutes: number | null;
  intensity: number | null;    // 1 light, 2 steady, 3 focused, 4 deliberate
  xp?: number | null;          // adjust: XP delta; milestone: optional override
  note?: string | null;
  source?: string | null;
  framework?: string | null;   // assessment
  framework_level?: string | null;
  occurred_at: string;         // ISO
};

export type SkillParams = {
  hoursCoef: number;         // hours(L) = hoursCoef * (L-1)^exponent
  exponent: number;
  intensity: [number, number, number, number]; // multipliers for intensity 1..4
  softCapMin: number;        // per skill per day: full credit up to this many weighted minutes
  milestoneXp: number;       // default XP for achieving a milestone
  stabilityDays: number;     // memory stability at 0 hours (days until sharpness falls to 90%)
  stabilityHoursPow: number; // stability grows as (1 + hours)^pow
  spacingBonus: number;      // extra stability when practice is spread over many days (0..1 typical)
  sharpFloor: number;        // sharpness never drops below this (skills don't vanish)
  glowDays: number;          // recency glow e-folding time in days
  stageSize: number;         // levels per Dreyfus stage
};

export const DEFAULT_PARAMS: SkillParams = {
  hoursCoef: 0.08,
  exponent: 3,
  intensity: [0.5, 1, 1.25, 1.5],
  softCapMin: 120,
  milestoneXp: 120,
  stabilityDays: 3,
  stabilityHoursPow: 0.5,
  spacingBonus: 0.6,
  sharpFloor: 0.25,
  glowDays: 3,
  stageSize: 10,
};

export const INTENSITY_LABELS = ['Light', 'Steady', 'Focused', 'Deliberate'] as const;
export const INTENSITY_HINTS = [
  'Exposure: background listening, browsing references, casual play',
  'Normal practice: following a lesson, routine reps',
  'Full attention on one thing, some feedback',
  'At the edge of your ability with feedback: studies, tutor sessions, hard drills',
] as const;
export const STAGES = ['Novice', 'Advanced Beginner', 'Competent', 'Proficient', 'Expert', 'Master'] as const;

/** Published study-hour estimates (lower bound of the range: passing proves at least this much). See research doc. */
export const FRAMEWORKS: Record<string, { label: string; levels: Record<string, number> }> = {
  HSK: { label: 'HSK 3.0', levels: { '1': 80, '2': 150, '3': 300, '4': 500, '5': 1000, '6': 1500, '7': 3000, '8': 4000, '9': 5000 } },
  JLPT: { label: 'JLPT', levels: { N5: 325, N4: 575, N3: 950, N2: 1600, N1: 3000 } },
  CEFR: { label: 'CEFR', levels: { A1: 90, A2: 180, B1: 350, B2: 500, C1: 700, C2: 1000 } },
};

export function mergeParams(p?: Partial<SkillParams> | null): SkillParams {
  const out = { ...DEFAULT_PARAMS, ...(p ?? {}) } as SkillParams;
  if (!Array.isArray(out.intensity) || out.intensity.length !== 4) out.intensity = DEFAULT_PARAMS.intensity;
  return out;
}

// ---------- level curve ----------

/** Total XP (effective minutes) needed to reach `level` (level 1 = 0). */
export function xpForLevel(level: number, p: SkillParams = DEFAULT_PARAMS): number {
  if (level <= 1) return 0;
  return p.hoursCoef * Math.pow(level - 1, p.exponent) * 60;
}

/** Continuous level for an XP total (inverse of xpForLevel). */
export function levelFromXp(xp: number, p: SkillParams = DEFAULT_PARAMS): number {
  if (xp <= 0) return 1;
  return 1 + Math.pow(xp / 60 / p.hoursCoef, 1 / p.exponent);
}

export function stageFor(level: number, p: SkillParams = DEFAULT_PARAMS) {
  // Lv 1-9 Novice, 10-19 Advanced Beginner, 20-29 Competent, 30-39 Proficient, 40-49 Expert, 50+ Master (default size 10).
  const i = Math.min(STAGES.length - 1, Math.floor(Math.floor(level) / p.stageSize));
  return { index: i, name: STAGES[Math.max(0, i)] };
}

/** Level floor implied by an external framework result (e.g. HSK '3'), via its study-hour estimate. */
export function frameworkHours(framework?: string | null, level?: string | null): number | null {
  if (!framework || !level) return null;
  const f = FRAMEWORKS[framework.toUpperCase()];
  if (!f) return null;
  const key = Object.keys(f.levels).find((k) => k.toUpperCase() === String(level).toUpperCase().replace(/^HSK\s*/, ''));
  return key ? f.levels[key] : null;
}

// ---------- XP ----------

export function intensityMult(intensity: number | null | undefined, p: SkillParams = DEFAULT_PARAMS) {
  const i = Math.min(4, Math.max(1, Math.round(intensity ?? 2)));
  return p.intensity[i - 1];
}

/** Soft daily cap: full credit to softCapMin, then diminishing toward 2 x softCapMin. */
export function dailyCredit(weightedMinutes: number, p: SkillParams = DEFAULT_PARAMS) {
  const c = p.softCapMin;
  if (weightedMinutes <= c) return Math.max(0, weightedMinutes);
  return c + c * (1 - Math.exp(-(weightedMinutes - c) / c));
}

/** Local calendar day key (YYYY-MM-DD) in the runtime's timezone, or a fixed offset in minutes if given. */
export function dayKey(iso: string, tzOffsetMin?: number) {
  const d = new Date(iso);
  if (tzOffsetMin === undefined) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return new Date(d.getTime() - tzOffsetMin * 60000).toISOString().slice(0, 10);
}

export type SkillStats = {
  xp: number;              // effective XP including anchors
  earnedXp: number;        // XP from events only (before anchor floor)
  hours: number;
  level: number;           // integer level
  levelExact: number;
  progress: number;        // 0..1 to next level
  xpIntoLevel: number;
  xpForNext: number;       // XP span of the current level
  stage: string;
  anchorLevel: number | null;
  anchorLabel: string | null;
  lastPracticed: string | null;
  daysSince: number | null;
  sharpness: number;       // sharpFloor..1
  stabilityDays: number;
  glow: number;            // 0..1 recency
  streak: number;          // consecutive days with practice ending today/yesterday
  bestStreak: number;
  practiceDays: number;    // distinct days with practice (all time)
  minutes: number;         // raw minutes logged
  daily: Record<string, number>; // day -> credited XP
  milestonesDone: number;
};

const DAY = 86400000;

/** Stats for a set of events treated as one skill. `now` is injectable for tests. */
export function computeStats(events: SkillEvent[], opts: { params?: SkillParams; now?: Date; decay?: number | null; tzOffsetMin?: number; extraXp?: number; extraDaily?: Record<string, number>; extraLast?: string | null } = {}): SkillStats {
  const p = opts.params ?? DEFAULT_PARAMS;
  const now = opts.now ?? new Date();
  const weighted: Record<string, number> = {};
  let bonus = 0;
  let anchorHours = 0;
  let anchorLabel: string | null = null;
  let minutes = 0;
  let last: number | null = opts.extraLast ? Date.parse(opts.extraLast) : null;
  let milestonesDone = 0;
  for (const e of events) {
    const t = Date.parse(e.occurred_at);
    if (!Number.isFinite(t) || t > now.getTime() + 60000) continue; // ignore future events
    if (e.kind === 'practice') {
      const m = Math.max(0, Number(e.minutes ?? 0));
      minutes += m;
      const k = dayKey(e.occurred_at, opts.tzOffsetMin);
      weighted[k] = (weighted[k] ?? 0) + m * intensityMult(e.intensity, p);
      if (m > 0 && (last === null || t > last)) last = t;
    } else if (e.kind === 'adjust') {
      bonus += Number(e.xp ?? 0);
    } else if (e.kind === 'milestone') {
      milestonesDone++;
      bonus += Number(e.xp ?? p.milestoneXp);
      if (last === null || t > last) last = t;
    } else if (e.kind === 'assessment') {
      const h = frameworkHours(e.framework, e.framework_level);
      if (h !== null && h > anchorHours) { anchorHours = h; anchorLabel = `${e.framework!.toUpperCase()} ${String(e.framework_level).toUpperCase()}`; }
      bonus += Number(e.xp ?? 0);
      if (last === null || t > last) last = t;
    }
  }
  const daily: Record<string, number> = { ...(opts.extraDaily ?? {}) };
  let practiceXp = 0;
  for (const [k, w] of Object.entries(weighted)) {
    const c = dailyCredit(w, p);
    daily[k] = (daily[k] ?? 0) + c;
    practiceXp += c;
  }
  const earnedXp = Math.max(0, practiceXp + bonus + (opts.extraXp ?? 0));
  const anchorXp = anchorHours * 60;
  const xp = Math.max(earnedXp, anchorXp);
  const levelExact = levelFromXp(xp, p);
  const level = Math.floor(levelExact + 1e-9);
  const lo = xpForLevel(level, p), hi = xpForLevel(level + 1, p);
  const hours = xp / 60;

  // Streaks over days with credited practice.
  const days = Object.keys(daily).filter((k) => daily[k] > 0).sort();
  let best = 0, run = 0, prev: number | null = null;
  for (const k of days) {
    const t = Date.parse(k + 'T00:00:00Z');
    run = prev !== null && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  const today = Date.parse(dayKey(now.toISOString(), opts.tzOffsetMin) + 'T00:00:00Z');
  const streak = prev !== null && Math.round((today - prev) / DAY) <= 1 ? run : 0;

  // Sharpness: FSRS-style power forgetting curve, R(t) = (1 + 19/81 * t/S)^-0.5, R(S) = 0.9.
  const recentDays = days.filter((k) => today - Date.parse(k + 'T00:00:00Z') <= 60 * DAY).length;
  const spread = Math.min(1, recentDays / 20);
  const decay = opts.decay && opts.decay > 0 ? opts.decay : 1;
  const stability = (p.stabilityDays * Math.pow(1 + hours, p.stabilityHoursPow) * (1 + p.spacingBonus * spread)) / decay;
  const daysSince = last === null ? null : Math.max(0, (now.getTime() - last) / DAY);
  const r = daysSince === null ? 0 : Math.pow(1 + (19 / 81) * (daysSince / stability), -0.5);
  const sharpness = xp <= 0 ? 0 : p.sharpFloor + (1 - p.sharpFloor) * r;
  const glow = daysSince === null ? 0 : Math.exp(-daysSince / p.glowDays);

  return {
    xp, earnedXp, hours, level, levelExact,
    progress: hi > lo ? (xp - lo) / (hi - lo) : 0,
    xpIntoLevel: xp - lo, xpForNext: hi - lo,
    stage: stageFor(level, p).name,
    anchorLevel: anchorHours ? Math.floor(levelFromXp(anchorXp, p)) : null, anchorLabel,
    lastPracticed: last === null ? null : new Date(last).toISOString(), daysSince,
    sharpness, stabilityDays: stability, glow, streak, bestStreak: best, practiceDays: days.length, minutes, daily, milestonesDone,
  };
}

export type ComputedNode = SkillTrack & { stats: SkillStats; hueResolved: number; depth: number; childIds: string[]; status: 'dormant' | 'active' | 'locked' | 'available' | 'achieved' };

/**
 * Compute every node. Skills: their own events. Categories: own events plus all descendant skills' credited XP
 * (so a category levels from everything under it). Milestones: locked until the parent reaches unlock_level,
 * achieved once a milestone/assessment event is logged on them (which also credits the parent skill).
 */
export function computeTree(tracks: SkillTrack[], events: SkillEvent[], opts: { params?: SkillParams; now?: Date; tzOffsetMin?: number } = {}): Record<string, ComputedNode> {
  const p = opts.params ?? DEFAULT_PARAMS;
  const live = tracks.filter((t) => !t.archived_at);
  const byId = new Map(live.map((t) => [t.id, t]));
  const children = new Map<string, string[]>();
  for (const t of live) if (t.parent_id && byId.has(t.parent_id)) children.set(t.parent_id, [...(children.get(t.parent_id) ?? []), t.id]);
  const evBy = new Map<string, SkillEvent[]>();
  for (const e of events) evBy.set(e.skill_id, [...(evBy.get(e.skill_id) ?? []), e]);
  // Milestone events credit the skill that owns the milestone node.
  const ownEvents = (id: string): SkillEvent[] => {
    const mine = (evBy.get(id) ?? []).slice();
    for (const c of children.get(id) ?? []) if (byId.get(c)!.kind === 'milestone') {
      const ms = byId.get(c)!;
      for (const e of evBy.get(c) ?? []) {
        if (e.kind === 'milestone') mine.push({ ...e, xp: e.xp ?? ms.xp_reward ?? p.milestoneXp });
        else if (e.kind === 'assessment') mine.push({ ...e, framework: e.framework ?? ms.framework, framework_level: e.framework_level ?? ms.framework_level });
        else mine.push(e);
      }
    }
    return mine;
  };
  const out: Record<string, ComputedNode> = {};
  const hueOf = (t: SkillTrack): number => {
    let cur: SkillTrack | undefined = t; let guard = 0;
    while (cur && guard++ < 50) { if (cur.hue !== null && cur.hue !== undefined) return cur.hue; cur = cur.parent_id ? byId.get(cur.parent_id) : undefined; }
    return 280;
  };
  const depthOf = (t: SkillTrack): number => { let d = 0, cur = t; while (cur.parent_id && byId.has(cur.parent_id) && d < 50) { cur = byId.get(cur.parent_id)!; d++; } return d; };
  const visiting = new Set<string>();
  const visit = (id: string): ComputedNode => {
    if (out[id]) return out[id];
    const t = byId.get(id)!;
    visiting.add(id);
    let extraXp = 0; let extraLast: string | null = null; const extraDaily: Record<string, number> = {};
    const kids = children.get(id) ?? [];
    if (t.kind !== 'milestone') for (const c of kids) {
      if (visiting.has(c) || byId.get(c)!.kind === 'milestone') continue;
      const cs = visit(c).stats;
      extraXp += cs.xp; // anchored XP propagates: a passed HSK on a sub-skill lifts the category too
      for (const [k, v] of Object.entries(cs.daily)) extraDaily[k] = (extraDaily[k] ?? 0) + v;
      if (cs.lastPracticed && (!extraLast || cs.lastPracticed > extraLast)) extraLast = cs.lastPracticed;
    }
    const evs = t.kind === 'milestone' ? (evBy.get(id) ?? []) : ownEvents(id);
    // Children's XP is already daily-capped per child: pass it as extra rather than re-capping.
    const stats = computeStats(evs, { params: p, now: opts.now, decay: t.decay, tzOffsetMin: opts.tzOffsetMin, extraXp, extraDaily, extraLast });
    visiting.delete(id);
    const node: ComputedNode = { ...t, stats, hueResolved: hueOf(t), depth: depthOf(t), childIds: kids, status: 'dormant' };
    out[id] = node;
    return node;
  };
  for (const t of live) visit(t.id);
  for (const n of Object.values(out)) {
    if (n.kind === 'milestone') {
      const done = (evBy.get(n.id) ?? []).some((e) => e.kind === 'milestone' || e.kind === 'assessment');
      const parent = n.parent_id ? out[n.parent_id] : undefined;
      const need = n.unlock_level ?? 0;
      n.status = done ? 'achieved' : !parent || parent.stats.level >= need ? 'available' : 'locked';
    } else {
      n.status = n.stats.xp > 0 ? 'active' : 'dormant';
    }
  }
  return out;
}

/** Totals for the centre "core": overall level from all top-level XP. */
export function overall(nodes: Record<string, ComputedNode>, p: SkillParams = DEFAULT_PARAMS) {
  const roots = Object.values(nodes).filter((n) => !n.parent_id || !nodes[n.parent_id]);
  const xp = roots.reduce((s, n) => s + (n.kind === 'milestone' ? 0 : n.stats.earnedXp), 0);
  const days = new Set<string>();
  for (const n of roots) for (const [k, v] of Object.entries(n.stats.daily)) if (v > 0) days.add(k);
  return { xp, hours: xp / 60, levelSum: roots.filter((n) => n.kind !== 'milestone').reduce((s, n) => s + n.stats.level, 0), practiceDays: days.size, p };
}
