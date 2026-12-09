// Small touch / iOS helpers shared by the Library and Reviews views (iPhone + iPad Safari).
import { useEffect, useState, type RefObject } from 'react';

/** Live `matchMedia` result. */
export function useMedia(query: string, fallback = false) {
  const [v, setV] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : fallback));
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setV(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return v;
}

/** Primary input is a finger (phones, iPads). iPad with a trackpad still reports a coarse primary pointer. */
export const useCoarse = () => useMedia('(pointer: coarse)');

/** Width of an element (ResizeObserver). */
export function useWidth(ref: RefObject<HTMLElement | null>, initial = 1200) {
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/**
 * The visual viewport (what is visible above the iOS on-screen keyboard). iOS Safari does not shrink the layout
 * viewport when the keyboard opens, so bottom-anchored fixed UI ends up behind it; use these numbers instead.
 */
export function useVisualViewport() {
  const read = () => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const h = vv?.height ?? window.innerHeight;
    const top = vv?.offsetTop ?? 0;
    return { height: h, top, keyboard: Math.max(0, window.innerHeight - h - top) };
  };
  const [v, setV] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => setV(read());
    vv?.addEventListener('resize', on); vv?.addEventListener('scroll', on); window.addEventListener('resize', on);
    return () => { vv?.removeEventListener('resize', on); vv?.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
  }, []);
  return v;
}

/** Is this an iPhone/iPad (incl. iPadOS that reports itself as a Mac)? */
export const isIOS = () => typeof navigator !== 'undefined'
  && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1));
