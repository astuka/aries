// Constellation layout. Nodes with saved x/y keep them; the rest are placed relative to their parent's
// actual position, so moving a category in edit mode drags its un-placed skills along.
//   centre core (0,0) -> categories on a ring -> skills fanned outward on both flanks
//   -> a milestone chain straight outward (FFX-style lock gates), skill milestones just beyond their skill.
import type { ComputedNode } from '@/lib/skills';

export type Pt = { x: number; y: number };
export type Edge = { from: string; to: string; kind: 'core' | 'tree' | 'chain' | 'link'; linkId?: string };

export const RING = 560;
export const SIZE = { category: 50, skill: 28, milestone: 15 } as const;

export function layout(nodes: Record<string, ComputedNode>) {
  const pos: Record<string, Pt> = {};
  const angle: Record<string, number> = {}; // outward direction of each node
  const list = Object.values(nodes);
  const kids = (id: string | null) => list
    .filter((n) => (n.parent_id ?? null) === id || (id === null && n.parent_id && !nodes[n.parent_id]))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));
  const roots = kids(null);
  roots.forEach((n, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, roots.length);
    angle[n.id] = a;
    pos[n.id] = n.x != null && n.y != null ? { x: n.x, y: n.y } : { x: Math.cos(a) * RING, y: Math.sin(a) * RING };
    if (n.x != null && n.y != null) angle[n.id] = Math.atan2(n.y, n.x);
  });
  const edges: Edge[] = roots.filter((n) => n.kind !== 'milestone').map((n) => ({ from: '__core', to: n.id, kind: 'core' as const }));

  const place = (parent: ComputedNode, depth: number) => {
    if (depth > 12) return;
    const p = pos[parent.id];
    const base = angle[parent.id];
    const children = kids(parent.id);
    const skills = children.filter((c) => c.kind !== 'milestone');
    const miles = children.filter((c) => c.kind === 'milestone')
      .sort((a, b) => (a.unlock_level ?? 0) - (b.unlock_level ?? 0) || (a.sort ?? 0) - (b.sort ?? 0));
    const isRoot = parent.kind === 'category' && depth === 0;
    // Skills: alternate flanks, avoiding the straight-out lane reserved for the milestone chain.
    const r = isRoot ? 245 : 150;
    const n = skills.length;
    skills.forEach((c, i) => {
      let off: number;
      if (isRoot) {
        const side = i % 2 === 0 ? -1 : 1;
        const k = Math.floor(i / 2), per = Math.ceil(n / 2);
        const t = per <= 1 ? 0.5 : k / (per - 1);
        off = side * (0.55 + t * 0.55); // ~31..63 degrees each side
      } else {
        off = n <= 1 ? 0 : -0.6 + (1.2 * i) / (n - 1);
      }
      const a = base + off;
      angle[c.id] = a;
      pos[c.id] = c.x != null && c.y != null ? { x: c.x, y: c.y } : { x: p.x + Math.cos(a) * r * (isRoot ? 1 + (Math.floor(i / 2) % 2) * 0.18 : 1), y: p.y + Math.sin(a) * r * (isRoot ? 1 + (Math.floor(i / 2) % 2) * 0.18 : 1) };
      edges.push({ from: parent.id, to: c.id, kind: 'tree' });
      place(c, depth + 1);
    });
    // Milestones: a chain straight outward, each gate linked to the previous one.
    let prev = parent.id;
    miles.forEach((m, i) => {
      const a = base + (isRoot ? 0 : (i % 2 ? 0.35 : -0.35));
      const d = isRoot ? 150 + i * 105 : 85 + i * 55;
      angle[m.id] = a;
      pos[m.id] = m.x != null && m.y != null ? { x: m.x, y: m.y } : { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
      edges.push({ from: isRoot ? prev : parent.id, to: m.id, kind: isRoot ? 'chain' : 'tree' });
      prev = m.id;
    });
  };
  for (const r of roots) place(r, 0);
  return { pos, edges };
}

export function bounds(pos: Record<string, Pt>) {
  const xs = Object.values(pos).map((p) => p.x), ys = Object.values(pos).map((p) => p.y);
  if (!xs.length) return { minX: -400, maxX: 400, minY: -400, maxY: 400 };
  return { minX: Math.min(0, ...xs) - 120, maxX: Math.max(0, ...xs) + 120, minY: Math.min(0, ...ys) - 120, maxY: Math.max(0, ...ys) + 120 };
}
