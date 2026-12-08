import { Palette, Languages, Box, Music, PenLine, Gamepad2, Brush, Code2, Dumbbell, BookOpen, Camera, Sparkles, Mic, Brain, Hexagon, type LucideIcon } from 'lucide-react';

export const ICONS: Record<string, LucideIcon> = {
  palette: Palette, languages: Languages, box: Box, music: Music, pen: PenLine, gamepad: Gamepad2, brush: Brush,
  code: Code2, dumbbell: Dumbbell, book: BookOpen, camera: Camera, sparkles: Sparkles, mic: Mic, brain: Brain, hexagon: Hexagon,
};

const GUESS: [RegExp, string][] = [
  [/art|draw|paint|sketch|illustr/i, 'palette'], [/chinese|japanese|korean|spanish|french|german|language|mandarin/i, 'languages'],
  [/3d|model|blender|sculpt/i, 'box'], [/music|piano|guitar|audio|song/i, 'music'], [/writ|story|poet/i, 'pen'],
  [/game|godot|unity|unreal/i, 'gamepad'], [/code|program|dev/i, 'code'], [/fitness|gym|run|lift|climb/i, 'dumbbell'],
  [/photo/i, 'camera'], [/sing|voice/i, 'mic'], [/read|study/i, 'book'],
];

export function iconFor(name: string, icon?: string | null): LucideIcon {
  if (icon && ICONS[icon]) return ICONS[icon];
  for (const [re, key] of GUESS) if (re.test(name)) return ICONS[key];
  return Sparkles;
}
