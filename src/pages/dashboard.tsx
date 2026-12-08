import { SkillTreeCanvas } from '@/components/skill-tree/skill-tree-canvas';
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar';

const MOBILE_HEADER_HEIGHT = '3.5rem';

export function DashboardPage() {
  const { state, isMobile } = useSidebar();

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
        <SkillTreeCanvas />
      </div>
    </>
  );
}
