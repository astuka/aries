// Factory view: the daily-routine floor. Only routines with `onFactory: true` are machines (the Build tray
// adds/removes them; every other routine lives on the Achievements map). Machines sit on a grid, belts give the order,
// levers pick a path for the round (machines only reachable through the unchosen outputs are parked:
// no damage, no decay). "Next round" runs the existing skill-tree reset, which also clears levers.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useIsMobile } from '@/hooks/use-mobile';
import { Hammer, ListChecks, Maximize, ZoomIn, ZoomOut, Play } from 'lucide-react';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useUser } from '@/hooks/use-user';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { isLever, isOnFactory, isPlaced } from '@/lib/node-status';
import type { SkillNode, SkillNodeStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  CELL_H, CELL_W, MACHINE_H, MACHINE_W, autoLayout, cellKey, computeStates, firstFreeCell, hasStoredLayout,
  machineDamage, machineLeft, machineTop, routeBelt, storedFloor, outPort, type Belt, type FloorItem,
} from './layout';
import { Lever, Machine, type PointerTarget } from './machine';
import { BuildTray, Hud, Inspector, MultiInspector, NextRoundButton, RunSheet, type SheetRow } from './panels';
import './factory.css';

type Viewport = { x: number; y: number; scale: number };
type Gesture =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { kind: 'marquee'; sx: number; sy: number; x0: number; y0: number; additive: boolean; base: string[]; moved: boolean }
  | { kind: 'press'; id: string; shift: boolean; sx: number; sy: number }
  | { kind: 'press-out'; id: string; port: string; sx: number; sy: number }   // lever output: pull on release
  | { kind: 'press-belt'; from: string; to: string; port: string | null; sx: number; sy: number } // build: remove on release
  | { kind: 'pinch'; d0: number; mx: number; my: number; vp0: Viewport }       // two fingers: zoom + pan
  | { kind: 'idle' }                                                           // pinch ended, wait for all fingers up
  | { kind: 'drag'; ids: string[]; anchorId: string; sx: number; sy: number }
  | { kind: 'belt'; from: string; port: string | null }
  | { kind: 'place'; place: 'routine' | 'lever'; id: string | null; label: string };

// Safari GestureEvent (trackpad / touch pinch on iPad); not in lib.dom.
type SafariGestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

const MIN_SCALE = 0.3;
const GHOST_LIFT = 36; // px the dragged tray part floats above a finger
const MAX_SCALE = 1.8;

/** Is this screen point over the Build tray (the "Routines off the floor" list)? */
function overTray(x: number, y: number): boolean {
  const r = document.querySelector('[data-testid=factory-tray]')?.getBoundingClientRect();
  return !!r && r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}
const newOutId = () => crypto.randomUUID().slice(0, 8);

export function FactoryView() {
  const {
    nodes, edges, resetCount, isLoading, toggleNodeCheck, mutateNodes, pullLever, addNode,
    leverParkedIds, potentialDamage, manualDailyReset, manualDailyResetNoDamage,
    archiveNode, restoreArchivedNode, archiveNodes, restoreArchivedNodes,
  } = useSkillTree();
  const { toast } = useToast();
  const { user, isLoading: userLoading } = useUser();
  const phone = useIsMobile();
  const coarse = useCoarsePointer();
  const tapSlop = coarse ? 10 : 6;

  const [build, setBuild] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const setSelected = useCallback((id: string | null) => setSelectedIds(id ? [id] : []), []);
  const toggleSelected = useCallback((id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }, []);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [pendingArchiveIds, setPendingArchiveIds] = useState<string[] | null>(null);
  const [vp, setVp] = useState<Viewport>({ x: 60, y: 90, scale: 0.85 });
  const [drag, setDrag] = useState<{ ids: Set<string>; dx: number; dy: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [beltDraft, setBeltDraft] = useState<{ from: string; port: string | null; x: number; y: number } | null>(null);
  const [ghost, setGhost] = useState<{ label: string; lever: boolean; x: number; y: number; touch?: boolean } | null>(null);
  const [panning, setPanning] = useState(false);
  const [spacePan, setSpacePan] = useState(false);
  const spaceRef = useRef(false);
  const [trayHot, setTrayHot] = useState(false); // a dragged machine is over the Build tray

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog]')) return;
      spaceRef.current = true; setSpacePan(true);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') { spaceRef.current = false; setSpacePan(false); } };
    const blur = () => { spaceRef.current = false; setSpacePan(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  const floorRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const vpRef = useRef(vp);
  vpRef.current = vp;

  // ------------------------------------------------------------------ floor model
  const stored = useMemo(() => hasStoredLayout(nodes), [nodes]);
  const floor = useMemo(() => (stored ? storedFloor(nodes) : autoLayout(nodes, edges)), [stored, nodes, edges]);
  const itemById = useMemo(() => new Map(floor.items.map(i => [i.id, i])), [floor]);
  const occupied = useMemo(() => new Map(floor.items.map(i => [cellKey(i.col, i.row), i.id])), [floor]);
  const { machine, beltState } = useMemo(() => computeStates(floor, resetCount, leverParkedIds), [floor, resetCount, leverParkedIds]);

  // Routines that are not machines: everything off the factory (they live on the Achievements map) plus
  // factory members still waiting for a cell. The Build tray lists them so Jacob decides what is on the floor.
  const unplaced = useMemo(
    () => Object.values(nodes)
      .filter(n => n.type === 'routine' && !isLever(n) && (!isOnFactory(n) || (stored && !isPlaced(n))))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [stored, nodes],
  );

  // which lever output parked a machine ("Gym day" path) for its chip
  const leverHint = useMemo(() => {
    const hint = new Map<string, string>();
    for (const it of floor.items) {
      if (!it.lever || !it.node.leverChoice) continue;
      const outs = it.node.leverOutputs ?? [];
      for (const b of floor.belts) {
        if (b.from !== it.id || b.port === it.node.leverChoice) continue;
        const label = outs.find(o => o.id === b.port)?.label ?? '';
        const stack = [b.to];
        const seen = new Set<string>();
        while (stack.length) {
          const id = stack.pop()!;
          if (seen.has(id)) continue;
          seen.add(id);
          if (leverParkedIds.has(id) && !hint.has(id)) hint.set(id, label);
          for (const nb of floor.belts) if (nb.from === id) stack.push(nb.to);
        }
      }
    }
    return hint;
  }, [floor, leverParkedIds]);

  const stats = useMemo(() => {
    let left = 0, done = 0, parked = 0, unpulled = 0;
    for (const it of floor.items) {
      const s = machine.get(it.id);
      if (it.lever) { if (!it.node.leverChoice) unpulled++; continue; }
      if (s === 'done') done++;
      else if (s === 'ready' || s === 'waiting') left++;
      else parked++;
    }
    return { left, done, parked, unpulled };
  }, [floor, machine]);

  // Belt order for the run sheet: topological (Kahn), ties by floor position.
  const sheetRows = useMemo<SheetRow[]>(() => {
    const indeg = new Map(floor.items.map(i => [i.id, 0]));
    for (const b of floor.belts) indeg.set(b.to, (indeg.get(b.to) ?? 0) + 1);
    const pos = (id: string) => { const i = itemById.get(id)!; return i.row * 1000 + i.col; };
    const queue = floor.items.filter(i => !indeg.get(i.id)).map(i => i.id).sort((a, b) => pos(a) - pos(b));
    const out: string[] = [];
    const seen = new Set<string>();
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id); out.push(id);
      const next = floor.belts.filter(b => b.from === id).map(b => b.to);
      for (const t of next) { indeg.set(t, (indeg.get(t) ?? 1) - 1); if (!indeg.get(t)) queue.push(t); }
      queue.sort((a, b) => pos(a) - pos(b));
    }
    for (const it of [...floor.items].sort((a, b) => pos(a.id) - pos(b.id))) if (!seen.has(it.id)) out.push(it.id);
    return out.map(id => {
      const n = itemById.get(id)!.node;
      return { node: n, state: machine.get(id)!, damage: machineDamage(n, resetCount, leverParkedIds) };
    });
  }, [floor, itemById, machine, resetCount, leverParkedIds]);

  // ------------------------------------------------------------------ viewport
  const fitView = useCallback(() => {
    const el = floorRef.current;
    if (!el || floor.items.length === 0) return;
    const maxC = Math.max(...floor.items.map(i => i.col)) + 1;
    const maxR = Math.max(...floor.items.map(i => i.row)) + 1;
    const w = maxC * CELL_W, h = maxR * CELL_H;
    const rect = el.getBoundingClientRect();
    const narrow = rect.width < 640;
    const padTop = narrow ? 70 : 90, pad = narrow ? 14 : 40, padBottom = narrow ? 96 : 60;
    // Never shrink below legible size: big floors start at the top-left and you pan from there.
    const scale = Math.min(1.1, Math.max(narrow ? 0.56 : 0.62, Math.min((rect.width - pad * 2) / w, (rect.height - padTop - pad - padBottom) / h)));
    setVp({ scale, x: Math.max(pad, (rect.width - w * scale) / 2), y: padTop + Math.max(0, (rect.height - padTop - padBottom - h * scale) / 2) });
  }, [floor]);

  const fittedRef = useRef(false);
  useEffect(() => {
    if (!isLoading && !fittedRef.current && floor.items.length > 0) { fittedRef.current = true; fitView(); }
  }, [isLoading, floor.items.length, fitView]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = floorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = cx ?? rect.width / 2, py = cy ?? rect.height / 2;
    setVp(v => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
      const k = scale / v.scale;
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, []);

  useEffect(() => {
    const el = floorRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('[data-tray]')) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      // iPad trackpad: two-finger scroll pans (pinch arrives as Safari gesture events / ctrl+wheel).
      if (!e.ctrlKey && window.matchMedia('(pointer: coarse)').matches) {
        setVp(v => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
        return;
      }
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - rect.left, e.clientY - rect.top);
    };
    // Safari: pinch on a trackpad (and on touch, alongside pointer events) fires gesture* events.
    // Always preventDefault so the PAGE never zooms; only zoom from them when no 2-finger pointer pinch runs.
    let g0: { scale: number; x: number; y: number; px: number; py: number } | null = null;
    const onGestureStart = (ev: Event) => {
      ev.preventDefault();
      const e = ev as SafariGestureEvent;
      const rect = el.getBoundingClientRect();
      const v = vpRef.current;
      g0 = { scale: v.scale, x: v.x, y: v.y, px: (e.clientX ?? rect.left + rect.width / 2) - rect.left, py: (e.clientY ?? rect.top + rect.height / 2) - rect.top };
    };
    const onGestureChange = (ev: Event) => {
      ev.preventDefault();
      const e = ev as SafariGestureEvent;
      if (!g0 || pointersRef.current.size >= 2) return;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, g0.scale * e.scale));
      const k = scale / g0.scale;
      setVp({ scale, x: g0.px - (g0.px - g0.x) * k, y: g0.py - (g0.py - g0.y) * k });
    };
    const onGestureEnd = (ev: Event) => { ev.preventDefault(); g0 = null; };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart, { passive: false } as AddEventListenerOptions);
    el.addEventListener('gesturechange', onGestureChange, { passive: false } as AddEventListenerOptions);
    el.addEventListener('gestureend', onGestureEnd, { passive: false } as AddEventListenerOptions);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
    };
  }, [zoomAt]);

  const toWorld = useCallback((clientX: number, clientY: number) => {
    const rect = floorRef.current!.getBoundingClientRect();
    const v = vpRef.current;
    return { x: (clientX - rect.left - v.x) / v.scale, y: (clientY - rect.top - v.y) / v.scale };
  }, []);

  // ------------------------------------------------------------------ edits (all through mutateNodes = latest state)
  const materialize = useCallback(() => {
    if (stored) return;
    const auto = autoLayout(nodes, edges);
    mutateNodes(ns => {
      if (hasStoredLayout(ns)) return ns;
      const out = { ...ns };
      for (const it of auto.items) {
        if (!out[it.id]) continue;
        out[it.id] = {
          ...out[it.id], factoryX: it.col, factoryY: it.row,
          factoryOut: auto.belts.filter(b => b.from === it.id).map(b => ({ to: b.to, port: null })),
        };
      }
      return out;
    });
  }, [stored, nodes, edges, mutateNodes]);

  const relayout = useCallback(() => {
    if (!window.confirm('Re-tidy every machine on the floor into tree order? Belts between routines are rebuilt from the Star Map; levers keep their spot if it is free.')) return;
    const auto = autoLayout(nodes, edges);
    mutateNodes(ns => {
      const out = { ...ns };
      const taken = new Set<string>();
      for (const it of auto.items) {
        if (!out[it.id]) continue;
        out[it.id] = { ...out[it.id], factoryX: it.col, factoryY: it.row, factoryOut: auto.belts.filter(b => b.from === it.id).map(b => ({ to: b.to, port: null })) };
        taken.add(cellKey(it.col, it.row));
      }
      for (const n of Object.values(out)) {
        if (!isLever(n) || !isPlaced(n)) continue;
        let cell = { col: n.factoryX!, row: n.factoryY! };
        if (taken.has(cellKey(cell.col, cell.row))) cell = firstFreeCell(taken, cell);
        taken.add(cellKey(cell.col, cell.row));
        out[n.id] = { ...n, factoryX: cell.col, factoryY: cell.row };
      }
      return out;
    });
  }, [nodes, edges, mutateNodes]);

  const moveItem = useCallback((id: string, col: number, row: number) => {
    mutateNodes(ns => {
      const me = ns[id];
      if (!me || (me.factoryX === col && me.factoryY === row)) return ns;
      const out = { ...ns };
      const other = Object.values(ns).find(n => n.id !== id && n.factoryX === col && n.factoryY === row && isOnFactory(n));
      if (other) out[other.id] = { ...other, factoryX: me.factoryX, factoryY: me.factoryY };
      out[id] = { ...me, factoryX: col, factoryY: row };
      return out;
    });
  }, [mutateNodes]);

  const moveItems = useCallback((ids: string[], rawDc: number, rawDr: number) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      const it = itemById.get(ids[0]);
      if (it) moveItem(it.id, Math.max(0, it.col + rawDc), Math.max(0, it.row + rawDr));
      return;
    }
    const items = ids.map(id => itemById.get(id)).filter((x): x is FloorItem => Boolean(x));
    if (!items.length) return;
    const minC = Math.min(...items.map(i => i.col));
    const minR = Math.min(...items.map(i => i.row));
    const dc = Math.max(-minC, rawDc);
    const dr = Math.max(-minR, rawDr);
    if (dc === 0 && dr === 0) return;
    const movingSet = new Set(items.map(i => i.id));
    mutateNodes(ns => {
      const out = { ...ns };
      const targetCells = new Set<string>();
      for (const it of items) {
        if (!out[it.id]) continue;
        const nc = it.col + dc, nr = it.row + dr;
        out[it.id] = { ...out[it.id], factoryX: nc, factoryY: nr };
        targetCells.add(cellKey(nc, nr));
      }
      // If any non-selected floor item sat on a destination cell, nudge it to the nearest free cell.
      const taken = new Set(targetCells);
      const displaced: SkillNode[] = [];
      for (const n of Object.values(out)) {
        if (movingSet.has(n.id) || !isOnFactory(n) || typeof n.factoryX !== 'number' || typeof n.factoryY !== 'number') continue;
        const k = cellKey(n.factoryX, n.factoryY);
        if (targetCells.has(k)) displaced.push(n);
        else taken.add(k);
      }
      for (const d of displaced) {
        const free = firstFreeCell(taken, { col: d.factoryX!, row: d.factoryY! });
        taken.add(cellKey(free.col, free.row));
        out[d.id] = { ...out[d.id], factoryX: free.col, factoryY: free.row };
      }
      return out;
    });
  }, [itemById, moveItem, mutateNodes]);

  const addBelt = useCallback((from: string, port: string | null, to: string) => {
    if (from === to) return;
    mutateNodes(ns => {
      const src = ns[from];
      if (!src || !ns[to]) return ns;
      const belts = src.factoryOut ?? [];
      if (belts.some(b => b.to === to && (b.port ?? null) === port)) return ns;
      return { ...ns, [from]: { ...src, factoryOut: [...belts, { to, port }] } };
    });
  }, [mutateNodes]);

  const removeBelt = useCallback((from: string, to: string, port: string | null) => {
    mutateNodes(ns => {
      const src = ns[from];
      if (!src) return ns;
      return { ...ns, [from]: { ...src, factoryOut: (src.factoryOut ?? []).filter(b => !(b.to === to && (b.port ?? null) === port)) } };
    });
  }, [mutateNodes]);

  // Take a routine off the factory: it moves to the Achievements map, keeping its status and streak.
  const unplace = useCallback((id: string) => {
    mutateNodes(ns => {
      const out = stripBeltsTo(ns, id);
      if (out[id]) out[id] = { ...out[id], onFactory: false, factoryX: null, factoryY: null, factoryOut: null };
      return out;
    });
    setSelected(null);
  }, [mutateNodes, setSelected]);

  const unplaceMany = useCallback((ids: string[]) => {
    const routineIds = ids.filter(id => nodes[id] && !isLever(nodes[id]));
    if (!routineIds.length) return;
    mutateNodes(ns => {
      let out = { ...ns };
      for (const id of routineIds) {
        out = stripBeltsTo(out, id);
        if (out[id]) out[id] = { ...out[id], onFactory: false, factoryX: null, factoryY: null, factoryOut: null };
      }
      return out;
    });
    setSelectedIds(prev => prev.filter(id => !routineIds.includes(id)));
  }, [nodes, mutateNodes]);

  // Archive a routine outright (skill_tree_archive, same as Delete in Achievements), with Undo.
  const archive = useCallback(async (id: string) => {
    const label = nodes[id]?.label ?? 'routine';
    // archiveNode strips belts INTO this machine from upstream ones; remember them so Undo can re-run them.
    const incoming = Object.values(nodes).flatMap(n => (n.factoryOut ?? []).filter(b => b.to === id).map(b => ({ from: n.id, belt: b })));
    setSelected(null);
    const a = await archiveNode(id);
    if (!a) return;
    // one save: re-add the belts inside the restore (two whole-tree saves can land out of order)
    const undo = () => restoreArchivedNode(a, ns => {
      const out = { ...ns };
      for (const { from, belt } of incoming) {
        const src = out[from];
        if (!src || (src.factoryOut ?? []).some(b => b.to === belt.to && (b.port ?? null) === (belt.port ?? null))) continue;
        out[from] = { ...src, factoryOut: [...(src.factoryOut ?? []), belt] };
      }
      return out;
    });
    toast({
      title: `Archived “${label}”`,
      description: a.archiveId ? 'A copy is kept in the archive.' : 'Undo is available for a moment.',
      action: <ToastAction altText="Undo archive" onClick={undo}>Undo</ToastAction>,
    });
  }, [nodes, archiveNode, restoreArchivedNode, toast, setSelected]);

  const archiveMany = useCallback(async (ids: string[]) => {
    const valid = ids.filter(id => Boolean(nodes[id]));
    if (!valid.length) return;
    const validSet = new Set(valid);
    const incoming = Object.values(nodes).flatMap(n =>
      (n.factoryOut ?? []).filter(b => validSet.has(b.to) && !validSet.has(n.id)).map(b => ({ from: n.id, belt: b })),
    );
    setSelectedIds([]);
    const archived = await archiveNodes(valid);
    if (!archived.length) return;
    const undo = () => {
      restoreArchivedNodes(archived, ns => {
        const out = { ...ns };
        for (const { from, belt } of incoming) {
          const src = out[from];
          if (!src || (src.factoryOut ?? []).some(b => b.to === belt.to && (b.port ?? null) === (belt.port ?? null))) continue;
          out[from] = { ...src, factoryOut: [...(src.factoryOut ?? []), belt] };
        }
        return out;
      });
      setSelectedIds(archived.map(a => a.node.id));
    };
    toast({
      title: archived.length === 1 ? `Archived “${archived[0].node.label}”` : `Archived ${archived.length} items`,
      description: archived.some(a => a.archiveId) ? 'A copy is kept in the archive.' : 'Undo is available for a moment.',
      action: <ToastAction altText="Undo archive" onClick={undo}>Undo</ToastAction>,
    });
  }, [nodes, archiveNodes, restoreArchivedNodes, toast]);

  const setStatusMany = useCallback((ids: string[], status: SkillNodeStatus | null) => {
    const routineIds = ids.filter(id => nodes[id] && !isLever(nodes[id]));
    if (!routineIds.length) return;
    mutateNodes(ns => {
      const out = { ...ns };
      for (const id of routineIds) {
        if (out[id]) out[id] = { ...out[id], status };
      }
      return out;
    });
  }, [nodes, mutateNodes]);

  const deleteLever = useCallback((id: string) => {
    mutateNodes(ns => { const out = stripBeltsTo(ns, id); delete out[id]; return out; });
    setSelected(null);
  }, [mutateNodes]);

  const rename = useCallback((id: string, label: string) => {
    mutateNodes(ns => (ns[id] ? { ...ns, [id]: { ...ns[id], label } } : ns));
  }, [mutateNodes]);

  // Draft <-> Active from the inspector. null clears the status (the machine counts at Next round).
  const setStatus = useCallback((id: string, status: SkillNodeStatus | null) => {
    mutateNodes(ns => (ns[id] ? { ...ns, [id]: { ...ns[id], status } } : ns));
  }, [mutateNodes]);

  const setOutputs = useCallback((id: string, outs: Array<{ id: string; label: string }>) => {
    mutateNodes(ns => {
      const n = ns[id];
      if (!n) return ns;
      const ids = new Set(outs.map(o => o.id));
      return {
        ...ns,
        [id]: {
          ...n, leverOutputs: outs,
          leverChoice: n.leverChoice && ids.has(n.leverChoice) ? n.leverChoice : null,
          factoryOut: (n.factoryOut ?? []).filter(b => b.port && ids.has(b.port)),
        },
      };
    });
  }, [mutateNodes]);

  const starMapSpot = useCallback(() => {
    const goal = Object.values(nodes).find(n => n.type === 'goal');
    return { x: (goal?.x ?? 0) + 500 + Math.round(Math.random() * 300), y: (goal?.y ?? 0) + 300 + Math.round(Math.random() * 300) };
  }, [nodes]);

  const placeAt = useCallback((place: 'routine' | 'lever', id: string | null, label: string, col: number, row: number) => {
    materialize();
    const cell = occupied.has(cellKey(col, row)) ? firstFreeCell(new Set(occupied.keys()), { col, row }) : { col, row };
    if (place === 'routine' && id) {
      mutateNodes(ns => (ns[id] ? { ...ns, [id]: { ...ns[id], onFactory: true, factoryX: cell.col, factoryY: cell.row, factoryOut: ns[id].onFactory ? ns[id].factoryOut ?? [] : [] } } : ns));
    } else if (place === 'lever') {
      const spot = starMapSpot();
      const newId = addNode('habit', spot.x, spot.y, label === 'Lever' ? 'Which path today?' : label, {
        factoryKind: 'lever', factoryX: cell.col, factoryY: cell.row, factoryOut: [],
        leverOutputs: [{ id: newOutId(), label: 'Path A' }, { id: newOutId(), label: 'Path B' }], leverChoice: null,
      });
      if (newId) setSelected(newId);
    }
  }, [materialize, occupied, mutateNodes, addNode, starMapSpot]);

  const createRoutine = useCallback((label: string) => {
    materialize();
    const el = floorRef.current!;
    const rect = el.getBoundingClientRect();
    const c = toWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const cell = firstFreeCell(new Set(occupied.keys()), { col: Math.max(0, Math.floor(c.x / CELL_W)), row: Math.max(0, Math.floor(c.y / CELL_H)) });
    const spot = starMapSpot();
    const id = addNode('routine', spot.x, spot.y, label, { onFactory: true, factoryX: cell.col, factoryY: cell.row, factoryOut: [] });
    if (id) setSelected(id);
  }, [materialize, addNode, toWorld, occupied, starMapSpot]);

  // Tap-to-place (touch tray): drop the part on the first free cell near the middle of the screen.
  const placeAtCenter = useCallback((place: 'routine' | 'lever', id: string | null, label: string) => {
    const el = floorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const c = toWorld(rect.left + rect.width / 2, rect.top + rect.height * 0.35);
    placeAt(place, id, label, Math.max(0, Math.floor(c.x / CELL_W)), Math.max(0, Math.floor(c.y / CELL_H)));
  }, [toWorld, placeAt]);

  // ------------------------------------------------------------------ pointer gestures
  // Every pointer that lands on the floor (machines included) is tracked here first (capture phase),
  // so a second finger turns whatever the first one started into a pinch.
  const cancelGesture = () => {
    const g = gestureRef.current;
    if (g?.kind === 'drag') setDrag(null);
    if (g?.kind === 'belt') setBeltDraft(null);
    if (g?.kind === 'marquee') setMarquee(null);
  };
  const onFloorPointerDownCapture = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-tray], [data-ui]')) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      cancelGesture();
      const [a, b] = [...pointersRef.current.values()];
      const rect = floorRef.current!.getBoundingClientRect();
      gestureRef.current = {
        kind: 'pinch', d0: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)),
        mx: (a.x + b.x) / 2 - rect.left, my: (a.y + b.y) / 2 - rect.top, vp0: vpRef.current,
      };
      setPanning(true);
    }
  };
  const multiTouch = () => pointersRef.current.size >= 2;

  const onFloorPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as HTMLElement).closest('[data-tray], [data-ui]')) return;
    if (multiTouch()) return;
    const doMarquee = build && e.button === 0 && e.pointerType === 'mouse' && !spaceRef.current;
    if (doMarquee) {
      const w = toWorld(e.clientX, e.clientY);
      gestureRef.current = {
        kind: 'marquee', sx: e.clientX, sy: e.clientY, x0: w.x, y0: w.y,
        additive: e.shiftKey || e.ctrlKey || e.metaKey, base: [...selectedIds], moved: false,
      };
      return;
    }
    gestureRef.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vp.x, vy: vp.y, moved: false };
    setPanning(true);
  };

  const onItemPointerDown = useCallback((e: React.PointerEvent, t: PointerTarget) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (pointersRef.current.size >= 2) return; // second finger: the pinch owns it
    if (t.part === 'output' && !build) {
      // pull on release, so a pan that starts on a lever plate doesn't flip it
      gestureRef.current = { kind: 'press-out', id: t.id, port: t.port, sx: e.clientX, sy: e.clientY };
      return;
    }
    if (t.part === 'port') {
      materialize();
      const w = toWorld(e.clientX, e.clientY);
      gestureRef.current = { kind: 'belt', from: t.id, port: t.port };
      setBeltDraft({ from: t.id, port: t.port, x: w.x, y: w.y });
      return;
    }
    gestureRef.current = { kind: 'press', id: t.id, shift: e.shiftKey || e.ctrlKey || e.metaKey, sx: e.clientX, sy: e.clientY };
  }, [build, materialize, toWorld]);

  const onBeltPointerDown = useCallback((e: React.PointerEvent, b: Belt) => {
    e.stopPropagation();
    if (pointersRef.current.size >= 2) return;
    gestureRef.current = { kind: 'press-belt', from: b.from, to: b.to, port: b.port ?? null, sx: e.clientX, sy: e.clientY };
  }, []);

  const startPlace = useCallback((pt: { clientX: number; clientY: number; pointerType?: string }, place: 'routine' | 'lever', id: string | null, label: string) => {
    gestureRef.current = { kind: 'place', place, id, label };
    setGhost({ label, lever: place === 'lever', x: pt.clientX, y: pt.clientY, touch: pt.pointerType !== 'mouse' });
  }, []);

  // While a tray part is being dragged by finger, stop iOS from scrolling the tray / page instead.
  useEffect(() => {
    const block = (e: TouchEvent) => { if (gestureRef.current?.kind === 'place') e.preventDefault(); };
    document.addEventListener('touchmove', block, { passive: false });
    return () => document.removeEventListener('touchmove', block);
  }, []);

  const toPan = (sx: number, sy: number) => {
    gestureRef.current = { kind: 'pan', sx, sy, vx: vp.x, vy: vp.y, moved: true };
    setPanning(true);
  };

  // latest handlers for the window listeners
  const handlers = useRef({ move: (_e: PointerEvent) => {}, up: (_e: PointerEvent) => {} });
  handlers.current.move = (e: PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;
    if (!g) return;
    const far = (sx: number, sy: number) => Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > tapSlop;
    if (g.kind === 'pinch') {
      if (pointersRef.current.size < 2) return;
      const [a, b] = [...pointersRef.current.values()];
      const rect = floorRef.current!.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2 - rect.left, my = (a.y + b.y) / 2 - rect.top;
      const v0 = g.vp0;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v0.scale * (d / g.d0)));
      const wx = (g.mx - v0.x) / v0.scale, wy = (g.my - v0.y) / v0.scale; // world point under the first midpoint
      setVp({ scale, x: mx - wx * scale, y: my - wy * scale });
    } else if (g.kind === 'pan') {
      if (far(g.sx, g.sy)) g.moved = true;
      setVp(v => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy }));
    } else if (g.kind === 'marquee') {
      if (!g.moved && !far(g.sx, g.sy)) return;
      g.moved = true;
      const w = toWorld(e.clientX, e.clientY);
      setMarquee({ x1: g.x0, y1: g.y0, x2: w.x, y2: w.y });
      const minX = Math.min(g.x0, w.x), maxX = Math.max(g.x0, w.x);
      const minY = Math.min(g.y0, w.y), maxY = Math.max(g.y0, w.y);
      const hits = floor.items
        .filter(it => {
          const l = machineLeft(it.col), t = machineTop(it.row);
          return l + MACHINE_W >= minX && l <= maxX && t + MACHINE_H >= minY && t <= maxY;
        })
        .map(it => it.id);
      setSelectedIds(g.additive ? [...new Set([...g.base, ...hits])] : hits);
    } else if (g.kind === 'press') {
      if (far(g.sx, g.sy)) {
        if (build) {
          materialize();
          const dragIds = !g.shift && selectedSet.has(g.id) && selectedIds.length > 1
            ? selectedIds.filter(id => itemById.has(id))
            : [g.id];
          gestureRef.current = { kind: 'drag', ids: dragIds, anchorId: g.id, sx: g.sx, sy: g.sy };
        } else toPan(g.sx, g.sy);
      }
    } else if (g.kind === 'press-out' || g.kind === 'press-belt') {
      if (far(g.sx, g.sy)) toPan(g.sx, g.sy);
    } else if (g.kind === 'drag') {
      setDrag({ ids: new Set(g.ids), dx: (e.clientX - g.sx) / vp.scale, dy: (e.clientY - g.sy) / vp.scale });
      const hasRoutine = g.ids.some(id => nodes[id] && !isLever(nodes[id]));
      const hot = hasRoutine && overTray(e.clientX, e.clientY);
      setTrayHot(h => (h === hot ? h : hot));
    } else if (g.kind === 'belt') {
      const w = toWorld(e.clientX, e.clientY);
      setBeltDraft(d => (d ? { ...d, x: w.x, y: w.y } : d));
    } else if (g.kind === 'place') {
      setGhost(gh => (gh ? { ...gh, x: e.clientX, y: e.clientY } : gh));
    }
  };
  handlers.current.up = (e: PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (g?.kind === 'pinch' || g?.kind === 'idle') {
      // lifting one finger of a pinch must not turn into a tap or a pan
      if (pointersRef.current.size === 0) { gestureRef.current = null; setPanning(false); }
      else gestureRef.current = { kind: 'idle' };
      return;
    }
    gestureRef.current = null;
    setPanning(false);
    if (!g) return;
    const cancelled = e.type === 'pointercancel';
    if (g.kind === 'marquee') {
      setMarquee(null);
      if (!g.moved && !g.additive && !cancelled) setSelectedIds([]);
    } else if (g.kind === 'pan') {
      if (!g.moved && build && !cancelled) setSelectedIds([]);
    } else if (g.kind === 'press') {
      if (cancelled) return;
      const it = itemById.get(g.id);
      if (!it) return;
      if (build) {
        if (g.shift) toggleSelected(g.id);
        else setSelected(g.id);
      } else if (it.lever) {
        const outs = it.node.leverOutputs ?? [];
        if (outs.length) {
          const i = outs.findIndex(o => o.id === it.node.leverChoice);
          pullLever(g.id, outs[(i + 1) % outs.length].id);
        }
      } else toggleNodeCheck(g.id);
    } else if (g.kind === 'press-out') {
      if (cancelled) return;
      const lever = nodes[g.id];
      pullLever(g.id, lever?.leverChoice === g.port ? null : g.port);
    } else if (g.kind === 'press-belt') {
      if (!cancelled) removeBelt(g.from, g.to, g.port);
    } else if (g.kind === 'drag') {
      setDrag(null);
      setTrayHot(false);
      if (cancelled) return;
      // dropped on the Parts list: back to "Routines off the floor"
      if (overTray(e.clientX, e.clientY)) {
        if (g.ids.length > 1) unplaceMany(g.ids);
        else if (nodes[g.anchorId] && !isLever(nodes[g.anchorId])) unplace(g.anchorId);
        return;
      }
      const dc = Math.round((e.clientX - g.sx) / vp.scale / CELL_W);
      const dr = Math.round((e.clientY - g.sy) / vp.scale / CELL_H);
      moveItems(g.ids, dc, dr);
      if (g.ids.length === 1) setSelected(g.anchorId);
    } else if (g.kind === 'belt') {
      setBeltDraft(null);
      if (cancelled) return;
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      let target = el?.closest('[data-machine]')?.getAttribute('data-machine') ?? null;
      if (!target) {
        const w = toWorld(e.clientX, e.clientY);
        target = occupied.get(cellKey(Math.floor(w.x / CELL_W), Math.floor(w.y / CELL_H))) ?? null;
      }
      if (target && target !== g.from) addBelt(g.from, g.port, target);
    } else if (g.kind === 'place') {
      setGhost(null);
      if (cancelled) return;
      // on touch the ghost floats above the finger (so it stays visible): drop where the ghost is
      const gy = e.clientY - (e.pointerType === 'mouse' ? 0 : GHOST_LIFT);
      const el = document.elementFromPoint(e.clientX, gy) as HTMLElement | null;
      if (!el || !floorRef.current?.contains(el) || el.closest('[data-tray], [data-ui]')) return;
      const w = toWorld(e.clientX, gy);
      placeAt(g.place, g.id, g.label, Math.max(0, Math.floor(w.x / CELL_W)), Math.max(0, Math.floor(w.y / CELL_H)));
    }
  };
  useEffect(() => {
    const move = (e: PointerEvent) => handlers.current.move(e);
    const up = (e: PointerEvent) => handlers.current.up(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);

  // Desktop/iPad: the Build tray floats over the left of the floor. When it opens, slide the floor right
  // just enough that no machine sits under it (else the left column can't be tapped, e.g. on iPad portrait).
  useEffect(() => {
    if (!build || phone || floor.items.length === 0) return;
    const id = requestAnimationFrame(() => {
      const tray = document.querySelector('[data-testid=factory-tray]')?.getBoundingClientRect();
      const rect = floorRef.current?.getBoundingClientRect();
      if (!tray || !rect) return;
      const minC = Math.min(...floor.items.map(i => i.col));
      setVp(v => {
        const left = rect.left + v.x + minC * CELL_W * v.scale;
        const need = tray.right + 16 - left;
        return need > 0 ? { ...v, x: v.x + need } : v;
      });
    });
    return () => cancelAnimationFrame(id);
    // only on entering Build mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build, phone]);

  // ------------------------------------------------------------------ keyboard
  const toggleBuild = useCallback(() => {
    if (!build) materialize(); else setSelected(null);
    setBuild(b => !b);
  }, [build, materialize]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable], [role=dialog], [role=alertdialog]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'b') toggleBuild();
      else if (e.key === 'l') setSheetOpen(o => !o);
      else if (e.key === 'f') fitView();
      else if (e.key === 'Escape') { if (selectedIds.length) setSelectedIds([]); else if (build) toggleBuild(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && build && selectedIds.length) {
        e.preventDefault();
        if (selectedIds.length > 1) setPendingArchiveIds([...selectedIds]);
        else if (isLever(nodes[selectedIds[0]])) deleteLever(selectedIds[0]);
        else unplace(selectedIds[0]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleBuild, fitView, selectedIds, build, nodes, deleteLever, unplace]);

  // ------------------------------------------------------------------ render
  const bounds = useMemo(() => {
    const maxC = Math.max(8, ...floor.items.map(i => i.col + 3));
    const maxR = Math.max(5, ...floor.items.map(i => i.row + 3));
    return { w: maxC * CELL_W, h: maxR * CELL_H };
  }, [floor]);

  const itemFor = (id: string): FloorItem | undefined => itemById.get(id);
  const beltPath = (b: Belt) => {
    const s = itemFor(b.from), t = itemFor(b.to);
    if (!s || !t) return null;
    return routeBelt(s, b.port, t);
  };

  const selectedNodes = useMemo(
    () => selectedIds.map(id => nodes[id]).filter((n): n is SkillNode => Boolean(n && itemById.has(n.id))),
    [selectedIds, nodes, itemById],
  );
  const selectedNode = selectedNodes.length === 1 ? selectedNodes[0] : null;
  const hasSelection = selectedNodes.length > 0;
  const health = userLoading ? null : user?.health ?? null;
  const leverCount = floor.items.filter(i => i.lever).length;

  const beltDraftPath = (() => {
    if (!beltDraft) return null;
    const s = itemFor(beltDraft.from);
    if (!s) return null;
    const a = outPort(s, beltDraft.port);
    return `M${a.x},${a.y} H${a.x + 30} V${beltDraft.y} H${beltDraft.x}`;
  })();

  const sheetOverlay = build && hasSelection ? 'inspector' : sheetOpen ? 'list' : build ? 'tray' : null;
  const inspector = build && selectedNode ? (
    <Inspector
      node={selectedNode}
      compact={phone}
      outgoing={(selectedNode.factoryOut ?? []).map(b => ({ to: b.to, port: b.port ?? null })).filter(b => nodes[b.to])}
      labelOf={id => nodes[id]?.label ?? '?'}
      onRename={l => rename(selectedNode.id, l)}
      onClose={() => setSelected(null)}
      onUnplace={() => unplace(selectedNode.id)}
      onArchive={() => { void archive(selectedNode.id); }}
      onSetStatus={s => setStatus(selectedNode.id, s)}
      onDeleteLever={() => deleteLever(selectedNode.id)}
      onSetOutputs={outs => setOutputs(selectedNode.id, outs)}
      onRemoveBelt={(to, port) => removeBelt(selectedNode.id, to, port)}
    />
  ) : build && selectedNodes.length > 1 ? (
    <MultiInspector
      nodes={selectedNodes}
      compact={phone}
      onSelectOne={id => setSelected(id)}
      onClose={() => setSelectedIds([])}
      onSetStatusAll={s => setStatusMany(selectedNodes.map(n => n.id), s)}
      onUnplaceAll={() => unplaceMany(selectedNodes.map(n => n.id))}
      onArchiveAll={() => setPendingArchiveIds(selectedNodes.map(n => n.id))}
    />
  ) : null;
  const runSheet = sheetOpen && !(build && hasSelection)
    ? <RunSheet rows={sheetRows} compact={phone} onToggle={toggleNodeCheck} onPull={pullLever} onClose={() => setSheetOpen(false)} />
    : null;
  const tray = build ? (
    <BuildTray
      unplaced={unplaced}
      compact={phone}
      hidden={!!ghost}
      dropHot={trayHot}
      onStartPlace={startPlace}
      onTapPlace={placeAtCenter}
      onCreateRoutine={createRoutine}
      onAutoLayout={relayout}
      onDone={toggleBuild}
    />
  ) : null;
  const nextRound = (
    <NextRoundButton
      damage={potentialDamage}
      left={stats.left}
      levers={leverCount}
      compact={phone}
      onReset={withDamage => (withDamage ? manualDailyReset() : manualDailyResetNoDamage())}
    />
  );

  return (
    <div data-view="factory" className="relative h-full w-full overflow-hidden overscroll-none bg-background" style={{ overflow: 'clip' }}>
      <div
        ref={floorRef}
        className={cn('factory-floor absolute inset-0 overflow-hidden', panning && 'is-panning')}
        style={{
          overflow: 'clip', // never scrollable, even by focus()/scrollIntoView on iOS
          backgroundPosition: `${vp.x}px ${vp.y}px`,
          cursor: panning ? 'grabbing' : build && !coarse && !spacePan ? 'crosshair' : undefined,
          ['--tile-w' as string]: `${CELL_W * vp.scale}px`,
          ['--tile-h' as string]: `${CELL_H * vp.scale}px`,
        }}
        onPointerDownCapture={onFloorPointerDownCapture}
        onPointerDown={onFloorPointerDown}
        data-testid="factory-floor"
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.scale})`, width: bounds.w, height: bounds.h }}
        >
          {build && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: 'linear-gradient(hsl(var(--view-accent) / 0.22) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--view-accent) / 0.22) 1px, transparent 1px)',
                backgroundSize: `${CELL_W}px ${CELL_H}px`,
              }}
            />
          )}
          {drag && (() => {
            const draggedItems = [...drag.ids].map(id => itemFor(id)).filter((x): x is FloorItem => Boolean(x));
            if (!draggedItems.length) return null;
            const rawDc = Math.round(drag.dx / CELL_W), rawDr = Math.round(drag.dy / CELL_H);
            const minC = Math.min(...draggedItems.map(i => i.col));
            const minR = Math.min(...draggedItems.map(i => i.row));
            const dc = draggedItems.length > 1 ? Math.max(-minC, rawDc) : rawDc;
            const dr = draggedItems.length > 1 ? Math.max(-minR, rawDr) : rawDr;
            return draggedItems.map(it => {
              const col = Math.max(0, it.col + dc), row = Math.max(0, it.row + dr);
              return <div key={it.id} className="pointer-events-none absolute rounded-xl border-2 border-dashed border-[hsl(var(--view-accent))] bg-[hsl(var(--view-accent)/0.1)]" style={{ left: col * CELL_W + 6, top: row * CELL_H + 6, width: CELL_W - 12, height: CELL_H - 12 }} />;
            });
          })()}

          <svg className="absolute left-0 top-0 overflow-visible" width={bounds.w} height={bounds.h} style={{ pointerEvents: 'none' }}>
            {floor.belts.map(b => {
              const d = beltPath(b);
              if (!d) return null;
              return (
                <g
                  key={`${b.from}-${b.port}-${b.to}`}
                  className={cn('fx-belt', build && 'is-build')}
                  data-state={beltState(b)}
                  data-belt={`${b.from}>${b.to}`}
                  style={{ pointerEvents: build ? 'stroke' : 'none' }}
                  onPointerDown={build ? e => onBeltPointerDown(e, b) : undefined}
                >
                  <title>{build ? 'Tap to remove this belt' : `${itemFor(b.from)?.node.label} → ${itemFor(b.to)?.node.label}`}</title>
                  <path d={d} className="fx-belt-bed" />
                  <path d={d} className="fx-belt-top" />
                  <path d={d} className="fx-belt-run" />
                  <path d={d} className="fx-belt-hit" />
                </g>
              );
            })}
            {beltDraftPath && (
              <g className="fx-belt" data-state="running">
                <path d={beltDraftPath} className="fx-belt-bed" />
                <path d={beltDraftPath} className="fx-belt-run" />
              </g>
            )}
          </svg>

          {floor.items.map(it => {
            const common = {
              item: it, state: machine.get(it.id)!, build, selected: selectedSet.has(it.id),
              drag: drag?.ids.has(it.id) ? { dx: drag.dx, dy: drag.dy } : null, onPointerDown: onItemPointerDown,
            };
            return it.lever
              ? <Lever key={it.id} {...common} />
              : <Machine key={it.id} {...common} damage={machineDamage(it.node, resetCount, leverParkedIds)} leverHint={leverHint.get(it.id)} />;
          })}
          {marquee && (
            <div
              data-testid="marquee-box"
              className="pointer-events-none absolute z-30 rounded-sm border-2 border-dashed"
              style={{
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
                borderColor: 'hsl(var(--view-accent))',
                background: 'hsl(var(--view-accent) / 0.14)',
              }}
            />
          )}
        </div>

        {!isLoading && floor.items.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="paper max-w-sm rounded-lg p-5 text-center">
              <div className="font-display text-2xl">An empty floor</div>
              <p className="mt-1 text-sm opacity-80">No machines on the floor. Switch to <b>Build</b>: drag a routine in from the tray (the rest live on the Achievements map) or type a name to make a new one.</p>
            </div>
          </div>
        )}
      </div>

      {/* overlays */}
      {phone ? (
        <>
          <div className="pointer-events-none absolute left-2 right-2 top-2 z-20 flex justify-center" data-ui>
            <Hud compact health={health} round={resetCount} left={stats.left} done={stats.done} damage={potentialDamage} unpulled={stats.unpulled} parked={stats.parked} />
          </div>
          {/* thumb row: tools on the left, the big red button on the right */}
          {!sheetOverlay && (
            <div
              className="pointer-events-none absolute inset-x-3 z-20 flex items-end justify-between gap-2"
              style={{ bottom: 'calc(10px + var(--app-bottom-inset, 0px))' }}
              data-ui
            >
              <FactoryToolbar
                compact build={build} sheetOpen={sheetOpen}
                onBuild={toggleBuild} onList={() => setSheetOpen(o => !o)} onFit={fitView}
              />
              {!build && nextRound}
            </div>
          )}
          <AnimatePresence>
            {sheetOverlay && (
              <PhoneSheet key={sheetOverlay}>
                {sheetOverlay === 'inspector' ? inspector : sheetOverlay === 'list' ? runSheet : tray}
              </PhoneSheet>
            )}
          </AnimatePresence>
          {build && sheetOverlay === 'tray' && !ghost && (
            <div className="pointer-events-none absolute left-1/2 top-[58px] z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/65 px-3 py-1 text-[11px] text-stone-300" data-ui>
              Drag machines · drag the orange dot to belt · tap a belt to remove
            </div>
          )}
        </>
      ) : (
        <>
          <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex items-start justify-between gap-3" data-ui>
            <Hud health={health} round={resetCount} left={stats.left} done={stats.done} damage={potentialDamage} unpulled={stats.unpulled} parked={stats.parked} />
            <FactoryToolbar
              build={build} sheetOpen={sheetOpen} onBuild={toggleBuild} onList={() => setSheetOpen(o => !o)} onFit={fitView}
              onZoomIn={() => zoomAt(1.2)} onZoomOut={() => zoomAt(1 / 1.2)}
            />
          </div>

          <div className="pointer-events-none absolute left-3 top-24 z-20 flex" style={{ bottom: 'calc(12px + var(--app-bottom-inset, 0px))' }} data-ui>
            <AnimatePresence>{tray}</AnimatePresence>
          </div>

          <div className="pointer-events-none absolute right-3 top-24 z-20 flex flex-col items-end gap-3" style={{ bottom: 'calc(9rem + var(--app-bottom-inset, 0px))' }} data-ui>
            <AnimatePresence>
              {inspector}
              {runSheet}
            </AnimatePresence>
          </div>

          <div className="absolute right-4 z-20" style={{ bottom: 'calc(16px + var(--app-bottom-inset, 0px))' }} data-ui>
            {nextRound}
          </div>

          {build && !isLoading && floor.items.length > 0 && (
            <div className="pointer-events-none absolute left-1/2 z-10 hidden -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-stone-300 xl:block" style={{ bottom: 'calc(16px + var(--app-bottom-inset, 0px))' }} data-ui>
              {coarse
                ? 'Build mode · drag machines to move · drag the orange dot to lay a belt · tap a belt to remove · Run to finish'
                : 'Build mode · drag empty floor to box-select · Shift/Ctrl-click to toggle · drag to move · Space+drag to pan · Esc to finish'}
            </div>
          )}
        </>
      )}

      {ghost && (
        <div
          className="pointer-events-none fixed z-50 flex items-center justify-center rounded-[10px] border border-[hsl(var(--view-accent))] bg-[hsl(30_6%_22%)] px-3 text-sm font-semibold text-stone-100 shadow-[var(--shadow-drop)]"
          style={{ left: ghost.x - (MACHINE_W * vp.scale) / 2, top: ghost.y - (MACHINE_H * vp.scale) / 2 - (ghost.touch ? GHOST_LIFT : 0), width: MACHINE_W * vp.scale, height: MACHINE_H * vp.scale, transform: 'rotate(-2deg)' }}
        >
          <span className="truncate">{ghost.lever ? 'Lever' : ghost.label}</span>
        </div>
      )}
      <AlertDialog open={Boolean(pendingArchiveIds?.length)} onOpenChange={o => { if (!o) setPendingArchiveIds(null); }}>
        <AlertDialogContent className="aries-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {pendingArchiveIds?.length ?? 0} selected items?</AlertDialogTitle>
            <AlertDialogDescription>
              The selected machines/levers and their belts will be removed from the floor ({(pendingArchiveIds ?? []).slice(0, 4).map(id => `“${nodes[id]?.label ?? '?'}”`).join(', ')}{(pendingArchiveIds?.length ?? 0) > 4 ? `, and ${(pendingArchiveIds?.length ?? 0) - 4} more` : ''}). A copy goes to the archive and you can undo right after.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-delete"
              className="bg-red-700 text-white hover:bg-red-600"
              onClick={() => {
                const ids = pendingArchiveIds ?? [];
                setPendingArchiveIds(null);
                void archiveMany(ids);
              }}
            >Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Build / List / Fit (+ zoom on desktop). On phones it is a thumb-height pill at the bottom. */
function FactoryToolbar({ build, sheetOpen, onBuild, onList, onFit, onZoomIn, onZoomOut, compact, unplacedCount = 0 }: {
  build: boolean; sheetOpen: boolean; onBuild: () => void; onList: () => void; onFit: () => void;
  onZoomIn?: () => void; onZoomOut?: () => void; compact?: boolean; unplacedCount?: number;
}) {
  const btn = compact ? 'h-11 min-w-11 px-3 text-[15px]' : 'pointer-coarse:h-11';
  const icon = compact ? 'h-11 w-11' : 'h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11';
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-black/60 bg-[hsl(24_10%_9%/0.94)] p-1 shadow-[var(--shadow-drop)]" data-testid="factory-toolbar">
      <Button
        size="sm" variant={build ? 'default' : 'ghost'} onClick={onBuild}
        className={cn('relative gap-1.5', btn, build ? 'bg-[hsl(var(--view-accent))] text-[hsl(24_30%_10%)] hover:bg-[hsl(var(--view-accent)/0.9)]' : 'text-stone-300')}
        title="Build mode (B)"
      >
        {build ? <Play className="h-4 w-4" /> : <Hammer className="h-4 w-4" />}{build ? 'Run' : 'Build'}
        {!build && unplacedCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-amber-400 px-1 text-center text-[10px] font-bold leading-[18px] text-black" title={`${unplacedCount} routines not on the floor yet`}>{unplacedCount}</span>
        )}
      </Button>
      <Button size="sm" variant={sheetOpen ? 'secondary' : 'ghost'} onClick={onList} className={cn('gap-1.5 text-stone-300', btn)} title="Run sheet (L)">
        <ListChecks className="h-4 w-4" />List
      </Button>
      <div className="mx-0.5 h-5 w-px bg-black/60" />
      {onZoomOut && <Button size="icon" variant="ghost" className={cn(icon, 'text-stone-300')} onClick={onZoomOut} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></Button>}
      {onZoomIn && <Button size="icon" variant="ghost" className={cn(icon, 'text-stone-300')} onClick={onZoomIn} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></Button>}
      <Button size="icon" variant="ghost" className={cn(icon, 'text-stone-300')} onClick={onFit} aria-label="Fit floor (F)" title="Fit floor (F)"><Maximize className="h-4 w-4" /></Button>
    </div>
  );
}

/** Phone bottom sheet that holds the tray / inspector / run sheet (each panel brings its own close button). */
function PhoneSheet({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      className="absolute inset-x-0 bottom-0 z-30 flex max-h-[62%] flex-col"
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', stiffness: 420, damping: 38 }}
      data-ui
      data-testid="factory-phone-sheet"
    >
      {children}
    </motion.div>
  );
}

function useCoarsePointer() {
  const [coarse, setCoarse] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    const m = window.matchMedia('(pointer: coarse)');
    const on = () => setCoarse(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return coarse;
}

function stripBeltsTo(ns: Record<string, SkillNode>, id: string) {
  const out = { ...ns };
  for (const n of Object.values(ns)) {
    if (n.factoryOut?.some(b => b.to === id)) out[n.id] = { ...n, factoryOut: n.factoryOut.filter(b => b.to !== id) };
  }
  return out;
}
