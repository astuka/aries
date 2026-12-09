// Cross-view navigation without a router: update ?view=, then tell the dashboard.
// 'tree' and 'tasks' are the pre-redesign views, kept reachable by URL as a fallback.
export type AppView = 'factory' | 'deck' | 'library' | 'schedule' | 'reviews' | 'skills' | 'achievements' | 'tree' | 'tasks';
export const NAV_EVENT = 'aries:navigate';
export const DEFAULT_VIEW: AppView = 'factory';
const ALL: AppView[] = ['factory', 'deck', 'library', 'schedule', 'reviews', 'skills', 'achievements', 'tree', 'tasks'];

export function readView(): AppView {
  const v = new URLSearchParams(window.location.search).get('view') as AppView | null;
  return v && ALL.includes(v) ? v : DEFAULT_VIEW;
}

export function navigate(view: AppView, params: Record<string, string | null> = {}) {
  const url = new URL(window.location.href);
  if (view === DEFAULT_VIEW) url.searchParams.delete('view'); else url.searchParams.set('view', view);
  for (const k of ['note', 'todo', 'node', 'review', 'skill']) url.searchParams.delete(k);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  window.history.pushState(null, '', url);
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function openNote(id: string) { navigate('library', { note: id }); }

/** Real URL for a view, so nav items can be <a href> (middle click / Ctrl+click / "Open in new tab"). */
export function viewHref(view: AppView, params: Record<string, string | null> = {}): string {
  const url = new URL(window.location.origin + window.location.pathname);
  if (view !== DEFAULT_VIEW) url.searchParams.set('view', view);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  return url.pathname + url.search;
}

/** True for an unmodified primary click: the only kind we take over for in-app navigation. */
export function isPlainClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

/**
 * Props for an <a> that navigates in-app on a plain left click and lets the browser handle everything else
 * (middle click, Ctrl/Cmd+click, Shift+click, context menu "Open link in new tab").
 */
export function viewLink(view: AppView, params: Record<string, string | null> = {}, before?: () => void) {
  return {
    href: viewHref(view, params),
    onClick: (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean; preventDefault: () => void }) => {
      if (!isPlainClick(e)) return;
      e.preventDefault();
      before?.();
      navigate(view, params);
    },
  };
}

export function noteLink(id: string) { return viewLink('library', { note: id }); }

export function currentParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}
