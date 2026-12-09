// Deterministic book looks: same tags/kind -> same cloth family; size from body length.
import type { LibraryNote } from '@/lib/library';

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  // Finalise so the low bits (used for palette picks) are well mixed.
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

// Bookcloth / leather families [hue, sat, light] and the foil colour that reads on them.
const CLOTH: { h: number; s: number; l: number; foil: string }[] = [
  { h: 352, s: 52, l: 28, foil: '#e6c27a' }, // oxblood
  { h: 150, s: 36, l: 22, foil: '#e3c787' }, // bottle green
  { h: 216, s: 42, l: 24, foil: '#e9d29a' }, // navy
  { h: 36, s: 60, l: 38, foil: '#2a1a0c' },  // ochre
  { h: 290, s: 26, l: 26, foil: '#e2c58a' }, // plum
  { h: 184, s: 38, l: 24, foil: '#ead39b' }, // deep teal
  { h: 20, s: 48, l: 28, foil: '#ecd09a' },  // chestnut
  { h: 205, s: 24, l: 36, foil: '#f1e2bb' }, // slate blue
  { h: 70, s: 28, l: 28, foil: '#ead6a0' },  // olive
  { h: 12, s: 62, l: 40, foil: '#f5e2b8' },  // burnt orange
  { h: 30, s: 14, l: 22, foil: '#d9b871' },  // charcoal
  { h: 42, s: 40, l: 76, foil: '#4a2a16' },  // cream vellum
];

const UMBRELLA = new Set(['hermes-skill', 'skill-reference']);
export function primaryTag(n: Pick<LibraryNote, 'tags' | 'kind'>) {
  return n.tags.find((t) => !UMBRELLA.has(t)) ?? n.kind;
}

export type BookLook = {
  w: number; h: number; coverW: number;
  base: string; dark: string; light: string; foil: string;
  spine: string; cover: string; bands: number; label: boolean; emboss: number;
  /** Fiction: a hardcover novel in a printed dust jacket (accent = the jacket's printed band colour). */
  jacket?: { accent: string; ink: string; rank: number | null };
};

// Dust-jacket print families for fiction: [hue, sat, light], printed band colour, title ink.
const JACKET: { h: number; s: number; l: number; accent: string; ink: string }[] = [
  { h: 4, s: 62, l: 30, accent: 'hsl(42 78% 62%)', ink: 'hsl(42 70% 88%)' },   // crimson + gold
  { h: 222, s: 46, l: 18, accent: 'hsl(14 80% 58%)', ink: 'hsl(40 60% 90%)' }, // midnight + vermilion
  { h: 158, s: 34, l: 20, accent: 'hsl(44 70% 64%)', ink: 'hsl(48 60% 88%)' }, // forest + brass
  { h: 40, s: 66, l: 52, accent: 'hsl(222 40% 20%)', ink: 'hsl(222 45% 14%)' },// mustard + navy
  { h: 190, s: 44, l: 26, accent: 'hsl(350 60% 70%)', ink: 'hsl(190 30% 92%)' },// teal + rose
  { h: 30, s: 10, l: 12, accent: 'hsl(4 70% 50%)', ink: 'hsl(36 40% 88%)' },   // black + red
  { h: 38, s: 46, l: 84, accent: 'hsl(356 52% 36%)', ink: 'hsl(20 40% 16%)' }, // cream + oxblood
  { h: 268, s: 30, l: 24, accent: 'hsl(160 45% 62%)', ink: 'hsl(270 30% 92%)' },// aubergine + mint
];

function jacketLook(n: Pick<LibraryNote, 'id' | 'tags' | 'body'> & { slug?: string | null }): BookLook {
  const rankTag = n.tags.map((t) => /^shortlist-(\d{1,4})$/.exec(t)).find(Boolean);
  const rank = rankTag ? Number(rankTag[1]) : null;
  const r = hash(n.slug || n.id);
  // Ranked books take consecutive jacket families so the shortlist reads as a varied run of novels.
  const fam = JACKET[(rank != null ? rank - 1 : r) % JACKET.length];
  const hsl = (dl: number, ds = 0) => `hsl(${fam.h} ${Math.max(0, fam.s + ds)}% ${Math.max(4, Math.min(94, fam.l + dl))}%)`;
  const len = n.body.length;
  const w = Math.round(Math.max(46, Math.min(62, 40 + Math.log2(1 + len / 2000) * 4)));
  const h = 200 + (r % 3) * 2;
  return {
    w, h, coverW: Math.round(h * 0.68),
    base: hsl(0), dark: hsl(-10), light: hsl(10), foil: fam.ink,
    // Printed, slightly glossy paper jacket wrapped round a rounded spine.
    spine: `linear-gradient(90deg, ${hsl(-14)} 0%, ${hsl(-2)} 7%, ${hsl(12)} 20%, ${hsl(3)} 34%, ${hsl(0)} 70%, ${hsl(-6)} 90%, ${hsl(-16)} 100%)`,
    cover: `linear-gradient(100deg, ${hsl(-14)} 0%, ${hsl(-2)} 4%, ${hsl(6)} 7%, ${hsl(0)} 30%, ${hsl(-4)} 100%)`,
    bands: 0, label: false, emboss: 0,
    jacket: { accent: fam.accent, ink: fam.ink, rank },
  };
}

const cache = new Map<string, BookLook>();

export function bookLook(n: Pick<LibraryNote, 'id' | 'tags' | 'kind' | 'body' | 'version'> & { slug?: string | null }): BookLook {
  const key = `${n.id}:${n.version}:${n.tags.join(',')}:${n.kind}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (n.kind === 'fiction') { const j = jacketLook(n); cache.set(key, j); return j; }
  const fam = CLOTH[hash(primaryTag(n)) % CLOTH.length];
  const r = hash(n.id);
  const l = fam.l + ((r % 9) - 4);
  const s = fam.s + (((r >> 4) % 7) - 3);
  const hsl = (dl: number, ds = 0) => `hsl(${fam.h} ${Math.max(0, s + ds)}% ${Math.max(4, Math.min(92, l + dl))}%)`;
  const len = n.body.length;
  const w = Math.round(Math.max(18, Math.min(56, 18 + Math.log2(1 + len / 350) * 6.5)));
  const h = Math.round(Math.min(198, 150 + ((r >> 8) % 5) * 9 + Math.min(14, len / 2500)));
  const look: BookLook = {
    w, h, coverW: Math.round(h * 0.7),
    base: hsl(0), dark: hsl(-12), light: hsl(9), foil: fam.foil,
    // Rounded cloth spine: dark edges, a soft highlight just left of centre.
    spine: `linear-gradient(90deg, ${hsl(-14)} 0%, ${hsl(4)} 16%, ${hsl(10)} 34%, ${hsl(0)} 58%, ${hsl(-8)} 84%, ${hsl(-18)} 100%)`,
    cover: `linear-gradient(100deg, ${hsl(-16)} 0%, ${hsl(-4)} 6%, ${hsl(2)} 9%, ${hsl(0)} 40%, ${hsl(-6)} 100%)`,
    bands: (r >> 12) % 4,
    label: ((r >> 14) % 3) === 0,
    emboss: (r >> 16) % 4,
  };
  cache.set(key, look);
  return look;
}
