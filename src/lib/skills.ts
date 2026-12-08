// Skill Tree: growth model + colour encoding.
// The model (XP, level curve, sharpness/decay, streaks, tree aggregation) lives in one pure file shared with the
// agent API so the app and agents always agree: supabase/functions/agent/skills-model.ts. Re-exported here.
export * from '../../supabase/functions/agent/skills-model';
import { DEFAULT_PARAMS, type SkillParams, type SkillStats } from '../../supabase/functions/agent/skills-model';

/**
 * Colour encoding (see SKILLS_RESEARCH.md, "Colourising growth"):
 *  - hue      = category (OKLCH hue; categorical, never used for magnitude)
 *  - lightness = level (perceptually uniform OKLCH L, log-scaled so early levels still read as progress)
 *  - chroma   = sharpness (rust desaturates toward grey; XP is never lost, only the colour dulls)
 *  - glow     = recency (practised in the last few days)
 */
export function levelLightness(level: number, p: SkillParams = DEFAULT_PARAMS) {
  const cap = p.stageSize * 5; // Master threshold
  const f = Math.min(1, Math.log(1 + Math.max(0, level - 1)) / Math.log(1 + cap));
  return 0.42 + 0.48 * f; // 0.42 (Lv 1) .. 0.90 (Lv 50+)
}

export function nodeColour(stats: Pick<SkillStats, 'level' | 'sharpness' | 'xp'>, hue: number, p: SkillParams = DEFAULT_PARAMS) {
  if (stats.xp <= 0) return { fill: `oklch(0.26 0.02 ${hue})`, stroke: `oklch(0.45 0.05 ${hue})`, text: `oklch(0.7 0.03 ${hue})`, L: 0.26, C: 0.02 };
  const L = levelLightness(stats.level, p);
  // Retention R in 0..1 (undo the floor); greys out over R 1 -> 0.4 so rust is visible well before the floor.
  const R = Math.max(0, Math.min(1, (stats.sharpness - p.sharpFloor) / (1 - p.sharpFloor)));
  const C = 0.02 + 0.17 * Math.max(0, Math.min(1, (R - 0.4) / 0.6));
  return {
    fill: `oklch(${L.toFixed(3)} ${C.toFixed(3)} ${hue})`,
    stroke: `oklch(${Math.min(0.97, L + 0.08).toFixed(3)} ${(C * 0.9).toFixed(3)} ${hue})`,
    text: L > 0.66 ? 'oklch(0.18 0.02 60)' : 'oklch(0.96 0.01 60)',
    L, C,
  };
}

export function sharpnessLabel(s: number) {
  if (s >= 0.9) return 'Sharp';
  if (s >= 0.75) return 'Keen';
  if (s >= 0.55) return 'Dulling';
  return 'Rusty';
}

export function fmtHours(h: number) {
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 10) return `${h.toFixed(1)} h`;
  return `${Math.round(h).toLocaleString()} h`;
}

export function fmtAgo(days: number | null) {
  if (days === null) return 'never';
  if (days < 1 / 24) return 'just now';
  if (days < 1) return `${Math.round(days * 24)} h ago`;
  if (days < 2) return 'yesterday';
  if (days < 60) return `${Math.round(days)} days ago`;
  return `${Math.round(days / 30)} months ago`;
}
