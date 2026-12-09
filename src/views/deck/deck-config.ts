// Per-user deck settings (table public.deck_config): which contexts are merged into one pile, and which
// pile is the special Fun pile. Shared by the Deck view and the completion hook (Fun pays no gold), synced
// across devices through Supabase realtime. A tiny external store so every consumer sees the same config.
import { useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';

export const FUN = 'Fun';
export const FUN_PILE_ID = 'fun';
/** Gold it costs to draw one card from the Fun pile. */
export const FUN_DRAW_COST = 5;

export type PileConfig = { id: string; label: string; contexts: string[]; special?: 'fun' };
export type DeckConfig = { piles: PileConfig[] };

const WRITER = `deck:${Math.random().toString(36).slice(2, 10)}`;
const lc = (s: string) => s.trim().toLowerCase();
export const pileIdFor = (context: string) => `ctx:${lc(context)}`;

/** Canonical form: one Fun pile (always), other piles only when they merge 2+ contexts, no duplicates. */
export function normalize(raw: unknown): DeckConfig {
  const src = (raw && typeof raw === 'object' && Array.isArray((raw as DeckConfig).piles)) ? (raw as DeckConfig).piles : [];
  const seen = new Set<string>();
  const take = (ctxs: unknown) => (Array.isArray(ctxs) ? ctxs : [])
    .filter((c): c is string => typeof c === 'string' && !!c.trim())
    .map((c) => c.trim().slice(0, 120))
    .filter((c) => { const k = lc(c); if (seen.has(k)) return false; seen.add(k); return true; });
  const funSrc = src.find((p) => p && p.special === 'fun');
  // Fun goes first so its own context can't be claimed by another pile.
  const funContexts = take(funSrc ? funSrc.contexts : [FUN]);
  const piles: PileConfig[] = [{ id: FUN_PILE_ID, label: FUN, contexts: funContexts, special: 'fun' }];
  for (const p of src) {
    if (!p || p.special === 'fun') continue;
    const contexts = take(p.contexts);
    if (contexts.length < 2) contexts.forEach((c) => seen.delete(lc(c)));
    else piles.push({ id: pileIdFor(contexts[0]), label: contexts[0], contexts });
  }
  return { piles };
}

let state: DeckConfig = normalize(null);
let loaded = false;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function set(next: DeckConfig) { state = next; emit(); }

async function load() {
  const { data, error } = await supabase.from('deck_config').select('config').maybeSingle();
  if (error) { console.warn('deck_config load:', error.message); return; }
  loaded = true;
  set(normalize(data?.config ?? null));
}

function start() {
  if (started) return;
  started = true;
  load();
  supabase.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); });
  supabase
    .channel(`sync:deck_config:${WRITER}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'deck_config' }, (payload) => {
      const row = payload.new as { config?: unknown; last_writer?: string } | undefined;
      if (!row || row.last_writer === WRITER) return;
      set(normalize(row.config ?? null));
    })
    .subscribe();
}

export async function saveDeckConfig(next: DeckConfig) {
  const norm = normalize(next);
  set(norm);
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) return;
  const { error } = await supabase.from('deck_config').upsert({ user_id: uid, config: norm, last_writer: WRITER });
  if (error) console.error('deck_config save:', error.message);
}

export function getDeckConfig() { start(); return state; }

export function useDeckConfig(): { config: DeckConfig; loaded: boolean } {
  const config = useSyncExternalStore((cb) => { start(); listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state);
  return { config, loaded };
}

// ---------- queries ----------
/** Pile config that holds this context (case-insensitive), if it's merged or in the Fun pile. */
export function pileOfContext(config: DeckConfig, context: string): PileConfig | undefined {
  const k = lc(context);
  return config.piles.find((p) => p.contexts.some((c) => lc(c) === k));
}

/** True when this context's cards follow the Fun rules (paid draws, no completion gold). */
export function isFunContext(config: DeckConfig, context: string | null | undefined): boolean {
  // A todo without a context sits in the General deck.
  return pileOfContext(config, context || 'General')?.special === 'fun';
}

// ---------- edits ----------
/** Merge pile `srcId` into pile `dstId`. The Fun pile always absorbs (its rules win). */
export function mergePiles(config: DeckConfig, src: { id: string; contexts: string[] }, dst: { id: string; contexts: string[] }): DeckConfig {
  const fun = config.piles.find((p) => p.special === 'fun')!;
  const others = config.piles.filter((p) => p.special !== 'fun' && p.id !== src.id && p.id !== dst.id);
  if (src.id === FUN_PILE_ID || dst.id === FUN_PILE_ID) {
    const absorbed = src.id === FUN_PILE_ID ? dst.contexts : src.contexts;
    return normalize({ piles: [{ ...fun, contexts: [...fun.contexts, ...absorbed] }, ...others] });
  }
  return normalize({ piles: [fun, ...others, { id: dst.id, label: dst.contexts[0], contexts: [...dst.contexts, ...src.contexts] }] });
}

/** Split one context out of its pile (it becomes its own deck again, with normal rules). */
export function splitOut(config: DeckConfig, context: string): DeckConfig {
  const k = lc(context);
  return normalize({ piles: config.piles.map((p) => ({ ...p, contexts: p.contexts.filter((c) => lc(c) !== k) })) });
}
