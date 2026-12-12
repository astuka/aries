// The sphere-grid canvas: SVG with pan/zoom, crystal nodes, energy paths and level-up bursts.
// Encoding: hue = category, lightness = level, chroma = sharpness (rust greys a node), glow = practised recently.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Lock, Star } from 'lucide-react';
import { nodeColour, type ComputedNode, type SkillParams } from '@/lib/skills';
import { iconFor } from './icons';
import { layout, bounds, SIZE, RING, type Pt } from './layout';
import type { SkillLink } from './api';
import { bottomCalc, useMapGestures } from './mobile';

export type Burst = { key: number; id: string; level: number };
export type View = { tx: number; ty: number; k: number };
type Tool = 'select' | 'connect';

type Props = {
  nodes: Record<string, ComputedNode>;
  links: SkillLink[];
  params: SkillParams;
  selectedIds: string[];
  onSelect: (id: string | null) => void;
  onSelectIds: (ids: string[]) => void;
  onToggleSelect: (id: string) => void;
  editing: boolean;
  tool: Tool;
  connectFrom: string | null;
  onConnectPick: (id: string) => void;
  onMoveMany: (moves: Record<string, Pt>) => void;
  bursts: Burst[];
  core: { hours: number; days: number; levels: number };
  fitSignal: number;
  focusId: string | null;
  /** Detail card is a bottom sheet (phones / iPad portrait) rather than a right-hand panel. */
  sheet?: boolean;
  /** Narrow phone: bigger on-screen labels, categories always labelled. */
  narrow?: boolean;
  /** Touch device: cheaper glow (gradients instead of blur filters), 44px hit targets. */
  lite?: boolean;
  /** Height of the floating top bar (px), so fit/focus keep nodes out from under it. */
  topInset?: number;
  /** Width of the side detail panel when it is open (px). */
  panelWidth?: number;
};

const hexPath = (r: number) => Array.from({ length: 6 }, (_, i) => {
  const a = Math.PI / 6 + (i * Math.PI) / 3;
  return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
}).join('') + 'Z';
const diamond = (r: number) => `M0,${-r} L${r},0 L0,${r} L${-r},0 Z`;
const octPath = (r: number) => Array.from({ length: 8 }, (_, i) => {
  const a = Math.PI / 8 + (i * Math.PI) / 4;
  return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
}).join('') + 'Z';

/** Curved arc for extra links: bows away from the centre so it doesn't cut through the core. */
function arc(a: Pt, b: Pt) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len, ny = dx / len;
  if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
  const bow = Math.min(420, len * 0.35) + (Math.hypot(mx, my) < 200 ? 200 : 0);
  return `M${a.x},${a.y} Q${mx + nx * bow},${my + ny * bow} ${b.x},${b.y}`;
}

/** Evenly spaced beads along a path (sphere-grid minor nodes), skipping the ends under the nodes. */
function beads(a: Pt, b: Pt, step: number, padA: number, padB: number): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const span = len - padA - padB; if (span < step * 0.8) return [];
  const n = Math.max(1, Math.round(span / step)); const out: Pt[] = [];
  for (let i = 0; i <= n; i++) { const t = (padA + (span * i) / n) / len; out.push({ x: a.x + dx * t, y: a.y + dy * t }); }
  return out;
}

// Deterministic star field.
const STARS = (() => {
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 260 }, () => ({ x: (rnd() - 0.5) * 4200, y: (rnd() - 0.5) * 4200, r: rnd() * 1.6 + 0.3, o: rnd() * 0.5 + 0.1 }));
})();

export function Constellation(p: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const reduce = useReducedMotion();
  const [view, setView] = useState<View>({ tx: 0, ty: 0, k: 0.6 });
  const [dragPos, setDragPos] = useState<Record<string, Pt>>({});
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [spacePan, setSpacePan] = useState(false);
  const spaceRef = useRef(false);
  const [hover, setHover] = useState<string | null>(null);
  const selectedSet = useMemo(() => new Set(p.selectedIds), [p.selectedIds]);
  const singleSelected = p.selectedIds.length === 1 ? p.selectedIds[0] : null;
  const gesture = useRef<
    | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number; moved: boolean; slop: number }
    | { kind: 'marquee'; sx: number; sy: number; x0: number; y0: number; additive: boolean; base: string[]; moved: boolean; slop: number }
    | { kind: 'node'; id: string; dragIds: string[]; origins: Record<string, Pt>; shift: boolean; sx: number; sy: number; moved: boolean; slop: number; vx: number; vy: number }
    | null
  >(null);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
      spaceRef.current = true; setSpacePan(true);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') { spaceRef.current = false; setSpacePan(false); } };
    const blur = () => { spaceRef.current = false; setSpacePan(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);
  const viewRef = useRef(view);
  viewRef.current = view;
  const topInset = p.topInset ?? 70;
  const panelW = p.panelWidth ?? 380;
  const mg = useMapGestures(svgRef, {
    getView: () => ({ x: viewRef.current.tx, y: viewRef.current.ty, k: viewRef.current.k }),
    setView: (v) => setView({ tx: v.x, ty: v.y, k: v.k }),
    clampK: (k) => Math.min(2.5, Math.max(0.08, k)),
    onPinchStart: () => { gesture.current = null; setDragPos({}); setMarquee(null); },
    onDoubleTap: (_x, _y, t) => !!(t as Element | null)?.closest?.('g[data-skill]'),
  });

  const { pos: basePos, edges } = useMemo(() => layout(p.nodes), [p.nodes]);
  const pos = useMemo(() => ({ ...basePos, ...dragPos }), [basePos, dragPos]);
  useEffect(() => { setDragPos({}); }, [p.nodes]);

  const fit = useCallback(() => {
    const el = svgRef.current; if (!el) return;
    const b = bounds(basePos);
    const bottom = 60 + cssPx(el, '--app-bottom-inset'); // legend / zoom buttons / tab bar
    const w = el.clientWidth - (p.narrow ? 16 : 0), h = el.clientHeight - topInset - bottom;
    const k = Math.min(1.2, Math.max(p.narrow ? 0.08 : 0.2, Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY))));
    setView({ k, tx: el.clientWidth / 2 - ((b.minX + b.maxX) / 2) * k, ty: topInset + h / 2 - ((b.minY + b.maxY) / 2) * k });
  }, [basePos, p.narrow, topInset]);
  const fitted = useRef(false);
  useEffect(() => { if (!fitted.current && Object.keys(basePos).length) { fitted.current = true; fit(); } }, [basePos, fit]);
  useEffect(() => { if (p.fitSignal) fit(); }, [p.fitSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = svgRef.current; if (!p.focusId || !el || !pos[p.focusId]) return;
    const q = pos[p.focusId]; const k = Math.max(view.k, p.narrow ? 0.6 : 0.85);
    // Keep the node clear of the detail card: left of the side panel, or above the bottom sheet.
    if (p.sheet) setView({ k, tx: el.clientWidth / 2 - q.x * k, ty: Math.max(topInset + 40, el.clientHeight * 0.27) - q.y * k });
    else setView({ k, tx: (el.clientWidth - panelW) / 2 - q.x * k, ty: el.clientHeight / 2 - q.y * k });
  }, [p.focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep a newly selected node out from under the detail card.
  useEffect(() => {
    const el = svgRef.current; if (!singleSelected || !el || !pos[singleSelected]) return;
    const q = pos[singleSelected]; const sx = q.x * view.k + view.tx; const sy = q.y * view.k + view.ty;
    if (p.sheet) {
      // Bottom sheet covers the lower half: lift the node into the visible top part.
      const limit = el.clientHeight * 0.42;
      if (sy > limit || sy < topInset) setView((v) => ({ ...v, ty: v.ty - (sy - Math.max(topInset + 40, el.clientHeight * 0.27)) }));
      return;
    }
    const limit = el.clientWidth - panelW - 120;
    if (sx > limit) setView((v) => ({ ...v, tx: v.tx - (sx - limit) - 40 }));
  }, [singleSelected]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel zoom around the cursor (non-passive so the page never scrolls).
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
      setView((v) => {
        // ctrl+wheel = trackpad pinch in Chromium; it sends small deltas, so give it more gain.
        const k = Math.min(2.5, Math.max(0.08, v.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
        return { k, tx: mx - ((mx - v.tx) / v.k) * k, ty: my - ((my - v.ty) / v.k) * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (f: number) => {
    const el = svgRef.current; if (!el) return;
    const mx = el.clientWidth / 2, my = el.clientHeight / 2;
    setView((v) => { const k = Math.min(2.5, Math.max(0.08, v.k * f)); return { k, tx: mx - ((mx - v.tx) / v.k) * k, ty: my - ((my - v.ty) / v.k) * k }; });
  };

  const toWorld = (clientX: number, clientY: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.tx) / v.k, y: (clientY - r.top - v.ty) / v.k };
  };

  // Finger presses wobble more than a mouse: a bigger slop keeps taps as taps and pans as pans.
  const slopFor = (e: RPointerEvent) => (e.pointerType === 'mouse' ? 4 : 9);
  const onBgDown = (e: RPointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (mg.busy()) return;
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    const doMarquee = p.editing && p.tool === 'select' && e.button === 0 && e.pointerType === 'mouse' && !spaceRef.current;
    if (doMarquee) {
      const w = toWorld(e.clientX, e.clientY);
      gesture.current = {
        kind: 'marquee', sx: e.clientX, sy: e.clientY, x0: w.x, y0: w.y,
        additive: e.shiftKey || e.ctrlKey || e.metaKey, base: [...p.selectedIds], moved: false, slop: slopFor(e),
      };
    } else {
      gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.tx, oy: view.ty, moved: false, slop: slopFor(e) };
    }
  };
  const onNodeDown = (e: RPointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (mg.busy()) return;
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    const shift = e.shiftKey || e.ctrlKey || e.metaKey;
    const dragIds = p.editing && p.tool === 'select' && !shift && selectedSet.has(id) && p.selectedIds.length > 1
      ? p.selectedIds.filter((x) => Boolean(pos[x]))
      : [id];
    const origins: Record<string, Pt> = {};
    for (const did of dragIds) if (pos[did]) origins[did] = { ...pos[did] };
    gesture.current = { kind: 'node', id, dragIds, origins, shift, sx: e.clientX, sy: e.clientY, moved: false, slop: slopFor(e), vx: viewRef.current.tx, vy: viewRef.current.ty };
  };
  const onMove = (e: RPointerEvent) => {
    const g = gesture.current; if (!g) return;
    if (mg.busy()) { gesture.current = null; setDragPos({}); setMarquee(null); return; }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (Math.abs(dx) + Math.abs(dy) > g.slop) g.moved = true;
    if (!g.moved) return;
    if (g.kind === 'marquee') {
      const w = toWorld(e.clientX, e.clientY);
      setMarquee({ x1: g.x0, y1: g.y0, x2: w.x, y2: w.y });
      const minX = Math.min(g.x0, w.x), maxX = Math.max(g.x0, w.x);
      const minY = Math.min(g.y0, w.y), maxY = Math.max(g.y0, w.y);
      const hits: string[] = [];
      for (const n of Object.values(p.nodes)) {
        const q = pos[n.id]; if (!q) continue;
        const r = SIZE[n.kind];
        if (q.x + r >= minX && q.x - r <= maxX && q.y + r >= minY && q.y - r <= maxY) hits.push(n.id);
      }
      p.onSelectIds(g.additive ? [...new Set([...g.base, ...hits])] : hits);
      return;
    }
    // Dragging a node that can't move (not editing / connect tool) pans the map instead.
    if (g.kind === 'node' && (!p.editing || p.tool !== 'select')) { gesture.current = { kind: 'pan', sx: g.sx, sy: g.sy, ox: g.vx, oy: g.vy, moved: true, slop: g.slop }; return; }
    if (g.kind === 'pan') { setView((v) => ({ ...v, tx: g.ox + dx, ty: g.oy + dy })); return; }
    const ddx = dx / viewRef.current.k, ddy = dy / viewRef.current.k;
    const next: Record<string, Pt> = {};
    for (const did of g.dragIds) {
      const o = g.origins[did];
      if (o) next[did] = { x: o.x + ddx, y: o.y + ddy };
    }
    setDragPos(next);
  };
  const onUp = () => {
    const g = gesture.current; gesture.current = null; if (!g) return;
    if (g.kind === 'marquee') { setMarquee(null); if (!g.moved && !g.additive) p.onSelectIds([]); return; }
    if (g.kind === 'pan') { if (!g.moved) p.onSelectIds([]); return; }
    if (g.moved && p.editing && p.tool === 'select') {
      const moves: Record<string, Pt> = {};
      for (const did of g.dragIds) {
        const q = dragPos[did];
        if (q) moves[did] = { x: Math.round(q.x), y: Math.round(q.y) };
      }
      if (Object.keys(moves).length) p.onMoveMany(moves);
      return;
    }
    if (!g.moved) {
      if (p.editing && p.tool === 'connect') p.onConnectPick(g.id);
      else if (p.editing && g.shift) p.onToggleSelect(g.id);
      else p.onSelect(g.id);
    }
  };

  const list = Object.values(p.nodes);
  // Zoom-dependent sizes use a quantised zoom (4 steps per doubling) so the memoised scene below only
  // re-renders at those steps while pinching; panning never re-renders it (only the group transform changes).
  const kq = Math.pow(2, Math.round(Math.log2(view.k) * 4) / 4);
  // Phones: categories always labelled; skills once zoomed in enough that they don't collide.
  const showLabels = p.narrow ? kq > 0.26 : kq > 0.22;
  const showMileLabels = kq > 0.6;
  // Labels keep a readable on-screen size when zoomed out (world size grows as you zoom out).
  const ls = p.narrow ? Math.min(3.6, Math.max(0.6, 0.95 / kq)) : Math.min(2.4, Math.max(0.55, 0.8 / kq));
  const halos = useMemo(() => (p.lite ? [...new Set(Object.values(p.nodes).map((n) => Math.round(n.hueResolved)))] : []), [p.lite, p.nodes]);
  const stars = useMemo(() => STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="oklch(0.9 0.03 280)" opacity={s.o} pointerEvents="none" />), []);

  const edgeEls = useMemo(() => [
    ...edges.map((e) => ({ ...e, key: `${e.from}>${e.to}` })),
    ...p.links.filter((l) => p.nodes[l.a] && p.nodes[l.b]).map((l) => ({ from: l.a, to: l.b, kind: 'link' as const, key: `link:${l.id}`, linkId: l.id })),
  ], [edges, p.links, p.nodes]);


  const scene = useMemo(() => (<>
          <rect x={-2400} y={-2400} width={4800} height={4800} fill="url(#sk-hex)" pointerEvents="none" />
          {stars}

          {/* Orbits through the category ring (PoE class-start ring / sphere-grid rails) */}
          <g pointerEvents="none" fill="none">
            <circle r={RING} stroke="oklch(0.55 0.06 290 / 0.10)" strokeWidth={26} />
            <circle r={RING} stroke="oklch(0.7 0.08 290 / 0.16)" strokeWidth={1} strokeDasharray="1 9" />
            <circle r={RING * 1.62} stroke="oklch(0.7 0.06 290 / 0.07)" strokeWidth={1} strokeDasharray="2 14" />
          </g>
          {/* Paths: a dark groove with an inner energy line in the child's colour. */}
          <g pointerEvents="none">
            {edgeEls.map((e) => {
              const a = e.from === '__core' ? { x: 0, y: 0 } : pos[e.from];
              const b = pos[e.to]; if (!a || !b) return null;
              const child = p.nodes[e.to]; const parent = p.nodes[e.from];
              const target = e.kind === 'link' ? (parent?.stats.xp ?? 0) > 0 && (child?.stats.xp ?? 0) > 0 : child.kind === 'milestone' ? child.status === 'achieved' : child.stats.xp > 0;
              const hue = child?.hueResolved ?? 280;
              const glow = child ? Math.max(child.stats.glow, child.kind === 'milestone' ? 0 : 0) : 0;
              const w = e.kind === 'core' ? 5 : e.kind === 'link' ? 2 : 3.2;
              return (
                <g key={e.key}>
                  {e.kind === 'link' ? (
                    <path d={arc(a, b)} fill="none" stroke={target ? `oklch(0.78 0.08 ${hue})` : 'oklch(0.45 0.02 280)'} strokeWidth={2.5} strokeDasharray="2 9" strokeLinecap="round" opacity={0.85} />
                  ) : <>
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="oklch(0.07 0.01 280)" strokeWidth={w + 8} strokeLinecap="round" />
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={target ? `oklch(${0.55 + 0.25 * glow} ${0.06 + 0.1 * glow} ${hue})` : 'oklch(0.3 0.02 280)'}
                      strokeWidth={w} strokeLinecap="round" opacity={target ? 0.95 : 0.6} />
                  </>}
                  {e.kind !== 'link' && beads(a, b, e.kind === 'core' ? 46 : 34, e.kind === 'core' ? 80 : SIZE[parent?.kind ?? 'skill'] + 6, SIZE[child.kind] + 8).map((q, i) => (
                    <circle key={i} cx={q.x} cy={q.y} r={e.kind === 'core' ? 4 : 3} fill={target ? `oklch(${0.7 + 0.2 * glow} ${0.08 + 0.08 * glow} ${hue})` : 'oklch(0.32 0.02 280)'}
                      stroke="oklch(0.07 0.01 280)" strokeWidth={1.5} />
                  ))}
                  {target && glow > 0.25 && !reduce && e.kind !== 'link' && (
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={`oklch(0.93 0.12 ${hue})`} strokeWidth={w * 0.7} strokeLinecap="round"
                      strokeDasharray="4 26" className="sk-flow" opacity={glow} />
                  )}
                </g>
              );
            })}
          </g>

          {/* Centre core */}
          <g pointerEvents="none">
            <circle r={92} fill="none" stroke="oklch(0.7 0.1 290 / 0.25)" strokeWidth={1} strokeDasharray="2 6" className={reduce ? '' : 'sk-spin'} />
            <circle r={70} fill="oklch(0.16 0.04 290)" stroke="oklch(0.72 0.12 290 / 0.7)" strokeWidth={2} />
            <path d={hexPath(52)} fill="oklch(0.3 0.08 290)" stroke="oklch(0.85 0.1 290 / 0.6)" strokeWidth={1.5} />
            <path d={hexPath(52)} fill="url(#sk-facet)" />
            <text y={-6} textAnchor="middle" className="font-display" fontSize={26} fill="oklch(0.96 0.03 290)">{Math.round(p.core.hours).toLocaleString()}</text>
            <text y={14} textAnchor="middle" fontSize={11} letterSpacing={2} fill="oklch(0.8 0.05 290)">HOURS</text>
            <text y={36} textAnchor="middle" fontSize={13} fill="oklch(0.78 0.04 290)">{p.core.days} days · Σ Lv {p.core.levels}</text>
          </g>

          {/* Nodes, milestones first so skills draw over chain ends */}
          {[...list].sort((a, b) => (a.kind === 'milestone' ? 0 : a.kind === 'skill' ? 1 : 2) - (b.kind === 'milestone' ? 0 : b.kind === 'skill' ? 1 : 2)).map((n) => {
            const q = pos[n.id]; if (!q) return null;
            const isSel = selectedSet.has(n.id);
            return (
              <g key={n.id} transform={`translate(${q.x},${q.y})`} data-skill={n.name} data-skill-id={n.id} data-selected={isSel ? 'true' : undefined}
                onPointerDown={(e) => onNodeDown(e, n.id)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(n.id); }} onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                style={{ cursor: p.editing && p.tool === 'select' ? 'move' : 'pointer' }}>
                {/* finger-sized hit area (>= 44px on screen, capped so neighbours stay tappable) */}
                {p.lite && <circle r={Math.min(SIZE[n.kind] * 2.2, Math.max(SIZE[n.kind] + 8, 22 / kq))} fill="transparent" />}
                <NodeShape n={n} icon={rootIcon(p.nodes, n)} ls={ls} params={p.params} selected={isSel} hovered={hover === n.id} connecting={p.connectFrom === n.id}
                  showLabel={n.kind === 'milestone' ? showMileLabels || hover === n.id || isSel : n.kind === 'category' && p.narrow ? true : showLabels} reduce={!!reduce} lite={!!p.lite} />
              </g>
            );
          })}

          {/* Level-up bursts */}
          <AnimatePresence>
            {p.bursts.map((b) => {
              const q = pos[b.id]; const n = p.nodes[b.id]; if (!q || !n) return null;
              const hue = n.hueResolved; const r0 = SIZE[n.kind]; const big = Math.max(1, ls * 1.3);
              return (
                <g key={b.key} transform={`translate(${q.x},${q.y})`} pointerEvents="none">
                  {/* ignition: the crystal flares white-hot, then settles into its new colour */}
                  <motion.circle r={r0 * (p.lite ? 3 : 2.2) * big} fill={p.lite ? `url(#sk-halo-${Math.round(hue)})` : `oklch(0.95 0.12 ${hue})`} filter={p.lite ? undefined : 'url(#sk-glow)'}
                    initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: reduce ? 0.01 : 1.8, ease: 'easeOut' }} />
                  <motion.circle r={r0 * 1.05} fill="oklch(0.99 0.03 90)"
                    initial={{ opacity: 0.95 }} animate={{ opacity: 0 }} transition={{ duration: reduce ? 0.01 : 0.9, ease: 'easeIn' }} />
                  {[0, 0.16, 0.32].map((d, i) => (
                    <motion.circle key={i} r={r0} fill="none" stroke={`oklch(0.92 0.15 ${hue})`} strokeWidth={(5 - i) * big * 0.8}
                      initial={{ r: r0, opacity: 0.95 }} animate={{ r: r0 * (2.6 + i * 1.2) * big, opacity: 0 }} exit={{ opacity: 0 }}
                      transition={{ duration: reduce ? 0.01 : 1.4, delay: reduce ? 0 : d, ease: 'easeOut' }} />
                  ))}
                  {/* crystal shards */}
                  {Array.from({ length: p.lite ? 6 : 10 }, (_, i) => {
                    const a = (i / (p.lite ? 6 : 10)) * Math.PI * 2 + 0.3; const c = Math.cos(a), s = Math.sin(a);
                    return (
                      <motion.path key={`s${i}`} d={`M0,${-3 * big} L${10 * big},0 L0,${3 * big} L${-4 * big},0 Z`} fill={`oklch(0.94 0.12 ${hue})`}
                        initial={{ x: c * r0, y: s * r0, rotate: (a * 180) / Math.PI, opacity: 1, scale: 1 }} animate={{ x: c * r0 * 4.2 * big, y: s * r0 * 4.2 * big, rotate: (a * 180) / Math.PI, opacity: 0, scale: 0.4 }}
                        transition={{ duration: reduce ? 0.01 : 1.1, ease: [0.2, 0.8, 0.3, 1] }} />
                    );
                  })}
                  <motion.text textAnchor="middle" className="font-display" fontSize={34 * Math.max(1, ls)} fill={`oklch(0.97 0.08 ${hue})`} stroke="oklch(0.1 0.02 280)" strokeWidth={4} paintOrder="stroke"
                    initial={{ y: -r0 - 10, opacity: 0, scale: 0.6 }} animate={{ y: -r0 - 46 * Math.max(1, ls), opacity: [0, 1, 1, 0], scale: [0.6, 1.15, 1, 1] }} transition={{ duration: reduce ? 0.01 : 2.4, ease: 'easeOut' }}>
                    LEVEL {b.level}
                  </motion.text>
                </g>
              );
            })}
          </AnimatePresence>
  </>), // eslint-disable-next-line react-hooks/exhaustive-deps
  [edgeEls, pos, p.nodes, p.params, selectedSet, p.connectFrom, p.editing, p.tool, p.lite, p.bursts, p.core, hover, ls, kq, showLabels, showMileLabels, reduce, stars]);

  return (
    <div className="relative h-full w-full">
      <svg
        ref={svgRef}
        className="sk-map h-full w-full touch-none select-none"
        style={{ cursor: gesture.current?.kind === 'pan' ? 'grabbing' : p.editing && p.tool === 'select' && !spacePan ? 'crosshair' : 'grab' }}
        onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        role="application" aria-label="Skill tree constellation"
      >
        <defs>
          <radialGradient id="sk-vignette" cx="50%" cy="50%" r="75%">
            <stop offset="0%" stopColor="oklch(0.2 0.04 290)" />
            <stop offset="60%" stopColor="oklch(0.13 0.025 285)" />
            <stop offset="100%" stopColor="oklch(0.08 0.015 280)" />
          </radialGradient>
          <filter id="sk-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="14" /></filter>
          <filter id="sk-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" /></filter>
          <radialGradient id="sk-facet" cx="35%" cy="30%" r="80%">
            <stop offset="0%" stopColor="white" stopOpacity="0.55" />
            <stop offset="45%" stopColor="white" stopOpacity="0.06" />
            <stop offset="100%" stopColor="black" stopOpacity="0.35" />
          </radialGradient>
          {halos.map((h) => (
            <radialGradient key={h} id={`sk-halo-${h}`}>
              <stop offset="0%" stopColor={`oklch(0.85 0.15 ${h})`} stopOpacity={0.9} />
              <stop offset="45%" stopColor={`oklch(0.8 0.15 ${h})`} stopOpacity={0.35} />
              <stop offset="100%" stopColor={`oklch(0.8 0.15 ${h})`} stopOpacity={0} />
            </radialGradient>
          ))}
          <pattern id="sk-hex" width="56" height="97" patternUnits="userSpaceOnUse" patternTransform="scale(1.4)">
            <path d="M28 0 L56 16 L56 48 L28 64 L0 48 L0 16 Z M28 64 L28 97" fill="none" stroke="oklch(0.6 0.08 290 / 0.06)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#sk-vignette)" onPointerDown={onBgDown} />
        <g transform={`translate(${view.tx},${view.ty}) scale(${view.k})`}>
          {scene}
          {marquee && (
            <rect
              data-testid="marquee-box"
              x={Math.min(marquee.x1, marquee.x2)}
              y={Math.min(marquee.y1, marquee.y2)}
              width={Math.abs(marquee.x2 - marquee.x1)}
              height={Math.abs(marquee.y2 - marquee.y1)}
              fill="hsl(var(--view-accent) / 0.14)"
              stroke="hsl(var(--view-accent))"
              strokeWidth={2 / view.k}
              strokeDasharray={`${6 / view.k} ${4 / view.k}`}
              pointerEvents="none"
            />
          )}
        </g>
      </svg>

      {/* Zoom controls */}
      <div className="absolute left-4 flex flex-col gap-1 rounded-md border border-border/60 bg-black/40 p-1 text-sm" style={{ backdropFilter: 'none', bottom: bottomCalc(16) }}>
        <button className="sk-zoom tactile h-8 w-8 rounded text-foreground/80 hover:bg-white/10" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
        <button className="sk-zoom tactile h-8 w-8 rounded text-foreground/80 hover:bg-white/10" onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</button>
        <button className="sk-zoom sk-zoom-fit tactile h-8 w-8 rounded text-[10px] text-foreground/80 hover:bg-white/10" onClick={fit} aria-label="Fit all">FIT</button>
      </div>
    </div>
  );
}

/** A CSS length custom property (e.g. the shell's --app-bottom-inset) in px; 0 when unset. */
function cssPx(el: Element, name: string) {
  const v = parseFloat(getComputedStyle(el).getPropertyValue(name));
  return Number.isFinite(v) ? v : 0;
}

function rootIcon(nodes: Record<string, ComputedNode>, n: ComputedNode) {
  let cur = n; let g = 0;
  while (cur.parent_id && nodes[cur.parent_id] && g++ < 30) { if (cur.icon) break; cur = nodes[cur.parent_id]; }
  return iconFor(cur.name, cur.icon);
}

function NodeShape({ n, icon: Icon, ls, params, selected, hovered, connecting, showLabel, reduce, lite }: {
  n: ComputedNode; icon: ReturnType<typeof iconFor>; ls: number; params: SkillParams; selected: boolean; hovered: boolean; connecting: boolean; showLabel: boolean; reduce: boolean; lite: boolean;
}) {
  const s = n.stats; const hue = n.hueResolved; const r = SIZE[n.kind];
  const col = nodeColour(s, hue, params);
  const ring = selected || connecting ? `oklch(0.95 0.08 ${hue})` : hovered ? `oklch(0.85 0.08 ${hue})` : 'transparent';

  if (n.kind === 'milestone') {
    const st = n.status;
    const fill = st === 'achieved' ? `oklch(0.84 0.14 ${hue})` : st === 'available' ? `oklch(0.24 0.05 ${hue})` : 'oklch(0.17 0.01 280)';
    const stroke = st === 'achieved' ? `oklch(0.96 0.08 ${hue})` : st === 'available' ? `oklch(0.75 0.14 ${hue})` : 'oklch(0.42 0.02 280)';
    return (
      <g>
        {st === 'achieved' && (lite
          ? <circle r={r * 2.4} fill={`url(#sk-halo-${Math.round(hue)})`} opacity={0.55} />
          : <path d={diamond(r * 1.9)} fill={`oklch(0.8 0.15 ${hue})`} opacity={0.35} filter="url(#sk-glow)" />)}
        {st === 'available' && !reduce && <path d={diamond(r + 6)} fill="none" stroke={stroke} strokeWidth={1.5} className="sk-pulse" />}
        <path d={diamond(r + 5)} fill="none" stroke={ring} strokeWidth={2.5} />
        <path d={diamond(r)} fill={fill} stroke={stroke} strokeWidth={2} strokeDasharray={st === 'locked' ? '3 3' : undefined} />
        {st === 'achieved' && <path d={diamond(r)} fill="url(#sk-facet)" />}
        {st === 'locked'
          ? <Lock x={-6} y={-6} width={12} height={12} color="oklch(0.6 0.02 280)" strokeWidth={2.4} />
          : st === 'achieved' ? <Star x={-7} y={-7} width={14} height={14} color="oklch(0.25 0.05 60)" fill="oklch(0.25 0.05 60)" strokeWidth={1.5} />
            : <circle r={3} fill={stroke} />}
        {showLabel && (
          <text y={r + 6 + 11 * ls} textAnchor="middle" fontSize={13 * ls} fill={st === 'locked' ? 'oklch(0.6 0.02 280)' : `oklch(0.88 0.06 ${hue})`} stroke="oklch(0.1 0.02 280)" strokeWidth={3} paintOrder="stroke">
            {n.name}{st === 'locked' && n.unlock_level ? ` · Lv ${n.unlock_level}` : ''}
          </text>
        )}
      </g>
    );
  }

  const shape = n.kind === 'category' ? hexPath(r) : octPath(r);
  const dormant = s.xp <= 0;
  const progR = r + (n.kind === 'category' ? 10 : 7);
  const circ = 2 * Math.PI * progR;
  const rusty = !dormant && s.sharpness < 0.55;
  return (
    <g>
      {!dormant && s.glow > 0.05 && lite && (
        // Touch devices: a radial-gradient halo instead of a live Gaussian blur (much cheaper to repaint while panning).
        <circle r={r * 2.3} fill={`url(#sk-halo-${Math.round(hue)})`} opacity={0.25 + 0.6 * s.glow} className={!reduce && s.glow > 0.5 ? 'sk-breathe' : ''} />
      )}
      {!dormant && s.glow > 0.05 && !lite && (
        <circle r={r * 1.5} fill={`oklch(${Math.min(0.9, col.L + 0.1)} ${Math.max(0.1, col.C)} ${hue})`} opacity={0.15 + 0.55 * s.glow} filter="url(#sk-glow)" className={!reduce && s.glow > 0.5 ? 'sk-breathe' : ''} />
      )}
      {/* progress-to-next-level ring */}
      <circle r={progR} fill="none" stroke="oklch(0.1 0.01 280 / 0.8)" strokeWidth={n.kind === 'category' ? 5 : 4} />
      {!dormant && (
        <circle r={progR} fill="none" stroke={`oklch(0.88 0.13 ${hue})`} strokeWidth={n.kind === 'category' ? 5 : 4} strokeLinecap="round"
          strokeDasharray={`${(s.progress * circ).toFixed(1)} ${circ.toFixed(1)}`} transform="rotate(-90)" opacity={0.9} />
      )}
      <circle r={progR + 6} fill="none" stroke={ring} strokeWidth={2.5} />
      {rusty && <circle r={r + 3} fill="none" stroke="oklch(0.55 0.06 55)" strokeWidth={2} strokeDasharray="2 5" opacity={0.8} />}
      <path d={shape} fill={col.fill} stroke={col.stroke} strokeWidth={dormant ? 1.5 : 2} />
      <path d={shape} fill="url(#sk-facet)" opacity={dormant ? 0.35 : 1} />
      {n.kind === 'category' && <path d={hexPath(r * 0.62)} fill="none" stroke="white" strokeOpacity={0.12} strokeWidth={1} />}
      {n.kind === 'category' ? (
        <>
          <Icon x={-13} y={-24} width={26} height={26} color={col.text} strokeWidth={1.8} />
          <text y={22} textAnchor="middle" className="font-display" fontSize={20} fill={col.text}>{dormant ? '—' : s.level}</text>
        </>
      ) : (
        <text y={7} textAnchor="middle" className="font-display" fontSize={dormant ? 14 : 19} fill={col.text}>{dormant ? '·' : s.level}</text>
      )}
      {showLabel && (
        <text y={progR + (n.kind === 'category' ? 8 + 20 * ls : 6 + 13 * ls)} textAnchor="middle" className={n.kind === 'category' ? 'font-display' : ''}
          fontSize={(n.kind === 'category' ? 24 : 14) * ls} letterSpacing={n.kind === 'category' ? 1.5 : 0}
          fill={dormant ? 'oklch(0.7 0.03 280)' : `oklch(0.9 ${n.kind === 'category' ? 0.1 : 0.06} ${hue})`} stroke="oklch(0.09 0.02 280)" strokeWidth={4} paintOrder="stroke">
          {n.name}
        </text>
      )}
    </g>
  );
}
