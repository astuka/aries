import { SkillTreeCanvas } from '@/components/skill-tree/skill-tree-canvas';
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { TasksView } from '@/components/todos/tasks-view';
import { LibraryView } from '@/components/library/library-view';
import { useEffect, useState } from 'react';
import { NAV_EVENT, readView, DEFAULT_VIEW, type AppView } from '@/lib/app-nav';
import { FactoryView } from '@/views/factory';
import { DeckView } from '@/views/deck';
import { ScheduleView } from '@/views/schedule';
import { ReviewsView } from '@/views/reviews';
import { SkillTreeView } from '@/views/skills';
import { AchievementsView } from '@/views/achievements';

const MOBILE_HEADER_HEIGHT = '3.5rem';

function ViewBody({ view }: { view: AppView }) {
  switch (view) {
    case 'factory': return <FactoryView />;
    case 'deck': return <DeckView />;
    case 'schedule': return <ScheduleView />;
    case 'library': return <div data-view="library" className="h-full w-full"><LibraryView /></div>;
    case 'reviews': return <ReviewsView />;
    case 'skills': return <SkillTreeView />;
    case 'achievements': return <AchievementsView />;
    case 'tree': return <SkillTreeCanvas />; // pre-redesign fallback (?view=tree)
    case 'tasks': return <TasksView />;      // pre-redesign fallback (?view=tasks)
  }
}

export function DashboardPage() {
  const { state, isMobile } = useSidebar();
  const [view, setView] = useState<AppView>(readView);

  // Keep ?view= in the URL so a view can be linked/bookmarked (and agents can screenshot it).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (view === DEFAULT_VIEW) url.searchParams.delete('view'); else url.searchParams.set('view', view);
    window.history.replaceState(null, '', url);
  }, [view]);

  useEffect(() => {
    const sync = () => setView(readView());
    window.addEventListener(NAV_EVENT, sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener(NAV_EVENT, sync); window.removeEventListener('popstate', sync); };
  }, []);

  const left = isMobile ? '0px' : state === 'expanded' ? 'var(--sidebar-width, 16rem)' : 'var(--sidebar-width-icon, 3rem)';

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background p-2 md:hidden">
        <SidebarTrigger />
      </header>
      <div
        className="fixed overflow-hidden bg-background"
        style={{ top: isMobile ? MOBILE_HEADER_HEIGHT : '0px', left, right: '0px', bottom: '0px', transition: 'left 200ms ease-linear' }}
      >
        <ViewBody view={view} />
      </div>
    </>
  );
}
