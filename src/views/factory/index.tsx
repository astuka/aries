// Factory view: the daily-routine floor. Routine nodes are machines on a grid, belts give the order,
// levers pick a path for the round (machines only reachable through the unchosen outputs are parked:
// no damage, no decay). "Next round" runs the existing skill-tree reset, which also clears levers.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Hammer, ListChecks, Maximize, ZoomIn, ZoomOut, Play } from 'lucide-react';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useUser } from '@/hooks/use-user';
import { isLever, isPlaced } from '@/lib/node-status';
import type { SkillNode } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  CELL_H, CELL_W, MACHINE_H, MACHINE_W, autoLayout, cellKey, computeStates, firstFreeCell, hasStoredLayout,
  machineDamage, routeBelt, storedFloor, outPort, type Belt, type FloorItem,
} from './layout';
import { Lever, Machine, type PointerTarget } from './machine';
import { BuildTray, Hud, Inspector, NextRoundButton, RunSheet, type SheetRow } from './panels';
import './factory.css';

type Viewport = { x: number; y: number; scale: number };
type Gesture =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { kind: 'press'; id: string; sx: number; sy: number }
  | { kind: 'drag'; id: string; sx: number; sy: number }
  | { kind: 'belt'; from: string; port: string | null }
  | { kind: 'place'; place: 'routine' | 'lever'; id: string | null; label: string };

const MIN_SCALE = 0.3;
const MAX_SCALE = 1.8;
const newOutId = () => crypto.randomUUID().slice(0, 8);

export function FactoryView() {
  const {
    nodes, edges, resetCount, isLoading, toggleNodeCheck, mutateNodes, pullLever, addNode,
    leverParkedIds, potentialDamage, manualDailyReset, manualDailyResetNoDamage,
  } = useSkillTree();
  const { user, isLoading: userLoading } = useUser();

  const [build, setBuild] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [vp, setVp] = useState<Viewport>({ x: 60, y: 90, scale: 0.85 });
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [beltDraft, setBeltDraft] = useState<{ from: string; port: string | null; x: number; y: number } | null>(null);
  const [ghost, setGhost] = useState<{ label: string; lever: boolean; x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);

  const floorRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const vpRef = useRef(vp);
  vpRef.current = vp;

  // ------------------------------------------------------------------ floor model
  const stored = useMemo(() => hasStoredLayout(nodes), [nodes]);
  const floor = useMemo(() => (stored ? storedFloor(nodes) : autoLayout(nodes, edges)), [stored, nodes, edges]);
  const itemById = useMemo(() => new Map(floor.items.map(i => [i.id, i])), [floor]);
  const occupied = useMemo(() => new Map(floor.items.map(i => [cellKey(i.col, i.row), i.id])), [floor]);
  const { machine, beltState } = useMemo(() => computeStates(floor, resetCount, leverParkedIds), [floor, resetCount, leverParkedIds]);

  const unplaced = useMemo(
    () => (stored ? Object.values(nodes).filter(n => n.type === 'routine' && !isLever(n) && !isPlaced(n)).sort((a, b) => a.label.localeCompare(b.label)) : []),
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
    const padTop = 90, pad = 40;
    // Never shrink below legible size: big floors start at the top-left and you pan from there.
    const scale = Math.min(1.1, Math.max(0.62, Math.min((rect.width - pad * 2) / w, (rect.height - padTop - pad - 60) / h)));
    setVp({ scale, x: Math.max(pad, (rect.width - w * scale) / 2), y: padTop + Math.max(0, (rect.height - padTop - 60 - h * scale) / 2) });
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
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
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
    if (!window.confirm('Re-tidy every routine into tree order? Routine belts are rebuilt from the Star Map; levers keep their spot if it is free.')) return;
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
      const other = Object.values(ns).find(n => n.id !== id && n.factoryX === col && n.factoryY === row && (n.type === 'routine' || isLever(n)));
      if (other) out[other.id] = { ...other, factoryX: me.factoryX, factoryY: me.factoryY };
      out[id] = { ...me, factoryX: col, factoryY: row };
      return out;
    });
  }, [mutateNodes]);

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

  const unplace = useCallback((id: string) => {
    mutateNodes(ns => {
      const out = stripBeltsTo(ns, id);
      if (out[id]) out[id] = { ...out[id], factoryX: null, factoryY: null, factoryOut: null };
      return out;
    });
    setSelected(null);
  }, [mutateNodes]);

  const deleteLever = useCallback((id: string) => {
    mutateNodes(ns => { const out = stripBeltsTo(ns, id); delete out[id]; return out; });
    setSelected(null);
  }, [mutateNodes]);

  const rename = useCallback((id: string, label: string) => {
    mutateNodes(ns => (ns[id] ? { ...ns, [id]: { ...ns[id], label } } : ns));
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
      mutateNodes(ns => (ns[id] ? { ...ns, [id]: { ...ns[id], factoryX: cell.col, factoryY: cell.row } } : ns));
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
    const id = addNode('routine', spot.x, spot.y, label, { factoryX: cell.col, factoryY: cell.row, factoryOut: [] });
    if (id) setSelected(id);
  }, [materialize, addNode, toWorld, occupied, starMapSpot]);

  // ------------------------------------------------------------------ pointer gestures
  const onFloorPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as HTMLElement).closest('[data-tray], [data-ui]')) return;
    gestureRef.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vp.x, vy: vp.y, moved: false };
    setPanning(true);
  };

  const onItemPointerDown = useCallback((e: React.PointerEvent, t: PointerTarget) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (t.part === 'output' && !build) {
      const lever = nodes[t.id];
      pullLever(t.id, lever?.leverChoice === t.port ? null : t.port);
      return;
    }
    if (t.part === 'port') {
      materialize();
      const w = toWorld(e.clientX, e.clientY);
      gestureRef.current = { kind: 'belt', from: t.id, port: t.port };
      setBeltDraft({ from: t.id, port: t.port, x: w.x, y: w.y });
      return;
    }
    gestureRef.current = { kind: 'press', id: t.id, sx: e.clientX, sy: e.clientY };
  }, [build, nodes, pullLever, materialize, toWorld]);

  const startPlace = useCallback((e: React.PointerEvent, place: 'routine' | 'lever', id: string | null, label: string) => {
    e.preventDefault();
    gestureRef.current = { kind: 'place', place, id, label };
    setGhost({ label, lever: place === 'lever', x: e.clientX, y: e.clientY });
  }, []);

  // latest handlers for the window listeners
  const handlers = useRef({ move: (_e: PointerEvent) => {}, up: (_e: PointerEvent) => {} });
  handlers.current.move = (e: PointerEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    if (g.kind === 'pan') {
      if (Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) > 3) g.moved = true;
      setVp(v => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy }));
    } else if (g.kind === 'press') {
      if (Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) > 6) {
        if (build) {
          materialize();
          gestureRef.current = { kind: 'drag', id: g.id, sx: g.sx, sy: g.sy };
        } else {
          gestureRef.current = { kind: 'pan', sx: g.sx, sy: g.sy, vx: vp.x, vy: vp.y, moved: true };
          setPanning(true);
        }
      }
    } else if (g.kind === 'drag') {
      setDrag({ id: g.id, dx: (e.clientX - g.sx) / vp.scale, dy: (e.clientY - g.sy) / vp.scale });
    } else if (g.kind === 'belt') {
      const w = toWorld(e.clientX, e.clientY);
      setBeltDraft(d => (d ? { ...d, x: w.x, y: w.y } : d));
    } else if (g.kind === 'place') {
      setGhost(gh => (gh ? { ...gh, x: e.clientX, y: e.clientY } : gh));
    }
  };
  handlers.current.up = (e: PointerEvent) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    setPanning(false);
    if (!g) return;
    if (g.kind === 'pan') {
      if (!g.moved && build) setSelected(null);
    } else if (g.kind === 'press') {
      const it = itemById.get(g.id);
      if (!it) return;
      if (build) setSelected(g.id);
      else if (it.lever) {
        const outs = it.node.leverOutputs ?? [];
        if (outs.length) {
          const i = outs.findIndex(o => o.id === it.node.leverChoice);
          pullLever(g.id, outs[(i + 1) % outs.length].id);
        }
      } else toggleNodeCheck(g.id);
    } else if (g.kind === 'drag') {
      const it = itemById.get(g.id);
      setDrag(null);
      if (!it) return;
      const dc = Math.round((e.clientX - g.sx) / vp.scale / CELL_W);
      const dr = Math.round((e.clientY - g.sy) / vp.scale / CELL_H);
      moveItem(g.id, Math.max(0, it.col + dc), Math.max(0, it.row + dr));
      setSelected(g.id);
    } else if (g.kind === 'belt') {
      setBeltDraft(null);
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      let target = el?.closest('[data-machine]')?.getAttribute('data-machine') ?? null;
      if (!target) {
        const w = toWorld(e.clientX, e.clientY);
        target = occupied.get(cellKey(Math.floor(w.x / CELL_W), Math.floor(w.y / CELL_H))) ?? null;
      }
      if (target && target !== g.from) addBelt(g.from, g.port, target);
    } else if (g.kind === 'place') {
      setGhost(null);
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      if (!el || !floorRef.current?.contains(el) || el.closest('[data-tray], [data-ui]')) return;
      const w = toWorld(e.clientX, e.clientY);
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

  // ------------------------------------------------------------------ keyboard
  const toggleBuild = useCallback(() => {
    if (!build) materialize(); else setSelected(null);
    setBuild(b => !b);
  }, [build, materialize]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable], [role=dialog]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'b') toggleBuild();
      else if (e.key === 'l') setSheetOpen(o => !o);
      else if (e.key === 'f') fitView();
      else if (e.key === 'Escape') { if (selected) setSelected(null); else if (build) toggleBuild(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && build && selected) {
        if (isLever(nodes[selected])) deleteLever(selected); else unplace(selected);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleBuild, fitView, selected, build, nodes, deleteLever, unplace]);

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

  const selectedNode = selected ? nodes[selected] : null;
  const health = userLoading ? null : user?.health ?? null;
  const leverCount = floor.items.filter(i => i.lever).length;

  const beltDraftPath = (() => {
    if (!beltDraft) return null;
    const s = itemFor(beltDraft.from);
    if (!s) return null;
    const a = outPort(s, beltDraft.port);
    return `M${a.x},${a.y} H${a.x + 30} V${beltDraft.y} H${beltDraft.x}`;
  })();

  return (
    <div data-view="factory" className="relative h-full w-full overflow-hidden bg-background">
      <div
        ref={floorRef}
        className={cn('factory-floor absolute inset-0', panning && 'is-panning')}
        style={{
          backgroundPosition: `${vp.x}px ${vp.y}px`,
          ['--tile-w' as string]: `${CELL_W * vp.scale}px`,
          ['--tile-h' as string]: `${CELL_H * vp.scale}px`,
        }}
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
            const it = itemFor(drag.id);
            if (!it) return null;
            const col = Math.max(0, it.col + Math.round(drag.dx / CELL_W)), row = Math.max(0, it.row + Math.round(drag.dy / CELL_H));
            return <div className="pointer-events-none absolute rounded-xl border-2 border-dashed border-[hsl(var(--view-accent))] bg-[hsl(var(--view-accent)/0.1)]" style={{ left: col * CELL_W + 6, top: row * CELL_H + 6, width: CELL_W - 12, height: CELL_H - 12 }} />;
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
                  onPointerDown={build ? e => { e.stopPropagation(); removeBelt(b.from, b.to, b.port); } : undefined}
                >
                  <title>{build ? 'Click to remove this belt' : `${itemFor(b.from)?.node.label} → ${itemFor(b.to)?.node.label}`}</title>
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
              item: it, state: machine.get(it.id)!, build, selected: selected === it.id,
              drag: drag?.id === it.id ? { dx: drag.dx, dy: drag.dy } : null, onPointerDown: onItemPointerDown,
            };
            return it.lever
              ? <Lever key={it.id} {...common} />
              : <Machine key={it.id} {...common} damage={machineDamage(it.node, resetCount, leverParkedIds)} leverHint={leverHint.get(it.id)} />;
          })}
        </div>

        {!isLoading && floor.items.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="paper max-w-sm rounded-lg p-5 text-center">
              <div className="font-display text-2xl">An empty floor</div>
              <p className="mt-1 text-sm opacity-80">No routines yet. Switch to <b>Build</b> and type a routine name to drop your first machine.</p>
            </div>
          </div>
        )}
      </div>

      {/* overlays */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex items-start justify-between gap-3" data-ui>
        <Hud health={health} round={resetCount} left={stats.left} done={stats.done} damage={potentialDamage} unpulled={stats.unpulled} parked={stats.parked} />
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.92)] p-1 shadow-[var(--shadow-drop)]">
          <Button
            size="sm" variant={build ? 'default' : 'ghost'} onClick={toggleBuild}
            className={cn('gap-1.5', build ? 'bg-[hsl(var(--view-accent))] text-[hsl(24_30%_10%)] hover:bg-[hsl(var(--view-accent)/0.9)]' : 'text-stone-300')}
            title="Build mode (B)"
          >
            {build ? <Play className="h-4 w-4" /> : <Hammer className="h-4 w-4" />}{build ? 'Run' : 'Build'}
          </Button>
          <Button size="sm" variant={sheetOpen ? 'secondary' : 'ghost'} onClick={() => setSheetOpen(o => !o)} className="gap-1.5 text-stone-300" title="Run sheet (L)">
            <ListChecks className="h-4 w-4" />List
          </Button>
          <div className="mx-0.5 h-5 w-px bg-black/60" />
          <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-300" onClick={() => zoomAt(1 / 1.2)} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-300" onClick={() => zoomAt(1.2)} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className="h-8 w-8 text-stone-300" onClick={fitView} aria-label="Fit floor (F)" title="Fit floor (F)"><Maximize className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 top-24 z-20 flex" data-ui>
        <AnimatePresence>
          {build && <BuildTray unplaced={unplaced} onStartPlace={startPlace} onCreateRoutine={createRoutine} onAutoLayout={relayout} />}
        </AnimatePresence>
        {!build && stored && unplaced.length > 0 && (
          <button
            type="button" onClick={toggleBuild}
            className="pointer-events-auto self-end rounded-md border border-black/60 bg-[hsl(24_10%_9%/0.92)] px-3 py-1.5 text-xs text-amber-200 shadow-[var(--shadow-drop)]"
          >
            {unplaced.length} routine{unplaced.length === 1 ? '' : 's'} not on the floor yet · Build
          </button>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-36 right-3 top-24 z-20 flex flex-col items-end gap-3" data-ui>
        <AnimatePresence>
          {build && selectedNode && (
            <Inspector
              node={selectedNode}
              outgoing={(selectedNode.factoryOut ?? []).map(b => ({ to: b.to, port: b.port ?? null })).filter(b => nodes[b.to])}
              labelOf={id => nodes[id]?.label ?? '?'}
              onRename={l => rename(selectedNode.id, l)}
              onClose={() => setSelected(null)}
              onUnplace={() => unplace(selectedNode.id)}
              onDeleteLever={() => deleteLever(selectedNode.id)}
              onSetOutputs={outs => setOutputs(selectedNode.id, outs)}
              onRemoveBelt={(to, port) => removeBelt(selectedNode.id, to, port)}
            />
          )}
          {sheetOpen && !(build && selectedNode) && (
            <RunSheet rows={sheetRows} onToggle={toggleNodeCheck} onPull={pullLever} onClose={() => setSheetOpen(false)} />
          )}
        </AnimatePresence>
      </div>

      <div className="absolute bottom-4 right-4 z-20" data-ui>
        <NextRoundButton
          damage={potentialDamage}
          left={stats.left}
          levers={leverCount}
          onReset={withDamage => (withDamage ? manualDailyReset() : manualDailyResetNoDamage())}
        />
      </div>

      {build && !isLoading && floor.items.length > 0 && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-stone-300" data-ui>
          Build mode · drag machines to move · drag the orange dot to lay a belt · click a belt to remove · Esc to finish
        </div>
      )}

      {ghost && (
        <div
          className="pointer-events-none fixed z-50 flex items-center justify-center rounded-[10px] border border-[hsl(var(--view-accent))] bg-[hsl(30_6%_22%)] px-3 text-sm font-semibold text-stone-100 shadow-[var(--shadow-drop)]"
          style={{ left: ghost.x - (MACHINE_W * vp.scale) / 2, top: ghost.y - (MACHINE_H * vp.scale) / 2, width: MACHINE_W * vp.scale, height: MACHINE_H * vp.scale, transform: 'rotate(-2deg)' }}
        >
          <span className="truncate">{ghost.lever ? 'Lever' : ghost.label}</span>
        </div>
      )}
    </div>
  );
}

function stripBeltsTo(ns: Record<string, SkillNode>, id: string) {
  const out = { ...ns };
  for (const n of Object.values(ns)) {
    if (n.factoryOut?.some(b => b.to === id)) out[n.id] = { ...n, factoryOut: n.factoryOut.filter(b => b.to !== id) };
  }
  return out;
}
