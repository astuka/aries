import { useEffect, useState } from 'react';
import { useSidebar } from '@/components/ui/sidebar';
import { NAV_EVENT, navigate, readView, viewLink, type AppView } from '@/lib/app-nav';
import { SkillTimerRailItem } from './skill-timer-badge';
import { VIEWS } from '@/lib/views';
import { cn } from '@/lib/utils';

/** View switcher: icon rail when collapsed, icon + label when expanded. Alt+1..7 jumps to a view.
 *  Items are real links: plain click navigates in-app, middle/Ctrl+click or "Open in new tab" opens a new tab. */
export function SidebarNav() {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const [view, setView] = useState<AppView>(readView);

  useEffect(() => {
    const sync = () => setView(readView());
    window.addEventListener(NAV_EVENT, sync);
    window.addEventListener('popstate', sync);
    const keys = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < VIEWS.length) { e.preventDefault(); navigate(VIEWS[i].id); }
    };
    window.addEventListener('keydown', keys);
    return () => { window.removeEventListener(NAV_EVENT, sync); window.removeEventListener('popstate', sync); window.removeEventListener('keydown', keys); };
  }, []);

  const active = view === 'tree' ? 'factory' : view === 'tasks' ? 'deck' : view;

  return (
    <nav aria-label="Views" className={cn('flex flex-col gap-1', collapsed ? 'items-center px-0' : 'px-2')}>
      {VIEWS.map((v, i) => {
        const on = v.id === active;
        const Icon = v.icon;
        return (
          <a
            key={v.id}
            data-view={v.id}
            {...viewLink(v.id)}
            title={`${v.label} (Alt+${i + 1})`}
            aria-current={on ? 'page' : undefined}
            className={cn(
              'group relative flex items-center gap-3 rounded-md text-sm transition-colors',
              collapsed ? 'h-9 w-9 justify-center pointer-coarse:h-11 pointer-coarse:w-11' : 'h-9 w-full px-2 pointer-coarse:h-11',
              on ? 'bg-sidebar-accent text-[hsl(var(--view-accent))]' : 'text-sidebar-foreground/60 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
            )}
          >
            {on && <span aria-hidden className="absolute -left-[5px] pointer-coarse:-left-[6px] top-2 bottom-2 w-[3px] rounded-full bg-[hsl(var(--view-accent))]" />}
            <Icon className="h-[18px] w-[18px] shrink-0 pointer-coarse:h-5 pointer-coarse:w-5" />
            {!collapsed && <span className="truncate">{v.label}</span>}
          </a>
        );
      })}
      <SkillTimerRailItem collapsed={collapsed} />
    </nav>
  );
}
