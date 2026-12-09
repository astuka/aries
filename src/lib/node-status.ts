import type { SkillNode, SkillNodeStatus } from './types';

// Star Map states carried on skill-tree nodes (imported from the Miro board 2026-12-08).
// A node WITH a status is "parked": it keeps its place on the tree but the game rules skip it
// (no reset damage, no decay, not counted as pending). Clearing the status activates the node.
export const NODE_STATUSES: readonly SkillNodeStatus[] = ['in_progress', 'blocked', 'too_vague', 'on_hold', 'continuous', 'complete', 'draft'];

export const STATUS_STYLE: Record<SkillNodeStatus, { label: string; color: string }> = {
  in_progress: { label: 'In progress', color: '#facc15' },
  blocked: { label: 'Blocked', color: '#ef4444' },
  too_vague: { label: 'Too vague', color: '#9ca3af' },
  on_hold: { label: 'On hold', color: '#6b7280' },
  continuous: { label: 'Continuous', color: '#a78bfa' },
  complete: { label: 'Complete', color: '#22c55e' },
  draft: { label: 'Draft', color: '#38bdf8' },
};

export function isParked(node: Pick<SkillNode, 'status'>): boolean {
  return Boolean(node.status);
}

// ---------------------------------------------------------------------------------------------
// Factory levers. A lever is a factory-only node (factoryKind 'lever', stored as type 'habit').
// Conveyor belts live on the source node (factoryOut). Pulling a lever picks one output for this
// round; every machine that is reachable on the floor but ONLY through unchosen outputs is parked
// for the round (no reset damage, no decay, not pending). Next round clears every lever.
// ---------------------------------------------------------------------------------------------

export function isLever(node: Pick<SkillNode, 'factoryKind'> | undefined | null): boolean {
  return node?.factoryKind === 'lever';
}

export function isPlaced(node: Pick<SkillNode, 'factoryX' | 'factoryY'>): boolean {
  return typeof node.factoryX === 'number' && typeof node.factoryY === 'number';
}

/**
 * Factory membership is explicit: a routine is a machine only with `onFactory: true` (levers always
 * belong). Every other routine lives on the Achievements map. Membership never changes the game
 * rules: reset damage / decay still follow status and lever parking, wherever the routine is shown.
 */
export function isOnFactory(node: Pick<SkillNode, 'type' | 'factoryKind' | 'onFactory'> | undefined | null): boolean {
  if (!node) return false;
  return isLever(node) || (node.type === 'routine' && node.onFactory === true);
}

/** On the factory AND has a cell: what the floor draws and what lever parking walks. */
export function isOnFloor(node: SkillNode): boolean {
  return isOnFactory(node) && isPlaced(node);
}

/**
 * Ids of placed nodes that are parked by a lever this round.
 * parked = (reachable from the floor's roots following every belt) minus (reachable when each
 * pulled lever only passes its chosen output). Nodes in root-less cycles are never parked.
 */
export function computeLeverParked(nodes: Record<string, SkillNode>): Set<string> {
  const parked = new Set<string>();
  const all = Object.values(nodes);
  if (!all.some(n => isLever(n) && n.leverChoice && isPlaced(n))) return parked;

  // Routines taken off the factory keep stale cells/belts; only floor members count.
  const placed = all.filter(isOnFloor);
  const placedIds = new Set(placed.map(n => n.id));
  const incoming = new Map<string, number>();
  for (const n of placed) {
    for (const b of n.factoryOut ?? []) {
      if (placedIds.has(b.to)) incoming.set(b.to, (incoming.get(b.to) ?? 0) + 1);
    }
  }
  const roots = placed.filter(n => !incoming.get(n.id)).map(n => n.id);

  const walk = (respectLevers: boolean) => {
    const seen = new Set<string>(roots);
    const stack = [...roots];
    while (stack.length) {
      const id = stack.pop()!;
      const n = nodes[id];
      if (!n) continue;
      const choice = respectLevers && isLever(n) ? n.leverChoice : null;
      for (const b of n.factoryOut ?? []) {
        if (!placedIds.has(b.to)) continue;
        if (choice && b.port !== choice) continue;
        if (!seen.has(b.to)) { seen.add(b.to); stack.push(b.to); }
      }
    }
    return seen;
  };

  const full = walk(false);
  const live = walk(true);
  for (const id of full) if (!live.has(id)) parked.add(id);
  return parked;
}

/** Parked by a Star Map status OR by a factory lever this round. */
export function isNodeParked(node: Pick<SkillNode, 'id' | 'status'>, leverParked?: Set<string> | null): boolean {
  return isParked(node) || Boolean(leverParked?.has(node.id));
}
