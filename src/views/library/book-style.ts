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
};

const cache = new Map<string, BookLook>();

export function bookLook(n: Pick<LibraryNote, 'id' | 'tags' | 'kind' | 'body' | 'version'>): BookLook {
  const key = `${n.id}:${n.version}:${n.tags.join(',')}:${n.kind}`;
  const hit = cache.get(key);
  if (hit) return hit;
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
