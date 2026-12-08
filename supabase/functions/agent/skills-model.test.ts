// Unit tests for the skill growth model. Run: deno test supabase/functions/agent/skills-model.test.ts
import {
  computeStats, computeTree, dailyCredit, DEFAULT_PARAMS, frameworkHours, levelFromXp, mergeParams, stageFor, xpForLevel,
  type SkillEvent, type SkillTrack,
} from './skills-model.ts';

function eq(a: unknown, b: unknown, msg = '') { if (a !== b) throw new Error(`${msg} expected ${String(b)}, got ${String(a)}`); }
function near(a: number, b: number, tol: number, msg = '') { if (Math.abs(a - b) > tol) throw new Error(`${msg} expected ~${b}, got ${a}`); }

const NOW = new Date('2026-12-08T20:00:00Z');
const ev = (skill_id: string, daysAgo: number, minutes: number, intensity = 2, kind: SkillEvent['kind'] = 'practice', extra: Partial<SkillEvent> = {}): SkillEvent =>
  ({ skill_id, kind, minutes, intensity, occurred_at: new Date(NOW.getTime() - daysAgo * 86400000).toISOString(), ...extra });

Deno.test('level curve: anchors and inverse', () => {
  eq(xpForLevel(1), 0);
  near(xpForLevel(10) / 60, 58.32, 0.01, 'Lv10 hours');
  near(xpForLevel(20) / 60, 548.72, 0.01, 'Lv20 hours');
  near(xpForLevel(50) / 60, 9411.92, 0.01, 'Lv50 hours');
  for (const L of [2, 7, 13, 33, 49]) near(levelFromXp(xpForLevel(L)), L, 1e-9, `inverse ${L}`);
  eq(levelFromXp(0), 1);
  eq(stageFor(1).name, 'Novice'); eq(stageFor(9).name, 'Novice'); eq(stageFor(10).name, 'Advanced Beginner');
  eq(stageFor(20).name, 'Competent'); eq(stageFor(49).name, 'Expert'); eq(stageFor(50).name, 'Master'); eq(stageFor(120).name, 'Master');
});

Deno.test('daily soft cap: full credit to 120, asymptote 240', () => {
  eq(dailyCredit(60), 60); eq(dailyCredit(120), 120);
  near(dailyCredit(240), 120 + 120 * (1 - Math.exp(-1)), 1e-9);
  if (dailyCredit(10000) > 240) throw new Error('cap exceeded');
  eq(dailyCredit(-5), 0);
});

Deno.test('xp: intensity weights and per-day capping', () => {
  const s = computeStats([ev('a', 0, 60, 4), ev('a', 1, 60, 1)], { now: NOW });
  near(s.xp, 60 * 1.5 + 60 * 0.5, 1e-9, 'xp');
  eq(s.minutes, 120);
  // Two sessions same day are summed before the cap: 2 x 150 weighted -> 300 -> capped
  const t = computeStats([ev('a', 0.1, 150), ev('a', 0.2, 150)], { now: NOW });
  near(t.xp, dailyCredit(300), 1e-9, 'same-day cap');
  const u = computeStats([ev('a', 1, 150), ev('a', 2, 150)], { now: NOW });
  near(u.xp, dailyCredit(150) * 2, 1e-9, 'separate days');
  if (u.xp <= t.xp) throw new Error('spreading practice should earn more than cramming');
});

Deno.test('future events ignored; adjust and milestone add XP', () => {
  const s = computeStats([ev('a', -2, 600), ev('a', 3, 0, 2, 'adjust', { xp: 6000 }), ev('a', 1, 0, 2, 'milestone')], { now: NOW });
  near(s.xp, 6000 + DEFAULT_PARAMS.milestoneXp, 1e-9);
  eq(s.milestonesDone, 1);
});

Deno.test('assessment anchors a level floor but does not double-count', () => {
  eq(frameworkHours('HSK', '3'), 300); eq(frameworkHours('jlpt', 'n4'), 575); eq(frameworkHours('HSK', 'HSK 4'), 500);
  eq(frameworkHours('XYZ', '1'), null);
  const s = computeStats([ev('c', 10, 60), ev('c', 5, 0, 2, 'assessment', { framework: 'HSK', framework_level: '3' })], { now: NOW });
  near(s.hours, 300, 1e-9, 'floor hours');
  eq(s.anchorLabel, 'HSK 3');
  near(s.earnedXp, 60, 1e-9);
  // Above the floor, earned XP wins.
  const t = computeStats([ev('c', 5, 0, 2, 'adjust', { xp: 400 * 60 }), ev('c', 5, 0, 2, 'assessment', { framework: 'HSK', framework_level: '3' })], { now: NOW });
  near(t.hours, 400, 1e-9);
});

Deno.test('sharpness: 1 right after practice, ~90% at t = stability, floored, never touches XP', () => {
  const fresh = computeStats([ev('a', 0, 60)], { now: NOW });
  near(fresh.sharpness, 1, 1e-6);
  const s0 = computeStats([ev('a', 0, 600)], { now: NOW });
  const atS = computeStats([ev('a', s0.stabilityDays, 600)], { now: NOW });
  const R = (atS.sharpness - DEFAULT_PARAMS.sharpFloor) / (1 - DEFAULT_PARAMS.sharpFloor);
  near(R, 0.9, 0.01, 'R(S)');
  const old = computeStats([ev('a', 3000, 600)], { now: NOW });
  if (old.sharpness < DEFAULT_PARAMS.sharpFloor || old.sharpness > 0.5) throw new Error(`old sharpness ${old.sharpness}`);
  near(old.xp, atS.xp, 1e-9, 'rust does not remove XP');
  // More hours -> more stability -> slower rust
  const big = computeStats([ev('a', 0, 0, 2, 'adjust', { xp: 1000 * 60 }), ev('a', 30, 60)], { now: NOW });
  const small = computeStats([ev('a', 30, 60)], { now: NOW });
  if (big.sharpness <= small.sharpness) throw new Error('experienced skills should rust slower');
  // decay multiplier < 1 (motor skills) rusts slower
  const motor = computeStats([ev('a', 30, 60)], { now: NOW, decay: 0.5 });
  if (motor.sharpness <= small.sharpness) throw new Error('decay 0.5 should rust slower');
  eq(computeStats([], { now: NOW }).sharpness, 0);
});

Deno.test('streaks', () => {
  const s = computeStats([ev('a', 0, 10), ev('a', 1, 10), ev('a', 2, 10), ev('a', 5, 10), ev('a', 6, 10)], { now: NOW });
  eq(s.streak, 3); eq(s.bestStreak, 3); eq(s.practiceDays, 5);
  const t = computeStats([ev('a', 1, 10), ev('a', 2, 10)], { now: NOW });
  eq(t.streak, 2, 'yesterday keeps streak alive');
  const u = computeStats([ev('a', 3, 10), ev('a', 4, 10)], { now: NOW });
  eq(u.streak, 0); eq(u.bestStreak, 2);
});

Deno.test('tree: categories aggregate, milestones lock/unlock/achieve', () => {
  const T = (id: string, parent_id: string | null, kind: SkillTrack['kind'], extra: Partial<SkillTrack> = {}): SkillTrack =>
    ({ id, parent_id, kind, name: id, hue: parent_id ? null : 30, icon: null, x: null, y: null, ...extra });
  const tracks = [T('art', null, 'category'), T('fig', 'art', 'skill'), T('col', 'art', 'skill'),
    T('m1', 'fig', 'milestone', { unlock_level: 5, xp_reward: 300 }), T('m2', 'fig', 'milestone', { unlock_level: 40 }),
    T('zh', null, 'category', { hue: 0 }), T('hsk3', 'zh', 'milestone', { framework: 'HSK', framework_level: '3' }),
    T('gone', 'art', 'skill', { archived_at: '2026-01-01' })];
  const events = [ev('fig', 1, 600), ev('fig', 2, 600), ev('col', 1, 30), ev('m1', 0, 0, 2, 'milestone'), ev('gone', 1, 999), ev('hsk3', 3, 0, 2, 'assessment')];
  const n = computeTree(tracks, events, { now: NOW });
  eq(n.gone, undefined, 'archived hidden');
  near(n.fig.stats.xp, dailyCredit(600) * 2 + 300, 1e-9, 'fig gets milestone reward');
  near(n.art.stats.xp, n.fig.stats.xp + n.col.stats.xp, 1e-9, 'category = sum');
  eq(n.fig.hueResolved, 30); eq(n.m1.status, 'achieved'); eq(n.m2.status, 'locked');
  eq(n.col.status, 'active');
  eq(n.hsk3.status, 'achieved'); near(n.zh.stats.hours, 300, 1e-9, 'assessment on milestone anchors category');
  eq(n.fig.depth, 1); eq(n.m1.depth, 2);
});

Deno.test('params merge', () => {
  const p = mergeParams({ exponent: 2, intensity: [1] as unknown as [number, number, number, number] });
  eq(p.exponent, 2); eq(p.intensity.length, 4); eq(p.hoursCoef, 0.08);
  near(levelFromXp(xpForLevel(12, p), p), 12, 1e-9);
});
