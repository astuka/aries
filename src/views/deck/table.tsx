// The felt card table: piles (one or more merged context decks), free cards you can pull out, flip
// (F, like Tabletop Simulator) and drop anywhere, a fanned hand, Done / Discard trays, a blank-card
// stack and two real 3D dice. Card layout persists in localStorage; pile merges sync per user (deck_config).
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Check, Archive, Shuffle, Dices, Undo2, ExternalLink, PenLine, Layers, FlipHorizontal2, Coins, Split, X } from 'lucide-react';
import { useTodos } from '@/hooks/use-todos';
import { useTodoActions } from '@/hooks/use-todo-actions';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useUser } from '@/hooks/use-user';
import { useToast } from '@/hooks/use-toast';
import { useActivityLog } from '@/hooks/use-activity-log';
import { ToastAction } from '@/components/ui/toast';
import { EditTodoModal } from '@/components/todos/shared';
import {
  CARD_W, CARD_H, PILE_SCALE, GENERAL, HABITS, loadTable, saveTable, pileOrder, shuffled, suitFor,
  type Pile, type DeckCard, type TableState, type Spot,
} from './model';
import { FUN_DRAW_COST, useDeckConfig, saveDeckConfig, mergePiles, splitOut } from './deck-config';
import { PlayingCard, CardBack, suitStyle } from './playing-card';
import { Dice, DIE_SIZE, type DiceHandle, type DieKind, type DieRest } from './dice';
import { useMedia, TOUCH_QUERY } from './use-media';

export type TableHandle = {
  draw: (pile?: string) => void;
  rollAll: () => void;
  pull: (cardId: string) => void;
  randomFrom: (pile: string) => void;
  focusDeck: () => string | undefined;
};

type Zone = { type: 'done' } | { type: 'archive' } | { type: 'deck'; name: string } | { type: 'hand' } | null;
type Drag = { id: string; x: number; y: number; tilt: number; over: Zone };
type Ghost = { key: number; card: DeckCard; from: { x: number; y: number; r: number }; to: { x: number; y: number }; kind: 'done' | 'archive' | 'return' };
type PileLift = { id: string; x: number; y: number; over: string | null };

const SPRING = { type: 'spring' as const, stiffness: 420, damping: 30, mass: 0.8 };
// Desktop / iPad table geometry: blank stack column on the left, trays on the right.
const WIDE = { left: 176, right: 214, top: 64, hand: 150, pile: PILE_SCALE };
// Phone geometry: decks are a horizontal scroll row under the top bar, the hand spans the width and
// the trays only appear (as edge drop zones) while a card is lifted.
const PHONE = { left: 0, right: 0, top: 60, hand: 132, pile: 0.56 };
export const PHONE_TABLE_W = 640;
/** Pointer travel before a press becomes a drag (a finger wobbles more than a mouse). */
const dragSlop = (pointerType: string) => (pointerType === 'mouse' ? 5 : 9);
/** Press-and-hold on a pile this long (without moving) picks up the whole pile. */
const PILE_HOLD_MS = 420;

function sameZone(a: Zone, b: Zone) {
  if (!a || !b) return a === b;
  return a.type === b.type && (a.type !== 'deck' || (b.type === 'deck' && a.name === b.name));
}


export const Table = forwardRef<TableHandle, {
  piles: Pile[];
  storageKey: string;
  ready: boolean;
  highlight: Set<string> | null;
  onAddCard: () => void;
}>(function Table({ piles: allPiles, storageKey, ready, highlight, onAddCard }, ref) {
  // Piles appear once data has loaded: the Fun pile alone first, then the rest arriving in front of it,
  // would make the phone's snapping row chase Fun to the far end.
  const pileList = useMemo(() => (ready ? allPiles : []), [ready, allPiles]);
  const { updateTodo, archiveTodo, unarchiveTodo } = useTodos();
  const { handleCheckChange, playRepeatable, unplayRepeatable } = useTodoActions();
  const { toggleNodeCheck } = useSkillTree();
  const { user, contexts, updateGold } = useUser();
  const { logActivity } = useActivityLog();
  const { config } = useDeckConfig();
  const { toast } = useToast();
  const reduced = !!useReducedMotion();
  const touch = useMedia(TOUCH_QUERY);

  const tableRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const discardRef = useRef<HTMLDivElement>(null);
  const pileRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const rowRef = useRef<HTMLDivElement>(null);
  const diceRef = useRef<DiceHandle>(null);
  const [size, setSize] = useState({ w: 1200, h: 800 });
  const bounds = useRef(size);
  bounds.current = size;
  const compact = size.w < PHONE_TABLE_W;
  const G = compact ? PHONE : WIDE;
  const geo = useRef(G);
  geo.current = G;

  const [ts, setTs] = useState<TableState>(() => loadTable(storageKey));
  useEffect(() => { const t = setTimeout(() => saveTable(storageKey, ts), 250); return () => clearTimeout(t); }, [ts, storageKey]);

  const [drag, setDrag] = useState<Drag | null>(null);
  const [pressed, setPressed] = useState<string | null>(null); // finger down, not moved yet: lift a little
  const pressTimer = useRef<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [shuffling, setShuffling] = useState<string | null>(null);
  const [flourish, setFlourish] = useState<Record<string, { n: number; key: number }>>({});
  const [trayFlash, setTrayFlash] = useState<{ which: 'done' | 'archive'; key: number } | null>(null);
  const [rollChip, setRollChip] = useState<{ kind: DieKind; value: number; x: number; y: number; key: number; note?: string; drawFrom?: { pile: string; idx: number } } | null>(null);
  const [pileLift, setPileLift] = useState<PileLift | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const hovered = useRef<string | null>(null);
  const spawn = useRef(new Map<string, { x: number; y: number }>());
  const ghostKey = useRef(0);

  useLayoutEffect(() => { if (ready && rowRef.current) rowRef.current.scrollLeft = 0; }, [ready]);
  useLayoutEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ---------- derived ----------
  const allCards = useMemo(() => {
    const m = new Map<string, DeckCard>();
    pileList.forEach((p) => p.cards.forEach((c) => m.set(c.id, c)));
    return m;
  }, [pileList]);
  const pileById = useMemo(() => new Map(pileList.map((p) => [p.id, p])), [pileList]);
  /** Context deck name -> pile id. */
  const pileOfDeck = useMemo(() => {
    const m = new Map<string, string>();
    pileList.forEach((p) => p.contexts.forEach((c) => m.set(c.toLowerCase(), p.id)));
    return m;
  }, [pileList]);
  const pileOf = useCallback((card: DeckCard) => pileOfDeck.get(card.deck.toLowerCase()) ?? card.deck, [pileOfDeck]);
  const hand = useMemo(() => ts.hand.filter((id) => allCards.has(id)), [ts.hand, allCards]);
  const tableIds = useMemo(() => Object.keys(ts.table).filter((id) => allCards.has(id) && !hand.includes(id)), [ts.table, allCards, hand]);
  const outIds = useMemo(() => new Set([...hand, ...tableIds]), [hand, tableIds]);
  const piles = useMemo(() => {
    const m: Record<string, DeckCard[]> = {};
    pileList.forEach((p) => { m[p.id] = pileOrder({ name: p.id, cards: p.cards }, ts.order[p.id], outIds); });
    return m;
  }, [pileList, ts.order, outIds]);
  const latest = useRef({ piles, allCards, pileList, hand, pileOf, gold: user.gold_count, table: ts.table });
  latest.current = { piles, allCards, pileList, hand, pileOf, gold: user.gold_count, table: ts.table };

  // Forget cards that no longer exist (completed/archived/dated elsewhere) once data has loaded.
  useEffect(() => {
    if (!ready) return;
    const hasHabits = pileList.some((p) => p.contexts.includes(HABITS));
    const keep = (id: string) => allCards.has(id) || (id.startsWith('habit:') && !hasHabits);
    const staleHand = ts.hand.some((id) => !keep(id));
    const staleTable = Object.keys(ts.table).some((id) => !keep(id));
    if (staleHand || staleTable) {
      setTs((s) => ({ ...s, hand: s.hand.filter(keep), table: Object.fromEntries(Object.entries(s.table).filter(([id]) => keep(id))) }));
    }
  }, [ready, allCards, pileList, ts.hand, ts.table]);

  const handPos = useCallback((i: number, n: number) => {
    const { w, h } = bounds.current;
    const g = geo.current;
    const phone = g === PHONE;
    const avail = phone ? Math.max(120, w - CARD_W - 20) : Math.max(200, w - g.left - g.right - CARD_W);
    const spacing = n > 1 ? Math.min(phone ? 64 : 96, avail / (n - 1)) : 0;
    const off = i - (n - 1) / 2;
    // On a phone the hand sits a little lower (cards peek up from the bottom edge) to leave table room.
    return { x: w / 2 + off * spacing, y: h - CARD_H / 2 + (phone ? 30 : 8) + off * off * 1.6, r: off * Math.min(5, 30 / n) };
  }, []);

  const clampSpot = useCallback((x: number, y: number) => {
    const { w, h } = bounds.current;
    return { x: Math.min(Math.max(x, CARD_W / 2 + 6), w - CARD_W / 2 - 6), y: Math.min(Math.max(y, CARD_H / 2 + 6), h - CARD_H / 2 - 6) };
  }, []);

  const local = useCallback((r: DOMRect) => {
    const t = tableRef.current!.getBoundingClientRect();
    return { x: r.left - t.left + r.width / 2, y: r.top - t.top + r.height / 2, w: r.width, h: r.height };
  }, []);
  const toLocal = useCallback((cx: number, cy: number) => {
    const t = tableRef.current!.getBoundingClientRect();
    return { x: cx - t.left, y: cy - t.top };
  }, []);
  const pileCenter = useCallback((pile: string) => {
    const el = pileRefs.current[pile];
    if (!el) return { x: bounds.current.w / 2, y: geo.current.top + 80 };
    return local(el.getBoundingClientRect());
  }, [local]);

  const pileAt = useCallback((cx: number, cy: number, pad = 6): string | null => {
    for (const p of latest.current.pileList) {
      const el = pileRefs.current[p.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad) return p.id;
    }
    return null;
  }, []);

  const zoneAt = useCallback((cx: number, cy: number): Zone => {
    const inside = (el: Element | null | undefined, pad = 0) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad;
    };
    if (inside(doneRef.current, 8)) return { type: 'done' };
    if (inside(discardRef.current, 8)) return { type: 'archive' };
    const p = pileAt(cx, cy);
    if (p) return { type: 'deck', name: p };
    const t = tableRef.current?.getBoundingClientRect();
    const g = geo.current;
    if (t && cy > t.bottom - g.hand && cx > t.left + g.left && cx < t.right - g.right) return { type: 'hand' };
    return null;
  }, [pileAt]);

  // ---------- state helpers ----------
  const withoutOut = (s: TableState, id: string): TableState => {
    const { [id]: _gone, ...table } = s.table;
    return { ...s, hand: s.hand.filter((h) => h !== id), table };
  };
  const nextZ = (s: TableState) => Object.values(s.table).reduce((m, p) => Math.max(m, p.z), 0) + 1;

  const addGhost = (card: DeckCard, from: { x: number; y: number; r: number }, to: { x: number; y: number }, kind: Ghost['kind']) => {
    if (reduced) return;
    const key = ++ghostKey.current;
    setGhosts((g) => [...g, { key, card, from, to, kind }]);
  };

  const currentPos = useCallback((id: string): { x: number; y: number; r: number } => {
    const hi = latest.current.hand.indexOf(id);
    if (hi >= 0) return handPos(hi, latest.current.hand.length);
    const p = ts.table[id];
    if (p) return { ...clampSpot(p.x, p.y), r: p.r };
    return { x: bounds.current.w / 2, y: bounds.current.h / 2, r: 0 };
  }, [ts.table, handPos, clampSpot]);

  const flipIn = (id: string) => {
    setFresh((f) => new Set(f).add(id));
    setTimeout(() => setFresh((f) => { const n = new Set(f); n.delete(id); return n; }), reduced ? 0 : 60);
  };

  /** Turn a card over (F on a hovered / held / selected card, or the flip button). */
  const flipCard = useCallback((id: string) => {
    setTs((s) => {
      if (s.table[id]) return { ...s, table: { ...s.table, [id]: { ...s.table[id], down: !s.table[id].down } } };
      return s; // cards in your hand always face you
    });
  }, []);

  /** Put a card back on its pile (top or bottom of the order). */
  const putBack = (s: TableState, card: DeckCard, where: 'top' | 'bottom'): TableState => {
    const pid = latest.current.pileOf(card);
    const base = withoutOut(s, card.id);
    const cur = (base.order[pid] ?? latest.current.piles[pid]?.map((c) => c.id) ?? []).filter((i) => i !== card.id);
    return { ...base, order: { ...base.order, [pid]: where === 'top' ? [card.id, ...cur] : [...cur, card.id] } };
  };

  /** Every way a card leaves a pile goes through here: the Fun pile charges gold for it.
   *  Returns false (and says why) when the player can't afford it. */
  const payToDraw = useCallback((card: DeckCard): boolean => {
    const pile = latest.current.pileList.find((p) => p.id === latest.current.pileOf(card));
    if (pile?.special !== 'fun') return true;
    const gold = latest.current.gold ?? 0;
    if (gold < FUN_DRAW_COST) {
      toast({ title: `Fun costs ${FUN_DRAW_COST} gold a card`, description: `You have ${gold} gold. Finish a few tasks and come back for some fun.` });
      return false;
    }
    updateGold(-FUN_DRAW_COST);
    logActivity({
      type: 'todo', action: 'taken', timestamp: new Date().toISOString(), goldChange: -FUN_DRAW_COST, xpChange: 0, skillId: null,
      difficulty: card.difficulty ?? null, metadata: { todoTitle: `Fun draw: ${card.title}`, todoId: card.todo?.id ?? card.id },
    });
    toast({
      title: `−${FUN_DRAW_COST} gold · ${card.title}`,
      description: 'Drawn from the Fun deck. Enjoy it (fun pays nothing back).',
      action: <ToastAction altText="Put it back" onClick={() => {
        updateGold(FUN_DRAW_COST);
        logActivity({
          type: 'todo', action: 'taken', timestamp: new Date().toISOString(), goldChange: FUN_DRAW_COST, xpChange: 0, skillId: null,
          difficulty: card.difficulty ?? null, metadata: { todoTitle: `Fun draw put back: ${card.title}`, todoId: card.todo?.id ?? card.id, refundAmount: FUN_DRAW_COST },
        });
        setTs((s) => putBack(s, card, 'top'));
      }}>Put back</ToastAction>,
    });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast, updateGold, logActivity]);

  /** Deal a specific card from its pile into the hand (flip animation from the pile). */
  const dealToHand = useCallback((card: DeckCard) => {
    if (!payToDraw(card)) return false;
    const from = pileCenter(latest.current.pileOf(card));
    spawn.current.set(card.id, { x: from.x, y: from.y });
    setTimeout(() => spawn.current.delete(card.id), 1500);
    flipIn(card.id);
    setTs((s) => ({ ...withoutOut(s, card.id), hand: [...s.hand.filter((h) => h !== card.id), card.id], activeDeck: latest.current.pileOf(card) }));
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pileCenter, payToDraw]);

  const draw = useCallback((pile?: string) => {
    const id = pile ?? ts.activeDeck ?? latest.current.pileList.find((p) => latest.current.piles[p.id]?.length)?.id;
    if (!id) return;
    const top = latest.current.piles[id]?.[0];
    if (!top) {
      toast({ title: `${pileById.get(id)?.label ?? id} is empty`, description: 'Every card from this deck is already out on the table.' });
      return;
    }
    dealToHand(top);
  }, [ts.activeDeck, dealToHand, toast, pileById]);

  const shuffleDeck = (pile: string) => {
    const ids = shuffled((latest.current.piles[pile] ?? []).map((c) => c.id));
    setTs((s) => ({ ...s, order: { ...s.order, [pile]: ids }, activeDeck: pile }));
    setShuffling(pile);
    setTimeout(() => setShuffling(null), reduced ? 0 : 750);
  };

  // ---------- dice ----------
  const pendingRandom = useRef<{ kind: DieKind; pile: string } | null>(null);
  const randomDraw = useCallback((pileId: string, d: DieRest) => {
    const pile = latest.current.piles[pileId] ?? [];
    const label = latest.current.pileList.find((p) => p.id === pileId)?.label ?? pileId;
    if (!pile.length) {
      setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now(), note: `${label} is empty` });
      return;
    }
    const idx = (d.value - 1) % pile.length;
    const card = pile[idx];
    setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now(), note: `card ${idx + 1} of ${pile.length}` });
    if (dealToHand(card)) toast({ title: `Rolled ${d.value} on ${label}`, description: `Fate picks: "${card.title}".` });
  }, [dealToHand, toast]);

  const onSettle = useCallback((d: DieRest) => {
    setTs((s) => ({ ...s, dice: { ...s.dice, [d.kind]: { x: d.x, y: d.y, value: d.value } } }));
    const p = pendingRandom.current;
    if (p && p.kind === d.kind) {
      pendingRandom.current = null;
      randomDraw(p.pile, d);
      return;
    }
    // Landing on a pile only offers a draw: you decide what the number means.
    const t = tableRef.current?.getBoundingClientRect();
    const over = t ? pileAt(t.left + d.x, t.top + d.y, 10) : null;
    const n = over ? latest.current.piles[over]?.length ?? 0 : 0;
    if (over && n) {
      const idx = (d.value - 1) % n;
      setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now(), drawFrom: { pile: over, idx } });
      return;
    }
    setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now() });
  }, [randomDraw, pileAt]);

  const initialDice = useMemo<DieRest[]>(() => {
    const d6 = ts.dice.d6, d20 = ts.dice.d20;
    const rnd = (n: number) => 1 + Math.floor(Math.random() * n);
    return [
      { kind: 'd6', x: d6?.x ?? 70, y: d6?.y ?? 360, value: d6?.value ?? rnd(6) },
      { kind: 'd20', x: d20?.x ?? 128, y: d20?.y ?? 430, value: d20?.value ?? rnd(20) },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep dice on the felt after a resize. On a phone, resting dice also stay out of the deck row and
  // the hand (they would cover cards there): they move into the open felt between the two.
  useEffect(() => {
    const g = geo.current;
    const bandTop = g.top + 200, bandBottom = size.h - g.hand - 20;
    diceRef.current?.rest().forEach((d, i) => {
      const r = DIE_SIZE[d.kind] / 2;
      if (compact && bandBottom - bandTop > 2 * r && (d.y < bandTop + r || d.y > bandBottom - r)) {
        diceRef.current?.place(d.kind, Math.min(size.w - r - 8, size.w * (i === 0 ? 0.36 : 0.62)), (bandTop + bandBottom) / 2 + (i === 0 ? -14 : 18));
      } else if (d.x > size.w - r || d.y > size.h - r) {
        diceRef.current?.place(d.kind, Math.min(d.x, size.w - r - 4), Math.min(d.y, size.h - r - 4));
      }
    });
  }, [size, compact]);

  /** Roll a die at a pile and deal the card it picks (D6 for small piles, D20 otherwise). */
  const randomFrom = useCallback((pile: string, kind?: DieKind) => {
    const n = latest.current.piles[pile]?.length ?? 0;
    const k: DieKind = kind ?? (n <= 6 ? 'd6' : 'd20');
    const c = pileCenter(pile);
    pendingRandom.current = { kind: k, pile };
    diceRef.current?.throwAt(k, c.x, Math.min(bounds.current.h - 60, c.y + 150));
  }, [pileCenter]);

  // ---------- actions on cards ----------
  const returnToDeck = useCallback((card: DeckCard, from: { x: number; y: number; r: number }, where: 'top' | 'bottom' = 'top') => {
    addGhost(card, from, pileCenter(pileOf(card)), 'return');
    setTs((s) => putBack(s, card, where));
    if (selected === card.id) setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pileCenter, selected, pileOf]);

  const bump = (pile: string, n: number) => setFlourish((f) => ({ ...f, [pile]: { n, key: Date.now() } }));
  const flashTray = (which: 'done' | 'archive') => setTrayFlash({ which, key: Date.now() });

  const complete = useCallback((card: DeckCard, from: { x: number; y: number; r: number }) => {
    const tray = doneRef.current ? local(doneRef.current.getBoundingClientRect()) : { x: bounds.current.w - 100, y: 140 };
    const pid = pileOf(card);
    const fun = pileById.get(pid)?.special === 'fun';
    setSelected(null);
    flashTray('done');
    if (card.kind === 'habit' && card.nodeId) {
      addGhost(card, from, tray, 'done');
      toggleNodeCheck(card.nodeId);
      setTs((s) => withoutOut(s, card.id));
      bump(pid, card.times + 1);
      toast({ title: `Habit: ${card.title}`, description: `Checked on the skill tree (${card.times + 1}× this round).` });
      return;
    }
    const todo = card.todo!;
    if (card.repeatable) {
      addGhost(card, from, tray, 'done');
      const prevAt = todo.completedAt ?? null;
      const gold = playRepeatable(todo, { quiet: true });
      const times = (todo.timesCompleted ?? 0) + 1;
      // Back into its pile (at the bottom, so the next draw is something else) with a little +1.
      setTs((s) => putBack(s, card, 'bottom'));
      setTimeout(() => bump(pid, times), reduced ? 0 : 450);
      toast({
        title: `+1 ${card.title}`,
        description: `Played ${times} time${times === 1 ? '' : 's'}${gold ? ` · +${gold} gold` : fun ? ' · fun pays no gold' : ''}. Back in the ${pileById.get(pid)?.label ?? card.deck} deck.`,
        action: <ToastAction altText="Undo" onClick={() => unplayRepeatable({ ...todo, timesCompleted: times }, prevAt, gold)}>Undo</ToastAction>,
      });
      return;
    }
    addGhost(card, from, tray, 'done');
    handleCheckChange(todo);
    setTs((s) => withoutOut(s, card.id));
    toast({
      title: `Done: ${card.title}`,
      description: fun ? 'Fun card: no gold for fun.' : todo.difficulty ? 'Quest complete, gold paid.' : 'Completed (no difficulty set, so no gold).',
      action: <ToastAction altText="Undo" onClick={() => handleCheckChange({ ...todo, completed: true, completedAt: new Date().toISOString() })}>Undo</ToastAction>,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, toggleNodeCheck, playRepeatable, unplayRepeatable, handleCheckChange, toast, reduced, pileOf, pileById]);

  const archive = useCallback((card: DeckCard, from: { x: number; y: number; r: number }) => {
    if (card.kind !== 'todo' || !card.todo) {
      toast({ title: 'Habits live on the skill tree', description: 'Archive or park habit nodes from the Skill Tree.' });
      return false;
    }
    const tray = discardRef.current ? local(discardRef.current.getBoundingClientRect()) : { x: bounds.current.w - 100, y: 300 };
    setSelected(null);
    flashTray('archive');
    addGhost(card, from, tray, 'archive');
    const todo = card.todo;
    archiveTodo(todo.id);
    setTs((s) => withoutOut(s, card.id));
    toast({
      title: `Archived: ${card.title}`,
      description: 'Hidden from the app, kept in the database.',
      action: <ToastAction altText="Undo" onClick={() => unarchiveTodo(todo)}>Undo</ToastAction>,
    });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, archiveTodo, unarchiveTodo, toast]);

  /** Drop a card on another pile: it joins that pile's primary deck (its context changes). */
  const moveToPile = useCallback((card: DeckCard, pileId: string, from: { x: number; y: number; r: number }) => {
    const pile = pileById.get(pileId);
    const deck = pile?.contexts[0] ?? pileId;
    if (card.kind !== 'todo' || deck === HABITS) {
      toast({ title: card.kind === 'habit' ? 'Habits stay in the Habits deck' : 'The Habits deck holds skill-tree habits only' });
      return false;
    }
    const ctx = deck === GENERAL ? null : deck;
    const ctxId = ctx ? contexts.find((c) => c.name.toLowerCase() === ctx.toLowerCase())?.id ?? null : null;
    addGhost({ ...card, deck }, from, pileCenter(pileId), 'return');
    updateTodo(card.id, { context: ctx, contextId: ctxId });
    setTs((s) => {
      const base = withoutOut(s, card.id);
      const cur = (base.order[pileId] ?? []).filter((i) => i !== card.id);
      return { ...base, order: { ...base.order, [pileId]: [card.id, ...cur] } };
    });
    toast({ title: `Moved to ${pile?.label ?? deck}`, description: `"${card.title}" now belongs to the ${deck} deck.` });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contexts, pileCenter, updateTodo, toast, pileById]);

  const pull = useCallback((id: string) => {
    const card = latest.current.allCards.get(id);
    if (!card) return;
    if (latest.current.hand.includes(id) || ts.table[id]) { setSelected(id); return; }
    if (dealToHand(card)) setSelected(id);
  }, [dealToHand, ts.table]);

  // ---------- merging piles ----------
  const merge = useCallback((srcId: string, dstId: string) => {
    const src = pileById.get(srcId), dst = pileById.get(dstId);
    if (!src || !dst || srcId === dstId) return;
    const before = config;
    const next = mergePiles(config, src, dst);
    saveDeckConfig(next);
    const into = src.special === 'fun' ? src : dst;
    const moved = src.special === 'fun' ? dst : src;
    setTs((s) => ({ ...s, activeDeck: into.id }));
    toast({
      title: `${moved.label} merged into ${into.label}`,
      description: into.special === 'fun'
        ? `Its cards now cost ${FUN_DRAW_COST} gold to draw and pay nothing when done. Split it out any time from the deck's menu.`
        : 'One pile now. Cards keep their own deck; split it out any time from the pile menu.',
      action: <ToastAction altText="Undo" onClick={() => saveDeckConfig(before)}>Undo</ToastAction>,
    });
  }, [config, pileById, toast]);

  const split = useCallback((context: string) => {
    const before = config;
    setMenu(null);
    saveDeckConfig(splitOut(config, context));
    toast({
      title: `${context} is its own deck again`,
      action: <ToastAction altText="Undo" onClick={() => saveDeckConfig(before)}>Undo</ToastAction>,
    });
  }, [config, toast]);

  useImperativeHandle(ref, () => ({
    draw,
    pull,
    randomFrom: (p: string) => randomFrom(p),
    rollAll: () => diceRef.current?.rollAll(),
    focusDeck: () => {
      const p = ts.activeDeck ? pileById.get(ts.activeDeck) : undefined;
      return p ? p.contexts[0] : undefined;
    },
  }), [draw, pull, randomFrom, ts.activeDeck, pileById]);

  // ---------- keyboard: F flips (Tabletop Simulator) ----------
  const dragRef = useRef<{ id: string; pid: number; sx: number; sy: number; ox: number; oy: number; moved: boolean; lx: number; lt: number; vx: number; slop: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'f' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const id = dragRef.current?.id ?? hovered.current ?? selected;
      if (!id || !latest.current.table[id]) return;
      e.preventDefault();
      flipCard(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, flipCard]);

  // ---------- pointer: cards ----------
  // While a finger carries a card or a pile, the phone's pile row must not scroll under it. The listener
  // has to exist before touchstart (browsers only honour non-passive listeners known at touchstart), so it
  // is permanent and gated by a flag.
  const carrying = useRef(false);
  useEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const stop = (e: TouchEvent) => { if (carrying.current && e.cancelable) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);
  const releaseScroll = useRef<(() => void) | null>(null);
  const holdTouchScroll = () => { carrying.current = true; return () => { carrying.current = false; }; };
  const clearPress = () => {
    if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
    setPressed(null);
  };
  const endTouchHold = () => { releaseScroll.current?.(); releaseScroll.current = null; };

  const onCardDown = (e: RPointerEvent<HTMLDivElement>, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (dragRef.current && dragRef.current.pid !== e.pointerId && dragRef.current.moved) return; // a second finger while dragging
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    const p = currentPos(id);
    const pid = e.pointerId;
    dragRef.current = { id, pid, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, moved: false, lx: e.clientX, lt: performance.now(), vx: 0, slop: dragSlop(e.pointerType) };
    if (e.pointerType !== 'mouse') { endTouchHold(); releaseScroll.current = holdTouchScroll(); }
    // Safety net: if the element loses the pointerup (re-render, capture lost), forget the press anyway.
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointerup', end, true); window.removeEventListener('pointercancel', end, true);
      endTouchHold();
      setTimeout(() => { if (dragRef.current?.pid === pid && !dragRef.current.moved) { dragRef.current = null; clearPress(); } }, 0);
    };
    window.addEventListener('pointerup', end, true); window.addEventListener('pointercancel', end, true);
    // Press-and-hold feel on touch: the card lifts under the finger before it moves.
    if (e.pointerType !== 'mouse') {
      if (pressTimer.current) clearTimeout(pressTimer.current);
      pressTimer.current = window.setTimeout(() => { pressTimer.current = null; if (dragRef.current?.id === id && !dragRef.current.moved) setPressed(id); }, 110);
    }
  };
  const onCardMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pid !== e.pointerId) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < d.slop) return;
    if (!d.moved) clearPress();
    d.moved = true;
    const now = performance.now();
    const inst = (e.clientX - d.lx) / Math.max(1, now - d.lt);
    d.vx = d.vx * 0.7 + inst * 0.3;
    d.lx = e.clientX; d.lt = now;
    const over = zoneAt(e.clientX, e.clientY);
    const tilt = Math.max(-14, Math.min(14, d.vx * 9));
    setDrag((prev) => (prev && prev.id === d.id && Math.abs(prev.x - (d.ox + dx)) < 0.5 && Math.abs(prev.y - (d.oy + dy)) < 0.5 && sameZone(prev.over, over)
      ? prev : { id: d.id, x: d.ox + dx, y: d.oy + dy, tilt, over }));
  };
  const onCardUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d && d.pid !== e.pointerId) return;
    dragRef.current = null;
    clearPress();
    endTouchHold();
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (!d) return;
    const card = allCards.get(d.id);
    if (!card) { setDrag(null); return; }
    if (!d.moved) {
      setDrag(null);
      if (e.type !== 'pointercancel') setSelected((s) => (s === d.id ? null : d.id));
      return;
    }
    const pos = { x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy), r: drag?.tilt ?? 0 };
    const zone = e.type === 'pointercancel' ? null : zoneAt(e.clientX, e.clientY);
    setDrag(null);
    if (zone?.type === 'done') { complete(card, pos); return; }
    if (zone?.type === 'archive') { archive(card, pos); return; }
    if (zone?.type === 'deck') {
      if (zone.name === pileOf(card)) returnToDeck(card, pos);
      else moveToPile(card, zone.name, pos);
      return;
    }
    if (zone?.type === 'hand') {
      setTs((s) => {
        const others = s.hand.filter((h) => h !== d.id && allCards.has(h));
        const n = others.length + 1;
        let idx = others.length;
        for (let i = 0; i < others.length; i++) { if (pos.x < handPos(i, n).x) { idx = i; break; } }
        const nh = [...others]; nh.splice(idx, 0, d.id);
        const { [d.id]: _gone, ...table } = s.table;
        return { ...s, hand: nh, table };
      });
      return;
    }
    const c = clampSpot(pos.x, pos.y);
    setTs((s) => {
      const prev = s.table[d.id];
      const spot: Spot = { x: c.x, y: c.y, z: nextZ(s), r: prev ? prev.r : Math.round((Math.random() - 0.5) * 8), down: prev?.down };
      return { ...s, hand: s.hand.filter((h) => h !== d.id), table: { ...s.table, [d.id]: spot } };
    });
  };

  // ---------- pointer: piles (click = draw, quick drag = pull the top card out, hold = pick up the pile) ----------
  const pileGesture = useRef<{ pile: string; pid: number; sx: number; sy: number; slop: number; mode: 'press' | 'card' | 'pile'; timer: number | null } | null>(null);
  const onPileDown = (e: RPointerEvent<HTMLDivElement>, pileId: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (pileGesture.current || dragRef.current) return;
    setMenu(null);
    setSelected(null);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    const g = { pile: pileId, pid: e.pointerId, sx: e.clientX, sy: e.clientY, slop: dragSlop(e.pointerType), mode: 'press' as const, timer: null as number | null };
    pileGesture.current = g;
    const touchy = e.pointerType !== 'mouse';
    g.timer = window.setTimeout(() => {
      const cur = pileGesture.current;
      if (!cur || cur.pid !== g.pid || cur.mode !== 'press') return;
      cur.mode = 'pile';
      if (touchy) { endTouchHold(); releaseScroll.current = holdTouchScroll(); }
      const p = toLocal(cur.sx, cur.sy);
      setMenu(null);
      setPileLift({ id: pileId, x: p.x, y: p.y, over: null });
      try { navigator.vibrate?.(12); } catch { /* not supported */ }
    }, PILE_HOLD_MS);
  };
  const onPileMove = (e: RPointerEvent<HTMLDivElement>) => {
    const g = pileGesture.current;
    if (!g || g.pid !== e.pointerId) return;
    if (g.mode === 'card') { onCardMove(e); return; }
    if (g.mode === 'pile') {
      const p = toLocal(e.clientX, e.clientY);
      const over = pileAt(e.clientX, e.clientY, 14);
      setPileLift((s) => (s ? { ...s, x: p.x, y: p.y, over: over && over !== g.pile ? over : null } : s));
      return;
    }
    // Still a press: moving past the slop pulls the top card out onto the table (face down).
    if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < g.slop) return;
    if (g.timer) { clearTimeout(g.timer); g.timer = null; }
    const top = latest.current.piles[g.pile]?.[0];
    if (!top || !payToDraw(top)) { pileGesture.current = null; return; }
    g.mode = 'card';
    if (e.pointerType !== 'mouse') { endTouchHold(); releaseScroll.current = holdTouchScroll(); }
    const at = pileCenter(g.pile);
    const startX = at.x + (e.clientX - g.sx), startY = at.y + (e.clientY - g.sy);
    setTs((s) => {
      const base = withoutOut(s, top.id);
      return { ...base, table: { ...base.table, [top.id]: { x: startX, y: startY, z: nextZ(base), r: 0, down: true } }, activeDeck: g.pile };
    });
    dragRef.current = { id: top.id, pid: g.pid, sx: g.sx, sy: g.sy, ox: at.x, oy: at.y, moved: true, lx: e.clientX, lt: performance.now(), vx: 0, slop: 0 };
    setDrag({ id: top.id, x: startX, y: startY, tilt: 0, over: null });
  };
  const onPileUp = (e: RPointerEvent<HTMLDivElement>) => {
    const g = pileGesture.current;
    if (!g || g.pid !== e.pointerId) return;
    pileGesture.current = null;
    if (g.timer) clearTimeout(g.timer);
    if (g.mode === 'card') { onCardUp(e); return; }
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    endTouchHold();
    if (g.mode === 'pile') {
      const over = e.type === 'pointercancel' ? null : pileAt(e.clientX, e.clientY, 14);
      setPileLift(null);
      if (over && over !== g.pile) merge(g.pile, over);
      return;
    }
    if (e.type !== 'pointercancel') draw(g.pile);
  };

  // ---------- render ----------
  const over = drag?.over ?? null;
  const tableZ = (id: string) => ts.table[id]?.z ?? 1;
  const isHi = (id: string) => !!highlight && highlight.has(id);
  const selCard = selected ? allCards.get(selected) : undefined;
  const selPos = selected && outIds.has(selected) ? currentPos(selected) : null;
  const selInHand = selected ? hand.includes(selected) : false;
  const selDown = selected ? !!ts.table[selected]?.down : false;
  // Toolbar height: one row of buttons (taller on touch) plus the description when it shows.
  const toolsH = (touch ? 56 : 44) + (selCard?.description && !selDown ? 70 : 0);

  const renderFree = (id: string, target: { x: number; y: number; r: number }, z: number, inHand: boolean) => {
    const card = allCards.get(id)!;
    const dragging = drag?.id === id;
    const x = dragging ? drag!.x : target.x;
    const y = dragging ? drag!.y : target.y;
    const s0 = spawn.current.get(id);
    const down = !inHand && !!ts.table[id]?.down;
    return (
      <motion.div
        key={id}
        data-card-id={id}
        data-face={down ? 'down' : 'up'}
        className={`deck-free ${dragging ? 'is-lifted' : ''} ${pressed === id && !dragging ? 'is-pressed' : ''} ${inHand ? 'in-hand' : ''} ${selected === id ? 'is-selected' : ''} ${isHi(id) ? 'is-hit' : ''}`}
        style={{ zIndex: dragging ? 5000 : inHand ? 2000 + z : 100 + z, touchAction: 'none' }}
        initial={s0 ? { x: s0.x - CARD_W / 2, y: s0.y - CARD_H / 2, rotate: 0, scale: G.pile } : false}
        animate={{ x: x - CARD_W / 2, y: y - CARD_H / 2, rotate: dragging ? drag!.tilt : target.r, scale: dragging ? 1.08 : pressed === id ? 1.05 : 1 }}
        transition={dragging || reduced ? { duration: 0 } : SPRING}
        onContextMenu={(e) => e.preventDefault()}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') hovered.current = id; }}
        onPointerLeave={() => { if (hovered.current === id) hovered.current = null; }}
        onPointerDown={(e) => onCardDown(e, id)}
        onPointerMove={onCardMove}
        onPointerUp={onCardUp}
        onPointerCancel={onCardUp}
        onDoubleClick={() => (down ? flipCard(id) : card.url && window.open(card.url, '_blank', 'noopener'))}
      >
        <PlayingCard card={card} faceUp={!fresh.has(id) && !down} />
      </motion.div>
    );
  };

  const liftPile = pileLift ? pileById.get(pileLift.id) : undefined;
  const menuPile = menu ? pileById.get(menu) : undefined;

  return (
    <div ref={tableRef} className={`deck-felt deck-table absolute inset-x-0 top-0 overflow-clip select-none ${compact ? 'is-compact' : ''}`}
      onPointerDown={() => { setSelected(null); setMenu(null); }}>
      {/* Blank cards: write a new one (on a phone the top bar's pen button does this) */}
      {!compact && (
        <button type="button" className="deck-blank-stack tactile" style={{ left: 24, top: G.top + 6 }} onClick={onAddCard}
          onPointerDown={(e) => e.stopPropagation()} title="Write a new card (N)">
          <span className="deck-blank-card" /><span className="deck-blank-card" /><span className="deck-blank-card deck-blank-top">
            <PenLine className="h-5 w-5" /><span className="font-display text-sm">Write a card</span>
          </span>
        </button>
      )}

      {/* Piles: a wrapping grid on the table, a horizontal scroll row on a phone */}
      <div ref={rowRef} className={compact ? 'deck-pile-row absolute flex flex-nowrap items-start gap-x-4' : 'absolute flex flex-wrap content-start gap-x-5 gap-y-9'}
        style={compact ? { left: 0, right: 0, top: G.top } : { left: G.left + 10, right: G.right + 10, top: G.top }}>
        {pileList.map((pl) => {
          const pile = piles[pl.id] ?? [];
          const primary = pl.special === 'fun' ? 'Fun' : pl.contexts[0] ?? pl.label;
          const suit = suitFor(primary);
          const hot = (over?.type === 'deck' && over.name === pl.id) || pileLift?.over === pl.id;
          const hits = highlight ? pile.filter((c) => highlight.has(c.id)).length : 0;
          const fl = flourish[pl.id];
          const members = pl.contexts.length;
          const lifted = pileLift?.id === pl.id;
          return (
            <div key={pl.id} className={`deck-pile-wrap ${lifted ? 'is-lifted-away' : ''}`} style={suitStyle(primary)}>
              <div
                ref={(el) => { pileRefs.current[pl.id] = el; }}
                data-deck={pl.label}
                data-pile={pl.id}
                role="button"
                tabIndex={0}
                aria-label={`${pl.label} deck, ${pile.length} cards${pl.special === 'fun' ? `, ${FUN_DRAW_COST} gold per draw` : ''}. Click to draw, drag to pull a card out, hold to pick up the deck.`}
                title={`${pl.label}: click to draw · drag a card out · hold to pick up the deck (drop it on another deck to merge)`}
                className={`deck-pile ${hot ? 'is-hot' : ''} ${pile.length ? '' : 'is-empty'} ${shuffling === pl.id ? 'is-shuffling' : ''} ${ts.activeDeck === pl.id ? 'is-active' : ''} ${hits ? 'is-hit' : ''} ${pl.special === 'fun' ? 'is-fun' : ''}`}
                style={{ width: CARD_W * G.pile, height: CARD_H * G.pile, touchAction: compact ? 'pan-x' : 'none' }}
                onPointerDown={(e) => onPileDown(e, pl.id)}
                onPointerMove={onPileMove}
                onPointerUp={onPileUp}
                onPointerCancel={onPileUp}
                onContextMenu={(e) => e.preventDefault()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); draw(pl.id); } }}
              >
                {pile.length === 0 ? (
                  <span className="deck-pile-empty"><suit.icon className="h-6 w-6" /></span>
                ) : (
                  Array.from({ length: Math.min(pile.length, 5) }).map((_, i, arr) => {
                    // A merged pile shows its member decks' backs in the stack.
                    const back = pile[Math.min(pile.length - 1, arr.length - 1 - i)]?.deck ?? primary;
                    return (
                      <div key={i} className="deck-pile-layer" style={{ transform: `translate(${-(arr.length - 1 - i) * 1.5}px, ${(arr.length - 1 - i) * 2}px)`, ['--i' as string]: i } as React.CSSProperties}>
                        <div style={{ width: CARD_W, height: CARD_H, transform: `scale(${G.pile})`, transformOrigin: 'top left' }}>
                          <CardBack deck={members > 1 ? back : primary} />
                        </div>
                      </div>
                    );
                  })
                )}
                {pl.special === 'fun' && <span className="deck-pile-price" title={`${FUN_DRAW_COST} gold per card`}><Coins className="h-3 w-3" />{FUN_DRAW_COST}</span>}
                {hits > 0 && <span className="deck-pile-hits">{hits}</span>}
                <AnimatePresence>
                  {fl && (
                    <motion.span key={fl.key} className="deck-flourish font-display"
                      initial={{ opacity: 0, y: 6, scale: 0.6 }} animate={{ opacity: [0, 1, 1, 0], y: -46, scale: 1.15 }}
                      transition={{ duration: 1.4, times: [0, 0.15, 0.7, 1] }}
                      onAnimationComplete={() => setFlourish((f) => { const { [pl.id]: _x, ...rest } = f; return rest; })}>
                      +1 <small>{fl.n}×</small>
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              <div className="deck-pile-label">
                <span className="font-display">{pl.label}</span>
                {members > 1 && <span className="deck-pile-merged" title={pl.contexts.join(' + ')}>+{members - 1}</span>}
                <span className="deck-pile-count">{pile.length}</span>
              </div>
              <div className="deck-pile-tools" onPointerDown={(e) => e.stopPropagation()}>
                <button type="button" title={`Shuffle ${pl.label}`} aria-label={`Shuffle ${pl.label}`} onClick={() => shuffleDeck(pl.id)} disabled={pile.length < 2}><Shuffle className="h-3.5 w-3.5" /></button>
                <button type="button" title={`Roll a die for a random ${pl.label} card`} aria-label={`Random ${pl.label} card`} onClick={() => randomFrom(pl.id)} disabled={!pile.length}><Dices className="h-3.5 w-3.5" /></button>
                <button type="button" title={`${pl.label} deck: merged decks, split out`} aria-label={`${pl.label} deck menu`} className={menu === pl.id ? 'on' : ''}
                  onClick={() => setMenu((m) => (m === pl.id ? null : pl.id))}><Layers className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          );
        })}
        {ready && pileList.length === 0 && (
          <div className="deck-empty-note paper">
            <p className="font-display text-lg">The table is clear.</p>
            <p className="text-sm">Undated tasks become cards here. Write one on a blank card.</p>
          </div>
        )}
      </div>

      {/* Pile menu: member decks, split out, Fun rules */}
      <AnimatePresence>
        {menuPile && (() => {
          const at = pileCenter(menuPile.id);
          const left = Math.min(Math.max(at.x, 150), size.w - 150);
          const top = Math.min(at.y + (CARD_H * G.pile) / 2 + 52, size.h - 220);
          const counts = new Map<string, number>();
          menuPile.cards.forEach((c) => counts.set(c.deck.toLowerCase(), (counts.get(c.deck.toLowerCase()) ?? 0) + 1));
          return (
            <motion.div key={menuPile.id} className="deck-pile-menu paper" style={{ left, top, zIndex: 6500 }}
              initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.14 }}
              onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label={`${menuPile.label} deck`}>
              <div className="deck-pile-menu-head">
                <span className="font-display text-lg">{menuPile.label}</span>
                <button type="button" aria-label="Close" onClick={() => setMenu(null)}><X className="h-4 w-4" /></button>
              </div>
              {menuPile.special === 'fun' && (
                <p className="deck-pile-menu-rule"><Coins className="h-3.5 w-3.5 shrink-0" />Drawing costs {FUN_DRAW_COST} gold (you have {user.gold_count}). Finishing a Fun card pays nothing. Decks merged in follow these rules.</p>
              )}
              <ul>
                {menuPile.contexts.map((c, i) => {
                  const S = suitFor(c);
                  const lockedFun = menuPile.special === 'fun' && c.toLowerCase() === 'fun';
                  const canSplit = !lockedFun && (menuPile.special === 'fun' || menuPile.contexts.length > 1);
                  return (
                    <li key={c} style={suitStyle(c)}>
                      <S.icon className="h-4 w-4 deck-pile-menu-suit" />
                      <span className="flex-1 truncate">{c}{i === 0 && menuPile.contexts.length > 1 && menuPile.special !== 'fun' ? <small> · main</small> : null}</span>
                      <small className="opacity-60">{counts.get(c.toLowerCase()) ?? 0}</small>
                      {canSplit && <button type="button" onClick={() => split(c)} title={`Give ${c} its own deck again`}><Split className="h-3.5 w-3.5" />Split out</button>}
                    </li>
                  );
                })}
              </ul>
              <p className="deck-pile-menu-hint">{touch ? 'Press and hold a deck, then drop it on another to merge.' : 'Hold a deck, then drop it on another to merge them.'}</p>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Trays. On a phone they slide in from the edges only while a card is lifted (or one is flying in). */}
      <AnimatePresence>
        {(!compact || drag || ghosts.some((g) => g.kind !== 'return')) && (
          <motion.div key="done" ref={doneRef} className={`deck-tray deck-tray--done ${compact ? 'is-edge' : ''} ${over?.type === 'done' ? 'is-hot' : ''}`}
            style={compact ? { left: 0, top: G.top + 178, bottom: G.hand + 24 } : { right: 22, top: G.top + 6 }}
            initial={compact && !reduced ? { x: -130, opacity: 0 } : false} animate={{ x: 0, opacity: 1, scale: over?.type === 'done' ? 1.05 : 1 }} exit={compact && !reduced ? { x: -130, opacity: 0 } : undefined}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}>
            <Check className="h-7 w-7" /><span className="font-display">Done</span>
            <small>{compact ? 'drop to finish' : 'drop to complete'}</small>
            <AnimatePresence>{trayFlash?.which === 'done' && <motion.i key={trayFlash.key} className="deck-tray-stamp" initial={{ opacity: 0.9, scale: 0.4 }} animate={{ opacity: 0, scale: 1.6 }} transition={{ duration: 0.7 }} />}</AnimatePresence>
          </motion.div>
        )}
        {(!compact || drag || ghosts.some((g) => g.kind !== 'return')) && (
          <motion.div key="discard" ref={discardRef} className={`deck-tray deck-tray--discard ${compact ? 'is-edge' : ''} ${over?.type === 'archive' ? 'is-hot' : ''}`}
            style={compact ? { right: 0, top: G.top + 178, bottom: G.hand + 24 } : { right: 22, top: G.top + 186 }}
            initial={compact && !reduced ? { x: 130, opacity: 0 } : false} animate={{ x: 0, opacity: 1, scale: over?.type === 'archive' ? 1.05 : 1 }} exit={compact && !reduced ? { x: 130, opacity: 0 } : undefined}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}>
            <Archive className="h-6 w-6" /><span className="font-display">Discard</span>
            <small>{compact ? 'archive' : 'archive (undoable)'}</small>
            <AnimatePresence>{trayFlash?.which === 'archive' && <motion.i key={trayFlash.key} className="deck-tray-stamp" initial={{ opacity: 0.9, scale: 0.4 }} animate={{ opacity: 0, scale: 1.6 }} transition={{ duration: 0.7 }} />}</AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hand rail */}
      <div className={`deck-hand-zone ${over?.type === 'hand' ? 'is-hot' : ''}`} style={{ left: G.left, right: G.right, height: G.hand }}>
        {hand.length === 0 && <span className="font-display">{touch ? 'Your hand · tap a deck to draw, drag to pull a card out' : 'Your hand · click a deck (D) · drag a card out onto the table'}</span>}
      </div>

      {/* Free cards: table then hand */}
      {tableIds.map((id) => renderFree(id, { ...clampSpot(ts.table[id].x, ts.table[id].y), r: ts.table[id].r }, tableZ(id), false))}
      {hand.map((id, i) => renderFree(id, handPos(i, hand.length), i, true))}

      {/* Flying ghosts (completed / archived / returned cards) */}
      {ghosts.map((g) => (
        <motion.div key={g.key} className="deck-free deck-ghost" style={{ zIndex: 4000 }}
          initial={{ x: g.from.x - CARD_W / 2, y: g.from.y - CARD_H / 2, rotate: g.from.r, scale: 1, opacity: 1 }}
          animate={{ x: g.to.x - CARD_W / 2, y: g.to.y - CARD_H / 2, rotate: g.kind === 'archive' ? 32 : g.kind === 'done' ? -6 : 0, scale: g.kind === 'return' ? G.pile : 0.5, opacity: [1, 1, 0] }}
          transition={{ duration: g.kind === 'return' ? 0.38 : 0.55, ease: [0.2, 0.8, 0.2, 1] }}
          onAnimationComplete={() => setGhosts((gs) => gs.filter((x) => x.key !== g.key))}>
          <PlayingCard card={g.card} faceUp={g.kind !== 'return'} />
        </motion.div>
      ))}

      {/* The whole pile, picked up (press and hold) */}
      {pileLift && liftPile && (
        <div className="deck-pile-carry" style={{ left: pileLift.x, top: pileLift.y, zIndex: 5200, ...suitStyle(liftPile.special === 'fun' ? 'Fun' : liftPile.contexts[0]) }}>
          {Array.from({ length: Math.max(1, Math.min(5, piles[liftPile.id]?.length ?? 1)) }).map((_, i, arr) => (
            <div key={i} className="deck-pile-layer" style={{ transform: `translate(${-(arr.length - 1 - i) * 2}px, ${(arr.length - 1 - i) * 3}px)` }}>
              <div style={{ width: CARD_W, height: CARD_H, transform: `scale(${G.pile})`, transformOrigin: 'top left' }}>
                <CardBack deck={liftPile.special === 'fun' ? 'Fun' : liftPile.contexts[0]} />
              </div>
            </div>
          ))}
          <span className="deck-pile-carry-tag font-display">
            {pileLift.over ? `Merge into ${pileById.get(pileLift.over)?.label}` : `${liftPile.label} · drop on a deck to merge`}
          </span>
        </div>
      )}

      {/* Selected card toolbar */}
      {selCard && selPos && !drag && (
        <div className="deck-card-tools" style={{
          // In the hand the selected card rises 34px (CSS), so the tools sit above it; on the table they
          // go below the card unless that would run off the felt. Clamped so they never leave the screen.
          left: Math.min(Math.max(selPos.x, Math.min(180, size.w / 2 - 8) + 8), size.w - Math.min(180, size.w / 2 - 8) - 8),
          top: selInHand ? selPos.y - CARD_H / 2 - 34 - (compact ? 62 : 54)
            : selPos.y + CARD_H / 2 + toolsH + 10 > size.h ? Math.max(4, selPos.y - CARD_H / 2 - toolsH - 8) : selPos.y + CARD_H / 2 + 10,
          zIndex: 6000,
        }}
          onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => complete(selCard, selPos)} title="Done"><Check className="h-4 w-4" />{selCard.repeatable ? '+1' : 'Done'}</button>
          {!selInHand && <button type="button" onClick={() => flipCard(selCard.id)} title="Flip (F)" aria-label="Flip card"><FlipHorizontal2 className="h-4 w-4" />{touch ? 'Flip' : null}</button>}
          {selCard.kind === 'todo' && <button type="button" onClick={() => archive(selCard, selPos)} title="Archive"><Archive className="h-4 w-4" /></button>}
          <button type="button" onClick={() => returnToDeck(selCard, selPos)} title="Back to its deck"><Undo2 className="h-4 w-4" /></button>
          {selCard.url && !selDown && <a href={selCard.url} target="_blank" rel="noopener noreferrer" title="Open link"><ExternalLink className="h-4 w-4" /></a>}
          {selCard.kind === 'todo' && selCard.todo && !selDown && (
            <span className="deck-edit-btn"><EditTodoModal todo={selCard.todo} onSave={(u) => updateTodo(selCard.id, u)} /></span>
          )}
          {selCard.description && !selDown && <p className="deck-card-tools-desc">{selCard.description}</p>}
        </div>
      )}

      {/* Dice: real 3D bodies */}
      <Dice ref={diceRef} initial={initialDice} size={{ w: size.w, h: size.h, top: G.top - 8 }} reduced={reduced} onSettle={onSettle}
        onThrow={(k) => setRollChip((c) => (c?.kind === k ? null : c))} />
      <AnimatePresence>
        {rollChip && (
          <motion.div key={rollChip.key} className={`deck-roll-chip font-display ${rollChip.drawFrom ? 'has-action' : ''}`} style={{ left: Math.min(Math.max(rollChip.x, 90), size.w - 90), top: Math.max(8, rollChip.y - 66), zIndex: 4600 }}
            initial={{ opacity: 0, y: 8, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onPointerDown={(e) => e.stopPropagation()}
            onAnimationComplete={() => { const k = rollChip.key; setTimeout(() => setRollChip((c) => (c?.key === k ? null : c)), rollChip.drawFrom ? 6000 : 2600); }}>
            {rollChip.kind.toUpperCase()} <b>{rollChip.value}</b>{rollChip.note ? <small> · {rollChip.note}</small> : null}
            {rollChip.drawFrom && (() => {
              const df = rollChip.drawFrom;
              const card = piles[df.pile]?.[df.idx];
              return card ? (
                <button type="button" onClick={() => { setRollChip(null); if (dealToHand(card)) toast({ title: `Rolled ${rollChip.value}`, description: `"${card.title}"` }); }}>
                  Draw card {df.idx + 1}
                </button>
              ) : null;
            })()}
          </motion.div>
        )}
      </AnimatePresence>

      {!compact && !touch && (
        <div className="deck-legend" style={{ left: 22, bottom: 14 }}>
          <Layers className="h-3.5 w-3.5" /> D draw · drag a card out · F flip · hold a deck to merge · R roll · / search · N new · L list
        </div>
      )}
    </div>
  );
});
