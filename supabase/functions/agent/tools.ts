// Tool registry for the Aries agent API. Every tool acts only on ctx.userId.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type Ctx = { db: SupabaseClient; userId: string; agentName: string };
export class ToolError extends Error {}

type NodeType = 'goal' | 'skill' | 'routine' | 'task' | 'habit';
type Node = {
  id: string; type: NodeType; x: number; y: number; label: string; checked: boolean;
  url?: string | null; lastResetCount?: number | null; streak?: number; highlighted?: boolean;
  resetsSinceLastCompletion?: number | null; checkedThisReset?: boolean; timesCheckedThisReset?: number;
  status?: string | null; sourceId?: string | null;
  [key: string]: unknown;
};
type Edge = { id: string; source: string; target: string };
type Tree = { nodes: Record<string, Node>; edges: Record<string, Edge>; textBoxes?: Record<string, unknown>; resetCount?: number; [k: string]: unknown };

type Tool = {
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

function str(args: Record<string, unknown>, key: string, opts: { required?: boolean; max?: number } = {}) {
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

function oneOf<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[], required = false) {
  const v = str(args, key, { required });
  if (v === undefined) return undefined;
  if (!allowed.includes(v as T)) throw new ToolError(`"${key}" must be one of: ${allowed.join(', ')}`);
  return v as T;
}

function url(args: Record<string, unknown>, key = 'url') {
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

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

async function loadTree(ctx: Ctx) {
  const row = check(await ctx.db.from('skill_tree').select('data, updated_at').eq('user_id', ctx.userId).maybeSingle());
  const data = (row?.data ?? {}) as Tree;
  return {
    tree: { ...data, nodes: data.nodes ?? {}, edges: data.edges ?? {}, textBoxes: data.textBoxes ?? {}, resetCount: data.resetCount ?? 0 } as Tree,
    updatedAt: row?.updated_at as string | undefined,
  };
}

/** Read-modify-write the tree with compare-and-swap on updated_at, so a concurrent save from the app is never silently overwritten. */
async function mutateTree<R>(ctx: Ctx, fn: (tree: Tree) => R): Promise<R> {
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

function publicNode(tree: Tree, n: Node, parent?: string | null) {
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

function requireNode(tree: Tree, id: string | undefined, what = 'node_id') {
  if (!id) throw new ToolError(`"${what}" is required`);
  const n = tree.nodes[id];
  if (!n) throw new ToolError(`No node with id ${id}. Use get_tree to find ids.`);
  return n;
}

function edgeBetween(tree: Tree, a: string, b: string) {
  return Object.values(tree.edges).find((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
}

function todoOut(row: Record<string, unknown>) {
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
  };
}

// Dates/times are read and shown in the user's zone (the app stores local wall time as a UTC ISO string).
const TZ = Deno.env.get('ARIES_TZ') || 'America/Los_Angeles';

/** Offset of TZ from UTC (minutes) at the given instant. */
function tzOffsetMinutes(at: Date): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' (wall time in TZ) -> UTC ISO string. Date-only = local midnight (no time). */
function localToIso(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(v.trim());
  if (!m) throw new ToolError('"due_date" must be YYYY-MM-DD or YYYY-MM-DDTHH:MM (local time, ' + TZ + ')');
  const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) throw new ToolError('"due_date" is not a real date/time');
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = tzOffsetMinutes(new Date(guess - tzOffsetMinutes(new Date(guess)) * 60000));
  return new Date(guess - off * 60000).toISOString();
}

/** UTC ISO -> 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM' in TZ (time only when it is not midnight). */
function isoToLocal(iso: string): string {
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
const RECURRENCE_HELP = "none | daily | weekly | monthly | yearly | monthly-nth:<n>:<dow> (n 1-4 or -1 = last; dow 0 Sun .. 6 Sat; e.g. monthly-nth:1:6 = every first Saturday)";
function recurrence(args: Record<string, unknown>) {
  const v = str(args, 'recurrence');
  if (v === undefined) return undefined;
  if (!/^(none|daily|weekly|monthly|yearly|monthly-nth:(-1|[1-4]):[0-6])$/.test(v)) throw new ToolError('"recurrence" must be ' + RECURRENCE_HELP);
  return v;
}

/** Resolve a context name (case-insensitive) to the stored name, creating it like the app does. 'Delay' is the app's own. */
async function ensureContext(ctx: Ctx, name: string): Promise<{ context: string; context_id: string }> {
  if (name.toLowerCase() === 'delay') throw new ToolError('"Delay" is managed by the app.');
  const rows = check(await ctx.db.from('contexts').select('id,name').eq('user_id', ctx.userId)) as { id: string; name: string }[];
  const hit = rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (hit) return { context: hit.name, context_id: hit.id };
  const id = crypto.randomUUID();
  check(await ctx.db.from('contexts').insert({ id, user_id: ctx.userId, name }));
  return { context: name, context_id: id };
}

const S = {
  str: (description: string) => ({ type: 'string', description }),
  enum: (values: readonly string[], description: string) => ({ type: 'string', enum: values, description }),
  bool: (description: string) => ({ type: 'boolean', description }),
};
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

// ---------- tools ----------

export const TOOLS: Tool[] = [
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
    description: 'Rename a node, change its type, set or clear its URL or Star Map status, or highlight it for today\'s plan. A node with a status is parked (no reset damage); clearing the status activates it in the game. Does not check nodes off (that has game effects; the user does it in the app).',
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
    inputSchema: obj({ include_completed: S.bool('Also include completed todos') }),
    annotations: READ,
    async run(ctx, args) {
      let q = ctx.db.from('todos').select('*').eq('user_id', ctx.userId).order('due_date', { ascending: true, nullsFirst: false });
      if (args.include_completed !== true) q = q.eq('completed', 0);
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
    description: 'Change a todo\'s title, notes, due date/time, context, priority, difficulty, URL or recurrence. Completing todos is left to the user in the app (it pays out gold).',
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
