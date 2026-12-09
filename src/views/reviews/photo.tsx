// The photo on the drafting mat: zoom/pan, drawing marks, moving them, and flinging the print off the table.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react';
import { COLORS, bbox, type ColorName, type Review, type Shape } from '@/lib/reviews';
import { arrowParts, badgePos, freehandPath, strokePx, textFontPx } from './geometry';
import { measureText } from './flatten';
import { TextSheet } from './toolbox';

export type Tool = 'select' | 'hand' | 'circle' | 'rect' | 'arrow' | 'freehand' | 'text';
export type Dir = 'north' | 'west' | 'east';
export type StageApi = {
  throwAway(dir: Dir): Promise<void>;
  zoomBy(f: number): void;
  fit(): void;
};

type Props = {
  review: Review;
  imageUrl: string;
  W: number; H: number;
  shapes: Shape[];
  live: (next: Shape[]) => void;
  commit: (next: Shape[], before?: Shape[]) => void;
  tool: Tool; color: ColorName; stroke: number;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  onCreated: (id: string) => void;
  /** A plain click/tap on an existing mark with the select tool (no drag): open its comment for editing. */
  onMarkTap?: (id: string) => void;
  onFling: (dir: Dir) => void;
  onZoom: (pct: number) => void;
  enterFrom: Dir | 'none';
  apiRef: Ref<StageApi | null>;
  /** Room kept free around the print when fitting (notes pad, toolbox, throw buttons). */
  insets: { top: number; left: number; right: number; bottom: number };
  /** Mid-throw: let the print leave the mat and fly over the desk to its pile. */
  flying?: boolean;
  /** With a drawing tool: does a single finger draw (true) or pan (false)? The pen always draws. */
  fingerDraws?: boolean;
  /** First Apple Pencil (pointerType 'pen') contact. */
  onPen?: () => void;
  /** Touch device: wider grip ring for flinging, text typed in a bottom sheet (no page zoom on focus). */
  touchUI?: boolean;
};

type Drag =
  | { kind: 'pan'; sx: number; sy: number; tx0: number; ty0: number }
  | { kind: 'fling'; sx: number; sy: number; samples: [number, number, number][] }
  | { kind: 'draw'; id: string; x0: number; y0: number; before: Shape[] }
  | { kind: 'move'; id: string; x0: number; y0: number; orig: Shape; before: Shape[]; moved: boolean }
  | { kind: 'resize'; id: string; orig: Shape; before: Shape[] }
  | { kind: 'pinch'; d0: number; m0: [number, number]; s0: number; tx0: number; ty0: number }
  | { kind: 'text'; ed: TextEdit };

type TextEdit = { id: string; isNew: boolean; x: number; y: number; text: string; size: number; color: ColorName };

const TEXT_SIZES: Record<number, number> = { 1: 0.035, 2: 0.05, 4: 0.075 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function translate(s: Shape, dx: number, dy: number): Shape {
  if (s.type === 'arrow') return { ...s, x1: s.x1! + dx, y1: s.y1! + dy, x2: s.x2! + dx, y2: s.y2! + dy };
  if (s.type === 'freehand') return { ...s, points: (s.points ?? []).map(([x, y]) => [x + dx, y + dy] as [number, number]) };
  return { ...s, x: s.x! + dx, y: s.y! + dy };
}

export function PhotoStage(p: Props) {
  const { W, H } = p;
  const px = { W, H };
  const reduce = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ s: 0.2, tx: 0, ty: 0 });
  const viewRef = useRef(view); viewRef.current = view;
  const shapesRef = useRef(p.shapes); shapesRef.current = p.shapes;
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, [number, number]>());
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  const [editing, setEditing] = useState<TextEdit | null>(null);
  const pens = useRef(new Set<number>());      // pen pointers currently down
  const ignored = useRef(new Set<number>());   // finger/palm contacts ignored while the pen is in use
  const lastTap = useRef<{ id: string; t: number } | null>(null);
  const sheetInput = useRef<HTMLTextAreaElement | null>(null);
  const editingRef = useRef(editing); editingRef.current = editing;
  const fitted = useRef(true);

  // Print frame (white border, deeper at the bottom for the caption), in image pixels.
  const m = Math.round(Math.max(W, H) * 0.025);
  const mb = Math.round(m * 3.2);
  const tw = W + 2 * m, th = H + m + mb;

  const tx = useMotionValue(0), ty = useMotionValue(0), rot = useMotionValue(0), sc = useMotionValue(1), op = useMotionValue(1);

  const { top: it, left: il, right: ir, bottom: ib } = p.insets;
  const fitScale = useCallback(() => {
    const el = stageRef.current; if (!el) return 1;
    return Math.max(0.01, Math.min((el.clientWidth - il - ir) / tw, (el.clientHeight - it - ib) / th));
  }, [tw, th, it, il, ir, ib]);
  const fit = useCallback(() => {
    const el = stageRef.current; if (!el) return;
    const s = fitScale();
    const aw = el.clientWidth - il - ir, ah = el.clientHeight - it - ib;
    setView({ s, tx: il + (aw - tw * s) / 2, ty: it + (ah - th * s) / 2 });
    fitted.current = true;
  }, [fitScale, tw, th, it, il, ir, ib]);

  const zoomAt = useCallback((f: number, cx?: number, cy?: number) => {
    const el = stageRef.current; if (!el) return;
    const v = viewRef.current;
    const fitS = fitScale();
    const s = Math.min(Math.max(v.s * f, fitS * 0.25), Math.max(8, fitS * 40));
    const k = s / v.s;
    const x = cx ?? el.clientWidth / 2, y = cy ?? el.clientHeight / 2;
    setView({ s, tx: x - (x - v.tx) * k, ty: y - (y - v.ty) * k });
    fitted.current = false;
  }, [fitScale]);

  useLayoutEffect(() => { if (fitted.current) fit(); }, [fit, p.review.id]);
  useEffect(() => { p.onZoom(Math.round(view.s * 100)); }, [view.s]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    const ro = new ResizeObserver(() => { if (fitted.current) fit(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // Wheel / trackpad pinch zoom around the cursor (non-passive so the page doesn't scroll).
  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Safari trackpad pinch (iPad with Magic Keyboard / macOS): non-standard gesture events. iOS also fires these for
  // two-finger touches, which the pointer handlers already turn into pinch-zoom, so skip them then.
  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    let last = 1;
    const start = (e: Event) => { e.preventDefault(); last = 1; };
    const change = (e: Event) => {
      e.preventDefault();
      if (pointers.current.size >= 2) return;
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      const r = el.getBoundingClientRect();
      zoomAt(g.scale / last, (g.clientX ?? r.left + r.width / 2) - r.left, (g.clientY ?? r.top + r.height / 2) - r.top);
      last = g.scale;
    };
    el.addEventListener('gesturestart', start); el.addEventListener('gesturechange', change); el.addEventListener('gestureend', start);
    return () => { el.removeEventListener('gesturestart', start); el.removeEventListener('gesturechange', change); el.removeEventListener('gestureend', start); };
  }, [zoomAt]);

  // Space held = temporary hand tool.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable=true]');
    const down = (e: KeyboardEvent) => { if (e.code === 'Space' && !typing(e)) { e.preventDefault(); setSpace(true); } };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpace(false); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // Where the print sits on screen (centre), for aiming throws at the piles.
  const centre = () => { const v = viewRef.current; return { x: v.tx + (tw * v.s) / 2, y: v.ty + (th * v.s) / 2, w: tw * v.s }; };
  const target = (dir: Dir) => {
    const el = stageRef.current!; const c = centre();
    if (dir === 'north') return { x: el.clientWidth / 2 - c.x, y: -c.y - 70, s: 120 / c.w, r: -8 + Math.random() * 16 };
    if (dir === 'west') return { x: -c.x - 95, y: el.clientHeight / 2 - c.y, s: 120 / c.w, r: -14 + Math.random() * 10 };
    return { x: el.clientWidth - c.x + 110, y: el.clientHeight / 2 - c.y, s: 130 / c.w, r: 6 };
  };

  useImperativeHandle(p.apiRef, () => ({
    async throwAway(dir) {
      const t = target(dir);
      const o = { duration: reduce ? 0 : 0.42, ease: [0.3, 0.1, 0.7, 1] as [number, number, number, number] };
      await Promise.all([animate(tx, t.x, o), animate(ty, t.y, o), animate(sc, t.s, o), animate(rot, t.r, o), animate(op, 0.0, { ...o, duration: reduce ? 0 : 0.5 })]);
    },
    zoomBy: (f) => zoomAt(f),
    fit,
  }));

  // Entrance: slide in from the pile it came from, with a little spin, then settle.
  useLayoutEffect(() => {
    op.set(1);
    if (p.enterFrom === 'none' || reduce) { tx.set(0); ty.set(0); sc.set(1); rot.set(0); return; }
    const t = target(p.enterFrom);
    tx.set(t.x); ty.set(t.y); sc.set(t.s); rot.set(p.enterFrom === 'east' ? 9 : -9);
    const spring = { type: 'spring' as const, stiffness: 170, damping: 22 };
    animate(tx, 0, spring); animate(ty, 0, spring); animate(sc, 1, spring); animate(rot, 0, spring);
  }, [p.review.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toNorm = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  // Several pointer events can arrive before React re-renders (120-240Hz Pencil, coalesced moves): keep the ref
  // current ourselves so each event builds on the previous one instead of on a stale render.
  const liveNow = (next: Shape[]) => { shapesRef.current = next; p.live(next); };
  const updateShape = (id: string, f: (s: Shape) => Shape) => liveNow(shapesRef.current.map((s) => (s.id === id ? f(s) : s)));

  const onPointerDown = (e: React.PointerEvent) => {
    if (editing) { if (p.touchUI) finishText(true); return; }
    const el = stageRef.current!;
    const isPen = e.pointerType === 'pen';
    if (isPen) {
      p.onPen?.();
      pens.current.add(e.pointerId);
      // Palm rejection: a resting hand that touched first must not turn the pencil stroke into a pinch.
      for (const id of pointers.current.keys()) ignored.current.add(id);
      pointers.current.clear();
      if (drag.current && drag.current.kind !== 'draw') { drag.current = null; setPanning(false); }
      else if (drag.current?.kind === 'draw') { liveNow(drag.current.before); drag.current = null; }
    } else if (e.pointerType === 'touch' && pens.current.size) { ignored.current.add(e.pointerId); return; }
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic / already released pointer */ }
    if (pointers.current.size === 2 && !isPen) {
      // Second finger: switch to pinch; drop any half-drawn mark.
      if (drag.current?.kind === 'draw') liveNow(drag.current.before);
      const [a, b] = [...pointers.current.values()];
      const v = viewRef.current; const r = el.getBoundingClientRect();
      drag.current = { kind: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), m0: [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top], s0: v.s, tx0: v.tx, ty0: v.ty };
      return;
    }
    const t = e.target as Element;
    const onPhoto = !!t.closest('[data-role=image]');
    const onFrame = !!t.closest('[data-role=frame]') && !onPhoto;
    const drawing = p.tool !== 'select' && p.tool !== 'hand';
    const fingerPans = e.pointerType === 'touch' && drawing && p.fingerDraws === false;
    if (e.button === 1 || space || p.tool === 'hand' || (!onPhoto && !onFrame) || (fingerPans && onPhoto)) {
      e.preventDefault();
      const v = viewRef.current;
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx0: v.tx, ty0: v.ty };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;
    if (onFrame) {
      drag.current = { kind: 'fling', sx: e.clientX, sy: e.clientY, samples: [[performance.now(), e.clientX, e.clientY]] };
      return;
    }
    const [nx, ny] = toNorm(e);
    const handle = t.closest('[data-handle]');
    const hit = t.closest('[data-shape-id]')?.getAttribute('data-shape-id');
    if (handle && p.selectedId) {
      const orig = shapesRef.current.find((s) => s.id === p.selectedId)!;
      drag.current = { kind: 'resize', id: orig.id, orig, before: shapesRef.current };
      return;
    }
    if (p.tool === 'select') {
      if (hit) {
        // Double-tap a text mark to edit it (pointer timing: dblclick is unreliable on touch).
        const now = performance.now();
        const txt = shapesRef.current.find((s) => s.id === hit && s.type === 'text');
        if (txt && e.pointerType !== 'mouse' && lastTap.current?.id === hit && now - lastTap.current.t < 380) {
          lastTap.current = null;
          drag.current = { kind: 'text', ed: { id: txt.id, isNew: false, x: txt.x!, y: txt.y!, text: txt.text ?? '', size: txt.size ?? 0.05, color: txt.color } };
          return;
        }
        lastTap.current = { id: hit, t: now };
        p.setSelectedId(hit);
        const orig = shapesRef.current.find((s) => s.id === hit)!;
        drag.current = { kind: 'move', id: hit, x0: nx, y0: ny, orig, before: shapesRef.current, moved: false };
      } else {
        p.setSelectedId(null);
        const v = viewRef.current;
        drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx0: v.tx, ty0: v.ty };
        setPanning(true);
      }
      return;
    }
    if (p.tool === 'text') {
      // Keep focus for the text box that is about to open; on touch this also cancels the compatibility mousedown
      // that would otherwise blur the box right after we focus it.
      e.preventDefault();
      // The box opens on pointer-UP: iOS only raises the keyboard for a focus() inside that user gesture.
      const existing = hit && shapesRef.current.find((s) => s.id === hit && s.type === 'text');
      drag.current = { kind: 'text', ed: existing
        ? { id: existing.id, isNew: false, x: existing.x!, y: existing.y!, text: existing.text ?? '', size: existing.size ?? 0.05, color: existing.color }
        : { id: crypto.randomUUID(), isNew: true, x: clamp01(nx), y: clamp01(ny), text: '', size: TEXT_SIZES[p.stroke] ?? 0.05, color: p.color } };
      return;
    }
    const id = crypto.randomUUID();
    const x = clamp01(nx), y = clamp01(ny);
    const base: Shape = { id, n: 0, type: p.tool, color: p.color, stroke: p.stroke };
    const shape: Shape = p.tool === 'arrow' ? { ...base, x1: x, y1: y, x2: x, y2: y }
      : p.tool === 'freehand' ? { ...base, points: [[x, y]], ...(isPen && e.pressure > 0 ? { pressure: [e.pressure] } : {}) }
      : { ...base, x, y, w: 0, h: 0 };
    drag.current = { kind: 'draw', id, x0: x, y0: y, before: shapesRef.current };
    liveNow([...shapesRef.current, shape]);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (ignored.current.has(e.pointerId)) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    else if (e.pointerType !== 'mouse') return; // hover (pencil hovering above the glass) or a stray contact
    const d = drag.current; if (!d || d.kind === 'text') return;
    if (d.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()]; const r = stageRef.current!.getBoundingClientRect();
      const k = Math.hypot(a[0] - b[0], a[1] - b[1]) / d.d0;
      const mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top;
      setView({ s: d.s0 * k, tx: mx - (d.m0[0] - d.tx0) * k, ty: my - (d.m0[1] - d.ty0) * k });
      fitted.current = false;
      return;
    }
    if (d.kind === 'pan') { setView((v) => ({ ...v, tx: d.tx0 + e.clientX - d.sx, ty: d.ty0 + e.clientY - d.sy })); fitted.current = false; return; }
    if (d.kind === 'fling') {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      tx.set(dx); ty.set(dy); rot.set(Math.max(-12, Math.min(12, dx * 0.03)));
      d.samples.push([performance.now(), e.clientX, e.clientY]);
      if (d.samples.length > 12) d.samples.shift();
      return;
    }
    const [nx, ny] = toNorm(e);
    if (d.kind === 'draw') {
      const x = clamp01(nx), y = clamp01(ny);
      updateShape(d.id, (s) => {
        if (s.type === 'arrow') return { ...s, x2: x, y2: y };
        if (s.type === 'freehand') {
          // Pencil: use every coalesced sample (120-240Hz) and its pressure for a smooth, weighted line.
          const evs = (e.nativeEvent.getCoalescedEvents?.() ?? []).filter((c) => c.pointerId === e.pointerId);
          const samples = evs.length ? evs : [e.nativeEvent];
          const pts = [...s.points!]; const pr = s.pressure ? [...s.pressure] : undefined;
          for (const c of samples) {
            const [cx, cy] = toNorm(c); const qx = clamp01(cx), qy = clamp01(cy);
            const last = pts[pts.length - 1];
            if (Math.hypot((last[0] - qx) * W, (last[1] - qy) * H) < 1.5) continue;
            pts.push([qx, qy]);
            if (pr) pr.push(c.pressure > 0 ? c.pressure : pr[pr.length - 1] ?? 0.5);
          }
          return pts.length === s.points!.length ? s : { ...s, points: pts, ...(pr ? { pressure: pr } : {}) };
        }
        let w = x - d.x0, h = y - d.y0;
        if (e.shiftKey) { const side = Math.max(Math.abs(w * W), Math.abs(h * H)); w = Math.sign(w || 1) * side / W; h = Math.sign(h || 1) * side / H; }
        return { ...s, x: Math.min(d.x0, d.x0 + w), y: Math.min(d.y0, d.y0 + h), w: Math.abs(w), h: Math.abs(h) };
      });
    } else if (d.kind === 'move') {
      const dx = nx - d.x0, dy = ny - d.y0;
      if (!d.moved && Math.hypot(dx * W, dy * H) < 2) return;
      d.moved = true;
      updateShape(d.id, () => translate(d.orig, dx, dy));
    } else if (d.kind === 'resize') {
      const o = d.orig;
      updateShape(d.id, (s) => ({ ...s, w: Math.max(0.005, clamp01(nx) - o.x!), h: Math.max(0.005, clamp01(ny) - o.y!) }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (ignored.current.delete(e.pointerId)) return;
    pens.current.delete(e.pointerId);
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.kind === 'pinch') { if (pointers.current.size === 0) drag.current = null; return; }
    drag.current = null;
    setPanning(false);
    if (!d) return;
    if (d.kind === 'text') {
      if (e.type === 'pointercancel') return;
      editingRef.current = d.ed;
      flushSync(() => setEditing(d.ed));
      sheetInput.current?.focus(); // still inside the tap gesture, so iOS shows the keyboard
      return;
    }
    if (d.kind === 'fling') {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      const now = performance.now();
      const old = d.samples.find((s) => now - s[0] < 110) ?? d.samples[0];
      const dt = Math.max(1, now - old[0]);
      const vx = (e.clientX - old[1]) / dt, vy = (e.clientY - old[2]) / dt; // px per ms
      const el = stageRef.current!;
      let dir: Dir | null = null;
      if ((vy < -0.8 || dy < -el.clientHeight * 0.28) && Math.abs(dy) > Math.abs(dx) * 0.8) dir = 'north';
      else if ((vx < -0.8 || dx < -el.clientWidth * 0.25) && Math.abs(dx) > Math.abs(dy) * 0.8) dir = 'west';
      else if ((vx > 0.8 || dx > el.clientWidth * 0.25) && Math.abs(dx) > Math.abs(dy) * 0.8) dir = 'east';
      if (dir) p.onFling(dir);
      else { const spring = { type: 'spring' as const, stiffness: 300, damping: 24 }; animate(tx, 0, spring); animate(ty, 0, spring); animate(rot, 0, spring); }
      return;
    }
    if (d.kind === 'draw') {
      const s = shapesRef.current.find((x) => x.id === d.id);
      const b = s ? bbox(s) : { w: 0, h: 0 };
      const tooSmall = !s || (s.type === 'freehand' ? (s.points?.length ?? 0) < 2 : s.type === 'arrow' ? Math.hypot(b.w * W, b.h * H) < 8 : b.w * W < 5 || b.h * H < 5);
      if (tooSmall) { liveNow(d.before); return; }
      p.commit(shapesRef.current, d.before);
      p.setSelectedId(d.id);
      p.onCreated(d.id);
    } else if (d.kind === 'move') {
      if (d.moved) p.commit(shapesRef.current, d.before);
      else if (e.type !== 'pointercancel') p.onMarkTap?.(d.id);
    } else if (d.kind === 'resize') {
      p.commit(shapesRef.current, d.before);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const hit = (e.target as Element).closest('[data-shape-id]')?.getAttribute('data-shape-id');
    const s = hit && shapesRef.current.find((x) => x.id === hit && x.type === 'text');
    if (s) setEditing({ id: s.id, isNew: false, x: s.x!, y: s.y!, text: s.text ?? '', size: s.size ?? 0.05, color: s.color });
  };

  const finishText = (save: boolean) => {
    const ed = editingRef.current; if (!ed) return;
    editingRef.current = null;
    setEditing(null);
    const text = ed.text.replace(/\s+$/, '');
    const before = shapesRef.current;
    if (!save) return;
    if (!text.trim()) { if (!ed.isNew) p.commit(before.filter((s) => s.id !== ed.id), before); return; }
    const fpx = Math.max(10, ed.size * H);
    const mt = measureText(text, fpx);
    const fields = { text, w: mt.w / W, h: mt.h / H };
    if (ed.isNew) {
      p.commit([...before, { id: ed.id, n: 0, type: 'text', color: ed.color, stroke: p.stroke, x: ed.x, y: ed.y, size: ed.size, ...fields }], before);
      p.setSelectedId(ed.id);
    } else p.commit(before.map((s) => (s.id === ed.id ? { ...s, ...fields } : s)), before);
  };

  const sel = p.shapes.find((s) => s.id === p.selectedId);
  const cursor = panning ? 'grabbing' : space || p.tool === 'hand' ? 'grab' : p.tool === 'select' ? 'default' : p.tool === 'text' ? 'text' : 'crosshair';
  const hitW = Math.max(12, strokePx({ stroke: 2 } as Shape, px) * 3);

  return (
    <div
      ref={stageRef}
      className={`review-stage absolute inset-0 touch-none select-none ${p.flying ? 'pointer-events-none overflow-visible' : 'overflow-hidden'}`}
      style={{ cursor, zIndex: p.flying ? 45 : undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      onAuxClick={(e) => e.preventDefault()}
    >
      <motion.div
        className="absolute"
        style={{ left: view.tx, top: view.ty, width: tw * view.s, height: th * view.s, x: tx, y: ty, rotate: rot, scale: sc, opacity: op }}
      >
        {/* Touch: a finger-wide invisible grip around the print, so the thin white border is easy to fling. */}
        {p.touchUI && <div data-role="frame" aria-hidden className="absolute" style={{ inset: -22, borderRadius: 10 }} />}
        <div
          data-role="frame"
          className="review-print absolute left-0 top-0 origin-top-left"
          style={{ width: tw, height: th, transform: `scale(${view.s})`, cursor: p.tool === 'hand' || space ? undefined : 'grab' }}
          title="Drag the white border: fling up = reviewed, left = archive, right = back on the stack"
        >
          <div data-role="image" ref={svgRef} className="absolute" style={{ left: m, top: m, width: W, height: H, cursor }}>
            <img src={p.imageUrl} alt={p.review.title} width={W} height={H} draggable={false} className="block h-full w-full" />
            <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="absolute inset-0 overflow-visible">
              {p.shapes.map((s, i) => <ShapeSvg key={s.id} s={{ ...s, n: i + 1 }} px={px} hitW={hitW} selectable={p.tool === 'select' || p.tool === 'text'} hidden={editing?.id === s.id} />)}
              {p.shapes.map((s, i) => editing?.id === s.id ? null : <Badge key={`b-${s.id}`} s={{ ...s, n: i + 1 }} px={px} />)}
              {p.touchUI && editing && editing.text && (() => {
                const f = Math.max(10, editing.size * H); const mt = measureText(editing.text, f);
                return <ShapeSvg s={{ id: 'editing', n: 0, type: 'text', color: editing.color, stroke: p.stroke, x: editing.x, y: editing.y, w: mt.w / W, h: mt.h / H, size: editing.size, text: editing.text }} px={px} hitW={0} selectable={false} hidden={false} />;
              })()}
              {sel && <Selection s={sel} px={px} />}
            </svg>
          </div>
          <div className="review-caption absolute flex items-center justify-between gap-4" style={{ left: m, right: m, bottom: 0, height: mb, fontSize: Math.max(12, m * 0.95) }}>
            <span className="truncate">{p.review.title}</span>
            <span className="shrink-0 opacity-60">{[p.review.batch, p.review.source].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
      </motion.div>
      {editing && p.touchUI && (
        <TextSheet inputRef={sheetInput} value={editing.text} color={editing.color} isNew={editing.isNew}
          onChange={(text) => setEditing({ ...editing, text })} onDone={() => finishText(true)} onCancel={() => finishText(false)} />
      )}
      {editing && !p.touchUI && (
        <textarea
          ref={(el) => { if (el && document.activeElement !== el) requestAnimationFrame(() => el.focus()); }}
          value={editing.text}
          placeholder="Type…"
          onChange={(e) => setEditing({ ...editing, text: e.target.value })}
          onBlur={() => finishText(true)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') finishText(false);
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishText(true); }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="review-text-editor absolute resize-none overflow-hidden"
          style={{
            left: view.tx + (m + editing.x * W) * view.s,
            top: view.ty + (m + editing.y * H) * view.s,
            fontSize: Math.max(10, editing.size * H) * view.s,
            color: COLORS[editing.color],
            minWidth: 120, width: Math.max(120, (measureText(editing.text || 'Type…', Math.max(10, editing.size * H)).w + 20) * view.s),
            height: Math.max(1, editing.text.split('\n').length) * Math.max(10, editing.size * H) * 1.2 * view.s + 8,
          }}
        />
      )}
    </div>
  );
}

function ShapeSvg({ s, px, hitW, selectable, hidden }: { s: Shape; px: { W: number; H: number }; hitW: number; selectable: boolean; hidden: boolean }) {
  if (hidden) return null;
  const col = COLORS[s.color];
  const sw = strokePx(s, px);
  const halo = s.color === 'black' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)';
  const haloW = sw + Math.max(2, sw * 0.6);
  const pe = selectable ? 'auto' : 'none';
  const common = { 'data-shape-id': s.id, style: { pointerEvents: pe, cursor: selectable ? 'move' : undefined } } as const;
  if (s.type === 'rect' || s.type === 'circle') {
    const g = s.type === 'rect'
      ? { el: 'rect' as const, a: { x: s.x! * px.W, y: s.y! * px.H, width: s.w! * px.W, height: s.h! * px.H } }
      : { el: 'ellipse' as const, a: { cx: (s.x! + s.w! / 2) * px.W, cy: (s.y! + s.h! / 2) * px.H, rx: (s.w! * px.W) / 2, ry: (s.h! * px.H) / 2 } };
    const El = g.el;
    return (
      <g {...common}>
        <El {...g.a} fill="none" stroke="transparent" strokeWidth={Math.max(hitW, haloW)} />
        <El {...g.a} fill="none" stroke={halo} strokeWidth={haloW} strokeLinejoin="round" />
        <El {...g.a} fill="none" stroke={col} strokeWidth={sw} strokeLinejoin="round" />
      </g>
    );
  }
  if (s.type === 'arrow') {
    const a = arrowParts(s, px);
    const pts = a.head.map((q) => q.join(',')).join(' ');
    return (
      <g {...common}>
        <line {...a.shaft} stroke="transparent" strokeWidth={Math.max(hitW, haloW)} />
        <line {...a.shaft} stroke={halo} strokeWidth={haloW} strokeLinecap="round" />
        <line {...a.shaft} stroke={col} strokeWidth={sw} strokeLinecap="round" />
        <polygon points={pts} fill={col} stroke={halo} strokeWidth={Math.max(2, sw * 0.6)} strokeLinejoin="round" />
      </g>
    );
  }
  if (s.type === 'freehand') {
    const d = freehandPath(s, px);
    return (
      <g {...common}>
        <path d={d} fill="transparent" stroke="transparent" strokeWidth={hitW} />
        <path d={d} fill={col} stroke={halo} strokeWidth={Math.max(2, sw * 0.6)} strokeLinejoin="round" />
      </g>
    );
  }
  const f = textFontPx(s, px);
  return (
    <g {...common}>
      <rect x={s.x! * px.W} y={s.y! * px.H} width={s.w! * px.W} height={s.h! * px.H} fill="transparent" />
      <text x={s.x! * px.W} y={s.y! * px.H} fontSize={f} fontWeight={600} fill={col} stroke={s.color === 'black' ? '#fff' : '#000'} strokeWidth={Math.max(3, f * 0.18)} strokeLinejoin="round" paintOrder="stroke" style={{ fontFamily: "'Alegreya', 'DejaVu Sans', Arial, sans-serif" }}>
        {(s.text ?? '').split('\n').map((line, i) => <tspan key={i} x={s.x! * px.W} dy={i ? f * 1.2 : f * 0.85}>{line || ' '}</tspan>)}
      </text>
    </g>
  );
}

function Badge({ s, px }: { s: Shape; px: { W: number; H: number } }) {
  const { cx, cy, r } = badgePos(s, px);
  return (
    <g style={{ pointerEvents: 'none' }}>
      <circle cx={cx} cy={cy} r={r} fill={COLORS[s.color]} stroke={s.color === 'white' ? '#111' : '#fff'} strokeWidth={Math.max(2, r * 0.18)} />
      <text x={cx} y={cy} dy="0.36em" textAnchor="middle" fontSize={r * 1.15} fontWeight={700} fill={s.color === 'yellow' || s.color === 'white' ? '#111' : '#fff'} style={{ fontFamily: "'Alegreya', 'DejaVu Sans', Arial, sans-serif" }}>{s.n}</text>
    </g>
  );
}

function Selection({ s, px }: { s: Shape; px: { W: number; H: number } }) {
  const b = bbox(s);
  const pad = Math.max(6, strokePx(s, px) * 2);
  const x = b.x * px.W - pad, y = b.y * px.H - pad, w = b.w * px.W + pad * 2, h = b.h * px.H + pad * 2;
  const hs = Math.max(10, Math.max(px.W, px.H) / 120);
  const sw = Math.max(1.5, Math.max(px.W, px.H) / 900);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="hsl(188 60% 60%)" strokeWidth={sw} strokeDasharray={`${sw * 5} ${sw * 4}`} style={{ pointerEvents: 'none' }} />
      {(s.type === 'rect' || s.type === 'circle') && (
        <rect data-handle="se" x={b.x * px.W + b.w * px.W - hs / 2} y={b.y * px.H + b.h * px.H - hs / 2} width={hs} height={hs}
          fill="hsl(188 60% 60%)" stroke="#fff" strokeWidth={sw} style={{ cursor: 'nwse-resize', pointerEvents: 'auto' }} />
      )}
    </g>
  );
}
