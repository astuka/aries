// Factory view tools: read the routine floor (machines, belts, levers, what is parked this round), pull a
// lever, and choose which routines are machines (set_factory). Not wired yet: the integrator spreads
// FACTORY_TOOLS into EXTRA_TOOLS (tools-ext.ts).
// Membership is explicit: a routine is on the Factory only with onFactory: true (levers always are); every
// other routine shows on the Achievements map. Keep isOnFloor / computeLeverParked in sync with
// src/lib/node-status.ts.
import { type Node, type Tool, type Tree, ToolError, S, obj, READ, WRITE, str, loadTree, mutateTree, requireNode } from './tools.ts';

type Belt = { to: string; port?: string | null };
const isLever = (n: Node) => n.factoryKind === 'lever';
const isPlaced = (n: Node) => typeof n.factoryX === 'number' && typeof n.factoryY === 'number';
const isOnFactory = (n: Node) => isLever(n) || (n.type === 'routine' && n.onFactory === true);
const isOnFloor = (n: Node) => isOnFactory(n) && isPlaced(n);
const beltsOf = (n: Node) => (Array.isArray(n.factoryOut) ? (n.factoryOut as Belt[]) : []);
const outputsOf = (n: Node) => (Array.isArray(n.leverOutputs) ? (n.leverOutputs as Array<{ id: string; label: string }>) : []);

/** Placed nodes reachable only through unchosen lever outputs (parked: no reset damage/decay this round). */
export function computeLeverParked(nodes: Record<string, Node>): Set<string> {
  const parked = new Set<string>();
  const all = Object.values(nodes);
  if (!all.some(n => isLever(n) && n.leverChoice && isPlaced(n))) return parked;
  const placed = all.filter(isOnFloor);
  const ids = new Set(placed.map(n => n.id));
  const incoming = new Set<string>();
  for (const n of placed) for (const b of beltsOf(n)) if (ids.has(b.to)) incoming.add(b.to);
  const roots = placed.filter(n => !incoming.has(n.id)).map(n => n.id);
  const walk = (respect: boolean) => {
    const seen = new Set(roots);
    const stack = [...roots];
    while (stack.length) {
      const n = nodes[stack.pop()!];
      if (!n) continue;
      const choice = respect && isLever(n) ? (n.leverChoice as string | null) : null;
      for (const b of beltsOf(n)) {
        if (!ids.has(b.to) || (choice && b.port !== choice)) continue;
        if (!seen.has(b.to)) { seen.add(b.to); stack.push(b.to); }
      }
    }
    return seen;
  };
  const live = walk(true);
  for (const id of walk(false)) if (!live.has(id)) parked.add(id);
  return parked;
}

function floorOut(tree: Tree) {
  const reset = tree.resetCount ?? 0;
  const parked = computeLeverParked(tree.nodes);
  const placed = Object.values(tree.nodes).filter(isOnFloor);
  const label = (id: string) => tree.nodes[id]?.label ?? id;
  const onFloor = new Set(placed.map(n => n.id));
  const machines = placed.filter(n => !isLever(n)).map(n => {
    const done = Boolean(n.checked) && n.lastResetCount === reset;
    const state = n.status ? `parked (status ${n.status})` : parked.has(n.id) ? 'parked (lever)' : done ? 'done' : 'to do';
    return { id: n.id, label: n.label, state, cell: [n.factoryX, n.factoryY], feeds: beltsOf(n).filter(b => onFloor.has(b.to)).map(b => label(b.to)) };
  });
  const levers = placed.filter(isLever).map(n => ({
    id: n.id,
    label: n.label,
    outputs: outputsOf(n).map(o => ({
      id: o.id, label: o.label, chosen: n.leverChoice === o.id,
      feeds: beltsOf(n).filter(b => b.port === o.id && onFloor.has(b.to)).map(b => label(b.to)),
    })),
    pulled: outputsOf(n).find(o => o.id === n.leverChoice)?.label ?? null,
  }));
  const off = Object.values(tree.nodes).filter(n => n.type === 'routine' && !isOnFloor(n)).map(n => ({ id: n.id, label: n.label }));
  return {
    reset_count: reset,
    to_do: machines.filter(m => m.state === 'to do').map(m => m.label),
    machines, levers, off_factory_routines: off,
    note: 'Only routines with onFactory are machines (set_factory); the others show on the Achievements map and keep their normal reset rules. Machines parked by a lever take no reset damage or decay this round; every lever resets to unpulled on Next round.',
  };
}

function idList(args: Record<string, unknown>, key: string): string[] {
  const v = args[key];
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  const ids = [...new Set(list.map(x => String(x).trim()).filter(Boolean))];
  if (!ids.length) throw new ToolError(`"${key}" needs at least one node id`);
  if (ids.length > 60) throw new ToolError(`"${key}": at most 60 ids per call`);
  return ids;
}

/**
 * Tidy tree layout for a set of routines placed together: each connected group (by Star Map edges among
 * them) starts at the member nearest the goal and flows right, depth = column; a node sits on its first
 * child's row so a chain stays on one line. Belts follow the same tree. Rows start at startRow.
 */
function layoutGroup(tree: Tree, ids: string[], startRow: number) {
  const set = new Set(ids);
  const und = new Map<string, string[]>();
  const all = new Map<string, string[]>();
  for (const e of Object.values(tree.edges)) {
    if (!tree.nodes[e.source] || !tree.nodes[e.target]) continue;
    (all.get(e.source) ?? all.set(e.source, []).get(e.source)!).push(e.target);
    (all.get(e.target) ?? all.set(e.target, []).get(e.target)!).push(e.source);
    if (set.has(e.source) && set.has(e.target)) {
      (und.get(e.source) ?? und.set(e.source, []).get(e.source)!).push(e.target);
      (und.get(e.target) ?? und.set(e.target, []).get(e.target)!).push(e.source);
    }
  }
  const dist = new Map<string, number>();
  const goal = Object.values(tree.nodes).find(n => n.type === 'goal');
  if (goal) {
    dist.set(goal.id, 0);
    const q = [goal.id];
    for (let i = 0; i < q.length; i++) for (const nb of all.get(q[i]) ?? []) if (!dist.has(nb)) { dist.set(nb, dist.get(q[i])! + 1); q.push(nb); }
  }
  const D = (id: string) => dist.get(id) ?? 1e9;
  const byPos = (a: string, b: string) => tree.nodes[a].y - tree.nodes[b].y || tree.nodes[a].x - tree.nodes[b].x;
  const cells = new Map<string, { col: number; row: number }>();
  const belts: Array<{ from: string; to: string }> = [];
  const seen = new Set<string>();
  let row = startRow;
  const order = [...ids].sort((a, b) => D(a) - D(b) || byPos(a, b));
  for (const root of order) {
    if (seen.has(root)) continue;
    seen.add(root);
    const kids = new Map<string, string[]>();
    const q = [root];
    for (let i = 0; i < q.length; i++) {
      const next = (und.get(q[i]) ?? []).filter(k => !seen.has(k)).sort(byPos);
      for (const k of next) { seen.add(k); q.push(k); (kids.get(q[i]) ?? kids.set(q[i], []).get(q[i])!).push(k); belts.push({ from: q[i], to: k }); }
    }
    const place = (id: string, depth: number): number => {
      const ks = kids.get(id) ?? [];
      let r: number;
      if (!ks.length) { r = row; row += 1; } else { r = ks.map(k => place(k, depth + 1))[0]; }
      cells.set(id, { col: depth, row: r });
      return r;
    };
    place(root, 0);
  }
  return { cells, belts };
}

export const FACTORY_TOOLS: Tool[] = [
  {
    name: 'get_factory',
    title: 'Read the Factory floor',
    description: 'The daily-routine Factory: routine machines (done / to do / parked), the belts between them, and levers with their outputs and which one is pulled this round. Routines only reachable through an unpulled lever output are parked (no damage). Only routines added with set_factory are machines; the rest are listed as off_factory_routines (they show on the Achievements map). Use this instead of get_overview\'s pending list when levers exist.',
    inputSchema: obj({}),
    annotations: READ,
    async run(ctx) {
      const { tree } = await loadTree(ctx);
      return floorOut(tree);
    },
  },
  {
    name: 'pull_lever',
    title: 'Pull a factory lever',
    description: 'Choose a Factory lever\'s output for this round (by output label or id), parking the machines on the other outputs. Empty output un-pulls it. Only do this when the user said which path they are on today.',
    inputSchema: obj({ lever_id: S.str('Lever node id (see get_factory)'), output: S.str('Output label or id; empty string un-pulls') }, ['lever_id', 'output']),
    annotations: WRITE,
    async run(ctx, args) {
      const id = str(args, 'lever_id', { required: true });
      const want = (typeof args.output === 'string' ? args.output : '').trim();
      return await mutateTree(ctx, (tree) => {
        const n = requireNode(tree, id, 'lever_id');
        if (!isLever(n)) throw new ToolError('that node is not a factory lever');
        if (!want) { n.leverChoice = null; return floorOut(tree); }
        const outs = outputsOf(n);
        const o = outs.find(x => x.id === want) ?? outs.find(x => x.label.toLowerCase() === want.toLowerCase());
        if (!o) throw new ToolError(`no output "${want}"; outputs: ${outs.map(x => x.label).join(', ')}`);
        n.leverChoice = o.id;
        return floorOut(tree);
      });
    },
  },
  {
    name: 'set_factory',
    title: 'Put routines on / take them off the Factory',
    description: 'Choose which routines are machines on the Factory floor. on=true adds them (laid out together as a tidy chain below the current floor, with belts along their Star Map links, unless layout=keep and they already have cells); on=false takes them off (they then show on the Achievements map). Status, streak and reset rules are unchanged either way. Only when the user asked.',
    inputSchema: obj({
      node_ids: { type: 'array', items: { type: 'string' }, description: 'Routine node ids (or one comma-separated string)' },
      on: S.bool('true = make them machines on the Factory, false = take them off'),
      layout: S.enum(['chain', 'keep'], 'chain (default): lay them out together with belts along their links; keep: keep existing cells/belts where present'),
    }, ['node_ids', 'on']),
    annotations: WRITE,
    async run(ctx, args) {
      const ids = idList(args, 'node_ids');
      if (typeof args.on !== 'boolean') throw new ToolError('"on" must be true or false');
      const on = args.on;
      const layout = args.layout === 'keep' ? 'keep' : 'chain';
      return await mutateTree(ctx, (tree) => {
        for (const id of ids) {
          const n = requireNode(tree, id, 'node_ids');
          if (n.type !== 'routine' || isLever(n)) throw new ToolError(`${n.label} (${id}) is a ${isLever(n) ? 'lever' : n.type}; only routines can be added or removed`);
        }
        const set = new Set(ids);
        if (!on) {
          for (const n of Object.values(tree.nodes)) {
            const bs = beltsOf(n);
            if (bs.some(b => set.has(b.to))) n.factoryOut = bs.filter(b => !set.has(b.to));
          }
          for (const id of ids) Object.assign(tree.nodes[id], { onFactory: false, factoryX: null, factoryY: null, factoryOut: null });
          return { changed: ids.length, ...floorOut(tree) };
        }
        const needLayout = layout === 'chain' ? ids : ids.filter(id => !isPlaced(tree.nodes[id]));
        const others = Object.values(tree.nodes).filter(n => isOnFloor(n) && !(needLayout.includes(n.id)));
        // top-most row offset where the whole group fits without landing on another machine/lever
        const taken = new Set(others.map(n => `${n.factoryX},${n.factoryY}`));
        const { cells: rel, belts } = layoutGroup(tree, needLayout, 0);
        let startRow = 0;
        while ([...rel.values()].some(c => taken.has(`${c.col},${c.row + startRow}`))) startRow++;
        const cells = new Map([...rel].map(([id, c]) => [id, { col: c.col, row: c.row + startRow }]));
        for (const id of ids) {
          const n = tree.nodes[id];
          const wasOn = n.onFactory === true;
          n.onFactory = true;
          const c = cells.get(id);
          if (c) { n.factoryX = c.col; n.factoryY = c.row; }
          const toFloor = (b: Belt) => tree.nodes[b.to] && (isOnFloor(tree.nodes[b.to]) || set.has(b.to));
          if (layout === 'chain') {
            // keep belts to other machines already on the floor; rebuild the ones inside the group
            const keep = wasOn ? beltsOf(n).filter(b => !set.has(b.to) && toFloor(b)) : [];
            n.factoryOut = [...keep, ...belts.filter(b => b.from === id).map(b => ({ to: b.to, port: null }))];
          } else if (!wasOn) {
            // keep: existing belts to floor members / the group stay; newly laid-out ones get the group's belts
            const keep = beltsOf(n).filter(toFloor);
            const add = cells.has(id) ? belts.filter(b => b.from === id && !keep.some(k => k.to === b.to)).map(b => ({ to: b.to, port: null })) : [];
            n.factoryOut = [...keep, ...add];
          }
        }
        return { changed: ids.length, ...floorOut(tree) };
      });
    },
  },
];
