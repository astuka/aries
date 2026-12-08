// Cross-view navigation (Tree | Tasks | Library) without a router: update the URL, then tell the dashboard.
export type AppView = 'tree' | 'tasks' | 'library';
export const NAV_EVENT = 'aries:navigate';

export function navigate(view: AppView, params: Record<string, string | null> = {}) {
  const url = new URL(window.location.href);
  if (view === 'tree') url.searchParams.delete('view'); else url.searchParams.set('view', view);
  for (const k of ['note', 'todo', 'node']) url.searchParams.delete(k);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  window.history.pushState(null, '', url);
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function openNote(id: string) { navigate('library', { note: id }); }

export function currentParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}
