import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Maximize } from 'lucide-react';
import type { SkillNode } from '@/lib/types';
import { QuestTileArt } from './quest-tile';
import {
  CELL, SIZE_PX, STATE_STYLE, bounds, stateText, defaultShape, defaultSize, isComplete,
  type Chapter, type Line, type Pos, type QuestModel,
} from './model';
import { useMapGestures } from '../skills/mobile';

type VP = { x: number; y: number; k: number };
const VP_KEY = 'aries.achievements.viewports';
const savedVPs: Record<string, VP> = (() => {
  try { return JSON.parse(localStorage.getItem(VP_KEY) || '{}'); } catch { return {}; }
})();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function rememberVP(id: string, vp: VP) {
  savedVPs[id] = vp;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(VP_KEY, JSON.stringify(savedVPs)); } catch { /* ignore */ } }, 400);
}
const clampK = (k: number) => Math.min(2.6, Math.max(0.25, k));

export type EditTool = 'move' | 'link' | 'unlink' | 'add';

export type MapProps = {
  chapter: Chapter;
  model: QuestModel;
  nodes: Record<string, SkillNode>;
  positions: Record<string, Pos>;
  editable: boolean;
  tool: EditTool;
  selectedId: string | null;
  linkFrom: string | null;
  burstId: string | null;
  focus: { id: string; n: number } | null;
  onOpen: (id: string) => void;
  /** Link / Unlink tools: a quest was clicked (first = A, second = B). */
  onLinkClick: (id: string) => void;
  onMove: (id: string, pos: Pos) => void;
  onLineClick: (line: Line) => void;
  onCreateAt: (pos: Pos) => void;
  /** Quest book is a bottom sheet: focus quests into the top part of the map instead of left of a side panel. */
  sheet?: boolean;
  /** Phone: counter-scaled labels so names stay legible when zoomed out; compact minimap. */
  narrow?: boolean;
  /** Touch devices: ignore the remembered (desktop) viewport and fit each chapter on first open. */
  fitFirst?: boolean;
};

export function ChapterMap(p: MapProps) {
  const { chapter, model, nodes, positions, editable, tool } = p;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [vp, setVp] = useState<VP>(() => savedVPs[chapter.id] ?? { x: 400, y: 300, k: 1 });
  const vpRef = useRef(vp);
  vpRef.current = vp;
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const gesture = useRef<
    | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean; slop: number }
    | { kind: 'tile'; id: string; sx: number; sy: number; ox: number; oy: number; vx: number; vy: number; moved: boolean; slop: number }
    | null
  >(null);

  const setView = useCallback((v: VP) => { setVp(v); rememberVP(chapter.id, v); }, [chapter.id]);

  const toCellRef = useRef<(x: number, y: number) => Pos>(() => ({ x: 0, y: 0 }));
  const mg = useMapGestures(box, {
    getView: () => vpRef.current,
    setView: (v) => { vpRef.current = v; setVp(v); rememberVP(chapter.id, v); },
    clampK,
    onPinchStart: () => { gesture.current = null; setDrag(null); setHover(null); },
    onDoubleTap: (x, y, t) => {
      const el = t as HTMLElement | null;
      if (el?.closest?.('[data-quest]') || el?.closest?.('[data-map-ui]')) return true; // tap already opened it
      if (editable && tool === 'add') return true; // single taps already add in the Add tool
      if (editable) { p.onCreateAt(toCellRef.current(x, y)); return true; }
      return false; // zoom in
    },
  });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const b = bounds(positions);
    const el = box.current;
    const w = el?.clientWidth || size.w, h = el?.clientHeight || size.h;
    const bw = (b.maxX - b.minX + 6) * CELL, bh = (b.maxY - b.minY + 6) * CELL;
    const k = clampK(Math.min(w / bw, h / bh, 1.4));
    const cx = ((b.minX + b.maxX) / 2) * CELL, cy = ((b.minY + b.maxY) / 2) * CELL;
    setView({ x: w / 2 - cx * k, y: h / 2 - cy * k, k });
  }, [positions, size.w, size.h, setView]);

  // New chapter: restore its own viewport, or fit it.
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    if (fitted.current === chapter.id || size.w < 50) return;
    fitted.current = chapter.id;
    const saved = p.fitFirst ? undefined : savedVPs[chapter.id];
    if (saved) setVp(saved); else fit();
  }, [chapter.id, fit, size.w]); // eslint-disable-line react-hooks/exhaustive-deps

  // Jump to a quest (from the book, search, or ?node=).
  useEffect(() => {
    if (!p.focus) return;
    const pos = positions[p.focus.id];
    if (!pos) return;
    const k = Math.max(vpRef.current.k, p.narrow ? 0.9 : 1);
    if (p.sheet) setView({ x: size.w / 2 - pos.x * CELL * k, y: size.h * 0.3 - pos.y * CELL * k, k });
    else setView({ x: size.w / 2 - pos.x * CELL * k - 190, y: size.h / 2 - pos.y * CELL * k, k });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focus?.n, p.focus ? Boolean(positions[p.focus.id]) : false]);

  // Bottom sheet covers the lower half: lift a newly opened quest into the visible top part.
  useEffect(() => {
    if (!p.sheet || !p.selectedId) return;
    const pos = positions[p.selectedId]; if (!pos) return;
    const v = vpRef.current; const sy = pos.y * CELL * v.k + v.y; const sx = pos.x * CELL * v.k + v.x;
    if (sy > size.h * 0.42 || sy < 30 || sx < 20 || sx > size.w - 20) {
      setView({ ...v, x: sx < 20 || sx > size.w - 20 ? size.w / 2 - pos.x * CELL * v.k : v.x, y: v.y - (sy - size.h * 0.28) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.selectedId, p.sheet]);

  // Wheel zoom around the cursor (native listener so preventDefault works).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const v = vpRef.current;
      const k = clampK(v.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); // ctrl = trackpad pinch
      const wx = (mx - v.x) / v.k, wy = (my - v.y) / v.k;
      setView({ x: mx - wx * k, y: my - wy * k, k });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setView]);

  const zoomBy = (f: number) => {
    const v = vpRef.current, k = clampK(v.k * f);
    const cx = size.w / 2, cy = size.h / 2;
    setView({ x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k, k });
  };

  const toCell = (clientX: number, clientY: number): Pos => {
    const r = box.current!.getBoundingClientRect();
    const v = vpRef.current;
    return { x: Math.round((clientX - r.left - v.x) / v.k / CELL), y: Math.round((clientY - r.top - v.y) / v.k / CELL) };
  };
  toCellRef.current = toCell;
  const slopFor = (e: React.PointerEvent) => (e.pointerType === 'mouse' ? 4 : 9);

  // ---- pointer handling: background pans, tiles click / drag (edit mode) ----
  const onBgDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (mg.busy()) return;
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vp.x, vy: vp.y, moved: false, slop: slopFor(e) };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  };
  const onTileDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setHover(null);
    if (mg.busy()) return;
    const pos = positions[id];
    gesture.current = { kind: 'tile', id, sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, vx: vpRef.current.x, vy: vpRef.current.y, moved: false, slop: slopFor(e) };
    try { box.current?.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  };
  const onMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (mg.busy()) { gesture.current = null; setDrag(null); return; }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < g.slop) return;
    g.moved = true;
    // A drag that starts on a quest pans the map unless quests are movable right now (thumbs land on tiles a lot).
    if (g.kind === 'tile' && !(editable && tool === 'move')) { gesture.current = { kind: 'pan', sx: g.sx, sy: g.sy, vx: g.vx, vy: g.vy, moved: true, slop: g.slop }; setVp({ ...vpRef.current, x: g.vx + dx, y: g.vy + dy }); return; }
    if (g.kind === 'pan') setVp({ ...vpRef.current, x: g.vx + dx, y: g.vy + dy });
    else if (editable && tool === 'move') {
      setHover(null);
      setDrag({ id: g.id, x: g.ox + dx / vpRef.current.k / CELL, y: g.oy + dy / vpRef.current.k / CELL });
    }
  };
  const onUp = (e?: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === 'pan') {
      if (g.moved) rememberVP(chapter.id, vpRef.current);
      else if (editable && tool === 'add' && e && !mg.busy()) p.onCreateAt(toCell(e.clientX, e.clientY));
      return;
    }
    if (g.moved && drag && editable && tool === 'move') {
      p.onMove(g.id, { x: Math.round(drag.x), y: Math.round(drag.y) });
      setDrag(null);
      return;
    }
    setDrag(null);
    if (!g.moved) {
      if (editable && (tool === 'link' || tool === 'unlink')) p.onLinkClick(g.id); else p.onOpen(g.id);
    }
  };
  const onDouble = (e: React.MouseEvent) => {
    if (!editable || tool === 'add' || mg.lastType() !== 'mouse') return; // touch double-taps: useMapGestures; Add tool: single clicks
    if ((e.target as HTMLElement).closest('[data-quest]')) return;
    p.onCreateAt(toCell(e.clientX, e.clientY));
  };

  const posOf = (id: string): Pos => (drag?.id === id ? drag : positions[id]);
  const lines = useMemo(
    () => model.lines.filter((l) => positions[l.from] && positions[l.to]),
    [model.lines, positions],
  );
  const ids = Object.keys(positions);
  // Quantised zoom (4 steps per doubling): the memoised tile layer re-renders only at those steps while
  // pinching, and never while panning (only the layer's transform changes).
  const kq = Math.pow(2, Math.round(Math.log2(vp.k) * 4) / 4);
  const showLabels = p.narrow ? kq >= 0.8 : vp.k >= 1.15;
  // Phones: labels live inside the zoomed layer, so counter-scale them to stay >= ~10px on screen.
  const lblScale = p.narrow ? Math.max(1, 0.95 / kq) : 1;
  const scene = useMemo(() => (<>
        <svg className="absolute left-0 top-0 overflow-visible" width={1} height={1}>
          {lines.map((l) => {
            const a = posOf(l.from), b = posOf(l.to);
            const lit = nodes[l.to] && isComplete(nodes[l.to]);
            const flowing = lit && !isComplete(nodes[l.from]);
            const d = `M${a.x * CELL},${a.y * CELL} L${b.x * CELL},${b.y * CELL}`;
            return (
              <g key={l.id}>
                <path d={d} stroke="#0b0907" strokeWidth={6} strokeLinecap="round" fill="none" />
                <path
                  d={d} fill="none" strokeLinecap="round"
                  stroke={lit ? '#e8b84a' : '#5c534a'} strokeWidth={lit ? 3 : 2.4}
                  strokeDasharray={l.edgeId ? undefined : '7 6'}
                  style={lit ? { filter: 'drop-shadow(0 0 4px #f5cd62)' } : undefined}
                />
                {flowing && <path d={d} fill="none" stroke="#fff6d6" strokeWidth={1.6} strokeLinecap="round" className="q-line-flow" opacity={0.8} />}
                {editable && (tool === 'move' || tool === 'unlink') && (
                  <path
                    d={d} fill="none" stroke="transparent" strokeWidth={p.fitFirst ? Math.max(16, 30 / kq) : 16} style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => p.onLineClick(l)}
                  >
                    <title>{l.edgeId ? 'Click to remove this link' : 'Linked through a Factory routine (edit it in the Factory)'}</title>
                  </path>
                )}
              </g>
            );
          })}
        </svg>
        {ids.map((id) => {
          const n = nodes[id];
          if (!n) return null;
          const pos = posOf(id);
          const pre = model.prereqs[id]?.length ?? 0;
          const size = defaultSize(n, pre);
          const px = SIZE_PX[size];
          const isHub = id === chapter.hubId || n.type === 'goal' || (chapter.hubId === null && n.type === 'skill');
          const dragging = drag?.id === id;
          return (
            <div
              key={id}
              data-quest={id}
              className="absolute"
              style={{
                left: pos.x * CELL - px / 2, top: pos.y * CELL - px / 2, width: px, height: px,
                zIndex: dragging ? 20 : isHub ? 5 : 2,
                cursor: editable ? (tool === 'move' ? 'move' : tool === 'add' ? 'pointer' : 'crosshair') : 'pointer',
                transition: dragging ? 'none' : 'left 260ms cubic-bezier(.34,1.56,.64,1), top 260ms cubic-bezier(.34,1.56,.64,1)',
              }}
              onPointerDown={(e) => onTileDown(e, id)}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'mouse') return; // no hover cards under a finger (tap opens the quest book)
                const r = box.current!.getBoundingClientRect();
                const t = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setHover({ id, x: t.left - r.left + t.width / 2, y: t.top - r.top });
              }}
              onPointerLeave={() => setHover((h) => (h?.id === id ? null : h))}
            >
              <QuestTileArt
                node={n} state={model.state[id]} shape={defaultShape(n, pre)} size={size}
                dragging={dragging} burst={p.burstId === id} selected={p.selectedId === id} linkSource={p.linkFrom === id}
              />
              {(showLabels || isHub) && (
                <div
                  className="pointer-events-none absolute left-1/2 top-full mt-1.5 w-max -translate-x-1/2 text-center leading-tight"
                  style={{ fontSize: (isHub ? 13 : 11) * lblScale, maxWidth: 124 * lblScale, color: isHub ? '#f3dfa6' : '#d8ccb4', textShadow: '0 1px 2px #000, 0 0 6px #000' }}
                >
                  <span className={isHub ? 'font-display' : ''}>{n.label}</span>
                </div>
              )}
            </div>
          );
        })}
  </>), // eslint-disable-next-line react-hooks/exhaustive-deps
  [lines, ids.join('|'), positions, drag, nodes, model, chapter.hubId, editable, tool, p.selectedId, p.linkFrom, p.burstId, showLabels, lblScale, kq, p.fitFirst]);

  const hoverNode = hover ? nodes[hover.id] : null;
  const grid = CELL * vp.k;

  return (
    <div
      ref={box}
      className="q-panel q-map relative h-full w-full touch-none select-none overflow-hidden rounded-xl"
      style={{
        cursor: editable && tool === 'add' ? 'copy' : gesture.current?.kind === 'pan' ? 'grabbing' : 'grab',
        backgroundImage: [
          'linear-gradient(hsl(var(--q-grid) / 0.05) 1px, transparent 1px)',
          'linear-gradient(90deg, hsl(var(--q-grid) / 0.05) 1px, transparent 1px)',
          'linear-gradient(hsl(var(--q-grid) / 0.09) 1px, transparent 1px)',
          'linear-gradient(90deg, hsl(var(--q-grid) / 0.09) 1px, transparent 1px)',
        ].join(','),
        backgroundSize: `${grid}px ${grid}px, ${grid}px ${grid}px, ${grid * 4}px ${grid * 4}px, ${grid * 4}px ${grid * 4}px`,
        backgroundPosition: `${vp.x}px ${vp.y}px`,
      }}
      onPointerDown={onBgDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => onUp()}
      onDoubleClick={onDouble}
      aria-label={`${chapter.title} quest map`}
    >
      <div className="absolute left-0 top-0" style={{ transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.k})`, transformOrigin: '0 0' }}>
        {scene}
      </div>

      {hoverNode && hover && !drag && (
        <div
          className="pointer-events-none absolute z-30 max-w-[260px] -translate-x-1/2 -translate-y-full rounded-md border px-3 py-2 text-sm"
          style={{ left: hover.x, top: hover.y - 8, background: '#16120e', borderColor: '#6b5a3a', boxShadow: '0 8px 20px rgba(0,0,0,.6)' }}
        >
          <div className="font-medium text-[#f4e7c8]">{hoverNode.label}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs" style={{ color: stateText(model.state[hoverNode.id]) }}>
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: STATE_STYLE[model.state[hoverNode.id]].frame }} />
            {STATE_STYLE[model.state[hoverNode.id]].label}
            {model.state[hoverNode.id] === 'locked' && (
              <span className="text-[#a59a86]">
                · needs {(model.prereqs[hoverNode.id] ?? []).filter((x) => nodes[x] && !isComplete(nodes[x])).length} more
              </span>
            )}
          </div>
          {hoverNode.questDescription && <div className="mt-1 line-clamp-2 text-xs text-[#b9ad96]">{hoverNode.questDescription}</div>}
        </div>
      )}

      <div data-map-ui className="absolute bottom-3 left-3 z-20 flex flex-col overflow-hidden rounded-md border border-[#4a3f2c] bg-[#16120e]/90" onPointerDown={(e) => e.stopPropagation()}>
        <button className="q-zoom p-1.5 text-[#e4d3ac] hover:bg-white/10" onClick={() => zoomBy(1.25)} title="Zoom in" aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
        <button className="q-zoom p-1.5 text-[#e4d3ac] hover:bg-white/10" onClick={() => zoomBy(0.8)} title="Zoom out" aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
        <button className="q-zoom p-1.5 text-[#e4d3ac] hover:bg-white/10" onClick={fit} title="Fit chapter (0)" aria-label="Fit chapter"><Maximize className="h-4 w-4" /></button>
      </div>
      <FitOnKey fit={fit} />

      <Minimap compact={p.narrow} positions={positions} model={model} vp={vp} size={size} onCenter={(x, y) => setView({ ...vp, x: size.w / 2 - x * CELL * vp.k, y: size.h / 2 - y * CELL * vp.k })} />
    </div>
  );
}

function FitOnKey({ fit }: { fit: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input,textarea,select,[contenteditable=true]')) return;
      if (e.key === '0') fit();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [fit]);
  return null;
}

function Minimap({ positions, model, vp, size, onCenter, compact }: {
  positions: Record<string, Pos>; model: QuestModel; vp: VP; size: { w: number; h: number };
  onCenter: (x: number, y: number) => void; compact?: boolean;
}) {
  const W = compact ? 112 : 168, H = compact ? 72 : 108;
  const b = bounds(positions);
  const pad = 4;
  const bw = b.maxX - b.minX + pad * 2, bh = b.maxY - b.minY + pad * 2;
  const s = Math.min(W / bw, H / bh);
  const ox = (W - bw * s) / 2 - (b.minX - pad) * s, oy = (H - bh * s) / 2 - (b.minY - pad) * s;
  // viewport rect in cells
  const vx = -vp.x / vp.k / CELL, vy = -vp.y / vp.k / CELL, vw = size.w / vp.k / CELL, vh = size.h / vp.k / CELL;
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onCenter((e.clientX - r.left - ox) / s, (e.clientY - r.top - oy) / s);
  };
  return (
    <svg
      width={W} height={H}
      data-map-ui
      className="absolute bottom-3 right-3 z-20 touch-none rounded-md border border-[#4a3f2c] bg-[#120f0c]/90"
      onPointerDown={(e) => { e.stopPropagation(); pick(e); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (e.buttons) pick(e); }}
      style={{ cursor: 'pointer' }}
    >
      {Object.entries(positions).map(([id, p]) => (
        <circle key={id} cx={ox + p.x * s} cy={oy + p.y * s} r={2.2} fill={STATE_STYLE[model.state[id]]?.frame ?? '#888'} />
      ))}
      <rect
        x={Math.max(1, ox + vx * s)} y={Math.max(1, oy + vy * s)}
        width={Math.max(4, Math.min(W - 1, ox + (vx + vw) * s) - Math.max(1, ox + vx * s))}
        height={Math.max(4, Math.min(H - 1, oy + (vy + vh) * s) - Math.max(1, oy + vy * s))}
        fill="hsl(44 70% 58% / 0.08)" stroke="hsl(44 70% 58% / 0.8)" strokeWidth={1}
      />
    </svg>
  );
}
