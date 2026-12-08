import { useState, useCallback, useMemo, useEffect } from 'react';

// Lightweight replacements for Next.js navigation hooks
// In the desktop app, we use URL search params for highlight state only

export function useSearchParams(): URLSearchParams {
  const [params, setParams] = useState(() => new URLSearchParams(window.location.search));

  useEffect(() => {
    const handlePopState = () => {
      setParams(new URLSearchParams(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  return params;
}

export function useRouter() {
  const push = useCallback((url: string) => {
    const urlObj = new URL(url, window.location.origin);
    window.history.pushState({}, '', urlObj.pathname + urlObj.search);
    // Dispatch popstate so useSearchParams picks up the change
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, []);

  const replace = useCallback((url: string) => {
    const urlObj = new URL(url, window.location.origin);
    window.history.replaceState({}, '', urlObj.pathname + urlObj.search);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, []);

  return { push, replace };
}

export function usePathname(): string {
  const [pathname, setPathname] = useState(window.location.pathname);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  return pathname;
}
