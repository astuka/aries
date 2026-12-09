// Curated lucide icons for quest tiles (named imports keep the bundle small; no full icon set).
import {
  Anchor, Award, Banknote, BookOpen, Brain, Brush, Camera, Castle, Coins, Compass, CreditCard, Crown,
  Dumbbell, Feather, Flag, FlaskConical, Flame, Gamepad2, Gem, Gift, Globe, GraduationCap, Hammer, Heart,
  Home, KeyRound, Languages, Leaf, Lightbulb, Map, Megaphone, Mountain, Music, Palette, PawPrint, Pickaxe,
  Plane, Rocket, ScrollText, Shield, Ship, Sparkles, Sprout, Star, Sword, Target, Telescope, Tent, Trophy,
  Users, Wand2, Wrench, Baby, Briefcase, Code2, Film, Shirt, Cpu, Library, PenTool, Repeat, Sun, Coffee,
  type LucideIcon,
} from 'lucide-react';
import type { SkillNode } from '@/lib/types';

export const QUEST_ICONS: Record<string, LucideIcon> = {
  scroll: ScrollText, crown: Crown, compass: Compass, map: Map, star: Star, trophy: Trophy, award: Award,
  flag: Flag, target: Target, sword: Sword, shield: Shield, castle: Castle, gem: Gem, key: KeyRound,
  hammer: Hammer, pickaxe: Pickaxe, wrench: Wrench, flask: FlaskConical, flame: Flame, wand: Wand2,
  sparkles: Sparkles, rocket: Rocket, lightbulb: Lightbulb, brain: Brain, book: BookOpen, library: Library,
  feather: Feather, pen: PenTool, cap: GraduationCap, languages: Languages, palette: Palette, brush: Brush,
  camera: Camera, film: Film, music: Music, gamepad: Gamepad2, code: Code2, cpu: Cpu, globe: Globe,
  megaphone: Megaphone, heart: Heart, users: Users, baby: Baby, paw: PawPrint, home: Home, gift: Gift,
  coins: Coins, banknote: Banknote, card: CreditCard, briefcase: Briefcase, dumbbell: Dumbbell,
  leaf: Leaf, sprout: Sprout, mountain: Mountain, tent: Tent, telescope: Telescope, plane: Plane,
  ship: Ship, anchor: Anchor, shirt: Shirt, repeat: Repeat, sun: Sun, coffee: Coffee,
};

// Keyword guesses so imported Miro nodes get a fitting icon before anyone picks one.
const GUESSES: Array<[RegExp, string]> = [
  [/wake up|morning|sunrise/i, 'sun'],
  [/coffee|tea\b|kettle/i, 'coffee'],
  [/wedding|proposal|honeymoon|love|partner/i, 'heart'],
  [/child|baby|family/i, 'users'],
  [/\bdog\b|\bcat\b|pet/i, 'paw'],
  [/amex|card|credit/i, 'card'],
  [/financ|money|invest|options|schwab|marcus|vested|budget/i, 'coins'],
  [/career|job|work|lumafield|compt/i, 'briefcase'],
  [/japanese|chinese|language|isekai/i, 'languages'],
  [/game|rpg/i, 'gamepad'],
  [/book|read|manga|highlight|commonplace|pdf/i, 'book'],
  [/song|music|sample|afterglow|reaper|audio/i, 'music'],
  [/photo|camera/i, 'camera'],
  [/film|video/i, 'film'],
  [/sketch|art|krita|draw|paint/i, 'brush'],
  [/3d|model/i, 'gem'],
  [/website|site|web|analytics/i, 'globe'],
  [/advertis|market|promot/i, 'megaphone'],
  [/creative|cover|banner|design/i, 'palette'],
  [/garden|tend|plant/i, 'sprout'],
  [/clothes|shirt|wardrobe/i, 'shirt'],
  [/hardware|desk|pc|computer|ipad/i, 'cpu'],
  [/fitness|gym|pull|workout|sport/i, 'dumbbell'],
  [/travel|trip|flight/i, 'plane'],
  [/home|house|apartment/i, 'home'],
  [/code|program|app\b/i, 'code'],
  [/smith|forge|anvil|bellows|iron|ingot/i, 'hammer'],
  [/mine|ore/i, 'pickaxe'],
  [/map|coast|survey|hill|carto/i, 'map'],
  [/compass/i, 'compass'],
];

export function guessIcon(node: Pick<SkillNode, 'type' | 'label'>): string {
  if (node.type === 'goal') return 'crown';
  for (const [re, key] of GUESSES) if (re.test(node.label)) return key;
  return node.type === 'skill' ? 'compass' : node.type === 'routine' || node.type === 'habit' ? 'repeat' : 'scroll';
}

export function questIconKey(node: Pick<SkillNode, 'type' | 'label' | 'questIcon'>): string {
  return node.questIcon && QUEST_ICONS[node.questIcon] ? node.questIcon : guessIcon(node);
}

export function QuestIcon({ node, className }: { node: Pick<SkillNode, 'type' | 'label' | 'questIcon'>; className?: string }) {
  const Icon = QUEST_ICONS[questIconKey(node)] ?? ScrollText;
  return <Icon className={className} strokeWidth={1.75} />;
}
