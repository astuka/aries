// Tool registry for the Aries agent API. Every tool acts only on ctx.userId.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type Ctx = { db: SupabaseClient; userId: string; agentName: string };
export class ToolError extends Error {}

export type NodeType = 'goal' | 'skill' | 'routine' | 'task' | 'habit';
export type Node = {
  id: string; type: NodeType; x: number; y: number; label: string; checked: boolean;
  url?: string | null; lastResetCount?: number | null; streak?: number; highlighted?: boolean;
  resetsSinceLastCompletion?: number | null; checkedThisReset?: boolean; timesCheckedThisReset?: number;
  status?: string | null; sourceId?: string | null;
  [key: string]: unknown;
};
export type Edge = { id: string; source: string; target: string };
export type Tree = { nodes: Record<string, Node>; edges: Record<string, Edge>; textBoxes?: Record<string, unknown>; resetCount?: number; [k: string]: unknown };

export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  run: (ctx: Ctx, args: Record<string, unknown>) => Promise<unknown>;
};

const NODE_TYPES: NodeType[] = ['goal', 'skill', 'routine', 'task', 'habit'];
const LEAF_TYPES: NodeType[] = ['task', 'routine', 'habit'];
// Star Map states (keep in sync with src/lib/node-status.ts). Any status parks a node: no reset damage, not pending.
const NODE_STATUSES = ['in_progress', 'blocked', 'too_vague', 'on_hold', 'continuous', 'complete', 'draft'] as const;

// ---------- helpers ----------

export function str(args: Record<string, unknown>, key: string, opts: { required?: boolean; max?: number } = {}) {
  const v = args[key];
  if (v === undefined || v === null || v === '') {
    if (opts.required) throw new ToolError(`"${key}" is required`);
    return undefined;
  }
  if (typeof v !== 'string') throw new ToolError(`"${key}" must be a string`);
  const s = v.trim();
  if (opts.max && s.length > opts.max) throw new ToolError(`"${key}" is longer than ${opts.max} characters`);
  return s;
}

export function oneOf<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[], required = false) {
  const v = str(args, key, { required });
  if (v === undefined) return undefined;
  if (!allowed.includes(v as T)) throw new ToolError(`"${key}" must be one of: ${allowed.join(', ')}`);
  return v as T;
}

export function url(args: Record<string, unknown>, key = 'url') {
  const v = str(args, key, { max: 2000 });
  if (v === undefined) return undefined;
  try {
    const u = new URL(v);
    if (!['http:', 'https:', 'obsidian:'].includes(u.protocol)) throw new Error();
    return u.toString();
  } catch {
    throw new ToolError(`"${key}" must be an http(s) URL`);
  }
}

export function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export async function loadTree(ctx: Ctx) {
  const row = check(await ctx.db.from('skill_tree').select('data, updated_at').eq('user_id', ctx.userId).maybeSingle());
  const data = (row?.data ?? {}) as Tree;
  return {
    tree: { ...data, nodes: data.nodes ?? {}, edges: data.edges ?? {}, textBoxes: data.textBoxes ?? {}, resetCount: data.resetCount ?? 0 } as Tree,
    updatedAt: row?.updated_at as string | undefined,
  };
}

/** Read-modify-write the tree with compare-and-swap on updated_at, so a concurrent save from the app is never silently overwritten. */
export async function mutateTree<R>(ctx: Ctx, fn: (tree: Tree) => R): Promise<R> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { tree, updatedAt } = await loadTree(ctx);
    const result = fn(tree);
    const writer = `agent:${ctx.agentName}`;
    if (!updatedAt) {
      check(await ctx.db.from('skill_tree').insert({ user_id: ctx.userId, data: tree, last_writer: writer }));
      return result;
    }
    const written = check(
      await ctx.db.from('skill_tree').update({ data: tree, last_writer: writer })
        .eq('user_id', ctx.userId).eq('updated_at', updatedAt).select('user_id'),
    ) as unknown[];
    if (written.length) return result;
    await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
  }
  throw new ToolError('The skill tree kept changing underneath us (is the app saving right now?). Try again.');
}

function neighbors(tree: Tree, id: string) {
  return Object.values(tree.edges)
    .filter((e) => e.source === id || e.target === id)
    .map((e) => (e.source === id ? e.target : e.source))
    .filter((n) => tree.nodes[n]);
}

function goalId(tree: Tree) {
  return Object.values(tree.nodes).find((n) => n.type === 'goal')?.id;
}

/** Parent map from a BFS outward from the goal (edges are undirected in the app). */
function parentMap(tree: Tree) {
  const parent: Record<string, string | null> = {};
  const roots = [goalId(tree), ...Object.keys(tree.nodes)].filter(Boolean) as string[];
  for (const root of roots) {
    if (root in parent) continue;
    parent[root] = null;
    const queue = [root];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const n of neighbors(tree, cur)) {
        if (!(n in parent)) { parent[n] = cur; queue.push(n); }
      }
    }
  }
  return parent;
}

function isDone(tree: Tree, n: Node) {
  const reset = tree.resetCount ?? 0;
  if (n.type === 'routine' || n.type === 'habit') return n.lastResetCount === reset && n.checked;
  return Boolean(n.checked);
}

export function publicNode(tree: Tree, n: Node, parent?: string | null) {
  return {
    id: n.id,
    type: n.type,
    label: n.label,
    done: isDone(tree, n),
    ...(parent !== undefined ? { parent_id: parent } : {}),
    ...(n.url ? { url: n.url } : {}),
    ...(n.type === 'routine' ? { streak: n.streak ?? 0 } : {}),
    ...(n.highlighted ? { highlighted: true } : {}),
    ...(n.status ? { status: n.status, parked: true } : {}),
    ...(LEAF_TYPES.includes(n.type) && n.resetsSinceLastCompletion ? { resets_since_done: n.resetsSinceLastCompletion } : {}),
  };
}

function outline(tree: Tree) {
  const parent = parentMap(tree);
  const children: Record<string, string[]> = {};
  for (const [id, p] of Object.entries(parent)) if (p) (children[p] ??= []).push(id);
  const roots = Object.keys(parent).filter((id) => parent[id] === null);
  const lines: string[] = [];
  const walk = (id: string, depth: number) => {
    const n = tree.nodes[id];
    const mark = isDone(tree, n) ? '[x]' : '[ ]';
    const extra = [n.status ? `status ${n.status}` : '', n.type === 'routine' ? `streak ${n.streak ?? 0}` : '', n.highlighted ? 'highlighted' : '', n.url ? n.url : '']
      .filter(Boolean).join(', ');
    lines.push(`${'  '.repeat(depth)}- ${mark} ${n.label} (${n.type}, ${id}${extra ? `, ${extra}` : ''})`);
    for (const c of (children[id] ?? []).sort((a, b) => tree.nodes[a].label.localeCompare(tree.nodes[b].label))) walk(c, depth + 1);
  };
  for (const r of roots.sort((a, b) => (tree.nodes[a].type === 'goal' ? -1 : 0) - (tree.nodes[b].type === 'goal' ? -1 : 0))) walk(r, 0);
  return lines.join('\n') || '(empty tree)';
}

/** Place a new node outward from its parent, away from the parent's own parent, avoiding overlaps. */
function placeNode(tree: Tree, parentId?: string) {
  const all = Object.values(tree.nodes);
  const free = (x: number, y: number) => all.every((n) => Math.hypot(n.x - x, n.y - y) >= 110);
  if (!parentId) {
    if (!all.length) return { x: 0, y: 0 };
    for (let r = 300; r < 3000; r += 120) {
      for (let a = 0; a < 360; a += 20) {
        const x = Math.round(Math.cos((a * Math.PI) / 180) * r), y = Math.round(Math.sin((a * Math.PI) / 180) * r);
        if (free(x, y)) return { x, y };
      }
    }
    return { x: 0, y: 3000 };
  }
  const p = tree.nodes[parentId];
  const gp = parentMap(tree)[parentId];
  const from = gp ? tree.nodes[gp] : null;
  const base = from ? Math.atan2(p.y - from.y, p.x - from.x) : Math.random() * Math.PI * 2;
  for (const dist of [180, 240, 300, 380, 460]) {
    for (let i = 0; i < 12; i++) {
      const offset = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 10);
      const a = base + offset;
      const x = Math.round(p.x + Math.cos(a) * dist), y = Math.round(p.y + Math.sin(a) * dist);
      if (free(x, y)) return { x, y };
    }
  }
  return { x: p.x + 200, y: p.y + 200 };
}

export function requireNode(tree: Tree, id: string | undefined, what = 'node_id') {
  if (!id) throw new ToolError(`"${what}" is required`);
  const n = tree.nodes[id];
  if (!n) throw new ToolError(`No node with id ${id}. Use get_tree to find ids.`);
  return n;
}

function edgeBetween(tree: Tree, a: string, b: string) {
  return Object.values(tree.edges).find((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
}

export function todoOut(row: Record<string, unknown>) {
  return {
    id: row.id, title: row.title, completed: Boolean(row.completed),
    ...(row.due_date ? { due: isoToLocal(String(row.due_date)) } : {}),
    ...(row.priority ? { priority: row.priority } : {}),
    ...(row.difficulty ? { difficulty: row.difficulty } : {}),
    ...(row.context ? { context: row.context } : {}),
    ...(row.url ? { url: row.url } : {}),
    ...(row.description ? { description: row.description } : {}),
    ...(row.urgent ? { urgent: true } : {}),
    ...(row.recurrence && row.recurrence !== 'none' ? { recurrence: row.recurrence } : {}),
    ...(row.completed_at ? { completed_at: row.completed_at } : {}),
    ...(row.recurrence === 'repeatable' ? { times_completed: Number(row.times_completed ?? 0) } : {}),
    ...(row.archived_at ? { archived: true } : {}),
  };
}

// Dates/times are read and shown in the user's zone (the app stores local wall time as a UTC ISO string).
export const TZ = Deno.env.get('ARIES_TZ') || 'America/Los_Angeles';

/** Offset of TZ from UTC (minutes) at the given instant. */
function tzOffsetMinutes(at: Date): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' (wall time in TZ) -> UTC ISO string. Date-only = local midnight (no time). */
export function localToIso(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(v.trim());
  if (!m) throw new ToolError('"due_date" must be YYYY-MM-DD or YYYY-MM-DDTHH:MM (local time, ' + TZ + ')');
  const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) throw new ToolError('"due_date" is not a real date/time');
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = tzOffsetMinutes(new Date(guess - tzOffsetMinutes(new Date(guess)) * 60000));
  return new Date(guess - off * 60000).toISOString();
}

/** UTC ISO -> 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM' in TZ (time only when it is not midnight). */
export function isoToLocal(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso; // legacy date-only rows
  const local = new Date(at.getTime() + tzOffsetMinutes(at) * 60000).toISOString();
  const day = local.slice(0, 10), time = local.slice(11, 16);
  return time === '00:00' ? day : `${day} ${time}`;
}

function dueDate(args: Record<string, unknown>) {
  const v = str(args, 'due_date');
  if (v === undefined) return undefined;
  return localToIso(v);
}

// Keep in sync with src/lib/recurrence.ts.
const RECURRENCE_HELP = "none | daily | weekly | monthly | yearly | monthly-nth:<n>:<dow> (n 1-4 or -1 = last; dow 0 Sun .. 6 Sat; e.g. monthly-nth:1:6 = every first Saturday) | repeatable (do it any time, as often as you like; no due date; completing never closes it)";
function recurrence(args: Record<string, unknown>) {
  const v = str(args, 'recurrence');
  if (v === undefined) return undefined;
  if (!/^(none|daily|weekly|monthly|yearly|repeatable|monthly-nth:(-1|[1-4]):[0-6])$/.test(v)) throw new ToolError('"recurrence" must be ' + RECURRENCE_HELP);
  return v;
}

/** Resolve a context name (case-insensitive) to the stored name, creating it like the app does. 'Delay' is the app's own. */
export async function ensureContext(ctx: Ctx, name: string): Promise<{ context: string; context_id: string }> {
  if (name.toLowerCase() === 'delay') throw new ToolError('"Delay" is managed by the app.');
  const rows = check(await ctx.db.from('contexts').select('id,name').eq('user_id', ctx.userId)) as { id: string; name: string }[];
  const hit = rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (hit) return { context: hit.name, context_id: hit.id };
  const id = crypto.randomUUID();
  check(await ctx.db.from('contexts').insert({ id, user_id: ctx.userId, name }));
  return { context: name, context_id: id };
}

export const S = {
  str: (description: string) => ({ type: 'string', description }),
  enum: (values: readonly string[], description: string) => ({ type: 'string', enum: values, description }),
  bool: (description: string) => ({ type: 'boolean', description }),
};
export const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const READ = { readOnlyHint: true, openWorldHint: false };
export const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };



/** Next due date (local wall time in TZ, time of day kept) - mirrors src/lib/recurrence.ts nextDueDate. */
function nextDueIso(iso: string, rec: string): string {
  const local = isoToLocal(iso); // 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM'
  const [day, time = '00:00'] = local.split(' ');
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const at = (Y: number, M: number, D: number) => new Date(Date.UTC(Y, M, D, hh, mm));
  const cur = at(y, m - 1, d);
  let next: Date;
  const daysIn = (Y: number, M: number) => new Date(Date.UTC(Y, M + 1, 0)).getUTCDate();
  const nth = /^monthly-nth:(-1|[1-4]):([0-6])$/.exec(rec);
  if (rec === 'daily') next = at(y, m - 1, d + 1);
  else if (rec === 'weekly') next = at(y, m - 1, d + 7);
  else if (rec === 'monthly') next = at(y, m, Math.min(d, daysIn(y, m)));
  else if (rec === 'yearly') next = at(y + 1, m - 1, Math.min(d, daysIn(y + 1, m - 1)));
  else if (nth) {
    const n = Number(nth[1]), dow = Number(nth[2]);
    const pick = (Y: number, M: number) => {
      if (n === -1) { const last = at(Y, M, daysIn(Y, M)); return at(Y, M, last.getUTCDate() - ((last.getUTCDay() - dow + 7) % 7)); }
      const first = at(Y, M, 1);
      return at(Y, M, 1 + ((dow - first.getUTCDay() + 7) % 7) + (n - 1) * 7);
    };
    next = pick(y, m - 1);
    if (next <= cur) next = pick(y, m);
  } else return iso;
  const out = next.toISOString();
  return localToIso(time === '00:00' ? out.slice(0, 10) : `${out.slice(0, 10)}T${out.slice(11, 16)}`);
}

export async function findTodo(ctx: Ctx, id: string) {
  const rows = check(await ctx.db.from('todos').select('*').eq('user_id', ctx.userId).eq('id', id).limit(1)) as Record<string, unknown>[];
  if (!rows.length) throw new ToolError(`No todo with id ${id}. Use search_todos or list_todos.`);
  return rows[0];
}

// ---------- library (notes) ----------
const NOTE_KINDS = ['note', 'doc', 'reference', 'skill', 'log', 'fiction'] as const;
const LINK_TYPES = ['todo', 'node', 'note', 'url'] as const;
const NOTE_COLS = 'id,slug,title,body,kind,tags,context,visibility,source,pinned,archived_at,created_at,updated_at,updated_by,version';

export function tags(args: Record<string, unknown>, key = 'tags') {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : null;
  if (!list) throw new ToolError(`"${key}" must be a list of strings (or comma-separated)`);
  const out = [...new Set(list.map((t) => String(t).trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean))];
  if (out.length > 30 || out.some((t) => t.length > 40)) throw new ToolError(`"${key}": at most 30 tags of 40 characters`);
  return out;
}

/** Text fields may arrive base64-encoded (body_encoding: "base64"), because Supabase's edge firewall blocks some
 *  legitimate content (code samples such as require('fs')...) in plain JSON bodies. */
export function decodeText(args: Record<string, unknown>, key: string) {
  if (args.body_encoding !== 'base64' || typeof args[key] !== 'string') return;
  try {
    const bin = atob(String(args[key]).replace(/\s+/g, ''));
    args[key] = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    throw new ToolError(`"${key}" is not valid base64-encoded UTF-8`);
  }
}

export function slugify(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'note';
}

function noteOut(row: Record<string, unknown>, full = true) {
  return {
    id: row.id, slug: row.slug ?? null, title: row.title, kind: row.kind,
    tags: row.tags ?? [], ...(row.context ? { context: row.context } : {}),
    visibility: row.visibility, ...(row.pinned ? { pinned: true } : {}), ...(row.archived_at ? { archived: true } : {}),
    version: row.version, updated_at: row.updated_at, ...(row.updated_by ? { updated_by: row.updated_by } : {}),
    ...(row.source ? { source: row.source } : {}),
    ...(full ? { body: row.body } : {}),
  };
}

/** A note by uuid or slug, owned by the caller. */
async function findNote(ctx: Ctx, ref: string) {
  const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
  const rows = check(await ctx.db.from('notes').select(NOTE_COLS).eq('user_id', ctx.userId).eq(isId ? 'id' : 'slug', isId ? ref : ref.toLowerCase()).limit(1)) as Record<string, unknown>[];
  if (!rows.length) throw new ToolError(`No note "${ref}". Use search_library to find notes.`);
  return rows[0];
}

async function uniqueSlug(ctx: Ctx, base: string) {
  const rows = check(await ctx.db.from('notes').select('slug').eq('user_id', ctx.userId).like('slug', `${base}%`)) as { slug: string }[];
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  throw new ToolError('Could not find a free slug');
}

// ---------- tools ----------

export const TOOLS: Tool[] = [
  {
    name: 'complete_todo',
    title: 'Complete a todo',
    description: 'Mark a todo done. A recurring todo moves to its next due date instead (like the app); a repeatable todo just counts one more time (times_completed +1) and stays open. Undo with uncomplete_todo. No gold/health effects from agents.',
    inputSchema: obj({ todo_id: S.str('Todo id') }, ['todo_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const t = await findTodo(ctx, str(args, 'todo_id', { required: true })!);
      if (t.completed) throw new ToolError('Already completed.');
      const now = new Date().toISOString();
      const rec = String(t.recurrence ?? 'none');
      const patch: Record<string, unknown> = { completed_at: now };
      if (rec === 'repeatable') {
        patch.times_completed = Number(t.times_completed ?? 0) + 1; // never closes
      } else if (rec !== 'none' && t.due_date) {
        patch.prev_due_date = t.due_date;
        patch.due_date = nextDueIso(String(t.due_date), rec);
      } else {
        patch.completed = 1;
      }
      const rows = check(await ctx.db.from('todos').update(patch).eq('user_id', ctx.userId).eq('id', t.id).select('*')) as Record<string, unknown>[];
      return { ...todoOut(rows[0]), ...(patch.due_date ? { recurring: true, moved_to: isoToLocal(String(patch.due_date)) } : {}) };
    },
  },
  {
    name: 'uncomplete_todo',
    title: 'Undo completing a todo',
    description: 'Reopen a completed todo, move a recurring todo back to the due date it had before complete_todo, or take one count off a repeatable todo.',
    inputSchema: obj({ todo_id: S.str('Todo id') }, ['todo_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const t = await findTodo(ctx, str(args, 'todo_id', { required: true })!);
      const patch: Record<string, unknown> = { completed: 0, atomic_completed: 0, completed_at: null };
      if (t.recurrence === 'repeatable' && !t.completed) {
        if (!Number(t.times_completed ?? 0)) throw new ToolError('Not completed yet, nothing to undo.');
        patch.times_completed = Number(t.times_completed) - 1;
      } else if (t.prev_due_date) { patch.due_date = t.prev_due_date; patch.prev_due_date = null; }
      else if (!t.completed) throw new ToolError('Not completed, nothing to undo.');
      const rows = check(await ctx.db.from('todos').update(patch).eq('user_id', ctx.userId).eq('id', t.id).select('*')) as Record<string, unknown>[];
      return todoOut(rows[0]);
    },
  },
  {
    name: 'archive_todo',
    title: 'Archive a todo',
    description: 'Hide a todo from the app without deleting it (kept in the database). Undo with unarchive_todo. Prefer this over delete_todo.',
    inputSchema: obj({ todo_id: S.str('Todo id'), unarchive: S.bool('Set true to restore instead') }, ['todo_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const t = await findTodo(ctx, str(args, 'todo_id', { required: true })!);
      const archived_at = args.unarchive === true ? null : new Date().toISOString();
      const rows = check(await ctx.db.from('todos').update({ archived_at }).eq('user_id', ctx.userId).eq('id', t.id).select('*')) as Record<string, unknown>[];
      return todoOut(rows[0]);
    },
  },
  {
    name: 'unarchive_todo',
    title: 'Restore an archived todo',
    description: 'Bring an archived todo back into the app.',
    inputSchema: obj({ todo_id: S.str('Todo id') }, ['todo_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const t = await findTodo(ctx, str(args, 'todo_id', { required: true })!);
      const rows = check(await ctx.db.from('todos').update({ archived_at: null }).eq('user_id', ctx.userId).eq('id', t.id).select('*')) as Record<string, unknown>[];
      return todoOut(rows[0]);
    },
  },
  {
    name: 'complete_node',
    title: 'Check a node off',
    description: 'Mark a skill-tree node done (routines/habits count for the current reset). Undo with uncomplete_node. No gold/health effects from agents.',
    inputSchema: obj({ node_id: S.str('Node id'), undo: S.bool('Set true to uncheck instead') }, ['node_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const id = str(args, 'node_id', { required: true });
      const undo = args.undo === true;
      return await mutateTree(ctx, (tree) => {
        const n = requireNode(tree, id);
        const reset = tree.resetCount ?? 0;
        if (undo) {
          n.checked = false;
          if (n.type === 'habit') { n.checkedThisReset = false; n.timesCheckedThisReset = Math.max(0, (n.timesCheckedThisReset ?? 1) - 1); }
          if (n.lastResetCount === reset) n.lastResetCount = (n.prevLastResetCount as number | null | undefined) ?? null;
        } else {
          n.prevLastResetCount = n.lastResetCount ?? null;
          n.checked = true;
          n.lastResetCount = reset;
          n.highlighted = false;
          if (n.type === 'habit') { n.checkedThisReset = true; n.timesCheckedThisReset = (n.timesCheckedThisReset ?? 0) + 1; }
          if (n.type === 'routine') n.resetsSinceLastCompletion = null;
        }
        return publicNode(tree, n);
      });
    },
  },
  {
    name: 'uncomplete_node',
    title: 'Uncheck a node',
    description: 'Undo complete_node.',
    inputSchema: obj({ node_id: S.str('Node id') }, ['node_id']),
    annotations: WRITE,
    async run(ctx, args) {
      return await (TOOLS.find((t) => t.name === 'complete_node')!).run(ctx, { node_id: args.node_id, undo: true });
    },
  },
  {
    name: 'archive_node',
    title: 'Archive a node',
    description: 'Remove a node (and its connections) from the tree but keep a copy you can bring back with restore_node. Prefer this over delete_node. Children stay in the tree, disconnected.',
    inputSchema: obj({ node_id: S.str('Node id') }, ['node_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const id = str(args, 'node_id', { required: true })!;
      let snapshot: { node: Node; edges: Edge[] } | null = null;
      const result = await mutateTree(ctx, (tree) => {
        const n = requireNode(tree, id);
        if (n.type === 'goal') throw new ToolError('The goal node can\'t be archived.');
        const edges = Object.values(tree.edges).filter((e) => e.source === id || e.target === id);
        snapshot = { node: structuredClone(n), edges: structuredClone(edges) };
        delete tree.nodes[id];
        for (const e of edges) delete tree.edges[e.id];
        return { archived: n.label, edges_removed: edges.length };
      });
      const snap = snapshot as unknown as { node: Node; edges: Edge[] };
      const row = check(await ctx.db.from('skill_tree_archive').insert({
        user_id: ctx.userId, node_id: id, label: snap.node.label, node: snap.node, edges: snap.edges, archived_by: `agent:${ctx.agentName}`,
      }).select('id').single()) as { id: string };
      return { ...result, archive_id: row.id };
    },
  },
  {
    name: 'list_archived_nodes',
    title: 'List archived nodes',
    description: 'Nodes removed with archive_node (newest first) that can be restored.',
    inputSchema: obj({ include_restored: S.bool('Also list ones already restored') }),
    annotations: READ,
    async run(ctx, args) {
      let q = ctx.db.from('skill_tree_archive').select('id,node_id,label,archived_by,archived_at,restored_at').eq('user_id', ctx.userId).order('archived_at', { ascending: false }).limit(100);
      if (args.include_restored !== true) q = q.is('restored_at', null);
      return { archived: check(await q) };
    },
  },
  {
    name: 'restore_node',
    title: 'Restore an archived node',
    description: 'Put an archived node back where it was, with any connections whose other node still exists.',
    inputSchema: obj({ archive_id: S.str('Id from archive_node / list_archived_nodes') }, ['archive_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const aid = str(args, 'archive_id', { required: true })!;
      const rows = check(await ctx.db.from('skill_tree_archive').select('*').eq('user_id', ctx.userId).eq('id', aid).is('restored_at', null).limit(1)) as Record<string, unknown>[];
      if (!rows.length) throw new ToolError('No restorable archived node with that id.');
      const node = rows[0].node as Node, edges = rows[0].edges as Edge[];
      const result = await mutateTree(ctx, (tree) => {
        if (tree.nodes[node.id]) throw new ToolError('A node with that id is already in the tree.');
        tree.nodes[node.id] = node;
        let kept = 0;
        for (const e of edges) if (tree.nodes[e.source] && tree.nodes[e.target]) { tree.edges[e.id] = e; kept++; }
        return { restored: node.label, node_id: node.id, edges_restored: kept, edges_dropped: edges.length - kept };
      });
      check(await ctx.db.from('skill_tree_archive').update({ restored_at: new Date().toISOString() }).eq('id', aid));
      return result;
    },
  },
  {
    name: 'search_library',
    title: 'Search the Library',
    description: 'Search Jacob\'s Library (his private notes, docs, references, agent skills and logs) by meaning: ranked full-text search over title, tags, slug and body, tolerant of small typos. Search here FIRST before asking him something or inventing a procedure. Empty query lists recent notes. Returns ids, slugs, titles and a snippet; read one with get_note.',
    inputSchema: obj({
      query: S.str('Words to look for (websearch syntax: "exact phrase", -exclude, or)'),
      kind: S.enum(NOTE_KINDS, 'Only this shelf'),
      tags: { type: 'array', items: { type: 'string' }, description: 'Only notes with ALL of these tags' },
      include_archived: S.bool('Also search archived notes'),
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max results (default 15)' },
    }),
    annotations: READ,
    async run(ctx, args) {
      const rows = check(await ctx.db.rpc('search_notes', {
        q: str(args, 'query', { max: 500 }) ?? '', p_kind: oneOf(args, 'kind', NOTE_KINDS) ?? null,
        p_tags: tags(args) ?? null, p_include_archived: args.include_archived === true,
        p_limit: typeof args.limit === 'number' ? args.limit : 15, p_user_id: ctx.userId,
      })) as Record<string, unknown>[];
      return { results: rows.map((r) => ({ ...noteOut(r, false), snippet: r.snippet })) };
    },
  },
  {
    name: 'get_note',
    title: 'Read a note',
    description: 'Full note by id or slug: markdown body, tags, version, plus its links (todos, tree nodes, other notes, URLs) and backlinks from other notes.',
    inputSchema: obj({ note: S.str('Note id or slug') }, ['note']),
    annotations: READ,
    async run(ctx, args) {
      const n = await findNote(ctx, str(args, 'note', { required: true })!);
      const links = check(await ctx.db.from('note_links').select('target_type,target_id').eq('user_id', ctx.userId).eq('note_id', n.id)) as Record<string, unknown>[];
      const back = check(await ctx.db.from('note_links').select('note_id').eq('user_id', ctx.userId).eq('target_type', 'note').eq('target_id', n.id)) as { note_id: string }[];
      return { ...noteOut(n), links, backlinks: back.map((b) => b.note_id) };
    },
  },
  {
    name: 'add_note',
    title: 'Add a note',
    description: 'Save a note to the Library. kind: note (default; facts, decisions), doc (longer brief), reference (links, specs, lookups), skill (an agent procedure), log (dated record; use update_note append to extend), fiction (Jacob\'s stories/manuscripts; top shelf, ordered by a shortlist-N tag). Give it tags so it can be found, and a short slug when other notes or agents will refer to it. Private by default.',
    inputSchema: obj({
      title: S.str('Title'),
      body: S.str('Markdown body'),
      kind: S.enum(NOTE_KINDS, 'Shelf (default note)'),
      tags: { type: 'array', items: { type: 'string' }, description: 'Tags (lowercase, hyphenated)' },
      slug: S.str('Stable handle, e.g. api-keys-expiry (default: from the title)'),
      context: S.str('Context, like todo contexts (Home, Work, ...)'),
      source: S.str('Where it came from (a URL, file path, or who said it)'),
      pinned: S.bool('Pin to the top of the Library'),
      links: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: LINK_TYPES }, id: { type: 'string' } }, required: ['type', 'id'] }, description: 'Things this note is about: todo ids, tree node ids, note ids, URLs' },
      body_encoding: S.enum(['plain', 'base64'], 'Set base64 when body/append is base64-encoded UTF-8 (use for code-heavy text; the edge firewall blocks some code in plain bodies)'),
    }, ['title']),
    annotations: WRITE,
    async run(ctx, args) {
      decodeText(args, 'body');
      const title = str(args, 'title', { required: true, max: 300 })!;
      const wanted = str(args, 'slug', { max: 100 });
      if (wanted && !/^[a-z0-9][a-z0-9-]{0,99}$/.test(wanted)) throw new ToolError('"slug" must be lowercase letters, digits and hyphens');
      const slug = wanted ?? await uniqueSlug(ctx, slugify(title));
      const row = {
        user_id: ctx.userId, title, body: str(args, 'body', { max: 200000 }) ?? '', slug,
        kind: oneOf(args, 'kind', NOTE_KINDS) ?? 'note', tags: tags(args) ?? [], context: str(args, 'context', { max: 60 }) ?? null,
        source: str(args, 'source', { max: 500 }) ?? `agent:${ctx.agentName}`, pinned: args.pinned === true,
        updated_by: `agent:${ctx.agentName}`,
      };
      const res = await ctx.db.from('notes').insert(row).select(NOTE_COLS).single();
      if (res.error?.code === '23505') throw new ToolError(`Slug "${slug}" is taken. Pick another or update that note.`);
      const n = check(res) as Record<string, unknown>;
      const links = Array.isArray(args.links) ? args.links as { type: string; id: string }[] : [];
      for (const l of links) {
        if (!LINK_TYPES.includes(l.type as typeof LINK_TYPES[number]) || !l.id) throw new ToolError('Each link needs type (todo|node|note|url) and id');
        check(await ctx.db.from('note_links').upsert({ user_id: ctx.userId, note_id: n.id, target_type: l.type, target_id: String(l.id).slice(0, 2000) }, { onConflict: 'note_id,target_type,target_id', ignoreDuplicates: true }));
      }
      return noteOut(n);
    },
  },
  {
    name: 'update_note',
    title: 'Edit a note',
    description: 'Change a note. Pass expected_version (from get_note) so you never overwrite a newer edit; the call fails if it changed. Every edit to title/body/tags keeps the old copy (note_history). append adds text to the end of the body (good for logs). archived hides it from default searches.',
    inputSchema: obj({
      note: S.str('Note id or slug'),
      expected_version: { type: 'integer', description: 'Version you read; refuses if the note has moved on' },
      title: S.str('New title'),
      body: S.str('Replace the body'),
      append: S.str('Text to append to the body (on a new line)'),
      kind: S.enum(NOTE_KINDS, 'Move to another shelf'),
      tags: { type: 'array', items: { type: 'string' }, description: 'Replace the tags' },
      slug: S.str('New slug'),
      context: S.str('Context; empty string clears it'),
      visibility: S.enum(['private', 'public'], 'public = may later appear on jacob-robinson.com (nothing publishes yet)'),
      pinned: S.bool('Pin / unpin'),
      archived: S.bool('Archive / unarchive'),
      body_encoding: S.enum(['plain', 'base64'], 'Set base64 when body/append is base64-encoded UTF-8 (use for code-heavy text; the edge firewall blocks some code in plain bodies)'),
    }, ['note']),
    annotations: WRITE,
    async run(ctx, args) {
      decodeText(args, 'body');
      decodeText(args, 'append');
      const n = await findNote(ctx, str(args, 'note', { required: true })!);
      if (typeof args.expected_version === 'number' && args.expected_version !== n.version) {
        throw new ToolError(`Note is at version ${n.version}, not ${args.expected_version}. Re-read it with get_note and merge.`);
      }
      if (args.body !== undefined && args.append !== undefined) throw new ToolError('Use body or append, not both.');
      const patch: Record<string, unknown> = { updated_by: `agent:${ctx.agentName}` };
      const t = str(args, 'title', { max: 300 }); if (t) patch.title = t;
      if (typeof args.body === 'string') patch.body = str(args, 'body', { max: 200000 }) ?? '';
      const ap = str(args, 'append', { max: 50000 }); if (ap) patch.body = `${String(n.body ?? '').replace(/\s+$/, '')}\n${ap}`;
      const k = oneOf(args, 'kind', NOTE_KINDS); if (k) patch.kind = k;
      const tg = tags(args); if (tg) patch.tags = tg;
      const sl = str(args, 'slug', { max: 100 }); if (sl) { if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(sl)) throw new ToolError('Bad slug'); patch.slug = sl; }
      if (args.context === '') patch.context = null; else { const c = str(args, 'context', { max: 60 }); if (c) patch.context = c; }
      const vis = oneOf(args, 'visibility', ['private', 'public'] as const); if (vis) patch.visibility = vis;
      if (typeof args.pinned === 'boolean') patch.pinned = args.pinned;
      if (typeof args.archived === 'boolean') patch.archived_at = args.archived ? new Date().toISOString() : null;
      if (Object.keys(patch).length === 1) throw new ToolError('Nothing to change.');
      // Compare-and-swap on version so two writers can't silently clobber each other.
      const res = await ctx.db.from('notes').update(patch).eq('user_id', ctx.userId).eq('id', n.id).eq('version', n.version).select(NOTE_COLS);
      if (res.error?.code === '23505') throw new ToolError('That slug is taken.');
      const rows = check(res) as Record<string, unknown>[];
      if (!rows.length) throw new ToolError('The note changed while you were editing. Re-read it and try again.');
      return noteOut(rows[0]);
    },
  },
  {
    name: 'note_history',
    title: 'Note history',
    description: 'Earlier versions of a note (newest first), to see what changed or restore text with update_note.',
    inputSchema: obj({ note: S.str('Note id or slug'), include_bodies: S.bool('Include full old bodies (default: first 300 characters)') }, ['note']),
    annotations: READ,
    async run(ctx, args) {
      const n = await findNote(ctx, str(args, 'note', { required: true })!);
      const rows = check(await ctx.db.from('note_revisions').select('version,title,body,tags,edited_by,edited_at').eq('user_id', ctx.userId).eq('note_id', n.id).order('version', { ascending: false }).limit(50)) as Record<string, unknown>[];
      return { current_version: n.version, revisions: rows.map((r) => ({ ...r, body: args.include_bodies === true ? r.body : String(r.body).slice(0, 300) })) };
    },
  },
  {
    name: 'link_note',
    title: 'Link a note',
    description: 'Connect a note to a todo, a tree node, another note or a URL (or remove that link with remove=true). Links show up in get_note on both sides.',
    inputSchema: obj({
      note: S.str('Note id or slug'),
      target_type: S.enum(LINK_TYPES, 'What to link to'),
      target_id: S.str('Todo id, node id, note id/slug, or URL'),
      remove: S.bool('Remove the link instead'),
    }, ['note', 'target_type', 'target_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const n = await findNote(ctx, str(args, 'note', { required: true })!);
      const type = oneOf(args, 'target_type', LINK_TYPES, true)!;
      let target = str(args, 'target_id', { required: true, max: 2000 })!;
      if (type === 'note') target = String((await findNote(ctx, target)).id);
      if (args.remove === true) {
        check(await ctx.db.from('note_links').delete().eq('user_id', ctx.userId).eq('note_id', n.id).eq('target_type', type).eq('target_id', target));
        return { removed: true };
      }
      check(await ctx.db.from('note_links').upsert({ user_id: ctx.userId, note_id: n.id, target_type: type, target_id: target }, { onConflict: 'note_id,target_type,target_id', ignoreDuplicates: true }));
      return { linked: { note: n.id, target_type: type, target_id: target } };
    },
  },
  {
    name: 'list_tags',
    title: 'List Library tags',
    description: 'Every tag in the Library with how many notes use it, most used first. Use existing tags instead of inventing near-duplicates.',
    inputSchema: obj({}),
    annotations: READ,
    async run(ctx) {
      const rows = check(await ctx.db.from('notes').select('tags,kind').eq('user_id', ctx.userId).is('archived_at', null)) as { tags: string[]; kind: string }[];
      const count: Record<string, number> = {}, kinds: Record<string, number> = {};
      for (const r of rows) { kinds[r.kind] = (kinds[r.kind] ?? 0) + 1; for (const t of r.tags ?? []) count[t] = (count[t] ?? 0) + 1; }
      return { notes: rows.length, kinds, tags: Object.entries(count).sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, notes: n })) };
    },
  },
  {
    name: 'search_todos',
    title: 'Search todos',
    description: 'Find todos by meaning (ranked full-text over title, description and context; small typos OK) instead of listing them all.',
    inputSchema: obj({ query: S.str('Words to look for'), include_completed: S.bool('Also search completed todos'), limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['query']),
    annotations: READ,
    async run(ctx, args) {
      const rows = check(await ctx.db.rpc('search_todos', {
        q: str(args, 'query', { required: true, max: 500 }), p_include_completed: args.include_completed === true,
        p_limit: typeof args.limit === 'number' ? args.limit : 20, p_user_id: ctx.userId,
      })) as Record<string, unknown>[];
      return { results: rows.map((r) => ({ id: r.id, title: r.title, ...(r.due_date ? { due: isoToLocal(String(r.due_date)) } : {}), ...(r.context ? { context: r.context } : {}), ...(r.completed ? { completed: true } : {}), ...(r.description ? { description: String(r.description).slice(0, 300) } : {}) })) };
    },
  },
  {
    name: 'get_overview',
    title: 'Overview',
    description: 'Health, gold, the current reset, counts of nodes by type, what is still pending this reset, highlighted (planned) nodes, and inbox/todo counts. Start here.',
    inputSchema: obj({}),
    annotations: READ,
    async run(ctx) {
      const [{ tree }, profile, inbox, todos] = await Promise.all([
        loadTree(ctx),
        ctx.db.from('user_profile').select('name, health, gold_count, damage_taken').eq('user_id', ctx.userId).maybeSingle(),
        ctx.db.from('inbox').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId),
        ctx.db.from('todos').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId).eq('completed', 0),
      ]);
      const nodes = Object.values(tree.nodes);
      const byType = Object.fromEntries(NODE_TYPES.map((t) => [t, nodes.filter((n) => n.type === t).length]));
      const pending = nodes.filter((n) => (n.type === 'task' || n.type === 'routine') && !n.status && !isDone(tree, n));
      return {
        profile: profile.data
          ? { name: profile.data.name, health: profile.data.health, gold: profile.data.gold_count, damage_taken: profile.data.damage_taken }
          : null,
        reset_count: tree.resetCount ?? 0,
        nodes_by_type: byType,
        goal: nodes.find((n) => n.type === 'goal')?.label ?? null,
        pending_this_reset: pending.map((n) => ({ id: n.id, type: n.type, label: n.label })),
        highlighted: nodes.filter((n) => n.highlighted).map((n) => ({ id: n.id, label: n.label })),
        inbox_items: inbox.count ?? 0,
        open_todos: todos.count ?? 0,
      };
    },
  },
  {
    name: 'get_tree',
    title: 'Read the skill tree',
    description: 'The whole skill tree. format "outline" (default) is an indented text outline from the goal outward, best for reading; "json" returns nodes with parent_id plus raw edges.',
    inputSchema: obj({ format: S.enum(['outline', 'json'], 'Output format (default outline)') }),
    annotations: READ,
    async run(ctx, args) {
      const { tree } = await loadTree(ctx);
      if ((oneOf(args, 'format', ['outline', 'json'] as const) ?? 'outline') === 'outline') return outline(tree);
      const parent = parentMap(tree);
      return {
        reset_count: tree.resetCount ?? 0,
        nodes: Object.values(tree.nodes).map((n) => publicNode(tree, n, parent[n.id] ?? null)),
        edges: Object.values(tree.edges).map(({ source, target }) => ({ source, target })),
      };
    },
  },
  {
    name: 'add_node',
    title: 'Add a node',
    description: 'Add a node to the skill tree, connected to parent_id (positioned automatically). Types: goal (only one, the center), skill (a branch), task (done once), routine (recurring, builds a streak), habit (optional, repeatable).',
    inputSchema: obj({
      type: S.enum(NODE_TYPES, 'Node type'),
      label: S.str('Short label shown on the node'),
      parent_id: S.str('Node to attach to (usually a skill or the goal). Omit only for the goal or a free-floating node.'),
      url: S.str('Optional link opened from the node'),
    }, ['type', 'label']),
    annotations: WRITE,
    async run(ctx, args) {
      const type = oneOf(args, 'type', NODE_TYPES, true)!;
      const label = str(args, 'label', { required: true, max: 120 })!;
      const parentId = str(args, 'parent_id');
      const link = url(args);
      return await mutateTree(ctx, (tree) => {
        if (type === 'goal' && goalId(tree)) throw new ToolError('There is already a goal node; the tree has exactly one.');
        if (parentId) requireNode(tree, parentId, 'parent_id');
        const id = crypto.randomUUID();
        const { x, y } = placeNode(tree, parentId);
        tree.nodes[id] = { id, type, label, x, y, checked: false, lastCheckedDate: null, lastResetCount: null, ...(link ? { url: link } : {}) };
        if (parentId) tree.edges[`${parentId}-${id}`] = { id: `${parentId}-${id}`, source: parentId, target: id };
        return publicNode(tree, tree.nodes[id], parentId ?? null);
      });
    },
  },
  {
    name: 'update_node',
    title: 'Edit a node',
    description: 'Rename a node, change its type, set or clear its URL or Star Map status, or highlight it for today\'s plan. A node with a status is parked (no reset damage); clearing the status activates it in the game. Use complete_node to check it off.',
    inputSchema: obj({
      node_id: S.str('Node id'),
      label: S.str('New label'),
      type: S.enum(NODE_TYPES.filter((t) => t !== 'goal'), 'New type'),
      url: S.str('New URL; empty string clears it'),
      highlighted: S.bool('Highlight for today\'s plan'),
      status: S.str('Star Map status: ' + NODE_STATUSES.join(' | ') + '; empty string clears it (activates the node)'),
    }, ['node_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const id = str(args, 'node_id', { required: true });
      const label = str(args, 'label', { max: 120 });
      const type = oneOf(args, 'type', NODE_TYPES.filter((t) => t !== 'goal'));
      const clearUrl = args.url === '';
      const link = clearUrl ? undefined : url(args);
      const highlighted = args.highlighted;
      if (highlighted !== undefined && typeof highlighted !== 'boolean') throw new ToolError('"highlighted" must be true or false');
      const clearStatus = args.status === '';
      const status = clearStatus ? undefined : oneOf(args, 'status', NODE_STATUSES);
      return await mutateTree(ctx, (tree) => {
        const n = requireNode(tree, id);
        if (type && n.type === 'goal') throw new ToolError('The goal node\'s type cannot change.');
        if (label) n.label = label;
        if (type) n.type = type;
        if (clearUrl) n.url = null; else if (link) n.url = link;
        if (typeof highlighted === 'boolean') n.highlighted = highlighted;
        if (clearStatus) n.status = null; else if (status) n.status = status;
        return publicNode(tree, n);
      });
    },
  },
  {
    name: 'delete_node',
    title: 'Delete a node',
    description: 'Delete a node and its connections. Children stay in the tree but become disconnected; reattach them with connect_nodes. Only do this when the user asked.',
    inputSchema: obj({ node_id: S.str('Node id') }, ['node_id']),
    annotations: DESTRUCTIVE,
    async run(ctx, args) {
      const id = str(args, 'node_id', { required: true });
      return await mutateTree(ctx, (tree) => {
        const n = requireNode(tree, id);
        const orphaned = neighbors(tree, id!).filter((c) => parentMap(tree)[c] === id).map((c) => tree.nodes[c].label);
        delete tree.nodes[id!];
        for (const [eid, e] of Object.entries(tree.edges)) if (e.source === id || e.target === id) delete tree.edges[eid];
        return { deleted: n.label, disconnected_children: orphaned };
      });
    },
  },
  {
    name: 'connect_nodes',
    title: 'Connect two nodes',
    description: 'Draw an edge from parent_id to child_id (e.g. attach a task to a skill).',
    inputSchema: obj({ parent_id: S.str('Parent node id'), child_id: S.str('Child node id') }, ['parent_id', 'child_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const a = str(args, 'parent_id', { required: true })!, b = str(args, 'child_id', { required: true })!;
      if (a === b) throw new ToolError('A node cannot connect to itself.');
      return await mutateTree(ctx, (tree) => {
        requireNode(tree, a, 'parent_id'); requireNode(tree, b, 'child_id');
        if (edgeBetween(tree, a, b)) return { connected: true, already: true };
        tree.edges[`${a}-${b}`] = { id: `${a}-${b}`, source: a, target: b };
        return { connected: true };
      });
    },
  },
  {
    name: 'disconnect_nodes',
    title: 'Disconnect two nodes',
    description: 'Remove the edge between two nodes.',
    inputSchema: obj({ node_a: S.str('Node id'), node_b: S.str('Node id') }, ['node_a', 'node_b']),
    annotations: WRITE,
    async run(ctx, args) {
      const a = str(args, 'node_a', { required: true })!, b = str(args, 'node_b', { required: true })!;
      return await mutateTree(ctx, (tree) => {
        const e = edgeBetween(tree, a, b);
        if (!e) throw new ToolError('Those nodes are not connected.');
        delete tree.edges[e.id];
        return { disconnected: true };
      });
    },
  },
  {
    name: 'list_inbox',
    title: 'List inbox',
    description: 'Items waiting in the inbox to be turned into nodes, newest first.',
    inputSchema: obj({}),
    annotations: READ,
    async run(ctx) {
      const rows = check(await ctx.db.from('inbox').select('id, name, url, node_category, created_at').eq('user_id', ctx.userId).order('created_at', { ascending: false }));
      return { items: rows };
    },
  },
  {
    name: 'add_inbox_item',
    title: 'Add to inbox',
    description: 'Drop an idea into the inbox for the user to place on the tree later. Best for suggestions the user has not committed to.',
    inputSchema: obj({
      name: S.str('What it is'),
      url: S.str('Optional link'),
      node_category: S.enum(NODE_TYPES.filter((t) => t !== 'goal'), 'Suggested node type'),
    }, ['name']),
    annotations: WRITE,
    async run(ctx, args) {
      const row = {
        id: crypto.randomUUID(), user_id: ctx.userId,
        name: str(args, 'name', { required: true, max: 200 }),
        url: url(args) ?? null,
        node_category: oneOf(args, 'node_category', NODE_TYPES.filter((t) => t !== 'goal')) ?? null,
        created_at: new Date().toISOString(),
      };
      check(await ctx.db.from('inbox').insert(row));
      const { user_id: _u, ...out } = row;
      return out;
    },
  },
  {
    name: 'delete_inbox_item',
    title: 'Remove from inbox',
    description: 'Remove an inbox item (e.g. after turning it into a node).',
    inputSchema: obj({ item_id: S.str('Inbox item id') }, ['item_id']),
    annotations: DESTRUCTIVE,
    async run(ctx, args) {
      const id = str(args, 'item_id', { required: true });
      const rows = check(await ctx.db.from('inbox').delete().eq('user_id', ctx.userId).eq('id', id).select('id')) as unknown[];
      if (!rows.length) throw new ToolError(`No inbox item with id ${id}`);
      return { deleted: id };
    },
  },
  {
    name: 'list_todos',
    title: 'List todos',
    description: 'Todos in the planner. Open ones by default.',
    inputSchema: obj({ include_completed: S.bool('Also include completed todos'), include_archived: S.bool('Also include archived todos') }),
    annotations: READ,
    async run(ctx, args) {
      let q = ctx.db.from('todos').select('*').eq('user_id', ctx.userId).order('due_date', { ascending: true, nullsFirst: false });
      if (args.include_completed !== true) q = q.eq('completed', 0);
      if (args.include_archived !== true) q = q.is('archived_at', null);
      const rows = check(await q) as Record<string, unknown>[];
      return { todos: rows.map(todoOut) };
    },
  },
  {
    name: 'add_todo',
    title: 'Add a todo',
    description: 'Add a todo to the planner.',
    inputSchema: obj({
      title: S.str('What to do'),
      description: S.str('Longer notes'),
      due_date: S.str('YYYY-MM-DD, or YYYY-MM-DDTHH:MM for a time of day (local time, ' + TZ + ')'),
      context: S.str('Where/when it can be done, e.g. "Home" (created if new; shown as a group in Today)'),
      priority: S.enum(['low', 'medium', 'high'], 'Priority'),
      difficulty: S.enum(['easy', 'medium', 'hard'], 'Difficulty (sets the gold reward)'),
      url: S.str('Optional link'),
      urgent: S.bool('Urgent: skips cleanup and gets defaults'),
      recurrence: S.str('Repeat: ' + RECURRENCE_HELP),
    }, ['title']),
    annotations: WRITE,
    async run(ctx, args) {
      const row = {
        id: crypto.randomUUID(), user_id: ctx.userId,
        title: str(args, 'title', { required: true, max: 300 }),
        description: str(args, 'description', { max: 5000 }) ?? null,
        due_date: dueDate(args) ?? null,
        priority: oneOf(args, 'priority', ['low', 'medium', 'high'] as const) ?? null,
        difficulty: oneOf(args, 'difficulty', ['easy', 'medium', 'hard'] as const) ?? null,
        url: url(args) ?? null,
        urgent: args.urgent === true ? 1 : 0,
        recurrence: recurrence(args) ?? 'none',
        completed: 0,
        created_at: new Date().toISOString(),
        ...(str(args, 'context') ? await ensureContext(ctx, str(args, 'context', { max: 60 })!) : {}),
      };
      check(await ctx.db.from('todos').insert(row));
      return todoOut(row);
    },
  },
  {
    name: 'update_todo',
    title: 'Edit a todo',
    description: 'Change a todo\'s title, notes, due date/time, context, priority, difficulty, URL or recurrence. Use complete_todo to mark it done.',
    inputSchema: obj({
      todo_id: S.str('Todo id'),
      title: S.str('New title'),
      description: S.str('New notes'),
      due_date: S.str('YYYY-MM-DD or YYYY-MM-DDTHH:MM (local time); empty string clears it'),
      context: S.str('Context name; empty string clears it'),
      priority: S.enum(['low', 'medium', 'high'], 'Priority'),
      difficulty: S.enum(['easy', 'medium', 'hard'], 'Difficulty'),
      url: S.str('New URL'),
      recurrence: S.str('Repeat: ' + RECURRENCE_HELP),
    }, ['todo_id']),
    annotations: WRITE,
    async run(ctx, args) {
      const id = str(args, 'todo_id', { required: true });
      const patch: Record<string, unknown> = {};
      const title = str(args, 'title', { max: 300 }); if (title) patch.title = title;
      if ('description' in args) patch.description = str(args, 'description', { max: 5000 }) ?? null;
      if (args.due_date === '') patch.due_date = null; else { const d = dueDate(args); if (d) patch.due_date = d; }
      const pr = oneOf(args, 'priority', ['low', 'medium', 'high'] as const); if (pr) patch.priority = pr;
      const df = oneOf(args, 'difficulty', ['easy', 'medium', 'hard'] as const); if (df) patch.difficulty = df;
      const u = url(args); if (u) patch.url = u;
      const rc = recurrence(args); if (rc) patch.recurrence = rc;
      if (args.context === '') { patch.context = null; patch.context_id = null; }
      else if (str(args, 'context')) Object.assign(patch, await ensureContext(ctx, str(args, 'context', { max: 60 })!));
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      const rows = check(await ctx.db.from('todos').update(patch).eq('user_id', ctx.userId).eq('id', id).select('*')) as Record<string, unknown>[];
      if (!rows.length) throw new ToolError(`No todo with id ${id}`);
      return todoOut(rows[0]);
    },
  },
  {
    name: 'delete_todo',
    title: 'Delete a todo',
    description: 'Delete a todo. Only when the user asked.',
    inputSchema: obj({ todo_id: S.str('Todo id') }, ['todo_id']),
    annotations: DESTRUCTIVE,
    async run(ctx, args) {
      const id = str(args, 'todo_id', { required: true });
      const rows = check(await ctx.db.from('todos').delete().eq('user_id', ctx.userId).eq('id', id).select('id')) as unknown[];
      if (!rows.length) throw new ToolError(`No todo with id ${id}`);
      return { deleted: id };
    },
  },
  {
    name: 'recent_activity',
    title: 'Recent activity',
    description: 'The latest entries from the activity log (completions, punts, delays) with gold changes.',
    inputSchema: obj({ limit: { type: 'integer', minimum: 1, maximum: 200, description: 'How many (default 30)' } }),
    annotations: READ,
    async run(ctx, args) {
      const limit = Math.min(200, Math.max(1, Number(args.limit ?? 30) || 30));
      const rows = check(await ctx.db.from('activity_logs').select('type, action, timestamp, gold_change, metadata')
        .eq('user_id', ctx.userId).order('timestamp', { ascending: false }).limit(limit)) as Record<string, unknown>[];
      return { activity: rows.map((r) => ({ ...r, metadata: r.metadata ? safeJson(String(r.metadata)) : undefined })) };
    },
  },
];

function safeJson(text: string) {
  try { return JSON.parse(text); } catch { return text; }
}
