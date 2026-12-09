// Factory floor geometry, auto-layout and per-round machine state. Pure functions, no React.
import type { SkillEdge, SkillNode } from '@/lib/types';
import { isLever, isOnFactory, isParked, isPlaced } from '@/lib/node-status';
import { pendingResetPenalty } from '@/hooks/use-skill-tree';

export const CELL_W = 210;
export const CELL_H = 150;
export const MACHINE_W = 164;
export const MACHINE_H = 100;
export const GAP_X = (CELL_W - MACHINE_W) / 2; // half the column gutter
export const GAP_Y = (CELL_H - MACHINE_H) / 2; // half the row gutter
export const AUTO_COLS = 6;

export type Belt = { from: string; to: string; port: string | null };
export type FloorItem = { id: string; col: number; row: number; node: SkillNode; lever: boolean };
export type Floor = { items: FloorItem[]; belts: Belt[]; virtual: boolean };

export type MachineState = 'done' | 'ready' | 'waiting' | 'parked-lever' | 'parked-status';
export type BeltState = 'running' | 'idle' | 'dead';

/** Explicit membership (onFactory routines + levers); other routines live on the Achievements map. */
export function isFactoryNode(n: SkillNode): boolean {
  return isOnFactory(n);
}

export function machineLeft(col: number) { return col * CELL_W + GAP_X; }
export function machineTop(row: number) { return row * CELL_H + GAP_Y; }

/** Output port (world coords) for a machine or a lever output. */
export function outPort(item: FloorItem, port: string | null): { x: number; y: number } {
  const x = machineLeft(item.col) + MACHINE_W;
  const top = machineTop(item.row);
  if (item.lever && port) {
    const outs = item.node.leverOutputs ?? [];
    const i = Math.max(0, outs.findIndex(o => o.id === port));
    return { x, y: top + ((i + 1) * MACHINE_H) / (outs.length + 1) };
  }
  return { x, y: top + MACHINE_H / 2 };
}

export function inPort(item: FloorItem): { x: number; y: number } {
  return { x: machineLeft(item.col), y: machineTop(item.row) + MACHINE_H / 2 };
}

/** Orthogonal belt route through the gutters so belts never cross machine bodies. */
export function routeBelt(src: FloorItem, port: string | null, dst: FloorItem): string {
  const a = outPort(src, port);
  const b = inPort(dst);
  const xs = a.x + GAP_X;
  const xt = b.x - GAP_X;
  if (dst.row === src.row && dst.col === src.col + 1) {
    if (Math.abs(a.y - b.y) < 1) return `M${a.x},${a.y} H${b.x}`;
    return `M${a.x},${a.y} H${xs} V${b.y} H${b.x}`;
  }
  let yg: number;
  if (dst.row > src.row) yg = dst.row * CELL_H;              // gutter above the target row
  else if (dst.row < src.row) yg = (dst.row + 1) * CELL_H;   // gutter below the target row
  else yg = (src.row + 1) * CELL_H;                          // same row: run along the gutter below
  return `M${a.x},${a.y} H${xs} V${yg} H${xt} V${b.y} H${b.x}`;
}

/** Tree order: depth-first from the goal over Star Map edges (children by position). */
function treeOrder(nodes: Record<string, SkillNode>, edges: Record<string, SkillEdge>) {
  // Directed (source = parent), the same reading the agent's outline uses.
  const adj = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of Object.values(edges)) {
    if (!nodes[e.source] || !nodes[e.target]) continue;
    (adj.get(e.source) ?? adj.set(e.source, []).get(e.source)!).push(e.target);
    hasParent.add(e.target);
  }
  const order: string[] = [];
  const parent = new Map<string, string | null>();
  const group = new Map<string, string>(); // node -> top skill id
  const goal = Object.values(nodes).find(n => n.type === 'goal');
  const starts = goal ? [goal.id] : [];
  const visit = (start: string) => {
    const stack: Array<{ id: string; par: string | null; grp: string }> = [{ id: start, par: null, grp: start }];
    while (stack.length) {
      const { id, par, grp } = stack.pop()!;
      if (parent.has(id)) continue;
      parent.set(id, par);
      const g = nodes[id]?.type === 'skill' ? id : grp;
      group.set(id, g);
      order.push(id);
      const kids = (adj.get(id) ?? []).filter(k => !parent.has(k));
      kids.sort((p, q) => (nodes[q].y - nodes[p].y) || (nodes[q].x - nodes[p].x)); // reversed: stack pops first
      for (const k of kids) stack.push({ id: k, par: id, grp: g });
    }
  };
  starts.forEach(visit);
  const rest = Object.values(nodes).sort((p, q) => p.label.localeCompare(q.label));
  for (const n of rest) if (!parent.has(n.id) && !hasParent.has(n.id)) visit(n.id);
  for (const n of rest) if (!parent.has(n.id)) visit(n.id);
  return { order, parent, group };
}

/**
 * First-load layout, in Star Map tree order: routine chains (a routine under a routine) get belts and
 * their own row(s); lone routines are packed AUTO_COLS to a row after them, so the floor stays compact.
 */
export function autoLayout(nodes: Record<string, SkillNode>, edges: Record<string, SkillEdge>): Floor {
  const { order, parent } = treeOrder(nodes, edges);
  const routines = order.filter(id => nodes[id] && nodes[id].type === 'routine' && isOnFactory(nodes[id]));
  const isR = new Set(routines);
  const belts: Belt[] = [];
  const chainRoot = new Map<string, string>();
  for (const id of routines) {
    const p = parent.get(id);
    if (p && isR.has(p)) {
      belts.push({ from: p, to: id, port: null });
      chainRoot.set(id, chainRoot.get(p) ?? p);
    } else chainRoot.set(id, id);
  }
  const chains = new Map<string, string[]>();
  for (const id of routines) {
    const r = chainRoot.get(id)!;
    (chains.get(r) ?? chains.set(r, []).get(r)!).push(id);
  }
  const items: FloorItem[] = [];
  let row = 0;
  const singles: string[] = [];
  for (const members of chains.values()) {
    if (members.length === 1) { singles.push(members[0]); continue; }
    members.forEach((id, i) => {
      items.push({ id, col: i % AUTO_COLS, row: row + Math.floor(i / AUTO_COLS), node: nodes[id], lever: false });
    });
    row += Math.ceil(members.length / AUTO_COLS);
  }
  singles.forEach((id, i) => {
    items.push({ id, col: i % AUTO_COLS, row: row + Math.floor(i / AUTO_COLS), node: nodes[id], lever: false });
  });
  return { items, belts, virtual: true };
}

export function storedFloor(nodes: Record<string, SkillNode>): Floor {
  const items: FloorItem[] = [];
  const belts: Belt[] = [];
  for (const n of Object.values(nodes)) {
    if (!isFactoryNode(n) || !isPlaced(n)) continue;
    items.push({ id: n.id, col: n.factoryX!, row: n.factoryY!, node: n, lever: isLever(n) });
  }
  const ids = new Set(items.map(i => i.id));
  for (const it of items) {
    for (const b of it.node.factoryOut ?? []) {
      if (ids.has(b.to) && b.to !== it.id) belts.push({ from: it.id, to: b.to, port: b.port ?? null });
    }
  }
  return { items, belts, virtual: false };
}

export function hasStoredLayout(nodes: Record<string, SkillNode>): boolean {
  return Object.values(nodes).some(n => isFactoryNode(n) && isPlaced(n));
}

export function isDoneThisRound(n: SkillNode, resetCount: number): boolean {
  return Boolean(n.checked) && n.lastResetCount === resetCount;
}

/** Health this machine costs at Next round if left undone (with decay), 0 if done/parked. */
export function machineDamage(n: SkillNode, resetCount: number, leverParked: Set<string>): number {
  if (n.type !== 'routine' || isParked(n) || leverParked.has(n.id)) return 0;
  return pendingResetPenalty(n, resetCount);
}

export function computeStates(floor: Floor, resetCount: number, leverParked: Set<string>) {
  const byId = new Map(floor.items.map(i => [i.id, i]));
  const machine = new Map<string, MachineState>();
  for (const it of floor.items) {
    const n = it.node;
    if (it.lever) { machine.set(it.id, n.leverChoice ? 'done' : 'ready'); continue; }
    if (leverParked.has(it.id)) machine.set(it.id, 'parked-lever');
    else if (isParked(n)) machine.set(it.id, 'parked-status');
    else if (isDoneThisRound(n, resetCount)) machine.set(it.id, 'done');
    else machine.set(it.id, 'waiting');
  }
  const beltState = (b: Belt): BeltState => {
    const src = byId.get(b.from);
    const s = machine.get(b.from);
    const t = machine.get(b.to);
    if (!src) return 'dead';
    if (src.lever) {
      const choice = src.node.leverChoice;
      if (choice && choice !== b.port) return 'dead';
      if (t === 'parked-lever') return 'dead';
      return choice ? 'running' : 'idle';
    }
    if (s === 'parked-lever' || t === 'parked-lever') return 'dead';
    return s === 'done' ? 'running' : 'idle';
  };
  // ready = active machine whose live inputs are all running (or that has no inputs)
  for (const it of floor.items) {
    if (machine.get(it.id) !== 'waiting') continue;
    const ins = floor.belts.filter(b => b.to === it.id).map(beltState).filter(s => s !== 'dead');
    if (ins.every(s => s === 'running')) machine.set(it.id, 'ready');
  }
  return { machine, beltState };
}

export function firstFreeCell(occupied: Set<string>, near?: { col: number; row: number }): { col: number; row: number } {
  const start = near ?? { col: 0, row: 0 };
  for (let r = 0; r < 60; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const col = start.col + dx;
        const row = start.row + dy;
        if (col < 0 || row < 0) continue;
        if (!occupied.has(`${col},${row}`)) return { col, row };
      }
    }
  }
  return { col: 0, row: 0 };
}

export const cellKey = (col: number, row: number) => `${col},${row}`;
