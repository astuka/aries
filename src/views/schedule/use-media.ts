// Tiny matchMedia hook for the schedule view (kept local so the view owns its responsive behaviour).
import { useEffect, useState } from 'react';

export function useMedia(query: string) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setOn(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [query]);
  return on;
}

/** Phone-sized layout (portrait iPhone). */
export const PHONE_QUERY = '(max-width: 639px)';
/** Touch-first device: no hover, coarse pointer (iPhone, iPad without trackpad). */
export const TOUCH_QUERY = '(hover: none), (pointer: coarse)';
/** Too narrow for the side rail (iPad portrait and below): drawer becomes a bottom sheet. */
export const NARROW_QUERY = '(max-width: 999px)';
