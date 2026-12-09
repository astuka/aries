// Double-click / double-tap to drill in (month -> that day's week -> the day). dblclick is unreliable on
// iOS, so touch pointers use tap timing; a native dblclick that follows a handled double-tap is swallowed.
import { useRef } from 'react';

const TAP_MS = 340;
const TAP_SLOP = 14;
let lastTouchDouble = 0;

/** Ignore double-clicks that start on a task token (those open the token's own popover). */
const fromToken = (e: { target: EventTarget | null }) => !!(e.target as HTMLElement | null)?.closest?.('[data-token]');

/** The compat click of the second tap is hit-tested after we zoomed, so it would land on the NEW view (e.g.
 *  select a different day in the week). Eat that one click. */
function swallowNextClick() {
  const eat = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); done(); };
  const done = () => { window.removeEventListener('click', eat, true); clearTimeout(timer); };
  const timer = setTimeout(done, 500);
  window.addEventListener('click', eat, true);
}

export function useDoubleActivate<A extends unknown[]>(fn: (el: HTMLElement, ...args: A) => void) {
  const last = useRef<{ k: string; t: number; x: number; y: number } | null>(null);
  return (key: string, ...args: A) => ({
    onDoubleClick: (e: React.MouseEvent<HTMLElement>) => {
      if (fromToken(e) || performance.now() - lastTouchDouble < 700) return;
      fn(e.currentTarget, ...args);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' || fromToken(e)) return;
      const now = performance.now(), L = last.current;
      if (L && L.k === key && now - L.t < TAP_MS && Math.hypot(e.clientX - L.x, e.clientY - L.y) < TAP_SLOP * 2) {
        last.current = null;
        lastTouchDouble = now;
        swallowNextClick();
        fn(e.currentTarget, ...args);
      } else last.current = { k: key, t: now, x: e.clientX, y: e.clientY };
    },
  });
}
