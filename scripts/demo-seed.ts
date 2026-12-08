// Demo skill tree used for local screenshots and promo material.
// Load it into a throwaway account from the browser console on the dev server:
//   const { seedDemo } = await import('/scripts/demo-seed.ts'); await seedDemo();
import { getDb } from '@/lib/database';
import type { SkillNode, SkillEdge, SkillNodeType } from '@/lib/types';

type Spec = [id: string, type: SkillNodeType, label: string, parent: string | null, angle: number, radius: number, checked?: boolean, resetsSince?: number];

const SPECS: Spec[] = [
  ['center', 'goal', 'Live a life worth writing about', null, 0, 0],
  ['health', 'skill', 'Health', 'center', -90, 260],
  ['craft', 'skill', 'Craft', 'center', 30, 260],
  ['mind', 'skill', 'Mind', 'center', 150, 260],
  ['fitness', 'skill', 'Fitness', 'health', -120, 470],
  ['diet', 'skill', 'Diet', 'health', -60, 470],
  ['run', 'routine', 'Run 5k', 'fitness', -135, 650, true],
  ['lift', 'routine', 'Lift', 'fitness', -110, 660, false, 2],
  ['water', 'habit', 'Glass of water', 'diet', -75, 650, true],
  ['cook', 'task', 'Meal prep Sunday', 'diet', -45, 660, false, 4],
  ['game', 'skill', 'Ship the game', 'craft', 10, 480],
  ['write', 'skill', 'Writing', 'craft', 50, 480],
  ['demo', 'task', 'Playable demo build', 'game', -5, 680, true],
  ['art', 'routine', 'Daily sketch', 'game', 20, 690, false, 1],
  ['words', 'routine', '500 words', 'write', 45, 690, true],
  ['essay', 'task', 'Publish essay', 'write', 65, 680],
  ['read', 'habit', 'Read 20 pages', 'mind', 130, 480, true],
  ['lang', 'skill', 'Chinese', 'mind', 170, 480],
  ['anki', 'routine', 'Flashcards', 'lang', 160, 680, true],
  ['tutor', 'task', 'Book a tutor session', 'lang', 185, 680, false, 6],
];

export function buildDemoTree() {
  const nodes: Record<string, SkillNode> = {};
  const edges: Record<string, SkillEdge> = {};
  for (const [id, type, label, parent, angle, radius, checked = false, resetsSince] of SPECS) {
    const rad = (angle * Math.PI) / 180;
    nodes[id] = {
      id, type, label, checked,
      x: Math.round(Math.cos(rad) * radius * 0.6),
      y: Math.round(Math.sin(rad) * radius * 0.6),
      lastResetCount: checked ? 0 : null,
      resetsSinceLastCompletion: resetsSince ?? (checked ? 0 : null),
      streak: type === 'routine' && checked ? 3 : 0,
    };
    if (parent) edges[`${parent}-${id}`] = { id: `${parent}-${id}`, source: parent, target: id };
  }
  return { nodes, edges, textBoxes: {}, resetCount: 0 };
}

export async function seedDemo() {
  const db = getDb();
  await db.saveSkillTree(buildDemoTree());
  await db.updateUserProfile({ name: 'Adventurer', health: 142, gold_count: 37 });
  location.reload();
}
