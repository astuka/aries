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

export function currentParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}
