// Skill Tree agent tools. The growth model (XP, level, sharpness) is shared with the app: ./skills-model.ts.
import { type Tool, type Ctx, ToolError, S, obj, READ, WRITE, str, check, TZ, localToIso, isoToLocal } from './tools.ts';
import {
  computeTree, mergeParams, frameworkHours, FRAMEWORKS, INTENSITY_LABELS, levelFromXp,
  type ComputedNode, type SkillEvent, type SkillTrack, type SkillParams,
} from './skills-model.ts';

const TRACK_COLS = 'id,parent_id,name,kind,hue,icon,description,x,y,framework,framework_level,unlock_level,xp_reward,decay,sort,archived_at';
const EVENT_COLS = 'id,skill_id,kind,minutes,intensity,xp,framework,framework_level,note,source,occurred_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Minutes to subtract from UTC to get local wall time in TZ (like Date#getTimezoneOffset). */
function tzOffset(at = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(at).map((p) => [p.type, p.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((at.getTime() - local) / 60000);
}

async function load(ctx: Ctx) {
  const [tracks, events, settings] = await Promise.all([
    ctx.db.from('skill_tracks').select(TRACK_COLS).eq('user_id', ctx.userId).is('archived_at', null),
    ctx.db.from('skill_events').select(EVENT_COLS).eq('user_id', ctx.userId).order('occurred_at', { ascending: true }).limit(20000),
    ctx.db.from('skill_settings').select('params').eq('user_id', ctx.userId).maybeSingle(),
  ]);
  const t = check(tracks) as SkillTrack[];
  const e = check(events) as (SkillEvent & { id: string })[];
  const params = mergeParams((check(settings) as { params?: Partial<SkillParams> } | null)?.params);
  const nodes = computeTree(t, e, { params, tzOffsetMin: tzOffset() });
  return { tracks: t, events: e, params, nodes };
}

function findSkill(nodes: Record<string, ComputedNode>, ref: string, kinds?: string[]): ComputedNode {
  const all = Object.values(nodes).filter((n) => !kinds || kinds.includes(n.kind));
  if (UUID.test(ref)) { const n = nodes[ref]; if (n && (!kinds || kinds.includes(n.kind))) return n; throw new ToolError(`No skill with id ${ref}`); }
  const q = ref.trim().toLowerCase();
  const exact = all.filter((n) => n.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const partial = all.filter((n) => n.name.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  const names = (partial.length ? partial : all).slice(0, 25).map((n) => n.name).join(', ');
  throw new ToolError(partial.length ? `"${ref}" matches several skills: ${names}. Use the id or exact name.` : `No skill named "${ref}". Skills: ${names}`);
}

function skillOut(n: ComputedNode, nodes: Record<string, ComputedNode>) {
  const s = n.stats;
  return {
    id: n.id, name: n.name, kind: n.kind, parent: n.parent_id ? nodes[n.parent_id]?.name ?? null : null,
    ...(n.kind === 'milestone'
      ? { status: n.status, unlock_level: n.unlock_level ?? null, framework: n.framework ?? null, framework_level: n.framework_level ?? null }
      : {
        level: s.level, stage: s.stage, xp: Math.round(s.xp), hours: +s.hours.toFixed(1),
        progress_pct: Math.round(s.progress * 100), xp_to_next: Math.round(s.xpForNext - s.xpIntoLevel),
        sharpness_pct: Math.round(s.sharpness * 100), streak_days: s.streak,
        last_practiced: s.lastPracticed ? isoToLocal(s.lastPracticed) : null,
        ...(s.anchorLabel ? { anchored_by: s.anchorLabel } : {}),
      }),
  };
}

function eventOut(e: SkillEvent & { id?: string }) {
  return {
    id: e.id, kind: e.kind, when: isoToLocal(e.occurred_at),
    ...(e.minutes ? { minutes: e.minutes } : {}), ...(e.intensity ? { intensity: INTENSITY_LABELS[e.intensity - 1] } : {}),
    ...(e.xp ? { xp: e.xp } : {}), ...(e.framework ? { framework: `${e.framework} ${e.framework_level ?? ''}`.trim() } : {}),
    ...(e.note ? { note: e.note } : {}), ...(e.source ? { source: e.source } : {}),
  };
}

function intensityArg(args: Record<string, unknown>) {
  const v = args.intensity;
  if (v === undefined || v === null || v === '') return 2;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4) return v;
  const s = String(v).trim().toLowerCase();
  if (/^[1-4]$/.test(s)) return Number(s);
  const i = INTENSITY_LABELS.findIndex((l) => l.toLowerCase() === s);
  if (i >= 0) return i + 1;
  throw new ToolError('"intensity" must be 1-4 or one of: light, steady, focused, deliberate');
}

function numArg(args: Record<string, unknown>, key: string, min: number, max: number, required = false) {
  const v = args[key];
  if (v === undefined || v === null || v === '') { if (required) throw new ToolError(`"${key}" is required`); return undefined; }
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new ToolError(`"${key}" must be a number between ${min} and ${max}`);
  return n;
}

function whenArg(args: Record<string, unknown>) {
  const v = str(args, 'occurred_at');
  if (!v) return new Date().toISOString();
  let iso: string;
  try { iso = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v) ? localToIso(v.length === 10 ? `${v}T12:00` : v) : new Date(v).toISOString(); }
  catch { throw new ToolError('"occurred_at" must be YYYY-MM-DD, YYYY-MM-DDTHH:MM (local) or ISO'); }
  if (Date.parse(iso) > Date.now() + 5 * 60000) throw new ToolError('"occurred_at" is in the future');
  return iso;
}

const source = (ctx: Ctx, args: Record<string, unknown>) => str(args, 'source', { max: 120 }) ?? `agent:${ctx.agentName}`.slice(0, 120);

const MODEL_NOTE = 'XP = effective practice minutes (minutes x intensity weight, soft-capped per skill per day). Level: hours = 0.08 x (level-1)^3 by default (Lv10 ~58 h, Lv20 ~550 h, Lv30 ~1950 h, Lv50 ~9400 h); every 10 levels is a Dreyfus stage. Sharpness falls with time since last practice (forgetting curve) and never removes XP.';

export const SKILL_TOOLS: Tool[] = [
  {
    name: 'list_skills',
    title: 'List skill tree',
    description: `Jacob's skill tree (Art, Chinese, Japanese, ...) with computed level, stage, XP, hours, progress to next level, sharpness (rust) and streak. ${MODEL_NOTE}`,
    inputSchema: obj({ include_milestones: S.bool('Also list milestone nodes (locked/available/achieved). Default false.') }),
    annotations: READ,
    async run(ctx, args) {
      const { nodes, params } = await load(ctx);
      const order = (pid: string | null, depth: number): unknown[] => Object.values(nodes)
        .filter((n) => (n.parent_id ?? null) === pid || (pid === null && n.parent_id && !nodes[n.parent_id]))
        .filter((n) => args.include_milestones === true || n.kind !== 'milestone')
        .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name))
        .flatMap((n) => [{ ...skillOut(n, nodes), depth }, ...(depth < 20 ? order(n.id, depth + 1) : [])]);
      const skills = order(null, 0);
      return { count: skills.length, skills, model: { hours_coef: params.hoursCoef, exponent: params.exponent, intensity_weights: params.intensity, soft_cap_min_per_day: params.softCapMin } };
    },
  },
  {
    name: 'get_skill',
    title: 'Get a skill with its history',
    description: 'One skill (by id or name): computed stats, sub-skills, milestones and recent practice events.',
    inputSchema: obj({ skill: S.str('Skill id or name'), limit: { type: 'number', description: 'Max events (default 30, max 200)' } }, ['skill']),
    annotations: READ,
    async run(ctx, args) {
      const { nodes, events } = await load(ctx);
      const n = findSkill(nodes, str(args, 'skill', { required: true, max: 120 })!);
      const limit = numArg(args, 'limit', 1, 200) ?? 30;
      const ids = new Set([n.id, ...n.childIds.filter((c) => nodes[c]?.kind === 'milestone')]);
      const recent = events.filter((e) => ids.has(e.skill_id)).slice(-limit).reverse();
      return {
        ...skillOut(n, nodes),
        description: n.description ?? null, decay: n.decay ?? 1,
        children: n.childIds.map((c) => nodes[c]).filter(Boolean).map((c) => skillOut(c, nodes)),
        practice_days: n.stats.practiceDays, best_streak: n.stats.bestStreak, minutes_logged: n.stats.minutes,
        events: recent.map(eventOut),
      };
    },
  },
  {
    name: 'log_practice',
    title: 'Log skill practice',
    description: 'Record a practice session on a skill (by id or name): minutes, intensity (1 light/exposure, 2 steady, 3 focused, 4 deliberate = at the edge of ability with feedback, e.g. a tutor session), optional note. Returns XP gained and whether the skill levelled up. Log what actually happened; do not invent sessions.',
    inputSchema: obj({
      skill: S.str('Skill id or name, e.g. "Figure drawing" or "Chinese"'),
      minutes: { type: 'number', description: 'Minutes practised (1-720)' },
      intensity: { type: ['number', 'string'], description: '1-4 or light|steady|focused|deliberate (default 2)' },
      note: S.str('What was practised (optional)'),
      source: S.str('Where it came from, e.g. agent:art-tutor, agent:language-tutoring (default agent:<token name>)'),
      occurred_at: S.str('When (YYYY-MM-DD or YYYY-MM-DDTHH:MM local, default now)'),
    }, ['skill', 'minutes']),
    annotations: WRITE,
    async run(ctx, args) {
      const before = await load(ctx);
      const n = findSkill(before.nodes, str(args, 'skill', { required: true, max: 120 })!, ['category', 'skill']);
      const minutes = Math.round(numArg(args, 'minutes', 1, 720, true)!);
      const row = check(await ctx.db.from('skill_events').insert({
        user_id: ctx.userId, skill_id: n.id, kind: 'practice', minutes, intensity: intensityArg(args),
        note: str(args, 'note', { max: 4000 }) ?? null, source: source(ctx, args), occurred_at: whenArg(args),
      }).select(EVENT_COLS).single()) as SkillEvent & { id: string };
      const after = await load(ctx);
      const a = after.nodes[n.id].stats, b = n.stats;
      const ups = Object.values(after.nodes).filter((x) => before.nodes[x.id] && x.stats.level > before.nodes[x.id].stats.level && x.kind !== 'milestone')
        .map((x) => ({ name: x.name, from: before.nodes[x.id].stats.level, to: x.stats.level }));
      const unlocked = Object.values(after.nodes).filter((x) => x.kind === 'milestone' && x.status === 'available' && before.nodes[x.id]?.status === 'locked').map((x) => x.name);
      return { logged: eventOut(row), skill: skillOut(after.nodes[n.id], after.nodes), xp_gained: Math.round(a.xp - b.xp), level_ups: ups, milestones_unlocked: unlocked };
    },
  },
  {
    name: 'add_milestone',
    title: 'Add or achieve a skill milestone',
    description: `Add a milestone node under a skill (e.g. "Pass HSK 3", "Finish first full illustration", "Ship a game jam entry"), and/or mark it achieved. An achieved milestone grants XP (xp_reward, default ${120}) to its skill. If framework + framework_level are given (${Object.keys(FRAMEWORKS).join(', ')}), achieving it is an assessment that anchors the skill's level to at least the published study hours for that level (e.g. HSK 3 = 300 h). Use unlock_level to keep it locked until the skill reaches that level. If a milestone with this name already exists under the skill, it is reused.`,
    inputSchema: obj({
      skill: S.str('Parent skill id or name'),
      name: S.str('Milestone name'),
      achieved: S.bool('Mark achieved now (default false = goal on the tree)'),
      framework: S.str('Optional external framework: HSK | JLPT | CEFR'),
      framework_level: S.str('Level in that framework, e.g. 3, N4, B2'),
      unlock_level: { type: 'number', description: 'Parent level that makes it available (optional)' },
      xp_reward: { type: 'number', description: 'XP granted when achieved (optional)' },
      note: S.str('Note for the achievement event'),
      source: S.str('Source, e.g. agent:language-tutoring'),
      occurred_at: S.str('When it was achieved (YYYY-MM-DD local, default now)'),
    }, ['skill', 'name']),
    annotations: WRITE,
    async run(ctx, args) {
      const { nodes } = await load(ctx);
      const parent = findSkill(nodes, str(args, 'skill', { required: true, max: 120 })!, ['category', 'skill']);
      const name = str(args, 'name', { required: true, max: 120 })!;
      const framework = str(args, 'framework', { max: 40 })?.toUpperCase();
      const framework_level = str(args, 'framework_level', { max: 20 });
      if (framework && framework_level && frameworkHours(framework, framework_level) === null) {
        throw new ToolError(`Unknown ${framework} level "${framework_level}". Known: ${Object.entries(FRAMEWORKS).map(([k, f]) => `${k} ${Object.keys(f.levels).join('/')}`).join('; ')}`);
      }
      let ms = Object.values(nodes).find((x) => x.kind === 'milestone' && x.parent_id === parent.id && x.name.toLowerCase() === name.toLowerCase());
      let created = false;
      if (!ms) {
        const siblings = parent.childIds.length;
        const angle = (siblings * 47) * Math.PI / 180;
        const row = check(await ctx.db.from('skill_tracks').insert({
          user_id: ctx.userId, parent_id: parent.id, name, kind: 'milestone', framework: framework ?? null, framework_level: framework_level ?? null,
          unlock_level: numArg(args, 'unlock_level', 0, 200) ?? null, xp_reward: numArg(args, 'xp_reward', 0, 1000000) ?? null,
          x: parent.x !== null && parent.x !== undefined ? parent.x + Math.cos(angle) * 110 : null,
          y: parent.y !== null && parent.y !== undefined ? parent.y + Math.sin(angle) * 110 : null,
        }).select(TRACK_COLS).single()) as SkillTrack;
        ms = { ...row } as ComputedNode;
        created = true;
      }
      let event = null;
      if (args.achieved === true) {
        if (ms.status === 'achieved') throw new ToolError(`"${ms.name}" is already achieved.`);
        const fw = framework ?? ms.framework ?? null, fl = framework_level ?? ms.framework_level ?? null;
        const isAssessment = !!(fw && fl && frameworkHours(fw, fl) !== null);
        event = check(await ctx.db.from('skill_events').insert({
          user_id: ctx.userId, skill_id: ms.id, kind: isAssessment ? 'assessment' : 'milestone',
          framework: isAssessment ? fw : null, framework_level: isAssessment ? fl : null,
          note: str(args, 'note', { max: 4000 }) ?? null, source: source(ctx, args), occurred_at: whenArg(args),
        }).select(EVENT_COLS).single()) as SkillEvent;
      }
      const after = await load(ctx);
      const p = after.nodes[parent.id].stats;
      return {
        milestone: skillOut(after.nodes[ms.id], after.nodes), created, ...(event ? { achieved: eventOut(event) } : {}),
        skill: skillOut(after.nodes[parent.id], after.nodes),
        ...(event ? { level_change: { from: parent.stats.level, to: p.level } } : {}),
      };
    },
  },
  {
    name: 'add_skill',
    title: 'Add a skill to the tree',
    description: 'Add a category (top-level cluster, e.g. "Music") or a skill under a category/skill (e.g. "Ear training" under Music). Only add skills Jacob asked for.',
    inputSchema: obj({
      name: S.str('Skill name'),
      parent: S.str('Parent category/skill id or name (omit for a new top-level category)'),
      hue: { type: 'number', description: 'Category colour hue 0-360 (OKLCH). Sub-skills inherit.' },
      description: S.str('What this skill covers'),
      decay: { type: 'number', description: 'Rust speed multiplier: 1 normal, 0.5 for motor skills that fade slowly, 1.5 for fragile knowledge' },
      starting_hours: { type: 'number', description: 'Prior experience in hours (recorded as an adjust event), only if Jacob stated it' },
    }, ['name']),
    annotations: WRITE,
    async run(ctx, args) {
      const { nodes } = await load(ctx);
      const name = str(args, 'name', { required: true, max: 120 })!;
      if (Object.values(nodes).some((n) => n.name.toLowerCase() === name.toLowerCase())) throw new ToolError(`A skill named "${name}" already exists.`);
      const pref = str(args, 'parent', { max: 120 });
      const parent = pref ? findSkill(nodes, pref, ['category', 'skill']) : null;
      const row = check(await ctx.db.from('skill_tracks').insert({
        user_id: ctx.userId, name, kind: parent ? 'skill' : 'category', parent_id: parent?.id ?? null,
        hue: numArg(args, 'hue', 0, 360) ?? (parent ? null : Math.floor(Math.random() * 360)),
        description: str(args, 'description', { max: 4000 }) ?? null, decay: numArg(args, 'decay', 0.1, 10) ?? 1,
      }).select(TRACK_COLS).single()) as SkillTrack;
      const hours = numArg(args, 'starting_hours', 0, 100000);
      if (hours) {
        check(await ctx.db.from('skill_events').insert({ user_id: ctx.userId, skill_id: row.id, kind: 'adjust', xp: Math.round(hours * 60), note: 'Prior experience', source: source(ctx, args) }));
      }
      const after = await load(ctx);
      return { skill: skillOut(after.nodes[row.id], after.nodes), level_if_hours: hours ? Math.floor(levelFromXp(hours * 60, after.params)) : undefined };
    },
  },
];
