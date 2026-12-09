// Draggable bottom sheet for phones / iPad portrait: a grab handle, half and full snap heights,
// fling or drag down to dismiss. Children render as a flex column (give the scroller `min-h-0 flex-1`).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { animate, motion, useMotionValue } from 'motion/react';
import { BOTTOM_INSET, useKeyboardInset } from './mobile';

type Snap = 'half' | 'full';

export function MapSheet({ children, onClose, className = '', style, label, initial = 'half', handleClass = 'bg-white/35' }: {
  children: ReactNode; onClose: () => void; className?: string; style?: CSSProperties; label: string; initial?: Snap; handleClass?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [H, setH] = useState(0); // parent height
  const [snap, setSnap] = useState<Snap>(initial);
  const kb = useKeyboardInset();
  const h = useMotionValue(0);
  const drag = useRef<{ y: number; h: number; t: number; vy: number; lastY: number; lastT: number; moved: boolean } | null>(null);

  useLayoutEffect(() => {
    const parent = ref.current?.parentElement; if (!parent) return;
    const ro = new ResizeObserver(() => setH(parent.clientHeight));
    ro.observe(parent); setH(parent.clientHeight);
    return () => ro.disconnect();
  }, []);

  const maxH = Math.max(160, H - kb - 44);
  const target = (s: Snap) => (s === 'full' || kb > 0 ? maxH : Math.min(maxH, Math.round(Math.max(300, H * 0.5))));
  useEffect(() => {
    if (!H) return;
    const c = animate(h, target(snap), { type: 'spring', stiffness: 420, damping: 40 });
    return () => c.stop();
  }, [snap, H, kb]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { void animate(h, 0, { duration: 0.18, ease: 'easeIn' }).then(onClose); };

  const onDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    if (!t.closest('[data-sheet-drag]') || t.closest('button,input,textarea,select,a,[role=radio]')) return;
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const now = performance.now();
    drag.current = { y: e.clientY, h: h.get(), t: now, vy: 0, lastY: e.clientY, lastT: now, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) < 6) return;
    d.moved = true;
    const now = performance.now(); const dt = Math.max(1, now - d.lastT);
    d.vy = 0.7 * d.vy + 0.3 * ((e.clientY - d.lastY) / dt); d.lastY = e.clientY; d.lastT = now;
    h.set(Math.max(0, Math.min(maxH, d.h - dy)));
  };
  const onUp = () => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (!d.moved) { setSnap((s) => (s === 'half' ? 'full' : 'half')); return; }
    const cur = h.get(); const half = target('half');
    if (d.vy > 0.9 || cur < half * 0.6) { close(); return; }
    const next: Snap = d.vy < -0.6 ? 'full' : d.vy > 0.5 ? 'half' : Math.abs(cur - maxH) < Math.abs(cur - half) ? 'full' : 'half';
    if (next === snap) void animate(h, target(next), { type: 'spring', stiffness: 420, damping: 40 }); else setSnap(next);
  };

  return (
    <motion.div
      ref={ref}
      role="dialog" aria-label={label} data-sheet={snap}
      className={`absolute inset-x-0 z-40 flex flex-col overflow-hidden rounded-t-2xl ${className}`}
      style={{ ...style, height: h, bottom: kb > 0 ? kb : BOTTOM_INSET, overscrollBehavior: 'contain' }}
      initial={{ opacity: 0.6 }} animate={{ opacity: 1 }} exit={{ opacity: 0, y: 60, transition: { duration: 0.18 } }}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onFocus={(e) => { if ((e.target as HTMLElement).matches('input:not([type=checkbox]):not([type=range]),textarea')) setSnap('full'); }}
    >
      <div data-sheet-drag className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center" aria-label="Drag to resize. Tap to expand or collapse." role="button" tabIndex={-1}>
        <span className={`h-1.5 w-11 rounded-full ${handleClass}`} />
      </div>
      {children}
    </motion.div>
  );
}
