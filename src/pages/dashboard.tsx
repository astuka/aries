import { SkillTreeCanvas } from '@/components/skill-tree/skill-tree-canvas';
import { useSidebar } from '@/components/ui/sidebar';
import { TasksView } from '@/components/todos/tasks-view';
import { LibraryView } from '@/views/library';
import { useEffect, useState } from 'react';
import { NAV_EVENT, readView, DEFAULT_VIEW, type AppView } from '@/lib/app-nav';
import { FactoryView } from '@/views/factory';
import { DeckView } from '@/views/deck';
import { ScheduleView } from '@/views/schedule';
import { ReviewsView } from '@/views/reviews';
import { SkillTreeView } from '@/views/skills';
import { AchievementsView } from '@/views/achievements';
import { MobileTabBar } from '@/components/dashboard/mobile-tab-bar';

function ViewBody({ view }: { view: AppView }) {
  switch (view) {
    case 'factory': return <FactoryView />;
    case 'deck': return <DeckView />;
    case 'schedule': return <ScheduleView />;
    case 'library': return <LibraryView />;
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

  // html[data-shell] drives the shell CSS variables (--app-tabbar-h, --app-bottom-inset; see globals.css).
  useEffect(() => {
    document.documentElement.dataset.shell = isMobile ? 'phone' : 'rail';
  }, [isMobile]);

  const left = isMobile
    ? 'env(safe-area-inset-left, 0px)'
    : state === 'expanded' ? 'var(--sidebar-width, 16rem)' : 'var(--sidebar-width-icon, 3rem)';

  return (
    <>
      {/* phones: paint the status-bar strip (standalone web app uses a translucent status bar) */}
      {isMobile && <div aria-hidden className="fixed inset-x-0 top-0 z-30 bg-background" style={{ height: 'var(--app-top-inset)' }} />}
      <div
        className="fixed overflow-hidden overscroll-none bg-background"
        data-testid="view-container"
        style={{
          top: isMobile ? 'var(--app-top-inset)' : '0px',
          left,
          right: isMobile ? 'env(safe-area-inset-right, 0px)' : '0px',
          bottom: isMobile ? 'var(--app-tabbar-h)' : '0px',
          transition: 'left 200ms ease-linear',
          overflow: 'clip', // the container itself must never scroll (focus/scrollIntoView on iOS)
        }}
      >
        <ViewBody view={view} />
      </div>
      {isMobile && <MobileTabBar />}
    </>
  );
}
