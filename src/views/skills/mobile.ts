// Touch / small-screen helpers shared by the two pan-zoom map views (Skill Tree, Achievements).
// Lives here (not src/hooks) because this builder only owns src/views/skills + src/views/achievements.
import { useEffect, useRef, useState, type RefObject } from 'react';

export type FormFactor = {
  w: number; h: number;
  /** Detail panels become bottom sheets (phones, iPad portrait). Landscape phones keep a slim side panel. */
  sheet: boolean;
  /** Narrow phone layout (chapter strip, card ledger, compact toolbars). */
  narrow: boolean;
  /** Primary input is a finger: bigger hit targets, no hover-only affordances, cheaper effects. */
  coarse: boolean;
};

function read(): FormFactor {
  const w = window.innerWidth, h = window.innerHeight;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const landscapePhone = h < 520 && w > h;
  return { w, h, sheet: w < 900 && !landscapePhone, narrow: w < 768 && !landscapePhone, coarse };
}

export function useFormFactor(): FormFactor {
  const [ff, setFf] = useState(read);
  useEffect(() => {
    const on = () => setFf((prev) => { const n = read(); return n.w === prev.w && n.h === prev.h && n.coarse === prev.coarse ? prev : n; });
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);
  return ff;
}

/** Bottom inset for anchored UI: the shell's phone tab bar (if any) or the home indicator, whichever is larger. */
export const BOTTOM_INSET = 'max(var(--app-bottom-inset, 0px), env(safe-area-inset-bottom, 0px))';
export const bottomCalc = (px: number) => `calc(${px}px + ${BOTTOM_INSET})`;

export type VP = { x: number; y: number; k: number };

type GestureOpts = {
  getView: () => VP;
  setView: (v: VP) => void;
  clampK: (k: number) => number;
  /** A second finger landed: cancel any one-finger pan / node drag in progress. */
  onPinchStart?: () => void;
  /** Return true if the double-tap was handled (e.g. create a quest); otherwise it zooms in. */
  onDoubleTap?: (clientX: number, clientY: number, target: EventTarget | null) => boolean | void;
};

/**
 * Two-finger pinch (zoom around the midpoint, also pans), touch double-tap zoom and Safari trackpad
 * `gesture*` events for a pan/zoom surface. Native listeners on the surface run before React's
 * delegated handlers, so the component's own one-finger logic can call `busy()` and bail out.
 */
export function useMapGestures(ref: RefObject<Element | null>, opts: GestureOpts) {
  const o = useRef(opts);
  o.current = opts;
  const state = useRef({
    pts: new Map<number, { x: number; y: number }>(),
    pinch: null as null | { d0: number; wx: number; wy: number; k0: number },
    suppress: false, // pinch ended but a finger is still down: ignore it until all are up
    safari: null as null | { k0: number; wx: number; wy: number },
    tap: null as null | { t: number; x: number; y: number; id: number; moved: boolean },
    lastTap: null as null | { t: number; x: number; y: number },
    lastType: 'mouse' as string,
    anim: 0,
  });

  useEffect(() => {
    const el = ref.current as HTMLElement | null;
    if (!el) return;
    const s = state.current;
    const rect = () => el.getBoundingClientRect();
    const twoPts = () => { const [a, b] = [...s.pts.values()]; return { a, b, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };

    const startPinch = () => {
      const { d, mx, my } = twoPts(); const r = rect(); const v = o.current.getView();
      s.pinch = { d0: d, k0: v.k, wx: (mx - r.left - v.x) / v.k, wy: (my - r.top - v.y) / v.k };
      s.tap = null; s.lastTap = null;
      cancelAnimationFrame(s.anim);
      o.current.onPinchStart?.();
    };
    const down = (e: PointerEvent) => {
      s.lastType = e.pointerType;
      if (e.pointerType !== 'touch') return;
      s.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (s.pts.size === 2) startPinch();
      else if (s.pts.size === 1) s.tap = { t: performance.now(), x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!s.pts.has(e.pointerId)) return;
      s.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (s.tap && s.tap.id === e.pointerId && Math.hypot(e.clientX - s.tap.x, e.clientY - s.tap.y) > 10) s.tap.moved = true;
      if (!s.pinch || s.pts.size < 2) return;
      const { d, mx, my } = twoPts(); const r = rect(); const p = s.pinch;
      const k = o.current.clampK(p.k0 * (d / p.d0));
      o.current.setView({ k, x: mx - r.left - p.wx * k, y: my - r.top - p.wy * k });
    };
    const up = (e: PointerEvent) => {
      if (!s.pts.has(e.pointerId)) return;
      s.pts.delete(e.pointerId);
      if (s.pinch && s.pts.size < 2) { s.pinch = null; s.suppress = s.pts.size > 0; }
      else if (s.pts.size === 0) s.suppress = false;
      const tap = s.tap; s.tap = null;
      if (e.type !== 'pointerup' || !tap || tap.id !== e.pointerId || tap.moved || performance.now() - tap.t > 300) return;
      const now = performance.now(); const lt = s.lastTap;
      if (lt && now - lt.t < 320 && Math.hypot(lt.x - e.clientX, lt.y - e.clientY) < 36) {
        s.lastTap = null;
        if (!o.current.onDoubleTap?.(e.clientX, e.clientY, e.target)) zoomAt(e.clientX, e.clientY, 1.8);
      } else s.lastTap = { t: now, x: e.clientX, y: e.clientY };
    };
    // Smooth zoom (double-tap): short ease so it reads as motion, not a jump.
    const zoomAt = (cx: number, cy: number, f: number) => {
      const r = rect(); const v0 = o.current.getView(); const k1 = o.current.clampK(v0.k * f);
      const wx = (cx - r.left - v0.x) / v0.k, wy = (cy - r.top - v0.y) / v0.k;
      const t0 = performance.now(); cancelAnimationFrame(s.anim);
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / 220); const e2 = 1 - (1 - t) ** 3;
        const k = v0.k + (k1 - v0.k) * e2;
        o.current.setView({ k, x: cx - r.left - wx * k, y: cy - r.top - wy * k });
        if (t < 1) s.anim = requestAnimationFrame(step);
      };
      s.anim = requestAnimationFrame(step);
    };
    // Safari (iPad trackpad / Magic Keyboard, macOS): proprietary gesture events with a cumulative scale.
    type GE = Event & { scale: number; clientX: number; clientY: number };
    const gStart = (ev: Event) => {
      ev.preventDefault();
      if (s.pts.size >= 2) return; // touch pinch is handled by the pointer path
      const e = ev as GE; const r = rect(); const v = o.current.getView();
      s.safari = { k0: v.k, wx: (e.clientX - r.left - v.x) / v.k, wy: (e.clientY - r.top - v.y) / v.k };
    };
    const gChange = (ev: Event) => {
      ev.preventDefault();
      const g = s.safari; if (!g || s.pts.size >= 2) return;
      const e = ev as GE; const r = rect(); const k = o.current.clampK(g.k0 * e.scale);
      o.current.setView({ k, x: e.clientX - r.left - g.wx * k, y: e.clientY - r.top - g.wy * k });
    };
    const gEnd = (ev: Event) => { ev.preventDefault(); s.safari = null; };
    // iOS: stop the page from double-tap zooming / rubber-banding even if touch-action is ignored somewhere.
    const touchMove = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };

    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', up, true);
    el.addEventListener('pointercancel', up, true);
    el.addEventListener('gesturestart', gStart, { passive: false } as AddEventListenerOptions);
    el.addEventListener('gesturechange', gChange, { passive: false } as AddEventListenerOptions);
    el.addEventListener('gestureend', gEnd, { passive: false } as AddEventListenerOptions);
    el.addEventListener('touchmove', touchMove, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', up, true);
      el.removeEventListener('pointercancel', up, true);
      el.removeEventListener('gesturestart', gStart);
      el.removeEventListener('gesturechange', gChange);
      el.removeEventListener('gestureend', gEnd);
      el.removeEventListener('touchmove', touchMove);
      cancelAnimationFrame(s.anim);
    };
  }, [ref]);

  return {
    /** True while a multi-finger gesture owns the surface (or its leftover finger is still down). */
    busy: () => state.current.pinch !== null || state.current.suppress || state.current.pts.size > 1,
    /** Pointer type of the most recent press on the surface (to drop synthetic dblclick after touch). */
    lastType: () => state.current.lastType,
  };
}

/** Tracks the iOS on-screen keyboard height via visualViewport (0 when closed). */
export function useKeyboardInset() {
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport; if (!vv) return;
    const on = () => { const d = window.innerHeight - vv.height - vv.offsetTop; setKb(d > 80 ? Math.round(d) : 0); };
    vv.addEventListener('resize', on); vv.addEventListener('scroll', on); on();
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, []);
  return kb;
}
