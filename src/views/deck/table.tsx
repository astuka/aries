// The felt card table: deck piles, free cards you can pick up and drop anywhere, a fanned hand,
// Done / Discard trays, a blank-card stack and two dice. Layout persists in localStorage.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Check, Archive, Shuffle, Dices, Undo2, ExternalLink, PenLine, Layers } from 'lucide-react';
import { useTodos } from '@/hooks/use-todos';
import { useTodoActions } from '@/hooks/use-todo-actions';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useUser } from '@/hooks/use-user';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { EditTodoModal } from '@/components/todos/shared';
import {
  CARD_W, CARD_H, PILE_SCALE, GENERAL, HABITS, loadTable, saveTable, pileOrder, shuffled, suitFor,
  type Deck, type DeckCard, type TableState, type Spot,
} from './model';
import { PlayingCard, CardBack, suitStyle } from './playing-card';
import { useDice, makeDie, DieGlyph, DIE_SIZE, type DieKind, type DieState } from './dice';

export type TableHandle = {
  draw: (deck?: string) => void;
  rollAll: () => void;
  pull: (cardId: string) => void;
  randomFrom: (deck: string) => void;
  focusDeck: () => string | undefined;
};

type Zone = { type: 'done' } | { type: 'archive' } | { type: 'deck'; name: string } | { type: 'hand' } | null;
type Drag = { id: string; x: number; y: number; tilt: number; over: Zone };
type Ghost = { key: number; card: DeckCard; from: { x: number; y: number; r: number }; to: { x: number; y: number }; kind: 'done' | 'archive' | 'return' };

const SPRING = { type: 'spring' as const, stiffness: 420, damping: 30, mass: 0.8 };
const LEFT_COL = 176;
const RIGHT_COL = 214;
const TOP = 64;
const HAND_H = 150;

function sameZone(a: Zone, b: Zone) {
  if (!a || !b) return a === b;
  return a.type === b.type && (a.type !== 'deck' || (b.type === 'deck' && a.name === b.name));
}

export const Table = forwardRef<TableHandle, {
  decks: Deck[];
  storageKey: string;
  ready: boolean;
  highlight: Set<string> | null;
  onAddCard: () => void;
}>(function Table({ decks, storageKey, ready, highlight, onAddCard }, ref) {
  const { updateTodo, archiveTodo, unarchiveTodo } = useTodos();
  const { handleCheckChange, playRepeatable, unplayRepeatable } = useTodoActions();
  const { toggleNodeCheck } = useSkillTree();
  const { contexts } = useUser();
  const { toast } = useToast();
  const reduced = !!useReducedMotion();

  const tableRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const discardRef = useRef<HTMLDivElement>(null);
  const pileRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [size, setSize] = useState({ w: 1200, h: 800 });
  const bounds = useRef(size);
  bounds.current = size;

  const [ts, setTs] = useState<TableState>(() => loadTable(storageKey));
  useEffect(() => { const t = setTimeout(() => saveTable(storageKey, ts), 250); return () => clearTimeout(t); }, [ts, storageKey]);

  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [shuffling, setShuffling] = useState<string | null>(null);
  const [flourish, setFlourish] = useState<Record<string, { n: number; key: number }>>({});
  const [trayFlash, setTrayFlash] = useState<{ which: 'done' | 'archive'; key: number } | null>(null);
  const [rollChip, setRollChip] = useState<{ kind: DieKind; value: number; x: number; y: number; key: number; note?: string } | null>(null);
  const spawn = useRef(new Map<string, { x: number; y: number }>());
  const ghostKey = useRef(0);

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
    decks.forEach((d) => d.cards.forEach((c) => m.set(c.id, c)));
    return m;
  }, [decks]);
  const hand = useMemo(() => ts.hand.filter((id) => allCards.has(id)), [ts.hand, allCards]);
  const tableIds = useMemo(() => Object.keys(ts.table).filter((id) => allCards.has(id) && !hand.includes(id)), [ts.table, allCards, hand]);
  const outIds = useMemo(() => new Set([...hand, ...tableIds]), [hand, tableIds]);
  const piles = useMemo(() => {
    const m: Record<string, DeckCard[]> = {};
    decks.forEach((d) => { m[d.name] = pileOrder(d, ts.order[d.name], outIds); });
    return m;
  }, [decks, ts.order, outIds]);
  const latest = useRef({ piles, allCards, decks, hand });
  latest.current = { piles, allCards, decks, hand };

  // Forget cards that no longer exist (completed/archived/dated elsewhere) once data has loaded.
  useEffect(() => {
    if (!ready) return;
    const hasHabits = decks.some((d) => d.name === HABITS);
    const keep = (id: string) => allCards.has(id) || (id.startsWith('habit:') && !hasHabits);
    const staleHand = ts.hand.some((id) => !keep(id));
    const staleTable = Object.keys(ts.table).some((id) => !keep(id));
    if (staleHand || staleTable) {
      setTs((s) => ({ ...s, hand: s.hand.filter(keep), table: Object.fromEntries(Object.entries(s.table).filter(([id]) => keep(id))) }));
    }
  }, [ready, allCards, decks, ts.hand, ts.table]);

  const handPos = useCallback((i: number, n: number) => {
    const { w, h } = bounds.current;
    const avail = Math.max(200, w - LEFT_COL - RIGHT_COL - CARD_W);
    const spacing = n > 1 ? Math.min(96, avail / (n - 1)) : 0;
    const off = i - (n - 1) / 2;
    return { x: w / 2 + off * spacing, y: h - CARD_H / 2 + 8 + off * off * 1.6, r: off * Math.min(5, 30 / n) };
  }, []);

  const clampSpot = useCallback((x: number, y: number) => {
    const { w, h } = bounds.current;
    return { x: Math.min(Math.max(x, CARD_W / 2 + 6), w - CARD_W / 2 - 6), y: Math.min(Math.max(y, CARD_H / 2 + 6), h - CARD_H / 2 - 6) };
  }, []);

  const local = useCallback((r: DOMRect) => {
    const t = tableRef.current!.getBoundingClientRect();
    return { x: r.left - t.left + r.width / 2, y: r.top - t.top + r.height / 2, w: r.width, h: r.height };
  }, []);
  const pileCenter = useCallback((deck: string) => {
    const el = pileRefs.current[deck];
    if (!el) return { x: bounds.current.w / 2, y: TOP + 80 };
    return local(el.getBoundingClientRect());
  }, [local]);

  const zoneAt = useCallback((cx: number, cy: number): Zone => {
    const inside = (el: Element | null | undefined, pad = 0) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad;
    };
    if (inside(doneRef.current, 8)) return { type: 'done' };
    if (inside(discardRef.current, 8)) return { type: 'archive' };
    for (const d of latest.current.decks) if (inside(pileRefs.current[d.name], 6)) return { type: 'deck', name: d.name };
    const t = tableRef.current?.getBoundingClientRect();
    if (t && cy > t.bottom - HAND_H && cx > t.left + LEFT_COL && cx < t.right - RIGHT_COL) return { type: 'hand' };
    return null;
  }, []);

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

  const flip = (id: string) => {
    setFresh((f) => new Set(f).add(id));
    setTimeout(() => setFresh((f) => { const n = new Set(f); n.delete(id); return n; }), reduced ? 0 : 60);
  };

  /** Deal a specific card from its pile into the hand (flip animation from the pile). */
  const dealToHand = useCallback((card: DeckCard) => {
    const from = pileCenter(card.deck);
    spawn.current.set(card.id, { x: from.x, y: from.y });
    setTimeout(() => spawn.current.delete(card.id), 1500);
    flip(card.id);
    setTs((s) => ({ ...withoutOut(s, card.id), hand: [...s.hand.filter((h) => h !== card.id), card.id], activeDeck: card.deck }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pileCenter]);

  const draw = useCallback((deck?: string) => {
    const name = deck ?? ts.activeDeck ?? latest.current.decks.find((d) => latest.current.piles[d.name]?.length)?.name;
    if (!name) return;
    const top = latest.current.piles[name]?.[0];
    if (!top) {
      toast({ title: `${name} is empty`, description: 'Every card from this deck is already out on the table.' });
      return;
    }
    dealToHand(top);
  }, [ts.activeDeck, dealToHand, toast]);

  const shuffleDeck = (deck: string) => {
    const ids = shuffled((latest.current.piles[deck] ?? []).map((c) => c.id));
    setTs((s) => ({ ...s, order: { ...s.order, [deck]: ids }, activeDeck: deck }));
    setShuffling(deck);
    setTimeout(() => setShuffling(null), reduced ? 0 : 750);
  };

  // ---------- dice ----------
  const pendingRandom = useRef<{ kind: DieKind; deck: string } | null>(null);
  const randomDraw = useCallback((deck: string, d: DieState) => {
    const pile = latest.current.piles[deck] ?? [];
    if (!pile.length) {
      setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now(), note: `${deck} is empty` });
      return;
    }
    const idx = (d.value - 1) % pile.length;
    const card = pile[idx];
    setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now(), note: `card ${idx + 1} of ${pile.length}` });
    toast({ title: `Rolled ${d.value} on ${deck}`, description: `Fate picks: "${card.title}".` });
    dealToHand(card);
  }, [dealToHand, toast]);

  const onSettle = useCallback((d: DieState) => {
    setTs((s) => ({ ...s, dice: { ...s.dice, [d.kind]: { x: d.x, y: d.y, value: d.value } } }));
    const p = pendingRandom.current;
    if (p && p.kind === d.kind) {
      pendingRandom.current = null;
      randomDraw(p.deck, d);
      return;
    }
    // A die that lands on a deck draws a random card from it.
    const t = tableRef.current?.getBoundingClientRect();
    if (t) {
      const z = zoneAt(t.left + d.x, t.top + d.y);
      if (z?.type === 'deck') { randomDraw(z.name, d); return; }
    }
    setRollChip({ kind: d.kind, value: d.value, x: d.x, y: d.y, key: Date.now() });
  }, [randomDraw, zoneAt]);

  const initialDice = useMemo(() => {
    const d6 = ts.dice.d6, d20 = ts.dice.d20;
    return [
      makeDie('d6', d6?.x ?? 70, d6?.y ?? 360, d6?.value),
      makeDie('d20', d20?.x ?? 128, d20?.y ?? 430, d20?.value),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { dice, throwDie, roll, place } = useDice(initialDice, bounds, onSettle, reduced);

  // Keep dice on the felt after a resize.
  useEffect(() => {
    dice.forEach((d) => {
      const r = DIE_SIZE[d.kind] / 2;
      if (!d.rolling && (d.x > size.w - r || d.y > size.h - r)) place(d.kind, Math.min(d.x, size.w - r - 4), Math.min(d.y, size.h - r - 4));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  const randomFrom = useCallback((deck: string) => {
    const d = dice.find((x) => x.kind === 'd20');
    if (!d) return;
    const c = pileCenter(deck);
    pendingRandom.current = { kind: 'd20', deck };
    // Aim roughly at the deck (lands just below it): ~0.5s airborne, then the felt stops it (v / drag).
    const dx = c.x - d.x, dy = c.y + 150 - d.y;
    throwDie('d20', dx * 1.05, dy * 1.05);
  }, [dice, pileCenter, throwDie]);

  // ---------- actions on cards ----------
  const returnToDeck = useCallback((card: DeckCard, from: { x: number; y: number; r: number }, where: 'top' | 'bottom' = 'top') => {
    addGhost(card, from, pileCenter(card.deck), 'return');
    setTs((s) => {
      const base = withoutOut(s, card.id);
      const cur = (base.order[card.deck] ?? latest.current.piles[card.deck]?.map((c) => c.id) ?? []).filter((i) => i !== card.id);
      return { ...base, order: { ...base.order, [card.deck]: where === 'top' ? [card.id, ...cur] : [...cur, card.id] } };
    });
    if (selected === card.id) setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pileCenter, selected]);

  const bump = (deck: string, n: number) => setFlourish((f) => ({ ...f, [deck]: { n, key: Date.now() } }));
  const flashTray = (which: 'done' | 'archive') => setTrayFlash({ which, key: Date.now() });

  const complete = useCallback((card: DeckCard, from: { x: number; y: number; r: number }) => {
    const tray = doneRef.current ? local(doneRef.current.getBoundingClientRect()) : { x: bounds.current.w - 100, y: 140 };
    setSelected(null);
    flashTray('done');
    if (card.kind === 'habit' && card.nodeId) {
      addGhost(card, from, tray, 'done');
      toggleNodeCheck(card.nodeId);
      setTs((s) => withoutOut(s, card.id));
      bump(HABITS, card.times + 1);
      toast({ title: `Habit: ${card.title}`, description: `Checked on the skill tree (${card.times + 1}× this round).` });
      return;
    }
    const todo = card.todo!;
    if (card.repeatable) {
      addGhost(card, from, tray, 'done');
      const prevAt = todo.completedAt ?? null;
      const gold = playRepeatable(todo, { quiet: true });
      const times = (todo.timesCompleted ?? 0) + 1;
      // Back into its deck (at the bottom, so the next draw is something else) with a little +1.
      setTs((s) => {
        const base = withoutOut(s, card.id);
        const cur = (base.order[card.deck] ?? latest.current.piles[card.deck]?.map((c) => c.id) ?? []).filter((i) => i !== card.id);
        return { ...base, order: { ...base.order, [card.deck]: [...cur, card.id] } };
      });
      setTimeout(() => bump(card.deck, times), reduced ? 0 : 450);
      toast({
        title: `+1 ${card.title}`,
        description: `Played ${times} time${times === 1 ? '' : 's'}${gold ? ` · +${gold} gold` : ''}. Back in the ${card.deck} deck.`,
        action: <ToastAction altText="Undo" onClick={() => unplayRepeatable({ ...todo, timesCompleted: times }, prevAt, gold)}>Undo</ToastAction>,
      });
      return;
    }
    addGhost(card, from, tray, 'done');
    handleCheckChange(todo);
    setTs((s) => withoutOut(s, card.id));
    toast({
      title: `Done: ${card.title}`,
      description: todo.difficulty ? 'Quest complete, gold paid.' : 'Completed (no difficulty set, so no gold).',
      action: <ToastAction altText="Undo" onClick={() => handleCheckChange({ ...todo, completed: true, completedAt: new Date().toISOString() })}>Undo</ToastAction>,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, toggleNodeCheck, playRepeatable, unplayRepeatable, handleCheckChange, toast, reduced]);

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

  const moveToDeck = useCallback((card: DeckCard, deck: string, from: { x: number; y: number; r: number }) => {
    if (card.kind !== 'todo' || deck === HABITS) {
      toast({ title: card.kind === 'habit' ? 'Habits stay in the Habits deck' : 'The Habits deck holds skill-tree habits only' });
      return false;
    }
    const ctx = deck === GENERAL ? null : deck;
    const ctxId = ctx ? contexts.find((c) => c.name.toLowerCase() === ctx.toLowerCase())?.id ?? null : null;
    addGhost({ ...card, deck }, from, pileCenter(deck), 'return');
    updateTodo(card.id, { context: ctx, contextId: ctxId });
    setTs((s) => {
      const base = withoutOut(s, card.id);
      const cur = (base.order[deck] ?? []).filter((i) => i !== card.id);
      return { ...base, order: { ...base.order, [deck]: [card.id, ...cur] } };
    });
    toast({ title: `Moved to ${deck}`, description: `"${card.title}" now belongs to the ${deck} deck.` });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contexts, pileCenter, updateTodo, toast]);

  const pull = useCallback((id: string) => {
    const card = latest.current.allCards.get(id);
    if (!card) return;
    if (latest.current.hand.includes(id) || ts.table[id]) { setSelected(id); return; }
    dealToHand(card);
    setSelected(id);
  }, [dealToHand, ts.table]);

  useImperativeHandle(ref, () => ({
    draw,
    pull,
    randomFrom,
    rollAll: () => { roll('d6'); setTimeout(() => roll('d20'), 90); },
    focusDeck: () => ts.activeDeck,
  }), [draw, pull, randomFrom, roll, ts.activeDeck]);

  // ---------- pointer: cards ----------
  const dragRef = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean; lx: number; lt: number; vx: number } | null>(null);

  const onCardDown = (e: RPointerEvent<HTMLDivElement>, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = currentPos(id);
    dragRef.current = { id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, moved: false, lx: e.clientX, lt: performance.now(), vx: 0 };
  };
  const onCardMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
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
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (!d) return;
    const card = allCards.get(d.id);
    if (!card) { setDrag(null); return; }
    if (!d.moved) {
      setDrag(null);
      setSelected((s) => (s === d.id ? null : d.id));
      return;
    }
    const pos = { x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy), r: drag?.tilt ?? 0 };
    const zone = zoneAt(e.clientX, e.clientY);
    setDrag(null);
    if (zone?.type === 'done') { complete(card, pos); return; }
    if (zone?.type === 'archive') { archive(card, pos); return; }
    if (zone?.type === 'deck') {
      if (zone.name === card.deck) returnToDeck(card, pos);
      else moveToDeck(card, zone.name, pos);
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
      const spot: Spot = { x: c.x, y: c.y, z: nextZ(s), r: Math.round((Math.random() - 0.5) * 8) };
      return { ...s, hand: s.hand.filter((h) => h !== d.id), table: { ...s.table, [d.id]: spot } };
    });
  };

  // ---------- pointer: dice ----------
  const dieDrag = useRef<{ kind: DieKind; sx: number; sy: number; ox: number; oy: number; moved: boolean; hist: { x: number; y: number; t: number }[] } | null>(null);
  const onDieDown = (e: RPointerEvent<HTMLDivElement>, d: DieState) => {
    if (e.button !== 0 || d.rolling) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dieDrag.current = { kind: d.kind, sx: e.clientX, sy: e.clientY, ox: d.x, oy: d.y, moved: false, hist: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
  };
  const onDieMove = (e: RPointerEvent<HTMLDivElement>) => {
    const g = dieDrag.current;
    if (!g) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    const now = performance.now();
    g.hist.push({ x: e.clientX, y: e.clientY, t: now });
    while (g.hist.length > 2 && now - g.hist[0].t > 90) g.hist.shift();
    const r = DIE_SIZE[g.kind] / 2;
    place(g.kind, Math.min(Math.max(g.ox + dx, r), size.w - r), Math.min(Math.max(g.oy + dy, r), size.h - r), 22);
  };
  const onDieUp = (e: RPointerEvent<HTMLDivElement>) => {
    const g = dieDrag.current;
    dieDrag.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (!g) return;
    if (!g.moved) { roll(g.kind); return; }
    const a = g.hist[0], b = g.hist[g.hist.length - 1];
    const dt = Math.max(16, b.t - a.t) / 1000;
    const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
    if (Math.hypot(vx, vy) < 160) {
      const d = dice.find((x) => x.kind === g.kind)!;
      place(g.kind, d.x, d.y, 0);
      setTs((s) => ({ ...s, dice: { ...s.dice, [g.kind]: { x: d.x, y: d.y, value: d.value } } }));
      return;
    }
    throwDie(g.kind, vx, vy);
  };

  // ---------- render ----------
  const over = drag?.over ?? null;
  const tableZ = (id: string) => ts.table[id]?.z ?? 1;
  const isHi = (id: string) => !!highlight && highlight.has(id);
  const selCard = selected ? allCards.get(selected) : undefined;
  const selPos = selected && outIds.has(selected) ? currentPos(selected) : null;
  const selInHand = selected ? hand.includes(selected) : false;

  const renderFree = (id: string, target: { x: number; y: number; r: number }, z: number, inHand: boolean) => {
    const card = allCards.get(id)!;
    const dragging = drag?.id === id;
    const x = dragging ? drag!.x : target.x;
    const y = dragging ? drag!.y : target.y;
    const s0 = spawn.current.get(id);
    return (
      <motion.div
        key={id}
        data-card-id={id}
        className={`deck-free ${dragging ? 'is-lifted' : ''} ${inHand ? 'in-hand' : ''} ${selected === id ? 'is-selected' : ''} ${isHi(id) ? 'is-hit' : ''}`}
        style={{ zIndex: dragging ? 5000 : inHand ? 2000 + z : 100 + z, touchAction: 'none' }}
        initial={s0 ? { x: s0.x - CARD_W / 2, y: s0.y - CARD_H / 2, rotate: 0, scale: PILE_SCALE } : false}
        animate={{ x: x - CARD_W / 2, y: y - CARD_H / 2, rotate: dragging ? drag!.tilt : target.r, scale: dragging ? 1.08 : 1 }}
        transition={dragging || reduced ? { duration: 0 } : SPRING}
        onPointerDown={(e) => onCardDown(e, id)}
        onPointerMove={onCardMove}
        onPointerUp={onCardUp}
        onPointerCancel={onCardUp}
        onDoubleClick={() => card.url && window.open(card.url, '_blank', 'noopener')}
      >
        <PlayingCard card={card} faceUp={!fresh.has(id)} />
      </motion.div>
    );
  };

  return (
    <div ref={tableRef} className="deck-felt absolute inset-0 overflow-clip select-none"
      onPointerDown={() => setSelected(null)}>
      {/* Blank cards: write a new one */}
      <button type="button" className="deck-blank-stack tactile" style={{ left: 24, top: TOP + 6 }} onClick={onAddCard}
        onPointerDown={(e) => e.stopPropagation()} title="Write a new card (N)">
        <span className="deck-blank-card" /><span className="deck-blank-card" /><span className="deck-blank-card deck-blank-top">
          <PenLine className="h-5 w-5" /><span className="font-display text-sm">Write a card</span>
        </span>
      </button>

      {/* Deck piles */}
      <div className="absolute flex flex-wrap content-start gap-x-5 gap-y-9" style={{ left: LEFT_COL + 10, right: RIGHT_COL + 10, top: TOP }}>
        {decks.map((d) => {
          const pile = piles[d.name] ?? [];
          const suit = suitFor(d.name);
          const hot = over?.type === 'deck' && over.name === d.name;
          const hits = highlight ? pile.filter((c) => highlight.has(c.id)).length : 0;
          const fl = flourish[d.name];
          return (
            <div key={d.name} className="deck-pile-wrap" style={suitStyle(d.name)}>
              <div
                ref={(el) => { pileRefs.current[d.name] = el; }}
                data-deck={d.name}
                role="button"
                tabIndex={0}
                aria-label={`${d.name} deck, ${pile.length} cards. Click to draw.`}
                className={`deck-pile ${hot ? 'is-hot' : ''} ${pile.length ? '' : 'is-empty'} ${shuffling === d.name ? 'is-shuffling' : ''} ${ts.activeDeck === d.name ? 'is-active' : ''} ${hits ? 'is-hit' : ''}`}
                style={{ width: CARD_W * PILE_SCALE, height: CARD_H * PILE_SCALE }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => draw(d.name)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); draw(d.name); } }}
              >
                {pile.length === 0 ? (
                  <span className="deck-pile-empty"><suit.icon className="h-6 w-6" /></span>
                ) : (
                  Array.from({ length: Math.min(pile.length, 5) }).map((_, i, arr) => (
                    <div key={i} className="deck-pile-layer" style={{ transform: `translate(${-(arr.length - 1 - i) * 1.5}px, ${(arr.length - 1 - i) * 2}px)`, ['--i' as string]: i } as React.CSSProperties}>
                      <div style={{ width: CARD_W, height: CARD_H, transform: `scale(${PILE_SCALE})`, transformOrigin: 'top left' }}>
                        <CardBack deck={d.name} />
                      </div>
                    </div>
                  ))
                )}
                {hits > 0 && <span className="deck-pile-hits">{hits}</span>}
                <AnimatePresence>
                  {fl && (
                    <motion.span key={fl.key} className="deck-flourish font-display"
                      initial={{ opacity: 0, y: 6, scale: 0.6 }} animate={{ opacity: [0, 1, 1, 0], y: -46, scale: 1.15 }}
                      transition={{ duration: 1.4, times: [0, 0.15, 0.7, 1] }}
                      onAnimationComplete={() => setFlourish((f) => { const { [d.name]: _x, ...rest } = f; return rest; })}>
                      +1 <small>{fl.n}×</small>
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              <div className="deck-pile-label">
                <span className="font-display">{d.name}</span><span className="deck-pile-count">{pile.length}</span>
              </div>
              <div className="deck-pile-tools" onPointerDown={(e) => e.stopPropagation()}>
                <button type="button" title={`Shuffle ${d.name}`} aria-label={`Shuffle ${d.name}`} onClick={() => shuffleDeck(d.name)} disabled={pile.length < 2}><Shuffle className="h-3.5 w-3.5" /></button>
                <button type="button" title={`Roll the D20 for a random ${d.name} card`} aria-label={`Random ${d.name} card`} onClick={() => randomFrom(d.name)} disabled={!pile.length}><Dices className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          );
        })}
        {ready && decks.length === 0 && (
          <div className="deck-empty-note paper">
            <p className="font-display text-lg">The table is clear.</p>
            <p className="text-sm">Undated tasks become cards here. Write one on a blank card.</p>
          </div>
        )}
      </div>

      {/* Trays */}
      <div ref={doneRef} className={`deck-tray deck-tray--done ${over?.type === 'done' ? 'is-hot' : ''}`} style={{ right: 22, top: TOP + 6 }}>
        <Check className="h-7 w-7" /><span className="font-display">Done</span>
        <small>drop to complete</small>
        <AnimatePresence>{trayFlash?.which === 'done' && <motion.i key={trayFlash.key} className="deck-tray-stamp" initial={{ opacity: 0.9, scale: 0.4 }} animate={{ opacity: 0, scale: 1.6 }} transition={{ duration: 0.7 }} />}</AnimatePresence>
      </div>
      <div ref={discardRef} className={`deck-tray deck-tray--discard ${over?.type === 'archive' ? 'is-hot' : ''}`} style={{ right: 22, top: TOP + 186 }}>
        <Archive className="h-6 w-6" /><span className="font-display">Discard</span>
        <small>archive (undoable)</small>
        <AnimatePresence>{trayFlash?.which === 'archive' && <motion.i key={trayFlash.key} className="deck-tray-stamp" initial={{ opacity: 0.9, scale: 0.4 }} animate={{ opacity: 0, scale: 1.6 }} transition={{ duration: 0.7 }} />}</AnimatePresence>
      </div>

      {/* Hand rail */}
      <div className={`deck-hand-zone ${over?.type === 'hand' ? 'is-hot' : ''}`} style={{ left: LEFT_COL, right: RIGHT_COL, height: HAND_H }}>
        {hand.length === 0 && <span className="font-display">Your hand · click a deck or press D to draw</span>}
      </div>

      {/* Free cards: table then hand */}
      {tableIds.map((id) => renderFree(id, { ...clampSpot(ts.table[id].x, ts.table[id].y), r: ts.table[id].r }, tableZ(id), false))}
      {hand.map((id, i) => renderFree(id, handPos(i, hand.length), i, true))}

      {/* Flying ghosts (completed / archived / returned cards) */}
      {ghosts.map((g) => (
        <motion.div key={g.key} className="deck-free deck-ghost" style={{ zIndex: 4000 }}
          initial={{ x: g.from.x - CARD_W / 2, y: g.from.y - CARD_H / 2, rotate: g.from.r, scale: 1, opacity: 1 }}
          animate={{ x: g.to.x - CARD_W / 2, y: g.to.y - CARD_H / 2, rotate: g.kind === 'archive' ? 32 : g.kind === 'done' ? -6 : 0, scale: g.kind === 'return' ? PILE_SCALE : 0.5, opacity: g.kind === 'return' ? [1, 1, 0] : [1, 1, 0] }}
          transition={{ duration: g.kind === 'return' ? 0.38 : 0.55, ease: [0.2, 0.8, 0.2, 1] }}
          onAnimationComplete={() => setGhosts((gs) => gs.filter((x) => x.key !== g.key))}>
          <PlayingCard card={g.card} faceUp={g.kind !== 'return'} />
        </motion.div>
      ))}

      {/* Selected card toolbar */}
      {selCard && selPos && !drag && (
        <div className="deck-card-tools" style={{ left: selPos.x, top: selInHand ? selPos.y - CARD_H / 2 - 54 : selPos.y + CARD_H / 2 + 10, zIndex: 6000 }}
          onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => complete(selCard, selPos)} title="Done"><Check className="h-4 w-4" />{selCard.repeatable ? '+1' : 'Done'}</button>
          {selCard.kind === 'todo' && <button type="button" onClick={() => archive(selCard, selPos)} title="Archive"><Archive className="h-4 w-4" /></button>}
          <button type="button" onClick={() => returnToDeck(selCard, selPos)} title="Back to its deck"><Undo2 className="h-4 w-4" /></button>
          {selCard.url && <a href={selCard.url} target="_blank" rel="noopener noreferrer" title="Open link"><ExternalLink className="h-4 w-4" /></a>}
          {selCard.kind === 'todo' && selCard.todo && (
            <span className="deck-edit-btn"><EditTodoModal todo={selCard.todo} onSave={(u) => updateTodo(selCard.id, u)} /></span>
          )}
          {selCard.description && <p className="deck-card-tools-desc">{selCard.description}</p>}
        </div>
      )}

      {/* Dice */}
      {dice.map((d) => {
        const sz = DIE_SIZE[d.kind];
        const lift = d.z;
        return (
          <div key={d.kind} className={`deck-die deck-die--${d.kind} ${d.rolling ? 'is-rolling' : ''}`}
            style={{ left: d.x - sz / 2, top: d.y - sz / 2, width: sz, height: sz, zIndex: 4500, touchAction: 'none',
              ['--lift' as string]: String(Math.min(1, lift / 120)) } as React.CSSProperties}
            role="button" tabIndex={0} aria-label={`${d.kind.toUpperCase()} showing ${d.shown}. Click to roll, or drag and throw.`}
            title={`${d.kind.toUpperCase()} · click to roll, drag and throw (land it on a deck to draw a random card)`}
            onPointerDown={(e) => onDieDown(e, d)} onPointerMove={onDieMove} onPointerUp={onDieUp} onPointerCancel={onDieUp}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); roll(d.kind); } }}>
            <span className="deck-die-shadow" style={{ transform: `translate(${4 + lift * 0.25}px, ${6 + lift * 0.45}px) scale(${1 - Math.min(0.35, lift / 300)})`, opacity: 0.55 - Math.min(0.3, lift / 300) }} />
            <span className="deck-die-body" style={{ transform: `translateY(${-lift * 0.5}px) rotate(${d.angle}deg) scale(${1 + Math.min(0.25, lift / 400)})` }}>
              <DieGlyph kind={d.kind} value={d.shown} />
            </span>
          </div>
        );
      })}
      <AnimatePresence>
        {rollChip && (
          <motion.div key={rollChip.key} className="deck-roll-chip font-display" style={{ left: rollChip.x, top: rollChip.y - 52, zIndex: 4600 }}
            initial={{ opacity: 0, y: 8, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onAnimationComplete={() => { const k = rollChip.key; setTimeout(() => setRollChip((c) => (c?.key === k ? null : c)), 2600); }}>
            {rollChip.kind.toUpperCase()} <b>{rollChip.value}</b>{rollChip.note ? <small> · {rollChip.note}</small> : null}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="deck-legend" style={{ left: 22, bottom: 14 }}>
        <Layers className="h-3.5 w-3.5" /> D draw · R roll · / search · N new · L list
      </div>
    </div>
  );
});
