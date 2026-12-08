import { SkillTreeCanvas } from '@/components/skill-tree/skill-tree-canvas';
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { TasksView } from '@/components/todos/tasks-view';
import { LibraryView } from '@/components/library/library-view';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { NAV_EVENT } from '@/lib/app-nav';

type View = 'tree' | 'tasks' | 'library';
const VIEWS: { id: View; label: string }[] = [{ id: 'tree', label: 'Tree' }, { id: 'tasks', label: 'Tasks' }, { id: 'library', label: 'Library' }];

function readView(): View {
  const v = new URLSearchParams(window.location.search).get('view');
  return v === 'tasks' || v === 'library' ? v : 'tree';
}

const MOBILE_HEADER_HEIGHT = '3.5rem';

export function DashboardPage() {
  const { state, isMobile } = useSidebar();
  const [view, setView] = useState<View>(readView);

  // Keep ?view= in the URL so a view can be linked/bookmarked (and agents can screenshot it).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (view === 'tree') url.searchParams.delete('view'); else url.searchParams.set('view', view);
    if (view !== 'library') url.searchParams.delete('note');
    window.history.replaceState(null, '', url);
  }, [view]);

  // Other views ask to switch (e.g. a note chip on a todo opens the Library); back/forward too.
  useEffect(() => {
    const sync = () => setView(readView());
    window.addEventListener(NAV_EVENT, sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener(NAV_EVENT, sync); window.removeEventListener('popstate', sync); };
  }, []);

  const getLeftOffset = () => {
    if (isMobile) return '0px';
    return state === 'expanded'
      ? 'var(--sidebar-width, 16rem)'
      : 'var(--sidebar-width-icon, 3rem)';
  };

  return (
    <>
      {/* Mobile header */}
      <header className="fixed top-0 left-0 right-0 z-30 flex h-14 items-center justify-between border-b border-slate-700 bg-slate-900 p-2 md:hidden">
        <SidebarTrigger />
      </header>

      {/* Full-screen canvas container */}
      <div
        className="fixed bg-[#0f172a] overflow-hidden"
        style={{
          top: isMobile ? MOBILE_HEADER_HEIGHT : '0px',
          left: getLeftOffset(),
          right: '0px',
          bottom: '0px',
          transition: 'left 200ms ease-linear',
        }}
      >
        {view === 'tree' ? <SkillTreeCanvas /> : view === 'tasks' ? <TasksView /> : <LibraryView />}
        <div className="absolute left-1/2 top-4 z-40 flex -translate-x-1/2 gap-1 rounded-lg border border-slate-700 bg-slate-900/90 p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={cn('rounded-md px-3 py-1 text-sm', view === v.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white')}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
