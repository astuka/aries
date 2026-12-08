// Factory view tools: read the routine floor (machines, belts, levers, what is parked this round) and
// pull a lever. Not wired yet: the integrator spreads FACTORY_TOOLS into EXTRA_TOOLS (tools-ext.ts).
// Keep computeLeverParked in sync with src/lib/node-status.ts.
import { type Node, type Tool, type Tree, ToolError, S, obj, READ, WRITE, str, loadTree, mutateTree, requireNode } from './tools.ts';

type Belt = { to: string; port?: string | null };
const isLever = (n: Node) => n.factoryKind === 'lever';
const isPlaced = (n: Node) => typeof n.factoryX === 'number' && typeof n.factoryY === 'number';
const beltsOf = (n: Node) => (Array.isArray(n.factoryOut) ? (n.factoryOut as Belt[]) : []);
const outputsOf = (n: Node) => (Array.isArray(n.leverOutputs) ? (n.leverOutputs as Array<{ id: string; label: string }>) : []);

/** Placed nodes reachable only through unchosen lever outputs (parked: no reset damage/decay this round). */
export function computeLeverParked(nodes: Record<string, Node>): Set<string> {
  const parked = new Set<string>();
  const all = Object.values(nodes);
  if (!all.some(n => isLever(n) && n.leverChoice && isPlaced(n))) return parked;
  const placed = all.filter(isPlaced);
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
  const placed = Object.values(tree.nodes).filter(n => isPlaced(n) && (n.type === 'routine' || isLever(n)));
  const label = (id: string) => tree.nodes[id]?.label ?? id;
  const machines = placed.filter(n => !isLever(n)).map(n => {
    const done = Boolean(n.checked) && n.lastResetCount === reset;
    const state = n.status ? `parked (status ${n.status})` : parked.has(n.id) ? 'parked (lever)' : done ? 'done' : 'to do';
    return { id: n.id, label: n.label, state, cell: [n.factoryX, n.factoryY], feeds: beltsOf(n).map(b => label(b.to)) };
  });
  const levers = placed.filter(isLever).map(n => ({
    id: n.id,
    label: n.label,
    outputs: outputsOf(n).map(o => ({
      id: o.id, label: o.label, chosen: n.leverChoice === o.id,
      feeds: beltsOf(n).filter(b => b.port === o.id).map(b => label(b.to)),
    })),
    pulled: outputsOf(n).find(o => o.id === n.leverChoice)?.label ?? null,
  }));
  const unplaced = Object.values(tree.nodes).filter(n => n.type === 'routine' && !isPlaced(n)).map(n => ({ id: n.id, label: n.label }));
  return {
    reset_count: reset,
    to_do: machines.filter(m => m.state === 'to do').map(m => m.label),
    machines, levers, unplaced_routines: unplaced,
    note: 'Machines parked by a lever take no reset damage or decay this round; every lever resets to unpulled on Next round.',
  };
}

export const FACTORY_TOOLS: Tool[] = [
  {
    name: 'get_factory',
    title: 'Read the Factory floor',
    description: 'The daily-routine Factory: routine machines (done / to do / parked), the belts between them, and levers with their outputs and which one is pulled this round. Routines only reachable through an unpulled lever output are parked (no damage). Use this instead of get_overview\'s pending list when levers exist.',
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
];
