// Pure data model for the Achievements quest map: chapters, quest states, dependency lines, layout.
// Dependency direction: the Star Map is centripetal (outer quests feed the centre goal), but stored edge
// direction is mixed (Miro connectors point prerequisite -> dependent, agent add_node points parent ->
// child). So for each edge: an explicit questRequires entry wins; otherwise the endpoint farther from
// the goal is the prerequisite; on a tie the edge source is (Miro convention).
import type { SkillEdge, SkillNode, SkillNodeStatus } from '@/lib/types';
import { isLever, isOnFactory } from '@/lib/node-status';

export const CELL = 28; // px per grid cell at zoom 1
export const ALL_ID = '__all';
export const UNSORTED_ID = '__unsorted';

export type QuestState = 'complete' | 'blocked' | 'on_hold' | 'too_vague' | 'in_progress' | 'continuous' | 'draft' | 'locked' | 'available';
export type Shape = NonNullable<SkillNode['questShape']>;
export type Size = NonNullable<SkillNode['questSize']>;

export const STATE_STYLE: Record<QuestState, { label: string; frame: string; glow?: string }> = {
  complete: { label: 'Complete', frame: '#e8b84a', glow: '#f5cd62' },
  in_progress: { label: 'In progress', frame: '#f2d24b', glow: '#f2d24b' },
  blocked: { label: 'Blocked', frame: '#d6453d', glow: '#d6453d' },
  on_hold: { label: 'On hold', frame: '#6f6a63' },
  too_vague: { label: 'Too vague', frame: '#8b8478' },
  continuous: { label: 'Continuous', frame: '#a08ae0', glow: '#a08ae0' },
  draft: { label: 'Draft', frame: '#5fb3dc' },
  locked: { label: 'Locked', frame: '#4a443c' },
  available: { label: 'Available', frame: '#c9b48a' },
};

/** Readable text colour for a state (locked frames are too dark for text on the dark panel). */
export function stateText(s: QuestState) { return s === 'locked' ? '#948a7a' : STATE_STYLE[s].frame; }
/** Same, for text on parchment. */
export function stateInk(s: QuestState) {
  return ({ complete: '#8a5d10', in_progress: '#8a6d00', available: '#6e5628', locked: '#5f574b', draft: '#2f78a0' } as Partial<Record<QuestState, string>>)[s] ?? STATE_STYLE[s].frame;
}

/** Nodes the quest map shows: everything except Factory machines (onFactory routines) and levers. */
export function isQuestType(n: SkillNode) {
  return !isLever(n) && !isOnFactory(n);
}

/** Recurring nodes (routines / habits) shown on the map with a repeat badge and a diamond tile. */
export function isRecurring(n: Pick<SkillNode, 'type'>) {
  return n.type === 'routine' || n.type === 'habit';
}

export function isComplete(n: SkillNode) {
  return Boolean(n.checked) || n.status === 'complete';
}

export type Chapter = {
  id: string;
  hubId: string | null; // the skill node (null for All / Unsorted)
  title: string;
  questIds: string[]; // quests shown in this chapter (includes the hub)
};

export type Line = { id: string; from: string; to: string; edgeId: string | null }; // from depends on to (to = prerequisite)

export type QuestModel = {
  chapters: Chapter[];
  chapterOf: Record<string, string>;
  lines: Line[]; // between quest nodes, collapsing hidden routine/habit hops
  prereqs: Record<string, string[]>;
  dependents: Record<string, string[]>;
  state: Record<string, QuestState>;
  goalId: string | null;
};

export function buildModel(nodes: Record<string, SkillNode>, edges: Record<string, SkillEdge>): QuestModel {
  const list = Object.values(nodes);
  const goal = list.find((n) => n.type === 'goal') ?? null;
  const und: Record<string, string[]> = {};
  const live = Object.values(edges).filter((e) => nodes[e.source] && nodes[e.target] && e.source !== e.target);
  for (const e of live) {
    (und[e.source] ??= []).push(e.target);
    (und[e.target] ??= []).push(e.source);
  }
  // distance from the goal (undirected)
  const dist: Record<string, number> = {};
  if (goal) {
    dist[goal.id] = 0;
    const q = [goal.id];
    for (let i = 0; i < q.length; i++) for (const nb of und[q[i]] ?? []) if (dist[nb] === undefined) { dist[nb] = dist[q[i]] + 1; q.push(nb); }
  }
  const D = (id: string) => dist[id] ?? Infinity;
  // out[a] = nodes a requires (a depends on them)
  const out: Record<string, string[]> = {};
  const edgeByPair: Record<string, string> = {};
  for (const e of live) {
    const s = nodes[e.source], t = nodes[e.target];
    let dependent: string, prereq: string;
    if (s.questRequires?.includes(t.id)) { dependent = s.id; prereq = t.id; }
    else if (t.questRequires?.includes(s.id)) { dependent = t.id; prereq = s.id; }
    else if (D(s.id) !== D(t.id)) { [dependent, prereq] = D(s.id) < D(t.id) ? [s.id, t.id] : [t.id, s.id]; }
    else { dependent = t.id; prereq = s.id; }
    (out[dependent] ??= []).push(prereq);
    edgeByPair[`${dependent}>${prereq}`] = e.id;
  }

  // Chapters: one per skill, ordered clockwise around the goal like the Star Map.
  const skills = list.filter((n) => n.type === 'skill');
  const gx = goal?.x ?? 0, gy = goal?.y ?? 0;
  skills.sort((a, b) => Math.atan2(a.y - gy, a.x - gx) - Math.atan2(b.y - gy, b.x - gx));

  // Multi-source BFS from every skill (undirected, never through the goal or another skill):
  // each node joins the nearest skill's chapter. Routines/habits are walked through but not shown.
  const chapterOf: Record<string, string> = {};
  const queue: string[] = [];
  for (const s of skills) { chapterOf[s.id] = s.id; queue.push(s.id); }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const nb of und[id] ?? []) {
      const n = nodes[nb];
      if (!n || n.type === 'goal' || n.type === 'skill' || chapterOf[nb]) continue;
      chapterOf[nb] = chapterOf[id];
      queue.push(nb);
    }
  }
  const skillIds = new Set(skills.map((s) => s.id));
  for (const n of list) {
    if (n.type === 'skill' || n.type === 'goal') continue;
    if (n.questChapter && skillIds.has(n.questChapter)) chapterOf[n.id] = n.questChapter;
    else if (!chapterOf[n.id]) chapterOf[n.id] = UNSORTED_ID;
  }

  const quests = list.filter(isQuestType);
  const questSet = new Set(quests.map((q) => q.id));

  // Dependency lines between visible quests; hops through hidden nodes collapse into one line.
  const lines: Line[] = [];
  const prereqs: Record<string, string[]> = {};
  const dependents: Record<string, string[]> = {};
  for (const q of quests) {
    const seen = new Set<string>([q.id]);
    const stack = (out[q.id] ?? []).map((t) => ({ t, direct: true }));
    while (stack.length) {
      const { t, direct } = stack.pop()!;
      if (seen.has(t)) continue;
      seen.add(t);
      if (questSet.has(t)) {
        lines.push({ id: `${q.id}>${t}`, from: q.id, to: t, edgeId: direct ? edgeByPair[`${q.id}>${t}`] ?? null : null });
        (prereqs[q.id] ??= []).push(t);
        (dependents[t] ??= []).push(q.id);
      } else {
        for (const nt of out[t] ?? []) stack.push({ t: nt, direct: false });
      }
    }
  }

  const state: Record<string, QuestState> = {};
  for (const q of quests) state[q.id] = questState(q, prereqs[q.id] ?? [], nodes);

  const chapters: Chapter[] = [{ id: ALL_ID, hubId: null, title: 'All', questIds: quests.map((q) => q.id) }];
  for (const s of skills) {
    chapters.push({ id: s.id, hubId: s.id, title: s.label, questIds: quests.filter((q) => chapterOf[q.id] === s.id).map((q) => q.id) });
  }
  const unsorted = quests.filter((q) => chapterOf[q.id] === UNSORTED_ID).map((q) => q.id);
  if (unsorted.length) chapters.push({ id: UNSORTED_ID, hubId: null, title: 'Unsorted', questIds: unsorted });

  return { chapters, chapterOf, lines, prereqs, dependents, state, goalId: goal?.id ?? null };
}

export function questState(n: SkillNode, pre: string[], nodes: Record<string, SkillNode>): QuestState {
  if (isComplete(n)) return 'complete';
  const s = n.status as SkillNodeStatus | null | undefined;
  if (s && s !== 'complete') return s;
  if (pre.some((p) => nodes[p] && !isComplete(nodes[p]))) return 'locked';
  return 'available';
}

/** Countable quests of a chapter (hubs are the chapter itself, not a quest). */
export function progressOf(ch: Chapter, nodes: Record<string, SkillNode>) {
  const ids = ch.questIds.filter((id) => nodes[id]?.type === 'task');
  return { done: ids.filter((id) => isComplete(nodes[id])).length, total: ids.length };
}

export function defaultShape(n: SkillNode, prereqCount: number): Shape {
  if (n.questShape) return n.questShape;
  if (n.type === 'goal' || n.type === 'skill') return 'circle';
  if (isRecurring(n)) return 'diamond';
  return prereqCount >= 2 ? 'hex' : 'square';
}

export function defaultSize(n: SkillNode, prereqCount: number): Size {
  if (n.questSize) return n.questSize;
  if (n.type === 'goal' || n.type === 'skill') return 'lg';
  return prereqCount >= 3 ? 'lg' : 'md';
}

export const SIZE_PX: Record<Size, number> = { sm: 40, md: 52, lg: 70 };

export type Pos = { x: number; y: number }; // grid cells

/**
 * Positions (grid cells) for the quests of one chapter. Stored questX/questY win; the rest derive from
 * the Star Map x/y relative to the hub, scaled so neighbours sit ~3.5 cells apart, then snapped and
 * nudged apart. The All chapter always derives from the Star Map (so it mirrors the original board).
 */
export function layoutChapter(
  ch: Chapter, nodes: Record<string, SkillNode>, useStored: boolean, prereqs: Record<string, string[]> = {},
): Record<string, Pos> {
  const ids = ch.questIds.filter((id) => nodes[id]);
  const res: Record<string, Pos> = {};
  if (!ids.length) return res;
  if (ch.id !== ALL_ID) return treeLayout(ch, ids, nodes, useStored, prereqs);
  const hub = ch.hubId ? nodes[ch.hubId] : null;
  const { ox, oy, scale } = allFrame(ids, nodes);

  const free: string[] = [];
  for (const id of ids) {
    const n = nodes[id];
    if (useStored && typeof n.questX === 'number' && typeof n.questY === 'number') res[id] = { x: n.questX, y: n.questY };
    else {
      res[id] = hub && id === hub.id ? { x: 0, y: 0 } : { x: Math.round((n.x - ox) * scale), y: Math.round((n.y - oy) * scale) };
      free.push(id);
    }
  }
  // nudge derived quests off each other (min 3 cells centre-to-centre)
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (const a of free) {
      for (const b of ids) {
        if (a === b) continue;
        const dx = res[a].x - res[b].x, dy = res[a].y - res[b].y;
        const d = Math.hypot(dx, dy);
        if (d < 3) {
          const ang = d === 0 ? (a.charCodeAt(a.length - 1) % 8) * (Math.PI / 4) : Math.atan2(dy, dx);
          res[a] = { x: Math.round(res[b].x + Math.cos(ang) * 3.2), y: Math.round(res[b].y + Math.sin(ang) * 3.2) };
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return res;
}

/**
 * The All chapter's mapping from Star Map units to grid cells: origin = the goal (else the centroid), scale
 * so neighbours sit ~3 cells apart. Once the All map has been edited the scale is frozen on the goal node
 * (questAllScale), so moving one quest never rescales the rest. Edits in All write Star Map x/y back.
 */
export function allFrame(ids: string[], nodes: Record<string, SkillNode>) {
  const goal = Object.values(nodes).find((n) => n.type === 'goal');
  const live = ids.filter((id) => nodes[id]);
  const ox = goal ? goal.x : live.reduce((s, id) => s + nodes[id].x, 0) / Math.max(1, live.length);
  const oy = goal ? goal.y : live.reduce((s, id) => s + nodes[id].y, 0) / Math.max(1, live.length);
  if (goal?.questAllScale && goal.questAllScale > 0) return { ox, oy, scale: goal.questAllScale, frozen: true };
  const nn: number[] = [];
  for (const a of live) {
    let best = Infinity;
    for (const b of live) if (a !== b) best = Math.min(best, Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y));
    if (best < Infinity && best > 0) nn.push(best);
  }
  nn.sort((a, b) => a - b);
  const med = nn.length ? nn[Math.floor(nn.length / 2)] : 100;
  return { ox, oy, scale: 3 / Math.max(med, 1), frozen: false };
}

export const COL = 5; // cells between dependency columns
export const ROW = 3.5; // cells between rows

/**
 * FTB-style chapter layout: the hub sits on the right, its prerequisites fan out to the left column by
 * column, so the quests you can start are on the far left and progress flows right into the hub.
 * Stored questX/questY always win; unplaced quests get the tidy-tree slot.
 */
function treeLayout(
  ch: Chapter, ids: string[], nodes: Record<string, SkillNode>, useStored: boolean, prereqs: Record<string, string[]>,
): Record<string, Pos> {
  const inCh = new Set(ids);
  const children: Record<string, string[]> = {};
  const parent: Record<string, string> = {};
  const roots: string[] = [];
  const order = (a: string, b: string) => nodes[a].y - nodes[b].y || nodes[a].x - nodes[b].x;
  const start = ch.hubId && inCh.has(ch.hubId) ? [ch.hubId] : [];
  // quests nothing in this chapter depends on also start a tree (e.g. Unsorted)
  const hasDependent = new Set<string>();
  for (const id of ids) for (const p of prereqs[id] ?? []) if (inCh.has(p)) hasDependent.add(p);
  for (const id of [...ids].sort(order)) if (!start.includes(id) && !hasDependent.has(id) && id !== ch.hubId) start.push(id);
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const s of start) { if (!seen.has(s)) { seen.add(s); roots.push(s); queue.push(s); } }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const kids = (prereqs[id] ?? []).filter((p) => inCh.has(p) && !seen.has(p)).sort(order);
    for (const k of kids) { seen.add(k); parent[k] = id; (children[id] ??= []).push(k); queue.push(k); }
  }
  for (const id of ids) if (!seen.has(id)) { seen.add(id); roots.push(id); } // cycles / stragglers

  const slot: Record<string, Pos> = {};
  let row = 0;
  const place = (id: string, depth: number): number => {
    const kids = children[id] ?? [];
    let y: number;
    if (!kids.length) { y = row; row += 1; }
    else { const ys = kids.map((k) => place(k, depth + 1)); y = (ys[0] + ys[ys.length - 1]) / 2; }
    slot[id] = { x: -depth * COL, y };
    return y;
  };
  for (const r of roots) { place(r, 0); row += 0.6; }
  const mid = slot[roots[0]]?.y ?? 0;
  const res: Record<string, Pos> = {};
  for (const id of ids) {
    const n = nodes[id];
    if (useStored && typeof n.questX === 'number' && typeof n.questY === 'number') res[id] = { x: n.questX, y: n.questY };
    else res[id] = { x: slot[id].x, y: Math.round((slot[id].y - mid) * ROW) };
  }
  return res;
}

export function bounds(pos: Record<string, Pos>) {
  const v = Object.values(pos);
  if (!v.length) return { minX: -5, minY: -5, maxX: 5, maxY: 5 };
  return {
    minX: Math.min(...v.map((p) => p.x)), minY: Math.min(...v.map((p) => p.y)),
    maxX: Math.max(...v.map((p) => p.x)), maxY: Math.max(...v.map((p) => p.y)),
  };
}
