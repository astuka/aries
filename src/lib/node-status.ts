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
