// Deck view model: turns undated todos (+ skill-tree habit nodes) into decks of cards, and keeps the
// table layout (where cards lie, what's in hand, deck order, dice spots) in localStorage.
import {
  Home, Briefcase, Eye, Gift, Dices, Sprout, Star, Hourglass, Anchor, Feather, Compass, Key, Flame, Moon, Sun, Leaf,
  type LucideIcon,
} from 'lucide-react';
import type { Todo, Context, SkillNode } from '@/lib/types';
import { isRepeatable } from '@/lib/recurrence';
import { FUN, pileIdFor, type DeckConfig } from './deck-config';

export const CARD_W = 128;
export const CARD_H = 180;
export const PILE_SCALE = 0.78;
export const GENERAL = 'General';
export const HABITS = 'Habits';

export type DeckCard = {
  id: string; // todo id, or 'habit:<nodeId>'
  kind: 'todo' | 'habit';
  title: string;
  deck: string;
  priority?: Todo['priority'];
  difficulty?: Todo['difficulty'];
  repeatable: boolean;
  times: number;
  description?: string | null;
  url?: string | null;
  todo?: Todo;
  nodeId?: string;
};

export type Deck = { name: string; cards: DeckCard[] };

/** Undated, open todos only: dated ones live on the Schedule. (Archived ones never reach the hook.) */
export function isDeckTodo(t: Todo): boolean {
  return !t.dueDate && !t.completed;
}

export function todoToCard(t: Todo): DeckCard {
  return {
    id: t.id, kind: 'todo', title: t.title, deck: t.context || GENERAL,
    priority: t.priority, difficulty: t.difficulty, repeatable: isRepeatable(t.recurrence),
    times: t.timesCompleted ?? 0, description: t.description, url: t.url, todo: t,
  };
}

export function habitToCard(n: SkillNode, resetCount: number): DeckCard {
  const thisRound = n.checkedThisReset && n.lastResetCount === resetCount ? (n.timesCheckedThisReset ?? 1) : 0;
  return {
    id: `habit:${n.id}`, kind: 'habit', title: n.label || 'Habit', deck: HABITS, repeatable: true,
    times: thisRound, url: n.url, nodeId: n.id,
  };
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Decks in the user's context order (General at its saved slot), Fun after the rest, Delay then Habits last. */
export function buildDecks(todos: Todo[], contexts: Context[], generalOrder: number, habits: SkillNode[], resetCount: number): Deck[] {
  const by = new Map<string, DeckCard[]>();
  for (const t of todos) {
    if (!isDeckTodo(t)) continue;
    const c = todoToCard(t);
    if (!by.has(c.deck)) by.set(c.deck, []);
    by.get(c.deck)!.push(c);
  }
  // Fun always has a pile on the table, even when empty, so there is somewhere to deal casual cards.
  if (!by.has('Fun') && contexts.some((c) => c.name === 'Fun')) by.set('Fun', []);
  const order = new Map<string, number>([[GENERAL, generalOrder]]);
  contexts.forEach((c) => order.set(c.name, c.order ?? 999));
  const weight = (n: string) => (n === 'Fun' ? 5000 : n === 'Delay' ? 6000 : order.get(n) ?? 999);
  const decks = [...by.entries()]
    .sort(([a], [b]) => weight(a) - weight(b) || a.localeCompare(b))
    .map(([name, cards]) => ({
      name,
      cards: cards.sort((a, b) => (PRIORITY_RANK[a.priority ?? ''] ?? 3) - (PRIORITY_RANK[b.priority ?? ''] ?? 3) || a.title.localeCompare(b.title)),
    }));
  if (habits.length) decks.push({ name: HABITS, cards: habits.map((h) => habitToCard(h, resetCount)) });
  return decks;
}

// ---------- piles (merged decks) ----------
/** A pile on the table: one or more context decks stacked together (view-only; todos keep their context). */
export type Pile = {
  id: string;
  label: string;
  /** Member decks (context names), primary first. A card moved onto this pile takes the primary context. */
  contexts: string[];
  special?: 'fun';
  cards: DeckCard[];
};

const lc = (s: string) => s.toLowerCase();

/** Group context decks into piles by the user's deck config. Pile order follows each pile's primary deck. */
export function buildPiles(decks: Deck[], config: DeckConfig): Pile[] {
  const byName = new Map(decks.map((d) => [lc(d.name), d]));
  const claimed = new Set<string>();
  const piles: Pile[] = [];
  const rank = new Map(decks.map((d, i) => [lc(d.name), i]));
  for (const pc of config.piles) {
    const members = pc.contexts.filter((c) => byName.has(lc(c)));
    pc.contexts.forEach((c) => claimed.add(lc(c)));
    if (pc.special !== 'fun' && members.length === 0) continue;
    const cards = members.flatMap((c) => byName.get(lc(c))!.cards);
    // Contexts listed in the config but with no cards yet still show in the pile menu (so they can be split out).
    piles.push({ id: pc.id, label: pc.special === 'fun' ? FUN : (members[0] && byName.get(lc(members[0]))!.name) || pc.label, contexts: pc.contexts, special: pc.special, cards: sortCards(cards) });
  }
  for (const d of decks) {
    if (claimed.has(lc(d.name))) continue;
    piles.push({ id: pileIdFor(d.name), label: d.name, contexts: [d.name], cards: d.cards });
  }
  const weight = (p: Pile) => {
    const ranks = p.contexts.map((c) => rank.get(lc(c))).filter((n): n is number => n != null);
    return p.special === 'fun' ? (rank.get(lc(FUN)) ?? 5000) : ranks.length ? Math.min(...ranks) : 9999;
  };
  return piles.sort((a, b) => weight(a) - weight(b));
}

function sortCards(cards: DeckCard[]) {
  return [...cards].sort((a, b) => (PRIORITY_RANK[a.priority ?? ''] ?? 3) - (PRIORITY_RANK[b.priority ?? ''] ?? 3) || a.title.localeCompare(b.title));
}

// ---------- suits ----------
const KNOWN: Record<string, { icon: LucideIcon; hue: number }> = {
  Home: { icon: Home, hue: 14 },
  Work: { icon: Briefcase, hue: 214 },
  Observed: { icon: Eye, hue: 268 },
  Wishlist: { icon: Gift, hue: 338 },
  Fun: { icon: Dices, hue: 42 },
  [HABITS]: { icon: Sprout, hue: 176 },
  [GENERAL]: { icon: Star, hue: 28 },
  Delay: { icon: Hourglass, hue: 220 },
};
const SPARE: LucideIcon[] = [Anchor, Feather, Compass, Key, Flame, Moon, Sun, Leaf];

function hash(s: string) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }

export function suitFor(deck: string): { icon: LucideIcon; hue: number; sat: number } {
  const k = KNOWN[deck];
  if (k) return { ...k, sat: deck === 'Delay' ? 12 : 52 };
  const h = hash(deck);
  return { icon: SPARE[h % SPARE.length], hue: (h * 47) % 360, sat: 46 };
}

// ---------- persisted table layout ----------
/** A card lying on the felt. `down` = face down (flip with F / the flip button). */
export type Spot = { x: number; y: number; z: number; r: number; down?: boolean };
export type TableState = {
  table: Record<string, Spot>; // card id -> center position on the felt
  hand: string[];
  order: Record<string, string[]>; // pile id -> card ids, top first
  dice: Record<string, { x: number; y: number; value: number }>;
  activeDeck?: string;
};

export const EMPTY_STATE: TableState = { table: {}, hand: [], order: {}, dice: {} };

export function loadTable(key: string): TableState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return EMPTY_STATE;
    const v = JSON.parse(raw) as Partial<TableState>;
    return { table: v.table ?? {}, hand: v.hand ?? [], order: v.order ?? {}, dice: v.dice ?? {}, activeDeck: v.activeDeck };
  } catch {
    return EMPTY_STATE;
  }
}

export function saveTable(key: string, s: TableState) {
  try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* storage full or blocked: table just won't persist */ }
}

/** Pile order for a deck: saved order first (still-present cards), then new cards in default order. */
export function pileOrder(deck: Deck, saved: string[] | undefined, out: Set<string>): DeckCard[] {
  const byId = new Map(deck.cards.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const res: DeckCard[] = [];
  for (const id of saved ?? []) {
    const c = byId.get(id);
    if (c && !out.has(id) && !seen.has(id)) { res.push(c); seen.add(id); }
  }
  for (const c of deck.cards) if (!seen.has(c.id) && !out.has(c.id)) res.push(c);
  return res;
}

export function shuffled<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
