// Starter tree (tracks only, no events). Same set as redesign/seed_skills.sh.
import { addTrack } from './api';

type Mile = [name: string, unlock: number, framework?: string, level?: string];
export const STARTER: { name: string; hue: number; decay: number; description: string; skills: string[]; milestones: Mile[] }[] = [
  { name: 'Art', hue: 60, decay: 0.6, description: 'Drawing and painting fundamentals.', skills: ['Figure drawing', 'Colour & light', 'Composition', 'Digital painting'], milestones: [['First finished illustration', 8], ['100 figure studies', 14]] },
  { name: 'Chinese', hue: 25, decay: 1.2, description: 'Mandarin: characters, listening, speaking, reading.', skills: ['Hanzi', 'Chinese listening', 'Speaking & tones', 'Chinese reading'], milestones: [['HSK 1', 0, 'HSK', '1'], ['HSK 2', 8, 'HSK', '2'], ['HSK 3', 12, 'HSK', '3'], ['HSK 4', 16, 'HSK', '4']] },
  { name: 'Japanese', hue: 350, decay: 1.2, description: 'Kana, kanji, grammar, listening.', skills: ['Kana & kanji', 'Japanese grammar', 'Japanese listening', 'Japanese reading'], milestones: [['JLPT N5', 0, 'JLPT', 'N5'], ['JLPT N4', 14, 'JLPT', 'N4'], ['JLPT N3', 18, 'JLPT', 'N3']] },
  { name: '3D Modeling', hue: 200, decay: 0.8, description: 'Blender: hard-surface, sculpting, topology, texturing.', skills: ['Hard-surface', 'Sculpting', 'Retopo & UVs', 'Texturing'], milestones: [['First game-ready prop', 6], ['Rigged character', 16]] },
  { name: 'Music', hue: 290, decay: 0.8, description: 'Theory, production and sound design.', skills: ['Theory', 'Production', 'Sound design', 'Ear training'], milestones: [['First finished track', 6]] },
  { name: 'Writing', hue: 100, decay: 1, description: 'Fiction, worldbuilding, dialogue.', skills: ['Fiction', 'Worldbuilding', 'Dialogue'], milestones: [['Finished short story', 6]] },
  { name: 'Game Dev', hue: 145, decay: 1, description: 'Godot, gameplay programming, level design, shipping.', skills: ['Godot', 'Gameplay programming', 'Level design', 'Shipping'], milestones: [['Ship a jam game', 8], ['Release on itch.io', 14]] },
];

export async function plantStarter(existing: Set<string>) {
  for (const [i, c] of STARTER.entries()) {
    if (existing.has(c.name.toLowerCase())) continue;
    const cat = await addTrack({ name: c.name, kind: 'category', hue: c.hue, decay: c.decay, description: c.description, sort: i });
    for (const [j, s] of c.skills.entries()) if (!existing.has(s.toLowerCase())) await addTrack({ name: s, kind: 'skill', parent_id: cat.id, decay: c.decay, sort: j });
    for (const [j, [m, unlock, fw, lv]] of c.milestones.entries()) if (!existing.has(m.toLowerCase())) await addTrack({ name: m, kind: 'milestone', parent_id: cat.id, unlock_level: unlock, framework: fw ?? null, framework_level: lv ?? null, sort: 100 + j });
  }
}
